// client/src/services/lyricsApi.ts
// 歌词搜索服务（AI 规范化歌名/原唱 + LRCLIB 精确/模糊多轮检索 + 严格相关性校验 + 本地 LRC 解析）

import {
  cleanTrackMetadataFallback,
  normalizeMusicMetadataWithAi,
} from './musicAiService';

export interface LrcLine {
  time: number;
  text: string;
}

export interface LyricSearchResult {
  id: string;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  plainLyrics?: string;
  syncedLyrics?: string;
}

export interface LyricsResponse {
  success: boolean;
  synced?: string;
  plain?: string;
  lines?: LrcLine[];
  isSynced?: boolean;
  matchedTrackName?: string;
  matchedArtistName?: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  usedAi?: boolean;
  error?: string;
}

const lyricsCache = new Map<string, LyricsResponse>();
const MIN_LYRIC_MATCH_SCORE = 45;

/**
 * 解析标准及多时间戳 LRC 文本（例如 [00:12.34][01:20.00]副歌歌词）
 */
export function parseLrcLines(lrcContent?: string): LrcLine[] {
  if (!lrcContent) return [];
  const rows = lrcContent.split(/\r?\n/);
  const parsed: LrcLine[] = [];
  const timeTagGlobal = /\[(\d{1,3}):(\d{2})(?:[:.](\d{1,3}))?\]/g;

  for (const row of rows) {
    const matches = Array.from(row.matchAll(timeTagGlobal));
    if (matches.length === 0) continue;
    const text = row.replace(/\[[^\]]+\]/g, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const msRaw = m[3] || '';
      const ms = msRaw
        ? parseInt(msRaw, 10) / (msRaw.length === 1 ? 10 : msRaw.length === 2 ? 100 : 1000)
        : 0;
      const time = mins * 60 + secs + ms;
      if (Number.isFinite(time) && time >= 0) {
        parsed.push({ time, text });
      }
    }
  }

  parsed.sort((a, b) => a.time - b.time);
  return parsed;
}

function mapLrcLibRow(r: Record<string, unknown>): LyricSearchResult {
  return {
    id: String(r.id ?? `${String(r.trackName || '')}-${String(r.artistName || '')}`),
    trackName: String(r.trackName || r.name || ''),
    artistName: String(r.artistName || ''),
    albumName: r.albumName ? String(r.albumName) : undefined,
    duration: typeof r.duration === 'number' ? r.duration : undefined,
    plainLyrics: r.plainLyrics ? String(r.plainLyrics) : undefined,
    syncedLyrics: r.syncedLyrics ? String(r.syncedLyrics) : undefined,
  };
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\-—–_·•()（）【】[\]《》「」『』'".,!?，。！？]/g, '');
}

function isStringRelated(a: string, b: string): boolean {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 2 && nb.length >= 2 && (na.includes(nb) || nb.includes(na))) {
    return true;
  }
  // 拆分中英文词元做交叉比对（兼容 "周杰伦 Jay Chou" vs "周杰伦"）
  const tokensA = a
    .toLowerCase()
    .split(/[\s\-—–/|,，()（）【】[\]]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const tokensB = b
    .toLowerCase()
    .split(/[\s\-—–/|,，()（）【】[\]]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  return tokensA.some((ta) => tokensB.some((tb) => ta === tb || ta.includes(tb) || tb.includes(ta)));
}

function scoreLyricCandidate(
  item: LyricSearchResult,
  targetTitle: string,
  targetArtist: string,
  durationSeconds?: number
): number {
  const hasSynced = Boolean(item.syncedLyrics && parseLrcLines(item.syncedLyrics).length > 0);
  const hasPlain = Boolean(item.plainLyrics && item.plainLyrics.trim());
  if (!hasSynced && !hasPlain) return -200;

  const titleExact =
    Boolean(targetTitle) &&
    normalizeForMatch(item.trackName) === normalizeForMatch(targetTitle);
  const titleRelated = Boolean(targetTitle) && isStringRelated(item.trackName, targetTitle);

  const artistExact =
    Boolean(targetArtist) &&
    normalizeForMatch(item.artistName) === normalizeForMatch(targetArtist);
  const artistRelated = Boolean(targetArtist) && isStringRelated(item.artistName, targetArtist);

  // 核心防串台拦截：歌名和歌手必须至少有一项有效命中，否则直接淘汰（防止出现《晴天》配出《一剪梅》）
  if (targetTitle && !titleRelated) {
    return -200;
  }
  if (!targetTitle && targetArtist && !artistRelated) {
    return -200;
  }

  let score = hasSynced ? 40 : 15;

  if (titleExact) score += 45;
  else if (titleRelated) score += 25;

  if (artistExact) score += 35;
  else if (artistRelated) score += 20;
  else if (targetArtist) score -= 15;

  if (durationSeconds && durationSeconds > 0 && item.duration && item.duration > 0) {
    const diff = Math.abs(item.duration - durationSeconds);
    if (diff <= 3) score += 25;
    else if (diff <= 8) score += 15;
    else if (diff <= 18) score += 5;
    else if (diff > 45) score -= 20;
  }

  return score;
}

async function fetchLrcLibExact(
  trackName: string,
  artistName: string,
  durationSeconds?: number
): Promise<LyricSearchResult | null> {
  const cleanTrack = trackName.replace(/^[\s\-—–]+|[\s\-—–]+$/g, '').trim();
  const cleanArtist = artistName.replace(/^[\s\-—–]+|[\s\-—–]+$/g, '').trim();
  if (!cleanTrack || !cleanArtist) return null;
  if (normalizeForMatch(cleanTrack) === normalizeForMatch(cleanArtist)) return null;

  try {
    const params = new URLSearchParams({
      track_name: cleanTrack,
      artist_name: cleanArtist,
    });
    if (durationSeconds && durationSeconds > 0) {
      params.set('duration', String(Math.round(durationSeconds)));
    }
    const resp = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
    if (!resp.ok) return null;
    const row = (await resp.json()) as Record<string, unknown>;
    if (!row || (!row.syncedLyrics && !row.plainLyrics)) return null;
    return mapLrcLibRow(row);
  } catch {
    return null;
  }
}

async function fetchLrcLibByFields(
  trackName: string,
  artistName?: string
): Promise<LyricSearchResult[]> {
  const cleanTrack = trackName.replace(/^[\s\-—–]+|[\s\-—–]+$/g, '').trim();
  const cleanArtist = (artistName || '').replace(/^[\s\-—–]+|[\s\-—–]+$/g, '').trim();
  if (!cleanTrack) return [];

  try {
    const params = new URLSearchParams({ track_name: cleanTrack });
    if (cleanArtist) params.set('artist_name', cleanArtist);
    const resp = await fetch(`https://lrclib.net/api/search?${params.toString()}`);
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, 15).map(mapLrcLibRow);
  } catch {
    return [];
  }
}

export const lyricsApi = {
  async searchLyrics(query: string): Promise<LyricSearchResult[]> {
    const clean = query?.trim();
    if (!clean) return [];
    try {
      const resp = await fetch(
        `https://lrclib.net/api/search?q=${encodeURIComponent(clean)}`
      );
      if (!resp.ok) return [];
      const rows = (await resp.json()) as Array<Record<string, unknown>>;
      if (!Array.isArray(rows)) return [];
      return rows.slice(0, 15).map(mapLrcLibRow);
    } catch {
      return [];
    }
  },

  async getLyrics(
    trackName?: string,
    artistName?: string,
    durationSeconds?: number,
    channelName?: string
  ): Promise<LyricsResponse> {
    if (!trackName?.trim()) {
      return { success: false, error: '缺少曲目名称' };
    }

    const fallbackClean = cleanTrackMetadataFallback({
      title: trackName,
      artist: artistName,
      channelName,
      mode: 'lyrics',
    });

    // 自动调用 AI 规范化歌名与原唱（若未配密钥/超时则无感降级）
    const normalized = await normalizeMusicMetadataWithAi(
      {
        title: trackName,
        artist: artistName,
        channelName,
        mode: 'lyrics',
      },
      4000
    );

    const stdTitle = normalized.standardTitle || fallbackClean.standardTitle;
    const stdArtist = normalized.originalArtist || fallbackClean.originalArtist;

    if (!stdTitle) {
      return {
        success: false,
        normalizedTitle: '',
        normalizedArtist: stdArtist,
        usedAi: normalized.usedAi,
        error: '未能识别有效歌名，暂无法匹配歌词',
      };
    }

    const cacheKey = [
      stdTitle.trim().toLowerCase(),
      (stdArtist || '').trim().toLowerCase(),
      durationSeconds ? Math.round(durationSeconds) : '',
    ].join('::');

    const cached = lyricsCache.get(cacheKey);
    if (cached) return cached;

    // 1. 先尝试 LRCLIB /api/get 精准匹配（优先保证带时间轴的同版本歌词）
    if (stdTitle && stdArtist) {
      const exact = await fetchLrcLibExact(stdTitle, stdArtist, durationSeconds);
      if (exact && scoreLyricCandidate(exact, stdTitle, stdArtist, durationSeconds) >= MIN_LYRIC_MATCH_SCORE) {
        const lines = parseLrcLines(exact.syncedLyrics);
        const isSynced = lines.length > 0;
        const result: LyricsResponse = {
          success: true,
          synced: isSynced ? exact.syncedLyrics : undefined,
          plain: exact.plainLyrics || exact.syncedLyrics,
          lines,
          isSynced,
          matchedTrackName: exact.trackName,
          matchedArtistName: exact.artistName,
          normalizedTitle: stdTitle,
          normalizedArtist: stdArtist,
          usedAi: normalized.usedAi,
        };
        lyricsCache.set(cacheKey, result);
        return result;
      }
    }

    // 2. 多策略并发/阶梯检索 LRCLIB /api/search
    const candidatePools = await Promise.all([
      stdArtist ? fetchLrcLibByFields(stdTitle, stdArtist) : Promise.resolve([]),
      lyricsApi.searchLyrics(`${stdTitle} ${stdArtist}`.trim()),
      stdArtist ? lyricsApi.searchLyrics(stdTitle) : Promise.resolve([]),
      fallbackClean.standardTitle && fallbackClean.standardTitle !== stdTitle
        ? lyricsApi.searchLyrics(`${fallbackClean.standardTitle} ${fallbackClean.originalArtist}`.trim())
        : Promise.resolve([]),
    ]);

    const mergedMap = new Map<string, LyricSearchResult>();
    for (const pool of candidatePools) {
      for (const item of pool) {
        if (!item.syncedLyrics && !item.plainLyrics) continue;
        if (!mergedMap.has(item.id)) {
          mergedMap.set(item.id, item);
        }
      }
    }

    const allCandidates = Array.from(mergedMap.values());
    if (allCandidates.length === 0) {
      const emptyRes: LyricsResponse = {
        success: false,
        normalizedTitle: stdTitle,
        normalizedArtist: stdArtist,
        usedAi: normalized.usedAi,
        error: 'LRCLIB 暂未收录该歌曲歌词',
      };
      lyricsCache.set(cacheKey, emptyRes);
      return emptyRes;
    }

    const scoredCandidates = allCandidates
      .map((item) => ({
        item,
        score: scoreLyricCandidate(item, stdTitle, stdArtist, durationSeconds),
      }))
      .filter((entry) => entry.score >= MIN_LYRIC_MATCH_SCORE)
      .sort((a, b) => b.score - a.score);

    if (scoredCandidates.length === 0) {
      const noMatchRes: LyricsResponse = {
        success: false,
        normalizedTitle: stdTitle,
        normalizedArtist: stdArtist,
        usedAi: normalized.usedAi,
        error: '未找到与当前曲目匹配的歌词',
      };
      lyricsCache.set(cacheKey, noMatchRes);
      return noMatchRes;
    }

    const best = scoredCandidates[0].item;
    const parsedLines = parseLrcLines(best.syncedLyrics);
    const isSynced = parsedLines.length > 0;

    const result: LyricsResponse = {
      success: true,
      synced: isSynced ? best.syncedLyrics : undefined,
      plain: best.plainLyrics || (!isSynced ? best.syncedLyrics : undefined),
      lines: parsedLines,
      isSynced,
      matchedTrackName: best.trackName,
      matchedArtistName: best.artistName,
      normalizedTitle: stdTitle,
      normalizedArtist: stdArtist,
      usedAi: normalized.usedAi,
    };
    lyricsCache.set(cacheKey, result);
    return result;
  },
};