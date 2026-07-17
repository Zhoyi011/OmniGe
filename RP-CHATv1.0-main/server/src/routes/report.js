const express = require('express');
const router = express.Router();
const Report = require('../models/Report');
const ActivePersona = require('../models/ActivePersona');
const Persona = require('../models/Persona');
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

async function getActivePersona(userId) {
  const active = await ActivePersona.findOne({ userId });
  if (!active) return null;
  return await Persona.findById(active.personaId);
}

// 提交举报
router.post('/submit', authMiddleware, async (req, res) => {
  try {
    const { targetType, targetId, targetName, reason, description } = req.body;
    
    if (!targetType || !targetId || !reason) {
      return res.status(400).json({ error: '举报目标和原因不能为空' });
    }

    const persona = await getActivePersona(req.userId);
    if (!persona) {
      return res.status(400).json({ error: '请先选择一个角色' });
    }

    const report = new Report({
      reporterUserId: req.userId,
      reporterPersonaId: persona._id,
      targetType,
      targetId,
      targetName: targetName || '',
      reason,
      description: description || ''
    });

    await report.save();
    res.status(201).json({ success: true, message: '举报已提交，我们将尽快处理！', report });
  } catch (error) {
    console.error('提交举报失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
