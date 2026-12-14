// client/src/services/lyricsApi.ts
// 歌词搜索与持久化复用服务（IndexedDB 本地优先 -> 云端共享次之 -> AI 查找并立即保存绑定）

import {
  cleanTrackMetadataFallback,
  findFullLyricsWithAi,
  normalizeMusicMetadataWithAi,
} from './musicAiService';
import {
  buildCanonicalTrackIdentity,
  lookupCachedLyrics,
  saveLyricsToStores,
  type LyricsRecordSource,
  type StoredLyricsRecord,
  type TrackIdentityInput,
} from './lyricsCacheService';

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
  trackKey?: string;
  synced?: string;
  plain?: string;
  lines?: LrcLine[];
  isSynced?: boolean;
  matchedTrackName?: string;
  matchedArtistName?: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  usedAi?: boolean;
  source?: LyricsRecordSource;
  storageOrigin?: 'indexeddb' | 'cloud';
  savedCloud?: boolean;
  updatedAt?: number;
  error?: string;
}

const lyricsCache = new Map<string, LyricsResponse>();
const inflightAiLyrics = new Map<string, Promise<LyricsResponse>>();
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

export function storedRecordToLyricsResponse(
  record: StoredLyricsRecord,
  extra?: { savedCloud?: boolean }
): LyricsResponse {
  const parsedLines = parseLrcLines(record.syncedLyrics);
  const isSynced = parsedLines.length > 0;
  const plain =
    record.plainLyrics ||
    (record.syncedLyrics
      ? record.syncedLyrics.replace(/\[\d{1,3}:\d{2}(?:[:.]\d{1,3})?\]/g, '').trim()
      : undefined);

  return {
    success: Boolean(isSynced || (plain && plain.trim())),
    trackKey: record.trackKey,
    synced: isSynced ? record.syncedLyrics : undefined,
    plain,
    lines: parsedLines,
    isSynced,
    matchedTrackName: record.matchedTrackName,
    matchedArtistName: record.matchedArtistName,
    normalizedTitle: record.normalizedTitle || record.title,
    normalizedArtist: record.normalizedArtist || record.artist,
    usedAi: record.usedAi,
    source: record.source,
    storageOrigin: record.storageOrigin,
    savedCloud: extra?.savedCloud,
    updatedAt: record.updatedAt,
  };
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

async function searchBestLrcLibCandidate(params: {
  stdTitle: string;
  stdArtist: string;
  fallbackTitle?: string;
  fallbackArtist?: string;
  durationSeconds?: number;
  excludeMatchedTitle?: string;
  excludeMatchedArtist?: string;
}): Promise<LyricSearchResult | null> {
  const {
    stdTitle,
    stdArtist,
    fallbackTitle,
    fallbackArtist,
    durationSeconds,
    excludeMatchedTitle,
    excludeMatchedArtist,
  } = params;

  const isExcluded = (item: LyricSearchResult) => {
    if (!excludeMatchedTitle) return false;
    const sameTrack =
      normalizeForMatch(item.trackName) === normalizeForMatch(excludeMatchedTitle);
    const sameArtist =
      !excludeMatchedArtist ||
      normalizeForMatch(item.artistName) === normalizeForMatch(excludeMatchedArtist);
    return sameTrack && sameArtist;
  };

  if (stdTitle && stdArtist) {
    const exact = await fetchLrcLibExact(stdTitle, stdArtist, durationSeconds);
    if (
      exact &&
      !isExcluded(exact) &&
      scoreLyricCandidate(exact, stdTitle, stdArtist, durationSeconds) >= MIN_LYRIC_MATCH_SCORE
    ) {
      return exact;
    }
  }

  const candidatePools = await Promise.all([
    stdArtist ? fetchLrcLibByFields(stdTitle, stdArtist) : Promise.resolve([]),
    lyricsApi.searchLyrics(`${stdTitle} ${stdArtist}`.trim()),
    stdArtist ? lyricsApi.searchLyrics(stdTitle) : Promise.resolve([]),
    fallbackTitle && fallbackTitle !== stdTitle
      ? lyricsApi.searchLyrics(`${fallbackTitle} ${fallbackArtist || ''}`.trim())
      : Promise.resolve([]),
  ]);

  const mergedMap = new Map<string, LyricSearchResult>();
  for (const pool of candidatePools) {
    for (const item of pool) {
      if (!item.syncedLyrics && !item.plainLyrics) continue;
      if (isExcluded(item)) continue;
      if (!mergedMap.has(item.id)) {
        mergedMap.set(item.id, item);
      }
    }
  }

  const scoredCandidates = Array.from(mergedMap.values())
    .map((item) => ({
      item,
      score: scoreLyricCandidate(item, stdTitle, stdArtist, durationSeconds),
    }))
    .filter((entry) => entry.score >= MIN_LYRIC_MATCH_SCORE)
    .sort((a, b) => b.score - a.score);

  return scoredCandidates[0]?.item || null;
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

  /**
   * 仅从本地 IndexedDB -> 共享云端存储检索已保存歌词（绝不触发 AI）
   */
  async lookupCachedTrackLyrics(input: TrackIdentityInput): Promise<LyricsResponse> {
    const lookup = await lookupCachedLyrics(input);
    if (lookup.hit && lookup.record) {
      const res = storedRecordToLyricsResponse(lookup.record);
      lyricsCache.set(lookup.identity.trackKey, res);
      return res;
    }
    return {
      success: false,
      trackKey: lookup.identity.trackKey,
      normalizedTitle: lookup.identity.normalizedTitle,
      normalizedArtist: lookup.identity.normalizedArtist,
      error: '本地与全站共享曲库暂无该曲歌词，可点击「让 AI 查找并保存（全站共享）」',
    };
  },

  /**
   * 仅在未命中（或用户手动“重新让 AI 找”）时触发 AI 查找，并将查到的歌词立即写入本地 IndexedDB 与共享云端存储
   */
  async findAndSaveLyricsWithAi(
    input: TrackIdentityInput,
    options?: {
      forceRefresh?: boolean;
      previousMatchedTitle?: string;
      previousMatchedArtist?: string;
      previousSource?: LyricsRecordSource;
    }
  ): Promise<LyricsResponse> {
    const identity = buildCanonicalTrackIdentity(input);
    const forceRefresh = Boolean(options?.forceRefresh);

    const inflightKey = identity.trackKey;
    const existingPromise = inflightAiLyrics.get(inflightKey);
    if (existingPromise) {
      return existingPromise;
    }

    // 若非手动强刷，先再次确认本地/云端缓存，防止并发重复请求 AI
    if (!forceRefresh) {
      const existing = await this.lookupCachedTrackLyrics(input);
      if (existing.success) return existing;
    }

    const task = (async (): Promise<LyricsResponse> => {
      try {
        const aiResult = await findFullLyricsWithAi({
          title: input.title,
          artist: input.artist,
          channelName: input.channelName,
          videoUrl: identity.canonicalUrl || input.videoUrl,
          platform: identity.platform,
          forceRefresh,
          previousMatchedTitle: options?.previousMatchedTitle,
          previousMatchedArtist: options?.previousMatchedArtist,
        });

        const fallbackClean = cleanTrackMetadataFallback({
          title: input.title,
          artist: input.artist,
          channelName: input.channelName,
          mode: 'lyrics',
        });

        const stdTitle = aiResult.standardTitle || fallbackClean.standardTitle;
        const stdArtist = aiResult.originalArtist || fallbackClean.originalArtist;

        let syncedLyrics: string | undefined;
        let plainLyrics: string | undefined;
        let matchedTrackName: string | undefined = stdTitle || undefined;
        let matchedArtistName: string | undefined = stdArtist || undefined;
        let source: LyricsRecordSource = 'ai';

        if (aiResult.isInstrumental && !aiResult.lyricsText) {
          plainLyrics = '♪ 纯音乐 / 器乐演奏（暂无填词） ♪';
          source = 'ai';
        } else {
          // 结合 AI 识别的歌名与原唱检索 LRCLIB，优先补齐时间轴滚动歌词
          const excludePrevLrcLib =
            forceRefresh &&
            (options?.previousSource === 'ai+lrclib' || options?.previousSource === 'lrclib');

          const lrcBest = stdTitle
            ? await searchBestLrcLibCandidate({
                stdTitle,
                stdArtist,
                fallbackTitle: fallbackClean.standardTitle,
                fallbackArtist: fallbackClean.originalArtist,
                durationSeconds: input.durationSeconds,
                excludeMatchedTitle: excludePrevLrcLib ? options?.previousMatchedTitle : undefined,
                excludeMatchedArtist: excludePrevLrcLib ? options?.previousMatchedArtist : undefined,
              }).catch(() => null)
            : null;

          const lrcLines = lrcBest?.syncedLyrics ? parseLrcLines(lrcBest.syncedLyrics) : [];

          if (lrcBest && lrcLines.length > 0) {
            syncedLyrics = lrcBest.syncedLyrics;
            plainLyrics = lrcBest.plainLyrics || aiResult.lyricsText || undefined;
            matchedTrackName = lrcBest.trackName;
            matchedArtistName = lrcBest.artistName;
            source = 'ai+lrclib';
          } else if (aiResult.lyricsText) {
            plainLyrics = aiResult.lyricsText;
            source = 'ai';
          } else if (lrcBest?.plainLyrics) {
            plainLyrics = lrcBest.plainLyrics;
            matchedTrackName = lrcBest.trackName;
            matchedArtistName = lrcBest.artistName;
            source = 'ai+lrclib';
          }
        }

        if (!syncedLyrics && !plainLyrics) {
          return {
            success: false,
            trackKey: identity.trackKey,
            normalizedTitle: stdTitle,
            normalizedArtist: stdArtist,
            usedAi: true,
            error: 'AI 暂未检索到该曲目的准确歌词，可检查歌名或稍后再试',
          };
        }

        const { record, savedCloud } = await saveLyricsToStores(input, {
          normalizedTitle: stdTitle,
          normalizedArtist: stdArtist,
          syncedLyrics,
          plainLyrics,
          matchedTrackName,
          matchedArtistName,
          source,
          usedAi: true,
        });

        const response = storedRecordToLyricsResponse(record, { savedCloud });
        lyricsCache.set(identity.trackKey, response);
        return response;
      } finally {
        inflightAiLyrics.delete(inflightKey);
      }
    })();

    inflightAiLyrics.set(inflightKey, task);
    return task;
  },

  async getLyrics(
    trackName?: string,
    artistName?: string,
    durationSeconds?: number,
    channelName?: string,
    videoUrl?: string,
    platform?: string,
    id?: string
  ): Promise<LyricsResponse> {
    if (!trackName?.trim() && !videoUrl?.trim()) {
      return { success: false, error: '缺少曲目名称' };
    }

    // 1. 优先读取本地 IndexedDB 与共享云端存储
    const cachedHit = await this.lookupCachedTrackLyrics({
      id,
      videoUrl,
      platform,
      title: trackName,
      artist: artistName,
      channelName,
      durationSeconds,
    });
    if (cachedHit.success) {
      return cachedHit;
    }

    const fallbackClean = cleanTrackMetadataFallback({
      title: trackName,
      artist: artistName,
      channelName,
      mode: 'lyrics',
    });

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

    const best = await searchBestLrcLibCandidate({
      stdTitle,
      stdArtist,
      fallbackTitle: fallbackClean.standardTitle,
      fallbackArtist: fallbackClean.originalArtist,
      durationSeconds,
    });

    if (!best) {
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

    const parsedLines = parseLrcLines(best.syncedLyrics);
    const isSynced = parsedLines.length > 0;
    const plain = best.plainLyrics || (!isSynced ? best.syncedLyrics : undefined);

    // 若成功匹配到歌词，顺便保存至持久缓存以便后续直接复用
    const { record, savedCloud } = await saveLyricsToStores(
      {
        id,
        videoUrl,
        platform,
        title: trackName,
        artist: artistName,
        channelName,
        durationSeconds,
      },
      {
        normalizedTitle: stdTitle,
        normalizedArtist: stdArtist,
        syncedLyrics: isSynced ? best.syncedLyrics : undefined,
        plainLyrics: plain,
        matchedTrackName: best.trackName,
        matchedArtistName: best.artistName,
        source: normalized.usedAi ? 'ai+lrclib' : 'lrclib',
        usedAi: normalized.usedAi,
      }
    );

    const result = storedRecordToLyricsResponse(record, { savedCloud });
    lyricsCache.set(cacheKey, result);
    return result;
  },
};