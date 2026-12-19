// client/src/utils/bannedWordFilter.ts
// 群组自定义敏感词/粗口过滤纯函数（发送前与渲染时双层复用，全员生效）

export const MAX_ROOM_BANNED_WORDS = 200;
export const MAX_BANNED_WORD_LENGTH = 32;

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;

export interface BannedWordMaskResult {
  masked: string;
  hitCount: number;
  matchedWords: string[];
}

/**
 * 清洗并规范化群组敏感词列表：
 * - 去除首尾空白和零宽字符
 * - 忽略大小写去重
 * - 限制单词长度与总数量上限
 */
export function normalizeBannedWords(rawWords: unknown): string[] {
  if (!Array.isArray(rawWords)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of rawWords) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(ZERO_WIDTH_REGEX, '').trim().slice(0, MAX_BANNED_WORD_LENGTH);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_ROOM_BANNED_WORDS) break;
  }

  return result;
}

/**
 * 解析批量输入的敏感词文本（支持逗号、中文逗号、分号、换行分隔）
 */
export function parseBannedWordInput(input: string): string[] {
  if (!input || !input.trim()) return [];
  const parts = input.split(/[\n,，;；]+/);
  return normalizeBannedWords(parts);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 将命中敏感词的文本替换为等长 `*`（按词长降序优先匹配，忽略大小写与常见零宽字符）
 */
export function maskBannedWords(
  text: string,
  bannedWords?: readonly string[] | null
): BannedWordMaskResult {
  if (!text) {
    return { masked: '', hitCount: 0, matchedWords: [] };
  }
  const normalized = normalizeBannedWords(bannedWords ? Array.from(bannedWords) : []);
  if (normalized.length === 0) {
    return { masked: text, hitCount: 0, matchedWords: [] };
  }

  // 按长度降序排列，防止短词截断长词匹配
  const sorted = [...normalized].sort((a, b) => b.length - a.length);
  const patternParts = sorted.map((word) => {
    const chars = Array.from(word);
    return chars.map((ch) => escapeRegExp(ch)).join('[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]*');
  });

  const regex = new RegExp(`(${patternParts.join('|')})`, 'gi');
  const matchedSet = new Set<string>();
  let hitCount = 0;

  const masked = text.replace(regex, (match) => {
    hitCount += 1;
    const compact = match.replace(ZERO_WIDTH_REGEX, '');
    const originalLength = Array.from(compact).length;
    matchedSet.add(compact.toLowerCase());
    return '*'.repeat(Math.max(1, originalLength));
  });

  return {
    masked,
    hitCount,
    matchedWords: Array.from(matchedSet),
  };
}

/**
 * 快速文本脱敏便捷方法（若传入内容是 JSON 卡片字符串则保持原样，避免破坏结构）
 */
export function applyRoomWordFilter(
  text: string,
  bannedWords?: readonly string[] | null
): string {
  if (!text || !bannedWords || bannedWords.length === 0) return text;
  const trimmed = text.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return text;
  }
  return maskBannedWords(text, bannedWords).masked;
}
