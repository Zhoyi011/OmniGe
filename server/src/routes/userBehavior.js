const express = require('express');
const router = express.Router();
const UserBehavior = require('../models/UserBehavior');
const jwt = require('jsonwebtoken');

const { authMiddleware } = require('../middlewares/authMiddleware');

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
