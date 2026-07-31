// server/src/services/personaService.js
const mongoose = require('mongoose');
const Persona = require('../models/Persona');
const User = require('../models/User');
const ShopItem = require('../models/ShopItem');
const Post = require('../models/Post');
const ActivePersona = require('../models/ActivePersona');
const cardService = require('./cardService');

/**
 * 角色 Persona 核心服务层
 */
class PersonaService {
  /**
   * 创建角色申请
   */
  async createPersonaRequest(userId, data) {
    const { name, description, tags, avatar } = data;

    if (!name || name.trim().length < 2) {
      const err = new Error('角色名称至少需要2个字符');
      err.statusCode = 400;
      throw err;
    }
    if (!description || description.trim().length < 10) {
      const err = new Error('角色描述至少需要10个字符');
      err.statusCode = 400;
      throw err;
    }

    const finalAvatar = avatar && avatar.trim().length > 0 ? avatar.trim() : '/default-avatar.png';

    let validTags = [];
    if (tags && Array.isArray(tags)) {
      if (tags.length > 5) {
        const err = new Error('标签最多5个');
        err.statusCode = 400;
        throw err;
      }
      for (const tag of tags) {
        if (tag.length > 15) {
          const err = new Error('单个标签不能超过15个字符');
          err.statusCode = 400;
          throw err;
        }
        if (tag.trim()) {
          validTags.push(tag.trim());
        }
      }
    }

    const existing = await Persona.findOne({
      name: name.trim(),
      userId,
      status: 'approved'
    });

    if (existing) {
      const err = new Error('你已经拥有同名的角色了');
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const persona = new Persona({
      name: name.trim(),
      displayName: name.trim(),
      description: description.trim(),
      tags: validTags,
      avatar: finalAvatar,
      userId,
      createdBy: userId,
      status: 'pending',
      sameNameNumber: 1
    });

    await persona.save();
    console.log(`✅ 用户 ${user.username} 创建角色申请: ${persona.name}`);

    // 计算队列排队人数
    const pendingAhead = await Persona.countDocuments({
      status: 'pending',
      _id: { $ne: persona._id },
      createdAt: { $lte: persona.createdAt }
    });

    return {
      _id: persona._id,
      name: persona.name,
      displayName: persona.displayName,
      description: persona.description,
      avatar: persona.avatar,
      tags: persona.tags,
      status: persona.status,
      pendingAhead,
      queuePosition: pendingAhead + 1
    };
  }

  /**
   * 获取我的角色列表 (使用 .select() 优化查询)
   */
  async getMyPersonas(userId) {
    return await Persona.find({ userId })
      .populate('equipped.avatarFrame')
      .sort({ createdAt: -1 });
  }

  /**
   * 获取待审核角色
   */
  async getPendingPersonas() {
    return await Persona.find({ status: 'pending' })
      .populate('userId', 'username email')
      .sort({ createdAt: 1 });
  }

  /**
   * 审核角色
   */
  async reviewPersona(reviewerId, personaId, { status, comment }) {
    if (status !== 'approved' && status !== 'rejected') {
      const err = new Error('无效的审核状态');
      err.statusCode = 400;
      throw err;
    }

    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    if (status === 'approved') {
      const sameNameNumber = await Persona.getNextSameNameNumber(persona.name, persona._id);
      persona.sameNameNumber = sameNameNumber;
      persona.status = 'approved';
      persona.reviewComment = comment || '';
      persona.reviewedBy = reviewerId;
      persona.reviewedAt = new Date();

      try {
        const { joinPersonaToNewbieChannel } = require('../utils/newbie-channel');
        await joinPersonaToNewbieChannel(persona._id, persona.userId);
      } catch (err) {
        console.error('❌ [PersonaReview] 自动加入新手频道失败:', err);
      }
    } else {
      persona.status = 'rejected';
      persona.reviewComment = comment || '未通过审核';
      persona.reviewedBy = reviewerId;
      persona.reviewedAt = new Date();
    }

    await persona.save();

    return {
      _id: persona._id,
      name: persona.name,
      displayName: persona.displayName,
      status: persona.status,
      sameNameNumber: persona.sameNameNumber
    };
  }

  /**
   * 搜索角色 (只查 approved 且排除自己的，且字段按需 select 提速)
   */
  async searchPersonas(currentUserId, { q, limit = 20, page = 1 }) {
    if (!q || q.length < 1) {
      return { personas: [], total: 0, page: 1, totalPages: 0 };
    }

    const searchRegex = new RegExp(q, 'i');
    const parsedLimit = Math.max(1, parseInt(limit) || 20);
    const parsedPage = Math.max(1, parseInt(page) || 1);

    const query = {
      status: 'approved',
      userId: { $ne: currentUserId },
      $or: [
        { name: searchRegex },
        { displayName: searchRegex },
        { description: searchRegex },
        { tags: { $in: [searchRegex] } }
      ]
    };

    const personas = await Persona.find(query)
      .select('_id name displayName description avatar tags status sameNameNumber userId usageCount viewCount likeCount createdAt')
      .skip((parsedPage - 1) * parsedLimit)
      .limit(parsedLimit)
      .sort({ usageCount: -1, createdAt: -1 });

    const total = await Persona.countDocuments(query);

    return {
      personas,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    };
  }

  /**
   * 获取角色详情
   */
  async getPersonaDetail(personaId) {
    if (!mongoose.Types.ObjectId.isValid(personaId) && !personaId.startsWith('mock_')) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    const persona = await Persona.findById(personaId)
      .populate('createdBy', 'username')
      .populate('guardians.userId', 'username avatar')
      .populate('relationships.targetPersonaId', 'name displayName avatar sameNameNumber');

    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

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

    return {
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
    };
  }

  /**
   * 修改角色设置 (强归属权校验)
   */
  async updatePersonaSettings(userId, personaId, { avatar, signature, displayName }) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    // 强归属权校验
    if (persona.userId.toString() !== userId.toString()) {
      const err = new Error('您无权修改此角色');
      err.statusCode = 403;
      throw err;
    }

    if (avatar) persona.avatar = avatar;
    if (signature !== undefined) persona.signature = signature;
    if (displayName) persona.displayName = displayName;

    await persona.save();
    return persona;
  }

  /**
   * 生成角色卡
   */
  async generatePersonaCard(personaId) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }
    return await cardService.generatePersonaCard(persona);
  }

  /**
   * 添加守护
   */
  async addGuardian(userId, personaId, amount) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    const guardianAmount = Number(amount) || 0;
    persona.guardians.push({
      userId,
      amount: guardianAmount,
      createdAt: new Date()
    });
    persona.totalGuardianAmount = (persona.totalGuardianAmount || 0) + guardianAmount;
    await persona.save();

    return {
      totalGuardianAmount: persona.totalGuardianAmount,
      guardians: persona.guardians.slice(0, 10)
    };
  }

  /**
   * 添加亲密关系 (强归属权校验)
   */
  async addRelationship(userId, personaId, { targetPersonaId, type, cardId }) {
    const persona = await Persona.findById(personaId);
    const target = await Persona.findById(targetPersonaId);

    if (!persona || !target) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    // 强归属权校验
    if (persona.userId.toString() !== userId.toString()) {
      const err = new Error('只能修改自己的角色关系');
      err.statusCode = 403;
      throw err;
    }

    const existing = persona.relationships.find(r => r.targetPersonaId && r.targetPersonaId.toString() === targetPersonaId);
    if (existing) {
      const err = new Error('已经建立过关系了');
      err.statusCode = 400;
      throw err;
    }

    persona.relationships.push({ targetPersonaId, type, cardId, createdAt: new Date() });
    await persona.save();

    target.relationships.push({ targetPersonaId: personaId, type, cardId, createdAt: new Date() });
    await target.save();

    return persona.relationships;
  }

  /**
   * 移除亲密关系 (强归属权校验)
   */
  async removeRelationship(userId, personaId, targetId) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    // 强归属权校验
    if (persona.userId.toString() !== userId.toString()) {
      const err = new Error('只能修改自己的角色关系');
      err.statusCode = 403;
      throw err;
    }

    persona.relationships = persona.relationships.filter(
      r => r.targetPersonaId && r.targetPersonaId.toString() !== targetId
    );
    await persona.save();

    await Persona.updateOne(
      { _id: targetId },
      { $pull: { relationships: { targetPersonaId: personaId } } }
    );

    return persona.relationships;
  }

  /**
   * 发布动态 (强归属权校验)
   */
  async createPost(userId, personaId, { content, images }) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    // 强归属权校验
    if (persona.userId.toString() !== userId.toString()) {
      const err = new Error('只能发布自己的角色动态');
      err.statusCode = 403;
      throw err;
    }

    if (!content || !content.trim()) {
      const err = new Error('内容不能为空');
      err.statusCode = 400;
      throw err;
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

    await Post.create({
      userId,
      personaId,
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

    return posts.map(p => ({
      ...p.toObject(),
      isLiked: p.likes.includes(userId)
    }));
  }

  /**
   * 获取动态列表
   */
  async getPosts(personaId, currentUserId, { page = 1, limit = 20 }) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    const parsedLimit = Math.max(1, parseInt(limit) || 20);
    const parsedPage = Math.max(1, parseInt(page) || 1);

    const total = await Post.countDocuments({ personaId, isDeleted: false });
    const posts = await Post.find({ personaId, isDeleted: false })
      .populate({
        path: 'personaId',
        select: 'name displayName avatar sameNameNumber equipped',
        populate: {
          path: 'equipped.avatarFrame',
          select: 'name image'
        }
      })
      .sort({ createdAt: -1 })
      .skip((parsedPage - 1) * parsedLimit)
      .limit(parsedLimit);

    const postsWithLikeStatus = posts.map(post => ({
      ...post.toObject(),
      isLiked: post.likes.includes(currentUserId)
    }));

    return {
      posts: postsWithLikeStatus,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    };
  }

  /**
   * 点赞动态
   */
  async likePost(currentUserId, personaId, postId) {
    const persona = await Persona.findById(personaId);
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    const post = await Post.findById(postId);
    if (!post || post.isDeleted) {
      const err = new Error('动态不存在');
      err.statusCode = 404;
      throw err;
    }

    const liked = post.likes.includes(currentUserId);
    if (liked) {
      post.likes = post.likes.filter(id => id.toString() !== currentUserId.toString());
      post.likeCount = Math.max(0, post.likeCount - 1);
    } else {
      post.likes.push(currentUserId);
      post.likeCount = (post.likeCount || 0) + 1;
    }

    await post.save();

    return {
      liked,
      likesCount: post.likes.length,
      likeCount: post.likeCount
    };
  }

  /**
   * 引导流程选择预设角色模板
   */
  async adoptTemplate(userId, templateId) {
    if (!templateId) {
      const err = new Error('请选择角色模板');
      err.statusCode = 400;
      throw err;
    }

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
    if (!template) {
      const err = new Error('无效的角色模板');
      err.statusCode = 400;
      throw err;
    }

    const sameNameNumber = await Persona.getNextSameNameNumber(template.name);

    const persona = new Persona({
      name: template.name,
      displayName: template.name,
      description: template.description,
      tags: template.tags,
      avatar: template.avatar,
      userId,
      createdBy: userId,
      status: 'approved',
      sameNameNumber
    });

    await persona.save();

    await ActivePersona.findOneAndUpdate(
      { userId },
      { userId, personaId: persona._id, updatedAt: new Date() },
      { upsert: true }
    );

    await User.findByIdAndUpdate(userId, {
      onboarded: true,
      onboardingCompletedAt: new Date()
    });

    try {
      const { joinPersonaToNewbieChannel } = require('../utils/newbie-channel');
      await joinPersonaToNewbieChannel(persona._id, userId);
    } catch (err) {
      console.error('❌ [AdoptTemplate] 自动加入新手频道失败:', err);
    }

    return persona.toSafeObject();
  }

  /**
   * 引导流程自动审核角色
   */
  async onboardingAutoApprove(userId, personaId) {
    const persona = await Persona.findOne({ _id: personaId, userId });
    if (!persona) {
      const err = new Error('角色不存在');
      err.statusCode = 404;
      throw err;
    }

    if (persona.status === 'pending') {
      const sameNameNumber = await Persona.getNextSameNameNumber(persona.name, persona._id);
      persona.sameNameNumber = sameNameNumber;
      persona.status = 'approved';
      persona.reviewedBy = userId;
      persona.reviewedAt = new Date();
      await persona.save();
    }

    await ActivePersona.findOneAndUpdate(
      { userId },
      { userId, personaId: persona._id, updatedAt: new Date() },
      { upsert: true }
    );

    await User.findByIdAndUpdate(userId, {
      onboarded: true,
      onboardingCompletedAt: new Date()
    });

    try {
      const { joinPersonaToNewbieChannel } = require('../utils/newbie-channel');
      await joinPersonaToNewbieChannel(persona._id, userId);
    } catch (err) {
      console.error('❌ [AutoApprove] 自动加入新手频道失败:', err);
    }

    return persona.toSafeObject();
  }
}

module.exports = new PersonaService();
