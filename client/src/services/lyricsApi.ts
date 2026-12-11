// client/src/services/lyricsApi.ts
// 歌词搜索服务（直连公开 LrcLib API，无本地 Mock 数据）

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
  async searchLyrics(query: string): Promise<LyricSearchResult[]> {
    const clean = query?.trim();
    if (!clean) return [];
    try {
      const resp = await fetch(
        `https://lrclib.net/api/search?q=${encodeURIComponent(clean)}`
      );
      if (!resp.ok) return [];
      const rows = (await resp.json()) as Array<Record<string, any>>;
      if (!Array.isArray(rows)) return [];
      return rows.slice(0, 15).map((r) => ({
        id: String(r.id),
        trackName: String(r.trackName || r.name || ''),
        artistName: String(r.artistName || ''),
        albumName: r.albumName ? String(r.albumName) : undefined,
        duration: typeof r.duration === 'number' ? r.duration : undefined,
        plainLyrics: r.plainLyrics ? String(r.plainLyrics) : undefined,
        syncedLyrics: r.syncedLyrics ? String(r.syncedLyrics) : undefined,
      }));
    } catch {
      return [];
    }
  },

  async getLyrics(trackName?: string, artistName?: string): Promise<LyricsResponse> {
    if (!trackName?.trim()) {
      return { success: false, error: '缺少曲目名称' };
    }
    const list = await lyricsApi.searchLyrics(`${trackName} ${artistName || ''}`.trim());
    const best = list[0];
    if (!best) {
      return { success: false, error: '未检索到匹配歌词' };
    }
    return {
      success: true,
      synced: best.syncedLyrics,
      plain: best.plainLyrics,
    };
  },
};
