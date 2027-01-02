// client/src/utils/afkHelpers.ts
// 隐私保护模式（AFK 挂机锁屏）纯逻辑工具函数与层级常量

import type { LrcLine } from '../services/lyricsApi';

/**
 * 隐私保护模式全局绝对顶层层级常量。
 * 全站业务弹窗 / 播放器 / 悬浮卡 / 提示条最高位于 13050 以下，
 * 仅隐私保护模式及其自身子组件可位于 99990+。
 */
export const AFK_LAYER_Z_INDEX = {
  OVERLAY: 99990,
  CONTENT: 99991,
  STATUS_CONTAINER: 99995,
  STATUS_BUTTON: 99996,
  STATUS_MENU: 99997,
} as const;

export type AfkEscapeAction =
  | 'ignore'
  | 'exit'
  | 'hide_password'
  | 'hide_ui'
  | 'show_unlock_ui';

export interface ResolveAfkEscapeParams {
  shouldRenderAFK: boolean;
  afkPasswordEnabled: boolean;
  showUI: boolean;
  showPasswordField: boolean;
  isMusicMode?: boolean;
}

/**
 * 解析隐私保护模式下按下 Escape 键的行为：
 * - 未开启密码保护时，无论当前是否展开面板、是否处于音乐展示模式，一律直接干净退出。
 * - 开启密码保护时，不绕过密码验证：依次收起密码框 / 收起面板，或在未显示面板时唤起解锁面板。
 */
export function resolveAfkEscapeAction(params: ResolveAfkEscapeParams): AfkEscapeAction {
  if (!params.shouldRenderAFK) return 'ignore';

  if (!params.afkPasswordEnabled) {
    return 'exit';
  }

  if (params.showPasswordField) {
    return 'hide_password';
  }

  if (params.showUI) {
    return 'hide_ui';
  }

  return 'show_unlock_ui';
}

export type AfkBackdropTone = 'dark' | 'light';

/**
 * 依据 RGBA 像素采样数组计算感知平均亮度（0~1），忽略完全透明像素。
 * 返回 null 表示无有效像素，调用方应回退默认深色背景语义。
 */
export function computeAverageLuminanceFromPixels(
  data: Uint8ClampedArray | number[]
): number | null {
  if (!data || data.length < 4) return null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < 16) continue;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    // ITU-R BT.709 相对亮度近似值
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    count += 1;
  }
  if (count === 0) return null;
  return sum / count;
}

/**
 * 根据采样背景亮度返回自适应对比度语义：
 * - luminance >= 0.56 判定为偏亮背景（加强毛玻璃暗化与描边确保清晰可读）
 * - 其余或未知 luminance 判定为偏暗背景（轻盈透亮毛玻璃）
 */
export function classifyAfkBackdropTone(luminance: number | null): AfkBackdropTone {
  if (typeof luminance !== 'number' || !Number.isFinite(luminance)) return 'dark';
  return luminance >= 0.56 ? 'light' : 'dark';
}

export interface AfkGlassSurfaceTokens {
  lockButton: string;
  lockButtonActive: string;
  lockHalo: string;
  lockIcon: string;
  panel: string;
  mutedText: string;
  primaryText: string;
  accentText: string;
  chipButton: string;
  input: string;
  kbd: string;
}

/**
 * 统一隐私保护模式（有歌 / 无歌）的半透明毛玻璃样式 token，
 * 彻底移除旧版高饱和橙/红按钮，并随背景亮度微调对比度。
 */
export function getAfkGlassSurfaceTokens(tone: AfkBackdropTone): AfkGlassSurfaceTokens {
  if (tone === 'light') {
    return {
      lockButton:
        'bg-slate-900/50 hover:bg-slate-900/62 border border-white/35 text-white shadow-[0_12px_36px_rgba(15,23,42,0.42),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-2xl',
      lockButtonActive:
        'bg-slate-900/68 hover:bg-slate-900/76 border border-sky-200/50 text-sky-100 shadow-[0_14px_40px_rgba(15,23,42,0.5),inset_0_1px_0_rgba(255,255,255,0.34)] backdrop-blur-2xl',
      lockHalo: 'bg-sky-200/20 border border-white/20',
      lockIcon: 'text-white drop-shadow-[0_1px_4px_rgba(15,23,42,0.45)]',
      panel:
        'bg-slate-950/68 border border-white/25 text-white shadow-[0_24px_64px_rgba(15,23,42,0.55),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-2xl',
      mutedText: 'text-white/72',
      primaryText: 'text-white',
      accentText: 'text-sky-200',
      chipButton:
        'bg-white/14 hover:bg-white/24 border border-white/22 text-white/95 backdrop-blur-xl',
      input:
        'bg-slate-900/55 border border-white/28 text-white placeholder-white/55 focus:ring-sky-300/80',
      kbd: 'bg-white/16 border border-white/24 text-white/90',
    };
  }

  return {
    lockButton:
      'bg-white/14 hover:bg-white/22 border border-white/25 text-white shadow-[0_10px_32px_rgba(2,6,23,0.38),inset_0_1px_0_rgba(255,255,255,0.26)] backdrop-blur-2xl',
    lockButtonActive:
      'bg-white/24 hover:bg-white/30 border border-sky-200/45 text-sky-50 shadow-[0_12px_36px_rgba(2,6,23,0.48),inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-2xl',
    lockHalo: 'bg-white/12 border border-white/18',
    lockIcon: 'text-white/95 drop-shadow-[0_1px_6px_rgba(2,6,23,0.4)]',
    panel:
      'bg-slate-950/52 border border-white/20 text-white shadow-[0_24px_64px_rgba(2,6,23,0.5),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl',
    mutedText: 'text-white/68',
    primaryText: 'text-white/95',
    accentText: 'text-sky-200',
    chipButton:
      'bg-white/12 hover:bg-white/22 border border-white/20 text-white/95 backdrop-blur-xl',
    input:
      'bg-white/10 border border-white/25 text-white placeholder-white/50 focus:ring-sky-300/75',
    kbd: 'bg-white/14 border border-white/20 text-white/85',
  };
}

export interface AfkTrackIdentity {
  id?: string;
  videoUrl?: string;
  platform?: string;
  title?: string;
  artist?: string;
  channelName?: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  durationSeconds?: number;
}

export interface AfkCachedLyricsPayload {
  status: 'idle' | 'loading' | 'synced' | 'static' | 'empty' | 'error';
  lines: LrcLine[];
  plainText: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
}

export interface AfkDisplayTrack {
  source: 'pavilion' | 'global';
  trackKey: string;
  title: string;
  artist: string;
  coverUrl: string;
  currentTime: number;
  duration: number;
  identity: AfkTrackIdentity;
  preloadedLyrics: AfkCachedLyricsPayload | null;
}

export interface RawAfkTrackLike {
  id?: string;
  title?: string;
  artist?: string;
  channelName?: string;
  coverUrl?: string;
  videoUrl?: string;
  platform?: string;
  durationSeconds?: number;
  normalizedTitle?: string;
  normalizedArtist?: string;
}

export function isSafeAfkCoverUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /^https?:\/\//i.test(trimmed);
}

export function hasDisplayableAfkLyrics(lyrics?: AfkCachedLyricsPayload | null): boolean {
  if (!lyrics) return false;
  if (lyrics.status === 'synced' && lyrics.lines.length > 0) return true;
  if (lyrics.status === 'static' && lyrics.plainText.trim().length > 0) return true;
  return false;
}

function clampNonNegativeFinite(value?: number | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return value;
}

function buildTrackKey(source: 'pavilion' | 'global', track: RawAfkTrackLike): string {
  const part = (track.videoUrl || track.id || `${track.title || ''}::${track.artist || ''}`).trim();
  return `${source}:${track.platform || 'external'}:${part}`;
}

function normalizePreloadedLyrics(
  lyrics?: AfkCachedLyricsPayload | null
): AfkCachedLyricsPayload | null {
  if (!hasDisplayableAfkLyrics(lyrics) || !lyrics) return null;
  return {
    status: lyrics.status,
    lines: lyrics.status === 'synced' ? lyrics.lines : [],
    plainText: lyrics.plainText || '',
    normalizedTitle: lyrics.normalizedTitle,
    normalizedArtist: lyrics.normalizedArtist,
  };
}

/**
 * 解析进入/处于隐私保护模式时应展示的「当前正在播放的歌曲」。
 * 仅读取真正处于播放状态的曲目（不展示房间信息）：
 * 1. 若「乐音阁」正在播歌，优先取乐音阁当前曲目；
 * 2. 否则若全局音乐播放器正在播歌（含星海语音房共享音乐），取全局曲目；
 * 3. 若均未播放，返回 null（回退默认动态壁纸隐私锁屏）。
 */
export function resolveAfkPlayingTrack(params: {
  pavilionTrack?: RawAfkTrackLike | null;
  pavilionIsPlaying?: boolean;
  pavilionCurrentTime?: number;
  pavilionDuration?: number;
  playerTrack?: RawAfkTrackLike | null;
  playerIsPlaying?: boolean;
  playerCurrentTime?: number;
  playerDuration?: number;
  playerLyrics?: AfkCachedLyricsPayload | null;
}): AfkDisplayTrack | null {
  if (params.pavilionIsPlaying && params.pavilionTrack && (params.pavilionTrack.title || params.pavilionTrack.videoUrl)) {
    const t = params.pavilionTrack;
    const dur =
      clampNonNegativeFinite(params.pavilionDuration) ||
      clampNonNegativeFinite(t.durationSeconds);
    return {
      source: 'pavilion',
      trackKey: buildTrackKey('pavilion', t),
      title: (t.normalizedTitle || t.title || '未知曲目').trim() || '未知曲目',
      artist: (t.normalizedArtist || t.artist || t.channelName || '未知歌手').trim() || '未知歌手',
      coverUrl: isSafeAfkCoverUrl(t.coverUrl) ? t.coverUrl!.trim() : '',
      currentTime: clampNonNegativeFinite(params.pavilionCurrentTime),
      duration: dur,
      identity: {
        id: t.id,
        videoUrl: t.videoUrl,
        platform: t.platform,
        title: t.title,
        artist: t.artist,
        channelName: t.channelName,
        normalizedTitle: t.normalizedTitle,
        normalizedArtist: t.normalizedArtist,
        durationSeconds: t.durationSeconds,
      },
      preloadedLyrics: null,
    };
  }

  if (params.playerIsPlaying && params.playerTrack && (params.playerTrack.title || params.playerTrack.videoUrl)) {
    const t = params.playerTrack;
    const preloaded = normalizePreloadedLyrics(params.playerLyrics);
    const dur =
      clampNonNegativeFinite(params.playerDuration) ||
      clampNonNegativeFinite(t.durationSeconds);
    return {
      source: 'global',
      trackKey: buildTrackKey('global', t),
      title: (preloaded?.normalizedTitle || t.normalizedTitle || t.title || '未知曲目').trim() || '未知曲目',
      artist:
        (preloaded?.normalizedArtist || t.normalizedArtist || t.artist || t.channelName || '未知歌手').trim() ||
        '未知歌手',
      coverUrl: isSafeAfkCoverUrl(t.coverUrl) ? t.coverUrl!.trim() : '',
      currentTime: clampNonNegativeFinite(params.playerCurrentTime),
      duration: dur,
      identity: {
        id: t.id,
        videoUrl: t.videoUrl,
        platform: t.platform,
        title: t.title,
        artist: t.artist,
        channelName: t.channelName,
        normalizedTitle: preloaded?.normalizedTitle || t.normalizedTitle,
        normalizedArtist: preloaded?.normalizedArtist || t.normalizedArtist,
        durationSeconds: t.durationSeconds,
      },
      preloadedLyrics: preloaded,
    };
  }

  return null;
}

export function computeAfkProgressPercent(currentTime: number, duration: number): number {
  const safeCurrent = clampNonNegativeFinite(currentTime);
  const safeDuration = clampNonNegativeFinite(duration);
  if (safeDuration <= 0) return 0;
  return Math.min(100, Math.max(0, (safeCurrent / safeDuration) * 100));
}

export function formatAfkClock(seconds: number): string {
  const safe = Math.floor(clampNonNegativeFinite(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function findActiveAfkLyricIndex(lines: LrcLine[], currentTime: number): number {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  const safeTime = clampNonNegativeFinite(currentTime);
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (safeTime + 0.2 >= lines[i].time) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
