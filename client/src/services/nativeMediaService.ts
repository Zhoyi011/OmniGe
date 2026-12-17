// client/src/services/nativeMediaService.ts
// 跨平台后台音频保活、原生媒体通知栏桥接与 MediaSession 数值校验工具

import { isCapacitorNative } from '../lib/supabase';
import { resolveCapacitorPlugin } from '../utils/capacitorBridge';
import type { MusicPlatform } from './musicApi';

export type NativeMediaActionType =
  | 'play'
  | 'pause'
  | 'stop'
  | 'seekto'
  | 'nexttrack'
  | 'previoustrack'
  | 'seekbackward'
  | 'seekforward'
  | 'ended';

export interface NativeMediaActionEvent {
  action: NativeMediaActionType;
  seekTime?: number;
  sessionId?: number;
}

export interface NativePlaybackStateEvent {
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  audioUrl?: string;
  error?: string;
  sessionId?: number;
}

export interface NativeMediaPlaybackPayload {
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  isPlaying: boolean;
  duration: number;
  currentTime: number;
  audioUrl?: string;
  audioHeaders?: Record<string, string>;
  useNativeAudio?: boolean;
  forceReloadAudio?: boolean;
  sessionId?: number;
}

export interface NativeMediaSyncResult {
  notificationsEnabled?: boolean;
  serviceRunning?: boolean;
}

interface MediaPlaybackPluginBridge {
  startOrUpdate: (payload: NativeMediaPlaybackPayload) => Promise<NativeMediaSyncResult | void>;
  updatePosition?: (payload: { currentTime: number; duration?: number; sessionId?: number }) => Promise<void>;
  setPlaying?: (payload: { isPlaying: boolean }) => Promise<void>;
  seekTo?: (payload: { seconds: number }) => Promise<void>;
  stop: () => Promise<void>;
  addListener: ((
    eventName: 'mediaAction',
    cb: (event: NativeMediaActionEvent) => void
  ) => Promise<{ remove: () => Promise<void> }>) &
    ((
      eventName: 'playbackState',
      cb: (event: NativePlaybackStateEvent) => void
    ) => Promise<{ remove: () => Promise<void> }>);
}

interface CapacitorAppPluginBridge {
  addListener: (
    eventName: 'appStateChange',
    cb: (state: { isActive: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

const PLATFORM_LABELS: Record<string, string> = {
  youtube: 'YouTube',
  bilibili: 'Bilibili',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  netease: '网易云音乐',
  qqmusic: 'QQ音乐',
  audio: '直链音频',
  external: '外部网页链接',
};

/**
 * 判断音源平台是否支持无干扰持续后台播放：
 * - `audio`（直链音频）由原生 MediaPlayer / <audio> 解码，配合前台服务可在后台与锁屏持续播放
 * - 第三方嵌入式网页播放器（YouTube / Bilibili / 网易云 / Spotify iframe）可能受原站 Page Visibility 策略限制在锁屏时被源站暂停
 */
export function isReliableBackgroundPlatform(platform: MusicPlatform): boolean {
  return platform === 'audio';
}

export function getBackgroundRestrictionNotice(platform: MusicPlatform): string | null {
  if (isReliableBackgroundPlatform(platform)) return null;
  const label = PLATFORM_LABELS[platform] || '外部网页';
  return `当前为 ${label} 网页嵌套音源：系统控制中心将保留曲目卡片，但锁屏/后台后可能受原站页面策略限制自动暂停；切回前台可继续或改用直链音频实现原生锁屏连播。`;
}

export function normalizeNativeArtworkUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  const withProtocol = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!/^https?:\/\//i.test(withProtocol)) {
    // 相对路径（如 /pwa-192x192.png）或 capacitor:// 资源无法被 Java HttpURLConnection 直接拉取，交由原生应用图标兜底
    return '';
  }
  try {
    const parsed = new URL(withProtocol);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function clampMediaPositionState(
  currentTime: number,
  duration: number,
  playbackRate = 1
): { duration: number; position: number; playbackRate: number } | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const safeDuration = Math.max(0.1, duration);
  const rawPos = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
  const position = Math.min(safeDuration, Math.max(0, rawPos));
  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  return {
    duration: safeDuration,
    position,
    playbackRate: safeRate,
  };
}

export function sanitizeNativeMediaPayload(
  payload: NativeMediaPlaybackPayload
): NativeMediaPlaybackPayload {
  const base: NativeMediaPlaybackPayload = {
    title: (payload.title || '').trim() || '万物阁音乐',
    artist: (payload.artist || '').trim() || '正在播放',
    album: (payload.album || '').trim() || '万物阁',
    coverUrl: normalizeNativeArtworkUrl(payload.coverUrl),
    isPlaying: Boolean(payload.isPlaying),
    duration: Number.isFinite(payload.duration) && payload.duration > 0 ? payload.duration : 0,
    currentTime:
      Number.isFinite(payload.currentTime) && payload.currentTime >= 0 ? payload.currentTime : 0,
  };

  if (typeof payload.sessionId === 'number' && Number.isFinite(payload.sessionId) && payload.sessionId > 0) {
    base.sessionId = Math.floor(payload.sessionId);
  }

  if (
    payload.audioUrl !== undefined ||
    payload.audioHeaders !== undefined ||
    payload.useNativeAudio !== undefined ||
    payload.forceReloadAudio !== undefined
  ) {
    const cleanAudioUrl = (payload.audioUrl || '').trim();
    base.audioUrl = cleanAudioUrl.startsWith('//') ? `https:${cleanAudioUrl}` : cleanAudioUrl;
    base.useNativeAudio = Boolean(payload.useNativeAudio && base.audioUrl);
    base.forceReloadAudio = Boolean(payload.forceReloadAudio);
    if (payload.audioHeaders && typeof payload.audioHeaders === 'object') {
      const cleanHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(payload.audioHeaders)) {
        const key = String(k || '').trim();
        const val = typeof v === 'string' ? v.trim() : '';
        if (key && val) {
          cleanHeaders[key] = val;
        }
      }
      if (Object.keys(cleanHeaders).length > 0) {
        base.audioHeaders = cleanHeaders;
      }
    }
  }

  return base;
}

export function buildNativeMediaSyncSignature(payload: NativeMediaPlaybackPayload): string {
  const s = sanitizeNativeMediaPayload(payload);
  return JSON.stringify([
    s.sessionId ?? 0,
    s.title,
    s.artist,
    s.album ?? '',
    s.coverUrl ?? '',
    s.isPlaying ? 1 : 0,
    s.useNativeAudio ? 1 : 0,
    s.audioUrl ?? '',
    s.audioHeaders ?? null,
    s.duration > 0 ? Math.round(s.duration) : 0,
  ]);
}

export function shouldAcceptNativeMediaAction(params: {
  action: NativeMediaActionType;
  eventSessionId?: number;
  activeSessionId: number;
  hasActiveTrack: boolean;
  hasNativeSession: boolean;
  nowMs: number;
  lastPlayStartedAtMs: number;
}): boolean {
  if (!params.hasActiveTrack) {
    return false;
  }

  const hasValidEventSession =
    typeof params.eventSessionId === 'number' &&
    Number.isFinite(params.eventSessionId) &&
    params.eventSessionId > 0;

  if (hasValidEventSession && params.eventSessionId !== params.activeSessionId) {
    return false;
  }

  if (params.action === 'stop') {
    if (!params.hasNativeSession) {
      return false;
    }
    if (!hasValidEventSession && params.nowMs - params.lastPlayStartedAtMs < 1500) {
      return false;
    }
  }

  if (params.action === 'ended' && !hasValidEventSession && params.nowMs - params.lastPlayStartedAtMs < 800) {
    return false;
  }

  return true;
}

export function shouldAcceptNativePlaybackState(params: {
  eventSessionId?: number;
  activeSessionId: number;
  hasActiveTrack: boolean;
}): boolean {
  if (!params.hasActiveTrack) return false;
  if (
    typeof params.eventSessionId === 'number' &&
    Number.isFinite(params.eventSessionId) &&
    params.eventSessionId > 0 &&
    params.eventSessionId !== params.activeSessionId
  ) {
    return false;
  }
  return true;
}

/**
 * 在 Capacitor 原生端（Android/iOS），无论当前是否为纯音频直链，均由原生前台服务
 * （OmniGeMediaSession）统一接管系统媒体会话，避免 WebView 主页面的 navigator.mediaSession
 * 与原生会话在同一包名下竞争，导致 Android 14 控制中心右上角卡片显示“未在播放”。
 */
export function shouldUseBrowserMediaSession(params: {
  isNative: boolean;
  hasActiveTrack: boolean;
}): boolean {
  return params.hasActiveTrack && !params.isNative;
}

/**
 * 防止非直链网页嵌页（YouTube/Bilibili 等）在缓冲、刚起播或下拉控制中心窗口失焦瞬间
 * 把已激活的原生 MediaSession 误写为 STATE_PAUSED，仅在明确暂停或真实停止后才切暂停态。
 */
export function resolveEffectiveNativePlayingState(params: {
  isPlaying: boolean;
  isBuffering: boolean;
  isEmbed: boolean;
  explicitUserPause: boolean;
  nowMs: number;
  lastBackgroundTransitionAtMs: number;
  lastPlayStartedAtMs: number;
  wasPreviouslyPlaying: boolean;
}): boolean {
  if (params.isPlaying) return true;
  if (params.explicitUserPause) return false;
  if (!params.isEmbed || !params.wasPreviouslyPlaying) return false;
  if (params.isBuffering) return true;
  if (
    params.lastBackgroundTransitionAtMs > 0 &&
    params.nowMs - params.lastBackgroundTransitionAtMs < 2500
  ) {
    return true;
  }
  if (
    params.lastPlayStartedAtMs > 0 &&
    params.nowMs - params.lastPlayStartedAtMs < 2500
  ) {
    return true;
  }
  return false;
}

class NativeMediaService {
  private cachedMediaPlugin: MediaPlaybackPluginBridge | null = null;
  private cachedAppPlugin: CapacitorAppPluginBridge | null = null;

  private async resolveMediaPlugin(): Promise<MediaPlaybackPluginBridge | null> {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedMediaPlugin) return this.cachedMediaPlugin;

    const plugin = await resolveCapacitorPlugin<MediaPlaybackPluginBridge>({
      pluginName: 'MediaPlayback',
      scope: '@capacitor',
      packageName: 'core',
      exportKey: 'MediaPlayback',
    });

    if (plugin) {
      this.cachedMediaPlugin = plugin;
      return plugin;
    }

    return null;
  }

  private async resolveAppPlugin(): Promise<CapacitorAppPluginBridge | null> {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedAppPlugin) return this.cachedAppPlugin;

    const plugin = await resolveCapacitorPlugin<CapacitorAppPluginBridge>({
      pluginName: 'App',
      scope: '@capacitor',
      packageName: 'app',
      exportKey: 'App',
    });

    if (plugin) {
      this.cachedAppPlugin = plugin;
      return plugin;
    }

    return null;
  }

  /**
   * Keepalive no-op: 不再创建竞争焦点的静默 OscillatorNode / AudioContext，
   * 后台播放完全依赖 Android MediaPlaybackForegroundService 原生媒体通道。
   */
  ensureAudioContextKeepalive(): void {
    // intentional no-op
  }

  releaseAudioContextKeepalive(): void {
    // intentional no-op
  }

  async syncForegroundPlayback(
    payload: NativeMediaPlaybackPayload
  ): Promise<NativeMediaSyncResult | null> {
    if (!isCapacitorNative()) return null;
    const sanitized = sanitizeNativeMediaPayload(payload);
    try {
      const plugin = await this.resolveMediaPlugin();
      if (!plugin) return null;
      // 无论播放中还是暂停状态均同步给原生 MediaSession，暂停时保留锁屏/通知栏控制卡片不销毁
      const res = await plugin.startOrUpdate(sanitized);
      return res && typeof res === 'object' ? res : null;
    } catch {
      // ignore unavailable native service in WebView previews
      return null;
    }
  }

  async syncNativePosition(payload: {
    currentTime: number;
    duration?: number;
    sessionId?: number;
  }): Promise<void> {
    if (!isCapacitorNative()) return;
    try {
      const plugin = await this.resolveMediaPlugin();
      if (!plugin || typeof plugin.updatePosition !== 'function') return;
      await plugin.updatePosition({
        currentTime:
          Number.isFinite(payload.currentTime) && payload.currentTime >= 0 ? payload.currentTime : 0,
        duration:
          typeof payload.duration === 'number' && Number.isFinite(payload.duration) && payload.duration > 0
            ? payload.duration
            : 0,
        sessionId:
          typeof payload.sessionId === 'number' && Number.isFinite(payload.sessionId) && payload.sessionId > 0
            ? Math.floor(payload.sessionId)
            : undefined,
      });
    } catch {
      // ignore unavailable native position sync
    }
  }

  async setNativePlaying(isPlaying: boolean): Promise<void> {
    if (!isCapacitorNative()) return;
    try {
      const plugin = await this.resolveMediaPlugin();
      if (!plugin) return;
      if (typeof plugin.setPlaying === 'function') {
        await plugin.setPlaying({ isPlaying: Boolean(isPlaying) });
      }
    } catch {
      // ignore unavailable native method
    }
  }

  async seekNativeTo(seconds: number): Promise<void> {
    if (!isCapacitorNative()) return;
    try {
      const plugin = await this.resolveMediaPlugin();
      if (!plugin) return;
      if (typeof plugin.seekTo === 'function') {
        await plugin.seekTo({
          seconds: Number.isFinite(seconds) && seconds >= 0 ? seconds : 0,
        });
      }
    } catch {
      // ignore unavailable native method
    }
  }

  async stopForegroundPlayback(): Promise<void> {
    this.releaseAudioContextKeepalive();
    if (!isCapacitorNative()) return;
    try {
      const plugin = await this.resolveMediaPlugin();
      if (!plugin) return;
      await plugin.stop();
    } catch {
      // ignore stop failure
    }
  }

  subscribeNativeMediaActions(handler: (event: NativeMediaActionEvent) => void): () => void {
    if (!isCapacitorNative()) return () => {};
    let disposed = false;
    let removeHandle: (() => Promise<void>) | undefined;

    void this.resolveMediaPlugin().then(async (plugin) => {
      if (!plugin || disposed) return;
      try {
        const handle = await Promise.resolve(
          plugin.addListener('mediaAction', (event) => {
            if (!disposed && event?.action) {
              handler(event);
            }
          })
        );
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          removeHandle = () => handle.remove();
        }
      } catch {
        // ignore listener failure
      }
    });

    return () => {
      disposed = true;
      if (removeHandle) {
        void removeHandle().catch(() => {});
      }
    };
  }

  subscribeNativePlaybackState(handler: (event: NativePlaybackStateEvent) => void): () => void {
    if (!isCapacitorNative()) return () => {};
    let disposed = false;
    let removeHandle: (() => Promise<void>) | undefined;

    void this.resolveMediaPlugin().then(async (plugin) => {
      if (!plugin || disposed) return;
      try {
        const handle = await Promise.resolve(
          plugin.addListener('playbackState', (event) => {
            if (!disposed && event && typeof event.isPlaying === 'boolean') {
              handler(event);
            }
          })
        );
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          removeHandle = () => handle.remove();
        }
      } catch {
        // ignore listener failure
      }
    });

    return () => {
      disposed = true;
      if (removeHandle) {
        void removeHandle().catch(() => {});
      }
    };
  }

  subscribeAppStateChange(handler: (isActive: boolean) => void): () => void {
    if (!isCapacitorNative()) return () => {};
    let disposed = false;
    let removeHandle: (() => Promise<void>) | undefined;

    void this.resolveAppPlugin().then(async (appPlugin) => {
      if (!appPlugin || disposed) return;
      try {
        const handle = await Promise.resolve(
          appPlugin.addListener('appStateChange', ({ isActive }) => {
            if (!disposed) {
              handler(Boolean(isActive));
            }
          })
        );
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          removeHandle = () => handle.remove();
        }
      } catch {
        // ignore
      }
    });

    return () => {
      disposed = true;
      if (removeHandle) {
        void removeHandle().catch(() => {});
      }
    };
  }
}

export const nativeMediaService = new NativeMediaService();
