// server/src/services/inviteService.js
const User = require('../models/User');
const InviteCode = require('../models/InviteCode');
const DiamondService = require('./diamondService');

class InviteService {
  /**
   * 格式化邀请码：去除两端空格并强制转大写
   */
  formatCode(rawCode) {
    if (!rawCode || typeof rawCode !== 'string') return '';
    return rawCode.trim().toUpperCase();
  }

  /**
   * 绑定邀请码（包含：普通裂变码与特权码双轨制校验）
   */
  async bindInviteCode(userId, rawCode) {
    const code = this.formatCode(rawCode);
    if (!code) {
      const err = new Error('请输入有效的邀请码');
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    // 1. 尝试匹配特权邀请码 (Admin Grant)
    const adminCode = await InviteCode.findOne({
      code,
      isActive: true,
      expiresAt: { $gt: new Date() }
    });

    if (adminCode) {
      if (!adminCode.isValid()) {
        const err = new Error('该特权邀请码已被使用或已失效');
        err.statusCode = 400;
        throw err;
      }

      let newRole = 'user';
      if (adminCode.type === 'super_admin') {
        newRole = 'super_admin';
      } else if (adminCode.type === 'admin' || adminCode.type === 'admin_grant') {
        newRole = 'admin';
      }

      user.hasAccess = true;
      user.role = newRole;
      user.inviteCode = code;
      await user.save();

      adminCode.usedBy = user._id;
      adminCode.usedAt = new Date();
      adminCode.usesCount += 1;
      if (adminCode.usesCount >= adminCode.maxUses) {
        adminCode.isActive = false;
      }
      await adminCode.save();

      return {
        success: true,
        type: 'admin_grant',
        newRole,
        message: `特权邀请码验证成功！系统身份提升为 ${newRole === 'super_admin' ? '超级管理员' : '管理员'}`,
        user: user.toSafeObject()
      };
    }

    // 2. 匹配普通裂变邀请码 (User Referral)
    // 严禁重复绑定校验
    if (user.referredBy || user.invitedBy || (user.inviteCode && user.inviteCode !== '')) {
      const err = new Error('您已绑定过邀请人，严禁重复绑定！');
      err.statusCode = 400;
      throw err;
    }

    // 校验不能绑定自己的邀请码
    if (code === (user.myReferralCode || user.referralCode)) {
      const err = new Error('不能填写并绑定自己的邀请码哦！');
      err.statusCode = 400;
      throw err;
    }

    const inviter = await User.findOne({
      $or: [{ myReferralCode: code }, { referralCode: code }]
    });

    if (!inviter) {
      const err = new Error('无效或已过期的邀请码，请检查后重试');
      err.statusCode = 400;
      throw err;
    }

    if (inviter._id.toString() === userId.toString()) {
      const err = new Error('不能填写并绑定自己的邀请码哦！');
      err.statusCode = 400;
      throw err;
    }

    // 绑定邀请人
    user.referredBy = inviter._id;
    user.invitedBy = inviter._id;
    user.inviteCode = code;
    await user.save();

    // 计算阶梯裂变奖励
    const count = inviter.referralCount || 0;
    let rewardAmount = 50;
    if (count >= 15) {
      rewardAmount = 100;
    } else if (count >= 5) {
      rewardAmount = 75;
    }

    inviter.referralCount = count + 1;
    inviter.referralEarnings = (inviter.referralEarnings || 0) + rewardAmount;
    await inviter.save();

    // 自动调用 DiamondService.addPaidDiamonds 给邀请人发放付费钻石奖励并写入交易流水
    try {
      await DiamondService.addPaidDiamonds(
        inviter._id,
        rewardAmount,
        user._id,
        `成功邀请新用户 [${user.username}] 获得裂变奖励`,
        'invite_reward'
      );
    } catch (diamondErr) {
      console.error('❌ [InviteService] 发放邀请奖励钻石流水记录失败:', diamondErr);
    }

    return {
      success: true,
      type: 'user_referral',
      inviter: {
        _id: inviter._id,
        username: inviter.username,
        displayName: inviter.displayName
      },
      rewardAmount,
      message: '推荐邀请码绑定成功！您的好友邀请人已获得付费钻石奖励！',
      user: user.toSafeObject()
    };
  }

  /**
   * 创建特权/特邀码 (Owner / Super Admin 专用)
   */
  async createAdminGrantCode(creatorId, { type = 'admin_grant', maxUses = 1, expiresInDays = 7, customCode = '' } = {}) {
    const creator = await User.findById(creatorId);
    if (!creator || (creator.role !== 'owner' && creator.role !== 'super_admin')) {
      const err = new Error('权限不足，只有 Owner / 超级管理员可以创建特权码');
      err.statusCode = 403;
      throw err;
    }

    let code = this.formatCode(customCode);
    if (!code) {
      const prefix = type === 'super_admin' ? 'SA' : 'ADM';
      code = InviteCode.generateCodeWithPrefix(prefix);
    }

    const existing = await InviteCode.findOne({ code });
    if (existing) {
      const err = new Error('该邀请码已存在');
      err.statusCode = 400;
      throw err;
    }

    const expiresAt = InviteCode.calculateExpiryDate(expiresInDays);

    const inviteCodeObj = new InviteCode({
      code,
      type: ['admin_grant', 'admin', 'super_admin'].includes(type) ? type : 'admin_grant',
      createdBy: creatorId,
      expiresAt,
      maxUses,
      usesCount: 0,
      isActive: true
    });

    await inviteCodeObj.save();

    return {
      success: true,
      code: inviteCodeObj.code,
      type: inviteCodeObj.type,
      maxUses: inviteCodeObj.maxUses,
      expiresAt: inviteCodeObj.expiresAt
    };
  }

  /**
   * 获取个人的推荐统计及成功邀请列表
   */
  async getReferralStats(userId) {
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const referrals = await User.find({
      $or: [{ referredBy: userId }, { invitedBy: userId }]
    })
      .select('username email createdAt')
      .sort({ createdAt: -1 });

    const formattedReferrals = referrals.map((ref) => {
      let maskedEmail = '';
      if (ref.email) {
        const parts = ref.email.split('@');
        if (parts.length === 2) {
          const name = parts[0];
          const domain = parts[1];
          if (name.length <= 2) {
            maskedEmail = name[0] + '***@' + domain;
          } else {
            maskedEmail = name.substring(0, 2) + '***' + name.substring(name.length - 1) + '@' + domain;
          }
        }
      }

      let maskedUsername = ref.username || '';
      if (maskedUsername.length > 2) {
        maskedUsername = maskedUsername.substring(0, 1) + '***' + maskedUsername.substring(maskedUsername.length - 1);
      } else {
        maskedUsername = maskedUsername + '*';
      }

      return {
        _id: ref._id,
        username: maskedUsername,
        email: maskedEmail,
        createdAt: ref.createdAt
      };
    });

    return {
      success: true,
      referralCode: user.myReferralCode || user.referralCode || '',
      inviteCount: user.referralCount || 0,
      referralEarnings: user.referralEarnings || 0,
      referrals: formattedReferrals
    };
  }

  /**
   * 查看所有 Admin Grant 特权邀请码 (Owner Panel)
   */
  async getAdminGrantCodes(userId) {
    const user = await User.findById(userId);
    if (!user || (user.role !== 'owner' && user.role !== 'super_admin')) {
      const err = new Error('权限不足，只有 Owner / 超级管理员可查看特权码列表');
      err.statusCode = 403;
      throw err;
    }

    const codes = await InviteCode.find()
      .populate('createdBy', 'username role')
      .populate('usedBy', 'username email')
      .sort({ createdAt: -1 });

    const now = new Date();
    for (const code of codes) {
      if (code.isActive && code.expiresAt < now && code.usesCount < code.maxUses) {
        code.isActive = false;
        await code.save();
      }
    }

    return codes;
  }

  /**
   * 删除指定的特权邀请码 (Owner Panel)
   */
  async deleteAdminGrantCode(userId, codeId) {
    const user = await User.findById(userId);
    if (!user || (user.role !== 'owner' && user.role !== 'super_admin')) {
      const err = new Error('权限不足，只有 Owner / 超级管理员可删除特权码');
      err.statusCode = 403;
      throw err;
    }

    const code = await InviteCode.findById(codeId);
    if (!code) {
      const err = new Error('邀请码不存在');
      err.statusCode = 404;
      throw err;
    }

    if (code.usesCount > 0) {
      const err = new Error('已被使用的邀请码无法删除');
      err.statusCode = 400;
      throw err;
    }

    await InviteCode.findByIdAndDelete(codeId);
    return { success: true, message: '特权邀请码已成功删除' };
  }
}

module.exports = new InviteService();
