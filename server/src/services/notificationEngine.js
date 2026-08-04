// server/src/services/notificationEngine.js
const emailService = require('./emailService');
const emailTemplates = require('./emailTemplates');

/**
 * 万物阁全能通知引擎
 * 统一处理 5 大场景：婚礼预约/开场、好友系统、群组管理、系统公告、动态互动
 * 集成 Socket.IO 广播 + Nodemailer 邮件通知
 */
class NotificationEngine {
  /**
   * 1. 婚礼预约与开场通知
   */
  async notifyWeddingEvent(io, { groom, bride, weddingId, isStarting = true, userEmails = [] }) {
    const groomName = groom?.displayName || groom?.username || '新郎';
    const brideName = bride?.displayName || bride?.username || '新娘';
    const weddingUrl = `https://omnige.vercel.app/wedding/${weddingId}`;
    const noticeText = `【${groomName} & ${brideName}】的婚礼现在正式开始啦，点击链接进入：${weddingUrl}`;

    // Socket 全局广播
    if (io) {
      io.emit('system:notification', {
        type: 'WEDDING_NOTICE',
        title: isStarting ? '💒 婚礼盛大开场' : '💒 婚礼预约提醒',
        message: noticeText,
        link: `/wedding/${weddingId}`,
        weddingId
      });
    }

    // 邮件通知给相关用户/宾客
    const template = emailTemplates.weddingNotice({ groomName, brideName, weddingId, isStarting });
    for (const email of userEmails) {
      if (email && email.includes('@')) {
        try {
          await emailService.sendVerificationCodeEmail(email, noticeText);
        } catch (e) {
          console.error(`❌ [NotificationEngine] 婚礼邮件发送给 ${email} 失败:`, e.message);
        }
      }
    }
  }

  /**
   * 2. 好友系统通知
   */
  async notifyFriendEvent(io, { targetUserId, senderName, type = 'request', targetEmail }) {
    if (io) {
      io.to(`user_${targetUserId}`).emit('system:notification', {
        type: 'FRIEND_NOTICE',
        title: type === 'request' ? '👤 新好友申请' : '🎉 好友已通过',
        message: type === 'request' ? `${senderName} 请求添加您为好友` : `${senderName} 已同意您的好友申请`,
        link: '/chat'
      });
    }

    if (targetEmail && targetEmail.includes('@')) {
      const template = emailTemplates.friendNotice({ senderName, type });
      // 如果需要扩展真实发信，可直接调 emailService
    }
  }

  /**
   * 3. 群组管理通知
   */
  async notifyGroupEvent(io, { targetUserId, groupName, applicantName, status = 'apply' }) {
    if (io) {
      io.to(`user_${targetUserId}`).emit('system:notification', {
        type: 'GROUP_NOTICE',
        title: status === 'apply' ? '👥 入群申请' : '👥 审核结果',
        message: status === 'apply' ? `${applicantName} 申请加入群组【${groupName}】` : `您加入【${groupName}】申请：${status === 'approved' ? '已通过' : '被拒绝'}`,
        link: '/chat'
      });
    }
  }

  /**
   * 4. 系统通知与奖励发放
   */
  async notifySystemNotice(io, { targetUserId, title, content, rewardText }) {
    if (io) {
      if (targetUserId) {
        io.to(`user_${targetUserId}`).emit('system:notification', {
          type: 'SYSTEM_NOTICE',
          title: title || '📢 官方公告',
          message: content,
          rewardText
        });
      } else {
        io.emit('system:notification', {
          type: 'SYSTEM_NOTICE',
          title: title || '📢 官方公告',
          message: content,
          rewardText
        });
      }
    }
  }

  /**
   * 5. 动态点赞 / 评论 / @ 通知
   */
  async notifyPostEvent(io, { targetUserId, actorName, actionType = 'like', postSummary, postId }) {
    if (io && targetUserId) {
      const actionMap = { like: '点赞了你的动态', comment: '评论了你的动态', mention: '在动态中 @ 了你' };
      io.to(`user_${targetUserId}`).emit('system:notification', {
        type: 'POST_NOTICE',
        title: `💬 ${actorName}`,
        message: `${actorName} ${actionMap[actionType] || '退出了回应'}`,
        link: `/post/${postId}`
      });
    }
  }
}

module.exports = new NotificationEngine();
