// server/src/routes/privateChat.js
const express = require('express');
const Message = require('../models/Message');
const Friend = require('../models/Friend');
const friendAuthMiddleware = require('../middlewares/friendAuthMiddleware');

const router = express.Router();

// 获取私聊历史 (应用好友验证中间件)
router.get('/:targetPersonaId/messages', friendAuthMiddleware, async (req, res) => {
  try {
    const { targetPersonaId } = req.params;
    const currentPersonaId = req.persona._id;

    const roomId = [currentPersonaId.toString(), targetPersonaId].sort().join('-');
    const messages = await Message.find({ roomId })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('personaId', 'name displayName avatar sameNameNumber');
    
    res.json({ success: true, messages: messages.reverse() });
  } catch (error) {
    console.error('获取私聊消息失败:', error);
    res.status(500).json({ success: false, error: '服务器错误' });
  }
});

module.exports = router;