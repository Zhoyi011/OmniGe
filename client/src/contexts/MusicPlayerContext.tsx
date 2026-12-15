/* eslint-disable react-refresh/only-export-components */
// client/src/contexts/MusicPlayerContext.tsx
import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  musicApi,
  normalizeCanonicalVideoUrl,
  type MusicPlatform,
} from '../services/musicApi';
import { type LrcLine, type LyricsResponse, storedRecordToLyricsResponse } from '../services/lyricsApi';
import {
  buildCanonicalTrackIdentity,
  subscribeLyricsUpdates,
  type LyricsRecordSource,
} from '../services/lyricsCacheService';
import { ByokRequiredError } from '../utils/aiProxyClient';
import { useByokPrompt } from './ByokPromptContext';
import toast from 'react-hot-toast';
import type { PlaybackOrigin } from './ChatOriginContext';
import { isCapacitorNative } from '../lib/supabase';
import {
  clampMediaPositionState,
  getBackgroundRestrictionNotice,
  nativeMediaService,
} from '../services/nativeMediaService';

export interface GlobalMusicTrack {
  id?: string;
  title: string;
  artist: string;
  channelName?: string;
  publishDate?: string;
  coverUrl: string;
  videoUrl: string;
  platform: MusicPlatform;
  duration?: string;
  durationSeconds?: number;
}

export interface GlobalLyricsState {
  status: 'idle' | 'loading' | 'synced' | 'static' | 'empty' | 'error';
  lines: LrcLine[];
  plainText: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  matchedTrackName?: string;
  matchedArtistName?: string;
  usedAi?: boolean;
  source?: LyricsRecordSource;
  storageOrigin?: 'indexeddb' | 'cloud';
  error?: string;
}

interface MusicPlayerContextValue {
  currentTrack: GlobalMusicTrack | null;
  currentTrackKey: string | null;
  origin: PlaybackOrigin | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  isLyricsOpen: boolean;
  isVideoOpen: boolean;
  isMinimized: boolean;
  lyricsState: GlobalLyricsState;
  activeLyricIndex: number;
  canReturnToOrigin: boolean;
  backgroundNotice: string | null;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  getTrackKey: (track: Pick<GlobalMusicTrack, 'videoUrl' | 'platform' | 'id'>) => string;
  playTrack: (track: GlobalMusicTrack, trackOrigin?: PlaybackOrigin | null) => void;
  togglePlayPause: () => void;
  seekTo: (seconds: number) => void;
  stopAndClose: () => void;
  setLyricsOpen: (open: boolean) => void;
  toggleLyricsOpen: () => void;
  setVideoOpen: (open: boolean) => void;
  toggleVideoOpen: () => void;
  setMinimized: (minimized: boolean) => void;
  retryLyrics: () => void;
  findAndSaveLyricsWithAi: (forceRefresh?: boolean) => Promise<void>;
  returnToOrigin: () => void;
  notifyIframeLoaded: () => void;
  reportTimeAndDuration: (time?: number, dur?: number, playing?: boolean) => void;
  reportBuffering: (buffering: boolean) => void;
  reportPlaybackError: (message?: string) => void;
  dismissBackgroundNotice: () => void;
}

const INITIAL_LYRICS_STATE: GlobalLyricsState = {
  status: 'idle',
  lines: [],
  plainText: '',
};

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

function parseDurationString(durationStr?: string): number {
  if (!durationStr) return 0;
  const parts = durationStr.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function buildTrackKey(
  track: Pick<GlobalMusicTrack, 'videoUrl' | 'platform' | 'id'> & {
    title?: string;
    artist?: string;
    channelName?: string;
  }
): string {
  return buildCanonicalTrackIdentity(track).trackKey;
}

function applyLyricsResponseToState(res: LyricsResponse): GlobalLyricsState {
  if (res.success && res.lines && res.lines.length > 0) {
    return {
      status: 'synced',
      lines: res.lines,
      plainText: res.plain || '',
      normalizedTitle: res.normalizedTitle,
      normalizedArtist: res.normalizedArtist,
      matchedTrackName: res.matchedTrackName,
      matchedArtistName: res.matchedArtistName,
      usedAi: res.usedAi,
      source: res.source,
      storageOrigin: res.storageOrigin,
    };
  }
  if (res.success && (res.plain || res.synced)) {
    const plain = (res.plain || res.synced || '')
      .replace(/\[\d{1,3}:\d{2}(?:[:.]\d{1,3})?\]/g, '')
      .trim();
    if (plain) {
      return {
        status: 'static',
        lines: [],
        plainText: plain,
        normalizedTitle: res.normalizedTitle,
        normalizedArtist: res.normalizedArtist,
        matchedTrackName: res.matchedTrackName,
        matchedArtistName: res.matchedArtistName,
        usedAi: res.usedAi,
        source: res.source,
        storageOrigin: res.storageOrigin,
      };
    }
  }
  return {
    status: 'empty',
    lines: [],
    plainText: '',
    normalizedTitle: res.normalizedTitle,
    normalizedArtist: res.normalizedArtist,
    usedAi: res.usedAi,
    error: res.error || '本地与共享曲库暂无该曲歌词，可点击「让 AI 查找并保存」',
  };
}

export const MusicPlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { openQuickByok } = useByokPrompt();

  const [currentTrack, setCurrentTrack] = useState<GlobalMusicTrack | null>(null);
  const [origin, setOrigin] = useState<PlaybackOrigin | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [isMinimized, setMinimized] = useState(false);
  const [backgroundNotice, setBackgroundNotice] = useState<string | null>(null);
  const [lyricsState, setLyricsState] = useState<GlobalLyricsState>(INITIAL_LYRICS_STATE);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastRemoteTickAtRef = useRef<number>(0);
  const lastPositionSyncAtRef = useRef<number>(0);
  const activeTrackKeyRef = useRef<string | null>(null);
  const warnedBgTrackKeyRef = useRef<string | null>(null);
  const lyricsStateRef = useRef<GlobalLyricsState>(INITIAL_LYRICS_STATE);
  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(0);

  useEffect(() => {
    lyricsStateRef.current = lyricsState;
  }, [lyricsState]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  const currentTrackKey = useMemo(
    () => (currentTrack ? buildTrackKey(currentTrack) : null),
    [currentTrack]
  );

  // 监听来自卡片或外部的歌词保存/刷新事件，实时同步当前播放器歌词状态
  useEffect(() => {
    return subscribeLyricsUpdates(({ trackKey, metaKey, record }) => {
      if (!currentTrack) return;
      const identity = buildCanonicalTrackIdentity(currentTrack);
      const isMatch =
        trackKey === identity.trackKey ||
        (Boolean(metaKey) && Boolean(identity.metaKey) && metaKey === identity.metaKey);
      if (!isMatch) return;
      const res = storedRecordToLyricsResponse(record);
      setLyricsState(applyLyricsResponseToState(res));
    });
  }, [currentTrack]);

  // 播放时严格优先读取本地 IndexedDB 与共享云端存储，均未命中时不自动消耗 AI 额度
  const loadLyricsForTrack = useCallback(async (track: GlobalMusicTrack, trackKey: string) => {
    setLyricsState({
      status: 'loading',
      lines: [],
      plainText: '',
    });

    try {
      const durSec =
        track.durationSeconds && track.durationSeconds > 0
          ? track.durationSeconds
          : parseDurationString(track.duration);

      const res = await musicApi.lookupCachedLyrics({
        id: track.id,
        videoUrl: track.videoUrl,
        platform: track.platform,
        title: track.title,
        artist: track.artist,
        channelName: track.channelName,
        durationSeconds: durSec > 0 ? durSec : undefined,
      });

      if (activeTrackKeyRef.current !== trackKey) return;
      setLyricsState(applyLyricsResponseToState(res));
    } catch {
      if (activeTrackKeyRef.current !== trackKey) return;
      setLyricsState({
        status: 'error',
        lines: [],
        plainText: '',
        error: '读取歌词缓存失败，可尝试让 AI 查找并保存',
      });
    }
  }, []);

  const triggerAiRetryRef = useRef<
    (track: GlobalMusicTrack, trackKey: string, forceRefresh: boolean) => void
  >(() => {});
  const aiLockSetRef = useRef<Set<string>>(new Set());

  const triggerAiLyricsForTrack = useCallback(
    async (track: GlobalMusicTrack, trackKey: string, forceRefresh = false) => {
      if (aiLockSetRef.current.has(trackKey)) return;
      aiLockSetRef.current.add(trackKey);

      const prev = lyricsStateRef.current;
      setLyricsState({
        ...prev,
        status: 'loading',
        error: undefined,
      });

      try {
        const durSec =
          track.durationSeconds && track.durationSeconds > 0
            ? track.durationSeconds
            : parseDurationString(track.duration);

        const res = await musicApi.findAndSaveLyricsWithAi(
          {
            id: track.id,
            videoUrl: track.videoUrl,
            platform: track.platform,
            title: track.title,
            artist: track.artist,
            channelName: track.channelName,
            durationSeconds: durSec > 0 ? durSec : undefined,
          },
          {
            forceRefresh,
            previousMatchedTitle: prev.matchedTrackName,
            previousMatchedArtist: prev.matchedArtistName,
            previousSource: prev.source,
          }
        );

        if (activeTrackKeyRef.current !== trackKey) return;

        if (res.success) {
          setLyricsState(applyLyricsResponseToState(res));
          toast.success(
            res.savedCloud
              ? '已查找到歌词并保存至本地与共享曲库'
              : '已查找到歌词并保存至本地缓存，后续直接复用'
          );
        } else {
          setLyricsState({
            status: 'empty',
            lines: [],
            plainText: '',
            normalizedTitle: res.normalizedTitle,
            normalizedArtist: res.normalizedArtist,
            usedAi: true,
            error: res.error || 'AI 暂未检索到该歌曲的准确歌词',
          });
        }
      } catch (err) {
        if (activeTrackKeyRef.current !== trackKey) return;
        if (err instanceof ByokRequiredError) {
          setLyricsState(
            prev.lines.length > 0 || prev.plainText
              ? prev
              : {
                  status: 'empty',
                  lines: [],
                  plainText: '',
                  error: '请先绑定个人 AI 密钥后再查找歌词（保存后全端复用）',
                }
          );
          openQuickByok({
            reason:
              '使用 AI 查找并保存歌词前，请先绑定您自己的 API 密钥（查出后将保存至本地与共享曲库，后续不再重复消耗额度）。',
            onSuccess: () => {
              triggerAiRetryRef.current(track, trackKey, forceRefresh);
            },
          });
          return;
        }
        const msg = err instanceof Error && err.message ? err.message : 'AI 查找歌词失败，请稍后重试';
        setLyricsState({
          status: 'error',
          lines: prev.lines,
          plainText: prev.plainText,
          normalizedTitle: prev.normalizedTitle,
          normalizedArtist: prev.normalizedArtist,
          matchedTrackName: prev.matchedTrackName,
          matchedArtistName: prev.matchedArtistName,
          source: prev.source,
          storageOrigin: prev.storageOrigin,
          error: msg,
        });
        toast.error(msg);
      } finally {
        aiLockSetRef.current.delete(trackKey);
      }
    },
    [openQuickByok]
  );

  useEffect(() => {
    triggerAiRetryRef.current = (track, trackKey, forceRefresh) => {
      void triggerAiLyricsForTrack(track, trackKey, forceRefresh);
    };
  }, [triggerAiLyricsForTrack]);

  const postYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args,
      }),
      '*'
    );
  }, []);

  const currentTrackRef = useRef(currentTrack);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const notifyIframeLoaded = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    const track = currentTrackRef.current;
    if (!win || !track || track.platform !== 'youtube') return;
    try {
      win.postMessage(
        JSON.stringify({
          event: 'listening',
          id: 'omnige-yt-player',
          channel: 'widget',
        }),
        '*'
      );
      setTimeout(() => {
        postYouTubeCommand('addEventListener', ['onStateChange']);
        if (isPlayingRef.current) {
          postYouTubeCommand('playVideo');
        }
      }, 150);
    } catch {
      // ignore cross-origin postMessage errors
    }
    setIsBuffering(false);
  }, [postYouTubeCommand]);

  const reportTimeAndDuration = useCallback(
    (time?: number, dur?: number, playing?: boolean) => {
      lastRemoteTickAtRef.current = Date.now();
      if (typeof time === 'number' && Number.isFinite(time) && time >= 0) {
        setCurrentTime(time);
      }
      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
        setDuration(dur);
      }
      if (typeof playing === 'boolean') {
        setIsPlaying(playing);
        setIsBuffering(false);
      }
    },
    []
  );

  const reportBuffering = useCallback((buffering: boolean) => {
    setIsBuffering(buffering);
  }, []);

  const reportPlaybackError = useCallback((message?: string) => {
    setIsBuffering(false);
    setIsPlaying(false);
    if (message) {
      toast.error(message);
    }
  }, []);

  const dismissBackgroundNotice = useCallback(() => {
    setBackgroundNotice(null);
  }, []);

  // Listen to YouTube IFrame API messages globally
  useEffect(() => {
    if (!currentTrack || currentTrack.platform !== 'youtube') return;

    const handleMessage = (event: MessageEvent) => {
      if (
        !event.origin.includes('youtube.com') &&
        !event.origin.includes('youtube-nocookie.com')
      ) {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!data || typeof data !== 'object') return;

        if (data.event === 'infoDelivery' && data.info) {
          const info = data.info;
          const timeVal = typeof info.currentTime === 'number' ? info.currentTime : undefined;
          const durVal = typeof info.duration === 'number' ? info.duration : undefined;
          const stateVal = typeof info.playerState === 'number' ? info.playerState : undefined;
          if (stateVal === 3) {
            setIsBuffering(true);
          }
          reportTimeAndDuration(
            timeVal,
            durVal,
            stateVal === 1 ? true : stateVal === 2 || stateVal === 0 ? false : undefined
          );
          return;
        }

        if (data.event === 'onStateChange') {
          const state = data.info;
          if (state === 1) {
            setIsPlaying(true);
            setIsBuffering(false);
          } else if (state === 2 || state === 0) {
            setIsPlaying(false);
            setIsBuffering(false);
            if (state === 0 && duration > 0) setCurrentTime(duration);
          } else if (state === 3) {
            setIsBuffering(true);
          }
        }
        if (data.event === 'onCurrentTime' && typeof data.info === 'number') {
          reportTimeAndDuration(data.info, undefined, undefined);
        }
        if (data.event === 'onDuration' && typeof data.info === 'number') {
          reportTimeAndDuration(undefined, data.info, undefined);
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [currentTrack, duration, reportTimeAndDuration]);

  const setPlaybackPlaying = useCallback(
    (nextPlaying: boolean) => {
      const track = currentTrackRef.current;
      if (!track) return;

      if (track.platform === 'audio' && audioRef.current) {
        if (nextPlaying) {
          void audioRef.current
            .play()
            .then(() => {
              setIsPlaying(true);
            })
            .catch(() => {
              setIsPlaying(false);
              setIsBuffering(false);
            });
          return;
        }
        audioRef.current.pause();
        setIsPlaying(false);
        return;
      }

      if (track.platform === 'youtube') {
        postYouTubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
        setIsPlaying(nextPlaying);
        return;
      }

      setIsPlaying(nextPlaying);
    },
    [postYouTubeCommand]
  );

  const togglePlayPause = useCallback(() => {
    if (!currentTrackRef.current) return;
    setPlaybackPlaying(!isPlayingRef.current);
  }, [setPlaybackPlaying]);

  const seekTo = useCallback(
    (seconds: number) => {
      if (!currentTrack) return;
      const clamped = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
      setCurrentTime(clamped);

      if (currentTrack.platform === 'audio' && audioRef.current) {
        audioRef.current.currentTime = clamped;
        return;
      }
      if (currentTrack.platform === 'youtube') {
        postYouTubeCommand('seekTo', [clamped, true]);
      }
    },
    [currentTrack, duration, postYouTubeCommand]
  );

  const stopAndClose = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    void nativeMediaService.stopForegroundPlayback();
    activeTrackKeyRef.current = null;
    warnedBgTrackKeyRef.current = null;
    setCurrentTrack(null);
    setOrigin(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setIsLyricsOpen(false);
    setIsVideoOpen(false);
    setMinimized(false);
    setBackgroundNotice(null);
    setLyricsState(INITIAL_LYRICS_STATE);
  }, []);

  const mediaControlRef = useRef({
    setPlaybackPlaying,
    seekTo,
    stopAndClose,
  });
  useEffect(() => {
    mediaControlRef.current = {
      setPlaybackPlaying,
      seekTo,
      stopAndClose,
    };
  }, [setPlaybackPlaying, seekTo, stopAndClose]);

  // 1. 同步 MediaSession 元数据、动作回调与播放状态（锁屏/通知栏控制）
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!currentTrack) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      } catch {
        // ignore
      }
      return;
    }

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: lyricsState.normalizedTitle || currentTrack.title,
        artist: lyricsState.normalizedArtist || currentTrack.artist,
        album: currentTrack.channelName || '万物阁音乐卡片',
        artwork: currentTrack.coverUrl
          ? [{ src: currentTrack.coverUrl, sizes: '512x512', type: 'image/jpeg' }]
          : [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      navigator.mediaSession.setActionHandler('play', () => {
        mediaControlRef.current.setPlaybackPlaying(true);
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        mediaControlRef.current.setPlaybackPlaying(false);
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        mediaControlRef.current.stopAndClose();
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          mediaControlRef.current.seekTo(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const step = typeof details.seekOffset === 'number' ? details.seekOffset : 10;
        mediaControlRef.current.seekTo(Math.max(0, currentTimeRef.current - step));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const step = typeof details.seekOffset === 'number' ? details.seekOffset : 10;
        mediaControlRef.current.seekTo(currentTimeRef.current + step);
      });
    } catch {
      // ignore mediaSession errors in restricted environments
    }

    return () => {
      try {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('stop', null);
        navigator.mediaSession.setActionHandler('seekto', null);
        navigator.mediaSession.setActionHandler('seekbackward', null);
        navigator.mediaSession.setActionHandler('seekforward', null);
      } catch {
        // ignore
      }
    };
  }, [currentTrack, isPlaying, lyricsState.normalizedTitle, lyricsState.normalizedArtist]);

  // 2. 节流同步 MediaSession 进度条（每秒最多 1 次）
  useEffect(() => {
    if (!currentTrack || !isPlaying) return;
    const now = Date.now();
    if (now - lastPositionSyncAtRef.current < 950) return;
    lastPositionSyncAtRef.current = now;

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const posState = clampMediaPositionState(currentTime, duration);
      if (posState) {
        try {
          navigator.mediaSession.setPositionState(posState);
        } catch {
          // ignore
        }
      }
    }
  }, [currentTrack, currentTime, duration, isPlaying]);

  // 3. Capacitor Android 前台保活服务 (mediaPlayback) 启停同步 + 锁屏/通知栏按钮回调同步
  useEffect(() => {
    if (!isCapacitorNative()) return;
    if (!currentTrack || !isPlaying) {
      void nativeMediaService.stopForegroundPlayback();
      return;
    }

    void nativeMediaService.syncForegroundPlayback({
      title: lyricsState.normalizedTitle || currentTrack.title,
      artist: lyricsState.normalizedArtist || currentTrack.artist,
      album: currentTrack.channelName || '万物阁音乐',
      coverUrl: currentTrack.coverUrl,
      isPlaying: true,
      duration,
      currentTime: currentTimeRef.current,
    });
  }, [
    currentTrack,
    duration,
    isPlaying,
    lyricsState.normalizedArtist,
    lyricsState.normalizedTitle,
  ]);

  useEffect(() => {
    if (!isCapacitorNative()) return;
    const unsubActions = nativeMediaService.subscribeNativeMediaActions((event) => {
      switch (event.action) {
        case 'play':
          mediaControlRef.current.setPlaybackPlaying(true);
          break;
        case 'pause':
          mediaControlRef.current.setPlaybackPlaying(false);
          break;
        case 'stop':
          mediaControlRef.current.stopAndClose();
          break;
        case 'seekto':
          if (typeof event.seekTime === 'number') {
            mediaControlRef.current.seekTo(event.seekTime);
          }
          break;
        case 'seekbackward':
          mediaControlRef.current.seekTo(Math.max(0, currentTimeRef.current - 10));
          break;
        case 'seekforward':
          mediaControlRef.current.seekTo(currentTimeRef.current + 10);
          break;
        default:
          break;
      }
    });

    return () => {
      unsubActions();
      void nativeMediaService.stopForegroundPlayback();
    };
  }, []);

  // 4. Capacitor App 生命周期与可见性保活：切后台保活直链音频；外部嵌套流给出温和提醒并同步真实状态
  useEffect(() => {
    if (!isCapacitorNative()) return;

    const handleBackgroundTransition = (isActive: boolean) => {
      const track = currentTrackRef.current;
      if (!track) return;

      if (!isActive) {
        if (!isPlayingRef.current) return;

        void nativeMediaService.syncForegroundPlayback({
          title: lyricsStateRef.current.normalizedTitle || track.title,
          artist: lyricsStateRef.current.normalizedArtist || track.artist,
          album: track.channelName || '万物阁音乐',
          coverUrl: track.coverUrl,
          isPlaying: true,
          duration: durationRef.current,
          currentTime: currentTimeRef.current,
        });

        if (track.platform === 'audio') {
          if (audioRef.current && audioRef.current.paused) {
            void audioRef.current.play().catch(() => {});
          }
        } else {
          if (track.platform === 'youtube') {
            postYouTubeCommand('playVideo');
          }
          const restrictionNotice = getBackgroundRestrictionNotice(track.platform);
          if (restrictionNotice) {
            setBackgroundNotice(restrictionNotice);
            const trackKey = activeTrackKeyRef.current || track.videoUrl;
            if (warnedBgTrackKeyRef.current !== trackKey) {
              warnedBgTrackKeyRef.current = trackKey;
              toast(restrictionNotice, { icon: '🎵', duration: 4500 });
            }
          }
        }
        return;
      }

      // 回到前台时校准真实音频状态，避免锁屏/系统挂起导致按钮与真实声音不同步
      if (track.platform === 'audio' && audioRef.current) {
        const actuallyPlaying = !audioRef.current.paused && !audioRef.current.ended;
        setIsPlaying(actuallyPlaying);
      }
    };

    const unsubApp = nativeMediaService.subscribeAppStateChange(handleBackgroundTransition);
    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      handleBackgroundTransition(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      unsubApp();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [postYouTubeCommand]);

  // Wall-clock interpolation fallback for Bilibili / embeds / throttled WebViews
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    if (currentTrack.platform === 'audio') return;

    const timer = setInterval(() => {
      if (
        currentTrack.platform === 'youtube' &&
        Date.now() - lastRemoteTickAtRef.current < 1200
      ) {
        return;
      }
      setCurrentTime((prev) => {
        const next = prev + 0.25;
        if (duration > 0 && next >= duration) {
          return duration;
        }
        return next;
      });
    }, 250);

    return () => clearInterval(timer);
  }, [isPlaying, currentTrack, duration]);

  const playTrack = useCallback(
    (rawTrack: GlobalMusicTrack, trackOrigin?: PlaybackOrigin | null) => {
      const canonicalUrl = normalizeCanonicalVideoUrl(rawTrack.videoUrl, rawTrack.platform);
      const track: GlobalMusicTrack = {
        ...rawTrack,
        videoUrl: canonicalUrl || rawTrack.videoUrl,
      };
      const nextKey = buildTrackKey(track);

      if (trackOrigin) {
        setOrigin(trackOrigin);
      } else if (!origin) {
        setOrigin({
          route: `${location.pathname}${location.search}`,
          label: '原对话',
          type: 'other',
        });
      }

      if (activeTrackKeyRef.current === nextKey && currentTrack) {
        setMinimized(false);
        togglePlayPause();
        return;
      }

      activeTrackKeyRef.current = nextKey;
      lastRemoteTickAtRef.current = 0;

      const initialDuration =
        track.durationSeconds && track.durationSeconds > 0
          ? track.durationSeconds
          : parseDurationString(track.duration);

      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(initialDuration);
      setIsPlaying(true);
      setIsBuffering(true);
      setIsVideoOpen(false);
      setMinimized(false);
      setBackgroundNotice(getBackgroundRestrictionNotice(track.platform));

      void loadLyricsForTrack(track, nextKey);
    },
    [currentTrack, loadLyricsForTrack, location.pathname, location.search, origin, togglePlayPause]
  );

  const findAndSaveLyricsWithAi = useCallback(
    async (forceRefresh = false) => {
      if (!currentTrack || !currentTrackKey) return;
      await triggerAiLyricsForTrack(currentTrack, currentTrackKey, forceRefresh);
    },
    [currentTrack, currentTrackKey, triggerAiLyricsForTrack]
  );

  const retryLyrics = useCallback(() => {
    if (!currentTrack || !currentTrackKey) return;
    const status = lyricsStateRef.current.status;
    if (status === 'empty' || status === 'error') {
      void triggerAiLyricsForTrack(currentTrack, currentTrackKey, false);
      return;
    }
    void loadLyricsForTrack(currentTrack, currentTrackKey);
  }, [currentTrack, currentTrackKey, loadLyricsForTrack, triggerAiLyricsForTrack]);

  const canReturnToOrigin = useMemo(() => {
    if (!origin?.route) return false;
    const currentFull = `${location.pathname}${location.search}`;
    return currentFull !== origin.route && location.pathname !== origin.route.split('?')[0];
  }, [location.pathname, location.search, origin]);

  const returnToOrigin = useCallback(() => {
    if (!origin?.route) return;
    setIsLyricsOpen(false);
    navigate(origin.route);
  }, [navigate, origin]);

  const activeLyricIndex = useMemo(() => {
    if (lyricsState.status !== 'synced' || lyricsState.lines.length === 0) return -1;
    const lines = lyricsState.lines;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (currentTime + 0.15 >= lines[i].time) {
        return i;
      }
    }
    return -1;
  }, [currentTime, lyricsState.lines, lyricsState.status]);

  const value = useMemo<MusicPlayerContextValue>(
    () => ({
      currentTrack,
      currentTrackKey,
      origin,
      isPlaying,
      isBuffering,
      currentTime,
      duration,
      isLyricsOpen,
      isVideoOpen,
      isMinimized,
      lyricsState,
      activeLyricIndex,
      canReturnToOrigin,
      backgroundNotice,
      audioRef,
      iframeRef,
      getTrackKey: buildTrackKey,
      playTrack,
      togglePlayPause,
      seekTo,
      stopAndClose,
      setLyricsOpen: setIsLyricsOpen,
      toggleLyricsOpen: () => setIsLyricsOpen((v) => !v),
      setVideoOpen: setIsVideoOpen,
      toggleVideoOpen: () => setIsVideoOpen((v) => !v),
      setMinimized,
      retryLyrics,
      findAndSaveLyricsWithAi,
      returnToOrigin,
      notifyIframeLoaded,
      reportTimeAndDuration,
      reportBuffering,
      reportPlaybackError,
      dismissBackgroundNotice,
    }),
    [
      activeLyricIndex,
      backgroundNotice,
      canReturnToOrigin,
      currentTime,
      currentTrack,
      currentTrackKey,
      dismissBackgroundNotice,
      duration,
      findAndSaveLyricsWithAi,
      isBuffering,
      isLyricsOpen,
      isMinimized,
      isPlaying,
      isVideoOpen,
      lyricsState,
      notifyIframeLoaded,
      origin,
      playTrack,
      reportBuffering,
      reportPlaybackError,
      reportTimeAndDuration,
      retryLyrics,
      returnToOrigin,
      seekTo,
      stopAndClose,
      togglePlayPause,
    ]
  );

  return <MusicPlayerContext.Provider value={value}>{children}</MusicPlayerContext.Provider>;
};

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error('useMusicPlayer must be used within MusicPlayerProvider');
  }
  return ctx;
}
