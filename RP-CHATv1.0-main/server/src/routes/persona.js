// server/src/routes/persona.js
const express = require('express');
const router = express.Router();
const Persona = require('../models/Persona');
const jwt = require('jsonwebtoken');
const cardService = require('../services/cardService');

// 验证token中间件
const authMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
    req.userId = decoded.userId;
    req.userRole = decoded.role;
    next();
  } catch (error) {
    res.status(401).json({ error: 'token无效' });
  }
};

// ========== 角色申请和审核 ==========

// 创建角色申请
router.post('/request', authMiddleware, async (req, res) => {
  try {
    const { name, description, tags, avatar } = req.body;
    
    // 验证必填字段
    if (!name || name.trim().length < 2) {
      return res.status(400).json({ error: '角色名称至少需要2个字符' });
    }
    if (!description || description.trim().length < 10) {
      return res.status(400).json({ error: '角色描述至少需要10个字符' });
    }
    // 🔥 头像选填，默认使用默认头像
    const finalAvatar = avatar && avatar.trim().length > 0 ? avatar : '/default-avatar.png';
    
    // 验证标签（最多5个，每个最多15字符）
    let validTags = [];
    if (tags && Array.isArray(tags)) {
      if (tags.length > 5) {
        return res.status(400).json({ error: '标签最多5个' });
      }
      for (const tag of tags) {
        if (tag.length > 15) {
          return res.status(400).json({ error: '单个标签不能超过15个字符' });
        }
        if (tag.trim()) {
          validTags.push(tag.trim());
        }
      }
    }
    
    // 🔥 检查用户是否已有同名角色（已批准）
    const existing = await Persona.findOne({
      name: name.trim(),
      userId: req.userId,
      status: 'approved'
    });
    
    if (existing) {
      return res.status(400).json({ error: '你已经拥有同名的角色了' });
    }
    
    // 获取当前用户
    const User = require('../models/User');
    const user = await User.findById(req.userId);
    
    if (!user) {
      return res.status(404).json({ error: '用户不存在' });
    }
    
    // 🔥 创建角色申请（直接设置 userId = 申请人，审核通过后直接可用）
    const persona = new Persona({
      name: name.trim(),
      displayName: name.trim(),
      description: description.trim(),
      tags: validTags,
      avatar: finalAvatar,  // 头像选填
      userId: req.userId,  // 直接绑定用户
      createdBy: req.userId,
      status: 'pending',
      sameNameNumber: 1  // 临时值，审核通过时重新计算
    });
    
    await persona.save();
    
    console.log(`✅ 用户 ${user.username} 创建角色申请: ${persona.name}`);
    
    res.status(201).json({
      message: '角色申请已提交，等待审核',
      persona: {
        _id: persona._id,
        name: persona.name,
        status: persona.status
      }
    });
    
  } catch (error) {
    console.error('创建角色失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取我的角色
router.get('/my', authMiddleware, async (req, res) => {
  try {
    const personas = await Persona.find({ userId: req.userId })
      .populate('equipped.avatarFrame')
      .sort({ createdAt: -1 });
    
    res.json(personas);
  } catch (error) {
    console.error('获取角色失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取待审核角色（管理员/群主）
router.get('/pending', authMiddleware, async (req, res) => {
  if (req.userRole !== 'admin' && req.userRole !== 'owner' && req.userRole !== 'super_admin') {
    return res.status(403).json({ error: '需要管理员权限' });
  }
  
  try {
    const pending = await Persona.find({ status: 'pending' })
      .populate('userId', 'username email')
      .sort({ createdAt: 1 });
    
    res.json(pending);
  } catch (error) {
    console.error('获取待审核角色失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 🔥 审核角色（通过后直接可用，不需要再"使用"）
router.post('/review/:id', authMiddleware, async (req, res) => {
  if (req.userRole !== 'admin' && req.userRole !== 'owner' && req.userRole !== 'super_admin') {
    return res.status(403).json({ error: '需要管理员权限' });
  }
  
  try {
    const { status, comment } = req.body;
    
    if (status !== 'approved' && status !== 'rejected') {
      return res.status(400).json({ error: '无效的审核状态' });
    }
    
    const persona = await Persona.findById(req.params.id);
    
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    if (status === 'approved') {
      // 🔥 重新计算同名编号（基于所有已批准的同名角色）
      const sameNameNumber = await Persona.getNextSameNameNumber(persona.name, persona._id);
      persona.sameNameNumber = sameNameNumber;
      persona.status = 'approved';
      persona.reviewComment = comment || '';
      persona.reviewedBy = req.userId;
      persona.reviewedAt = new Date();
      // userId 已经在创建时设置，不需要再改
      
      // 自动加入新手频道
      try {
        const { joinPersonaToNewbieChannel } = require('../utils/newbie-channel');
        await joinPersonaToNewbieChannel(persona._id, persona.userId);
      } catch (err) {
        console.error('❌ [PersonaReview] 自动加入新手频道失败:', err);
      }
    } else {
      // 拒绝：可以删除或标记为拒绝
      persona.status = 'rejected';
      persona.reviewComment = comment || '未通过审核';
      persona.reviewedBy = req.userId;
      persona.reviewedAt = new Date();
    }
    
    await persona.save();
    
    res.json({
      message: `角色已${status === 'approved' ? '通过' : '拒绝'}`,
      persona: {
        _id: persona._id,
        name: persona.name,
        displayName: persona.displayName,
        status: persona.status,
        sameNameNumber: persona.sameNameNumber
      }
    });
    
  } catch (error) {
    console.error('审核失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 角色搜索和主页 ==========

// 🔥 搜索角色（只返回他人的已批准角色，不包含自己的）
router.get('/search', authMiddleware, async (req, res) => {
  try {
    const { q, limit = 20, page = 1 } = req.query;
    
    if (!q || q.length < 1) {
      return res.json({ personas: [], total: 0 });
    }
    
    const searchRegex = new RegExp(q, 'i');
    
    // 🔥 只搜索已批准且不属于当前用户的角色
    const query = {
      status: 'approved',
      userId: { $ne: req.userId },  // 排除自己的角色
      $or: [
        { name: searchRegex },
        { displayName: searchRegex },
        { description: searchRegex },
        { tags: { $in: [searchRegex] } }
      ]
    };
    
    const personas = await Persona.find(query)
      .skip((parseInt(page) - 1) * parseInt(limit))
      .limit(parseInt(limit))
      .sort({ usageCount: -1, createdAt: -1 });
    
    const total = await Persona.countDocuments(query);
    
    res.json({
      personas,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit))
    });
  } catch (error) {
    console.error('搜索角色失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取角色详情
router.get('/:personaId', authMiddleware, async (req, res) => {
  try {
    const persona = await Persona.findById(req.params.personaId)
      .populate('createdBy', 'username')
      .populate('guardians.userId', 'username avatar')
      .populate('relationships.targetPersonaId', 'name displayName avatar sameNameNumber');
    
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    // 获取装备的图片 URL
    const ShopItem = require('../models/ShopItem');
    let equippedWithUrls = { avatarFrame: null, ring: null, relationshipCard: null };
    
    if (persona.equipped) {
      if (persona.equipped.avatarFrame) {
        const frame = await ShopItem.findById(persona.equipped.avatarFrame);
        if (frame) equippedWithUrls.avatarFrame = frame.image;
      }
      if (persona.equipped.ring) {
        const ring = await ShopItem.findById(persona.equipped.ring);
        if (ring) equippedWithUrls.ring = ring.image;
      }
      if (persona.equipped.relationshipCard) {
        const card = await ShopItem.findById(persona.equipped.relationshipCard);
        if (card) equippedWithUrls.relationshipCard = card.image;
      }
    }
    
    res.json({
      _id: persona._id,
      name: persona.name,
      displayName: persona.displayName,
      description: persona.description,
      avatar: persona.avatar,
      tags: persona.tags,
      status: persona.status,
      sameNameNumber: persona.sameNameNumber,
      userId: persona.userId,
      usageCount: persona.usageCount,
      viewCount: persona.viewCount,
      likeCount: persona.likeCount,
      postsCount: persona.postsCount,
      createdBy: persona.createdBy,
      createdAt: persona.createdAt,
      guardians: persona.guardians,
      totalGuardianAmount: persona.totalGuardianAmount,
      relationships: persona.relationships,
      equipped: equippedWithUrls,
      guardianValue: persona.guardianValue || 0,
      signature: persona.signature || '',
      friendCode: persona.friendCode || '',
      lastUsedAt: persona.lastUsedAt || persona.createdAt || new Date()
    });
  } catch (error) {
    console.error('获取角色详情失败:', error);
    res.status(500).json({ error: error.message });
  }
});

// 修改角色设置 (头像、签名、昵称)
router.put('/:personaId/settings', authMiddleware, async (req, res) => {
  try {
    const { avatar, signature, displayName } = req.body;
    const persona = await Persona.findById(req.params.personaId);
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    if (persona.userId.toString() !== req.userId) {
      return res.status(403).json({ error: '您无权修改此角色' });
    }
    
    if (avatar) persona.avatar = avatar;
    if (signature !== undefined) persona.signature = signature;
    if (displayName) persona.displayName = displayName;
    
    await persona.save();
    res.json({ success: true, message: '角色设置更新成功', persona });
  } catch (error) {
    console.error('修改角色设置失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 生成角色卡图片
router.get('/:personaId/card', async (req, res) => {
  try {
    const persona = await Persona.findById(req.params.personaId);
    if (!persona) return res.status(404).json({ error: '角色不存在' });
    
    const buffer = await cardService.generatePersonaCard(persona);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buffer);
  } catch (error) {
    console.error('生成角色卡失败:', error);
    res.status(500).json({ error: '生成失败' });
  }
});

// 🔥 删除 /use 路由 - 不再需要复制角色功能
// 用户直接创建自己的角色即可

// ========== 角色互动功能 ==========

// 添加守护
router.post('/:personaId/guardian', authMiddleware, async (req, res) => {
  try {
    const { amount } = req.body;
    const persona = await Persona.findById(req.params.personaId);
    
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    // 检查金币/钻石是否足够（需要实现）
    // await user.deductCoins(amount);
    
    persona.guardians.push({
      userId: req.userId,
      amount,
      createdAt: new Date()
    });
    persona.totalGuardianAmount = (persona.totalGuardianAmount || 0) + amount;
    await persona.save();
    
    res.json({
      message: '守护成功',
      totalGuardianAmount: persona.totalGuardianAmount,
      guardians: persona.guardians.slice(0, 10)
    });
  } catch (error) {
    console.error('添加守护失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 添加亲密关系
router.post('/:personaId/relationship', authMiddleware, async (req, res) => {
  try {
    const { targetPersonaId, type, cardId } = req.body;
    const persona = await Persona.findById(req.params.personaId);
    const target = await Persona.findById(targetPersonaId);
    
    if (!persona || !target) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    if (persona.userId.toString() !== req.userId) {
      return res.status(403).json({ error: '只能修改自己的角色关系' });
    }
    
    // 检查是否已经是关系
    const existing = persona.relationships.find(r => r.targetPersonaId.toString() === targetPersonaId);
    if (existing) {
      return res.status(400).json({ error: '已经建立过关系了' });
    }
    
    persona.relationships.push({ targetPersonaId, type, cardId, createdAt: new Date() });
    await persona.save();
    
    target.relationships.push({ targetPersonaId: req.params.personaId, type, cardId, createdAt: new Date() });
    await target.save();
    
    res.json({
      message: '关系已建立',
      relationships: persona.relationships
    });
  } catch (error) {
    console.error('添加关系失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 移除亲密关系
router.delete('/:personaId/relationship/:targetId', authMiddleware, async (req, res) => {
  try {
    const persona = await Persona.findById(req.params.personaId);
    
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    if (persona.userId.toString() !== req.userId) {
      return res.status(403).json({ error: '只能修改自己的角色关系' });
    }
    
    persona.relationships = persona.relationships.filter(
      r => r.targetPersonaId.toString() !== req.params.targetId
    );
    await persona.save();
    
    // 同时移除对方的关系
    await Persona.updateOne(
      { _id: req.params.targetId },
      { $pull: { relationships: { targetPersonaId: req.params.personaId } } }
    );
    
    res.json({
      message: '关系已解除',
      relationships: persona.relationships
    });
  } catch (error) {
    console.error('移除关系失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 添加动态
router.post('/:personaId/post', authMiddleware, async (req, res) => {
  try {
    const { content, images } = req.body;
    const persona = await Persona.findById(req.params.personaId);
    
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    if (persona.userId.toString() !== req.userId) {
      return res.status(403).json({ error: '只能发布自己的角色动态' });
    }

    if (!content || content.trim().length === 0) {
      return res.status(400).json({ error: '内容不能为空' });
    }
    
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

    const trimmedContent = content.trim();
    const tags = extractTags(trimmedContent);
    
    const Post = require('../models/Post');
    const newPost = await Post.create({
      userId: req.userId,
      personaId: req.params.personaId,
      content: trimmedContent,
      images: images || [],
      tags
    });

    const postsCount = await Post.countDocuments({ personaId: persona._id, isDeleted: false });
    persona.postsCount = postsCount;
    await persona.save();

    const posts = await Post.find({ personaId: persona._id, isDeleted: false })
      .populate({
        path: 'personaId',
        select: 'name displayName avatar sameNameNumber equipped',
        populate: {
          path: 'equipped.avatarFrame',
          select: 'name image'
        }
      })
      .sort({ createdAt: -1 })
      .limit(10);
    
    res.json({
      message: '动态发布成功',
      posts: posts.map(p => ({
        ...p.toObject(),
        isLiked: p.likes.includes(req.userId)
      }))
    });
  } catch (error) {
    console.error('发布动态失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取角色动态列表
router.get('/:personaId/posts', authMiddleware, async (req, res) => {
  try {
    const { limit = 20, page = 1 } = req.query;
    const persona = await Persona.findById(req.params.personaId);
    
    if (!persona) {
      return res.status(404).json({ error: '角色不存在' });
    }
    
    const Post = require('../models/Post');
    const total = await Post.countDocuments({ personaId: req.params.personaId, isDeleted: false });
    const posts = await Post.find({ personaId: req.params.personaId, isDeleted: false })
      .populate({
        path: 'personaId',
        select: 'name displayName avatar sameNameNumber equipped',
        populate: {
          path: 'equipped.avatarFrame',
          select: 'name image'
        }
      })
      .sort({ createdAt: -1 })
      .skip((parseInt(page) - 1) * parseInt(limit))
      .limit(parseInt(limit));
    
    const postsWithLikeStatus = posts.map(post => ({
      ...post.toObject(),
      isLiked: post.likes.includes(req.userId)
    }));
    
    res.json({
      posts: postsWithLikeStatus,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit))
    });
  } catch (error) {
    console.error('获取动态失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 点赞动态
router.post('/:personaId/posts/:postId/like', authMiddleware, async (req, res) => {
  try {
    const persona = await Persona.findById(req.params.personaId);
    if (!persona) return res.status(404).json({ error: '角色不存在' });
    
    const Post = require('../models/Post');
    const post = await Post.findById(req.params.postId);
    if (!post || post.isDeleted) return res.status(404).json({ error: '动态不存在' });
    
    const liked = post.likes.includes(req.userId);
    if (liked) {
      post.likes = post.likes.filter(id => id.toString() !== req.userId);
      post.likeCount = Math.max(0, post.likeCount - 1);
    } else {
      post.likes.push(req.userId);
      post.likeCount = (post.likeCount || 0) + 1;
    }
    
    await post.save();
    res.json({ 
      message: liked ? '已取消点赞' : '点赞成功', 
      likes: post.likes.length,
      isLiked: !liked,
      likeCount: post.likeCount
    });
  } catch (error) {
    console.error('点赞失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 🆕 引导流程快捷选择/审批角色 ==========

// 1. 选择系统预设角色模板并直接激活
router.post('/adopt-template', authMiddleware, async (req, res) => {
  try {
    const { templateId } = req.body;
    if (!templateId) return res.status(400).json({ error: '请选择角色模板' });

    const templates = {
      lilith: {
        name: '莉莉丝',
        displayName: '莉莉丝',
        description: '拥有强大魔力却极度傲娇的异世界魔王，看似冷酷无情，实际上面对温柔的人会不知所措。',
        tags: ['傲娇', '魔王', '异世界', '御姐'],
        avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Lilith'
      },
      linxiu: {
        name: '林修',
        displayName: '林修',
        description: '游历世间的冷酷剑圣，少言寡语，唯有手中的长剑与正义是他的信条。内心深处有一段温柔的过往。',
        tags: ['冷酷', '剑圣', '侠客', '高冷'],
        avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=LinXiu'
      },
      alice: {
        name: '爱丽丝',
        displayName: '爱丽丝',
        description: '对人类情感充满好奇的机械少女。说话带着微微的电子音，努力想要学习如何微笑和爱人。',
        tags: ['三无', '机械娘', '科幻', '治愈'],
        avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Alice'
      }
    };

    const template = templates[templateId];
    if (!template) return res.status(400).json({ error: '无效的角色模板' });

    // 重新计算同名编号（基于所有已批准的同名角色）
    const sameNameNumber = await Persona.getNextSameNameNumber(template.name);

    // 创建角色
    const persona = new Persona({
      name: template.name,
      displayName: template.name,
      description: template.description,
      tags: template.tags,
      avatar: template.avatar,
      userId: req.userId,
      createdBy: req.userId,
      status: 'approved',
      sameNameNumber: sameNameNumber
    });

    await persona.save();

    // 自动设置为激活角色
    const ActivePersona = require('../models/ActivePersona');
    await ActivePersona.findOneAndUpdate(
      { userId: req.userId },
      { userId: req.userId, personaId: persona._id, updatedAt: new Date() },
      { upsert: true }
    );

    // 标记用户已完成引导
    const User = require('../models/User');
    await User.findByIdAndUpdate(req.userId, {
      onboarded: true,
      onboardingCompletedAt: new Date()
    });

    // 自动加入新手频道
    try {
      const { joinPersonaToNewbieChannel } = require('../utils/newbie-channel');
      await joinPersonaToNewbieChannel(persona._id, req.userId);
    } catch (err) {
      console.error('❌ [AdoptTemplate] 自动加入新手频道失败:', err);
    }

    res.status(201).json({
      message: '角色选择成功，已为您激活身份',
      persona: persona.toSafeObject()
    });
  } catch (error) {
    console.error('选择模板角色失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 2. 自定义角色快速审核并直接激活（新手引导专用）
router.post('/onboarding-auto-approve/:id', authMiddleware, async (req, res) => {
  try {
    const persona = await Persona.findOne({ _id: req.params.id, userId: req.userId });
    if (!persona) return res.status(404).json({ error: '角色不存在' });

    if (persona.status === 'pending') {
      const sameNameNumber = await Persona.getNextSameNameNumber(persona.name, persona._id);
      persona.sameNameNumber = sameNameNumber;
      persona.status = 'approved';
      persona.reviewedBy = req.userId;
      persona.reviewedAt = new Date();
      await persona.save();
    }

    // 自动设置为激活角色
    const ActivePersona = require('../models/ActivePersona');
    await ActivePersona.findOneAndUpdate(
      { userId: req.userId },
      { userId: req.userId, personaId: persona._id, updatedAt: new Date() },
      { upsert: true }
    );

    // 标记用户已完成引导
    const User = require('../models/User');
    await User.findByIdAndUpdate(req.userId, {
      onboarded: true,
      onboardingCompletedAt: new Date()
    });

    // 自动加入新手频道
    try {
      const { joinPersonaToNewbieChannel } = require('../utils/newbie-channel');
      await joinPersonaToNewbieChannel(persona._id, req.userId);
    } catch (err) {
      console.error('❌ [AutoApprove] 自动加入新手频道失败:', err);
    }

    res.json({
      message: '角色已自动审核通过并激活',
      persona: persona.toSafeObject()
    });
  } catch (error) {
    console.error('自动审核角色失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;