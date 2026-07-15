const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const VoiceRoom = require('../models/VoiceRoom');
const ActivePersona = require('../models/ActivePersona');
const Persona = require('../models/Persona');

// 中间件：验证 JWT
const authMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: '请先登录' });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback-secret-for-dev');
    req.userId = decoded.userId;
    req.userRole = decoded.role;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Token无效' });
  }
};

// 获取激活角色的辅助函数
async function getActivePersona(userId) {
  const active = await ActivePersona.findOne({ userId }).populate({
    path: 'personaId',
    populate: { path: 'equipped.avatarFrame', select: 'image name' }
  });
  return active?.personaId || null;
}

// 1. 获取语音配置 (如 Agora App ID 和临时 Token)
router.get('/config', authMiddleware, async (req, res) => {
  const appId = process.env.AGORA_APP_ID || 'd168fb9956414902b9e715ca2502784d';
  const appCertificate = process.env.AGORA_APP_CERTIFICATE;
  
  const { channelName, uid } = req.query;
  let token = null;

  if (appCertificate && channelName && uid) {
    try {
      const { RtcTokenBuilder, RtcRole } = require('agora-access-token');
      const expirationTimeInSeconds = 3600 * 2; // 2 hours
      const currentTimestamp = Math.floor(Date.now() / 1000);
      const privilegeExpiredTs = currentTimestamp + expirationTimeInSeconds;
      
      const numericUid = parseInt(uid, 10);
      if (!isNaN(numericUid)) {
        token = RtcTokenBuilder.buildTokenWithUid(
          appId,
          appCertificate,
          channelName,
          numericUid,
          RtcRole.PUBLISHER, // 使用 PUBLISHER 角色以便用户在麦位上可以直接说话而不用重新申请 token
          privilegeExpiredTs
        );
      } else {
        token = RtcTokenBuilder.buildTokenWithUserAccount(
          appId,
          appCertificate,
          channelName,
          uid.toString(),
          RtcRole.PUBLISHER,
          privilegeExpiredTs
        );
      }
      console.log(`🔑 [AgoraToken] 成功为频道: ${channelName}, 用户: ${uid} 生成 Token: ${token.substring(0, 20)}...`);
    } catch (err) {
      console.error('[AgoraToken] 生成 Token 失败:', err);
    }
  }

  res.json({
    appId,
    token
  });
});

// 2. 创建语音房
router.post('/rooms', authMiddleware, async (req, res) => {
  try {
    const { name, description, category, isPublic } = req.body;
    if (!name) {
      return res.status(400).json({ error: '请输入房间名称' });
    }

    const persona = await getActivePersona(req.userId);
    if (!persona) {
      return res.status(400).json({ error: '创建房间前，请先在万物之境选择或创建一个角色' });
    }

    const newRoom = new VoiceRoom({
      name,
      description: description || '',
      category: category || 'chat',
      creatorId: req.userId,
      creatorName: persona.displayName || persona.name,
      creatorAvatar: persona.avatar || '/default-avatar.png',
      creatorAvatarFrame: persona.equipped?.avatarFrame?.image || '',
      isPublic: isPublic !== false,
      isActive: true,
      memberCount: 0
    });

    await newRoom.save();
    console.log(`🎙️ [VoiceRoute] 用户 ${req.userId} (角色: ${newRoom.creatorName}) 成功创建语音房: ${newRoom.name}`);
    res.json(newRoom);
  } catch (error) {
    console.error('创建语音房失败:', error);
    res.status(500).json({ error: '服务器错误，无法创建语音房' });
  }
});

// 3. 获取所有激活的语音房列表
router.get('/rooms', authMiddleware, async (req, res) => {
  try {
    const rooms = await VoiceRoom.find({ isActive: true }).sort({ createdAt: -1 });
    res.json(rooms);
  } catch (error) {
    console.error('获取语音房列表失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 4. 获取单个语音房的详细信息
router.get('/rooms/:roomId', authMiddleware, async (req, res) => {
  try {
    const room = await VoiceRoom.findById(req.params.roomId);
    if (!room) {
      return res.status(404).json({ error: '语音房不存在' });
    }
    res.json(room);
  } catch (error) {
    console.error('获取语音房详情失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 5. 房主关闭/删除语音房
router.delete('/rooms/:roomId', authMiddleware, async (req, res) => {
  try {
    const room = await VoiceRoom.findById(req.params.roomId);
    if (!room) {
      return res.status(404).json({ error: '语音房不存在' });
    }

    if (room.creatorId.toString() !== req.userId) {
      return res.status(403).json({ error: '只有房主可以关闭此房间' });
    }

    room.isActive = false;
    await room.save();
    console.log(`🎙️ [VoiceRoute] 房主 ${req.userId} 关闭了语音房: ${room.name}`);
    res.json({ message: '房间已成功关闭' });
  } catch (error) {
    console.error('关闭语音房失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
