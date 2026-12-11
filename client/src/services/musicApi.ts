// client/src/services/musicApi.ts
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
  async searchMusic(): Promise<MusicItem[]> {
    return [];
  },

  async getBilibiliInfo(videoId: string): Promise<VideoInfoResponse> {
    return {
      title: `示例视频 ${videoId}`,
      channelName: '万物阁音乐厅',
      duration: 180,
    };
  },

  async getYouTubeInfo(videoId: string): Promise<VideoInfoResponse> {
    return {
      title: `示例视频 ${videoId}`,
      channelName: 'OmniGe Lounge',
      duration: 180,
    };
  },

  async fetchLyrics(): Promise<LyricsResponse> {
    return {
      success: true,
      plain: '纯前端展示模式 · 暂未接入外部歌词服务',
    };
  },
};
