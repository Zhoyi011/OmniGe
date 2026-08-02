// server/src/services/activityService.js
const mongoose = require('mongoose');
const Activity = require('../models/Activity');
const ActivityClaim = require('../models/ActivityClaim');
const User = require('../models/User');
const ShopItem = require('../models/ShopItem');
const DiamondService = require('./diamondService');

class ActivityService {
  constructor() {
    this.getActiveActivities = this.getActiveActivities.bind(this);
    this.getAllActivitiesAdmin = this.getAllActivitiesAdmin.bind(this);
    this.createActivity = this.createActivity.bind(this);
    this.updateActivity = this.updateActivity.bind(this);
    this.deleteActivity = this.deleteActivity.bind(this);
    this.claimReward = this.claimReward.bind(this);
  }

  /**
   * 1. 获取玩家当前生效中的活动列表
   * @param {string|null} userId 
   */
  async getActiveActivities(userId = null) {
    const now = new Date();
    const activities = await Activity.find({
      isActive: true,
      startTime: { $lte: now },
      endTime: { $gte: now }
    })
    .sort({ createdAt: -1 })
    .populate('rewardFrameId', 'name image previewImage description rarity');

    let claimsMap = {};
    if (userId) {
      const activityIds = activities.map(a => a._id);
      let userObjId;
      try {
        userObjId = mongoose.Types.ObjectId.createFromHexString(userId.toString());
      } catch (e) {
        userObjId = userId;
      }

      const claims = await ActivityClaim.aggregate([
        { $match: { userId: userObjId, activityId: { $in: activityIds } } },
        { $group: { _id: '$activityId', count: { $sum: 1 } } }
      ]);
      claims.forEach(c => {
        claimsMap[c._id.toString()] = c.count;
      });
    }

    return activities.map(a => {
      const obj = a.toObject();
      obj.userClaimCount = claimsMap[a._id.toString()] || 0;
      return obj;
    });
  }

  /**
   * 2. 管理员获取所有活动列表
   */
  async getAllActivitiesAdmin() {
    return await Activity.find()
      .sort({ createdAt: -1 })
      .populate('rewardFrameId', 'name image previewImage description rarity');
  }

  /**
   * 3. 管理员创建新活动
   */
  async createActivity(data) {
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
    } = data;

    if (!title || !embedUrl || !endTime) {
      const err = new Error('活动标题、嵌游戏网址及结束时间为必填项');
      err.statusCode = 400;
      throw err;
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
    return await Activity.findById(activity._id).populate('rewardFrameId', 'name image previewImage description rarity');
  }

  /**
   * 4. 管理员修改活动
   */
  async updateActivity(id, data) {
    const activity = await Activity.findById(id);
    if (!activity) {
      const err = new Error('活动不存在');
      err.statusCode = 404;
      throw err;
    }

    const fields = [
      'title', 'description', 'coverUrl', 'embedUrl', 'githubUrl',
      'rewardDiamonds', 'rewardFrameId', 'startTime', 'endTime',
      'isActive', 'maxClaimsPerUser'
    ];

    fields.forEach(f => {
      if (data[f] !== undefined) {
        if (f === 'startTime' || f === 'endTime') {
          activity[f] = new Date(data[f]);
        } else if (f === 'rewardFrameId') {
          activity[f] = data[f] ? data[f] : null;
        } else {
          activity[f] = data[f];
        }
      }
    });

    await activity.save();
    return await Activity.findById(id).populate('rewardFrameId', 'name image previewImage description rarity');
  }

  /**
   * 5. 管理员删除活动
   */
  async deleteActivity(id) {
    const activity = await Activity.findByIdAndDelete(id);
    if (!activity) {
      const err = new Error('活动不存在');
      err.statusCode = 404;
      throw err;
    }
    return { success: true };
  }

  /**
   * 6. 玩家完成小游戏领取奖励
   */
  async claimReward(userId, activityId, { score } = {}) {
    const activity = await Activity.findById(activityId);
    if (!activity) {
      const err = new Error('活动不存在');
      err.statusCode = 404;
      throw err;
    }

    if (!activity.isActive) {
      const err = new Error('该活动当前处于关闭状态');
      err.statusCode = 400;
      throw err;
    }

    const now = new Date();
    if (now < new Date(activity.startTime)) {
      const err = new Error('活动尚未开始');
      err.statusCode = 400;
      throw err;
    }
    if (now > new Date(activity.endTime)) {
      const err = new Error('活动已结束');
      err.statusCode = 400;
      throw err;
    }

    // 防刷校验：查询该用户已领奖次数
    const claimCount = await ActivityClaim.countDocuments({
      activityId: activity._id,
      userId
    });

    if (claimCount >= activity.maxClaimsPerUser) {
      const err = new Error(`您已领取过该活动奖励（最多允许 ${activity.maxClaimsPerUser} 次）`);
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    let frameRewardInfo = null;

    // 1) 发放钻石奖励（通过 DiamondService 划账并带有 activity_reward 标识）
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
          itemId: frameItem._id.toString(),
          itemType: frameItem.type || 'avatarFrame',
          name: frameItem.name,
          description: frameItem.description || '小游戏通关奖励头像框',
          quantity: 1,
          equipped: false
        });
        frameRewardInfo = {
          id: frameItem._id.toString(),
          name: frameItem.name,
          image: frameItem.image || frameItem.previewImage || '',
          rarity: frameItem.rarity || 'common'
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
    const totalD = updatedUser.getTotalDiamonds ? updatedUser.getTotalDiamonds() : ((updatedUser.paidDiamonds || 0) + (updatedUser.freeDiamonds || 0));

    return {
      success: true,
      message: '恭喜通关！奖励已成功发放至您的账户',
      rewardDiamonds: activity.rewardDiamonds || 0,
      claimedDiamonds: activity.rewardDiamonds || 0,
      rewardFrame: frameRewardInfo,
      claimedFrame: frameRewardInfo,
      totalDiamonds: totalD,
      newDiamondBalance: totalD,
      paidDiamonds: updatedUser.paidDiamonds || 0,
      freeDiamonds: updatedUser.freeDiamonds || 0,
      claimCount: claimCount + 1,
      alreadyClaimed: false
    };
  }
}

module.exports = new ActivityService();
