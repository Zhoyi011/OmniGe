// client/src/services/translateApi.ts
import { request } from './api';

// ========== 类型定义 ==========
export interface TranslateResult {
  result: string;
}

export interface LangTranslateResult {
  result: string;
  original: string;
  targetLang: string;
}

async function translateRequest<T>(endpoint: string, data: object): Promise<T> {
  return request<T>(endpoint, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

// ========== 核心 API 方法 ==========
export const translateApi = {
  /**
   * 简体转繁体 REST API
   */
  s2t: (text: string): Promise<TranslateResult> => {
    return translateRequest<TranslateResult>('/translate/s2t', { text });
  },

  /**
   * 繁体转简体 REST API
   */
  t2s: (text: string): Promise<TranslateResult> => {
    return translateRequest<TranslateResult>('/translate/t2s', { text });
  },

  /**
   * 智能转换 REST API
   */
  convert: (text: string): Promise<TranslateResult> => {
    return translateRequest<TranslateResult>('/translate/convert', { text });
  },

  /**
   * 多语言翻译 REST API
   */
  lang: (text: string, targetLang: string): Promise<LangTranslateResult> => {
    return translateRequest<LangTranslateResult>('/translate/lang', { text, targetLang });
  }
};

// ========== 便捷封装与辅助函数 ==========

/**
 * 简体转繁体 (直接返回字符串)
 */
export async function simplifiedToTraditional(text: string): Promise<string> {
  if (!text || !text.trim()) return text;
  try {
    const data = await translateApi.s2t(text);
    return data.result || text;
  } catch (error) {
    console.error('简转繁失败:', error);
    return text;
  }
}

/**
 * 繁体转简体 (直接返回字符串)
 */
export async function traditionalToSimplified(text: string): Promise<string> {
  if (!text || !text.trim()) return text;
  try {
    const data = await translateApi.t2s(text);
    return data.result || text;
  } catch (error) {
    console.error('繁转简失败:', error);
    return text;
  }
}

/**
 * 智能转换（自动检测）
 */
export async function smartConvert(text: string): Promise<string> {
  if (!text || !text.trim()) return text;
  
  const hasTraditional = /[愛國學會書龍對發開關體頭點電飛個過後時間門馬鳥魚貝車長東樂為萬與麼體國區實寶學習東西南北廣場電腦機會為於對愛書寫時間來去關閉開發網站]/.test(text);
  
  if (hasTraditional) {
    return traditionalToSimplified(text);
  } else {
    return simplifiedToTraditional(text);
  }
}

/**
 * 检测是否为繁体文本
 */
export function isTraditional(text: string): boolean {
  if (!text) return false;
  
  const traditionalChars = /[愛國學會書龍對發開關體頭點電飛個過後時間門馬鳥魚貝車長東樂為萬與麼體國區實寶學習東西南北廣場電腦機會為於對愛書寫時間來去關閉開發網站]/g;
  const simplifiedChars = /[爱国学书龙对发开关体头点电飞个过后时间门马鸟鱼贝车长东乐为万与么体国区实宝学习东西南北广场电脑机会为于对爱书写时间来去关闭开发网站]/g;
  
  const traditionalMatch = (text.match(traditionalChars) || []).length;
  const simplifiedMatch = (text.match(simplifiedChars) || []).length;
  
  if (traditionalMatch === 0 && simplifiedMatch === 0) return false;
  
  return traditionalMatch > simplifiedMatch;
}

/**
 * 检测语言分类
 */
export function detectLanguage(text: string): 'simplified' | 'traditional' | 'unknown' {
  if (!text) return 'unknown';
  if (isTraditional(text)) return 'traditional';
  
  const simplifiedChars = /[爱国学书龙对发开关体头点电飞个过后时间门马鸟鱼贝车长东乐为万与么]/;
  if (simplifiedChars.test(text)) return 'simplified';
  
  return 'unknown';
}

/**
 * 智能转换辅助（保留原有功能）
 */
export async function translateMessage(content: string): Promise<string> {
  return smartConvert(content);
}
