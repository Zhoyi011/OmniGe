// server/src/services/emailTemplates.js

/**
 * 万物阁全能邮件 HTML 模板渲染引擎
 */
function renderEmailTemplate({ title, subtitle, contentHtml, actionButtonText, actionButtonUrl }) {
  const baseDomain = 'https://omnige.vercel.app';
  const buttonLink = actionButtonUrl ? (actionButtonUrl.startsWith('http') ? actionButtonUrl : `${baseDomain}${actionButtonUrl}`) : baseDomain;

  return `
  <div style="background-color: #0f172a; padding: 40px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f8fafc;">
    <div style="max-width: 540px; margin: 0 auto; background: linear-gradient(135deg, #1e293b, #0f172a); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 24px; padding: 32px; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5); text-align: left;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="background: linear-gradient(to right, #ec4899, #a855f7, #6366f1); -webkit-background-clip: text; -webkit-text-fill-color: transparent; font-size: 26px; font-weight: 800; margin: 0;">${title}</h1>
        ${subtitle ? `<p style="color: #94a3b8; font-size: 13px; margin-top: 6px;">${subtitle}</p>` : ''}
      </div>
      <div style="background: rgba(15, 23, 42, 0.6); border-radius: 18px; padding: 24px; border: 1px solid rgba(255, 255, 255, 0.08);">
        ${contentHtml}
      </div>
      ${actionButtonText ? `
      <div style="text-align: center; margin-top: 28px;">
        <a href="${buttonLink}" style="display: inline-block; background: linear-gradient(135deg, #ec4899, #8b5cf6); color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 9999px; box-shadow: 0 4px 14px rgba(236, 72, 153, 0.4);">
          ${actionButtonText}
        </a>
      </div>
      ` : ''}
      <div style="margin-top: 28px; text-align: center; color: #64748b; font-size: 11px; border-t: 1px dashed rgba(255,255,255,0.1); padding-top: 16px;">
        © 万物阁 OmniGe Studio · https://omnige.vercel.app
      </div>
    </div>
  </div>
  `;
}

module.exports = {
  // 1. 婚礼预约与开场通知
  weddingNotice: ({ groomName, brideName, weddingId, isStarting = true }) => {
    const title = isStarting ? '💒 盛大婚礼正式开始！' : '💒 婚礼即将在 5 分钟后开始';
    const subtitle = `【${groomName} & ${brideName}】的世纪婚礼现场`;
    const weddingUrl = `https://omnige.vercel.app/wedding/${weddingId}`;
    const contentHtml = `
      <p style="color: #e2e8f0; font-size: 15px; line-height: 1.6; margin: 0 0 12px 0;">
        亲爱的贵宾：
      </p>
      <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">
        【<strong>${groomName}</strong> & <strong>${brideName}</strong>】的婚礼现在正式开始啦！
      </p>
      <p style="color: #f472b6; font-size: 13px; background: rgba(236,72,153,0.1); padding: 12px; border-radius: 12px; border-left: 4px solid #ec4899; margin-top: 14px;">
        点击下方链接进入婚礼大殿，现场体验 AI 司仪主持、电子手写签到与天降喜糖分享喜气！<br/>
        <a href="${weddingUrl}" style="color: #ec4899; word-break: break-all;">${weddingUrl}</a>
      </p>
    `;
    return {
      subject: `【万物阁婚礼喜帖】【${groomName} & ${brideName}】的婚礼正式开始`,
      html: renderEmailTemplate({
        title,
        subtitle,
        contentHtml,
        actionButtonText: '进入婚礼大殿',
        actionButtonUrl: `/wedding/${weddingId}`
      })
    };
  },

  // 2. 好友系统通知
  friendNotice: ({ senderName, type = 'request' }) => {
    const isReq = type === 'request';
    const title = isReq ? '👤 新的好友申请通知' : '🎉 好友申请已通过';
    const contentHtml = isReq
      ? `<p style="color: #cbd5e1; font-size: 14px;">用户 <strong>${senderName}</strong> 请求添加您为好友，快登录万物阁进行回复吧！</p>`
      : `<p style="color: #cbd5e1; font-size: 14px;"><strong>${senderName}</strong> 已同意您的好友申请，你们现在可以开启私聊与互动啦！</p>`;
    return {
      subject: `【万物阁好友通知】${title}`,
      html: renderEmailTemplate({
        title,
        contentHtml,
        actionButtonText: '查看好友关系',
        actionButtonUrl: '/chat'
      })
    };
  },

  // 3. 群组管理通知
  groupNotice: ({ groupName, applicantName, status = 'apply' }) => {
    const title = status === 'apply' ? '👥 群组加入申请' : '👥 群组审核通知';
    const contentHtml = status === 'apply'
      ? `<p style="color: #cbd5e1; font-size: 14px;">用户 <strong>${applicantName}</strong> 申请加入您的群组【<strong>${groupName}</strong>】。</p>`
      : `<p style="color: #cbd5e1; font-size: 14px;">您申请加入群组【<strong>${groupName}</strong>】的结果：${status === 'approved' ? '✅ 已通过' : '❌ 未通过'}</p>`;
    return {
      subject: `【万物阁群组通知】${title}`,
      html: renderEmailTemplate({
        title,
        contentHtml,
        actionButtonText: '打开群聊',
        actionButtonUrl: '/chat'
      })
    };
  },

  // 4. 系统通知
  systemNotice: ({ title = '📢 官方系统通知', content, rewardText }) => {
    const contentHtml = `
      <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">${content}</p>
      ${rewardText ? `<div style="margin-top: 14px; background: rgba(234,179,8,0.1); border: 1px solid rgba(234,179,8,0.3); padding: 10px 16px; border-radius: 12px; color: #facc15; font-size: 13px; font-weight: bold;">🎁 系统奖励：${rewardText}</div>` : ''}
    `;
    return {
      subject: `【万物阁】${title}`,
      html: renderEmailTemplate({
        title,
        contentHtml,
        actionButtonText: '查看详情',
        actionButtonUrl: '/'
      })
    };
  },

  // 5. 动态通知
  postNotice: ({ actorName, actionType = 'like', postSummary }) => {
    const actionText = actionType === 'like' ? '点赞了你的动态' : actionType === 'comment' ? '评论了你的动态' : '在动态中 @ 了你';
    const title = `💬 ${actorName} ${actionText}`;
    const contentHtml = `
      <p style="color: #cbd5e1; font-size: 14px;"><strong>${actorName}</strong> ${actionText}：</p>
      <blockquote style="margin: 10px 0; padding: 10px 14px; background: rgba(0,0,0,0.3); border-left: 3px solid #8b5cf6; color: #94a3b8; font-size: 13px;">
        ${postSummary || '查看动态原文...'}
      </blockquote>
    `;
    return {
      subject: `【万物阁动态通知】${actorName} ${actionText}`,
      html: renderEmailTemplate({
        title,
        contentHtml,
        actionButtonText: '前往动态',
        actionButtonUrl: '/'
      })
    };
  }
};
