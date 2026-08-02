// server/src/services/translateService.js
const OpenCC = require('opencc-js');
const { translate } = require('@vitalets/google-translate-api');

// ========== 缓存与并发控制 ==========
const cache = new Map();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 小时缓存
const MAX_CACHE_SIZE = 2000;
const inflightRequests = new Map(); // 并发请求去重

function getCacheKey(type, text, targetLang = '') {
  return `${type}:${targetLang}:${text.trim()}`;
}

function getFromCache(key) {
  const item = cache.get(key);
  if (item && Date.now() - item.timestamp < CACHE_TTL) {
    return item.data;
  }
  if (item) {
    cache.delete(key);
  }
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
  if (cache.size > MAX_CACHE_SIZE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
}

// ========== 简繁转换 (OpenCC) ==========
let s2tConverter = null;
let t2sConverter = null;

try {
  s2tConverter = OpenCC.Converter({ from: 'cn', to: 'twp' });
  t2sConverter = OpenCC.Converter({ from: 'twp', to: 'cn' });
} catch (err) {
  console.error('[TranslateService] 初始化 OpenCC 失败:', err);
}

/**
 * 简体转繁体
 */
async function simplifiedToTraditional(text) {
  if (!text || typeof text !== 'string' || !text.trim()) return text || '';
  
  const cacheKey = getCacheKey('s2t', text);
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  try {
    let result = text;
    if (s2tConverter) {
      result = await s2tConverter(text);
    }
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error('[TranslateService] 简转繁失败:', error);
    return text;
  }
}

/**
 * 繁体转简体
 */
async function traditionalToSimplified(text) {
  if (!text || typeof text !== 'string' || !text.trim()) return text || '';

  const cacheKey = getCacheKey('t2s', text);
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  try {
    let result = text;
    if (t2sConverter) {
      result = await t2sConverter(text);
    }
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error('[TranslateService] 繁转简失败:', error);
    return text;
  }
}

/**
 * 智能转换（自动检测简繁）
 */
async function smartConvert(text) {
  if (!text || typeof text !== 'string' || !text.trim()) return text || '';

  const hasTraditional = /[愛國學會書龍對發開關體頭點電飛個過後時間門馬鳥魚貝車長東樂為萬與麼體國區實寶學習東西南北廣場電腦機會為於對愛書寫時間來去關閉開發網站]/.test(text);
  if (hasTraditional) {
    return await traditionalToSimplified(text);
  } else {
    return await simplifiedToTraditional(text);
  }
}

// ========== 多语言翻译 ==========
const LANG_MAP = {
  'zh': 'zh-CN',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  'en': 'en',
  'ja': 'ja',
  'ko': 'ko',
  'fr': 'fr',
  'de': 'de',
  'es': 'es',
  'it': 'it',
  'pt': 'pt',
  'ru': 'ru'
};

/**
 * 超时控制包装
 */
function withTimeout(promise, ms = 5000) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`翻译请求超时 (${ms}ms)`));
    }, ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * 文本翻译主方法
 */
async function translateText(text, targetLang = 'en') {
  if (!text || typeof text !== 'string' || !text.trim()) return text || '';
  if (text.length > 5000) {
    return text.substring(0, 5000);
  }

  const cacheKey = getCacheKey('lang', text, targetLang);
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  // 请求防击穿合并
  if (inflightRequests.has(cacheKey)) {
    return inflightRequests.get(cacheKey);
  }

  const taskPromise = (async () => {
    try {
      const to = LANG_MAP[targetLang] || targetLang;
      const res = await withTimeout(translate(text, { to }), 5000);
      let translated = res?.text || text;

      // 如果目标是繁体中文，追加简转繁转换
      if (targetLang === 'zh-TW' || targetLang === 'tw') {
        translated = await simplifiedToTraditional(translated);
      }

      setCache(cacheKey, translated);
      return translated;
    } catch (error) {
      console.warn(`[TranslateService] 翻译失败 (${targetLang}):`, error.message);
      // 降级返回原文
      return text;
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, taskPromise);
  return taskPromise;
}

/**
 * 批量翻译
 */
async function translateBatch(texts, targetLang = 'en') {
  if (!Array.isArray(texts)) return [];
  return await Promise.all(texts.map(text => translateText(text, targetLang)));
}

module.exports = {
  simplifiedToTraditional,
  traditionalToSimplified,
  smartConvert,
  translateText,
  translateBatch
};
