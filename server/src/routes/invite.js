// server/src/routes/invite.js
const express = require('express');
const router = express.Router();
const inviteService = require('../services/inviteService');
const { authMiddleware } = require('../middlewares/authMiddleware');

// 绑定邀请码/推荐码（支持双轨制：普通裂变码与特权码）
router.post('/bind', authMiddleware, async (req, res) => {
  try {
    const { inviteCode, code } = req.body;
    const targetCode = inviteCode || code;

    const result = await inviteService.bindInviteCode(req.userId, targetCode);
    res.json(result);
  } catch (error) {
    console.error('绑定邀请码失败:', error);
    res.status(error.statusCode || 500).json({ error: error.message || '绑定失败' });
  }
});

// 获取个人推荐统计与邀请记录
router.get('/my-stats', authMiddleware, async (req, res) => {
  try {
    const stats = await inviteService.getReferralStats(req.userId);
    res.json(stats);
  } catch (error) {
    console.error('获取推荐统计失败:', error);
    res.status(error.statusCode || 500).json({ error: error.message || '获取推荐统计失败' });
  }
});

// Owner/管理员：生成 Admin Grant 特权邀请码
router.post('/admin-grant', authMiddleware, async (req, res) => {
  try {
    const { type, maxUses, expiresInDays, customCode } = req.body;
    const result = await inviteService.createAdminGrantCode(req.userId, {
      type,
      maxUses,
      expiresInDays,
      customCode
    });
    res.json(result);
  } catch (error) {
    console.error('创建特权邀请码失败:', error);
    res.status(error.statusCode || 500).json({ error: error.message || '创建特权码失败' });
  }
});

// Owner/管理员：查看所有特权邀请码
router.get('/admin-codes', authMiddleware, async (req, res) => {
  try {
    const codes = await inviteService.getAdminGrantCodes(req.userId);
    res.json(codes);
  } catch (error) {
    console.error('获取特权码失败:', error);
    res.status(error.statusCode || 500).json({ error: error.message || '获取特权码失败' });
  }
});

// Owner/管理员：删除特权邀请码
router.delete('/admin-codes/:codeId', authMiddleware, async (req, res) => {
  try {
    const result = await inviteService.deleteAdminGrantCode(req.userId, req.params.codeId);
    res.json(result);
  } catch (error) {
    console.error('删除特权码失败:', error);
    res.status(error.statusCode || 500).json({ error: error.message || '删除特权码失败' });
  }
});

module.exports = router;
