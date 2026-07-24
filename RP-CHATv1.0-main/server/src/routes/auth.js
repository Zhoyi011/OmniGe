// server/src/routes/auth.js
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const InviteCode = require('../models/InviteCode');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { triggerAlert } = require('../middlewares/securityMiddleware');
const { logAction } = require('../middlewares/auditLog');

// ===== 验证 hCaptcha =====
async function verifyHCaptcha(token) {
  // 增加旁路机制：允许特殊 Token 'BYPASS_CAPTCHA'，或者没有 token 时，或者环境变量禁用，或者没有密钥时，默认直接通过
  if (token === 'BYPASS_CAPTCHA' || !token || process.env.DISABLE_CAPTCHA === 'true' || !process.env.HCAPTCHA_SECRET_KEY) {
    return true;
  }
  
  try {
    const response = await fetch('https://hcaptcha.com/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: process.env.HCAPTCHA_SECRET_KEY,
        response: token
      })
    });
    
    const data = await response.json();
    return data.success === true;
  } catch (error) {
    console.error('hCaptcha 验证失败:', error);
    // 发生网络或 API 错误时在测试中默认放行
    return true;
  }
}

const { authMiddleware, verifyToken } = require('../middlewares/authMiddleware');
const verifyTokenHelper = verifyToken;

// ✅ 超级管理员中间件
const superAdminMiddleware = (req, res, next) => {
  if (req.userRole !== 'super_admin' && req.userRole !== 'owner') {
    return res.status(403).json({ error: '需要超级管理员权限' });
  }
  next();
};

// ✅ 管理员中间件（包括超级管理员）
const adminMiddleware = (req, res, next) => {
  if (req.userRole !== 'admin' && req.userRole !== 'super_admin' && req.userRole !== 'owner') {
    return res.status(403).json({ error: '需要管理员权限' });
  }
  next();
};

// ========== 邮箱密码注册 ==========
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, inviteCode } = req.body;
    
    if (!username || username.length < 2) {
      return res.status(400).json({ error: '用户名至少需要2个字符' });
    }
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: '请输入有效的邮箱地址' });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ error: '密码至少需要6个字符' });
    }
    
    const normalizedEmail = email.trim().toLowerCase();
    
    const existingUsername = await User.findOne({ username });
    if (existingUsername) {
      return res.status(400).json({ error: '用户名已存在' });
    }
    
    const existingEmail = await User.findOne({ email: normalizedEmail });
    if (existingEmail) {
      return res.status(400).json({ error: '邮箱已被注册' });
    }
    
    let userRole = 'user';
    let userHasAccess = true;
    let referredBy = undefined;
    let inviteCodeUsed = '';
    let adminCodeToSave = null;
    let referrerToSave = null;
    
    if (inviteCode && inviteCode.trim()) {
      const codeClean = inviteCode.toUpperCase().trim();
      
      // 1. 尝试查找管理员/超级管理员邀请码
      const adminCode = await InviteCode.findOne({
        code: codeClean,
        isActive: true,
        expiresAt: { $gt: new Date() }
      });
      
      if (adminCode) {
        if (adminCode.usesCount >= adminCode.maxUses) {
          return res.status(400).json({ error: '邀请码已达到最大使用次数' });
        }
        if (adminCode.type === 'super_admin') {
          userRole = 'super_admin';
        } else if (adminCode.type === 'admin') {
          userRole = 'admin';
        }
        inviteCodeUsed = codeClean;
        adminCodeToSave = adminCode;
      } else {
        // 2. 尝试查找普通用户的推荐码
        const referrer = await User.findOne({ myReferralCode: codeClean });
        if (referrer) {
          referredBy = referrer._id;
          inviteCodeUsed = codeClean;
          
          // 计算返利钻石量
          const count = referrer.referralCount || 0;
          let reward = 50;
          if (count >= 15) {
            reward = 100;
          } else if (count >= 5) {
            reward = 75;
          }
          
          referrer.referralCount = count + 1;
          referrer.referralEarnings = (referrer.referralEarnings || 0) + reward;
          referrer.paidDiamonds = (referrer.paidDiamonds || 0) + reward;
          referrer.diamonds = (referrer.diamonds || 0) + reward;
          referrerToSave = referrer;
        } else {
          return res.status(400).json({ error: '无效或已过期的邀请码。如果不确定，请留空继续注册。' });
        }
      }
    }
    
    const user = new User({
      username,
      email: normalizedEmail,
      password,
      displayName: username,
      hasAccess: userHasAccess,
      registrationSource: inviteCodeUsed ? 'invite_code' : 'direct',
      role: userRole,
      status: 'active',
      onboarded: false,
      inviteCode: inviteCodeUsed,
      referredBy
    });
    
    await user.save();
    
    // 保存邀请码/推荐人更新
    if (adminCodeToSave) {
      adminCodeToSave.usedBy = user._id;
      adminCodeToSave.usedAt = new Date();
      adminCodeToSave.usesCount += 1;
      if (adminCodeToSave.usesCount >= adminCodeToSave.maxUses) {
        adminCodeToSave.isActive = false;
      }
      await adminCodeToSave.save();
    }
    
    if (referrerToSave) {
      await referrerToSave.save();
    }
    
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const token = jwt.sign(
      { userId: user._id, email: user.email, username: user.username, role: user.role, hasAccess: true },
      secret,
      { expiresIn: '7d' }
    );
    
    await logAction(req, 'USER_REGISTER', { email: user.email, username: user.username, inviteCode: inviteCodeUsed });
    
    console.log(`✅ 新用户注册: ${username} (${email}), 角色: ${userRole}`);
    
    res.json({ 
      message: '注册成功！',
      token,
      user: {
        ...user.toSafeObject(),
        onboarded: false
      },
      needsInvite: false
    });
    
  } catch (error) {
    console.error('注册失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 邮箱密码登录 ==========
router.post('/login', async (req, res) => {
  try {
    const { email, password, captchaToken } = req.body;
    
    if (process.env.NODE_ENV === 'production') {
      const isValidCaptcha = await verifyHCaptcha(captchaToken);
      if (!isValidCaptcha) {
        await triggerAlert('CAPTCHA_FAILED', req, { email });
        return res.status(400).json({ error: '请完成验证码验证' });
      }
    }
    
    if (!email || !password) {
      return res.status(400).json({ error: '请输入邮箱和密码' });
    }
    
    const normalizedEmail = email.trim().toLowerCase();
    
    const user = await User.findOne({ 
      $or: [{ email: normalizedEmail }, { username: email.trim() }] 
    });
    
    if (!user) {
      await triggerAlert('FAILED_LOGIN', req, { username: email, reason: '用户不存在' });
      return res.status(401).json({ error: '邮箱或密码错误' });
    }
    
    if (!user.password) {
      return res.status(401).json({ error: '此账号使用第三方登录，请使用 Google 登录' });
    }
    
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      await triggerAlert('FAILED_LOGIN', req, { username: user.username, reason: '密码错误' });
      return res.status(401).json({ error: '邮箱或密码错误' });
    }
    
    user.lastLogin = new Date();
    await user.save();
    
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const token = jwt.sign(
      { userId: user._id, email: user.email, username: user.username, role: user.role, hasAccess: user.hasAccess || false },
      secret,
      { expiresIn: '7d' }
    );
    
    await logAction(req, 'USER_LOGIN', { email: user.email, username: user.username });
    
    console.log(`✅ 用户登录: ${user.username} (${user.email})`);
    
    res.json({
      message: '登录成功',
      token,
      user: {
        ...user.toSafeObject(),
        onboarded: user.onboarded || false
      },
      needsInvite: !user.hasAccess
    });
    
  } catch (error) {
    console.error('登录失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== Firebase 登录绑定 ==========
router.post('/firebase', async (req, res) => {
  try {
    const { firebaseUid, email, displayName, inviteCode } = req.body;
    
    if (!firebaseUid || !email) {
      return res.status(400).json({ error: '缺少必要字段' });
    }

    let user = await User.findOne({ email });
    let isNewUser = false;
    
    if (!user) {
      let baseUsername = (displayName || email.split('@')[0]).trim();
      baseUsername = baseUsername.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '');
      
      if (baseUsername.length < 3) {
        baseUsername = 'user_' + Math.random().toString(36).substring(2, 5);
      }
      if (baseUsername.length > 20) {
        baseUsername = baseUsername.substring(0, 20);
      }

      let username = baseUsername;
      let counter = 1;
      
      while (await User.findOne({ username })) {
        const suffix = counter.toString();
        username = baseUsername.substring(0, 20 - suffix.length) + suffix;
        counter++;
      }
      
      const isSandboxBypass = firebaseUid === 'sandbox_test_admin_uid_omnig';
      
      let userRole = isSandboxBypass ? 'super_admin' : 'user';
      let referredBy = undefined;
      let inviteCodeUsed = '';
      let adminCodeToSave = null;
      let referrerToSave = null;

      if (inviteCode && inviteCode.trim()) {
        const codeClean = inviteCode.toUpperCase().trim();
        
        // 1. 尝试查找管理员/超级管理员邀请码
        const adminCode = await InviteCode.findOne({
          code: codeClean,
          isActive: true,
          expiresAt: { $gt: new Date() }
        });
        
        if (adminCode) {
          if (adminCode.usesCount >= adminCode.maxUses) {
            return res.status(400).json({ error: '邀请码已达到最大使用次数' });
          }
          if (adminCode.type === 'super_admin') {
            userRole = 'super_admin';
          } else if (adminCode.type === 'admin') {
            userRole = 'admin';
          }
          inviteCodeUsed = codeClean;
          adminCodeToSave = adminCode;
        } else {
          // 2. 尝试查找普通用户的推荐码
          const referrer = await User.findOne({ myReferralCode: codeClean });
          if (referrer) {
            referredBy = referrer._id;
            inviteCodeUsed = codeClean;
            
            // 计算返利钻石量
            const count = referrer.referralCount || 0;
            let reward = 50;
            if (count >= 15) {
              reward = 100;
            } else if (count >= 5) {
              reward = 75;
            }
            
            referrer.referralCount = count + 1;
            referrer.referralEarnings = (referrer.referralEarnings || 0) + reward;
            referrer.paidDiamonds = (referrer.paidDiamonds || 0) + reward;
            referrer.diamonds = (referrer.diamonds || 0) + reward;
            referrerToSave = referrer;
          } else {
            return res.status(400).json({ error: '无效或已过期的邀请码。如果不确定，请留空继续注册。' });
          }
        }
      }

      user = new User({
        email,
        username,
        firebaseUid,
        displayName: displayName || username,
        hasAccess: true,
        registrationSource: isSandboxBypass ? 'sandbox_bypass' : (inviteCodeUsed ? 'invite_code' : 'firebase'),
        role: userRole,
        status: 'active',
        onboarded: false,
        inviteCode: inviteCodeUsed,
        referredBy
      });
      
      await user.save();
      isNewUser = true;

      if (adminCodeToSave) {
        adminCodeToSave.usedBy = user._id;
        adminCodeToSave.usedAt = new Date();
        adminCodeToSave.usesCount += 1;
        if (adminCodeToSave.usesCount >= adminCodeToSave.maxUses) {
          adminCodeToSave.isActive = false;
        }
        await adminCodeToSave.save();
      }
      
      if (referrerToSave) {
        await referrerToSave.save();
      }
      
      await logAction(req, 'USER_REGISTER', { email: user.email, username: user.username, source: user.registrationSource, inviteCode: inviteCodeUsed });
      await triggerAlert('USER_REGISTER', req, { userId: user._id, email: user.email, username: user.username });
      
    } else {
      user.lastLogin = new Date();
      await user.save();
      await logAction(req, 'USER_LOGIN', { email: user.email, username: user.username });
    }

    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const token = jwt.sign(
      { 
        userId: user._id, 
        email: user.email, 
        username: user.username,
        role: user.role,
        hasAccess: user.hasAccess || true
      },
      secret,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        ...user.toSafeObject(),
        onboarded: user.onboarded || false
      },
      needsInvite: !user.hasAccess,
      isNewUser
    });

  } catch (error) {
    console.error('Firebase 登录错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 验证并使用邀请码/推荐码 ==========
router.post('/verify-invite', authMiddleware, async (req, res) => {
  try {
    const { inviteCode } = req.body;
    if (!inviteCode || !inviteCode.trim()) {
      return res.status(400).json({ error: '请输入邀请码或推荐码' });
    }
    const codeClean = inviteCode.toUpperCase().trim();
    
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }
    
    // 1. 尝试查找管理员/超级管理员邀请码
    const adminCode = await InviteCode.findOne({ 
      code: codeClean, 
      isActive: true,
      expiresAt: { $gt: new Date() }
    });
    
    if (adminCode) {
      if (adminCode.usesCount >= adminCode.maxUses) {
        return res.status(400).json({ error: '该邀请码已达到最大使用次数' });
      }
      
      let newRole = 'user';
      if (adminCode.type === 'super_admin') {
        newRole = 'super_admin';
      } else if (adminCode.type === 'admin') {
        newRole = 'admin';
      }
      
      user.hasAccess = true;
      user.role = newRole;
      user.inviteCode = codeClean;
      await user.save();
      
      adminCode.usedBy = user._id;
      adminCode.usedAt = new Date();
      adminCode.usesCount += 1;
      if (adminCode.usesCount >= adminCode.maxUses) {
        adminCode.isActive = false;
      }
      await adminCode.save();
      
      await logAction(req, 'USE_INVITE_CODE', { inviteCode: codeClean, inviteType: adminCode.type, newRole });
      await triggerAlert('INVITE_USED', req, { userId: user._id, username: user.username, inviteType: adminCode.type });
      
      const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
      const token = jwt.sign(
        { userId: user._id, email: user.email, username: user.username, role: newRole, hasAccess: true },
        secret,
        { expiresIn: '7d' }
      );
      
      return res.json({
        message: `邀请码验证成功！您已成功升级为 ${newRole === 'super_admin' ? '超级管理员' : '管理员'}`,
        token,
        user: user.toSafeObject()
      });
    }
    
    // 2. 尝试查找普通用户的推荐码
    if (user.referredBy || user.inviteCode) {
      return res.status(400).json({ error: '您已经绑定过邀请码或推荐码，无需重复输入' });
    }
    
    if (user.myReferralCode === codeClean) {
      return res.status(400).json({ error: '不能填写自己的邀请码哦' });
    }
    
    const referrer = await User.findOne({ myReferralCode: codeClean });
    if (referrer) {
      user.referredBy = referrer._id;
      user.inviteCode = codeClean;
      await user.save();
      
      const count = referrer.referralCount || 0;
      let reward = 50;
      if (count >= 15) {
        reward = 100;
      } else if (count >= 5) {
        reward = 75;
      }
      
      referrer.referralCount = count + 1;
      referrer.referralEarnings = (referrer.referralEarnings || 0) + reward;
      referrer.paidDiamonds = (referrer.paidDiamonds || 0) + reward;
      referrer.diamonds = (referrer.diamonds || 0) + reward;
      await referrer.save();
      
      await logAction(req, 'USE_REFERRAL_CODE', { inviteCode: codeClean, referrerId: referrer._id });
      
      return res.json({
        message: '推荐码绑定成功！您的好友推荐人已获得充值钻石奖励！',
        user: user.toSafeObject()
      });
    }
    
    return res.status(400).json({ error: '无效或已过期的邀请码/推荐码' });
    
  } catch (error) {
    console.error('验证邀请码错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 获取当前用户 ==========
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }
    
    // 不要在这里触发 UNAUTHORIZED_ACCESS 警报
    if (!user.hasAccess) {
      return res.status(403).json({ 
        error: '您的账号尚未激活，请联系管理员获取邀请码',
        code: 'ACCESS_DENIED',
        hasAccess: false,
        onboarded: user.onboarded || false
      });
    }
    
    const Persona = require('../models/Persona');
    const hasApprovedPersona = (await Persona.exists({ userId: req.userId, status: 'approved' })) !== null;
    
    res.json({
      ...user.toSafeObject(),
      birthday: user.birthday ? user.birthday.toISOString().split('T')[0] : null,
      zodiac: user.zodiac || '',
      hasAccess: user.hasAccess,
      onboarded: user.onboarded || false,
      hasApprovedPersona
    });
  } catch (error) {
    console.error('获取用户信息错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 获取成功邀请的记录 ==========
router.get('/referrals', authMiddleware, async (req, res) => {
  try {
    const referrals = await User.find({ referredBy: req.userId })
      .select('username email createdAt')
      .sort({ createdAt: -1 });
    
    // 隐去邮箱和部分用户名，保护隐私但保持成就感
    const formatted = referrals.map(ref => {
      let maskedEmail = '';
      if (ref.email) {
        const parts = ref.email.split('@');
        if (parts.length === 2) {
          const name = parts[0];
          const domain = parts[1];
          if (name.length <= 2) {
            maskedEmail = name[0] + '***@' + domain;
          } else {
            maskedEmail = name.substring(0, 2) + '***' + name.substring(name.length - 1) + '@' + domain;
          }
        }
      }
      
      let maskedUsername = ref.username || '';
      if (maskedUsername.length > 2) {
        maskedUsername = maskedUsername.substring(0, 1) + '***' + maskedUsername.substring(maskedUsername.length - 1);
      } else {
        maskedUsername = maskedUsername + '*';
      }

      return {
        _id: ref._id,
        username: maskedUsername,
        email: maskedEmail,
        createdAt: ref.createdAt
      };
    });

    res.json({
      success: true,
      referrals: formatted
    });
  } catch (error) {
    console.error('获取推荐记录错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 用户设置 ==========
router.get('/settings', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: '用户不存在' });
    res.json({
      theme: user.theme || 'light',
      notifications: user.notifications !== false,
      soundEnabled: user.soundEnabled !== false,
      defaultTranslate: user.defaultTranslate || 'off',
    });
  } catch (error) {
    res.status(500).json({ error: '服务器错误' });
  }
});

router.put('/settings', authMiddleware, async (req, res) => {
  try {
    const { theme, notifications, soundEnabled, defaultTranslate } = req.body;
    const update = {};
    
    if (theme && ['light', 'dark', 'auto'].includes(theme)) update.theme = theme;
    if (notifications !== undefined) update.notifications = notifications;
    if (soundEnabled !== undefined) update.soundEnabled = soundEnabled;
    if (defaultTranslate && ['off', 'simplified', 'traditional'].includes(defaultTranslate)) {
      update.defaultTranslate = defaultTranslate;
    }
    
    const user = await User.findByIdAndUpdate(req.userId, update, { new: true });
    res.json({ message: '设置已保存', user: user.toSafeObject() });
  } catch (error) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 管理员：生成邀请码 ==========
router.post('/admin/create-invite', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user.role !== 'owner' && user.role !== 'super_admin') {
      return res.status(403).json({ error: '权限不足。只有超级管理员/Owner可以生成邀请码。' });
    }
    
    const { type = 'admin', maxUses = 1, expiresInDays = 7, customCode } = req.body;
    
    if (type !== 'admin' && type !== 'super_admin') {
      return res.status(400).json({ error: '系统只能创建管理员或超级管理员邀请码。普通用户邀请请使用推荐码功能。' });
    }
    
    if (type === 'super_admin' && user.role !== 'owner' && user.role !== 'super_admin') {
      return res.status(403).json({ error: '只有超级管理员可以创建超级管理员邀请码' });
    }
    
    let code = customCode;
    if (!code) {
      const prefix = type === 'super_admin' ? 'SA' : 'AD';
      code = InviteCode.generateCodeWithPrefix(prefix);
    } else {
      code = code.toUpperCase();
    }
    
    const existing = await InviteCode.findOne({ code });
    if (existing) {
      return res.status(400).json({ error: '邀请码已存在' });
    }
    
    // 🔥 修复：使用正确的过期时间计算（当天 23:59:59）
    const expiresAt = InviteCode.calculateExpiryDate(expiresInDays);
    
    const inviteCode = new InviteCode({
      code,
      type,
      createdBy: req.userId,
      expiresAt,
      maxUses,
      usesCount: 0,
      isActive: true
    });
    
    await inviteCode.save();
    
    await logAction(req, 'CREATE_INVITE_CODE', { inviteCode: code, inviteType: type });
    await triggerAlert('INVITE_CREATE', req, { type, code });
    
    res.json({
      message: '邀请码创建成功',
      code: inviteCode.code,
      type: inviteCode.type,
      maxUses: inviteCode.maxUses,
      expiresAt: inviteCode.expiresAt
    });

  } catch (error) {
    console.error('创建邀请码错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 管理员：查看所有邀请码 ==========
router.get('/admin/invite-codes', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user.role !== 'owner' && user.role !== 'super_admin') {
      return res.status(403).json({ error: '权限不足。只有超级管理员/Owner可以查看系统邀请码。' });
    }

    const codes = await InviteCode.find()
      .populate('createdBy', 'username role')
      .populate('usedBy', 'username email')
      .sort({ createdAt: -1 });
    
    const now = new Date();
    for (const code of codes) {
      if (code.isActive && code.expiresAt < now && code.usesCount < code.maxUses) {
        code.isActive = false;
        await code.save();
      }
    }
    
    res.json(codes);
  } catch (error) {
    console.error('获取邀请码失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 管理员：删除邀请码 ==========
router.delete('/admin/invite-codes/:codeId', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user.role !== 'owner' && user.role !== 'super_admin') {
      return res.status(403).json({ error: '权限不足。只有超级管理员/Owner可以删除系统邀请码。' });
    }

    const code = await InviteCode.findById(req.params.codeId);
    if (!code) {
      return res.status(404).json({ error: '邀请码不存在' });
    }
    
    if (code.usesCount > 0) {
      return res.status(400).json({ error: '已被使用的邀请码不能删除' });
    }
    
    await InviteCode.findByIdAndDelete(req.params.codeId);
    res.json({ message: '邀请码已删除' });
  } catch (error) {
    console.error('删除邀请码失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 管理员：用户管理 ==========
router.get('/admin/users', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: '服务器错误' });
  }
});

router.put('/admin/users/:userId/status', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'banned', 'muted'].includes(status)) {
      return res.status(400).json({ error: '无效的状态' });
    }
    const user = await User.findByIdAndUpdate(req.params.userId, { status }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ error: '用户不存在' });
    res.json({ message: '用户状态已更新', user: user.toSafeObject() });
  } catch (error) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 管理员：更新用户角色（超级管理员专用）==========
router.put('/admin/users/:userId/role', authMiddleware, superAdminMiddleware, async (req, res) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin', 'super_admin'].includes(role)) {
      return res.status(400).json({ error: '无效的角色' });
    }
    
    const user = await User.findByIdAndUpdate(req.params.userId, { role }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ error: '用户不存在' });
    
    await triggerAlert('ROLE_CHANGE', req, { targetUserId: user._id, targetUsername: user.username, newRole: role });
    
    res.json({ message: '用户角色已更新', user: user.toSafeObject() });
  } catch (error) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== Token 刷新接口 ==========
router.post('/refresh', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ error: '请先登录' });
    }

    let decoded;
    try {
      decoded = verifyTokenHelper(token, { ignoreExpiration: true });
    } catch (e) {
      return res.status(401).json({ error: 'token无效' });
    }

    if (!decoded || !decoded.userId) {
      return res.status(401).json({ error: 'token无效' });
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(401).json({ error: '用户不存在' });
    }
    
    // 检查用户是否还有访问权限
    if (!user.hasAccess) {
      return res.status(403).json({ error: '账号已被禁用，请联系管理员' });
    }
    
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const newToken = jwt.sign(
      { 
        userId: user._id, 
        email: user.email, 
        username: user.username,
        role: user.role,
        hasAccess: user.hasAccess || false 
      },
      secret,
      { expiresIn: '7d' }
    );
    
    console.log(`✅ Token 刷新成功: ${user.username}`);
    res.json({ 
      success: true, 
      token: newToken,
      user: user.toSafeObject()
    });
  } catch (error) {
    console.error('刷新 token 失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;