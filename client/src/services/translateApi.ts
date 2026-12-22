// client/src/services/translateApi.ts
import { Converter } from 'opencc-js';
import { invokeAiProxy } from '../utils/aiProxyClient';

export interface TranslateResult {
  result: string;
}

export interface LangTranslateResult {
  result: string;
  original: string;
  targetLang: string;
  engine?: 'opencc' | 'byok-ai';
}

const s2tConverter = Converter({ from: 'cn', to: 'tw' });
const t2sConverter = Converter({ from: 'tw', to: 'cn' });

// Bounded module-level cache so scrolling or re-rendering messages never triggers duplicate AI calls
const MAX_CACHE_SIZE = 300;
const translationCache = new Map<string, string>();

function setCachedTranslation(key: string, value: string): void {
  if (translationCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) {
      translationCache.delete(oldestKey);
    }
  }
  translationCache.set(key, value);
}

export function convertSimplifiedToTraditionalSync(text: string): string {
  if (!text) return '';
  try {
    return s2tConverter(text);
  } catch {
    return text;
  }
}

export function convertTraditionalToSimplifiedSync(text: string): string {
  if (!text) return '';
  try {
    return t2sConverter(text);
  } catch {
    return text;
  }
}

function countDiffChars(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let diff = Math.abs(a.length - b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) diff += 1;
  }
  return diff;
}

export function isTraditional(text: string): boolean {
  if (!text) return false;
  return detectLanguage(text) === 'traditional';
}

export function detectLanguage(text: string): 'simplified' | 'traditional' | 'unknown' {
  if (!text || !/[\u4e00-\u9fff]/.test(text)) return 'unknown';
  const toSimplified = convertTraditionalToSimplifiedSync(text);
  const toTraditional = convertSimplifiedToTraditionalSync(text);
  const tradToSimpDiff = countDiffChars(text, toSimplified);
  const simpToTradDiff = countDiffChars(text, toTraditional);

  if (tradToSimpDiff > simpToTradDiff) return 'traditional';
  if (simpToTradDiff > tradToSimpDiff) return 'simplified';
  return 'unknown';
}

function containsJapaneseKana(text: string): boolean {
  return /[\u3040-\u309f\u30a0-\u30ff]/.test(text);
}

function containsHangul(text: string): boolean {
  return /[\uac00-\ud7af\u1100-\u11ff]/.test(text);
}

function isPredominantlyChineseScript(text: string): boolean {
  if (!text.trim()) return false;
  if (containsJapaneseKana(text) || containsHangul(text)) return false;
  const hanMatches = text.match(/[\u4e00-\u9fff]/g) || [];
  const latinMatches = text.match(/[A-Za-z]/g) || [];
  return hanMatches.length > 0 && hanMatches.length >= latinMatches.length;
}

function normalizeTargetLang(rawLang: string): string {
  const lower = (rawLang || 'zh-CN').trim().toLowerCase();
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower === 'simplified') {
    return 'zh-CN';
  }
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant' || lower === 'traditional') {
    return 'zh-TW';
  }
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('ko')) return 'ko';
  if (lower.startsWith('fr')) return 'fr';
  if (lower.startsWith('de')) return 'de';
  if (lower.startsWith('es')) return 'es';
  return rawLang || 'zh-CN';
}

const TARGET_LANGUAGE_DESCRIPTIONS: Record<string, string> = {
  'zh-CN': 'Simplified Chinese (简体中文)',
  'zh-TW': 'Traditional Chinese (繁體中文)',
  en: 'English',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  fr: 'French (Français)',
  de: 'German (Deutsch)',
  es: 'Spanish (Español)',
};

export const translateApi = {
  s2t: async (text: string): Promise<TranslateResult> => ({
    result: convertSimplifiedToTraditionalSync(text),
  }),

  t2s: async (text: string): Promise<TranslateResult> => ({
    result: convertTraditionalToSimplifiedSync(text),
  }),

  convert: async (text: string): Promise<TranslateResult> => {
    const converted = await smartConvert(text);
    return { result: converted };
  },

  lang: async (text: string, targetLang: string): Promise<LangTranslateResult> => {
    const cleanText = text ?? '';
    const normalizedTarget = normalizeTargetLang(targetLang);

    if (!cleanText.trim()) {
      return {
        result: cleanText,
        original: cleanText,
        targetLang: normalizedTarget,
        engine: 'opencc',
      };
    }

    const cacheKey = `${normalizedTarget}::${cleanText}`;
    const cached = translationCache.get(cacheKey);
    if (cached !== undefined) {
      return {
        result: cached,
        original: cleanText,
        targetLang: normalizedTarget,
      };
    }

    // Fast offline OpenCC conversion when source is Chinese and target is zh-CN or zh-TW
    if (
      (normalizedTarget === 'zh-CN' || normalizedTarget === 'zh-TW') &&
      isPredominantlyChineseScript(cleanText)
    ) {
      const converted =
        normalizedTarget === 'zh-TW'
          ? convertSimplifiedToTraditionalSync(cleanText)
          : convertTraditionalToSimplifiedSync(cleanText);
      setCachedTranslation(cacheKey, converted);
      return {
        result: converted,
        original: cleanText,
        targetLang: normalizedTarget,
        engine: 'opencc',
      };
    }

    // Cross-language translation powered strictly by the caller's BYOK key via ai-proxy
    const targetDescription =
      TARGET_LANGUAGE_DESCRIPTIONS[normalizedTarget] || normalizedTarget;

    const systemPrompt = [
      `You are a precise literary and conversational translator.`,
      `Translate the user's message into ${targetDescription}.`,
      `Rules:`,
      `1. Preserve tone, nuance, punctuation, emojis, line breaks, and Markdown formatting.`,
      `2. Preserve roleplay delimiters such as *...*, 【...】, and （...） around translated actions or thoughts.`,
      `3. Output ONLY the translated text without commentary, quotation marks, or labels.`,
    ].join('\n');

    const { reply } = await invokeAiProxy({
      byokOnly: true,
      temperature: 0.2,
      systemPrompt,
      messages: [{ role: 'user', content: cleanText }],
    });

    const translated = (reply || '').trim();
    if (!translated) {
      throw new Error('Empty translation response');
    }

    setCachedTranslation(cacheKey, translated);
    return {
      result: translated,
      original: cleanText,
      targetLang: normalizedTarget,
      engine: 'byok-ai',
    };
  },
};

export async function simplifiedToTraditional(text: string): Promise<string> {
  return convertSimplifiedToTraditionalSync(text);
}

export async function traditionalToSimplified(text: string): Promise<string> {
  return convertTraditionalToSimplifiedSync(text);
}

export async function smartConvert(text: string): Promise<string> {
  if (!text) return '';
  if (detectLanguage(text) === 'traditional') {
    return convertTraditionalToSimplifiedSync(text);
  }
  return convertSimplifiedToTraditionalSync(text);
}

export async function translateMessage(content: string, targetLang = 'zh-CN'): Promise<string> {
  const res = await translateApi.lang(content, targetLang);
  return res.result;
}
