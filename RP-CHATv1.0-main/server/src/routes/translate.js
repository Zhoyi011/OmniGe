// server/src/routes/translate.js
const express = require('express');
const router = express.Router();
const translateService = require('../services/translateService');
const { authMiddleware } = require('../middlewares/authMiddleware');

/**
 * 简体转繁体
 * POST /api/translate/s2t
 * Body: { text: "简体中文" }
 */
router.post('/s2t', authMiddleware, async (req, res) => {
  try {
    const { text } = req.body;
    
    if (!text || typeof text !== 'string') {
      return res.json({ result: '' });
    }
    
    const result = await translateService.simplifiedToTraditional(text);
    res.json({ result });
  } catch (error) {
    console.error('简转繁失败:', error);
    res.status(500).json({ error: '翻译失败' });
  }
});

/**
 * 繁体转简体
 * POST /api/translate/t2s
 * Body: { text: "繁體中文" }
 */
router.post('/t2s', authMiddleware, async (req, res) => {
  try {
    const { text } = req.body;
    
    if (!text || typeof text !== 'string') {
      return res.json({ result: '' });
    }
    
    const result = await translateService.traditionalToSimplified(text);
    res.json({ result });
  } catch (error) {
    console.error('繁转简失败:', error);
    res.status(500).json({ error: '翻译失败' });
  }
});

/**
 * 智能转换（自动检测简繁）
 * POST /api/translate/convert
 * Body: { text: "要转换的文字" }
 */
router.post('/convert', authMiddleware, async (req, res) => {
  try {
    const { text } = req.body;
    
    if (!text || typeof text !== 'string') {
      return res.json({ result: '' });
    }
    
    const result = await translateService.smartConvert(text);
    res.json({ result });
  } catch (error) {
    console.error('智能转换失败:', error);
    res.status(500).json({ error: '翻译失败' });
  }
});

/**
 * 中英/多语言翻译
 * POST /api/translate/lang
 * Body: { text: "要翻译的文字", targetLang: "zh/en/ja/ko" }
 */
router.post('/lang', authMiddleware, async (req, res) => {
  try {
    const { text, targetLang } = req.body;
    
    if (!text || typeof text !== 'string') {
      return res.json({ result: '', original: text || '', targetLang: targetLang || 'en' });
    }
    
    if (!targetLang) {
      return res.status(400).json({ error: '请指定目标语言' });
    }
    
    const result = await translateService.translateText(text, targetLang);
    res.json({ result, original: text, targetLang });
  } catch (error) {
    console.error('翻译失败:', error);
    res.status(500).json({ error: '翻译失败' });
  }
});

module.exports = router;
