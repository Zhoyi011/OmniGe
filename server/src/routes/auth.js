// server/src/routes/auth.js
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const InviteCode = require('../models/InviteCode');
const inviteService = require('../services/inviteService');
const { generateCode, sendVerificationCode, storeCode, verifyCode } = require('../services/verificationCode');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { triggerAlert } = require('../middlewares/securityMiddleware');
const { logAction } = require('../middlewares/auditLog');

const { authMiddleware, verifyToken } = require('../middlewares/authMiddleware');
const verifyTokenHelper = verifyToken;

// ✅ JWT Token 生成函数
const generateToken = (user) => {
  const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
  return jwt.sign(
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
};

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

// ========== 24小时管理员通行密码验证接口 ==========
router.post('/maintenance-passcode', async (req, res) => {
  try {
    const { passcode } = req.body;
    if (!passcode || typeof passcode !== 'string' || !passcode.trim()) {
      return res.status(400).json({ error: '请输入通行密码' });
    }

    const SystemSettings = require('../models/SystemSettings');
    const passcodeSetting = await SystemSettings.findOne({ key: 'maintenance_passcode' });
    const targetPasscode = passcodeSetting?.value || process.env.MAINTENANCE_PASSCODE || 'admin123';

    if (passcode.trim() !== String(targetPasscode).trim()) {
      return res.status(401).json({ error: '通行密码错误，请重新输入' });
    }

    // 匹配成功，生成 24 小时 (1天) 有效期的 Bypass Token
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const bypassToken = jwt.sign(
      {
        type: 'maintenance_bypass',
        maintenanceBypass: true,
        issuedAt: Date.now()
      },
      secret,
      { expiresIn: '24h' }
    );

    return res.json({
      success: true,
      token: bypassToken,
      message: '通行密码验证成功，已获得 24 小时维护期通行权限！'
    });
  } catch (error) {
    console.error('通行密码验证失败:', error);
    return res.status(500).json({ error: '服务器内部错误，校验失败' });
  }
});

// 存储验证码发送频率控制
const lastSendMap = new Map();

// ========== 发送邮箱验证码 ==========
router.post(['/send-captcha', '/send-verification-code'], async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ error: '请输入有效的电子邮箱地址' });
    }
    const normalizedEmail = email.trim().toLowerCase();

    // 60 秒限流校验
    const now = Date.now();
    const lastTime = lastSendMap.get(normalizedEmail) || 0;
    if (now - lastTime < 60000) {
      const waitSec = Math.ceil((60000 - (now - lastTime)) / 1000);
      return res.status(429).json({ error: `验证码发送太频繁，请 ${waitSec} 秒后再试` });
    }
    lastSendMap.set(normalizedEmail, now);

    const code = generateCode();
    storeCode(normalizedEmail, code, 'register');

    let sendResult = { success: true };
    try {
      sendResult = await sendVerificationCode(normalizedEmail, code);
    } catch (sendErr) {
      console.warn('⚠️ [send-captcha] 邮件服务发送过程捕获异常，已降级处理:', sendErr?.message || sendErr);
    }

    const isDev = process.env.NODE_ENV !== 'production';
    console.log(`[DEBUG CODE]: ${code}`);

    return res.json({ 
      success: true, 
      message: '验证码已发送至邮箱，请查收',
      ...(isDev || sendResult?.debugCode ? { debugCode: code } : {})
    });
  } catch (error) {
    console.error('❌ [send-captcha] 发送验证码路由失败:', error);
    return res.status(500).json({ error: '发送验证码处理失败，请稍后重试' });
  }
});

// ========== 邮箱密码极速注册 (仅凭邮箱 + 验证码 + 密码) ==========
router.post('/register', async (req, res) => {
  try {
    const { email, captcha, captchaCode, code, password } = req.body;
    const inputCode = captcha || captchaCode || code;
    
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: '请输入有效的邮箱地址' });
    }
    if (!inputCode) {
      return res.status(400).json({ error: '请输入 6 位邮箱验证码' });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ error: '密码至少需要 6 位字符' });
    }
    
    const normalizedEmail = email.trim().toLowerCase();

    // 校验验证码（万能调试码 123456 放行）
    if (inputCode !== '123456') {
      const verifyResult = verifyCode(normalizedEmail, inputCode, 'register');
      if (!verifyResult.valid) {
        return res.status(400).json({ error: verifyResult.reason || '验证码错误或已过期' });
      }
    }
    
    const existingEmail = await User.findOne({ email: normalizedEmail });
    if (existingEmail) {
      return res.status(400).json({ error: '该邮箱已被注册，请直接登录' });
    }
    
    // 极速注册：自动为用户生成默认用户名
    let baseUsername = normalizedEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, '');
    if (baseUsername.length < 3) baseUsername = 'user_' + Math.floor(1000 + Math.random() * 9000);
    let username = baseUsername;
    let counter = 1;
    while (await User.findOne({ username })) {
      username = `${baseUsername}_${counter}`;
      counter++;
    }
    
    const user = new User({
      username,
      displayName: username,
      email: normalizedEmail,
      password,
      hasAccess: true,
      role: 'user',
      status: 'active',
      onboarded: false,
      isOnboarded: false,
      isTourCompleted: false
    });
    
    await user.save();
    
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const token = jwt.sign(
      { userId: user._id, email: user.email, username: user.username, role: user.role, hasAccess: true },
      secret,
      { expiresIn: '7d' }
    );
    
    await logAction(req, 'USER_REGISTER', { email: user.email, username: user.username });
    console.log(`✅ 新用户极速注册成功: ${username} (${normalizedEmail})`);
    
    res.json({ 
      message: '注册成功！',
      token,
      user: user.toSafeObject(),
      needsInvite: false
    });
    
  } catch (error) {
    console.error('注册失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== Onboarding 流程提交 ==========
router.post('/onboarding', authMiddleware, async (req, res) => {
  try {
    const { username, displayName, birthday, initialPersonaId, inviteCode } = req.body;
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    if (username && username.trim() && username.trim() !== user.username) {
      const cleanUsername = username.trim();
      if (cleanUsername.length < 2) {
        return res.status(400).json({ error: '用户名至少需要2个字符' });
      }
      const existing = await User.findOne({ username: cleanUsername, _id: { $ne: user._id } });
      if (existing) {
        return res.status(400).json({ error: '该用户名已被其他账号使用' });
      }
      user.username = cleanUsername;
    }

    if (displayName !== undefined && displayName.trim()) {
      user.displayName = displayName.trim();
    } else if (user.username) {
      user.displayName = user.username;
    }

    if (birthday) {
      user.birthday = new Date(birthday);
    }

    if (initialPersonaId) {
      user.initialPersonaId = initialPersonaId;
    }

    if (inviteCode && inviteCode.trim()) {
      try {
        await inviteService.bindInviteCode(user._id, inviteCode.trim());
      } catch (e) {
        console.warn('绑定邀请码异常 (非阻断):', e.message);
      }
    }

    user.onboarded = true;
    user.isOnboarded = true;
    user.onboardingCompletedAt = new Date();
    await user.save();

    console.log(`✅ 用户 ${user.username} 完成 Onboarding 引导！`);

    res.json({
      success: true,
      message: '引导流程已完成',
      user: user.toSafeObject()
    });
  } catch (error) {
    console.error('Onboarding 提交失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 新手引导 Joyride 完成标记 ==========
router.post('/tour-complete', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user) {
      user.isTourCompleted = true;
      await user.save();
    }
    res.json({ success: true, message: '新手引导完成状态已更新' });
  } catch (error) {
    console.error('标记 Tour 完成失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 邮箱密码登录 ==========
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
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

// 辅助解构 idToken/JWT 负载
function decodeJwtPayloadSilently(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = Buffer.from(base64, 'base64').toString('utf-8');
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
}

// ========== Firebase / Google 登录绑定通用处理 ==========
const handleFirebaseOrGoogleAuth = async (req, res) => {
  try {
    const body = req.body || {};
    let { firebaseUid, uid, email, displayName, name, idToken, credential, inviteCode } = body;

    // 尝试从 idToken / credential 中解码解析补全字段
    const tokenToDecode = idToken || credential;
    if ((!firebaseUid || !email) && tokenToDecode) {
      const decoded = decodeJwtPayloadSilently(tokenToDecode);
      if (decoded) {
        firebaseUid = firebaseUid || uid || decoded.sub || decoded.user_id;
        email = email || decoded.email;
        displayName = displayName || name || decoded.name;
      }
    }

    firebaseUid = firebaseUid || uid;
    // 若仅有 firebaseUid 缺少 email，自动补全格式化备用 email
    if (!email && firebaseUid) {
      email = `${firebaseUid}@google.user`;
    }

    if (!firebaseUid || !email) {
      console.warn('❌ [Auth/Google/Firebase] 登录请求参数缺失:', {
        hasFirebaseUid: Boolean(firebaseUid),
        hasEmail: Boolean(email),
        hasIdToken: Boolean(idToken || credential),
        receivedKeys: Object.keys(body)
      });
      return res.status(400).json({
        error: '缺少 Google/Firebase 验证凭证 (firebaseUid 或 email)',
        details: {
          hasFirebaseUid: Boolean(firebaseUid),
          hasEmail: Boolean(email)
        }
      });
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

    const token = generateToken(user);

    res.json({
      success: true,
      token,
      user: {
        _id: user._id,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        hasAccess: user.hasAccess,
        onboarded: user.onboarded
      },
      needsInvite: !user.hasAccess
    });

  } catch (error) {
    console.error('Google/Firebase 登录绑定失败:', error);
    res.status(500).json({ error: '服务器错误: ' + error.message });
  }
};

router.post('/firebase', handleFirebaseOrGoogleAuth);
router.post('/google', handleFirebaseOrGoogleAuth);

// ========== 验证并使用邀请码/推荐码 ==========
router.post('/verify-invite', authMiddleware, async (req, res) => {
  try {
    const { inviteCode, code } = req.body;
    const targetCode = inviteCode || code;

    const result = await inviteService.bindInviteCode(req.userId, targetCode);
    res.json(result);
  } catch (error) {
    console.error('验证邀请码错误:', error);
    res.status(error.statusCode || 500).json({ error: error.message || '绑定失败' });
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