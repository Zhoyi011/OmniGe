// client/src/utils/bannedWordFilter.ts
// 群组自定义敏感词/粗口过滤纯函数（发送前与渲染时双层复用，全员生效）
// 特性：本地简繁体互通（opencc-js，零 API 消耗）、NFKC 全角归一、零宽/不可见字符剥离、
//       行内分隔符插字防绕过、最长词优先匹配与 JSON 卡片结构保护

import { Converter } from 'opencc-js';

export const MAX_ROOM_BANNED_WORDS = 200;
export const MAX_BANNED_WORD_LENGTH = 32;

// 常见零宽、双向控制、软连字符、词连接符等不可见格式字符（使用码点判定避免正则字符类误报）
function isInvisibleCodePoint(cp: number): boolean {
  return (
    cp === 0x00ad ||
    cp === 0x034f ||
    cp === 0x180e ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) ||
    cp === 0xfeff
  );
}

function stripInvisibleChars(input: string): string {
  if (!input) return '';
  let out = '';
  let offset = 0;
  while (offset < input.length) {
    const cp = input.codePointAt(offset);
    if (cp === undefined) break;
    const len = cp > 0xffff ? 2 : 1;
    if (!isInvisibleCodePoint(cp)) {
      out += input.slice(offset, offset + len);
    }
    offset += len;
  }
  return out;
}

// 多字敏感词内允许穿插的“行内混淆分隔符”（不含换行符，避免跨行误伤）
const INLINE_SEPARATOR_CHAR_REGEX =
  /^[\s\u3000\u00A0._·•\-—–/\\|｜*＊+~～,，;；:：!！?？'"`^=#@$%&()（）[\]【】<>《》「」『』]$/;

// 单词内部两个字符之间最多允许插入的混淆字符数（含分隔符与不可见字符）
const MAX_INTER_CHAR_SEPARATORS = 3;

const tradTwToSimp = Converter({ from: 'tw', to: 'cn' });
const tradHkToSimp = Converter({ from: 'hk', to: 'cn' });

// 缓存单字简繁映射，避免高频渲染重复调用 OpenCC
const canonicalCharCache = new Map<string, string>();

export interface BannedWordMaskResult {
  masked: string;
  hitCount: number;
  matchedWords: string[];
}

interface NormalizedCharEntry {
  char: string; // 归一化后的单字/字符（简体 + 小写 + NFKC）
  origStart: number; // 原文 UTF-16 起始偏移
  origEnd: number; // 原文 UTF-16 结束偏移
  isInvisible: boolean;
  isSeparator: boolean;
}

interface MatchSpan {
  startEntryIdx: number;
  endEntryIdx: number; // inclusive
  origStart: number;
  origEnd: number;
  wordKey: string;
}

function toSimplifiedLocal(input: string): string {
  if (!input) return '';
  try {
    // 先按台湾繁转简，再兜底香港异体字转简
    return tradHkToSimp(tradTwToSimp(input));
  } catch {
    return input;
  }
}

function normalizeSingleCodePoint(cp: string): string {
  const cached = canonicalCharCache.get(cp);
  if (cached !== undefined) return cached;
  let normalized = cp;
  try {
    normalized = cp.normalize('NFKC');
  } catch {
    normalized = cp;
  }
  normalized = toSimplifiedLocal(normalized).toLowerCase();
  if (canonicalCharCache.size < 16_000) {
    canonicalCharCache.set(cp, normalized);
  }
  return normalized;
}

/**
 * 将敏感词或待检测片段归一化为“简繁统一 + NFKC 全角转半角 + 小写 + 去不可见字符”的键
 */
export function getCanonicalBannedWordKey(word: string): string {
  if (!word) return '';
  const stripped = stripInvisibleChars(word);
  let nfkc = stripped;
  try {
    nfkc = stripped.normalize('NFKC');
  } catch {
    nfkc = stripped;
  }
  return toSimplifiedLocal(nfkc).toLowerCase().trim();
}

/**
 * 清洗用于匹配对比的词干（额外去除内部常见分隔符，使词库中的 `f.u.c.k` 也能拦截 `fuck`）
 */
function toCompactCanonicalChars(word: string): string[] {
  const canonical = getCanonicalBannedWordKey(word);
  if (!canonical) return [];
  const rawChars = Array.from(canonical);
  const compact = rawChars.filter((ch) => !INLINE_SEPARATOR_CHAR_REGEX.test(ch));
  // 若词本身完全由符号/空白构成，则保留原字符用于字面匹配
  return compact.length > 0 ? compact : rawChars;
}

/**
 * 清洗并规范化群组敏感词列表：
 * - 去除首尾空白和零宽/不可见字符
 * - 忽略大小写与简繁体差异去重（保留先添加的展示形式）
 * - 限制单词长度与总数量上限
 */
export function normalizeBannedWords(rawWords: unknown): string[] {
  if (!Array.isArray(rawWords)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of rawWords) {
    if (typeof item !== 'string') continue;
    const cleaned = stripInvisibleChars(item).trim().slice(0, MAX_BANNED_WORD_LENGTH);
    if (!cleaned) continue;
    const key = getCanonicalBannedWordKey(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_ROOM_BANNED_WORDS) break;
  }

  return result;
}

/**
 * 对比两个敏感词列表是否等价（用于状态同步时避免无效重渲染）
 */
export function areBannedWordListsEqual(
  a?: readonly string[] | null,
  b?: readonly string[] | null
): boolean {
  const normA = normalizeBannedWords(a ? Array.from(a) : []);
  const normB = normalizeBannedWords(b ? Array.from(b) : []);
  if (normA.length !== normB.length) return false;
  for (let i = 0; i < normA.length; i += 1) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

/**
 * 解析批量输入的敏感词文本（支持逗号、中文逗号、分号、换行分隔）
 */
export function parseBannedWordInput(input: string): string[] {
  if (!input || !input.trim()) return [];
  const parts = input.split(/[\n,，;；]+/);
  return normalizeBannedWords(parts);
}

/**
 * 构建原文到归一化字符序列的位置映射表，保证简繁/全角/分隔符变换后仍可精确回映射到原文区间
 */
function buildNormalizedCharMap(text: string): NormalizedCharEntry[] {
  const entries: NormalizedCharEntry[] = [];
  let offset = 0;
  while (offset < text.length) {
    const codePoint = text.codePointAt(offset);
    if (codePoint === undefined) break;
    const charLen = codePoint > 0xffff ? 2 : 1;
    const rawChar = text.slice(offset, offset + charLen);
    const origStart = offset;
    const origEnd = offset + charLen;
    offset = origEnd;

    if (isInvisibleCodePoint(codePoint)) {
      entries.push({
        char: '',
        origStart,
        origEnd,
        isInvisible: true,
        isSeparator: false,
      });
      continue;
    }

    const normalized = normalizeSingleCodePoint(rawChar);
    const subChars = Array.from(normalized);
    if (subChars.length === 0) {
      entries.push({
        char: '',
        origStart,
        origEnd,
        isInvisible: true,
        isSeparator: false,
      });
      continue;
    }

    const isSep = INLINE_SEPARATOR_CHAR_REGEX.test(normalized) || INLINE_SEPARATOR_CHAR_REGEX.test(rawChar);
    for (const sub of subChars) {
      entries.push({
        char: sub,
        origStart,
        origEnd,
        isInvisible: false,
        isSeparator: isSep,
      });
    }
  }
  return entries;
}

interface CompiledBannedWord {
  raw: string;
  key: string;
  chars: string[];
  allowSeparators: boolean;
}

function compileBannedWords(normalizedWords: readonly string[]): CompiledBannedWord[] {
  const compiled: CompiledBannedWord[] = [];
  const seenKey = new Set<string>();

  for (const word of normalizedWords) {
    const key = getCanonicalBannedWordKey(word);
    if (!key) continue;
    const compactChars = toCompactCanonicalChars(word);
    if (compactChars.length === 0) continue;
    const compactKey = compactChars.join('');
    if (seenKey.has(compactKey)) continue;
    seenKey.add(compactKey);

    const hasOnlySymbols = compactChars.every((ch) => INLINE_SEPARATOR_CHAR_REGEX.test(ch));
    compiled.push({
      raw: word,
      key,
      chars: compactChars,
      // 仅对长度 >= 2 且非纯符号词条启用“插字分隔符防绕过”
      allowSeparators: compactChars.length >= 2 && !hasOnlySymbols,
    });
  }

  // 按核心词长降序优先匹配，防止短词截断长词
  compiled.sort((a, b) => b.chars.length - a.chars.length || b.key.length - a.key.length);
  return compiled;
}

/**
 * 尝试从 entries[startIdx] 开始匹配指定敏感词；若命中返回结束条目索引，否则返回 -1
 */
function matchWordAt(
  entries: readonly NormalizedCharEntry[],
  startIdx: number,
  word: CompiledBannedWord
): number {
  const firstEntry = entries[startIdx];
  if (!firstEntry || firstEntry.isInvisible || firstEntry.char !== word.chars[0]) {
    return -1;
  }

  if (word.chars.length === 1) {
    return startIdx;
  }

  let entryIdx = startIdx + 1;
  let wordCharIdx = 1;
  let totalVisibleSeps = 0;
  const maxTotalVisibleSeps = Math.max(2, word.chars.length * 2);

  while (wordCharIdx < word.chars.length) {
    const expected = word.chars[wordCharIdx];
    let skippedVisibleSeps = 0;
    let matchedIdx = -1;

    while (entryIdx < entries.length) {
      const cur = entries[entryIdx];
      if (cur.isInvisible) {
        entryIdx += 1;
        continue;
      }
      if (cur.char === expected) {
        matchedIdx = entryIdx;
        entryIdx += 1;
        break;
      }
      if (
        word.allowSeparators &&
        cur.isSeparator &&
        cur.char !== '\n' &&
        cur.char !== '\r' &&
        skippedVisibleSeps < MAX_INTER_CHAR_SEPARATORS &&
        totalVisibleSeps < maxTotalVisibleSeps
      ) {
        skippedVisibleSeps += 1;
        totalVisibleSeps += 1;
        entryIdx += 1;
        continue;
      }
      return -1;
    }

    if (matchedIdx === -1) return -1;
    wordCharIdx += 1;
    if (wordCharIdx === word.chars.length) {
      return matchedIdx;
    }
  }

  return -1;
}

function countVisibleChars(slice: string): number {
  const compact = stripInvisibleChars(slice);
  return Math.max(1, Array.from(compact).length);
}

/**
 * 将命中敏感词的文本替换为等长 `*`
 * - 支持简繁体双向等价匹配（简体词拦繁体，繁体词拦简体）
 * - 支持全角/半角 NFKC 归一化、大小写忽略
 * - 支持零宽/不可见字符及行内分隔符插字防绕过（如 `b.a.d`、`傻 逼`、`廢_物`）
 * - 按词长降序优先匹配，合并重叠命中区间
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

  const compiled = compileBannedWords(normalized);
  if (compiled.length === 0) {
    return { masked: text, hitCount: 0, matchedWords: [] };
  }

  const entries = buildNormalizedCharMap(text);
  const candidates: MatchSpan[] = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.isInvisible) continue;
    for (const word of compiled) {
      if (entry.char !== word.chars[0]) continue;
      const endIdx = matchWordAt(entries, i, word);
      if (endIdx !== -1) {
        candidates.push({
          startEntryIdx: i,
          endEntryIdx: endIdx,
          origStart: entries[i].origStart,
          origEnd: entries[endIdx].origEnd,
          wordKey: word.key,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return { masked: text, hitCount: 0, matchedWords: [] };
  }

  // 按起始位置与长度优先级选择无重叠命中区间（长词优先覆盖短词）
  candidates.sort((a, b) => {
    const lenA = a.origEnd - a.origStart;
    const lenB = b.origEnd - b.origStart;
    if (a.origStart !== b.origStart) return a.origStart - b.origStart;
    return lenB - lenA;
  });

  // 再次以“长词先占位”策略筛选，确保如 `大笨蛋` 不会先被短词或交叉词拆散
  const byLengthDesc = [...candidates].sort((a, b) => {
    const lenA = a.origEnd - a.origStart;
    const lenB = b.origEnd - b.origStart;
    if (lenB !== lenA) return lenB - lenA;
    return a.origStart - b.origStart;
  });

  const accepted: MatchSpan[] = [];
  for (const span of byLengthDesc) {
    const overlaps = accepted.some(
      (existing) => span.origStart < existing.origEnd && span.origEnd > existing.origStart
    );
    if (!overlaps) {
      accepted.push(span);
    }
  }
  accepted.sort((a, b) => a.origStart - b.origStart);

  const matchedSet = new Set<string>();
  let cursor = 0;
  let masked = '';

  for (const span of accepted) {
    if (span.origStart > cursor) {
      masked += text.slice(cursor, span.origStart);
    }
    const rawSlice = text.slice(span.origStart, span.origEnd);
    masked += '*'.repeat(countVisibleChars(rawSlice));
    matchedSet.add(span.wordKey);
    cursor = span.origEnd;
  }

  if (cursor < text.length) {
    masked += text.slice(cursor);
  }

  return {
    masked,
    hitCount: accepted.length,
    matchedWords: Array.from(matchedSet),
  };
}

/**
 * 判断文本是否命中任意群组敏感词
 */
export function containsBannedWord(
  text: string,
  bannedWords?: readonly string[] | null
): boolean {
  if (!text || !bannedWords || bannedWords.length === 0) return false;
  return maskBannedWords(text, bannedWords).hitCount > 0;
}

/**
 * 判断字符串是否为可解析的 JSON 对象卡片（避免普通文本 `{敏感词}` 被误跳过）
 */
function isStructuredJsonObjectPayload(trimmed: string): boolean {
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

/**
 * 快速文本脱敏便捷方法（若传入内容是合法 JSON 对象卡片则保持原样，避免破坏结构）
 */
export function applyRoomWordFilter(
  text: string,
  bannedWords?: readonly string[] | null
): string {
  if (!text || !bannedWords || bannedWords.length === 0) return text;
  if (isStructuredJsonObjectPayload(text.trim())) {
    return text;
  }
  return maskBannedWords(text, bannedWords).masked;
}
