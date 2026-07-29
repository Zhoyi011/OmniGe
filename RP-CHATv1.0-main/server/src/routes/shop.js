// server/src/routes/shop.js
const express = require('express');
const router = express.Router();
const shopService = require('../services/shopService');
const { authMiddleware } = require('../middlewares/authMiddleware');

// 统一错误处理辅助函数
const handleServiceError = (res, error, defaultMsg = '服务器错误') => {
  console.error('[ShopRoute Error]:', error);
  const status = error.statusCode || 500;
  res.status(status).json({ error: error.message || defaultMsg });
};

// ========== 商品列表 ==========

/**
 * 获取所有商品（可按类型筛选）
 * GET /api/shop/items
 */
router.get('/items', authMiddleware, async (req, res) => {
  try {
    const { type } = req.query;
    const items = await shopService.getShopItems(type);
    res.json(items);
  } catch (error) {
    handleServiceError(res, error, '获取商品列表失败');
  }
});

/**
 * 获取单个商品详情
 * GET /api/shop/items/:itemId
 */
router.get('/items/:itemId', authMiddleware, async (req, res) => {
  try {
    const item = await shopService.getShopItemById(req.params.itemId);
    res.json(item);
  } catch (error) {
    handleServiceError(res, error, '获取商品详情失败');
  }
});

// ========== 购买与装备 ==========

/**
 * 购买商品（支持多份购买）
 * POST /api/shop/buy
 * Body: { itemId }
 */
router.post('/buy', authMiddleware, async (req, res) => {
  try {
    const { itemId } = req.body;
    if (!itemId) {
      return res.status(400).json({ error: '请选择要购买的商品' });
    }
    const result = await shopService.buyItem(req.userId, itemId);
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '购买商品失败');
  }
});

/**
 * 装备物品
 * POST /api/shop/equip
 * Body: { itemId, inventoryId, personaId }
 */
router.post('/equip', authMiddleware, async (req, res) => {
  try {
    const { itemId, inventoryId, personaId } = req.body;
    const result = await shopService.equipItem(req.userId, { itemId, inventoryId, personaId });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '装备物品失败');
  }
});

/**
 * 卸下装备
 * POST /api/shop/unequip
 * Body: { itemType, inventoryId, itemId, personaId }
 */
router.post('/unequip', authMiddleware, async (req, res) => {
  try {
    const { itemType, inventoryId, itemId, personaId } = req.body;
    const result = await shopService.unequipItem(req.userId, { itemType, inventoryId, itemId, personaId });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '卸下装备失败');
  }
});

// ========== 我的物品 (背包) ==========

/**
 * 获取我的所有物品（背包）
 * GET /api/shop/my-items
 */
router.get('/my-items', authMiddleware, async (req, res) => {
  try {
    const items = await shopService.getMyItems(req.userId);
    res.json(items);
  } catch (error) {
    handleServiceError(res, error, '获取背包失败');
  }
});

/**
 * 获取我的装备
 * GET /api/shop/my-equipped
 */
router.get('/my-equipped', authMiddleware, async (req, res) => {
  try {
    const equipped = await shopService.getMyEquipped(req.userId);
    res.json(equipped);
  } catch (error) {
    handleServiceError(res, error, '获取已装备物品失败');
  }
});

// ========== 礼物与赠送 ==========

/**
 * 赠送商品给好友
 * POST /api/shop/gift
 * Body: { toPersonaId, itemId, message }
 */
router.post('/gift', authMiddleware, async (req, res) => {
  try {
    const { toPersonaId, itemId, message } = req.body;
    if (!toPersonaId || !itemId) {
      return res.status(400).json({ error: '接收角色和赠送商品不能为空' });
    }
    const result = await shopService.giftItem(req.userId, { toPersonaId, itemId, message });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '赠送礼物失败');
  }
});

/**
 * 获取收到的礼物列表
 * GET /api/shop/gifts/received
 */
router.get('/gifts/received', authMiddleware, async (req, res) => {
  try {
    const { page, limit } = req.query;
    const result = await shopService.getReceivedGifts(req.userId, { page, limit });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取收到的礼物列表失败');
  }
});

/**
 * 获取送出的礼物列表
 * GET /api/shop/gifts/sent
 */
router.get('/gifts/sent', authMiddleware, async (req, res) => {
  try {
    const { page, limit } = req.query;
    const result = await shopService.getSentGifts(req.userId, { page, limit });
    res.json(result);
  } catch (error) {
    handleServiceError(res, error, '获取送出的礼物列表失败');
  }
});

module.exports = router;
