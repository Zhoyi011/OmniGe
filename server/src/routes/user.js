// server/src/routes/user.js
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { triggerAlert } = require('../middlewares/securityMiddleware');
const { logAction } = require('../middlewares/auditLog');
const { encrypt, decrypt } = require('../utils/crypto');

const { authMiddleware } = require('../middlewares/authMiddleware');

// 获取当前用户信息
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }
    
    res.json(user.toSafeObject());
  } catch (error) {
    console.error('获取用户信息错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取用户统计
router.get('/stats', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    const joinDays = Math.floor((Date.now() - new Date(user.createdAt).getTime()) / (1000 * 60 * 60 * 24));

    res.json({
      totalMessages: user.stats?.totalMessages || 0,
      totalRooms: user.stats?.totalRooms || 0,
      totalPersonas: user.stats?.totalPersonas || 0,
      joinDays,
      loginStreak: user.loginStreak || 0,
      coins: user.coins || 0
    });
  } catch (error) {
    console.error('获取用户统计错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取背包物品
router.get('/inventory', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    res.json(user.inventory || []);
  } catch (error) {
    console.error('获取背包错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取成就
router.get('/achievements', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    res.json(user.achievements || []);
  } catch (error) {
    console.error('获取成就错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 每日登录领取金币
router.post('/daily-reward', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    const result = user.claimDailyReward();
    await user.save();

    await logAction(req, 'CLAIM_DAILY_REWARD', { coins: result.coins, streak: result.streak });

    res.json({
      message: '领取成功',
      coins: result.coins,
      streak: result.streak,
      reward: result.reward
    });
  } catch (error) {
    console.error('领取每日奖励错误:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

// 修改密码
router.post('/change-password', authMiddleware, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const user = await User.findById(req.userId);
    
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }
    
    // 检查用户是否有密码（Google 登录用户）
    if (!user.password) {
      return res.status(400).json({ error: '此账号使用第三方登录，无法修改密码' });
    }
    
    // 验证旧密码
    const isValid = await bcrypt.compare(oldPassword, user.password);
    if (!isValid) {
      await triggerAlert('PASSWORD_CHANGE_FAILED', req, { userId: user._id });
      return res.status(401).json({ error: '原密码错误' });
    }
    
    if (newPassword.length < 6) {
      return res.status(400).json({ error: '新密码至少需要6个字符' });
    }
    
    user.password = newPassword;
    await user.save();
    
    await logAction(req, 'CHANGE_PASSWORD', { userId: user._id });
    await triggerAlert('PASSWORD_CHANGE', req, { userId: user._id });
    
    res.json({ message: '密码修改成功' });
  } catch (error) {
    console.error('修改密码错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 管理员：调整用户金币
router.post('/admin/adjust-coins/:userId', authMiddleware, async (req, res) => {
  try {
    if (req.userRole !== 'owner' && req.userRole !== 'admin') {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const { amount, reason } = req.body;
    const targetUser = await User.findById(req.params.userId);

    if (!targetUser) {
      return res.status(404).json({ error: '用户不存在' });
    }

    if (amount > 0) {
      await targetUser.addCoins(amount);
    } else {
      try {
        await targetUser.deductCoins(Math.abs(amount));
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    }

    await logAction(req, 'ADMIN_ADJUST_COINS', { targetUserId: req.params.userId, amount, reason });

    res.json({
      message: '金币调整成功',
      coins: targetUser.coins
    });
  } catch (error) {
    console.error('调整金币错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 购买物品
router.post('/buy-item', authMiddleware, async (req, res) => {
  try {
    const { itemId, itemType, name, description, price } = req.body;
    const user = await User.findById(req.userId);

    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    if (user.coins < price) {
      return res.status(400).json({ error: '金币不足' });
    }

    await user.deductCoins(price);
    await user.addItem({
      itemId,
      itemType,
      name,
      description,
      quantity: 1
    });

    await logAction(req, 'BUY_ITEM', { itemId, itemType, name, price });

    res.json({
      message: '购买成功',
      coins: user.coins,
      item: {
        itemId,
        itemType,
        name,
        description
      }
    });
  } catch (error) {
    console.error('购买物品错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 装备物品
router.post('/equip-item', authMiddleware, async (req, res) => {
  try {
    const { itemId } = req.body;
    const user = await User.findById(req.userId);

    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    await user.equipItem(itemId);
    await user.save();

    await logAction(req, 'EQUIP_ITEM', { itemId });

    res.json({
      message: '装备成功',
      equippedItems: user.equippedItems
    });
  } catch (error) {
    console.error('装备物品错误:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

// 更新用户资料（包含生日、星座）
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    const { displayName, birthday, zodiac, onboarded } = req.body;
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: '用户不存在' });
    
    const oldDisplayName = user.displayName;
    const oldBirthday = user.birthday;
    
    if (displayName !== undefined) user.displayName = displayName;
    if (birthday !== undefined) user.birthday = birthday ? new Date(birthday) : null;
    if (zodiac !== undefined) user.zodiac = zodiac;
    if (onboarded !== undefined) user.onboarded = onboarded;
    
    await user.save();
    
    if (oldDisplayName !== displayName) {
      await logAction(req, 'UPDATE_PROFILE', { field: 'displayName', oldValue: oldDisplayName, newValue: displayName });
      await triggerAlert('PROFILE_UPDATE', req, { userId: user._id, field: 'displayName' });
    }
    
    res.json({ message: '更新成功', user });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新用户全量设置 (包含 API 密钥 AES 加密)
router.put('/settings', authMiddleware, async (req, res) => {
  try {
    const {
      displayName,
      avatar,
      theme,
      fontSize,
      soundEnabled,
      defaultTranslate,
      geminiKey,
      deepseekKey,
      preferredModel
    } = req.body;

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: '用户不存在' });

    if (displayName !== undefined) user.displayName = displayName;
    if (avatar !== undefined) user.avatar = avatar;
    if (theme !== undefined) user.theme = theme;
    if (fontSize !== undefined) user.fontSize = fontSize;
    if (soundEnabled !== undefined) user.soundEnabled = soundEnabled;
    if (defaultTranslate !== undefined) user.defaultTranslate = defaultTranslate;

    if (!user.apiKeys) {
      user.apiKeys = { geminiKey: '', deepseekKey: '', preferredModel: 'gemini-1.5-flash' };
    }

    if (geminiKey !== undefined) {
      if (geminiKey.trim() === '') {
        user.apiKeys.geminiKey = '';
      } else if (!geminiKey.includes('****')) {
        user.apiKeys.geminiKey = encrypt(geminiKey);
      }
    }

    if (deepseekKey !== undefined) {
      if (deepseekKey.trim() === '') {
        user.apiKeys.deepseekKey = '';
      } else if (!deepseekKey.includes('****')) {
        user.apiKeys.deepseekKey = encrypt(deepseekKey);
      }
    }

    if (preferredModel !== undefined) {
      user.apiKeys.preferredModel = preferredModel;
    }

    await user.save();

    res.json({
      success: true,
      message: '设置更新成功 (API Key 已经 AES-256 密文加密保护)',
      user: user.toSafeObject()
    });
  } catch (error) {
    console.error('更新设置错误:', error);
    res.status(500).json({ error: '更新设置失败' });
  }
});

// 一键测试 API Key 连通性
router.post('/test-key', authMiddleware, async (req, res) => {
  try {
    const { provider = 'gemini', apiKey } = req.body;
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: '用户不存在' });

    let rawKey = apiKey;
    if (!rawKey || rawKey.includes('****')) {
      if (provider === 'deepseek') {
        rawKey = decrypt(user.apiKeys?.deepseekKey || '');
      } else {
        rawKey = decrypt(user.apiKeys?.geminiKey || '');
      }
    }

    if (!rawKey) {
      return res.status(400).json({ error: `请先输入或配置 ${provider === 'deepseek' ? 'DeepSeek' : 'Gemini'} API Key` });
    }

    if (provider === 'gemini') {
      const { GoogleGenerativeAI } = require('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(rawKey);
      const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
      await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: 'Ping test' }] }],
        generationConfig: { maxOutputTokens: 5 }
      });
      return res.json({ success: true, message: '✨ Gemini API Key 连通性测试通过，服务一切正常！' });
    } else if (provider === 'deepseek') {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${rawKey}`
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [{ role: 'user', content: 'Ping test' }],
          max_tokens: 5
        })
      });
      if (response.ok) {
        return res.json({ success: true, message: '✨ DeepSeek API Key 连通性测试通过，服务一切正常！' });
      } else {
        const errData = await response.json().catch(() => ({}));
        return res.status(400).json({ error: `DeepSeek 连通失败: ${errData.error?.message || response.statusText}` });
      }
    } else {
      return res.status(400).json({ error: '不支持的服务商类型' });
    }
  } catch (error) {
    console.error('API Key 连通性测试失败:', error);
    res.status(400).json({ error: `连通失败: ${error.message}` });
  }
});

// 删除账户 (二次确认与物理清空数据)
router.post('/delete-account', authMiddleware, async (req, res) => {
  try {
    const { password, confirmText } = req.body;
    const user = await User.findById(req.userId);
    
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }
    
    // 检查密码或二次确认文本
    if (user.password && password) {
      const isValid = await bcrypt.compare(password, user.password);
      if (!isValid) {
        await triggerAlert('DELETE_ACCOUNT_FAILED', req, { userId: user._id });
        return res.status(401).json({ error: '原密码验证失败' });
      }
    } else if (confirmText !== '确认注销' && confirmText !== 'DELETE') {
      return res.status(400).json({ error: '二次确认文本不匹配，请输入“确认注销”或“DELETE”' });
    }
    
    // 审计日志与警报
    await logAction(req, 'DELETE_ACCOUNT_PHYSICAL', { userId: user._id, username: user.username, email: user.email });
    await triggerAlert('ACCOUNT_DELETED', req, { userId: user._id, username: user.username });
    
    // 物理注销：删除用户关联的各模块全量数据
    const Message = require('../models/Message');
    const Persona = require('../models/Persona');
    const Friend = require('../models/Friend');
    const Notification = require('../models/Notification');

    await Promise.allSettled([
      Message.deleteMany({ userId: user._id }),
      Persona.deleteMany({ userId: user._id }),
      Friend.deleteMany({ userId: user._id }),
      Notification.deleteMany({ userId: user._id }),
      User.findByIdAndDelete(user._id)
    ]);
    
    res.json({ success: true, message: '账户及全量相关数据已完成物理注销与数据擦除' });
  } catch (error) {
    console.error('物理注销账户错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 检查用户名是否可用
router.post('/check-username', async (req, res) => {
  try {
    const { username } = req.body;
    const existingUser = await User.findOne({ username });
    res.json({ exists: !!existingUser });
  } catch (error) {
    res.status(500).json({ error: '检查失败' });
  }
});

// 保存引导信息
router.post('/onboarding', authMiddleware, async (req, res) => {
  try {
    const { username, displayName, birthday } = req.body;
    const userId = req.userId;
    
    // 检查用户名是否已被占用
    const existingUser = await User.findOne({ username, _id: { $ne: userId } });
    if (existingUser) {
      return res.status(400).json({ error: '用户名已被占用' });
    }
    
    // 更新用户信息
    const user = await User.findByIdAndUpdate(
      userId,
      {
        username,
        displayName: displayName || '',
        birthday: birthday || null
      },
      { new: true }
    );
    
    res.json({ success: true, user });
  } catch (error) {
    console.error('保存引导信息失败:', error);
    res.status(500).json({ error: '保存失败' });
  }
});

// 获取引导状态
router.get('/onboarding-status', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    res.json({ onboarded: user?.onboarded || false });
  } catch (error) {
    res.status(500).json({ error: '获取状态失败' });
  }
});

// 完成引导标记写入数据库
router.post('/complete-onboarding', authMiddleware, async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.userId,
      {
        onboarded: true,
        onboardingCompletedAt: new Date()
      },
      { new: true }
    );
    res.json({ success: true, onboarded: true, user });
  } catch (error) {
    console.error('更新引导完成状态失败:', error);
    res.status(500).json({ error: '更新失败' });
  }
});

// 一键聚合同步接口 (Serverless 极速单请求轮询模式)
router.get('/sync', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('coins paidDiamonds freeDiamonds');
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    let totalUnread = 0;
    let friendRequestsCount = 0;

    // 1. 获取用户所有的活跃角色 IDs
    let personaIds = [];
    try {
      const Persona = require('../models/Persona');
      const personas = await Persona.find({ userId: req.userId, status: 'approved' }).select('_id');
      personaIds = personas.map(p => p._id);
    } catch (e) {
      console.warn('⚠️ 获取用户角色列表失败:', e.message);
    }

    // 2. 高性能批量计算未读消息总数（增加容错）
    if (personaIds.length > 0) {
      try {
        const PersonaRoom = require('../models/PersonaRoom');
        const UserReadRecord = require('../models/UserReadRecord');
        const Message = require('../models/Message');

        const personaRooms = await PersonaRoom.find({ personaId: { $in: personaIds } }).select('roomId');
        const roomIds = personaRooms.map(pr => pr.roomId);

        if (roomIds.length > 0) {
          // 批量获取阅读记录，避免循环查询 DB
          const readRecords = await UserReadRecord.find({
            userId: req.userId,
            roomId: { $in: roomIds }
          }).select('roomId lastReadAt');

          const readMap = new Map();
          readRecords.forEach(rr => readMap.set(rr.roomId.toString(), rr.lastReadAt));

          // 单条 MongoDB 条件查询计算未读消息总数，大幅降低 DB 压力
          const orConditions = roomIds.map(roomId => ({
            roomId,
            createdAt: { $gt: readMap.get(roomId.toString()) || new Date(0) }
          }));

          if (orConditions.length > 0) {
            totalUnread = await Message.countDocuments({
              personaId: { $nin: personaIds },
              $or: orConditions
            });
          }
        }
      } catch (err) {
        console.warn('⚠️ 计算未读消息总数失败:', err.message);
      }

      // 3. 获取待处理好友申请数量（增加容错）
      try {
        const FriendRequest = require('../models/FriendRequest');
        friendRequestsCount = await FriendRequest.countDocuments({
          toPersonaId: { $in: personaIds },
          status: 'pending'
        });
      } catch (err) {
        console.warn('⚠️ 获取好友申请数量失败:', err.message);
      }
    }

    res.json({
      success: true,
      diamonds: user.coins || 0,
      paidDiamonds: user.paidDiamonds || 0,
      freeDiamonds: user.freeDiamonds || 0,
      unreadTotal: totalUnread,
      friendRequestsCount,
      timestamp: Date.now()
    });
  } catch (error) {
    console.error('一键快取数据同步出错:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;