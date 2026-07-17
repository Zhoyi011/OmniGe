const express = require('express');
const router = express.Router();
const UserBehavior = require('../models/UserBehavior');
const jwt = require('jsonwebtoken');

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

// 提交或更新用户页面停留时间
router.post('/track', authMiddleware, async (req, res) => {
  try {
    const { page, duration } = req.body;
    
    if (!page || typeof duration !== 'number' || duration <= 0) {
      return res.status(400).json({ error: '无效的数据' });
    }

    const behavior = await UserBehavior.findOneAndUpdate(
      { userId: req.userId, page },
      { 
        $inc: { duration: duration },
        $set: { lastActiveAt: new Date() }
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, behavior });
  } catch (error) {
    console.error('追踪行为失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
