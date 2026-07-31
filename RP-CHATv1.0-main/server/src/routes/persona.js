// server/src/routes/persona.js
const express = require('express');
const router = express.Router();
const personaService = require('../services/personaService');
const { authMiddleware } = require('../middlewares/authMiddleware');

// 统一错误处理辅助
const handleServiceError = (res, error, defaultMsg = '服务器错误') => {
  console.error('[PersonaRoute Error]:', error);
  const status = error.statusCode || 500;
  res.status(status).json({ error: error.message || defaultMsg });
};

// ========== 角色申请和审核 ==========

/**
 * 创建角色申请 (/apply 与 /request 均支持)
 * POST /api/persona/apply or /api/persona/request
 */
router.post(['/apply', '/request'], authMiddleware, async (req, res) => {
  try {
    const result = await personaService.createPersonaRequest(req.userId, req.body);
    res.status(201).json({
      message: '角色申请已提交，等待审核',
      persona: result,
      pendingAhead: result.pendingAhead || 0,
      queuePosition: result.queuePosition || 1
    });
  } catch (error) {
    handleServiceError(res, error, '创建角色失败');
  }
});

/**
 * 获取公开/热门角色的系统推荐列表 (用于 Onboarding 引导选角)
 * GET /api/persona/public
 */
router.get('/public', async (req, res) => {
  try {
    const Persona = require('../models/Persona');
    const { q, limit = 20 } = req.query;
    const filter = { status: 'approved' };
    if (q && q.trim()) {
      filter.$or = [
        { name: new RegExp(q.trim(), 'i') },
        { displayName: new RegExp(q.trim(), 'i') },
        { tags: new RegExp(q.trim(), 'i') }
      ];
    }
    const personas = await Persona.find(filter)
      .sort({ usageCount: -1, likeCount: -1, createdAt: -1 })
      .limit(parseInt(limit, 10));
    res.json(personas);
  } catch (error) {
    handleServiceError(res, error, '获取热门角色失败');
  }
});

/**
 * 获取我的角色
 * GET /api/persona/my
 */
router.get('/my', authMiddleware, async (req, res) => {
  try {
    const personas = await personaService.getMyPersonas(req.userId);
    res.json(personas);
  } catch (error) {
    handleServiceError(res, error, '获取角色失败');
  }
});

/**
 * 获取待审核角色（管理员/群主）
 * GET /api/persona/pending
 */
router.get('/pending', authMiddleware, async (req, res) => {
  if (req.userRole !== 'admin' && req.userRole !== 'owner' && req.userRole !== 'super_admin') {
    return res.status(403).json({ error: '需要管理员权限' });
  }

  try {
    const pending = await personaService.getPendingPersonas();
    res.json(pending);
  } catch (error) {
    handleServiceError(res, error, '获取待审核角色失败');
  }
});

/**
 * 审核角色
 * POST /api/persona/review/:id
 */
router.post('/review/:id', authMiddleware, async (req, res) => {
  if (req.userRole !== 'admin' && req.userRole !== 'owner' && req.userRole !== 'super_admin') {
    return res.status(403).json({ error: '需要管理员权限' });
  }

  try {
    const { status, comment } = req.body;
    const persona = await personaService.reviewPersona(req.userId, req.params.id, { status, comment });

    res.json({
      message: `角色已${status === 'approved' ? '通过' : '拒绝'}`,
      persona
    });
  } catch (error) {
    handleServiceError(res, error, '审核失败');
  }
});

// ========== 角色搜索和主页 ==========

/**
 * 搜索角色（只返回他人的已批准角色）
 * GET /api/persona/search
 */
router.get('/search', authMiddleware, async (req, res) => {
  try {
    const { q, limit, page } = req.query;
    const result = await personaService.searchPersonas(req.userId, { q, limit, page });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '搜索角色失败');
  }
});

/**
 * 获取角色详情
 * GET /api/persona/:personaId
 */
router.get('/:personaId', authMiddleware, async (req, res) => {
  try {
    const persona = await personaService.getPersonaDetail(req.params.personaId);
    res.json(persona);
  } catch (error) {
    handleServiceError(res, error, '获取角色详情失败');
  }
});

/**
 * 修改角色设置 (头像、签名、昵称)
 * PUT /api/persona/:personaId/settings
 */
router.put('/:personaId/settings', authMiddleware, async (req, res) => {
  try {
    const updated = await personaService.updatePersonaSettings(req.userId, req.params.personaId, req.body);
    res.json({
      success: true,
      message: '角色设置更新成功',
      persona: updated
    });
  } catch (error) {
    handleServiceError(res, error, '修改角色设置失败');
  }
});

/**
 * 生成角色卡图片
 * GET /api/persona/:personaId/card
 */
router.get('/:personaId/card', async (req, res) => {
  try {
    const buffer = await personaService.generatePersonaCard(req.params.personaId);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buffer);
  } catch (error) {
    handleServiceError(res, error, '生成角色卡失败');
  }
});

// ========== 角色互动功能 ==========

/**
 * 添加守护
 * POST /api/persona/:personaId/guardian
 */
router.post('/:personaId/guardian', authMiddleware, async (req, res) => {
  try {
    const { amount } = req.body;
    const result = await personaService.addGuardian(req.userId, req.params.personaId, amount);
    res.json({
      message: '守护成功',
      ...result
    });
  } catch (error) {
    handleServiceError(res, error, '添加守护失败');
  }
});

/**
 * 添加亲密关系
 * POST /api/persona/:personaId/relationship
 */
router.post('/:personaId/relationship', authMiddleware, async (req, res) => {
  try {
    const relationships = await personaService.addRelationship(req.userId, req.params.personaId, req.body);
    res.json({
      message: '关系已建立',
      relationships
    });
  } catch (error) {
    handleServiceError(res, error, '添加关系失败');
  }
});

/**
 * 移除亲密关系
 * DELETE /api/persona/:personaId/relationship/:targetId
 */
router.delete('/:personaId/relationship/:targetId', authMiddleware, async (req, res) => {
  try {
    const relationships = await personaService.removeRelationship(req.userId, req.params.personaId, req.params.targetId);
    res.json({
      message: '关系已解除',
      relationships
    });
  } catch (error) {
    handleServiceError(res, error, '移除关系失败');
  }
});

/**
 * 发布角色动态
 * POST /api/persona/:personaId/post
 */
router.post('/:personaId/post', authMiddleware, async (req, res) => {
  try {
    const posts = await personaService.createPost(req.userId, req.params.personaId, req.body);
    res.json({
      message: '动态发布成功',
      posts
    });
  } catch (error) {
    handleServiceError(res, error, '发布动态失败');
  }
});

/**
 * 获取角色动态列表
 * GET /api/persona/:personaId/posts
 */
router.get('/:personaId/posts', authMiddleware, async (req, res) => {
  try {
    const { page, limit } = req.query;
    const result = await personaService.getPosts(req.params.personaId, req.userId, { page, limit });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取动态失败');
  }
});

/**
 * 点赞动态
 * POST /api/persona/:personaId/posts/:postId/like
 */
router.post('/:personaId/posts/:postId/like', authMiddleware, async (req, res) => {
  try {
    const result = await personaService.likePost(req.userId, req.params.personaId, req.params.postId);
    res.json({
      message: result.liked ? '已取消点赞' : '点赞成功',
      likes: result.likesCount,
      isLiked: !result.liked,
      likeCount: result.likeCount
    });
  } catch (error) {
    handleServiceError(res, error, '点赞失败');
  }
});

// ========== 引导流程快捷选择/审批角色 ==========

/**
 * 选择系统预设角色模板并直接激活
 * POST /api/persona/adopt-template
 */
router.post('/adopt-template', authMiddleware, async (req, res) => {
  try {
    const persona = await personaService.adoptTemplate(req.userId, req.body.templateId);
    res.status(201).json({
      message: '角色选择成功，已为您激活身份',
      persona
    });
  } catch (error) {
    handleServiceError(res, error, '选择模板角色失败');
  }
});

/**
 * 自定义角色快速审核并直接激活（新手引导专用）
 * POST /api/persona/onboarding-auto-approve/:id
 */
router.post('/onboarding-auto-approve/:id', authMiddleware, async (req, res) => {
  try {
    const persona = await personaService.onboardingAutoApprove(req.userId, req.params.id);
    res.json({
      message: '角色已自动审核通过并激活',
      persona
    });
  } catch (error) {
    handleServiceError(res, error, '自动审核角色失败');
  }
});

module.exports = router;
