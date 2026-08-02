import { API_BASE } from './api';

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
  error?: string;
}

export const lyricsApi = {
  /**
   * 搜索歌词 (按歌词片段、歌名、歌手)
   */
  async searchLyrics(query: string): Promise<LyricSearchResult[]> {
    if (!query || !query.trim()) return [];
    try {
      const response = await fetch(`${API_BASE}/lyrics/search?q=${encodeURIComponent(query.trim())}`);
      if (!response.ok) {
        throw new Error('网络搜索失败');
      }
      const data = await response.json();
      return data.results || [];
    } catch (error) {
      console.error('搜索歌词失败:', error);
      return [];
    }
  },

  /**
   * 获取某首歌曲的精确歌词
   */
  async getLyrics(title: string, artist: string, durationSeconds?: number): Promise<LyricsResponse> {
    try {
      const response = await fetch(`${API_BASE}/lyrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, artist, durationSeconds }),
      });
      return await response.json();
    } catch (error) {
      console.error('获取歌词异常:', error);
      return { success: false, error: '网络异常' };
    }
  }
};
