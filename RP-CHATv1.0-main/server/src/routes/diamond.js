// server/src/routes/diamond.js
const express = require('express');
const router = express.Router();
const diamondService = require('../services/diamondService');
const { authMiddleware } = require('../middlewares/authMiddleware');

// 统一错误响应辅助
const handleServiceError = (res, error, defaultMsg = '服务器错误') => {
  console.error('[DiamondRoute Error]:', error);
  const status = error.statusCode || 500;
  res.status(status).json({ error: error.message || defaultMsg });
};

// ========== GET 接口 ==========

/**
 * 获取钻石余额（返回分类与总额）
 * GET /api/diamond/balance
 */
router.get('/balance', authMiddleware, async (req, res) => {
  try {
    const result = await diamondService.getUserBalance(req.userId);
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取钻石余额失败');
  }
});

/**
 * 获取每日签到信息面板
 * GET /api/diamond/daily-info
 */
router.get('/daily-info', authMiddleware, async (req, res) => {
  try {
    const result = await diamondService.getDailyInfo(req.userId);
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取每日签到信息失败');
  }
});

/**
 * 获取每日状态（兼容版）
 * GET /api/diamond/daily-status
 */
router.get('/daily-status', authMiddleware, async (req, res) => {
  try {
    const result = await diamondService.getDailyStatus(req.userId);
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取每日状态失败');
  }
});

/**
 * 获取交易流水记录（带强制分页与统计）
 * GET /api/diamond/transactions
 */
router.get('/transactions', authMiddleware, async (req, res) => {
  try {
    const { limit, offset } = req.query;
    const result = await diamondService.getTransactions(req.userId, { limit, offset });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取交易流水记录失败');
  }
});

// ========== POST 接口 ==========

/**
 * 每日领取钻石 (签到)
 * POST /api/diamond/daily
 */
router.post('/daily', authMiddleware, async (req, res) => {
  try {
    const result = await diamondService.claimDailyDiamond(req.userId);
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '领取每日钻石失败');
  }
});

/**
 * 充值钻石
 * POST /api/diamond/recharge
 * Body: { amount }
 */
router.post('/recharge', authMiddleware, async (req, res) => {
  try {
    const { amount } = req.body;
    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ error: '充值金额必须大于0' });
    }

    const result = await diamondService.addPaidDiamonds(req.userId, amount, null, `充值 ${amount} 钻石`, 'recharge');

    res.json({
      success: true,
      message: `成功充值 ${amount} 钻石`,
      paidDiamonds: result.paidDiamonds,
      freeDiamonds: result.freeDiamonds,
      total: result.total,
      record: result.record
    });
  } catch (error) {
    handleServiceError(res, error, '充值钻石失败');
  }
});

module.exports = router;
