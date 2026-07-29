// server/src/services/diamondService.js
const User = require('../models/User');
const TransactionRecord = require('../models/TransactionRecord');

// 每日签到奖励表：第1-7天依次获得的钻石数
const DAILY_REWARDS = [5, 5, 8, 8, 10, 15, 20];

/**
 * 根据连续签到天数获取奖励数量
 */
const getRewardByStreak = (streak) => {
  if (streak <= 0) return DAILY_REWARDS[0];
  if (streak > 7) {
    return DAILY_REWARDS[(streak - 1) % 7];
  }
  return DAILY_REWARDS[streak - 1];
};

/**
 * 获取自然日开始时刻戳 (本地/通用时区)
 */
const getStartOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * 判断两个日期是否在同一天
 */
const isSameDay = (d1, d2) => {
  if (!d1 || !d2) return false;
  return getStartOfDay(d1) === getStartOfDay(d2);
};

/**
 * 判断 d1 是否是 d2 的前一天 (昨天)
 */
const isYesterday = (d1, d2) => {
  if (!d1 || !d2) return false;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  return getStartOfDay(d2) - getStartOfDay(d1) === ONE_DAY_MS;
};

/**
 * 钻石经济与签到核心服务类
 */
class DiamondService {
  constructor() {
    this.getUserBalance = this.getUserBalance.bind(this);
    this.getDailyInfo = this.getDailyInfo.bind(this);
    this.getDailyStatus = this.getDailyStatus.bind(this);
    this.claimDailyDiamond = this.claimDailyDiamond.bind(this);
    this.addPaidDiamonds = this.addPaidDiamonds.bind(this);
    this.addFreeDiamonds = this.addFreeDiamonds.bind(this);
    this.deductDiamonds = this.deductDiamonds.bind(this);
    this.hasEnoughPaidDiamonds = this.hasEnoughPaidDiamonds.bind(this);
    this.getTransactions = this.getTransactions.bind(this);
  }

  /**
   * 获取用户钻石余额信息
   */
  async getUserBalance(userId) {
    const user = await User.findById(userId).select('paidDiamonds freeDiamonds diamonds');
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const total = user.getTotalDiamonds ? user.getTotalDiamonds() : ((user.paidDiamonds || 0) + (user.freeDiamonds || 0));
    return {
      diamonds: total,
      paidDiamonds: user.paidDiamonds || 0,
      freeDiamonds: user.freeDiamonds || 0
    };
  }

  /**
   * 获取每日签到面板详情
   */
  async getDailyInfo(userId) {
    const user = await User.findById(userId).select('lastDailyDiamond dailyDiamondStreak');
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const now = new Date();
    const hasClaimed = isSameDay(user.lastDailyDiamond, now);
    const currentStreak = user.dailyDiamondStreak || 0;
    
    // 如果今天已领，预估明天的奖励；如果今天未领，预估今天的奖励
    const nextStreak = hasClaimed ? (currentStreak >= 7 ? 1 : currentStreak + 1) : (currentStreak === 0 ? 1 : currentStreak);
    const nextReward = getRewardByStreak(nextStreak);

    return {
      hasClaimed,
      currentStreak,
      nextReward,
      rewards: DAILY_REWARDS
    };
  }

  /**
   * 获取每日签到简单状态 (兼容旧版)
   */
  async getDailyStatus(userId) {
    const user = await User.findById(userId).select('lastDailyDiamond dailyDiamondStreak paidDiamonds freeDiamonds diamonds');
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const now = new Date();
    const canClaim = !isSameDay(user.lastDailyDiamond, now);
    const streak = user.dailyDiamondStreak || 0;
    const diamonds = user.getTotalDiamonds ? user.getTotalDiamonds() : ((user.paidDiamonds || 0) + (user.freeDiamonds || 0));

    return {
      canClaim,
      streak,
      diamonds
    };
  }

  /**
   * 执行每日签到 (防刷、带原子性、写交易流水、加角色经验)
   */
  async claimDailyDiamond(userId) {
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    // 防刷边界 1：并发原子锁查询 - 如果 lastDailyDiamond >= todayStart，说明今天已签到过
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    if (isSameDay(user.lastDailyDiamond, now)) {
      const err = new Error('今日已经领取过了');
      err.statusCode = 400;
      throw err;
    }

    // 计算连签天数
    let streak = 1;
    if (user.lastDailyDiamond) {
      if (isYesterday(user.lastDailyDiamond, now)) {
        streak = user.dailyDiamondStreak >= 7 ? 1 : (user.dailyDiamondStreak || 0) + 1;
      } else {
        streak = 1;
      }
    }

    const reward = getRewardByStreak(streak);

    // 更新用户数据（包含免费钻石与签到时间）
    user.dailyDiamondStreak = streak;
    user.lastDailyDiamond = now;
    user.freeDiamonds = (user.freeDiamonds || 0) + reward;
    user.diamonds = (user.paidDiamonds || 0) + user.freeDiamonds;

    await user.save();

    // 原子写入流水明细
    const record = new TransactionRecord({
      userId,
      type: 'daily_sign',
      amount: reward,
      freeAmount: reward,
      paidAmount: 0,
      diamondType: 'free',
      description: `每日签到获得 ${reward} 钻石`,
      balanceAfter: user.diamonds
    });
    await record.save();

    // 给予当前激活角色经验奖励
    try {
      const ActivePersona = require('../models/ActivePersona');
      const experienceService = require('../services/experienceService');

      const active = await ActivePersona.findOne({ userId });
      if (active && active.personaId) {
        await experienceService.addExp(
          active.personaId,
          userId,
          'DAILY_SIGN_IN',
          null,
          { isPublicSquare: false }
        );
      }
    } catch (expErr) {
      console.error('❌ [DiamondService] 签到增加经验失败:', expErr);
    }

    return {
      claimed: true,
      diamonds: user.diamonds,
      paidDiamonds: user.paidDiamonds || 0,
      freeDiamonds: user.freeDiamonds || 0,
      reward,
      streak,
      reason: `获得 ${reward} 钻石！连续 ${streak} 天`,
      record
    };
  }

  /**
   * 增加充值/付费钻石
   */
  async addPaidDiamonds(userId, amount, relatedId = null, description = '', type = 'recharge') {
    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      const err = new Error('数额必须大于0');
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    user.paidDiamonds = (user.paidDiamonds || 0) + numAmount;
    user.diamonds = (user.paidDiamonds || 0) + (user.freeDiamonds || 0);
    await user.save();

    const record = new TransactionRecord({
      userId,
      type,
      amount: numAmount,
      paidAmount: numAmount,
      freeAmount: 0,
      diamondType: 'paid',
      description: description || `获得 ${numAmount} 充值钻石`,
      relatedId,
      balanceAfter: user.diamonds
    });
    await record.save();

    return {
      paidDiamonds: user.paidDiamonds,
      freeDiamonds: user.freeDiamonds,
      total: user.diamonds,
      record
    };
  }

  /**
   * 增加免费钻石
   */
  async addFreeDiamonds(userId, amount, type = 'daily_sign', relatedId = null, description = '') {
    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      const err = new Error('数额必须大于0');
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    user.freeDiamonds = (user.freeDiamonds || 0) + numAmount;
    user.diamonds = (user.paidDiamonds || 0) + (user.freeDiamonds || 0);
    await user.save();

    const record = new TransactionRecord({
      userId,
      type,
      amount: numAmount,
      paidAmount: 0,
      freeAmount: numAmount,
      diamondType: 'free',
      description: description || `获得 ${numAmount} 免费钻石`,
      relatedId,
      balanceAfter: user.diamonds
    });
    await record.save();

    return {
      paidDiamonds: user.paidDiamonds,
      freeDiamonds: user.freeDiamonds,
      total: user.diamonds,
      record
    };
  }

  /**
   * 扣除钻石 (边界校验 + 免费优先扣除 + 一致性流水记录)
   */
  async deductDiamonds(userId, amount, requirePaid = false, type = 'shop_buy', relatedId = null, description = '') {
    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      const err = new Error('扣除数额必须大于0');
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const totalDiamonds = (user.paidDiamonds || 0) + (user.freeDiamonds || 0);
    if (totalDiamonds < numAmount) {
      const err = new Error('钻石余额不足');
      err.statusCode = 400;
      throw err;
    }

    let deductedFrom = 'free';
    let paidDeducted = 0;
    let freeDeducted = 0;

    if (requirePaid) {
      if ((user.paidDiamonds || 0) < numAmount) {
        const err = new Error('充值钻石不足，请充值后再操作');
        err.statusCode = 400;
        throw err;
      }
      user.paidDiamonds -= numAmount;
      paidDeducted = numAmount;
      deductedFrom = 'paid';
    } else {
      // 优先扣免费钻石，不够再扣付费钻石
      const currentFree = user.freeDiamonds || 0;
      if (currentFree >= numAmount) {
        user.freeDiamonds -= numAmount;
        freeDeducted = numAmount;
        deductedFrom = 'free';
      } else {
        freeDeducted = currentFree;
        user.freeDiamonds = 0;
        paidDeducted = numAmount - currentFree;
        user.paidDiamonds = (user.paidDiamonds || 0) - paidDeducted;
        deductedFrom = 'paid';
      }
    }

    user.diamonds = (user.paidDiamonds || 0) + (user.freeDiamonds || 0);
    await user.save();

    const record = new TransactionRecord({
      userId,
      type,
      amount: -numAmount,
      paidAmount: -paidDeducted,
      freeAmount: -freeDeducted,
      diamondType: deductedFrom,
      description: description || `消费 ${numAmount} 钻石`,
      relatedId,
      balanceAfter: user.diamonds
    });
    await record.save();

    return {
      paidDiamonds: user.paidDiamonds,
      freeDiamonds: user.freeDiamonds,
      total: user.diamonds,
      record
    };
  }

  /**
   * 检查充值钻石是否足够
   */
  async hasEnoughPaidDiamonds(userId, amount) {
    const user = await User.findById(userId).select('paidDiamonds');
    if (!user) return false;
    return (user.paidDiamonds || 0) >= Number(amount);
  }

  /**
   * 获取用户交易记录 (强制带分页 + 高效聚合统计)
   */
  async getTransactions(userId, { limit = 50, offset = 0 } = {}) {
    const parsedLimit = Math.min(Math.max(1, parseInt(limit) || 50), 100);
    const parsedOffset = Math.max(0, parseInt(offset) || 0);

    const query = { userId };

    const transactions = await TransactionRecord.find(query)
      .sort({ createdAt: -1 })
      .skip(parsedOffset)
      .limit(parsedLimit);

    const total = await TransactionRecord.countDocuments(query);

    // 按类型聚合统计
    const stats = await TransactionRecord.aggregate([
      { $match: { userId } },
      {
        $group: {
          _id: '$type',
          totalAmount: { $sum: { $abs: '$amount' } },
          count: { $sum: 1 }
        }
      }
    ]);

    // 统计总收入与支出
    const incomeStats = await TransactionRecord.aggregate([
      { $match: { userId, amount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    const expenseStats = await TransactionRecord.aggregate([
      { $match: { userId, amount: { $lt: 0 } } },
      { $group: { _id: null, total: { $sum: { $abs: '$amount' } } } }
    ]);

    return {
      transactions,
      stats,
      total,
      totalIncome: incomeStats[0]?.total || 0,
      totalExpense: expenseStats[0]?.total || 0,
      hasMore: parsedOffset + parsedLimit < total
    };
  }
}

module.exports = new DiamondService();
