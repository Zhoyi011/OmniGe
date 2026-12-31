// client/src/services/musicApi.ts
import { supabase } from '../lib/supabase';
import { lyricsApi, type LyricsResponse } from './lyricsApi';
import {
  cleanTrackMetadataFallback,
  normalizeMusicMetadataWithAi,
  type NormalizedTrackMetadata,
} from './musicAiService';
import { batchCheckSavedLyrics } from './lyricsCacheService';
import { sortMusicSearchItemsByLyrics } from '../utils/musicPlayerHelpers';
import { normalizePavilionTrack } from '../utils/musicPavilionHelpers';
import type {
  PlaylistImportPlatform,
  PlaylistImportResponse,
} from '../utils/playlistImportHelpers';

export type MusicPlatform =
  | 'youtube'
  | 'bilibili'
  | 'spotify'
  | 'soundcloud'
  | 'netease'
  | 'qqmusic'
  | 'audio'
  | 'external';

export interface MusicItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: MusicPlatform;
  duration?: string;
  durationSeconds?: number;
  channelName?: string;
  publishDate?: string;
  playCount?: number;
  danmakuCount?: number;
  normalizedTitle?: string;
  normalizedArtist?: string;
  cleanTitle?: string;
  hasSavedLyrics?: boolean;
  lyricsStorageOrigin?: 'indexeddb' | 'cloud';
}

export interface VideoInfoResponse {
  bvid?: string;
  title?: string;
  channelName?: string;
  channelId?: string;
  publishDate?: string;
  duration?: number;
  coverUrl?: string;
  playCount?: number;
  likeCount?: number;
  danmakuCount?: number;
}

export type { LyricsResponse };

export interface MusicSearchResponse {
  items: MusicItem[];
  aiMeta: NormalizedTrackMetadata;
}

function formatDurationSeconds(sec?: number): string | undefined {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return undefined;
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function extractYouTubeVideoId(input: string): string | null {
  if (!input) return null;
  const match = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/i
  );
  if (!match?.[1]) return null;
  return match[1].split(/[?&#/]/)[0] || null;
}

export function extractBilibiliBvid(input: string): string | null {
  if (!input) return null;
  const match = input.match(/BV[0-9A-Za-z]{6,}/);
  return match ? match[0] : null;
}

export function normalizeCanonicalVideoUrl(rawUrl: string, platform?: MusicPlatform): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (platform === 'youtube' || /youtu\.be|youtube\.com/i.test(trimmed)) {
    const ytId = extractYouTubeVideoId(trimmed);
    if (ytId) return `https://www.youtube.com/watch?v=${ytId}`;
  }
  if (platform === 'bilibili' || /bilibili\.com/i.test(trimmed)) {
    const bvid = extractBilibiliBvid(trimmed);
    if (bvid) return `https://www.bilibili.com/video/${bvid}`;
  }
  return trimmed;
}

async function invokeSearchProxy(
  query: string,
  platform: 'youtube' | 'bilibili'
): Promise<MusicItem[]> {
  const { data, error } = await supabase.functions.invoke('media-proxy', {
    body: {
      action: 'search_music',
      platform,
      query,
    },
  });

  if (error) {
    throw new Error(error.message || '音乐搜索服务暂不可用');
  }

  const items = Array.isArray(data?.items) ? (data.items as MusicItem[]) : [];
  return items.filter((item) => item && item.id && item.videoUrl);
}

export const musicApi = {
  async searchMusic(
    query: string,
    platform: 'youtube' | 'bilibili' = 'youtube',
    options?: { precomputedMeta?: NormalizedTrackMetadata }
  ): Promise<MusicItem[]> {
    const res = await this.searchMusicWithAi(query, platform, options);
    return res.items;
  },

  async searchMusicWithAi(
    query: string,
    platform: 'youtube' | 'bilibili' = 'youtube',
    options?: { precomputedMeta?: NormalizedTrackMetadata }
  ): Promise<MusicSearchResponse> {
    const cleanQuery = query.trim();
    const fallbackMeta =
      options?.precomputedMeta ||
      cleanTrackMetadataFallback({ rawQuery: cleanQuery, mode: 'search' });
    if (!cleanQuery) {
      return { items: [], aiMeta: fallbackMeta };
    }

    // 若用户输入就是音视频或音乐平台链接，直接解析成可播放音乐卡片
    if (/^https?:\/\//i.test(cleanQuery)) {
      const directMedia = await this.resolveMediaUrl(cleanQuery);
      if (directMedia) {
        const hits = await batchCheckSavedLyrics([directMedia]);
        const hit = hits.get(0);
        const enrichedDirect: MusicItem = hit?.hasSavedLyrics
          ? {
              ...directMedia,
              hasSavedLyrics: true,
              lyricsStorageOrigin: hit.storageOrigin,
            }
          : directMedia;
        return { items: [enrichedDirect], aiMeta: fallbackMeta };
      }
    }

    // 同步触发 AI 识别标准歌名与原唱（若调用方已传入 precomputedMeta，如 AI 推荐曲目，直接跳过重复 AI 请求以节省 Token）
    const aiPromise = options?.precomputedMeta
      ? Promise.resolve(options.precomputedMeta)
      : normalizeMusicMetadataWithAi({ rawQuery: cleanQuery, mode: 'search' }, 3200);
    const primarySearchPromise = invokeSearchProxy(cleanQuery, platform).catch((err) => {
      return { error: err } as { error: unknown };
    });

    const [aiMeta, primaryResult] = await Promise.all([aiPromise, primarySearchPromise]);

    let primaryItems: MusicItem[] = [];
    let primaryErr: unknown = null;
    if (Array.isArray(primaryResult)) {
      primaryItems = primaryResult;
    } else {
      primaryErr = primaryResult?.error;
    }

    const aiQuery = (aiMeta.searchQuery || '').trim();
    const shouldRunAiQuery =
      Boolean(aiQuery) &&
      aiQuery.toLowerCase() !== cleanQuery.toLowerCase() &&
      (aiMeta.usedAi || primaryItems.length < 3);

    let aiItems: MusicItem[] = [];
    if (shouldRunAiQuery) {
      try {
        aiItems = await invokeSearchProxy(aiQuery, platform);
      } catch {
        // ignore secondary search failure
      }
    }

    // 合并去重：若原始搜索失败且 AI 搜索有结果，仍可正常出歌
    const seen = new Set<string>();
    const merged: MusicItem[] = [];
    for (const item of [...aiItems, ...primaryItems]) {
      const key = `${item.platform}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        ...item,
        normalizedTitle: aiMeta.standardTitle,
        normalizedArtist: aiMeta.originalArtist || undefined,
      });
    }

    if (merged.length === 0 && primaryErr) {
      throw primaryErr instanceof Error ? primaryErr : new Error('音乐搜索服务暂不可用');
    }

    // 优先匹配并置顶已有本地/云端保存歌词的候选歌曲（繁简归一化+频道兜底），组内原唱/纯音频优先于 MV
    const lyricsHits = await batchCheckSavedLyrics(merged);
    const enriched = merged.map((item, idx) => {
      const hit = lyricsHits.get(idx);
      return hit?.hasSavedLyrics
        ? {
            ...item,
            hasSavedLyrics: true,
            lyricsStorageOrigin: hit.storageOrigin,
          }
        : item;
    });

    return {
      items: sortMusicSearchItemsByLyrics(enriched, {
        query: cleanQuery,
        preferredTitle: aiMeta.standardTitle,
        preferredArtist: aiMeta.originalArtist,
      }),
      aiMeta,
    };
  },

  async getBilibiliInfo(videoId: string): Promise<VideoInfoResponse> {
    try {
      const { data, error } = await supabase.functions.invoke('media-proxy', {
        body: {
          action: 'video_info',
          platform: 'bilibili',
          id: videoId,
        },
      });
      if (!error && data && !data.error) {
        return data as VideoInfoResponse;
      }
    } catch {
      // fall through
    }
    return {};
  },

  async getYouTubeInfo(videoId: string): Promise<VideoInfoResponse> {
    try {
      const { data, error } = await supabase.functions.invoke('media-proxy', {
        body: {
          action: 'video_info',
          platform: 'youtube',
          id: videoId,
        },
      });
      if (!error && data && !data.error) {
        return data as VideoInfoResponse;
      }
    } catch {
      // fall through to public noembed CORS endpoint
    }

    try {
      const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      const res = await fetch(
        `https://noembed.com/embed?url=${encodeURIComponent(watchUrl)}`
      );
      if (res.ok) {
        const json = await res.json();
        if (json?.title) {
          return {
            title: String(json.title),
            channelName: json.author_name ? String(json.author_name) : undefined,
            coverUrl: json.thumbnail_url ? String(json.thumbnail_url) : undefined,
          };
        }
      }
    } catch {
      // ignore network fallback error
    }

    return {};
  },

  async resolveMediaUrl(rawUrl: string): Promise<MusicItem | null> {
    const trimmed = (rawUrl || '').trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;

    // 1. 优先由云端代理执行短链展开 (b23.tv / 163cn.tv) 与全平台元数据解析
    try {
      const { data, error } = await supabase.functions.invoke('media-proxy', {
        body: {
          action: 'resolve_media',
          url: trimmed,
        },
      });
      if (!error && data?.item && data.item.videoUrl) {
        return data.item as MusicItem;
      }
    } catch {
      // fall through to client-side fallback
    }

    // 2. 客户端稳定兜底解析（防止 Edge 超时导致有效音视频链接退化）
    const ytId = extractYouTubeVideoId(trimmed);
    if (ytId) {
      const info = await this.getYouTubeInfo(ytId);
      const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
      return {
        id: ytId,
        title: info.title || `YouTube 视频 (${ytId})`,
        artist: info.channelName || 'YouTube',
        channelName: info.channelName || 'YouTube',
        coverUrl: info.coverUrl || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        videoUrl: watchUrl,
        platform: 'youtube',
        durationSeconds: info.duration,
        duration: formatDurationSeconds(info.duration),
        publishDate: info.publishDate,
      };
    }

    const bvid = extractBilibiliBvid(trimmed);
    if (bvid) {
      const info = await this.getBilibiliInfo(bvid);
      return {
        id: bvid,
        title: info.title || `Bilibili 视频 (${bvid})`,
        artist: info.channelName || 'Bilibili UP主',
        channelName: info.channelName || 'Bilibili UP主',
        coverUrl: info.coverUrl || '',
        videoUrl: `https://www.bilibili.com/video/${bvid}`,
        platform: 'bilibili',
        durationSeconds: info.duration,
        duration: formatDurationSeconds(info.duration),
        publishDate: info.publishDate,
        playCount: info.playCount,
        danmakuCount: info.danmakuCount,
      };
    }

    if (/\.(mp3|m4a|wav|ogg|flac|aac)(\?.*)?$/i.test(trimmed)) {
      let host = '在线音频';
      let title = '音频曲目';
      try {
        const u = new URL(trimmed);
        host = u.hostname.replace(/^www\./, '');
        title = decodeURIComponent((u.pathname.split('/').pop() || '音频曲目').replace(/\.[a-z0-9]+$/i, ''));
      } catch {
        // ignore
      }
      return {
        id: trimmed,
        title,
        artist: host,
        coverUrl: '',
        videoUrl: trimmed,
        platform: 'audio',
      };
    }

    const lower = trimmed.toLowerCase();
    if (
      lower.includes('b23.tv') ||
      lower.includes('open.spotify.com') ||
      lower.includes('soundcloud.com') ||
      lower.includes('music.163.com') ||
      lower.includes('163cn.tv') ||
      lower.includes('y.qq.com') ||
      lower.includes('music.apple.com')
    ) {
      const platform: MusicPlatform = lower.includes('b23.tv')
        ? 'bilibili'
        : lower.includes('open.spotify.com')
        ? 'spotify'
        : lower.includes('soundcloud.com')
        ? 'soundcloud'
        : lower.includes('music.163.com') || lower.includes('163cn.tv')
        ? 'netease'
        : lower.includes('y.qq.com')
        ? 'qqmusic'
        : 'external';
      const defaultArtist =
        platform === 'bilibili'
          ? 'Bilibili'
          : platform === 'spotify'
          ? 'Spotify'
          : platform === 'soundcloud'
          ? 'SoundCloud'
          : platform === 'netease'
          ? '网易云音乐'
          : platform === 'qqmusic'
          ? 'QQ音乐'
          : 'Apple Music';
      return {
        id: trimmed,
        title: `${defaultArtist} 分享曲目`,
        artist: defaultArtist,
        coverUrl: '',
        videoUrl: trimmed,
        platform,
      };
    }

    return null;
  },

  async fetchLyrics(
    title?: string,
    artist?: string,
    durationSeconds?: number,
    channelName?: string,
    videoUrl?: string,
    platform?: string,
    id?: string
  ): Promise<LyricsResponse> {
    return lyricsApi.getLyrics(title, artist, durationSeconds, channelName, videoUrl, platform, id);
  },

  async lookupCachedLyrics(track: {
    id?: string;
    title?: string;
    artist?: string;
    channelName?: string;
    videoUrl?: string;
    platform?: string;
    durationSeconds?: number;
  }): Promise<LyricsResponse> {
    return lyricsApi.lookupCachedTrackLyrics(track);
  },

  async resolvePlaylist(input: string): Promise<PlaylistImportResponse> {
    const trimmed = String(input || '').trim();
    if (!trimmed) {
      throw new Error('请输入 YouTube / Spotify / Apple Music 歌单链接或 YouTube 歌单 ID');
    }
    const { data, error } = await supabase.functions.invoke('media-proxy', {
      body: {
        action: 'resolve_playlist',
        url: trimmed,
      },
    });
    if (error) {
      throw new Error(error.message || '歌单解析服务暂不可用，请确认已部署最新版 media-proxy');
    }
    if (!data || typeof data !== 'object') {
      throw new Error('歌单解析返回空结果');
    }
    if (typeof (data as { error?: unknown }).error === 'string' && (data as { error: string }).error) {
      throw new Error((data as { error: string }).error);
    }
    const payload = data as Record<string, unknown>;
    const rawTracks = Array.isArray(payload.tracks) ? payload.tracks : [];
    const tracks = rawTracks
      .map((item) => normalizePavilionTrack(item))
      .filter((t): t is NonNullable<typeof t> => t !== null);
    const rawUnmatched = Array.isArray(payload.unmatched) ? payload.unmatched : [];
    const unmatched = rawUnmatched
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map((u) => ({
        title: String(u.title || '未知曲目'),
        artist: String(u.artist || ''),
        reason: typeof u.reason === 'string' ? u.reason : undefined,
      }));
    const rawPlatform = String(payload.platform || 'youtube');
    const platform: PlaylistImportPlatform =
      rawPlatform === 'spotify' || rawPlatform === 'apple_music' ? rawPlatform : 'youtube';
    const warnings = Array.isArray(payload.warnings)
      ? payload.warnings.map((w) => String(w)).filter(Boolean)
      : [];

    return {
      platform,
      playlistTitle:
        typeof payload.playlistTitle === 'string' && payload.playlistTitle.trim()
          ? payload.playlistTitle.trim()
          : '导入歌单',
      totalFound:
        typeof payload.totalFound === 'number' && Number.isFinite(payload.totalFound)
          ? payload.totalFound
          : tracks.length + unmatched.length,
      tracks,
      unmatched,
      skipped:
        typeof payload.skipped === 'number' && Number.isFinite(payload.skipped)
          ? payload.skipped
          : 0,
      warnings,
    };
  },

  async findAndSaveLyricsWithAi(
    track: {
      id?: string;
      title?: string;
      artist?: string;
      channelName?: string;
      videoUrl?: string;
      platform?: string;
      durationSeconds?: number;
    },
    options?: {
      forceRefresh?: boolean;
      previousMatchedTitle?: string;
      previousMatchedArtist?: string;
      previousSource?: 'ai' | 'ai+lrclib' | 'lrclib' | 'manual';
    }
  ): Promise<LyricsResponse> {
    return lyricsApi.findAndSaveLyricsWithAi(track, options);
  },
};
