// client/src/services/nativeMediaService.ts
// 跨平台后台音频保活、原生媒体通知栏桥接与 MediaSession 数值校验工具

import { isCapacitorNative } from '../lib/supabase';
import type { MusicPlatform } from './musicApi';

export type NativeMediaActionType =
  | 'play'
  | 'pause'
  | 'stop'
  | 'seekto'
  | 'nexttrack'
  | 'previoustrack'
  | 'seekbackward'
  | 'seekforward';

export interface NativeMediaActionEvent {
  action: NativeMediaActionType;
  seekTime?: number;
}

export interface NativeMediaPlaybackPayload {
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  isPlaying: boolean;
  duration: number;
  currentTime: number;
}

interface MediaPlaybackPluginBridge {
  startOrUpdate: (payload: NativeMediaPlaybackPayload) => Promise<void>;
  stop: () => Promise<void>;
  addListener: (
    eventName: 'mediaAction',
    cb: (event: NativeMediaActionEvent) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorAppPluginBridge {
  addListener: (
    eventName: 'appStateChange',
    cb: (state: { isActive: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorGlobalLike {
  Plugins?: {
    MediaPlayback?: MediaPlaybackPluginBridge;
    App?: CapacitorAppPluginBridge;
  };
  registerPlugin?: <T>(name: string) => T;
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
 * - `audio`（直链音频）由浏览器/WebView 原生 <audio> 解码，配合前台服务可在后台与锁屏持续播放
 * - 第三方嵌入式网页播放器（YouTube / Bilibili / 网易云 / Spotify iframe）可能受原站 Page Visibility 策略限制在锁屏时被源站暂停
 */
export function isReliableBackgroundPlatform(platform: MusicPlatform): boolean {
  return platform === 'audio';
}

export function getBackgroundRestrictionNotice(platform: MusicPlatform): string | null {
  if (isReliableBackgroundPlatform(platform)) return null;
  const label = PLATFORM_LABELS[platform] || '外部网页';
  return `当前为 ${label} 网页嵌套音源，若锁屏或切后台后受原平台限制自动暂停，切回前台可继续播放或改用直链音频。`;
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
  return {
    title: (payload.title || '').trim() || '万物阁音乐',
    artist: (payload.artist || '').trim() || '正在播放',
    album: (payload.album || '').trim() || '万物阁',
    coverUrl: (payload.coverUrl || '').trim(),
    isPlaying: Boolean(payload.isPlaying),
    duration: Number.isFinite(payload.duration) && payload.duration > 0 ? payload.duration : 0,
    currentTime:
      Number.isFinite(payload.currentTime) && payload.currentTime >= 0 ? payload.currentTime : 0,
  };
}

class NativeMediaService {
  private cachedMediaPlugin: MediaPlaybackPluginBridge | null = null;
  private cachedAppPlugin: CapacitorAppPluginBridge | null = null;
  private keepaliveCtx: AudioContext | null = null;
  private keepaliveOsc: OscillatorNode | null = null;

  private async resolveMediaPlugin(): Promise<MediaPlaybackPluginBridge | null> {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedMediaPlugin) return this.cachedMediaPlugin;

    const cap = (window as unknown as { Capacitor?: CapacitorGlobalLike }).Capacitor;
    if (cap?.Plugins?.MediaPlayback) {
      this.cachedMediaPlugin = cap.Plugins.MediaPlayback;
      return this.cachedMediaPlugin;
    }

    if (typeof cap?.registerPlugin === 'function') {
      try {
        const plugin = cap.registerPlugin<MediaPlaybackPluginBridge>('MediaPlayback');
        if (plugin) {
          this.cachedMediaPlugin = plugin;
          return plugin;
        }
      } catch {
        // fall through
      }
    }

    try {
      const corePkg = ['@capacitor', 'core'].join('/');
      const coreMod = (await import(/* @vite-ignore */ corePkg)) as {
        registerPlugin?: <T>(name: string) => T;
      };
      if (typeof coreMod?.registerPlugin === 'function') {
        const plugin = coreMod.registerPlugin<MediaPlaybackPluginBridge>('MediaPlayback');
        if (plugin) {
          this.cachedMediaPlugin = plugin;
          return plugin;
        }
      }
    } catch {
      // ignore unavailable native plugin
    }

    return null;
  }

  private async resolveAppPlugin(): Promise<CapacitorAppPluginBridge | null> {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedAppPlugin) return this.cachedAppPlugin;

    const cap = (window as unknown as { Capacitor?: CapacitorGlobalLike }).Capacitor;
    if (cap?.Plugins?.App) {
      this.cachedAppPlugin = cap.Plugins.App;
      return this.cachedAppPlugin;
    }

    try {
      const appPkg = ['@capacitor', 'app'].join('/');
      const mod = (await import(/* @vite-ignore */ appPkg)) as {
        App?: CapacitorAppPluginBridge;
      };
      if (mod?.App) {
        this.cachedAppPlugin = mod.App;
        return this.cachedAppPlugin;
      }
    } catch {
      // fall through
    }

    if (typeof cap?.registerPlugin === 'function') {
      try {
        const plugin = cap.registerPlugin<CapacitorAppPluginBridge>('App');
        if (plugin) {
          this.cachedAppPlugin = plugin;
          return plugin;
        }
      } catch {
        // ignore
      }
    }

    return null;
  }

  /**
   * 在原生播放期间保持 WebView AudioContext 活跃，防止切后台瞬间音频线程挂起；暂停/关闭时立即释放
   */
  ensureAudioContextKeepalive(): void {
    if (!isCapacitorNative() || typeof window === 'undefined') return;
    try {
      if (!this.keepaliveCtx) {
        const winWithWebkit = window as Window & { webkitAudioContext?: typeof AudioContext };
        const AudioCtx = window.AudioContext || winWithWebkit.webkitAudioContext;
        if (!AudioCtx) return;
        this.keepaliveCtx = new AudioCtx();
      }
      if (this.keepaliveCtx.state === 'suspended') {
        void this.keepaliveCtx.resume().catch(() => {});
      }
      if (!this.keepaliveOsc) {
        const osc = this.keepaliveCtx.createOscillator();
        const gain = this.keepaliveCtx.createGain();
        gain.gain.value = 0.00001;
        osc.frequency.value = 1;
        osc.connect(gain);
        gain.connect(this.keepaliveCtx.destination);
        osc.start();
        this.keepaliveOsc = osc;
      }
    } catch {
      // ignore AudioContext restriction
    }
  }

  releaseAudioContextKeepalive(): void {
    try {
      if (this.keepaliveOsc) {
        this.keepaliveOsc.stop();
        this.keepaliveOsc.disconnect();
        this.keepaliveOsc = null;
      }
    } catch {
      this.keepaliveOsc = null;
    }
    try {
      if (this.keepaliveCtx && this.keepaliveCtx.state !== 'closed') {
        void this.keepaliveCtx.suspend().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  async syncForegroundPlayback(payload: NativeMediaPlaybackPayload): Promise<void> {
    if (!isCapacitorNative()) return;
    const sanitized = sanitizeNativeMediaPayload(payload);
    if (!sanitized.isPlaying) {
      await this.stopForegroundPlayback();
      return;
    }
    this.ensureAudioContextKeepalive();
    try {
      const plugin = await this.resolveMediaPlugin();
      if (!plugin) return;
      await plugin.startOrUpdate(sanitized);
    } catch {
      // ignore unavailable native service in WebView previews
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
        const handle = await plugin.addListener('mediaAction', (event) => {
          if (!disposed && event?.action) {
            handler(event);
          }
        });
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
        const handle = await appPlugin.addListener('appStateChange', ({ isActive }) => {
          if (!disposed) {
            handler(Boolean(isActive));
          }
        });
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
