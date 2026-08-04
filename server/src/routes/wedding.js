const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const Wedding = require('../models/Wedding');
const User = require('../models/User');
const UserStats = require('../models/UserStats');
const { authMiddleware } = require('../middlewares/authMiddleware');

const notificationEngine = require('../services/notificationEngine');

// 针对高频发喜糖/签到/祝福接口设置防刷限流器
const actionLimiter = rateLimit({
  windowMs: 5000, // 5秒
  max: 10, // 最多10次请求
  message: { success: false, message: '操作太频繁啦，请稍后重试' },
  standardHeaders: true,
  legacyHeaders: false
});

// 内存单例锁 (处理抢喜糖并发冲突)
const candyClaimLocks = new Map();

/**
 * GET /api/wedding/list
 * 获取婚礼大厅列表（今日婚礼 / 我的婚礼）
 */
router.get('/list', async (req, res) => {
  try {
    const weddings = await Wedding.find()
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('groom', 'displayName username avatar level email')
      .populate('bride', 'displayName username avatar level email')
      .populate('roomId', 'name avatar');

    return res.json({
      success: true,
      weddings
    });
  } catch (error) {
    console.error('❌ [wedding.js] 获取婚礼列表失败:', error);
    return res.status(500).json({ success: false, message: '获取婚礼列表失败' });
  }
});

/**
 * GET /api/wedding/detail/:id
 * 获取指定婚礼详情或最新活动婚礼
 */
router.get('/detail/:id', async (req, res) => {
  try {
    const { id } = req.params;
    let wedding = null;

    if (id === 'latest' || id === 'active') {
      wedding = await Wedding.findOne({ status: { $ne: 'completed' } })
        .sort({ createdAt: -1 })
        .populate('groom', 'displayName username avatar level email')
        .populate('bride', 'displayName username avatar level email')
        .populate('roomId', 'name avatar');

      if (!wedding) {
        // 查找最近举办过的任何婚礼
        wedding = await Wedding.findOne()
          .sort({ createdAt: -1 })
          .populate('groom', 'displayName username avatar level email')
          .populate('bride', 'displayName username avatar level email')
          .populate('roomId', 'name avatar');
      }
    } else if (mongoose.Types.ObjectId.isValid(id)) {
      wedding = await Wedding.findById(id)
        .populate('groom', 'displayName username avatar level email')
        .populate('bride', 'displayName username avatar level email')
        .populate('roomId', 'name avatar');
    }

    if (!wedding) {
      return res.json({
        success: true,
        wedding: null,
        message: '暂无进行中的婚礼大厅'
      });
    }

    return res.json({
      success: true,
      wedding
    });
  } catch (error) {
    console.error('❌ [wedding.js] 获取婚礼详情失败:', error);
    return res.status(500).json({ success: false, message: '服务器错误，无法加载婚礼数据' });
  }
});

/**
 * POST /api/wedding/create
 * 发起/更新婚礼
 */
router.post('/create', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const { groomId, brideId, title, weddingTitle, vows, customVows, venueTheme, ringType, weddingDate, scheduledTime, roomId, bgmUrl } = req.body;

    const actualGroom = groomId || userId;
    const actualBride = brideId || userId;

    if (!actualGroom || !actualBride) {
      return res.status(400).json({ success: false, message: '请选择婚礼的两位新人' });
    }

    const finalTitle = weddingTitle || title || '盛大婚礼庆典';
    const finalVows = customVows || vows || '无论贫穷富贵，生老病死，我都将执子之手，与子偕老。';
    const finalTime = scheduledTime ? new Date(scheduledTime) : (weddingDate ? new Date(weddingDate) : new Date());

    let wedding = await Wedding.create({
      groom: actualGroom,
      bride: actualBride,
      title: finalTitle,
      weddingTitle: finalTitle,
      vows: finalVows,
      customVows: finalVows,
      venueTheme: venueTheme || '梦幻粉色圣殿',
      ringType: ringType || '草莓藤蔓戒指',
      weddingDate: finalTime,
      scheduledTime: finalTime,
      roomId: roomId && mongoose.Types.ObjectId.isValid(roomId) ? roomId : undefined,
      bgmUrl: bgmUrl || 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3',
      status: 'ongoing',
      ceremonyStage: 'waiting_for_couple',
      groomConfirmed: false,
      brideConfirmed: false,
      photos: [
        {
          url: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
          caption: '执子之手，与子偕老',
          likes: 520
        },
        {
          url: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1200&q=80',
          caption: '相遇是最美的篇章',
          likes: 1314
        }
      ]
    });

    wedding = await Wedding.findById(wedding._id)
      .populate('groom', 'displayName username avatar level email')
      .populate('bride', 'displayName username avatar level email');

    // 触发 notificationEngine
    const io = req.app.get('io');
    if (io) {
      io.emit('wedding:created', { weddingId: wedding._id, wedding });
    }

    notificationEngine.notifyWeddingEvent(io, {
      groom: wedding.groom,
      bride: wedding.bride,
      weddingId: wedding._id,
      isStarting: false,
      userEmails: [wedding.groom?.email, wedding.bride?.email]
    });

    return res.json({
      success: true,
      message: '婚礼成功创建/预约！',
      wedding
    });
  } catch (error) {
    console.error('❌ [wedding.js] 创建婚礼失败:', error);
    return res.status(500).json({ success: false, message: '创建婚礼失败' });
  }
});

/**
 * POST /api/wedding/confirm-start
 * 双新人准备就绪确认锁 (Dual Confirmation Lock)
 * 当且仅当 groomConfirmed === true 且 brideConfirmed === true 时，启动 AI 司仪开场
 */
router.post('/confirm-start', authMiddleware, async (req, res) => {
  try {
    const userId = (req.user.id || req.user._id).toString();
    const { weddingId } = req.body;

    if (!weddingId || !mongoose.Types.ObjectId.isValid(weddingId)) {
      return res.status(400).json({ success: false, message: '无效的婚礼ID' });
    }

    let wedding = await Wedding.findById(weddingId)
      .populate('groom', 'displayName username avatar level email')
      .populate('bride', 'displayName username avatar level email');

    if (!wedding) {
      return res.status(404).json({ success: false, message: '婚礼不存在' });
    }

    const groomIdStr = wedding.groom?._id?.toString() || wedding.groom?.toString();
    const brideIdStr = wedding.bride?._id?.toString() || wedding.bride?.toString();

    if (userId !== groomIdStr && userId !== brideIdStr) {
      return res.status(403).json({ success: false, message: '只有新郎或新娘本人可以点击准备就绪' });
    }

    if (userId === groomIdStr) {
      wedding.groomConfirmed = true;
    }
    if (userId === brideIdStr) {
      wedding.brideConfirmed = true;
    }

    // 双新人确认就绪判定
    const bothConfirmed = wedding.groomConfirmed && wedding.brideConfirmed;
    if (bothConfirmed) {
      wedding.ceremonyStage = 'welcome';
      wedding.status = 'ongoing';
    }

    await wedding.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('wedding:confirmation-updated', {
        weddingId: wedding._id,
        groomConfirmed: wedding.groomConfirmed,
        brideConfirmed: wedding.brideConfirmed,
        ceremonyStage: wedding.ceremonyStage,
        bothConfirmed
      });

      if (bothConfirmed) {
        const groomName = wedding.groom?.displayName || wedding.groom?.username || '新郎';
        const brideName = wedding.bride?.displayName || wedding.bride?.username || '新娘';

        // 广播 AI 司仪台词
        io.emit('wedding:stage-changed', {
          weddingId: wedding._id,
          stage: 'welcome',
          mcSpeech: `🎉 礼炮鸣响！【${groomName}】与【${brideName}】已双双准备就绪！万物阁世纪婚礼仪式现在正式开始！`
        });

        // 全服通知
        notificationEngine.notifyWeddingEvent(io, {
          groom: wedding.groom,
          bride: wedding.bride,
          weddingId: wedding._id,
          isStarting: true,
          userEmails: [wedding.groom?.email, wedding.bride?.email]
        });
      }
    }

    return res.json({
      success: true,
      message: bothConfirmed ? '两位新人已全部就绪，婚礼正式开始！' : '准备就绪点亮！等待另一半确认...',
      wedding,
      bothConfirmed
    });
  } catch (error) {
    console.error('❌ [wedding.js] 确认准备就绪失败:', error);
    return res.status(500).json({ success: false, message: '操作失败' });
  }
});

/**
 * POST /api/wedding/bless
 * 嘉宾送上祝贺或礼物
 */
router.post('/bless', authMiddleware, actionLimiter, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const { weddingId, message, giftType } = req.body;

    if (!weddingId || !mongoose.Types.ObjectId.isValid(weddingId)) {
      return res.status(400).json({ success: false, message: '无效的婚礼ID' });
    }

    const wedding = await Wedding.findById(weddingId);
    if (!wedding) {
      return res.status(404).json({ success: false, message: '婚礼不存在' });
    }

    const sender = await User.findById(userId);
    if (!sender) {
      return res.status(404).json({ success: false, message: '用户不存在' });
    }

    // 处理扣费礼物
    let cost = 0;
    if (giftType === 'flower') cost = 10;
    else if (giftType === 'ring') cost = 99;
    else if (giftType === 'diamond') cost = 520;

    if (cost > 0) {
      if ((sender.diamonds || 0) < cost) {
        return res.status(400).json({ success: false, message: `钻石不足，赠送该礼物需要 ${cost} 钻石` });
      }
      sender.diamonds -= cost;
      await sender.save();
    }

    const newBlessing = {
      user: sender._id,
      userName: sender.displayName || sender.username || '嘉宾',
      userAvatar: sender.avatar || '',
      message: message || '祝两位新人百年好合，永结同心！',
      giftType: giftType || 'blessing',
      createdAt: new Date()
    };

    wedding.blessings.push(newBlessing);
    await wedding.save();

    // Socket.IO 广播实时祝福
    const io = req.app.get('io');
    if (io) {
      io.emit('wedding:new-blessing', {
        weddingId: wedding._id,
        blessing: newBlessing
      });
    }

    return res.json({
      success: true,
      message: '祝福已成功送到！',
      blessing: newBlessing,
      remainingDiamonds: sender.diamonds
    });
  } catch (error) {
    console.error('❌ [wedding.js] 发送祝福失败:', error);
    return res.status(500).json({ success: false, message: '发送祝福失败' });
  }
});

/**
 * POST /api/wedding/sign-guestbook
 * 电子手写签到与寄语
 */
router.post('/sign-guestbook', authMiddleware, actionLimiter, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const { weddingId, name, signatureImg, message } = req.body;

    if (!weddingId || !mongoose.Types.ObjectId.isValid(weddingId)) {
      return res.status(400).json({ success: false, message: '婚礼ID无效' });
    }

    const wedding = await Wedding.findById(weddingId);
    if (!wedding) {
      return res.status(404).json({ success: false, message: '婚礼未找到' });
    }

    const user = await User.findById(userId);
    const guestName = name || (user ? (user.displayName || user.username) : '贵宾');

    const entry = {
      user: userId,
      name: guestName,
      signatureImg: signatureImg || '',
      message: message || '新婚快乐，永浴爱河！',
      createdAt: new Date()
    };

    wedding.guestBook.push(entry);
    await wedding.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('wedding:guest-signed', {
        weddingId: wedding._id,
        entry
      });
    }

    return res.json({
      success: true,
      message: '手写签到成功！',
      entry
    });
  } catch (error) {
    console.error('❌ [wedding.js] 签到失败:', error);
    return res.status(500).json({ success: false, message: '手写签到失败' });
  }
});

/**
 * POST /api/wedding/drop-candy
 * 开启天降喜糖/红包散福
 */
router.post('/drop-candy', authMiddleware, async (req, res) => {
  try {
    const { weddingId, totalCount = 20, totalDiamonds = 200 } = req.body;

    if (!weddingId || !mongoose.Types.ObjectId.isValid(weddingId)) {
      return res.status(400).json({ success: false, message: '婚礼ID无效' });
    }

    const wedding = await Wedding.findById(weddingId);
    if (!wedding) {
      return res.status(404).json({ success: false, message: '婚礼未找到' });
    }

    wedding.candyPool = {
      totalCount: Number(totalCount) || 20,
      remainingDiamonds: Number(totalDiamonds) || 200,
      claimedUsers: []
    };
    wedding.candyDropCount = (wedding.candyDropCount || 0) + 1;
    wedding.ceremonyStage = 'candy_drop';
    await wedding.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('wedding:candy-burst', {
        weddingId: wedding._id,
        totalCount,
        totalDiamonds,
        message: '新人天降甜蜜喜糖！快来抢喜糖分享喜气啦！'
      });
      io.emit('wedding:stage-changed', {
        weddingId: wedding._id,
        stage: 'candy_drop'
      });
    }

    return res.json({
      success: true,
      message: '天降喜糖已盛大开启！',
      candyPool: wedding.candyPool
    });
  } catch (error) {
    console.error('❌ [wedding.js] 撒喜糖失败:', error);
    return res.status(500).json({ success: false, message: '撒喜糖失败' });
  }
});

/**
 * POST /api/wedding/claim-candy
 * 嘉宾抢喜糖/分享喜气
 */
router.post('/claim-candy', authMiddleware, actionLimiter, async (req, res) => {
  const userId = req.user.id || req.user._id;
  const { weddingId } = req.body;

  if (!weddingId || !mongoose.Types.ObjectId.isValid(weddingId)) {
    return res.status(400).json({ success: false, message: '婚礼ID无效' });
  }

  // 内存锁：防并发双重抢糖
  const lockKey = `${weddingId}:${userId}`;
  if (candyClaimLocks.get(lockKey)) {
    return res.status(400).json({ success: false, message: '正在抢喜糖中，请勿重复操作' });
  }

  candyClaimLocks.set(lockKey, true);

  try {
    const wedding = await Wedding.findById(weddingId);
    if (!wedding || !wedding.candyPool) {
      return res.status(400).json({ success: false, message: '当前没有可以抢的喜糖哦' });
    }

    const { claimedUsers, remainingDiamonds, totalCount } = wedding.candyPool;

    // 检查是否已抢过
    const hasClaimed = claimedUsers.some(u => u.user.toString() === userId.toString());
    if (hasClaimed) {
      return res.status(400).json({ success: false, message: '你已经抢过这次的喜糖啦，留给其他贵宾吧~' });
    }

    if (claimedUsers.length >= totalCount || remainingDiamonds <= 0) {
      return res.status(400).json({ success: false, message: '喜糖已被抢光啦，感谢祝福！' });
    }

    // 计算随机喜糖金额 (5 ~ 30 钻石)
    const remainingSlots = totalCount - claimedUsers.length;
    let getAmount = Math.floor(Math.random() * 25) + 5;
    if (remainingSlots === 1) {
      getAmount = remainingDiamonds;
    } else {
      getAmount = Math.min(getAmount, remainingDiamonds);
    }

    getAmount = Math.max(1, getAmount);

    wedding.candyPool.remainingDiamonds -= getAmount;
    wedding.candyPool.claimedUsers.push({
      user: userId,
      amount: getAmount,
      claimedAt: new Date()
    });

    await wedding.save();

    // 给用户增加钻石
    const user = await User.findById(userId);
    if (user) {
      user.diamonds = (user.diamonds || 0) + getAmount;
      await user.save();
    }

    return res.json({
      success: true,
      message: `恭喜抢到喜糖！获得 ${getAmount} 钻石！`,
      amount: getAmount,
      remainingDiamonds: user ? user.diamonds : 0
    });
  } catch (error) {
    console.error('❌ [wedding.js] 抢喜糖失败:', error);
    return res.status(500).json({ success: false, message: '抢喜糖失败，请重试' });
  } finally {
    candyClaimLocks.delete(lockKey);
  }
});

/**
 * POST /api/wedding/photo/like
 * 甜蜜相册点赞
 */
router.post('/photo/like', authMiddleware, actionLimiter, async (req, res) => {
  try {
    const { weddingId, photoIndex } = req.body;
    const wedding = await Wedding.findById(weddingId);
    if (!wedding || !wedding.photos[photoIndex]) {
      return res.status(404).json({ success: false, message: '相片未找到' });
    }

    wedding.photos[photoIndex].likes = (wedding.photos[photoIndex].likes || 0) + 1;
    await wedding.save();

    return res.json({
      success: true,
      likes: wedding.photos[photoIndex].likes
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: '点赞失败' });
  }
});

/**
 * POST /api/wedding/photo/add
 * 添加照片到甜蜜相册
 */
router.post('/photo/add', authMiddleware, async (req, res) => {
  try {
    const { weddingId, url, caption } = req.body;
    if (!url) return res.status(400).json({ success: false, message: '请输入照片链接' });

    const wedding = await Wedding.findById(weddingId);
    if (!wedding) return res.status(404).json({ success: false, message: '婚礼不存在' });

    wedding.photos.push({
      url,
      caption: caption || '甜蜜瞬间',
      likes: 0
    });

    await wedding.save();

    return res.json({
      success: true,
      photos: wedding.photos
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: '添加相片失败' });
  }
});

/**
 * PUT /api/wedding/stage
 * 切换婚礼阶段
 */
router.put('/stage', authMiddleware, async (req, res) => {
  try {
    const { weddingId, stage } = req.body;
    const allowedStages = ['welcome', 'vows', 'rings', 'candy_drop', 'afterparty'];

    if (!allowedStages.includes(stage)) {
      return res.status(400).json({ success: false, message: '无效的婚礼阶段' });
    }

    const wedding = await Wedding.findById(weddingId);
    if (!wedding) return res.status(404).json({ success: false, message: '婚礼未找到' });

    wedding.ceremonyStage = stage;
    await wedding.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('wedding:stage-changed', {
        weddingId: wedding._id,
        stage
      });
    }

    return res.json({
      success: true,
      stage
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: '更新阶段失败' });
  }
});

module.exports = router;
