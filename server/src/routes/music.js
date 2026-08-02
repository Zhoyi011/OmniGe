// server/src/routes/music.js
const express = require('express');
const router = express.Router();
const musicService = require('../services/musicService');

/**
 * 统一音乐搜索接口
 * GET /api/music/search?q=...&platform=youtube|bilibili
 */
router.get('/search', async (req, res) => {
  const { q, platform } = req.query;

  if (!q || q.trim().length === 0) {
    return res.status(400).json({ error: '请输入搜索内容', items: [] });
  }

  console.log(`🎵 搜索: ${q}, 平台: ${platform || '全部'}`);

  try {
    const items = await musicService.searchMusic({ q: q.trim(), platform });
    return res.json({ items });
  } catch (error) {
    console.error('搜索失败:', error);
    return res.status(500).json({ error: '搜索失败', items: [] });
  }
});

/**
 * Bilibili 视频详情接口
 * GET /api/music/bilibili/info?videoId=...
 */
router.get('/bilibili/info', async (req, res) => {
  const { videoId } = req.query;

  if (!videoId) {
    return res.status(400).json({ error: '缺少 videoId' });
  }

  try {
    const info = await musicService.getBilibiliVideoInfo(videoId);
    if (!info) {
      return res.status(404).json({ error: '视频不存在' });
    }
    return res.json(info);
  } catch (error) {
    console.error('获取 Bilibili 视频信息失败:', error.message);
    return res.status(500).json({ error: '获取失败' });
  }
});

module.exports = router;
