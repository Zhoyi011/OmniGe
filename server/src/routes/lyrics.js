// server/src/routes/lyrics.js
const express = require('express');
const router = express.Router();
const lyricsService = require('../services/lyricsService');

/**
 * 核心歌词查询接口
 * POST /api/lyrics
 */
router.post('/', async (req, res) => {
  const { title, artist, durationSeconds } = req.body;

  if (!title || !artist) {
    return res.status(400).json({ error: 'Missing title or artist' });
  }

  try {
    const result = await lyricsService.getLyrics({ title, artist, durationSeconds });
    return res.json(result);
  } catch (error) {
    console.error('❌ [Lyrics Route] 获取歌词异常:', error);
    return res.json({ success: false, error: 'Lyrics search failed' });
  }
});

/**
 * 多源/歌词片段/歌名/歌手搜索接口
 * GET /api/lyrics/search?q=... or POST /api/lyrics/search
 */
router.all('/search', async (req, res) => {
  const query = req.query.q || req.body.query || req.body.q;

  if (!query) {
    return res.status(400).json({ error: 'Missing search query' });
  }

  try {
    const result = await lyricsService.searchLyrics(query);
    return res.json(result);
  } catch (error) {
    console.error('❌ [Lyrics Route] 搜索歌词异常:', error);
    return res.json({ success: false, results: [], error: 'Search failed' });
  }
});

module.exports = router;
