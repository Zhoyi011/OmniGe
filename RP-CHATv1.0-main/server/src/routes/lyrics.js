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

module.exports = router;
