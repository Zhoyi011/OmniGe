// server/src/routes/linkPreview.js
const express = require('express');
const router = express.Router();
const linkService = require('../services/linkService');
const { authMiddleware } = require('../middlewares/authMiddleware');

/**
 * 批量获取链接预览
 * POST /api/link-preview/batch
 * Body: { urls: ["https://example.com", "https://github.com"] }
 */
router.post('/batch', authMiddleware, async (req, res) => {
  try {
    const { urls } = req.body;

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({ error: '请提供链接数组' });
    }

    // 限制单次最多处理 10 个链接
    const limitedUrls = urls.slice(0, 10);
    const uniqueUrls = [...new Set(limitedUrls)].filter(u => u && typeof u === 'string');

    // 并发分析链接
    const results = await Promise.all(
      uniqueUrls.map(url =>
        linkService.analyzeUrl(url).catch(err => ({
          originalUrl: url,
          url: url,
          title: '无法加载预览',
          description: err.message || '',
          image: '',
          favicon: '',
          siteName: '',
          type: 'website',
          linkType: 'website',
          riskLevel: 'safe',
          warnings: [],
          isShortUrl: false,
          error: true
        }))
      )
    );

    res.json({ previews: results });

  } catch (error) {
    console.error('批量获取链接预览失败:', error);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

/**
 * 获取单个链接预览
 * POST /api/link-preview/single
 * Body: { url: "https://example.com" }
 */
router.post('/single', authMiddleware, async (req, res) => {
  try {
    const { url } = req.body;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: '请提供有效链接' });
    }

    const preview = await linkService.analyzeUrl(url);
    res.json({ preview });

  } catch (error) {
    console.error('获取链接预览失败:', error);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

/**
 * 仅展开短链接
 * POST /api/link-preview/expand
 * Body: { url: "https://bit.ly/xxx" }
 */
router.post('/expand', authMiddleware, async (req, res) => {
  try {
    const { url } = req.body;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: '请提供有效链接' });
    }

    if (!linkService.isShortUrl(url)) {
      return res.json({ originalUrl: url, expandedUrl: url, isShortUrl: false });
    }

    const expandedUrl = await linkService.expandShortUrl(url);
    res.json({
      originalUrl: url,
      expandedUrl: expandedUrl !== url ? expandedUrl : undefined,
      isShortUrl: true
    });

  } catch (error) {
    console.error('展开短链接失败:', error);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

module.exports = router;
