// server/src/routes/emoji.js
const express = require('express');
const router = express.Router();
const emojiService = require('../services/emojiService');
const { authMiddleware } = require('../middlewares/authMiddleware');

// ============ 分组管理 ============

// 获取我的所有分组
router.get('/categories', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.getCategories(req.userId);
    res.json(result);
  } catch (error) {
    console.error('获取分组失败:', error);
    res.status(500).json({ error: error.message || '服务器错误' });
  }
});

// 创建分组
router.post('/categories', authMiddleware, async (req, res) => {
  try {
    const { name } = req.body;
    const category = await emojiService.createCategory(req.userId, name);
    res.json(category);
  } catch (error) {
    console.error('创建分组失败:', error);
    const status = error.message.includes('不能') || error.message.includes('已存在') ? 400 : 500;
    res.status(status).json({ error: error.message || '服务器错误' });
  }
});

// 更新分组
router.put('/categories/:categoryId', authMiddleware, async (req, res) => {
  try {
    const { name } = req.body;
    const category = await emojiService.updateCategory(req.userId, req.params.categoryId, name);
    res.json(category);
  } catch (error) {
    console.error('更新分组失败:', error);
    const status = error.message === '分组不存在' ? 404 : 400;
    res.status(status).json({ error: error.message || '服务器错误' });
  }
});

// 删除分组（表情移至未分类）
router.delete('/categories/:categoryId', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.deleteCategory(req.userId, req.params.categoryId);
    res.json(result);
  } catch (error) {
    console.error('删除分组失败:', error);
    const status = error.message === '分组不存在' ? 404 : 500;
    res.status(status).json({ error: error.message || '服务器错误' });
  }
});

// ============ 表情管理 ============

// 上传表情（保存数据库记录）
router.post('/upload', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.saveUploadEmoji(req.userId, req.body);
    res.json(result);
  } catch (error) {
    console.error('上传表情失败:', error);
    res.status(400).json({ error: error.message || '服务器错误' });
  }
});

// 批量上传
router.post('/batch-upload', authMiddleware, async (req, res) => {
  try {
    const { emojis } = req.body;
    const result = await emojiService.saveBatchUploadEmojis(req.userId, emojis);
    res.json(result);
  } catch (error) {
    console.error('批量上传失败:', error);
    res.status(400).json({ error: error.message || '服务器错误' });
  }
});

// 获取我的表情列表
router.get('/my', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.getMyEmojis(req.userId, req.query);
    res.json(result);
  } catch (error) {
    console.error('获取表情列表失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取常用表情
router.get('/frequent', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.getFrequentEmojis(req.userId);
    res.json(result);
  } catch (error) {
    console.error('获取常用表情失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 获取收藏表情
router.get('/favorites', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.getFavoriteEmojis(req.userId);
    res.json(result);
  } catch (error) {
    console.error('获取收藏表情失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 更新表情
router.put('/:emojiId', authMiddleware, async (req, res) => {
  try {
    const emoji = await emojiService.updateEmoji(req.userId, req.params.emojiId, req.body);
    res.json(emoji);
  } catch (error) {
    console.error('更新表情失败:', error);
    const status = error.message === '表情不存在' ? 404 : 400;
    res.status(status).json({ error: error.message || '服务器错误' });
  }
});

// 删除表情
router.delete('/:emojiId', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.deleteEmoji(req.userId, req.params.emojiId);
    res.json(result);
  } catch (error) {
    console.error('删除表情失败:', error);
    const status = error.message === '表情不存在' ? 404 : 500;
    res.status(status).json({ error: error.message || '服务器错误' });
  }
});

// 批量删除
router.post('/batch-delete', authMiddleware, async (req, res) => {
  try {
    const { emojiIds } = req.body;
    const result = await emojiService.batchDeleteEmojis(req.userId, emojiIds);
    res.json(result);
  } catch (error) {
    console.error('批量删除失败:', error);
    res.status(400).json({ error: error.message || '服务器错误' });
  }
});

// 搜索表情
router.get('/search', authMiddleware, async (req, res) => {
  try {
    const { q, limit } = req.query;
    const result = await emojiService.searchEmojis(req.userId, q, limit);
    res.json(result);
  } catch (error) {
    console.error('搜索表情失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

// 举报表情
router.post('/:emojiId/report', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.reportEmoji(req.userId, req.params.emojiId);
    res.json(result);
  } catch (error) {
    console.error('举报失败:', error);
    const status = error.message === '表情不存在' ? 404 : 400;
    res.status(status).json({ error: error.message || '服务器错误' });
  }
});

// 增加使用次数
router.post('/:emojiId/use', authMiddleware, async (req, res) => {
  try {
    const result = await emojiService.incrementEmojiUse(req.userId, req.params.emojiId);
    res.json(result);
  } catch (error) {
    console.error('更新使用次数失败:', error);
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
