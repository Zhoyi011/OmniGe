// client/src/services/musicApi.ts
import { supabase } from '../lib/supabase';
import { lyricsApi } from './lyricsApi';

export interface MusicItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: 'youtube' | 'bilibili';
  duration?: string;
  durationSeconds?: number;
  channelName?: string;
  publishDate?: string;
  playCount?: number;
  danmakuCount?: number;
}

export interface VideoInfoResponse {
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

export interface LyricsResponse {
  success: boolean;
  synced?: string;
  plain?: string;
  error?: string;
}

function formatDurationSeconds(sec?: number): string | undefined {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return undefined;
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function extractYouTubeVideoId(input: string): string | null {
  const match = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i
  );
  return match ? match[1] : null;
}

export function extractBilibiliBvid(input: string): string | null {
  const match = input.match(/BV[0-9A-Za-z]{6,}/);
  return match ? match[0] : null;
}

export const musicApi = {
  async searchMusic(
    query: string,
    platform: 'youtube' | 'bilibili' = 'youtube'
  ): Promise<MusicItem[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    // If user pasted a direct YouTube/Bilibili URL in the search box, resolve it immediately
    const directMedia = await this.resolveMediaUrl(cleanQuery);
    if (directMedia) {
      return [directMedia];
    }

    const { data, error } = await supabase.functions.invoke('media-proxy', {
      body: {
        action: 'search_music',
        platform,
        query: cleanQuery,
      },
    });

    if (error) {
      throw new Error(error.message || '音乐搜索服务暂不可用');
    }

    const items = Array.isArray(data?.items) ? (data.items as MusicItem[]) : [];
    return items.filter((item) => item && item.id && item.videoUrl);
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
    const trimmed = rawUrl.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;

    const ytId = extractYouTubeVideoId(trimmed);
    if (ytId) {
      const info = await this.getYouTubeInfo(ytId);
      const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
      return {
        id: ytId,
        title: info.title || `YouTube (${ytId})`,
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
        title: info.title || `Bilibili (${bvid})`,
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

    return null;
  },

  async fetchLyrics(title?: string, artist?: string): Promise<LyricsResponse> {
    return lyricsApi.getLyrics(title, artist);
  },
};
