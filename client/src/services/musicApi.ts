// client/src/services/musicApi.ts
import { fetchWithAuth } from './api';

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

export const musicApi = {
  /**
   * 搜索平台音乐/视频 (YouTube / Bilibili)
   */
  async searchMusic(query: string, platform: 'youtube' | 'bilibili'): Promise<MusicItem[]> {
    const response = await fetchWithAuth(
      `/api/music/search?q=${encodeURIComponent(query)}&platform=${platform}`
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || '搜索失败');
    }
    return data.items || [];
  },

  /**
   * 获取 Bilibili 视频详情
   */
  async getBilibiliInfo(videoId: string): Promise<VideoInfoResponse> {
    const response = await fetchWithAuth(
      `/api/music/bilibili/info?videoId=${encodeURIComponent(videoId)}`
    );
    if (!response.ok) {
      throw new Error('获取 Bilibili 视频信息失败');
    }
    return response.json();
  },

  /**
   * 获取 YouTube 视频详情
   */
  async getYouTubeInfo(videoId: string): Promise<VideoInfoResponse> {
    const response = await fetchWithAuth(
      `/api/youtube/info?videoId=${encodeURIComponent(videoId)}`
    );
    if (!response.ok) {
      throw new Error('获取 YouTube 视频信息失败');
    }
    return response.json();
  },

  /**
   * 获取并智能清洗歌曲歌词
   */
  async fetchLyrics(title: string, artist: string, durationSeconds?: number): Promise<LyricsResponse> {
    const response = await fetchWithAuth('/api/lyrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        artist,
        durationSeconds: durationSeconds && durationSeconds > 0 ? Math.floor(durationSeconds) : 180,
      }),
    });
    return response.json();
  },
};
