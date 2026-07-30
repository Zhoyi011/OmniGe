// server/src/routes/activity.js
const express = require('express');
const router = express.Router();
const activityService = require('../services/activityService');
const { authMiddleware, verifyToken } = require('../middlewares/authMiddleware');
const { requireAdminOrOwner } = require('../middlewares/roleMiddleware');

// 统一错误处理辅助函数
const handleServiceError = (res, error, defaultMsg = '服务器错误') => {
  console.error('[ActivityRoute Error]:', error);
  const status = error.statusCode || 500;
  res.status(status).json({ error: error.message || defaultMsg });
};

// 辅助函数：解析可选的用户ID（不强制要求登录，但若带有 Token 则识别用户）
const getOptionalUserId = (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const token = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : authHeader;
  if (!token) return null;
  try {
    const decoded = verifyToken(token);
    return decoded.userId;
  } catch (e) {
    return null;
  }
};

/**
 * 1. 玩家获取生效中的活动列表
 * GET /api/activity/active
 */
router.get('/active', async (req, res) => {
  try {
    const userId = getOptionalUserId(req);
    const result = await activityService.getActiveActivities(userId);
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取活动列表失败');
  }
});

/**
 * 2. 管理员获取所有活动列表
 * GET /api/activity/admin/all
 */
router.get('/admin/all', requireAdminOrOwner, async (req, res) => {
  try {
    const activities = await activityService.getAllActivitiesAdmin();
    res.json(activities);
  } catch (error) {
    handleServiceError(res, error, '获取所有活动列表失败');
  }
});

/**
 * 3. 管理员创建新活动
 * POST /api/activity/admin/create
 */
router.post('/admin/create', requireAdminOrOwner, async (req, res) => {
  try {
    const populated = await activityService.createActivity(req.body);
    res.json({ success: true, message: '活动创建成功', activity: populated });
  } catch (error) {
    handleServiceError(res, error, '创建活动失败');
  }
});

/**
 * 4. 管理员修改活动
 * PUT /api/activity/admin/:id
 */
router.put('/admin/:id', requireAdminOrOwner, async (req, res) => {
  try {
    const updated = await activityService.updateActivity(req.params.id, req.body);
    res.json({ success: true, message: '活动更新成功', activity: updated });
  } catch (error) {
    handleServiceError(res, error, '更新活动失败');
  }
});

/**
 * 5. 管理员删除活动
 * DELETE /api/activity/admin/:id
 */
router.delete('/admin/:id', requireAdminOrOwner, async (req, res) => {
  try {
    await activityService.deleteActivity(req.params.id);
    res.json({ success: true, message: '活动已删除' });
  } catch (error) {
    handleServiceError(res, error, '删除活动失败');
  }
});

/**
 * 6. 玩家完成小游戏领取奖励
 * POST /api/activity/:id/claim
 */
router.post('/:id/claim', authMiddleware, async (req, res) => {
  try {
    const { score } = req.body;
    const result = await activityService.claimReward(req.userId, req.params.id, { score });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '领取活动奖励失败');
  }
});

module.exports = router;

