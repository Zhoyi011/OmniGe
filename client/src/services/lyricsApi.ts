// client/src/services/lyricsApi.ts
// 歌词搜索服务（AI 规范化歌名/原唱 + LRCLIB 精确/模糊多轮检索 + 本地 LRC 解析）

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

function scoreLyricCandidate(
  item: LyricSearchResult,
  targetTitle: string,
  targetArtist: string,
  durationSeconds?: number
): number {
  let score = 0;
  if (item.syncedLyrics && parseLrcLines(item.syncedLyrics).length > 0) {
    score += 60;
  } else if (item.plainLyrics && item.plainLyrics.trim()) {
    score += 20;
  } else {
    return -100;
  }

  const itemTitle = item.trackName.toLowerCase();
  const itemArtist = item.artistName.toLowerCase();
  const titleNorm = targetTitle.toLowerCase();
  const artistNorm = targetArtist.toLowerCase();

  if (titleNorm && itemTitle === titleNorm) score += 30;
  else if (titleNorm && (itemTitle.includes(titleNorm) || titleNorm.includes(itemTitle))) score += 16;

  if (artistNorm && itemArtist === artistNorm) score += 25;
  else if (artistNorm && (itemArtist.includes(artistNorm) || artistNorm.includes(itemArtist))) score += 14;

  if (durationSeconds && durationSeconds > 0 && item.duration && item.duration > 0) {
    const diff = Math.abs(item.duration - durationSeconds);
    if (diff <= 3) score += 24;
    else if (diff <= 8) score += 15;
    else if (diff <= 18) score += 6;
    else if (diff > 45) score -= 12;
  }

  return score;
}

async function fetchLrcLibExact(
  trackName: string,
  artistName: string,
  durationSeconds?: number
): Promise<LyricSearchResult | null> {
  if (!trackName.trim() || !artistName.trim()) return null;
  try {
    const params = new URLSearchParams({
      track_name: trackName.trim(),
      artist_name: artistName.trim(),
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
  if (!trackName.trim()) return [];
  try {
    const params = new URLSearchParams({ track_name: trackName.trim() });
    if (artistName?.trim()) params.set('artist_name', artistName.trim());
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

    const cacheKey = [
      trackName.trim().toLowerCase(),
      (artistName || '').trim().toLowerCase(),
      durationSeconds ? Math.round(durationSeconds) : '',
    ].join('::');

    const cached = lyricsCache.get(cacheKey);
    if (cached) return cached;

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

    // 1. 先尝试 LRCLIB /api/get 精准匹配（优先保证带时间轴的同版本歌词）
    if (stdTitle && stdArtist) {
      const exact = await fetchLrcLibExact(stdTitle, stdArtist, durationSeconds);
      if (exact) {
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
      fallbackClean.standardTitle !== stdTitle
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
      return {
        success: false,
        normalizedTitle: stdTitle,
        normalizedArtist: stdArtist,
        usedAi: normalized.usedAi,
        error: 'LRCLIB 暂未收录该歌曲歌词',
      };
    }

    allCandidates.sort(
      (a, b) =>
        scoreLyricCandidate(b, stdTitle, stdArtist, durationSeconds) -
        scoreLyricCandidate(a, stdTitle, stdArtist, durationSeconds)
    );

    const best = allCandidates[0];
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
