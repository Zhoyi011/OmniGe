const express = require('express');
const router = express.Router();
const Feedback = require('../models/Feedback');
const User = require('../models/User');
const jwt = require('jsonwebtoken');

// 统一解析客户端IP
const getClientIp = (req) => {
  return req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
};

// 验证Token中间件 (严格限制必须登录)
const authMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
    req.userId = decoded.userId;
    req.userRole = decoded.role;
    next();
  } catch (error) {
    res.status(401).json({ error: 'token无效' });
  }
};

// 宽松解析Token中间件 (登录则记录用户，未登录作为游客)
const optionalAuthMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return next();
  }
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
    req.userId = decoded.userId;
    req.userRole = decoded.role;
    next();
  } catch (error) {
    // 忽略错误，继续作为游客处理
    next();
  }
};

// 1. 提交反馈/Bug (支持游客/登录用户)
router.post('/', optionalAuthMiddleware, async (req, res) => {
  try {
    const { type, title, content, severity, contact } = req.body;
    
    if (!content || content.trim().length < 5) {
      return res.status(400).json({ error: '反馈内容太短，请至少输入5个字符' });
    }
    
    if (!['bug', 'suggestion', 'complaint', 'other'].includes(type)) {
      return res.status(400).json({ error: '无效的反馈类型' });
    }

    let username = '游客';
    if (req.userId) {
      const user = await User.findById(req.userId);
      if (user) {
        username = user.displayName || user.username;
      }
    }

    const feedback = new Feedback({
      userId: req.userId || null,
      username,
      type,
      title: title || `${type === 'bug' ? 'Bug反馈' : '功能建议'} - ${new Date().toLocaleDateString()}`,
      content,
      severity: severity || 'medium',
      contact: contact || '',
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'] || '',
      status: 'pending'
    });

    await feedback.save();
    
    res.json({
      success: true,
      message: '反馈提交成功，感谢您的建议与支持！',
      feedback
    });
  } catch (error) {
    console.error('提交反馈错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 2. 获取当前登录用户的反馈历史 (必须登录)
router.get('/my', authMiddleware, async (req, res) => {
  try {
    const feedbacks = await Feedback.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json({ success: true, feedbacks });
  } catch (error) {
    console.error('获取用户反馈历史错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 3. 管理员获取全量反馈列表 (必须是 super_admin 或 owner)
router.get('/admin/list', authMiddleware, async (req, res) => {
  try {
    if (!['super_admin', 'owner'].includes(req.userRole)) {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const { status, type, page = 1, limit = 20 } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (type) filter.type = type;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await Feedback.countDocuments(filter);
    
    const feedbacks = await Feedback.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    res.json({
      success: true,
      feedbacks,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('管理员获取反馈列表错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 4. 管理员处理/回复反馈 (修改状态 + 填写备注)
router.patch('/admin/:id', authMiddleware, async (req, res) => {
  try {
    if (!['super_admin', 'owner'].includes(req.userRole)) {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const { id } = req.params;
    const { status, adminNotes } = req.body;

    if (status && !['pending', 'processing', 'resolved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: '无效的处理状态' });
    }

    const feedback = await Feedback.findById(id);
    if (!feedback) {
      return res.status(404).json({ error: '反馈未找到' });
    }

    if (status) feedback.status = status;
    if (adminNotes !== undefined) feedback.adminNotes = adminNotes;

    await feedback.save();

    res.json({
      success: true,
      message: '更新反馈状态成功',
      feedback
    });
  } catch (error) {
    console.error('更新反馈状态错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 5. 管理员删除反馈
router.delete('/admin/:id', authMiddleware, async (req, res) => {
  try {
    if (!['super_admin', 'owner'].includes(req.userRole)) {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const { id } = req.params;
    const feedback = await Feedback.findByIdAndDelete(id);
    if (!feedback) {
      return res.status(404).json({ error: '反馈未找到' });
    }

    res.json({
      success: true,
      message: '反馈已成功删除'
    });
  } catch (error) {
    console.error('删除反馈错误:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
