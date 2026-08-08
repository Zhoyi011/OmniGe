// ==================== 万物阁 后端服务 ====================
console.log('🚀 [app] 万物阁 后端服务启动中...');
console.log(`🕐 [app] 启动时间: ${new Date().toISOString()}`);

const express = require('express');
const mongoose = require('mongoose');
require('./utils/mongoose-fallback')(mongoose);
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const aiRoutes = require('./routes/ai');
const path = require('path');
const fs = require('fs');
const { sendDeploymentNotification } = require('./services/discordAlert');
const { verifyToken } = require('./middlewares/authMiddleware');
console.log('📦 [app] 依赖模块加载完成');

require('dotenv').config();
console.log('🔐 [app] 环境变量已加载');

// ===== 脏话过滤 =====
console.log('🔧 [app] 加载脏话过滤模块...');
const { filterMessage, isClean } = require('./services/contentFilter');
console.log('✅ [app] 脏话过滤模块加载完成');

const app = express();

// ========== 安全中间件导入 ==========
const {
  ipBlacklistMiddleware,
  rateLimitMiddleware,
  detectMaliciousUA,
  tokenBlacklistMiddleware,
  detectInjection,
  preventPathTraversal,
  securityHeaders,
  addToTokenBlacklist,
  getSecurityReport,
  getClientIp,
  isDeveloper,
  triggerAlert,
  CONFIG
} = require('./middlewares/securityMiddleware');

const { securityLogger } = require('./middlewares/securityLogger');

// ===== 中间件配置 =====
console.log('🔧 [app] 配置中间件...');

// 完全禁用 Helmet 的跨域策略
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  originAgentCluster: false,
}));

console.log('  ✅ Helmet 安全配置完成');

// CORS 配置
app.use(cors({
  origin: [
    'http://localhost:5173', 
    'http://localhost:3000', 
    'http://127.0.0.1:3000',
    'https://rp-chat-v1-0.vercel.app',
    'https://rp-chatv1-0.onrender.com',
    /\.vercel\.app$/,
    /\.onrender\.com$/,
    /\.run\.app$/
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Debug-Token', 'X-Debug-Code', 'X-Debug-Request']
}));
console.log('  ✅ CORS 配置完成');

app.options('*', cors());
app.use(express.json({ limit: '10mb' }));
console.log('  ✅ JSON 解析中间件配置完成');

// ========== mongo-sanitize 防注入与脱裤安全防护 ==========
let mongoSanitize;
try {
  mongoSanitize = require('mongo-sanitize');
} catch (e) {
  mongoSanitize = function sanitize(v) {
    if (v && typeof v === 'object') {
      for (const k in v) {
        if (/^\$/.test(k)) delete v[k];
        else sanitize(v[k]);
      }
    }
    return v;
  };
}
app.use((req, res, next) => {
  if (req.body) req.body = mongoSanitize(req.body);
  if (req.query) req.query = mongoSanitize(req.query);
  if (req.params) req.params = mongoSanitize(req.params);
  next();
});
console.log('  ✅ mongo-sanitize 防注入中间件配置完成');

// ========== 安全中间件注册（顺序很重要！）==========
console.log('🔒 [app] 注册安全中间件...');

app.use(securityHeaders);                    // 1. 安全响应头
app.use(ipBlacklistMiddleware);              // 2. IP 黑名单
app.use(detectMaliciousUA);                 // 3. 恶意 UA 检测
app.use(preventPathTraversal);              // 4. 路径遍历防护
app.use(tokenBlacklistMiddleware);          // 5. Token 黑名单
app.use(detectInjection);                   // 6. 注入攻击检测
app.use(securityLogger);                    // 7. 安全日志（全局中间件）
console.log('  ✅ 安全中间件注册完成');

// ===== 数据库连接配置 (HTTP 优先启动后再异步连接) =====
const connectDatabase = () => {
  console.log('📡 [app] 正在异步连接 MongoDB...');
  mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 30000,
    socketTimeoutMS: 45000,
    connectTimeoutMS: 30000
  })
  .then(async () => {
    console.log('✅ [MongoDB] 连接成功！');
    try {
      const SystemSettings = require('./models/SystemSettings');
      await SystemSettings.initDefaultSettings();
      
      const { forceDisableMaintenanceInDb, syncMaintenanceFromDb } = require('./middlewares/maintenanceMiddleware');
      await forceDisableMaintenanceInDb();
      await syncMaintenanceFromDb();
      
      // 定时每 5 分钟刷新一次内存维护状态
      setInterval(() => {
        syncMaintenanceFromDb().catch(() => {});
      }, 5 * 60 * 1000);
    } catch (err) {
      console.error('❌ [SystemSettings] 初始化失败:', err);
    }
    try {
      const { ensureNewbieChannel } = require('./utils/newbie-channel');
      await ensureNewbieChannel();
    } catch (err) {
      console.error('❌ [NewbieChannel] 初始化/自动加入失败:', err);
    }
    try {
      const { initShop } = require('./utils/initShop');
      await initShop();
    } catch (err) {
      console.error('❌ [initShop] 商城可销商品同步失败:', err);
    }
  })
  .catch(err => console.error('❌ [MongoDB] 连接失败:', err.message));
};

// ===== 健康检查 (支持 Render & Cloud Native Health Checks) =====
app.get(['/health', '/api/health', '/api/test'], (req, res) => {
  res.json({
    status: 'ok',
    message: '万物阁 API 运行正常!',
    timestamp: new Date().toISOString(),
    useMockDb: mongoose.__useMockDb,
    mongoConnected: mongoose.connection.readyState === 1
  });
});

// ===== 路由加载 =====
console.log('🔧 [app] 加载路由模块...');

const authRoutes = require('./routes/auth');
const personaRoutes = require('./routes/persona');
const roomRoutes = require('./routes/room');
const userRoutes = require('./routes/user');
const changelogRoutes = require('./routes/changelog');
const searchRoutes = require('./routes/search');
const diamondRoutes = require('./routes/diamond');
const translateRoutes = require('./routes/translate');
const aiPersonaRoutes = require('./routes/aiPersona');
const shopRoutes = require('./routes/shop');
const postRoutes = require('./routes/post');
const uploadRoutes = require('./routes/upload');
const securityRoutes = require('./routes/security');
const adminRoutes = require('./routes/admin');
const redeemRoutes = require('./routes/redeem');
const patRoutes = require('./routes/pat');
const friendRoutes = require('./routes/friend'); // 🔥 新增：好友路由
const privateChatRoutes = require('./routes/privateChat');
const musicRoutes = require('./routes/music');
const youtubeRoutes = require('./routes/youtube');
const emojiRoutes = require('./routes/emoji');
const giftRoutes = require('./routes/gift');
const redpacketRoutes = require('./routes/redpacket');
const guardianRoutes = require('./routes/guardian');
const novelRoutes = require('./routes/novel');
const lyricsRoutes = require('./routes/lyrics');
const statsRoutes = require('./routes/stats');
const feedbackRoutes = require('./routes/feedback');
const activityRoutes = require('./routes/activity');
const reportRoutes = require('./routes/report');
const userBehaviorRoutes = require('./routes/userBehavior');
const inviteRoutes = require('./routes/invite');
const weddingRoutes = require('./routes/wedding');
console.log('  ✅ 主要路由加载完成');

let voiceRoutes, linkPreviewRoutes;
try { voiceRoutes = require('./routes/voice'); console.log('  ✅ 语音房路由加载完成'); } catch (err) {}
try { linkPreviewRoutes = require('./routes/linkPreview'); console.log('  ✅ 链接预览路由加载完成'); } catch (err) {}

// ========== 调试授权 API ==========
const DebugAuth = require('./models/DebugAuth');

app.post('/api/debug/request', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];
    if (!token) return res.status(401).json({ error: '请先登录' });
    
    let decoded;
    try { decoded = verifyToken(token); } catch (e) { return res.status(401).json({ error: 'token无效' }); }
    
    const User = require('./models/User');
    const user = await User.findById(decoded.userId);
    if (!user || (user.role !== 'super_admin' && user.role !== 'owner')) {
      return res.status(403).json({ error: '没有调试权限' });
    }
    
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentCount = await DebugAuth.countDocuments({ userId: user._id, createdAt: { $gt: oneHourAgo } });
    if (recentCount >= 3) {
      return res.status(429).json({ error: '申请过于频繁，请稍后再试' });
    }
    
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    
    const debugAuth = new DebugAuth({ code, userId: user._id, expiresAt });
    await debugAuth.save();
    
    res.json({
      success: true,
      message: '验证码已生成',
      code: process.env.NODE_ENV === 'development' ? code : undefined,
      expiresIn: 5 * 60
    });
  } catch (error) {
    console.error('申请调试码失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

app.post('/api/debug/verify', async (req, res) => {
  try {
    const { code } = req.body;
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];
    if (!token) return res.status(401).json({ error: '请先登录' });
    
    let decoded;
    try { decoded = verifyToken(token); } catch (e) { return res.status(401).json({ error: 'token无效' }); }
    
    const debugAuth = await DebugAuth.findOne({ code, userId: decoded.userId, isUsed: false, expiresAt: { $gt: new Date() } });
    if (!debugAuth) return res.status(403).json({ error: '验证码无效或已过期' });
    
    debugAuth.isUsed = true;
    debugAuth.usedAt = new Date();
    await debugAuth.save();
    
    const crypto = require('crypto');
    const sessionToken = crypto.randomBytes(32).toString('hex');
    
    const debugSessions = new Map();
    debugSessions.set(sessionToken, {
      userId: decoded.userId,
      expiresAt: Date.now() + 30 * 60 * 1000,
      createdAt: Date.now()
    });
    
    res.json({
      success: true,
      debugToken: sessionToken,
      expiresIn: 30 * 60,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString()
    });
  } catch (error) {
    console.error('验证调试码失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

app.post('/api/debug/revoke', async (req, res) => {
  const { sessionToken } = req.body;
  res.json({ success: true });
});

// ========== 维护模式中间件 ==========
const { maintenanceMiddleware } = require('./middlewares/maintenanceMiddleware');
app.use('/api', maintenanceMiddleware);

// ========== API 路由（应用频率限制）==========
console.log('🔧 [app] 注册 API 路由...');

// 调大限制并增加 JSON 格式响应
const createRateLimit = (max, windowMs = 60 * 1000) => rateLimit({
  windowMs,
  max: (process.env.NODE_ENV !== 'production' || !process.env.NODE_ENV) ? 10000 : Math.max(max, 5000),
  keyGenerator: (req) => getClientIp(req),
  message: { error: '系统繁忙，请求过于频繁，请稍后再试', code: 'RATE_LIMIT_EXCEEDED' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // 1. 沙箱/开发环境/开发者请求放行
    if (process.env.NODE_ENV !== 'production' || !process.env.NODE_ENV || (typeof isDeveloper === 'function' && isDeveloper(req))) {
      return true;
    }
    // 2. 轮询及后台状态路由白名单放行
    const url = req.originalUrl || req.url || req.path || '';
    if (
      url.includes('/maintenance/status') || 
      url.includes('/health') || 
      url.includes('/test') ||
      url.includes('/unread-total') ||
      url.includes('/stats') ||
      url.includes('/user-behavior') ||
      url.includes('/notifications') ||
      url.includes('/friend/requests') ||
      url.includes('/friend/list')
    ) {
      return true;
    }
    return false;
  }
});

const standardLimit = createRateLimit(3000);
const strictLimit = createRateLimit(1000);
const uploadLimit = createRateLimit(300);
const adminLimit = createRateLimit(3000);

app.use('/api/auth', strictLimit, authRoutes);
app.use('/api/persona', standardLimit, personaRoutes);
app.use('/api/room', standardLimit, roomRoutes);
app.use('/api/user', standardLimit, userRoutes);
app.use('/api/changelog', strictLimit, changelogRoutes);
app.use('/api/webhooks/discord-changelog', changelogRoutes);
app.use('/api/search', standardLimit, searchRoutes);
app.use('/api/diamond', standardLimit, diamondRoutes);
app.use('/api/translate', standardLimit, translateRoutes);
app.use('/api/ai', standardLimit, aiRoutes);
app.use('/api/ai-persona', standardLimit, aiPersonaRoutes);
app.use('/api/shop', standardLimit, shopRoutes);
app.use('/api/post', standardLimit, postRoutes);
app.use('/api/upload', uploadLimit, uploadRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/redeem', redeemRoutes);
app.use('/api/admin', adminLimit, adminRoutes);
app.use('/api/user', adminLimit, userRoutes);
app.use('/api/pat', patRoutes);
app.use('/api/friend', standardLimit, friendRoutes); // 🔥 新增：好友路由
app.use('/api/private-chat', privateChatRoutes); // 🔥 新增：私聊路由
app.use('/api/music', musicRoutes);
app.use('/api/youtube', youtubeRoutes);
app.use('/api/emoji', emojiRoutes);
app.use('/api/gift', standardLimit, giftRoutes);
app.use('/api/redpacket', standardLimit, redpacketRoutes);
app.use('/api/guardian', standardLimit, guardianRoutes);
app.use('/api/novel', novelRoutes);
app.use('/api/lyrics', lyricsRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/feedback', standardLimit, feedbackRoutes);
app.use('/api/activity', standardLimit, activityRoutes);
app.use('/api/report', standardLimit, reportRoutes);
app.use('/api/user-behavior', standardLimit, userBehaviorRoutes);
app.use('/api/invite', strictLimit, inviteRoutes);
app.use('/api/wedding', standardLimit, weddingRoutes);
if (voiceRoutes) app.use('/api/voice', standardLimit, voiceRoutes);
if (linkPreviewRoutes) app.use('/api/link-preview', standardLimit, linkPreviewRoutes);

console.log('  ✅ 所有路由注册完成');

// ===== 安全报告端点 =====
app.get('/api/admin/security/report', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];
    if (!token) return res.status(401).json({ error: '请先登录' });
    
    let decoded;
    try { decoded = verifyToken(token); } catch (e) { return res.status(401).json({ error: 'token无效' }); }
    
    const User = require('./models/User');
    const user = await User.findById(decoded.userId);
    if (!user || (user.role !== 'super_admin' && user.role !== 'owner')) {
      return res.status(403).json({ error: '需要超级管理员权限' });
    }
    
    const report = getSecurityReport();
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Content-Disposition', 'attachment; filename="security_report.txt"');
    res.send(report);
  } catch (error) {
    console.error('生成安全报告失败:', error);
    res.status(500).json({ error: '生成报告失败' });
  }
});

// ===== 安全警报接收端点 =====
app.post('/api/security/alert', async (req, res) => {
  const { type, details, url, userAgent } = req.body;
  const ip = getClientIp(req);
  
  console.warn(`⚠️ 安全警报: ${type} - ${details} - IP: ${ip}`);
  
  try {
    fs.appendFileSync('/tmp/frontend_alerts.log', JSON.stringify({
      type, details, url, userAgent, ip, timestamp: new Date().toISOString()
    }) + '\n');
  } catch (e) {}
  
  res.json({ received: true });
});

// ===== 通知与消息真实端点 (连接 Notification 模型) =====
const Notification = require('./models/Notification');

app.get('/api/notifications', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.json({ success: true, notifications: [], unreadCount: 0 });
    const token = authHeader.split(' ')[1];
    const { verifyToken } = require('./middlewares/authMiddleware');
    const decoded = verifyToken(token);
    if (!decoded || !decoded.userId) return res.json({ success: true, notifications: [], unreadCount: 0 });

    const notifications = await Notification.find({ userId: decoded.userId }).sort({ createdAt: -1 }).limit(100);
    const unreadCount = notifications.filter(n => !n.read).length;

    res.json({ success: true, notifications, unreadCount });
  } catch (err) {
    res.json({ success: true, notifications: [], unreadCount: 0 });
  }
});

app.put('/api/notifications/read-all', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.json({ success: true });
    const token = authHeader.split(' ')[1];
    const { verifyToken } = require('./middlewares/authMiddleware');
    const decoded = verifyToken(token);
    if (decoded && decoded.userId) {
      await Notification.updateMany({ userId: decoded.userId, read: false }, { $set: { read: true } });
    }
    res.json({ success: true });
  } catch (err) {
    res.json({ success: true });
  }
});

app.put('/api/notifications/:id/read', async (req, res) => {
  try {
    await Notification.findByIdAndUpdate(req.params.id, { $set: { read: true } });
    res.json({ success: true });
  } catch (err) {
    res.json({ success: true });
  }
});

// ===== 404 处理 =====
app.use((req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

// ===== 错误处理 =====
app.use((err, req, res, next) => {
  console.error('❌ [Error] 服务器错误:', err);
  res.status(500).json({ error: err.message || '服务器内部错误' });
});

// ===== 启动服务器 (优先开启 HTTP 监听，再进行数据库握手) =====
const PORT = process.env.BACKEND_PORT || (process.env.PORT && process.env.PORT !== '3000' ? process.env.PORT : 5000);
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 [HTTP] 服务器已优先开启监听: http://0.0.0.0:${PORT}`);
  connectDatabase();
});

// ===== 定时检查维护计划 =====
const checkSchedulesInterval = setInterval(async () => {
  try {
    const checkRes = await fetch(`http://localhost:${PORT}/api/admin/maintenance/check-schedules`, {
      method: 'POST'
    });
  } catch (error) {
    // 忽略错误
  }
}, 1 * 60 * 1000); // 每1分钟检查一次
console.log('  ✅ 维护计划定时检查已启动（每1分钟）');

// ===== Socket.IO 配置 =====
const io = require('socket.io')(server, {
  cors: {
    origin: ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:3000', 'https://rp-chat-v1-0.vercel.app', 'https://rp-chatv1-0.onrender.com', /\.vercel\.app$/, /\.run\.app$/],
    methods: ["GET", "POST"],
    credentials: true
  },
  transports: ['websocket', 'polling']
});

// 🔥 关键：将 io 实例挂载到 app，供路由使用
app.set('io', io);

// 🔥 新增：导入 socketHelper 并设置 io 实例
const { setIo } = require('./utils/socketHelper');
setIo(io);
console.log('✅ [app] Socket.IO 实例已注册到 socketHelper');

// 🔥 注册语音房 Socket 处理器
const voiceSocketHandler = require('./services/voiceSocketHandler');

// 注意：不再导出 emitToUser，改用 socketHelper 中的

const onlineUsers = new Map();
const roomOnlineCount = new Map();
const voiceRooms = new Map();

// Socket.IO 维护模式中间件
const socketMaintenanceMiddleware = (socket, next) => {
  try {
    const { getMaintenanceState } = require('./middlewares/maintenanceMiddleware');
    const state = getMaintenanceState();
    if (state.isMaintenance) {
      let isExempt = false;
      const token = socket.handshake.auth.token;
      if (token) {
        try {
          const decoded = verifyToken(token);
          if (decoded && (['admin', 'super_admin', 'owner'].includes(decoded.role) || decoded.maintenanceBypass)) {
            isExempt = true;
          }
        } catch (e) {}
      }
      if (!isExempt) {
        socket.emit('maintenance', { message: state.message || '服务器正在维护中' });
        return next(new Error('服务器正在维护中'));
      }
    }
    next();
  } catch (error) {
    next();
  }
};

io.use(socketMaintenanceMiddleware);

io.on('connection', (socket) => {
  console.log(`🟢 [Socket] 新客户端连接: ${socket.id}`);
  
  // 注册语音房事件
  voiceSocketHandler(io, socket);
  
  // 🔥 从 handshake 中获取 userId 并加入个人房间
  const userId = socket.handshake.auth.userId;
  if (userId) {
    socket.join(`user:${userId}`);
    console.log(`  📍 用户 ${userId} 加入个人房间`);
  }
  
  socket.emit('connected', { id: socket.id, timestamp: Date.now() });
  
  const heartbeat = setInterval(() => {
    if (socket.connected) socket.emit('ping');
    else clearInterval(heartbeat);
  }, 25000);
  
  socket.on('pong', () => {});

  socket.on('join-room', async ({ roomId, userId, personaId }) => {
    try {
      const oldUserInfo = onlineUsers.get(socket.id);
      if (oldUserInfo && oldUserInfo.roomId !== roomId) {
        const oldRoomUsers = roomOnlineCount.get(oldUserInfo.roomId);
        if (oldRoomUsers) {
          oldRoomUsers.delete(userId);
          if (oldRoomUsers.size === 0) roomOnlineCount.delete(oldUserInfo.roomId);
          io.to(oldUserInfo.roomId).emit('room-online-count', { roomId: oldUserInfo.roomId, count: oldRoomUsers?.size || 0 });
        }
        socket.leave(oldUserInfo.roomId);
      }
      
      socket.join(roomId);
      onlineUsers.set(socket.id, { userId, roomId, personaId, socketId: socket.id });
      
      if (!roomOnlineCount.has(roomId)) roomOnlineCount.set(roomId, new Set());
      roomOnlineCount.get(roomId).add(userId);
      
      io.to(roomId).emit('room-online-count', { roomId, count: roomOnlineCount.get(roomId).size });
    } catch (error) {
      socket.emit('error', { message: '加入房间失败' });
    }
  });

  socket.on('send-message', async (data) => {
  const { roomId, userId, personaId, content, isAction, replyToId, isAudio, audioUrl, audioDuration, isEmoji, emojiId, emojiUrl } = data;
  try {
    const User = require('./models/User');
    const user = await User.findOne({ firebaseUid: userId });
    if (!user) return socket.emit('error', { message: '用户不存在' });
    
    const cleanContent = filterMessage(content);
    const Persona = require('./models/Persona');
    const persona = await Persona.findById(personaId).populate('equipped.avatarFrame', 'image name');
    if (!persona) return socket.emit('error', { message: '角色不存在' });
    
    let avatarFrameUrl = persona.equipped?.avatarFrame?.image || null;
    
    const Message = require('./models/Message');
    
    // 🔥 修复：如果是表情消息，content 设为 '[表情]'
    let finalContent = cleanContent;
    if (isEmoji) {
      finalContent = '[表情]';
    }
    
    const message = new Message({ 
      roomId, 
      userId: user._id, 
      personaId, 
      content: finalContent,
      isAction: isAction || false, 
      isPat: false,
      isAudio: isAudio || false,
      audioUrl: audioUrl || null,
      audioDuration: audioDuration || null,
      replyTo: replyToId || null, 
      isEmoji: isEmoji || false,
      emojiId: emojiId || null,
      emojiUrl: emojiUrl || null,
    });
    await message.save();
      
      let replyToData = null;
      if (replyToId) {
        const replyToMessage = await Message.findById(replyToId);
        if (replyToMessage) {
          const replyPersona = await Persona.findById(replyToMessage.personaId);
          replyToData = { 
            _id: replyToMessage._id, 
            content: replyToMessage.content, 
            isRecalled: replyToMessage.isRecalled || false, 
            isDeleted: replyToMessage.isDeleted || false, 
            senderName: replyPersona ? (replyPersona.displayName || replyPersona.name) : '用户' 
          };
        }
      }
      // 🔥 Phase 1: 添加经验值（发送消息）
try {
  const experienceService = require('./services/experienceService');
  // 检查是否为公频（如果 roomId === 'public_square'）
  const isPublicSquare = roomId === 'public_square';
  await experienceService.addExp(
    personaId,
    user._id,
    'SEND_MESSAGE',
    null,
    { isPublicSquare }
  );
} catch (expError) {
  console.error('添加经验值失败:', expError);
}


      let roomRole = 'member';
      let roomTitle = '';
      try {
        const PersonaRoom = require('./models/PersonaRoom');
        const prInfo = await PersonaRoom.findOne({ personaId, roomId });
        if (prInfo) {
          roomRole = prInfo.role || 'member';
          roomTitle = prInfo.title || '';
        }
      } catch (prErr) {
        console.error('获取群关系头衔失败:', prErr);
      }

      io.in(roomId).emit('new-message', {
  _id: message._id,
  content: message.content,
  isAction: message.isAction,
  isPat: message.isPat || false,
  isRecalled: false,
  isDeleted: false,
  createdAt: message.createdAt,
  roomId,
  replyTo: replyToData,
  isAudio: message.isAudio || false,
  audioUrl: message.audioUrl || null,
  audioDuration: message.audioDuration || null,
  isEmoji: message.isEmoji || false,
  emojiId: message.emojiId,
  emojiUrl: message.emojiUrl,
  personaId: {
    _id: persona._id,
    name: persona.name,
    displayName: persona.displayName,
    avatar: persona.avatar,
    sameNameNumber: persona.sameNameNumber,
    avatarFrame: avatarFrameUrl,
    equipped: { avatarFrame: avatarFrameUrl },
    level: persona.level || 1,
    title: persona.title || '🌱 初入万物',
    roomRole: roomRole,
    roomTitle: roomTitle,
  },
  userId: { _id: user._id, username: user.username, firebaseUid: user.firebaseUid }
});

    } catch (error) {
      console.error('发送消息失败:', error);
      socket.emit('error', { message: '发送消息失败' });
    }
  });
  
  socket.on('recall-message', async ({ messageId, userId, roomId }) => {
    try {
      const Message = require('./models/Message');
      const message = await Message.findById(messageId);
      if (!message) return socket.emit('error', { message: '消息不存在' });
      
      const Persona = require('./models/Persona');
      const currentPersona = await Persona.findOne({ userId, status: 'approved' });
      if (!currentPersona) return socket.emit('error', { message: '请先选择一个角色' });
      
      if (message.userId.toString() !== currentPersona._id.toString() && message.personaId?.toString() !== currentPersona._id.toString()) {
        return socket.emit('error', { message: '只能撤回自己的消息' });
      }
      
      const diffSeconds = (Date.now() - new Date(message.createdAt).getTime()) / 1000;
      if (diffSeconds > 300) return socket.emit('error', { message: '只能撤回5分钟内的消息' });
      if (message.isRecalled) return socket.emit('error', { message: '消息已被撤回' });
      
      message.isRecalled = true;
      message.recalledAt = new Date();
      await message.save();
      
      const persona = await Persona.findById(message.personaId);
      const senderName = persona ? (persona.displayName || persona.name) : '用户';
      io.in(roomId).emit('message-recalled', { 
        messageId: message._id, 
        recalledBy: userId, 
        recalledByName: senderName, 
        recalledAt: message.recalledAt 
      });
    } catch (error) {
      console.error('撤回消息失败:', error);
      socket.emit('error', { message: '撤回失败' });
    }
  });
  
  socket.on('delete-message', async ({ messageId, userId }) => {
    try {
      const Message = require('./models/Message');
      const message = await Message.findById(messageId);
      if (!message) return socket.emit('error', { message: '消息不存在' });
      
      const Persona = require('./models/Persona');
      const currentPersona = await Persona.findOne({ userId, status: 'approved' });
      if (!currentPersona) return socket.emit('error', { message: '请先选择一个角色' });
      
      if (message.userId.toString() !== currentPersona._id.toString() && message.personaId?.toString() !== currentPersona._id.toString()) {
        return socket.emit('error', { message: '只能删除自己的消息' });
      }
      
      if (message.isDeleted) return socket.emit('error', { message: '消息已被删除' });
      
      message.isDeleted = true;
      message.deletedBy = userId;
      message.deletedAt = new Date();
      await message.save();
      
      socket.emit('message-deleted', { 
        messageId: message._id, 
        deletedAt: message.deletedAt 
      });
    } catch (error) {
      console.error('删除消息失败:', error);
      socket.emit('error', { message: '删除失败' });
    }
  });
  
  socket.on('switch-persona', ({ userId, newPersonaId }) => {
    const userInfo = onlineUsers.get(socket.id);
    if (userInfo) {
      userInfo.personaId = newPersonaId;
      onlineUsers.set(socket.id, userInfo);
      socket.to(userInfo.roomId).emit('persona-switched', { userId, newPersonaId });
    }
  });

  socket.on('typing', ({ roomId, personaId, personaName, isTyping }) => {
    socket.to(roomId).emit('user-typing', { roomId, personaId, personaName, isTyping });
  });
  
  socket.on('leave-room', (data) => {
    const passedRoomId = data?.roomId;
    const userInfo = onlineUsers.get(socket.id);
    const targetRoomId = passedRoomId || userInfo?.roomId;
    if (targetRoomId) {
      socket.leave(targetRoomId);
      if (userInfo && (!passedRoomId || userInfo.roomId === passedRoomId)) {
        onlineUsers.delete(socket.id);
      }
      const roomUsers = roomOnlineCount.get(targetRoomId);
      if (roomUsers) {
        if (userInfo?.userId) roomUsers.delete(userInfo.userId);
        if (roomUsers.size === 0) roomOnlineCount.delete(targetRoomId);
        io.to(targetRoomId).emit('room-online-count', { roomId: targetRoomId, count: roomUsers?.size || 0 });
      }
      if (userInfo?.userId) {
        socket.to(targetRoomId).emit('user-left', { userId: userInfo.userId });
      }
    }
  });

  socket.on('disconnect', () => {
    clearInterval(heartbeat);
    
    // 离开个人房间
    const userId = socket.handshake.auth.userId;
    if (userId) {
      socket.leave(`user:${userId}`);
      console.log(`  📍 用户 ${userId} 离开个人房间`);
    }
    
    const userInfo = onlineUsers.get(socket.id);
    if (userInfo) {
      onlineUsers.delete(socket.id);
      const roomUsers = roomOnlineCount.get(userInfo.roomId);
      if (roomUsers) {
        roomUsers.delete(userInfo.userId);
        if (roomUsers.size === 0) roomOnlineCount.delete(userInfo.roomId);
        io.to(userInfo.roomId).emit('room-online-count', { roomId: userInfo.roomId, count: roomUsers?.size || 0 });
      }
      socket.to(userInfo.roomId).emit('user-left', { userId: userInfo.userId });
    }
  });
});

// ===== 启动红包过期检查服务 =====
const RedPacketExpireService = require('./services/redpacketExpireService');
RedPacketExpireService.startSchedule(5); // 每5分钟检查一次

console.log('✅ [app] 所有初始化完成，等待请求...');

module.exports.io = io;
module.exports.server = server;