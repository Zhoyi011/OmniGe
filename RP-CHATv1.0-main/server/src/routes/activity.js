// server/src/routes/activity.js
const express = require('express');
const router = express.Router();
const Activity = require('../models/Activity');
const ActivityClaim = require('../models/ActivityClaim');
const User = require('../models/User');
const ShopItem = require('../models/ShopItem');
const DiamondService = require('../services/diamondService');
const { authMiddleware, verifyToken } = require('../middlewares/authMiddleware');
const { requireAdminOrOwner } = require('../middlewares/roleMiddleware');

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
    const now = new Date();
    const activities = await Activity.find({
      isActive: true,
      startTime: { $lte: now },
      endTime: { $gte: now }
    })
    .sort({ createdAt: -1 })
    .populate('rewardFrameId', 'name image previewImage description rarity');

    const userId = getOptionalUserId(req);

    // 如果用户已登录，附带该用户的已领奖次数
    let claimsMap = {};
    if (userId) {
      const activityIds = activities.map(a => a._id);
      const claims = await ActivityClaim.aggregate([
        { $match: { userId: require('mongoose').Types.ObjectId.createFromHexString(userId.toString()), activityId: { $in: activityIds } } },
        { $group: { _id: '$activityId', count: { $sum: 1 } } }
      ]);
      claims.forEach(c => {
        claimsMap[c._id.toString()] = c.count;
      });
    }

    const result = activities.map(a => {
      const obj = a.toObject();
      obj.userClaimCount = claimsMap[a._id.toString()] || 0;
      return obj;
    });

    res.json(result);
  } catch (error) {
    console.error('获取活动列表失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

/**
 * 2. 管理员获取所有活动列表
 * GET /api/activity/admin/all
 */
router.get('/admin/all', requireAdminOrOwner, async (req, res) => {
  try {
    const activities = await Activity.find()
      .sort({ createdAt: -1 })
      .populate('rewardFrameId', 'name image previewImage description rarity');
    res.json(activities);
  } catch (error) {
    console.error('获取所有活动列表失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

/**
 * 3. 管理员创建新活动
 * POST /api/activity/admin/create
 */
router.post('/admin/create', requireAdminOrOwner, async (req, res) => {
  try {
    const {
      title,
      description,
      coverUrl,
      embedUrl,
      githubUrl,
      rewardDiamonds,
      rewardFrameId,
      startTime,
      endTime,
      isActive,
      maxClaimsPerUser
    } = req.body;

    if (!title || !embedUrl || !endTime) {
      return res.status(400).json({ error: '活动标题、嵌游戏网址及结束时间为必填项' });
    }

    const activity = new Activity({
      title,
      description: description || '',
      coverUrl: coverUrl || '',
      embedUrl,
      githubUrl: githubUrl || '',
      rewardDiamonds: Number(rewardDiamonds) || 0,
      rewardFrameId: rewardFrameId || null,
      startTime: startTime ? new Date(startTime) : new Date(),
      endTime: new Date(endTime),
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      maxClaimsPerUser: Number(maxClaimsPerUser) || 1
    });

    await activity.save();
    const populated = await Activity.findById(activity._id).populate('rewardFrameId', 'name image previewImage description rarity');

    res.json({ success: true, message: '活动创建成功', activity: populated });
  } catch (error) {
    console.error('创建活动失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

/**
 * 4. 管理员修改活动
 * PUT /api/activity/admin/:id
 */
router.put('/admin/:id', requireAdminOrOwner, async (req, res) => {
  try {
    const { id } = req.params;
    const activity = await Activity.findById(id);
    if (!activity) {
      return res.status(404).json({ error: '活动不存在' });
    }

    const fields = [
      'title', 'description', 'coverUrl', 'embedUrl', 'githubUrl',
      'rewardDiamonds', 'rewardFrameId', 'startTime', 'endTime',
      'isActive', 'maxClaimsPerUser'
    ];

    fields.forEach(f => {
      if (req.body[f] !== undefined) {
        if (f === 'startTime' || f === 'endTime') {
          activity[f] = new Date(req.body[f]);
        } else if (f === 'rewardFrameId') {
          activity[f] = req.body[f] ? req.body[f] : null;
        } else {
          activity[f] = req.body[f];
        }
      }
    });

    await activity.save();
    const updated = await Activity.findById(id).populate('rewardFrameId', 'name image previewImage description rarity');

    res.json({ success: true, message: '活动更新成功', activity: updated });
  } catch (error) {
    console.error('更新活动失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

/**
 * 5. 管理员删除活动
 * DELETE /api/activity/admin/:id
 */
router.delete('/admin/:id', requireAdminOrOwner, async (req, res) => {
  try {
    const { id } = req.params;
    const activity = await Activity.findByIdAndDelete(id);
    if (!activity) {
      return res.status(404).json({ error: '活动不存在' });
    }
    res.json({ success: true, message: '活动已删除' });
  } catch (error) {
    console.error('删除活动失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

/**
 * 6. 玩家完成小游戏领取奖励
 * POST /api/activity/:id/claim
 */
router.post('/:id/claim', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { score } = req.body;
    const userId = req.userId;

    const activity = await Activity.findById(id);
    if (!activity) {
      return res.status(404).json({ error: '活动不存在' });
    }

    if (!activity.isActive) {
      return res.status(400).json({ error: '该活动当前处于关闭状态' });
    }

    const now = new Date();
    if (now < new Date(activity.startTime)) {
      return res.status(400).json({ error: '活动尚未开始' });
    }
    if (now > new Date(activity.endTime)) {
      return res.status(400).json({ error: '活动已结束' });
    }

    // 防刷校验：查询已领奖记录
    const claimCount = await ActivityClaim.countDocuments({
      activityId: activity._id,
      userId
    });

    if (claimCount >= activity.maxClaimsPerUser) {
      return res.status(400).json({
        error: `您已领取过该活动奖励（最多允许 ${activity.maxClaimsPerUser} 次）`
      });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }

    let frameRewardInfo = null;

    // 1) 发放钻石奖励
    if (activity.rewardDiamonds > 0) {
      await DiamondService.addFreeDiamonds(
        userId,
        activity.rewardDiamonds,
        'activity_reward',
        activity._id,
        `通关活动【${activity.title}】获得奖励`
      );
    }

    // 2) 发放头像框奖励
    if (activity.rewardFrameId) {
      const frameItem = await ShopItem.findById(activity.rewardFrameId);
      if (frameItem) {
        await user.addItem({
          itemId: frameItem._id,
          itemType: frameItem.type || 'avatarFrame',
          name: frameItem.name,
          description: frameItem.description || '小游戏通关奖励头像框',
          quantity: 1,
          equipped: false
        });
        frameRewardInfo = {
          id: frameItem._id,
          name: frameItem.name,
          image: frameItem.image || frameItem.previewImage,
          rarity: frameItem.rarity
        };
      }
    }

    // 写入领奖记录
    const claimRecord = new ActivityClaim({
      activityId: activity._id,
      userId,
      score: Number(score) || 0,
      claimedAt: new Date()
    });
    await claimRecord.save();

    // 重新获取用户最新数据
    const updatedUser = await User.findById(userId);

    res.json({
      success: true,
      message: '恭喜通关！奖励已成功发放至您的账户',
      rewardDiamonds: activity.rewardDiamonds || 0,
      rewardFrame: frameRewardInfo,
      totalDiamonds: updatedUser.getTotalDiamonds(),
      paidDiamonds: updatedUser.paidDiamonds,
      freeDiamonds: updatedUser.freeDiamonds,
      claimCount: claimCount + 1
    });

  } catch (error) {
    console.error('领取活动奖励失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

module.exports = router;
