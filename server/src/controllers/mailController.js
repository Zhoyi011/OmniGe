const Notification = require('../models/Notification');
const { verifyToken } = require('../middlewares/authMiddleware');

function getUserId(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const token = authHeader.split(' ')[1];
  if (!token) return null;
  const decoded = verifyToken(token);
  return decoded ? decoded.userId : null;
}

// 1. 获取邮件与通知列表
exports.getMails = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.json({ success: true, notifications: [], mails: [], unreadCount: 0 });

    const notifications = await Notification.find({ userId })
      .sort({ createdAt: -1 })
      .limit(100);
    const unreadCount = notifications.filter(n => !n.read).length;

    res.json({
      success: true,
      notifications,
      mails: notifications,
      unreadCount
    });
  } catch (err) {
    console.error('❌ [getMails] Error:', err);
    res.json({ success: true, notifications: [], mails: [], unreadCount: 0 });
  }
};

// 2. 标记单条已读
exports.markRead = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: '未登录' });

    await Notification.findOneAndUpdate(
      { _id: req.params.id, userId },
      { $set: { read: true } }
    );
    res.json({ success: true, message: '已标记为已读' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 3. 一键标记所有已读
exports.markAllRead = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: '未登录' });

    await Notification.updateMany(
      { userId, read: false },
      { $set: { read: true } }
    );
    res.json({ success: true, message: '已全量标记为已读' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 4. 单条邮件/通知彻底删除落盘 (MongoDB Persistence)
exports.deleteMail = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: '未登录' });

    const mailId = req.params.id;
    await Notification.findOneAndDelete({ _id: mailId, userId });

    res.json({ success: true, message: '已永久从云端移除' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 5. 清空已读邮件彻底落盘
exports.deleteReadMails = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: '未登录' });

    await Notification.deleteMany({ userId, read: true });

    res.json({ success: true, message: '所有已读邮件已永久从云端移除' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 6. 清空全量邮件彻底落盘
exports.deleteAllMails = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: '未登录' });

    await Notification.deleteMany({ userId });

    res.json({ success: true, message: '全量邮件已永久从云端移除' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 7. 批量删除指定邮件 IDs 彻底落盘
exports.batchDeleteMails = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: '未登录' });

    const { ids } = req.body || {};
    if (Array.isArray(ids) && ids.length > 0) {
      await Notification.deleteMany({ _id: { $in: ids }, userId });
    }

    res.json({ success: true, message: '所选邮件已永久从云端移除' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
