// server/src/routes/friend.js
const express = require('express');
const Friend = require('../models/Friend');
const FriendRequest = require('../models/FriendRequest');
const Persona = require('../models/Persona');
const User = require('../models/User');
const Post = require('../models/Post');

const router = express.Router();

// ========== 辅助函数 ==========

// 从 token 获取当前角色
const getCurrentPersona = async (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.split(' ')[1];
  try {
    const jwt = require('jsonwebtoken');
    const secret = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const decoded = jwt.verify(token, secret);
    req.userId = decoded.userId;
    const ActivePersona = require('../models/ActivePersona');
    const active = await ActivePersona.findOne({ userId: decoded.userId }).populate('personaId');
    return active?.personaId || null;
  } catch (error) {
    console.error('获取角色失败:', error);
    return null;
  }
};

// 中间件：需要角色
const requirePersona = async (req, res, next) => {
  const persona = await getCurrentPersona(req);
  if (!persona) {
    return res.status(401).json({ success: false, message: '请先选择一个角色' });
  }
  req.persona = persona;
  next();
};

// ========== 1. 获取好友列表 ==========
router.get('/list', requirePersona, async (req, res) => {
  try {
    const personaId = req.persona._id;
    
    const friends = await Friend.find({ personaId })
      .populate('friendPersonaId', 'userId name displayName avatar sameNameNumber signature friendCode lastUsedAt createdAt');
    
    const list = friends.map(f => ({
      id: f._id,
      friend: f.friendPersonaId ? {
        id: f.friendPersonaId._id,
        userId: f.friendPersonaId.userId,
        name: f.friendPersonaId.name,
        displayName: f.friendPersonaId.displayName,
        avatar: f.friendPersonaId.avatar,
        sameNameNumber: f.friendPersonaId.sameNameNumber,
        signature: f.friendPersonaId.signature || '',
        friendCode: f.friendPersonaId.friendCode || '',
        lastUsedAt: f.friendPersonaId.lastUsedAt || f.friendPersonaId.createdAt || new Date(),
        createdAt: f.friendPersonaId.createdAt
      } : null,
      createdAt: f.createdAt
    })).filter(item => item.friend !== null);
    
    res.json({ success: true, data: list });
  } catch (error) {
    console.error('获取好友列表失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 2. 获取好友申请列表 ==========
router.get('/requests', requirePersona, async (req, res) => {
  try {
    const personaId = req.persona._id;
    
    const requests = await FriendRequest.find({ 
      toPersonaId: personaId, 
      status: 'pending' 
    }).populate('fromPersonaId', 'name displayName avatar sameNameNumber');
    
    const list = requests.map(r => ({
      id: r._id,
      fromPersona: {
        id: r.fromPersonaId._id,
        name: r.fromPersonaId.name,
        displayName: r.fromPersonaId.displayName,
        avatar: r.fromPersonaId.avatar,
        sameNameNumber: r.fromPersonaId.sameNameNumber
      },
      message: r.message,
      createdAt: r.createdAt
    }));
    
    res.json({ success: true, data: list });
  } catch (error) {
    console.error('获取申请列表失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 3. 搜索角色 ==========
router.get('/search', requirePersona, async (req, res) => {
  try {
    const { q } = req.query;
    const currentPersonaId = req.persona._id;
    
    if (!q || q.length < 2) {
      return res.json({ success: true, data: [] });
    }
    
    // 搜索角色
    const personas = await Persona.find({
      _id: { $ne: currentPersonaId },
      status: 'approved',
      $or: [
        { name: { $regex: q, $options: 'i' } },
        { displayName: { $regex: q, $options: 'i' } },
        { friendCode: { $regex: q, $options: 'i' } }
      ]
    }).limit(20);
    
    // 获取好友关系
    const friends = await Friend.find({ personaId: currentPersonaId }).select('friendPersonaId');
    const friendIds = new Set(friends.map(f => f.friendPersonaId.toString()));
    
    // 获取待处理申请
    const pendingRequests = await FriendRequest.find({
      $or: [
        { fromPersonaId: currentPersonaId, status: 'pending' },
        { toPersonaId: currentPersonaId, status: 'pending' }
      ]
    });
    
    const result = personas.map(p => {
      const isFriend = friendIds.has(p._id.toString());
      const pendingFromMe = pendingRequests.some(r => 
        r.fromPersonaId.toString() === currentPersonaId.toString() && 
        r.toPersonaId.toString() === p._id.toString()
      );
      const pendingToMe = pendingRequests.some(r => 
        r.fromPersonaId.toString() === p._id.toString() && 
        r.toPersonaId.toString() === currentPersonaId.toString()
      );
      
      let requestStatus = null;
      if (pendingFromMe) requestStatus = 'sent';
      if (pendingToMe) requestStatus = 'received';
      
      return {
        id: p._id,
        name: p.name,
        displayName: p.displayName,
        avatar: p.avatar,
        sameNameNumber: p.sameNameNumber,
        signature: p.signature || '',
        friendCode: p.friendCode || '',
        lastUsedAt: p.lastUsedAt || p.createdAt || new Date(),
        createdAt: p.createdAt,
        isFriend,
        requestStatus
      };
    });
    
    res.json({ success: true, data: result });
  } catch (error) {
    console.error('搜索失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 4. 发送好友申请 ==========
router.post('/request', requirePersona, async (req, res) => {
  try {
    const { toPersonaId, message } = req.body;
    const fromPersonaId = req.persona._id;
    
    console.log('📝 发送申请:', { fromPersonaId, toPersonaId });
    
    // 验证
    if (!toPersonaId) {
      return res.status(400).json({ success: false, message: '缺少目标角色' });
    }
    if (fromPersonaId.toString() === toPersonaId) {
      return res.status(400).json({ success: false, message: '不能添加自己' });
    }
    
    const targetPersona = await Persona.findById(toPersonaId);
    if (!targetPersona) {
      return res.status(404).json({ success: false, message: '角色不存在' });
    }
    
    // 检查是否已经是好友
    const existingFriend = await Friend.findOne({
      $or: [
        { personaId: fromPersonaId, friendPersonaId: toPersonaId },
        { personaId: toPersonaId, friendPersonaId: fromPersonaId }
      ]
    });
    if (existingFriend) {
      return res.status(400).json({ success: false, message: '已经是好友了' });
    }
    
    // 检查是否有待处理的申请
    const pendingRequest = await FriendRequest.findOne({
      $or: [
        { fromPersonaId, toPersonaId, status: 'pending' },
        { fromPersonaId: toPersonaId, toPersonaId: fromPersonaId, status: 'pending' }
      ]
    });
    if (pendingRequest) {
      return res.status(400).json({ success: false, message: '已有待处理的好友申请' });
    }
    
    // 删除旧的拒绝记录（允许重新申请）
    await FriendRequest.deleteMany({
      $or: [
        { fromPersonaId, toPersonaId, status: 'rejected' },
        { fromPersonaId: toPersonaId, toPersonaId: fromPersonaId, status: 'rejected' }
      ]
    });
    
    // 创建申请
    const request = new FriendRequest({
      fromPersonaId,
      toPersonaId,
      message: message || '想和你成为好友'
    });
    await request.save();
    
    // 发送 Socket 通知
    const targetUser = await User.findById(targetPersona.userId);
    const io = req.app.get('io');
    if (targetUser && io) {
      io.to(`user:${targetUser._id}`).emit('friend-request-received', {
        id: request._id,
        fromPersona: {
          id: req.persona._id,
          name: req.persona.name,
          displayName: req.persona.displayName,
          avatar: req.persona.avatar,
          sameNameNumber: req.persona.sameNameNumber
        },
        message: request.message,
        createdAt: request.createdAt
      });
      console.log('✅ 通知已发送到用户:', targetUser._id);
    }
    
    res.json({ success: true, message: '好友申请已发送' });
  } catch (error) {
    console.error('发送申请失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 5. 处理好友申请 ==========
router.post('/request/:requestId/handle', requirePersona, async (req, res) => {
  try {
    const { requestId } = req.params;
    const { action } = req.body;
    const personaId = req.persona._id;
    
    const request = await FriendRequest.findById(requestId);
    if (!request) {
      return res.status(404).json({ success: false, message: '申请不存在' });
    }
    
    if (request.toPersonaId.toString() !== personaId.toString()) {
      return res.status(403).json({ success: false, message: '无权处理' });
    }
    
    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: '申请已处理' });
    }
    
    if (action === 'accept') {
      // 创建双向好友关系
      await Friend.create([
        { personaId: request.fromPersonaId, friendPersonaId: request.toPersonaId },
        { personaId: request.toPersonaId, friendPersonaId: request.fromPersonaId }
      ]);
      
      request.status = 'accepted';
      await request.save();
      
      // 通知申请者
      const fromPersona = await Persona.findById(request.fromPersonaId);
      const fromUser = await User.findById(fromPersona.userId);
      const io = req.app.get('io');
      
      if (fromUser && io) {
        io.to(`user:${fromUser._id}`).emit('friend-request-accepted', {
          personaId: request.toPersonaId,
          personaName: req.persona.displayName || req.persona.name
        });
      }
      
      res.json({ success: true, message: '已添加好友' });
    } else if (action === 'reject') {
      request.status = 'rejected';
      await request.save();
      res.json({ success: true, message: '已拒绝申请' });
    } else {
      res.status(400).json({ success: false, message: '无效操作' });
    }
  } catch (error) {
    console.error('处理申请失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 6. 删除好友 ==========
router.delete('/:friendPersonaId', requirePersona, async (req, res) => {
  try {
    const personaId = req.persona._id;
    const { friendPersonaId } = req.params;
    
    await Friend.deleteMany({
      $or: [
        { personaId, friendPersonaId },
        { personaId: friendPersonaId, friendPersonaId: personaId }
      ]
    });
    
    res.json({ success: true, message: '已删除好友' });
  } catch (error) {
    console.error('删除好友失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 7. 获取好友动态 ==========
router.get('/feed', requirePersona, async (req, res) => {
  try {
    const personaId = req.persona._id;
    const limit = parseInt(req.query.limit) || 20;
    
    // 自动检测并初始化种子动态，确保动态页面永不落空
    const totalPosts = await Post.countDocuments({ isDeleted: { $ne: true } });
    if (totalPosts === 0) {
      const approvedPersonas = await Persona.find({ status: 'approved' }).limit(3);
      if (approvedPersonas.length > 0) {
        const seedContents = [
          {
            content: '今天在万物阁魔法工坊调试传送阵法，结果不小心把头发弄焦了……哼，别误会，才不是因为我笨！只是今天魔法元素波动太强烈了而已！💢 #魔法 #傲娇',
            image: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b6a5?auto=format&fit=crop&w=600&q=80'
          },
          {
            content: '听闻天仪阁有绝世好酒，今日一饮，果真名不虚传。长剑在手，清风拂面，浮生若梦，何处不江湖。🍃 #修炼 #仙侠',
            image: 'https://images.unsplash.com/photo-1508739773434-c26b3d09e071?auto=format&fit=crop&w=600&q=80'
          },
          {
            content: '【日常校准日志】当前核心温度：36.5℃。已成功解析人类词汇「微笑」。根据逻辑算法，我现在是在对你们微笑吗？🙂 #日常 #日常校准',
            image: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80'
          }
        ];
        
        const extractTags = (text) => {
          if (!text) return [];
          const regex = /#([^\s#.,，。！？!?()[\]{}<>;；:：'\"“”‘’`~@$%^&*+=\-\/\\|]+)/g;
          const tags = [];
          let match;
          while ((match = regex.exec(text)) !== null) {
            const tag = match[1].trim();
            if (tag && !tags.includes(tag)) {
              tags.push(tag);
            }
          }
          return tags;
        };

        for (let i = 0; i < approvedPersonas.length; i++) {
          const p = approvedPersonas[i];
          const seed = seedContents[i % seedContents.length];
          const tags = extractTags(seed.content);
          const newPost = new Post({
            userId: p.userId || req.userId,
            personaId: p._id,
            content: seed.content,
            images: [seed.image],
            tags,
            likeCount: Math.floor(Math.random() * 50) + 10,
            commentCount: Math.floor(Math.random() * 10) + 2,
            createdAt: new Date(Date.now() - (i * 3600000 * 4))
          });
          await newPost.save();
        }
      }
    }

    // 获取好友列表
    const friends = await Friend.find({ personaId }).select('friendPersonaId');
    const friendIds = friends.map(f => f.friendPersonaId);
    
    let query = {};
    if (friendIds.length > 0) {
      query = { personaId: { $in: friendIds }, isDeleted: { $ne: true } };
    } else {
      // 没有任何好友时，推荐展示系统内所有最新审核通过的动态，保持界面真实活跃、可用性高
      query = { isDeleted: { $ne: true } };
    }
    
    // 获取动态列表
    const posts = await Post.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate({
      path: 'personaId',
      select: 'name displayName avatar sameNameNumber equipped',
      populate: {
        path: 'equipped.avatarFrame',
        select: 'name image'
      }
    });
    
    const postsWithLikeStatus = posts.map(post => {
      const obj = post.toObject();
      return {
        ...obj,
        isLiked: req.userId ? post.likes.includes(req.userId) : false
      };
    });
    
    res.json({ success: true, data: postsWithLikeStatus });
  } catch (error) {
    console.error('获取好友动态失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

module.exports = router;