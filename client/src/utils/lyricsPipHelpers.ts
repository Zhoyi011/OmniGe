// client/src/utils/lyricsPipHelpers.ts
// 桌面端 Document Picture-in-Picture（PiP）歌词挂起小窗纯逻辑工具

import {
  isSafeAfkCoverUrl,
  type AfkCachedLyricsPayload,
  type AfkTrackIdentity,
  type RawAfkTrackLike,
} from './afkHelpers';

export const LYRICS_PIP_DEFAULT_WIDTH = 380;
export const LYRICS_PIP_DEFAULT_HEIGHT = 500;

export interface LyricsPipSupportEnv {
  hasWindow: boolean;
  isSecureContext: boolean;
  hasDocumentPipApi: boolean;
  isNative: boolean;
  isMobile: boolean;
}

export interface LyricsPipSupportResult {
  supported: boolean;
  reason?: 'no_window' | 'insecure_context' | 'native_platform' | 'mobile_device' | 'unsupported_browser';
}

/**
 * 严格检测桌面端 Document PiP 歌词小窗可用性：
 * 仅在安全上下文（HTTPS / localhost）、非移动端、非原生壳且浏览器支持 documentPictureInPicture 时启用。
 */
export function detectLyricsDocumentPipSupport(env: LyricsPipSupportEnv): LyricsPipSupportResult {
  if (!env.hasWindow) return { supported: false, reason: 'no_window' };
  if (env.isNative) return { supported: false, reason: 'native_platform' };
  if (env.isMobile) return { supported: false, reason: 'mobile_device' };
  if (!env.isSecureContext) return { supported: false, reason: 'insecure_context' };
  if (!env.hasDocumentPipApi) return { supported: false, reason: 'unsupported_browser' };
  return { supported: true };
}

export function formatLyricsPipWindowTitle(trackTitle?: string | null): string {
  const clean = String(trackTitle || '').trim();
  return clean ? `${clean} · 歌词小窗 · OmniGe` : '歌词小窗 · OmniGe';
}

export interface LyricsPipTrackSnapshot {
  source: 'pavilion' | 'global';
  trackKey: string;
  title: string;
  artist: string;
  coverUrl: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  identity: AfkTrackIdentity;
  preloadedLyrics: AfkCachedLyricsPayload | null;
}

function safeNonNeg(val?: number | null): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
  return val;
}

function buildPipTrackKey(source: 'pavilion' | 'global', track: RawAfkTrackLike): string {
  const part = (track.videoUrl || track.id || `${track.title || ''}::${track.artist || ''}`).trim();
  return `${source}:${track.platform || 'external'}:${part}`;
}

function toPipTrack(
  source: 'pavilion' | 'global',
  t: RawAfkTrackLike,
  isPlaying: boolean,
  currentTime?: number,
  duration?: number,
  preloadedLyrics?: AfkCachedLyricsPayload | null
): LyricsPipTrackSnapshot {
  const resolvedDur = safeNonNeg(duration) || safeNonNeg(t.durationSeconds);
  const validPreloaded =
    preloadedLyrics &&
    ((preloadedLyrics.status === 'synced' && preloadedLyrics.lines.length > 0) ||
      (preloadedLyrics.status === 'static' && preloadedLyrics.plainText.trim().length > 0))
      ? preloadedLyrics
      : null;

  return {
    source,
    trackKey: buildPipTrackKey(source, t),
    title: (validPreloaded?.normalizedTitle || t.normalizedTitle || t.title || '未知曲目').trim() || '未知曲目',
    artist:
      (validPreloaded?.normalizedArtist || t.normalizedArtist || t.artist || t.channelName || '未知歌手').trim() ||
      '未知歌手',
    coverUrl: isSafeAfkCoverUrl(t.coverUrl) ? t.coverUrl!.trim() : '',
    currentTime: safeNonNeg(currentTime),
    duration: resolvedDur,
    isPlaying,
    identity: {
      id: t.id,
      videoUrl: t.videoUrl,
      platform: t.platform,
      title: t.title,
      artist: t.artist,
      channelName: t.channelName,
      normalizedTitle: validPreloaded?.normalizedTitle || t.normalizedTitle,
      normalizedArtist: validPreloaded?.normalizedArtist || t.normalizedArtist,
      durationSeconds: t.durationSeconds,
    },
    preloadedLyrics: validPreloaded,
  };
}

/**
 * 解析 Document PiP 歌词小窗应展示的曲目：
 * 1. 优先展示「正在播放」的乐音阁曲目，其次「正在播放」的全局/语音房共享曲目；
 * 2. 若均处于暂停但已有曲目加载，则保留最近曲目，避免暂停时小窗内容突然清空闪烁。
 */
export function resolveLyricsPipTrack(params: {
  pavilionTrack?: RawAfkTrackLike | null;
  pavilionIsPlaying?: boolean;
  pavilionCurrentTime?: number;
  pavilionDuration?: number;
  playerTrack?: RawAfkTrackLike | null;
  playerIsPlaying?: boolean;
  playerCurrentTime?: number;
  playerDuration?: number;
  playerLyrics?: AfkCachedLyricsPayload | null;
}): LyricsPipTrackSnapshot | null {
  const hasPavilion = Boolean(params.pavilionTrack && (params.pavilionTrack.title || params.pavilionTrack.videoUrl));
  const hasPlayer = Boolean(params.playerTrack && (params.playerTrack.title || params.playerTrack.videoUrl));

  if (hasPavilion && params.pavilionIsPlaying && params.pavilionTrack) {
    return toPipTrack(
      'pavilion',
      params.pavilionTrack,
      true,
      params.pavilionCurrentTime,
      params.pavilionDuration,
      null
    );
  }
  if (hasPlayer && params.playerIsPlaying && params.playerTrack) {
    return toPipTrack(
      'global',
      params.playerTrack,
      true,
      params.playerCurrentTime,
      params.playerDuration,
      params.playerLyrics
    );
  }
  if (hasPavilion && params.pavilionTrack) {
    return toPipTrack(
      'pavilion',
      params.pavilionTrack,
      false,
      params.pavilionCurrentTime,
      params.pavilionDuration,
      null
    );
  }
  if (hasPlayer && params.playerTrack) {
    return toPipTrack(
      'global',
      params.playerTrack,
      false,
      params.playerCurrentTime,
      params.playerDuration,
      params.playerLyrics
    );
  }
  return null;
}

/**
 * 判断乐音阁在权威时间轴下是否已自然播完（用于后台定时器节流恢复后的补切歌兜底）。
 */
export function shouldAdvancePavilionFromAuthoritativeClock(params: {
  isPlaying: boolean;
  canControl: boolean;
  inFlight: boolean;
  smoothedTime: number;
  authoritativeTime: number;
  duration: number;
  currentToken: string;
  lastAdvanceToken: string;
  graceSec?: number;
}): boolean {
  if (!params.isPlaying || !params.canControl || params.inFlight) return false;
  if (!Number.isFinite(params.duration) || params.duration <= 5) return false;
  if (!params.currentToken || params.currentToken === params.lastAdvanceToken) return false;
  const effectiveTime = Math.max(
    Number.isFinite(params.smoothedTime) ? params.smoothedTime : 0,
    Number.isFinite(params.authoritativeTime) ? params.authoritativeTime : 0
  );
  if (effectiveTime <= 0) return false;
  const grace = Math.max(0.1, params.graceSec ?? 0.6);
  return effectiveTime >= params.duration - grace;
}
