// server/src/services/linkService.js
const fetch = require('node-fetch');
const cheerio = require('cheerio');

// ========== 短链接服务列表 ==========
const SHORTENER_DOMAINS = [
  'bit.ly', 'tinyurl.com', 't.co', 'ow.ly', 'buff.ly',
  'is.gd', 'soo.gd', 's2r.co', 'clicky.me', 'shorturl.at',
  'rb.gy', 'lnkd.in', 'urlzs.com', 'v.gd', 'shorte.st',
  'bc.vc', 'adf.ly', 'j.mp', 'tiny.cc', 'short.link'
];

// ========== 可疑域名模式 ==========
const SUSPICIOUS_PATTERNS = [
  /\d{5,}/,                          // 长数字序列
  /-(?!\w+\.)/,                      // 异常连字符
  /\.(tk|ml|ga|cf|gq)$/i,           // 免费可疑 TLD
  /(paypal|apple|google|facebook|instagram|twitter)\.(?!com$)/i, // 品牌仿冒
  /\.(xyz|top|club|online|site)$/i,  // 低成本可疑 TLD
  /(login|signin|account|verify|secure|update)\.(?!com$)/i, // 钓鱼关键词
  /\.(ru|cn|su)$/i,                  // 高风险国家 TLD（仅警告）
];

// ========== 本地黑名单 ==========
const MALICIOUS_DOMAINS = new Set([
  'phishing-example.com',
  'malware-test.com'
]);

// ========== 缓存与请求防击穿控制 ==========
const cache = new Map();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 小时
const inflightRequests = new Map(); // 并发请求去重

function getCacheKey(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${parsed.pathname}`;
  } catch {
    return url.toLowerCase().trim();
  }
}

function getFromCache(url) {
  const key = getCacheKey(url);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  if (cached) {
    cache.delete(key);
  }
  return null;
}

function setCache(url, data) {
  const key = getCacheKey(url);
  cache.set(key, { data, timestamp: Date.now() });

  // 限制缓存上限为 2000 条
  if (cache.size > 2000) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
}

/**
 * 判断是否为短链接
 */
function isShortUrl(url) {
  try {
    const hostname = new URL(url).hostname.replace('www.', '').toLowerCase();
    return SHORTENER_DOMAINS.some(domain => hostname === domain || hostname.endsWith('.' + domain));
  } catch {
    return false;
  }
}

/**
 * 校验 URL 协议安全性，防止 javascript: 或 data: 攻击
 */
function isValidHttpUrl(string) {
  try {
    const url = new URL(string);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 展开短链接
 */
async function expandShortUrl(url, maxRedirects = 5) {
  if (!isValidHttpUrl(url)) return url;

  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; OmniGe-LinkBot/1.0)'
      },
      timeout: 5000
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (location && maxRedirects > 0) {
        const expanded = new URL(location, url).href;
        if (isShortUrl(expanded)) {
          return await expandShortUrl(expanded, maxRedirects - 1);
        }
        return expanded;
      }
    }

    return url;
  } catch (error) {
    console.warn(`[LinkService] 展开短链接失败 (${url}):`, error.message);
    return url;
  }
}

/**
 * 链接安全级别检测
 */
function checkUrlSafety(url) {
  const warnings = [];
  let riskLevel = 'safe'; // safe | suspicious | dangerous

  if (!isValidHttpUrl(url)) {
    return { riskLevel: 'dangerous', warnings: ['⚠️ 非法的网络协议或 URL 格式'] };
  }

  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.replace('www.', '').toLowerCase();

    // 1. 检查黑名单
    if (MALICIOUS_DOMAINS.has(hostname)) {
      return { riskLevel: 'dangerous', warnings: ['⚠️ 该网站被系统黑名单标记为恶意网站'] };
    }

    // 2. 检查可疑模式
    for (const pattern of SUSPICIOUS_PATTERNS) {
      if (pattern.test(hostname)) {
        warnings.push('⚠️ 域名包含可疑特征，请谨慎访问');
        riskLevel = 'suspicious';
        break;
      }
    }

    // 3. 检查 IP 地址链接
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
      warnings.push('⚠️ 这是纯 IP 地址链接，可能存在欺诈风险');
      riskLevel = 'suspicious';
    }

    // 4. 检查非标准端口
    if (urlObj.port && !['80', '443'].includes(urlObj.port)) {
      warnings.push(`⚠️ 使用了非标准服务端口: ${urlObj.port}`);
      riskLevel = 'suspicious';
    }

    // 5. 检查 HTTP 协议
    if (urlObj.protocol === 'http:') {
      warnings.push('🔒 该链接使用未加密的 HTTP 协议，传输数据不安全');
      if (riskLevel === 'safe') riskLevel = 'suspicious';
    }

  } catch (error) {
    return { riskLevel: 'dangerous', warnings: ['⚠️ 无法解析该链接'] };
  }

  return { riskLevel, warnings };
}

/**
 * 基础默认元数据
 */
function getBasicMetadata(url) {
  try {
    const urlObj = new URL(url);
    const domain = urlObj.hostname.replace('www.', '');
    return {
      url: url,
      title: domain,
      description: '',
      image: '',
      favicon: `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`,
      siteName: domain,
      type: 'website',
      domain: domain
    };
  } catch {
    return {
      url: url,
      title: '外部链接',
      description: '',
      image: '',
      favicon: '',
      siteName: '',
      type: 'website',
      domain: ''
    };
  }
}

/**
 * 抓取网页元数据 (OpenGraph / HTML Meta)
 */
async function fetchPageMetadata(url) {
  if (!isValidHttpUrl(url)) {
    return getBasicMetadata(url);
  }

  const cached = getFromCache(url);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 OmniGe-LinkPreviewBot/1.0',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
      },
      signal: controller.signal,
      timeout: 6000
    });

    clearTimeout(timeout);

    if (!response.ok) {
      const basic = getBasicMetadata(url);
      setCache(url, basic);
      return basic;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      const basic = getBasicMetadata(url);
      setCache(url, basic);
      return basic;
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    const urlObj = new URL(url);
    const domain = urlObj.hostname.replace('www.', '');

    const metadata = {
      url: url,
      title: '',
      description: '',
      image: '',
      favicon: '',
      siteName: '',
      type: 'website',
      domain: domain
    };

    // OpenGraph & Twitter 元数据提取
    metadata.title = $('meta[property="og:title"]').attr('content') ||
                     $('title').text() ||
                     $('meta[name="twitter:title"]').attr('content') || '';

    metadata.description = $('meta[property="og:description"]').attr('content') ||
                           $('meta[name="description"]').attr('content') ||
                           $('meta[name="twitter:description"]').attr('content') || '';

    metadata.image = $('meta[property="og:image"]').attr('content') ||
                     $('meta[name="twitter:image"]').attr('content') ||
                     $('meta[property="og:image:secure_url"]').attr('content') || '';

    metadata.siteName = $('meta[property="og:site_name"]').attr('content') || domain;
    metadata.type = $('meta[property="og:type"]').attr('content') || 'website';

    // Favicon 提取
    metadata.favicon = $('link[rel="icon"]').attr('href') ||
                       $('link[rel="shortcut icon"]').attr('href') ||
                       $('link[rel="apple-touch-icon"]').attr('href') || '';

    // 相对路径转换
    if (metadata.favicon && !metadata.favicon.startsWith('http')) {
      metadata.favicon = new URL(metadata.favicon, url).href;
    }
    if (metadata.image && !metadata.image.startsWith('http')) {
      metadata.image = new URL(metadata.image, url).href;
    }

    // 清理文本
    metadata.title = (metadata.title || domain).trim().substring(0, 200);
    metadata.description = (metadata.description || '').trim().substring(0, 300);

    if (!metadata.favicon) {
      metadata.favicon = `${urlObj.protocol}//${urlObj.hostname}/favicon.ico`;
    }

    setCache(url, metadata);
    return metadata;

  } catch (error) {
    console.warn(`[LinkService] 获取元数据失败 (${url}):`, error.message);
    const basic = getBasicMetadata(url);
    setCache(url, basic);
    return basic;
  }
}

/**
 * 识别链接分类类型
 */
function identifyLinkType(url, metadata = {}) {
  const urlLower = url.toLowerCase();

  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp|ico)(\?|$)/i.test(urlLower) ||
      metadata.image === url) {
    return 'image';
  }

  if (/(youtube\.com|youtu\.be|bilibili\.com|vimeo\.com|tiktok\.com|douyin\.com)/i.test(urlLower)) {
    return 'video';
  }

  if (/(twitter\.com|x\.com|facebook\.com|instagram\.com|t\.me|discord\.com|reddit\.com)/i.test(urlLower)) {
    return 'social';
  }

  if (/github\.com/i.test(urlLower)) {
    return 'github';
  }

  return 'website';
}

/**
 * 主入口：分析 URL（带请求防击穿去重）
 */
async function analyzeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('无效的 URL 参数');
  }

  const trimmedUrl = rawUrl.trim();
  const cacheKey = getCacheKey(trimmedUrl);

  // 1. 如果已有相同 URL 在处理中，复用该 Promise
  if (inflightRequests.has(cacheKey)) {
    return inflightRequests.get(cacheKey);
  }

  const taskPromise = (async () => {
    try {
      // 展开短链接
      let url = trimmedUrl;
      const isShort = isShortUrl(trimmedUrl);
      if (isShort) {
        url = await expandShortUrl(trimmedUrl);
      }

      // 安全校验
      const safety = checkUrlSafety(url);

      // 元数据抓取
      const metadata = await fetchPageMetadata(url);

      // 链接分类
      const linkType = identifyLinkType(url, metadata);

      return {
        originalUrl: rawUrl,
        expandedUrl: url !== rawUrl ? url : undefined,
        url: url,
        ...metadata,
        linkType,
        riskLevel: safety.riskLevel,
        warnings: safety.warnings,
        isShortUrl: isShort
      };
    } catch (error) {
      console.error('[LinkService] 分析链接失败:', error);
      return {
        originalUrl: rawUrl,
        url: rawUrl,
        title: '无法加载预览',
        description: '',
        image: '',
        favicon: '',
        siteName: '',
        type: 'website',
        linkType: 'website',
        riskLevel: 'safe',
        warnings: [],
        isShortUrl: false,
        error: true
      };
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, taskPromise);
  return taskPromise;
}

module.exports = {
  analyzeUrl,
  expandShortUrl,
  checkUrlSafety,
  fetchPageMetadata,
  identifyLinkType,
  isShortUrl,
  isValidHttpUrl
};
