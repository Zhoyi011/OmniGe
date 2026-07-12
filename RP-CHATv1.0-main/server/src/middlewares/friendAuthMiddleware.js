const jwt = require('jsonwebtoken');
const Friend = require('../models/Friend');
const ActivePersona = require('../models/ActivePersona');

const friendAuthMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: '请先登录' });
    }
    const token = authHeader.split(' ')[1];
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    
    let decoded;
    try {
      decoded = jwt.verify(token, secret);
    } catch (err) {
      return res.status(401).json({ success: false, error: 'token无效，请重新登录' });
    }

    const active = await ActivePersona.findOne({ userId: decoded.userId }).populate('personaId');
    if (!active || !active.personaId) {
      return res.status(400).json({ success: false, error: '请先选择角色' });
    }
    
    req.userId = decoded.userId;
    req.persona = active.personaId;

    // 获取目标角色 ID
    const targetPersonaId = req.params.targetPersonaId || req.body.targetPersonaId || req.query.targetPersonaId;
    if (!targetPersonaId) {
      return next();
    }

    // 强制检查双方是否存在有效的‘好友’映射关系
    const isFriend = await Friend.findOne({
      $or: [
        { personaId: req.persona._id, friendPersonaId: targetPersonaId },
        { personaId: targetPersonaId, friendPersonaId: req.persona._id }
      ]
    });

    if (!isFriend) {
      return res.status(403).json({ success: false, error: '您与该角色尚未建立好友关系，无法发起私聊。' });
    }

    next();
  } catch (error) {
    console.error('好友关系验证失败:', error);
    res.status(500).json({ success: false, error: '服务器内部错误' });
  }
};

module.exports = friendAuthMiddleware;
