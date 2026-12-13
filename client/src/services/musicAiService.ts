// client/src/services/musicAiService.ts
// 音乐元信息 AI 自动规范化（自动识别原唱与标准歌名，异常或未配置 BYOK 时静默回退本地规则清洗）

import { invokeAiProxy } from '../utils/aiProxyClient';

export interface NormalizedTrackMetadata {
  standardTitle: string;
  originalArtist: string;
  searchQuery: string;
  usedAi: boolean;
}

interface NormalizeInput {
  rawQuery?: string;
  title?: string;
  artist?: string;
  channelName?: string;
  mode: 'search' | 'lyrics';
}

const CACHE_KEY = 'omnige_music_ai_cache_v2';
const MAX_CACHE_ENTRIES = 120;
const memoryCache = new Map<string, NormalizedTrackMetadata>();
const inflightRequests = new Map<string, Promise<NormalizedTrackMetadata>>();

function loadPersistentCache(): Record<string, NormalizedTrackMetadata> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePersistentCache(key: string, value: NormalizedTrackMetadata) {
  if (typeof window === 'undefined') return;
  try {
    const store = loadPersistentCache();
    store[key] = value;
    const keys = Object.keys(store);
    if (keys.length > MAX_CACHE_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_CACHE_ENTRIES)) {
        delete store[oldKey];
      }
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

const GENERIC_UPLOADER_PATTERNS = [
  'youtube',
  'bilibili',
  'bilibili up主',
  'up主',
  '未知歌手',
  '未知频道',
  'spotify',
  'soundcloud',
  '网易云音乐',
  'qq音乐',
  'apple music',
];

function isGenericUploader(name?: string): boolean {
  if (!name) return true;
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return true;
  return (
    GENERIC_UPLOADER_PATTERNS.includes(trimmed) ||
    trimmed.endsWith('vevo') ||
    trimmed.endsWith('official') ||
    trimmed.endsWith('music') ||
    trimmed.includes('搬运') ||
    trimmed.includes('字幕') ||
    trimmed.includes('音乐台')
  );
}

function trimEdgeSeparators(text: string): string {
  return text
    .replace(/^[\s\-—–|｜/／:：·•~～]+|[\s\-—–|｜/／:：·•~～]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNoiseBrackets(text: string): string {
  return trimEdgeSeparators(
    text
      .replace(/【[^】]*】/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(
        /\((?:official\s*(?:music\s*)?video|mv|hd|4k|8k|hi-?res|audio|lyric(?:s)?|live|cover|翻唱|纯享版|完整版|现场版|高音质|无损|官方版|官方mv)[^)]*\)/gi,
        ' '
      )
      .replace(
        /（(?:official\s*(?:music\s*)?video|mv|hd|4k|8k|hi-?res|audio|lyric(?:s)?|live|cover|翻唱|纯享版|完整版|现场版|高音质|无损|官方版|官方mv)[^）]*）/gi,
        ' '
      )
      .replace(
        /\b(?:official\s*(?:music\s*)?video|music\s*video|official\s*audio|lyric\s*video|4k\s*remaster|mv|live\s*ver\.?|cover)\b/gi,
        ' '
      )
  );
}

export function cleanTrackMetadataFallback(input: NormalizeInput): NormalizedTrackMetadata {
  const sourceText = trimEdgeSeparators(input.title || input.rawQuery || '');

  // 优先提取书名号内的歌名，例如：周杰伦 Jay Chou - 《晴天》
  const quotedTitleMatch = sourceText.match(/[《「『]([^》」』]+)[》」』]/);
  const quotedTitle = quotedTitleMatch?.[1] ? trimEdgeSeparators(quotedTitleMatch[1]) : '';

  const cleaned = stripNoiseBrackets(sourceText.replace(/[《》「」『』]/g, ' '));

  let originalArtist =
    !isGenericUploader(input.artist)
      ? trimEdgeSeparators(input.artist || '')
      : !isGenericUploader(input.channelName)
      ? trimEdgeSeparators(input.channelName || '')
      : '';

  let standardTitle = quotedTitle || cleaned;

  // 拆分 "Artist - Title" 或 "Title - Artist"（兼容有无空格的连字符）
  const dashSplit = cleaned
    .split(/\s+[-—–]\s+|(?<=[\u4e00-\u9fa5A-Za-z0-9)])[-—–](?=[\u4e00-\u9fa5A-Za-z0-9(])/)
    .map(trimEdgeSeparators)
    .filter(Boolean);

  if (dashSplit.length >= 2) {
    const left = dashSplit[0];
    const right = trimEdgeSeparators(dashSplit.slice(1).join(' - '));
    if (!originalArtist && left && right) {
      originalArtist = left;
      standardTitle = quotedTitle || right;
    } else if (originalArtist && left.toLowerCase() === originalArtist.toLowerCase() && right) {
      standardTitle = quotedTitle || right;
    } else if (originalArtist && right.toLowerCase() === originalArtist.toLowerCase() && left) {
      standardTitle = quotedTitle || left;
    }
  } else if (dashSplit.length === 1) {
    standardTitle = quotedTitle || dashSplit[0];
  }

  standardTitle = trimEdgeSeparators(
    standardTitle.replace(/\s+(?:ft\.?|feat\.?)\s+.+$/i, '')
  );

  // 防止标题被清洗成和歌手完全一样（例如原标题是 "周杰伦 Jay Chou -"）
  if (
    standardTitle &&
    originalArtist &&
    standardTitle.toLowerCase() === originalArtist.toLowerCase()
  ) {
    standardTitle = quotedTitle || '';
  }

  const finalTitle = standardTitle || (input.mode === 'search' ? sourceText : '');
  const searchQuery = [finalTitle, originalArtist].filter(Boolean).join(' ').trim();

  return {
    standardTitle: finalTitle,
    originalArtist,
    searchQuery: searchQuery || sourceText,
    usedAi: false,
  };
}

function buildCacheKey(input: NormalizeInput): string {
  return [
    input.mode,
    (input.rawQuery || '').trim().toLowerCase(),
    (input.title || '').trim().toLowerCase(),
    (input.artist || '').trim().toLowerCase(),
  ].join('::');
}

function parseAiJsonResponse(
  reply: string
): { standardTitle?: string; originalArtist?: string; searchQuery?: string } | null {
  const trimmed = (reply || '').trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonCandidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(jsonCandidate);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch {
    const braceMatch = trimmed.match(/\{[\s\S]*\}/);
    if (braceMatch) {
      try {
        return JSON.parse(braceMatch[0]);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function normalizeMusicMetadataWithAi(
  input: NormalizeInput,
  timeoutMs = 3500
): Promise<NormalizedTrackMetadata> {
  const fallback = cleanTrackMetadataFallback(input);
  const rawContent = (input.title || input.rawQuery || '').trim();
  if (!rawContent || /^https?:\/\//i.test(rawContent)) {
    return fallback;
  }

  const cacheKey = buildCacheKey(input);
  const cachedMem = memoryCache.get(cacheKey);
  if (cachedMem) return cachedMem;

  const persistent = loadPersistentCache();
  if (persistent[cacheKey]) {
    memoryCache.set(cacheKey, persistent[cacheKey]);
    return persistent[cacheKey];
  }

  const existingInflight = inflightRequests.get(cacheKey);
  if (existingInflight) {
    return existingInflight;
  }

  const task = (async (): Promise<NormalizedTrackMetadata> => {
    try {
      const systemPrompt = [
        '你是一个音乐曲库与歌词检索助手。',
        '请根据用户输入的搜索词或视频标题/频道名，精准识别该歌曲的「标准歌名」与「原唱歌手/作曲音乐人」。',
        '规则：',
        '1. 去除 MV、4K、Hi-Res、Live、翻唱、完整版、歌词版、Official Video、频道名、UP主名及多余横杠等噪声。',
        '2. 若是翻唱、二创或影视插曲，originalArtist 请尽量填写真正原唱歌手（无明确原唱时可留空）。',
        '3. 仅返回合法 JSON：{"standardTitle":"标准歌名","originalArtist":"原唱歌手","searchQuery":"推荐搜索词"}。',
      ].join('\n');

      const userPrompt = [
        `场景: ${input.mode === 'search' ? '搜索音乐' : '匹配 LRCLIB 动态歌词'}`,
        input.rawQuery ? `输入关键词: ${input.rawQuery}` : '',
        input.title ? `媒体标题: ${input.title}` : '',
        input.artist ? `作者/艺人字段: ${input.artist}` : '',
        input.channelName && input.channelName !== input.artist
          ? `频道/UP主: ${input.channelName}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const proxyPromise = invokeAiProxy({
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        byokOnly: true,
        responseMimeType: 'application/json',
        temperature: 0.1,
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('AI metadata timeout')), timeoutMs)
      );

      const res = await Promise.race([proxyPromise, timeoutPromise]);
      const parsed = parseAiJsonResponse(res.reply);

      const aiTitle = stripNoiseBrackets(String(parsed?.standardTitle || ''));
      const aiArtist =
        typeof parsed?.originalArtist === 'string'
          ? trimEdgeSeparators(parsed.originalArtist)
          : fallback.originalArtist;

      const standardTitle = aiTitle || fallback.standardTitle;
      const originalArtist = aiArtist;
      const searchQuery =
        trimEdgeSeparators(String(parsed?.searchQuery || '')) ||
        [originalArtist, standardTitle].filter(Boolean).join(' ').trim() ||
        fallback.searchQuery;

      const normalized: NormalizedTrackMetadata = {
        standardTitle,
        originalArtist,
        searchQuery,
        usedAi: true,
      };
      memoryCache.set(cacheKey, normalized);
      savePersistentCache(cacheKey, normalized);
      return normalized;
    } catch {
      // 未配置 BYOK、限流或网络超时时静默降级，绝不弹出阻塞窗
      memoryCache.set(cacheKey, fallback);
      return fallback;
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, task);
  return task;
}