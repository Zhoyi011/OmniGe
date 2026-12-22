// client/src/utils/musicSearchHelpers.ts
// 音乐检索归一化、简繁统一、已有歌词匹配与音频优先排序纯逻辑

import { Converter } from 'opencc-js';

const tradToSimpConverter = Converter({ from: 'tw', to: 'cn' });

export interface TrackMetadataForMatching {
  id?: string;
  videoUrl?: string;
  platform?: string;
  title?: string;
  artist?: string;
  channelName?: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  cleanTitle?: string;
  matchedTrackName?: string;
  matchedArtistName?: string;
  metaKey?: string | null;
  trackKey?: string;
}

export interface MusicRankingCandidate {
  id?: string;
  title?: string;
  artist?: string;
  channelName?: string;
  platform?: string;
  videoUrl?: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  cleanTitle?: string;
  hasSavedLyrics?: boolean;
  durationSeconds?: number;
}

export interface AudioPriorityOptions {
  query?: string;
  preferredTitle?: string;
  preferredArtist?: string;
}

const GENERIC_UPLOADERS = new Set([
  'youtube',
  'bilibili',
  'bilibiliup主',
  'up主',
  '未知歌手',
  '未知频道',
  'spotify',
  'soundcloud',
  '网易云音乐',
  'qq音乐',
  'applemusic',
]);

const GENERIC_TITLE_TOKENS = new Set([
  '未命名曲目',
  '音频曲目',
  '分享曲目',
  'bilibili分享曲目',
  'youtube分享曲目',
  'spotify分享曲目',
  'soundcloud分享曲目',
  '网易云音乐分享曲目',
  'qq音乐分享曲目',
  'applemusic分享曲目',
  'music',
  'audio',
  'video',
]);

export function toSimplifiedMusicText(text?: string): string {
  if (!text) return '';
  try {
    return tradToSimpConverter(text);
  } catch {
    return text;
  }
}

export function normalizeSimplifiedMetaToken(text?: string): string {
  const simplified = toSimplifiedMusicText(text || '');
  return simplified
    .toLowerCase()
    .replace(
      /[\s\-—–_·•()（）【】[\]《》「」『』'".,!?，。！？/／|｜:：~～@#￥$%&*+]+/g,
      ''
    )
    .trim();
}

export function stripMusicTitleDecorators(text?: string): string {
  if (!text) return '';
  const simplified = toSimplifiedMusicText(text);
  return simplified
    .replace(/【[^】]*】/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:official\s*(?:music\s*)?video|music\s*video|official\s*audio|lyric\s*video|mv|hd|4k|8k|hi-?res|audio|lyric(?:s)?|live|cover|remaster(?:ed)?|ver\.?|version|remix|karaoke|ktv|instrumental|翻唱|纯享版|完整版|现场版|高音质|无损|官方版|官方mv|动态歌词|歌词版|纯音频|原唱|伴奏)[^)]*\)/gi,
      ' '
    )
    .replace(
      /（(?:official\s*(?:music\s*)?video|music\s*video|official\s*audio|lyric\s*video|mv|hd|4k|8k|hi-?res|audio|lyric(?:s)?|live|cover|remaster(?:ed)?|ver\.?|version|remix|karaoke|ktv|instrumental|翻唱|纯享版|完整版|现场版|高音质|无损|官方版|官方mv|动态歌词|歌词版|纯音频|原唱|伴奏)[^）]*）/gi,
      ' '
    )
    .replace(
      /\b(?:official\s*(?:music\s*)?video|music\s*video|official\s*audio|lyric\s*video|4k\s*remaster|mv|live\s*ver\.?)\b/gi,
      ' '
    )
    .replace(/[《》「」『』]/g, ' ')
    .replace(/\s+(?:ft\.?|feat\.?)\s+.+$/i, ' ')
    .replace(/^[\s\-—–|｜/／:：·•~～]+|[\s\-—–|｜/／:：·•~～]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripAllParentheticalSubtitles(text?: string): string {
  const base = stripMusicTitleDecorators(text);
  if (!base) return '';
  const withoutParens = base
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/^[\s\-—–|｜/／:：·•~～]+|[\s\-—–|｜/／:：·•~～]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutParens || base;
}

export function isLikelyUploaderChannelName(name?: string): boolean {
  if (!name) return true;
  const simp = toSimplifiedMusicText(name).trim().toLowerCase();
  const token = normalizeSimplifiedMetaToken(simp);
  if (!token || GENERIC_UPLOADERS.has(token)) return true;

  // YouTube "- Topic" 主题频道其实是官方纯音频发行频道的歌手本体（如 "刘若英 - Topic"），不应视为普通搬运号
  if (/\s*-\s*topic$/i.test(name)) {
    return false;
  }

  return (
    /(搬运|字幕组|字幕君|音乐台|音乐频道|音乐分享|曲库|唱片|records|music\s*channel|lyrics|歌词馆|电台|tv)$/i.test(
      simp
    ) ||
    simp.includes('搬运') ||
    simp.includes('音乐分享') ||
    simp.includes('歌词') ||
    simp.includes('唱片') ||
    simp.endsWith('vevo') ||
    simp.endsWith('official') ||
    simp.endsWith('records')
  );
}

export function cleanArtistDisplayName(artist?: string): string {
  if (!artist) return '';
  return toSimplifiedMusicText(artist)
    .replace(/\s*-\s*topic$/i, '')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTitleDashSegments(rawText: string): string[] {
  const clean = stripMusicTitleDecorators(rawText);
  if (!clean) return [];
  return clean
    .split(/\s+[-—–|｜/／]\s+|(?<=[\u4e00-\u9fa5A-Za-z0-9)])[-—–](?=[\u4e00-\u9fa5A-Za-z0-9(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface ExtractedMatchSignals {
  titleCandidates: string[];
  titleTokens: string[];
  artistCandidates: string[];
  artistTokens: string[];
  metaKeys: string[];
  artistFromChannelOnly: boolean;
}

export function extractMatchSignals(
  item: TrackMetadataForMatching
): ExtractedMatchSignals {
  const titleSet = new Set<string>();
  const artistSet = new Set<string>();

  const pushTitle = (val?: string) => {
    if (!val) return;
    const stripped = stripMusicTitleDecorators(val);
    const core = stripAllParentheticalSubtitles(val);
    if (stripped) titleSet.add(stripped);
    if (core) titleSet.add(core);
    // 兼容港台/官方频道常见的中英双语标题，如 "後來 Later"、"演員 Actor"
    for (const variant of [stripped, core]) {
      const bilingualMatch = variant.match(/^([\u4e00-\u9fff·]{2,})\s+[A-Za-z][A-Za-z0-9\s.'-]{1,28}$/);
      if (bilingualMatch?.[1]) {
        titleSet.add(bilingualMatch[1].trim());
      }
    }
  };

  const pushArtist = (val?: string, allowUploader = false) => {
    if (!val) return;
    const cleaned = cleanArtistDisplayName(val);
    if (!cleaned) return;
    if (!allowUploader && isLikelyUploaderChannelName(cleaned)) return;
    artistSet.add(cleaned);
    // 若包含中英文双名如 "刘若英 René Liu"，同时保留整段与首个中文/英文片段
    const slashParts = cleaned
      .split(/[/／、,&]|(?:\s+(?=[A-Z][a-z]+))/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (slashParts.length >= 2) {
      for (const part of slashParts) {
        if (!isLikelyUploaderChannelName(part)) {
          artistSet.add(part);
        }
      }
    }
  };

  const rawTitle = (item.title || '').trim();
  const quotedMatch = rawTitle.match(/[《「『]([^》」』]+)[》」』]/);
  if (quotedMatch?.[1]) {
    pushTitle(quotedMatch[1]);
  }

  pushTitle(item.normalizedTitle);
  pushTitle(item.cleanTitle);
  pushTitle(item.matchedTrackName);
  pushTitle(rawTitle);

  const dashParts = rawTitle ? splitTitleDashSegments(rawTitle) : [];
  if (dashParts.length >= 2) {
    // 兼容 "歌手 - 歌名" 与 "歌名 - 歌手"
    pushTitle(dashParts[0]);
    pushTitle(dashParts[dashParts.length - 1]);
    if (dashParts.length === 2) {
      pushArtist(dashParts[0]);
      pushArtist(dashParts[1]);
    }
  }

  pushArtist(item.normalizedArtist);
  pushArtist(item.matchedArtistName);
  pushArtist(item.artist);
  pushArtist(item.channelName);

  const rawArtistToken = normalizeSimplifiedMetaToken(cleanArtistDisplayName(item.artist));
  const rawChannelToken = normalizeSimplifiedMetaToken(cleanArtistDisplayName(item.channelName));
  const artistFromChannelOnly =
    Boolean(rawArtistToken) &&
    (rawArtistToken === rawChannelToken || isLikelyUploaderChannelName(item.artist)) &&
    !item.normalizedArtist &&
    !item.matchedArtistName;

  const titleCandidates = Array.from(titleSet);
  const artistCandidates = Array.from(artistSet);

  const titleTokens = Array.from(
    new Set(
      titleCandidates
        .map((t) => normalizeSimplifiedMetaToken(t))
        .filter((t) => t.length >= 2 && !GENERIC_TITLE_TOKENS.has(t))
    )
  );

  const artistTokens = Array.from(
    new Set(
      artistCandidates
        .map((a) => normalizeSimplifiedMetaToken(a))
        .filter((a) => a.length >= 1)
    )
  );

  const metaKeySet = new Set<string>();
  if (item.metaKey && item.metaKey.startsWith('meta:')) {
    const rawParts = item.metaKey.slice(5).split('::');
    const simpMetaTitle = normalizeSimplifiedMetaToken(rawParts[0]);
    const simpMetaArtist = normalizeSimplifiedMetaToken(rawParts[1]);
    if (simpMetaTitle && simpMetaArtist) {
      metaKeySet.add(`meta:${simpMetaTitle}::${simpMetaArtist}`);
    }
    metaKeySet.add(item.metaKey);
  }

  for (const tTok of titleTokens) {
    for (const aTok of artistTokens) {
      if (tTok === aTok) continue;
      metaKeySet.add(`meta:${tTok}::${aTok}`.slice(0, 240));
      if (metaKeySet.size >= 16) break;
    }
    if (metaKeySet.size >= 16) break;
  }

  return {
    titleCandidates,
    titleTokens,
    artistCandidates,
    artistTokens,
    metaKeys: Array.from(metaKeySet),
    artistFromChannelOnly,
  };
}

function areArtistTokenListsCompatible(
  aTokens: string[],
  bTokens: string[]
): boolean {
  if (aTokens.length === 0 || bTokens.length === 0) return true;
  for (const a of aTokens) {
    for (const b of bTokens) {
      if (a === b) return true;
      if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) {
        return true;
      }
    }
  }
  return false;
}

export function doesLyricsRecordMatchTrack(
  queryItem: TrackMetadataForMatching,
  recordItem: TrackMetadataForMatching
): boolean {
  const qSignals = extractMatchSignals(queryItem);
  const rSignals = extractMatchSignals(recordItem);

  // 1. 强 metaKey 交集直接命中
  for (const mk of qSignals.metaKeys) {
    if (rSignals.metaKeys.includes(mk)) {
      return true;
    }
  }

  // 2. 繁简归一化后的核心歌名必须命中（避免误匹配不同歌曲）
  const sharedTitle = qSignals.titleTokens.some((qt) => rSignals.titleTokens.includes(qt));
  if (!sharedTitle) {
    return false;
  }

  // 3. 当一方艺人缺失或仅为上传频道名（例如 YouTube 搬运/唱片频道）时，允许以标准化歌名兜底命中
  if (
    qSignals.artistFromChannelOnly ||
    rSignals.artistFromChannelOnly ||
    qSignals.artistTokens.length === 0 ||
    rSignals.artistTokens.length === 0
  ) {
    return true;
  }

  // 4. 双方均有非频道艺人名时，校验歌手一致（或至少不发生明显排斥）
  if (areArtistTokenListsCompatible(qSignals.artistTokens, rSignals.artistTokens)) {
    return true;
  }

  // 5. 若某搜索结果标题本身包含 "歌手 - 歌名" 且另一方 normalizedArtist 被包含于对方完整标题中，也视为同一首
  const qFullToken = normalizeSimplifiedMetaToken(queryItem.title);
  const rFullToken = normalizeSimplifiedMetaToken(recordItem.title);
  if (
    rSignals.artistTokens.some((ra) => ra.length >= 2 && qFullToken.includes(ra)) ||
    qSignals.artistTokens.some((qa) => qa.length >= 2 && rFullToken.includes(qa))
  ) {
    return true;
  }

  return false;
}

export interface QueryIntentFlags {
  wantsMv: boolean;
  wantsLive: boolean;
  wantsCover: boolean;
  wantsInstrumental: boolean;
}

export function parseMusicQueryIntent(query?: string): QueryIntentFlags {
  const q = toSimplifiedMusicText(query || '').toLowerCase();
  return {
    wantsMv: /\bmv\b|music\s*video|官方视频|视频版/.test(q),
    wantsLive: /\blive\b|现场|演唱会|音乐节/.test(q),
    wantsCover: /\bcover\b|翻唱|翻自/.test(q),
    wantsInstrumental: /\b(?:instrumental|karaoke|ktv)\b|伴奏|纯音乐|消音/.test(q),
  };
}

export function scoreMusicCandidateForAudioPriority(
  candidate: MusicRankingCandidate,
  options?: AudioPriorityOptions
): number {
  const rawTitle = toSimplifiedMusicText(candidate.title || '');
  const lowerTitle = rawTitle.toLowerCase();
  const channel = toSimplifiedMusicText(candidate.channelName || '').toLowerCase();
  const artist = toSimplifiedMusicText(candidate.artist || '').toLowerCase();
  const intent = parseMusicQueryIntent(options?.query);

  let score = 0;

  // 正向加分：纯音频 / Official Audio / Topic 频道 / 歌词版 / 原唱
  if (/\s*-\s*topic$/i.test(candidate.channelName || '') || /\s*-\s*topic$/i.test(candidate.artist || '')) {
    score += 45;
  }
  if (/official\s*audio/i.test(lowerTitle)) {
    score += 45;
  } else if (/\baudio\b|纯音频|纯享|音源|完整音频|无损|hi-?res/i.test(lowerTitle)) {
    score += 32;
  }
  if (/lyric(?:s)?(?:\s*video)?|歌词版|动态歌词|歌词/i.test(lowerTitle)) {
    score += 24;
  }
  if (/原唱/.test(lowerTitle)) {
    score += 18;
  }
  if (candidate.platform === 'audio') {
    score += 25;
  }

  // 负向惩罚：MV / Live / Cover / 伴奏 / Remix（除非用户显式搜索该类型）
  if (!intent.wantsMv) {
    if (/official\s*music\s*video|music\s*video|official\s*video/i.test(lowerTitle)) {
      score -= 80;
    } else if (/(?:^|[\s【[(「（])mv(?:$|[\s】\])」）])|官方mv/i.test(lowerTitle)) {
      score -= 68;
    }
  }

  if (!intent.wantsLive) {
    if (/(?:^|[\s【[(「（])live(?:$|[\s】\])」）])|现场|演唱会|音乐节/i.test(lowerTitle)) {
      score -= 50;
    }
  }

  if (!intent.wantsCover) {
    if (/(?:^|[\s【[(「（])cover(?:$|[\s】\])」）])|翻唱|翻自/i.test(lowerTitle)) {
      score -= 55;
    }
  }

  if (!intent.wantsInstrumental) {
    if (/\b(?:instrumental|karaoke|ktv|remix)\b|伴奏|dj版|reaction|解说|教学|吉他谱|1小时|循环/i.test(lowerTitle)) {
      score -= 65;
    }
  }

  // 歌名 / 歌手精准度加分
  const prefTitleToken = normalizeSimplifiedMetaToken(
    stripAllParentheticalSubtitles(options?.preferredTitle)
  );
  if (prefTitleToken.length >= 2) {
    const signals = extractMatchSignals(candidate);
    if (signals.titleTokens.includes(prefTitleToken)) {
      score += 30;
    } else if (normalizeSimplifiedMetaToken(lowerTitle).includes(prefTitleToken)) {
      score += 15;
    }
  }

  const prefArtistToken = normalizeSimplifiedMetaToken(cleanArtistDisplayName(options?.preferredArtist));
  if (prefArtistToken.length >= 1) {
    const combinedArtist =
      normalizeSimplifiedMetaToken(artist) +
      ' ' +
      normalizeSimplifiedMetaToken(channel) +
      ' ' +
      normalizeSimplifiedMetaToken(lowerTitle);
    if (combinedArtist.includes(prefArtistToken)) {
      score += 22;
    }
  }

  return score;
}

export function rankMusicCandidatesForResolution<T extends MusicRankingCandidate>(
  candidates: readonly T[],
  options?: AudioPriorityOptions
): T[] {
  if (candidates.length <= 1) return [...candidates];
  return candidates
    .map((item, idx) => ({
      item,
      idx,
      hasSavedLyrics: item.hasSavedLyrics ? 1 : 0,
      audioScore: scoreMusicCandidateForAudioPriority(item, options),
    }))
    .sort((a, b) => {
      if (b.hasSavedLyrics !== a.hasSavedLyrics) {
        return b.hasSavedLyrics - a.hasSavedLyrics;
      }
      if (b.audioScore !== a.audioScore) {
        return b.audioScore - a.audioScore;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export function buildAudioPreferredSearchQuery(
  title: string,
  artist?: string,
  explicitQuery?: string
): string {
  const intent = parseMusicQueryIntent(explicitQuery || title);
  const base = [title.trim(), (artist || '').trim()].filter(Boolean).join(' ').trim();
  if (!base) return (explicitQuery || '').trim();
  if (intent.wantsMv || intent.wantsLive || intent.wantsCover || intent.wantsInstrumental) {
    return (explicitQuery || base).trim();
  }
  return base;
}
