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
import { useByokPrompt } from './byokPromptContextShared';
import toast from 'react-hot-toast';
import type { PlaybackOrigin } from './ChatOriginContext';
import { isCapacitorNative } from '../lib/supabase';
import { ensurePermission } from '../services/permissionService';
import {
  buildNativeMediaSyncSignature,
  clampMediaPositionState,
  nativeMediaService,
  resolveEffectiveNativePlayingState,
  shouldAcceptNativeMediaAction,
  shouldAcceptNativePlaybackState,
  shouldUseBrowserMediaSession,
  type NativeMediaPlaybackPayload,
} from '../services/nativeMediaService';
import {
  classifyPlayRejection,
  describeAudioMediaError,
  describeYouTubeErrorCode,
  projectAuthoritativePlaybackTime,
  resolveAdjacentTrackIndex,
  resolveToggleIntent,
  resolveTrackEmbedConfig,
  resolveYouTubeRetryStrategy,
  shouldAcceptAudioError,
  shouldAutoAdvanceGlobalTrack,
  shouldExtendYouTubeAutoplayGrace,
  shouldRunEmbedProgressTimer,
  upsertTrackIntoQueue,
  type ResolvedEmbedConfig,
} from '../utils/musicPlayerHelpers';
import { isTrustedPostMessageOrigin } from '../utils/originSecurity';
import {
  cyclePipTierPreference as rotatePipTierPreference,
  isWebPipDebugEnabled,
  loadPipTierPreference,
  persistPipTierPreference,
  resolvePipCapability,
  type PipTierPreference,
} from '../utils/pipHelpers';
import { openLink } from '../utils/openLink';
import { voiceApi } from '../services/api';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import {
  clampVolume,
  extractVoiceRoomIdFromRoute,
  isEditableInputTarget,
  readUnifiedVolume,
  shouldCleanupGlobalMusicForRoom,
  shouldSuppressAutoPip,
  subscribeUnifiedVolume,
  writeUnifiedVolume,
} from '../utils/voiceRoomHelpers';
import { MAINTENANCE_ACTIVATED_EVENT } from '../utils/maintenanceHelpers';
import { smoothPlaybackTimeTick } from '../utils/musicPavilionHelpers';
import {
  computeFadeOutMultiplier,
  computeFadeVolumeAtProgress,
  readAudioFadeSeconds,
  subscribeAudioFadeSeconds,
  supportsProgrammaticVolumeFade,
  writeAudioFadeSeconds,
} from '../utils/audioFadeHelpers';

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
  pipSupported: boolean;
  canUseWebPipPreview: boolean;
  webPipPreviewActive: boolean;
  isPipMode: boolean;
  isNativePip: boolean;
  pipTierPreference: PipTierPreference;
  lyricsState: GlobalLyricsState;
  activeLyricIndex: number;
  canReturnToOrigin: boolean;
  playbackError: string | null;
  embedConfig: ResolvedEmbedConfig | null;
  iframeReloadNonce: number;
  trackQueue: GlobalMusicTrack[];
  currentQueueIndex: number;
  canPlayNext: boolean;
  canPlayPrevious: boolean;
  volume: number;
  isMuted: boolean;
  fadeSeconds: number;
  canFadeCurrentSource: boolean;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  getTrackKey: (track: Pick<GlobalMusicTrack, 'videoUrl' | 'platform' | 'id'>) => string;
  playTrack: (track: GlobalMusicTrack, trackOrigin?: PlaybackOrigin | null) => void;
  enqueueTracks: (tracks: GlobalMusicTrack[]) => void;
  playNext: () => void;
  playPrevious: () => void;
  togglePlayPause: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (nextVolume: number) => void;
  setFadeSeconds: (seconds: number) => void;
  toggleMute: () => void;
  stopAndClose: () => void;
  setLyricsOpen: (open: boolean) => void;
  toggleLyricsOpen: () => void;
  setVideoOpen: (open: boolean) => void;
  toggleVideoOpen: () => void;
  setMinimized: (minimized: boolean) => void;
  setPipTierPreference: (pref: PipTierPreference) => void;
  cyclePipTierPreference: () => void;
  enterPipMode: () => Promise<void>;
  exitPipMode: () => void;
  retryLyrics: () => void;
  findAndSaveLyricsWithAi: (forceRefresh?: boolean) => Promise<void>;
  returnToOrigin: () => void;
  notifyIframeLoaded: () => void;
  reportTimeAndDuration: (time?: number, dur?: number, playing?: boolean) => void;
  reportBuffering: (buffering: boolean) => void;
  reportPlaybackError: (message?: string) => void;
  clearPlaybackError: () => void;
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
  const { isKeyboardOpen } = useKeyboardHeight();

  const [currentTrack, setCurrentTrack] = useState<GlobalMusicTrack | null>(null);
  const [origin, setOrigin] = useState<PlaybackOrigin | null>(null);
  const [volume, setVolumeState] = useState<number>(() => readUnifiedVolume());
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [fadeSeconds, setFadeSecondsState] = useState<number>(() => readAudioFadeSeconds());
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [isMinimized, setMinimized] = useState(false);
  const [nativePipSupported, setNativePipSupported] = useState(false);
  const [nativePipActive, setNativePipActive] = useState(false);
  const [webPipPreviewActive, setWebPipPreviewActive] = useState(false);
  const [pipTierPreference, setPipTierPreferenceState] = useState<PipTierPreference>(() =>
    loadPipTierPreference()
  );
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [iframeReloadNonce, setIframeReloadNonce] = useState(0);
  const [hasConfirmedRemotePlay, setHasConfirmedRemotePlay] = useState(false);
  const [trackQueue, setTrackQueue] = useState<GlobalMusicTrack[]>([]);
  const [currentQueueIndex, setCurrentQueueIndex] = useState<number>(-1);
  const [lyricsState, setLyricsState] = useState<GlobalLyricsState>(INITIAL_LYRICS_STATE);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastRemoteTickAtRef = useRef<number>(0);
  const lastPositionSyncAtRef = useRef<number>(0);
  const lastNativePositionSyncAtRef = useRef<number>(0);
  const activeTrackKeyRef = useRef<string | null>(null);
  const lyricsStateRef = useRef<GlobalLyricsState>(INITIAL_LYRICS_STATE);
  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const playRequestSeqRef = useRef<number>(0);
  const isSwitchingTrackRef = useRef<boolean>(false);
  const pendingAudioSrcRef = useRef<string | null>(null);
  const iframeLoadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const youtubePlayConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioStallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasConfirmedRemotePlayRef = useRef<boolean>(false);
  const ytHandshakeReadyRef = useRef<boolean>(false);
  const iframeDomLoadedRef = useRef<boolean>(false);
  const ytFatalErrorRef = useRef<boolean>(false);
  const lastYtPlayerStateRef = useRef<number | null>(null);
  const ytAutoplayGraceExtCountRef = useRef<number>(0);
  const trackQueueRef = useRef<GlobalMusicTrack[]>([]);
  const currentQueueIndexRef = useRef<number>(-1);
  const isUsingNativeAudioRef = useRef<boolean>(false);
  const explicitPauseRequestedRef = useRef<boolean>(false);
  const wasNativeSessionPlayingRef = useRef<boolean>(false);
  const lastBackgroundTransitionAtRef = useRef<number>(0);
  const nativeSessionSeqRef = useRef<number>(0);
  const activeNativeSessionStartedRef = useRef<boolean>(false);
  const lastPlayStartedAtRef = useRef<number>(0);
  const lastNativeSyncedSigRef = useRef<string>('');
  const hasPromptedMediaNotifPermRef = useRef<boolean>(false);
  const playbackAnchorRef = useRef<{ trackKey: string; baseTime: number; anchorAtMs: number }>({
    trackKey: '',
    baseTime: 0,
    anchorAtMs: 0,
  });
  const lastAutoAdvanceTokenRef = useRef<string>('');

  const syncNativePlaybackDeduped = useCallback(
    (payload: NativeMediaPlaybackPayload, force = false) => {
      if (!isCapacitorNative()) return;
      const sig = buildNativeMediaSyncSignature(payload);
      if (!force && activeNativeSessionStartedRef.current && sig === lastNativeSyncedSigRef.current) {
        return;
      }
      lastNativeSyncedSigRef.current = sig;
      lastNativePositionSyncAtRef.current = Date.now();
      activeNativeSessionStartedRef.current = true;
      void nativeMediaService.syncForegroundPlayback(payload).then(async (res) => {
        if (res?.notificationsEnabled === false && !hasPromptedMediaNotifPermRef.current) {
          hasPromptedMediaNotifPermRef.current = true;
          const ensured = await ensurePermission('notifications', { showGuideOnDenied: true });
          if (!ensured.granted) {
            toast('请开启系统通知权限，以便控制中心与锁屏显示音乐控制卡片', {
              icon: '🔔',
              duration: 4500,
            });
          }
        }
      });
    },
    []
  );

  useEffect(() => {
    lyricsStateRef.current = lyricsState;
  }, [lyricsState]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    hasConfirmedRemotePlayRef.current = hasConfirmedRemotePlay;
  }, [hasConfirmedRemotePlay]);

  useEffect(() => {
    trackQueueRef.current = trackQueue;
  }, [trackQueue]);

  useEffect(() => {
    currentQueueIndexRef.current = currentQueueIndex;
  }, [currentQueueIndex]);

  const currentTrackKey = useMemo(
    () => (currentTrack ? buildTrackKey(currentTrack) : null),
    [currentTrack]
  );

  const windowOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const embedConfig = useMemo(() => {
    if (!currentTrack) return null;
    return resolveTrackEmbedConfig(currentTrack, windowOrigin);
  }, [currentTrack, windowOrigin]);
  const embedConfigRef = useRef<ResolvedEmbedConfig | null>(embedConfig);
  useEffect(() => {
    embedConfigRef.current = embedConfig;
  }, [embedConfig]);

  const clearEmbedTimers = useCallback(() => {
    if (iframeLoadTimeoutRef.current) {
      clearTimeout(iframeLoadTimeoutRef.current);
      iframeLoadTimeoutRef.current = null;
    }
    if (youtubePlayConfirmTimerRef.current) {
      clearTimeout(youtubePlayConfirmTimerRef.current);
      youtubePlayConfirmTimerRef.current = null;
    }
    if (audioStallTimerRef.current) {
      clearTimeout(audioStallTimerRef.current);
      audioStallTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearEmbedTimers();
    };
  }, [clearEmbedTimers]);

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

  const manualLookupLockRef = useRef<Set<string>>(new Set());

  // 仅在用户主动点击「手动查找歌词」时调用（带防连点锁），绝不随切歌/播放自动请求
  const loadLyricsForTrack = useCallback(async (track: GlobalMusicTrack, trackKey: string) => {
    if (manualLookupLockRef.current.has(trackKey)) return;
    manualLookupLockRef.current.add(trackKey);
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
    } finally {
      manualLookupLockRef.current.delete(trackKey);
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
  const originRef = useRef(origin);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const fadeSecondsRef = useRef(fadeSeconds);
  const fadeTimerRef = useRef<number | null>(null);
  const fadeActiveVolRef = useRef(volume);
  const pauseFadeInFlightRef = useRef(false);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    originRef.current = origin;
  }, [origin]);
  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    fadeSecondsRef.current = fadeSeconds;
  }, [fadeSeconds]);
  useEffect(() => {
    return subscribeAudioFadeSeconds((nextSec) => {
      setFadeSecondsState(nextSec);
    });
  }, []);

  const cancelVolumeFade = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    pauseFadeInFlightRef.current = false;
  }, []);

  useEffect(() => () => cancelVolumeFade(), [cancelVolumeFade]);

  const applyVolumeToActiveOutputs = useCallback(
    (rawVol: number, muted: boolean) => {
      const effectiveVol = muted ? 0 : clampVolume(rawVol);
      fadeActiveVolRef.current = effectiveVol;
      const el = audioRef.current;
      if (el) {
        el.volume = effectiveVol;
        el.muted = muted;
      }
      if (currentTrackRef.current?.platform === 'youtube') {
        if (muted) {
          postYouTubeCommand('mute');
        } else {
          postYouTubeCommand('unMute');
          postYouTubeCommand('setVolume', [Math.round(effectiveVol * 100)]);
        }
      }
      if (isCapacitorNative() && isUsingNativeAudioRef.current) {
        void nativeMediaService.setNativeVolume(effectiveVol);
      }
    },
    [postYouTubeCommand]
  );

  const runVolumeFade = useCallback(
    (startVol: number, targetVol: number, durationSec: number, onComplete?: () => void) => {
      cancelVolumeFade();
      const durationMs = Math.max(0, durationSec * 1000);
      if (durationMs < 60 || isMutedRef.current) {
        applyVolumeToActiveOutputs(targetVol, isMutedRef.current);
        onComplete?.();
        return;
      }
      const startAt = Date.now();
      applyVolumeToActiveOutputs(startVol, false);
      fadeTimerRef.current = window.setInterval(() => {
        const progress = Math.min(1, (Date.now() - startAt) / durationMs);
        const nextVol = computeFadeVolumeAtProgress(startVol, targetVol, progress);
        applyVolumeToActiveOutputs(nextVol, isMutedRef.current);
        if (progress >= 1 || isMutedRef.current) {
          cancelVolumeFade();
          onComplete?.();
        }
      }, 45);
    },
    [applyVolumeToActiveOutputs, cancelVolumeFade]
  );

  const setFadeSeconds = useCallback((nextSeconds: number) => {
    const clamped = writeAudioFadeSeconds(nextSeconds);
    setFadeSecondsState(clamped);
  }, []);

  const setVolume = useCallback(
    (nextVolume: number) => {
      cancelVolumeFade();
      const clamped = writeUnifiedVolume(nextVolume);
      setVolumeState(clamped);
      const nextMuted = clamped <= 0;
      setIsMuted(nextMuted);
      applyVolumeToActiveOutputs(clamped, nextMuted);
    },
    [applyVolumeToActiveOutputs, cancelVolumeFade]
  );

  const toggleMute = useCallback(() => {
    cancelVolumeFade();
    setIsMuted((prev) => {
      const next = !prev;
      applyVolumeToActiveOutputs(volumeRef.current, next);
      return next;
    });
  }, [applyVolumeToActiveOutputs, cancelVolumeFade]);

  // 监听跨组件/跨标签页统一音量变化
  useEffect(() => {
    return subscribeUnifiedVolume((nextVol) => {
      setVolumeState(nextVol);
      if (nextVol > 0) {
        setIsMuted(false);
        applyVolumeToActiveOutputs(nextVol, false);
      } else {
        setIsMuted(true);
        applyVolumeToActiveOutputs(0, true);
      }
    });
  }, [applyVolumeToActiveOutputs]);

  // 同步当前音轨/挂载元素音量
  useEffect(() => {
    applyVolumeToActiveOutputs(volume, isMuted);
  }, [applyVolumeToActiveOutputs, currentTrack, isMuted, volume]);

  // 监听输入框聚焦与软键盘状态，防止 FydeOS / Android 端打字时误触发 PiP
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    const onFocusIn = (e: FocusEvent) => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isEditableInputTarget(e.target)) {
        setIsInputFocused(true);
      }
    };
    const onFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        setIsInputFocused(isEditableInputTarget(document.activeElement));
      }, 180);
    };
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
    };
  }, []);

  useEffect(() => {
    if (!isCapacitorNative()) return;
    const suppressed = shouldSuppressAutoPip({ isInputFocused, isKeyboardOpen });
    void nativeMediaService.setPipSuppressed(suppressed);
  }, [isInputFocused, isKeyboardOpen]);

  const clearPlaybackError = useCallback(() => {
    setPlaybackError(null);
  }, []);

  const resetAudioElement = useCallback(() => {
    pendingAudioSrcRef.current = null;
    const el = audioRef.current;
    if (!el) return;
    isSwitchingTrackRef.current = true;
    try {
      el.pause();
      if (el.getAttribute('src')) {
        el.removeAttribute('src');
        el.load();
      }
    } catch {
      // ignore DOM reset error
    } finally {
      setTimeout(() => {
        isSwitchingTrackRef.current = false;
      }, 0);
    }
  }, []);

  const clearAudioStallTimer = useCallback(() => {
    if (audioStallTimerRef.current) {
      clearTimeout(audioStallTimerRef.current);
      audioStallTimerRef.current = null;
    }
  }, []);

  const scheduleAudioStallGuard = useCallback(
    (seq: number) => {
      clearAudioStallTimer();
      audioStallTimerRef.current = setTimeout(() => {
        if (playRequestSeqRef.current !== seq) return;
        const el = audioRef.current;
        if (!el || embedConfigRef.current?.kind !== 'audio') return;
        if (!el.paused && el.readyState >= 2) {
          setIsBuffering(false);
          return;
        }
        setIsBuffering(false);
        setIsPlaying(false);
        const msg = '音频流缓冲超时或网络受限，请重试或切换音源';
        setPlaybackError(msg);
        toast.error(msg);
      }, 12000);
    },
    [clearAudioStallTimer]
  );

  const startDirectAudioPlayback = useCallback(
    (src: string, seq: number, resetPosition: boolean) => {
      const el = audioRef.current;
      if (!el) {
        pendingAudioSrcRef.current = src;
        return;
      }
      pendingAudioSrcRef.current = null;
      clearEmbedTimers();
      isSwitchingTrackRef.current = true;

      try {
        const currentAttr = el.getAttribute('src') || '';
        const needsReload = currentAttr !== src || Boolean(el.error) || el.networkState === 3;
        if (needsReload) {
          try {
            el.pause();
          } catch {
            // ignore
          }
          el.src = src;
          el.load();
        }
        if (resetPosition) {
          try {
            el.currentTime = 0;
          } catch {
            // ignore before metadata
          }
        }
      } finally {
        isSwitchingTrackRef.current = false;
      }

      setIsBuffering(true);
      setPlaybackError(null);
      scheduleAudioStallGuard(seq);

      try {
        const playResult = el.play();
        if (playResult && typeof playResult.then === 'function') {
          void playResult
            .then(() => {
              if (playRequestSeqRef.current !== seq) return;
              clearAudioStallTimer();
              setIsPlaying(true);
              setIsBuffering(false);
              setPlaybackError(null);
            })
            .catch((err: unknown) => {
              if (playRequestSeqRef.current !== seq) return;
              clearAudioStallTimer();
              const { kind, userMessage } = classifyPlayRejection(err);
              if (kind === 'aborted') {
                setIsBuffering(false);
                return;
              }
              setIsPlaying(false);
              setIsBuffering(false);
              if (userMessage) {
                setPlaybackError(userMessage);
                toast.error(userMessage);
              }
            });
        } else {
          clearAudioStallTimer();
          setIsPlaying(!el.paused);
          setIsBuffering(false);
        }
      } catch (err) {
        if (playRequestSeqRef.current !== seq) return;
        clearAudioStallTimer();
        const { kind, userMessage } = classifyPlayRejection(err);
        setIsPlaying(false);
        setIsBuffering(false);
        if (kind !== 'aborted' && userMessage) {
          setPlaybackError(userMessage);
          toast.error(userMessage);
        }
      }
    },
    [clearAudioStallTimer, clearEmbedTimers, scheduleAudioStallGuard]
  );

  // Fallback flush if audioRef was not yet attached during initial synchronous call
  useEffect(() => {
    const pendingSrc = pendingAudioSrcRef.current;
    if (pendingSrc && audioRef.current) {
      startDirectAudioPlayback(pendingSrc, playRequestSeqRef.current, true);
    }
  }, [currentTrack, startDirectAudioPlayback]);

  const scheduleIframeGuards = useCallback(
    (seq: number, platform: MusicPlatform) => {
      clearEmbedTimers();
      iframeLoadTimeoutRef.current = setTimeout(() => {
        if (playRequestSeqRef.current !== seq) return;
        setIsBuffering(false);
        if (platform === 'youtube') {
          setIsPlaying(false);
          const msg = 'YouTube 播放器加载超时，请点击「在原平台打开」或重试';
          setPlaybackError(msg);
          toast.error(msg);
        } else {
          setPlaybackError('播放器加载较慢，可点击「画面」查看或「在原平台打开」');
        }
      }, 10000);
    },
    [clearEmbedTimers]
  );

  const scheduleYouTubeAutoplayCheck = useCallback(
    (seq: number, delayMs = 5200) => {
      const runCheck = (targetSeq: number, currentDelay: number) => {
        if (youtubePlayConfirmTimerRef.current) {
          clearTimeout(youtubePlayConfirmTimerRef.current);
        }
        youtubePlayConfirmTimerRef.current = setTimeout(() => {
          if (playRequestSeqRef.current !== targetSeq || !isPlayingRef.current) return;
          const track = currentTrackRef.current;
          if (!track || track.platform !== 'youtube') return;
          if (hasConfirmedRemotePlayRef.current || lastRemoteTickAtRef.current > 0) return;

          // 若播放器处于缓冲状态 (playerState === 3)，先延长等待，避免网速较慢时误判为自动播放拦截
          if (
            shouldExtendYouTubeAutoplayGrace(lastYtPlayerStateRef.current) &&
            ytAutoplayGraceExtCountRef.current < 2
          ) {
            ytAutoplayGraceExtCountRef.current += 1;
            postYouTubeCommand('playVideo');
            runCheck(targetSeq, 4000);
            return;
          }

          explicitPauseRequestedRef.current = true;
          setIsPlaying(false);
          setIsBuffering(false);
          setIsLyricsOpen(true);
          setIsVideoOpen(true);
          const msg = '需点击上方画面中的播放按钮以继续播放';
          setPlaybackError(msg);
          toast(msg, { icon: '▶️', duration: 4000 });
        }, currentDelay);
      };

      runCheck(seq, delayMs);
    },
    [postYouTubeCommand]
  );

  const notifyIframeLoaded = useCallback(() => {
    if (iframeLoadTimeoutRef.current) {
      clearTimeout(iframeLoadTimeoutRef.current);
      iframeLoadTimeoutRef.current = null;
    }

    const track = currentTrackRef.current;
    const cfg = embedConfigRef.current;
    if (!track || !cfg || cfg.kind !== 'iframe') {
      setIsBuffering(false);
      return;
    }

    // 所有 iframe 平台加载完成后都要解除缓冲状态，防止 Bilibili / 网易云 / Spotify 永远转圈
    setIsBuffering(false);

    if (track.platform !== 'youtube') {
      hasConfirmedRemotePlayRef.current = true;
      setHasConfirmedRemotePlay(true);
      return;
    }

    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const seq = playRequestSeqRef.current;
    iframeDomLoadedRef.current = true;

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
        if (playRequestSeqRef.current !== seq) return;
        postYouTubeCommand('addEventListener', ['onReady']);
        postYouTubeCommand('addEventListener', ['onStateChange']);
        postYouTubeCommand('addEventListener', ['onError']);
        if (isPlayingRef.current) {
          postYouTubeCommand('playVideo');
          scheduleYouTubeAutoplayCheck(seq, 5200);
        }
      }, 180);
    } catch {
      ytHandshakeReadyRef.current = false;
    }
  }, [postYouTubeCommand, scheduleYouTubeAutoplayCheck]);

  const reportTimeAndDuration = useCallback(
    (time?: number, dur?: number, playing?: boolean) => {
      const track = currentTrackRef.current;
      const isInitialUnstartedZeroTick =
        track?.platform === 'youtube' &&
        playing === undefined &&
        !hasConfirmedRemotePlayRef.current &&
        (time === undefined || time <= 0);

      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
        setDuration(dur);
      }

      if (isInitialUnstartedZeroTick) {
        return;
      }

      if (playing === true || (typeof time === 'number' && time > 0)) {
        lastRemoteTickAtRef.current = Date.now();
        hasConfirmedRemotePlayRef.current = true;
        setHasConfirmedRemotePlay(true);
        if (youtubePlayConfirmTimerRef.current) {
          clearTimeout(youtubePlayConfirmTimerRef.current);
          youtubePlayConfirmTimerRef.current = null;
        }
      }

      if (typeof time === 'number' && Number.isFinite(time) && time >= 0) {
        const playingNow = typeof playing === 'boolean' ? playing : isPlayingRef.current;
        const durNow =
          typeof dur === 'number' && Number.isFinite(dur) && dur > 0 ? dur : duration;
        const smoothed = smoothPlaybackTimeTick({
          previousTime: currentTimeRef.current,
          incomingTime: time,
          isPlaying: playingNow,
          duration: durNow,
        });
        currentTimeRef.current = smoothed;
        setCurrentTime(smoothed);
        playbackAnchorRef.current = {
          trackKey: activeTrackKeyRef.current || '',
          baseTime: smoothed,
          anchorAtMs: Date.now(),
        };
        if (
          playingNow &&
          !isMutedRef.current &&
          fadeSecondsRef.current > 0 &&
          fadeTimerRef.current === null &&
          !pauseFadeInFlightRef.current &&
          durNow > fadeSecondsRef.current + 1 &&
          (track?.platform === 'youtube' || embedConfigRef.current?.kind === 'audio')
        ) {
          const remaining = durNow - smoothed;
          if (remaining <= fadeSecondsRef.current && remaining >= 0) {
            applyVolumeToActiveOutputs(
              volumeRef.current * computeFadeOutMultiplier(remaining, fadeSecondsRef.current),
              false
            );
          }
        }
      }
      if (typeof playing === 'boolean') {
        setIsPlaying(playing);
        setIsBuffering(false);
        if (playing) {
          setPlaybackError(null);
        }
      }
    },
    [applyVolumeToActiveOutputs, duration]
  );

  const reportBuffering = useCallback((buffering: boolean) => {
    setIsBuffering(buffering);
  }, []);

  const reportPlaybackError = useCallback(
    (message?: string) => {
      clearEmbedTimers();
      setIsBuffering(false);
      setIsPlaying(false);
      hasConfirmedRemotePlayRef.current = false;
      setHasConfirmedRemotePlay(false);
      const finalMsg = message || '该音源暂无法加载，请切换音源或在原平台打开';
      setPlaybackError(finalMsg);
      toast.error(finalMsg);
    },
    [clearEmbedTimers]
  );

  const setPlaybackPlayingRef = useRef<(playing: boolean) => void>(() => {});
  const seekToRef = useRef<(seconds: number) => void>(() => {});
  const stopAndCloseRef = useRef<() => void>(() => {});
  const playNextRef = useRef<() => void>(() => {});
  const playPreviousRef = useRef<() => void>(() => {});

  const mediaControlRef = useRef({
    setPlaybackPlaying: (playing: boolean) => setPlaybackPlayingRef.current(playing),
    seekTo: (seconds: number) => seekToRef.current(seconds),
    stopAndClose: () => stopAndCloseRef.current(),
    playNext: () => playNextRef.current(),
    playPrevious: () => playPreviousRef.current(),
  });

  // Listen to YouTube IFrame API messages globally
  useEffect(() => {
    if (!currentTrack || currentTrack.platform !== 'youtube') return;

    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedPostMessageOrigin(event.origin, ['youtube.com', 'youtube-nocookie.com'])) {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!data || typeof data !== 'object') return;

        if (data.event === 'onError') {
          ytFatalErrorRef.current = true;
          const code = typeof data.info === 'number' ? data.info : undefined;
          reportPlaybackError(describeYouTubeErrorCode(code));
          return;
        }

        if (data.event === 'onReady' || data.event === 'initialDelivery') {
          ytHandshakeReadyRef.current = true;
          ytFatalErrorRef.current = false;
          postYouTubeCommand('addEventListener', ['onStateChange']);
          postYouTubeCommand('addEventListener', ['onError']);
          const info = data.info && typeof data.info === 'object' ? data.info : null;
          if (info && typeof info.duration === 'number' && info.duration > 0) {
            reportTimeAndDuration(undefined, info.duration, undefined);
          }
          if (info && typeof info.playerState === 'number') {
            lastYtPlayerStateRef.current = info.playerState;
          }
          if (isMutedRef.current) {
            postYouTubeCommand('mute');
          } else {
            postYouTubeCommand('unMute');
            postYouTubeCommand('setVolume', [Math.round(clampVolume(volumeRef.current) * 100)]);
          }
          if (isPlayingRef.current && !hasConfirmedRemotePlayRef.current) {
            postYouTubeCommand('playVideo');
          }
          if (data.event === 'onReady') {
            return;
          }
        }

        if (data.event === 'infoDelivery' && data.info) {
          ytHandshakeReadyRef.current = true;
          const info = data.info;
          const timeVal = typeof info.currentTime === 'number' ? info.currentTime : undefined;
          const durVal = typeof info.duration === 'number' ? info.duration : undefined;
          const stateVal = typeof info.playerState === 'number' ? info.playerState : undefined;
          if (typeof stateVal === 'number') {
            lastYtPlayerStateRef.current = stateVal;
            if (stateVal === 3) {
              setIsBuffering(true);
            } else if (stateVal === 5 && isPlayingRef.current && !hasConfirmedRemotePlayRef.current) {
              postYouTubeCommand('playVideo');
            }
          }
          if (stateVal === 1) {
            explicitPauseRequestedRef.current = false;
            if (youtubePlayConfirmTimerRef.current) {
              clearTimeout(youtubePlayConfirmTimerRef.current);
              youtubePlayConfirmTimerRef.current = null;
            }
          } else if (stateVal === 0) {
            if (typeof durVal === 'number' && Number.isFinite(durVal) && durVal > 0) {
              durationRef.current = durVal;
              setDuration(durVal);
            }
            const token = `${activeTrackKeyRef.current || ''}:${playRequestSeqRef.current}`;
            if (lastAutoAdvanceTokenRef.current !== token && !isSwitchingTrackRef.current) {
              lastAutoAdvanceTokenRef.current = token;
              if (durationRef.current > 0) {
                currentTimeRef.current = durationRef.current;
                setCurrentTime(durationRef.current);
              }
              setIsBuffering(false);
              if (trackQueueRef.current.length > 1) {
                explicitPauseRequestedRef.current = false;
                window.setTimeout(() => {
                  mediaControlRef.current.playNext();
                }, 0);
              } else {
                explicitPauseRequestedRef.current = true;
                setIsPlaying(false);
              }
            }
            return;
          } else if (
            stateVal === 2 &&
            (!isCapacitorNative() || Date.now() - lastBackgroundTransitionAtRef.current >= 2500)
          ) {
            explicitPauseRequestedRef.current = true;
          }
          reportTimeAndDuration(
            timeVal,
            durVal,
            stateVal === 1 ? true : stateVal === 2 ? false : undefined
          );
          return;
        }

        if (data.event === 'onStateChange') {
          ytHandshakeReadyRef.current = true;
          const state = data.info;
          if (typeof state === 'number') {
            lastYtPlayerStateRef.current = state;
          }
          if (state === 1) {
            ytFatalErrorRef.current = false;
            explicitPauseRequestedRef.current = false;
            if (youtubePlayConfirmTimerRef.current) {
              clearTimeout(youtubePlayConfirmTimerRef.current);
              youtubePlayConfirmTimerRef.current = null;
            }
            lastRemoteTickAtRef.current = Date.now();
            playbackAnchorRef.current = {
              trackKey: activeTrackKeyRef.current || '',
              baseTime: currentTimeRef.current,
              anchorAtMs: Date.now(),
            };
            hasConfirmedRemotePlayRef.current = true;
            setHasConfirmedRemotePlay(true);
            setIsPlaying(true);
            setIsBuffering(false);
            setPlaybackError(null);
          } else if (state === 2) {
            if (
              !isCapacitorNative() ||
              Date.now() - lastBackgroundTransitionAtRef.current >= 2500
            ) {
              explicitPauseRequestedRef.current = true;
            }
            setIsPlaying(false);
            setIsBuffering(false);
          } else if (state === 0) {
            const token = `${activeTrackKeyRef.current || ''}:${playRequestSeqRef.current}`;
            if (lastAutoAdvanceTokenRef.current !== token && !isSwitchingTrackRef.current) {
              lastAutoAdvanceTokenRef.current = token;
              if (durationRef.current > 0) {
                currentTimeRef.current = durationRef.current;
                setCurrentTime(durationRef.current);
              }
              setIsBuffering(false);
              if (trackQueueRef.current.length > 1) {
                explicitPauseRequestedRef.current = false;
                window.setTimeout(() => {
                  mediaControlRef.current.playNext();
                }, 0);
              } else {
                explicitPauseRequestedRef.current = true;
                setIsPlaying(false);
              }
            }
          } else if (state === 3) {
            setIsBuffering(true);
          } else if (state === 5 && isPlayingRef.current && !hasConfirmedRemotePlayRef.current) {
            postYouTubeCommand('playVideo');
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
  }, [currentTrack, postYouTubeCommand, reportPlaybackError, reportTimeAndDuration]);

  const setPlaybackPlaying = useCallback(
    (nextPlaying: boolean) => {
      const track = currentTrackRef.current;
      if (!track) return;
      const cfg = embedConfigRef.current;
      if (!cfg) return;

      if (cfg.kind === 'external') {
        explicitPauseRequestedRef.current = true;
        setIsPlaying(false);
        setIsBuffering(false);
        openLink(track.videoUrl);
        return;
      }

      explicitPauseRequestedRef.current = !nextPlaying;
      playbackAnchorRef.current = {
        trackKey: activeTrackKeyRef.current || '',
        baseTime: currentTimeRef.current,
        anchorAtMs: Date.now(),
      };
      if (nextPlaying && lastAutoAdvanceTokenRef.current) {
        lastAutoAdvanceTokenRef.current = '';
      }

      if (cfg.kind === 'audio') {
        if (isUsingNativeAudioRef.current) {
          setPlaybackError(null);
          if (nextPlaying) {
            setIsPlaying(true);
            void nativeMediaService.setNativePlaying(true);
          } else {
            setIsPlaying(false);
            setIsBuffering(false);
            void nativeMediaService.setNativePlaying(false);
          }
          return;
        }
        if (nextPlaying) {
          const seq = ++playRequestSeqRef.current;
          const fadeSec = fadeSecondsRef.current;
          startDirectAudioPlayback(cfg.src, seq, Boolean(audioRef.current?.ended));
          if (fadeSec > 0 && !isMutedRef.current) {
            runVolumeFade(0, volumeRef.current, fadeSec);
          }
          return;
        }
        playRequestSeqRef.current += 1;
        const fadeSec = fadeSecondsRef.current;
        if (audioRef.current && !audioRef.current.paused && fadeSec > 0 && !isMutedRef.current) {
          pauseFadeInFlightRef.current = true;
          runVolumeFade(fadeActiveVolRef.current, 0, fadeSec, () => {
            audioRef.current?.pause();
            applyVolumeToActiveOutputs(volumeRef.current, isMutedRef.current);
          });
        } else {
          cancelVolumeFade();
          if (audioRef.current) {
            audioRef.current.pause();
          }
        }
        setIsPlaying(false);
        setIsBuffering(false);
        return;
      }

      if (track.platform === 'youtube') {
        if (nextPlaying) {
          const seq = ++playRequestSeqRef.current;
          setPlaybackError(null);
          setIsPlaying(true);
          ytAutoplayGraceExtCountRef.current = 0;
          const retryMode = resolveYouTubeRetryStrategy({
            hasHandshake: ytHandshakeReadyRef.current || iframeDomLoadedRef.current,
            hasFatalError: ytFatalErrorRef.current,
          });
          if (retryMode === 'reload') {
            setIsBuffering(true);
            hasConfirmedRemotePlayRef.current = false;
            setHasConfirmedRemotePlay(false);
            ytHandshakeReadyRef.current = false;
            iframeDomLoadedRef.current = false;
            ytFatalErrorRef.current = false;
            setIframeReloadNonce((n) => n + 1);
            scheduleIframeGuards(seq, 'youtube');
          } else {
            lastRemoteTickAtRef.current = 0;
            hasConfirmedRemotePlayRef.current = false;
            setHasConfirmedRemotePlay(false);
            postYouTubeCommand('playVideo');
            if (fadeSecondsRef.current > 0 && !isMutedRef.current) {
              runVolumeFade(0, volumeRef.current, fadeSecondsRef.current);
            }
            scheduleYouTubeAutoplayCheck(seq, 3800);
          }
          return;
        }
        clearEmbedTimers();
        const fadeSec = fadeSecondsRef.current;
        if (fadeSec > 0 && !isMutedRef.current) {
          pauseFadeInFlightRef.current = true;
          runVolumeFade(fadeActiveVolRef.current, 0, fadeSec, () => {
            postYouTubeCommand('pauseVideo');
            applyVolumeToActiveOutputs(volumeRef.current, isMutedRef.current);
          });
        } else {
          cancelVolumeFade();
          postYouTubeCommand('pauseVideo');
        }
        setIsPlaying(false);
        setIsBuffering(false);
        return;
      }

      // Bilibili / NetEase / Spotify / SoundCloud iframe:
      // 播放时挂载 src 自动播放；暂停时切空以真正停止声音，再次播放时恢复 src
      if (nextPlaying) {
        const seq = ++playRequestSeqRef.current;
        setPlaybackError(null);
        setIsPlaying(true);
        setIsBuffering(true);
        hasConfirmedRemotePlayRef.current = true;
        setHasConfirmedRemotePlay(true);
        scheduleIframeGuards(seq, track.platform);
      } else {
        clearEmbedTimers();
        setIsPlaying(false);
        setIsBuffering(false);
      }
    },
    [
      applyVolumeToActiveOutputs,
      cancelVolumeFade,
      clearEmbedTimers,
      postYouTubeCommand,
      runVolumeFade,
      scheduleIframeGuards,
      scheduleYouTubeAutoplayCheck,
      startDirectAudioPlayback,
    ]
  );

  const togglePlayPause = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track) return;
    const cfg = embedConfigRef.current;
    if (!cfg) return;

    const intent = resolveToggleIntent({
      embedKind: cfg.kind,
      isPlayingState: isPlayingRef.current,
      audioPaused: isUsingNativeAudioRef.current ? undefined : audioRef.current?.paused,
      audioEnded: isUsingNativeAudioRef.current ? undefined : audioRef.current?.ended,
    });

    if (intent === 'external') {
      setIsPlaying(false);
      setIsBuffering(false);
      toast('该平台需在原平台播放，已为您打开链接', { icon: '🔗' });
      openLink(track.videoUrl);
      return;
    }

    setPlaybackPlaying(intent === 'play');
  }, [setPlaybackPlaying]);

  const seekTo = useCallback(
    (seconds: number) => {
      const track = currentTrackRef.current;
      const cfg = embedConfigRef.current;
      if (!track || !cfg) return;
      const clamped = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      playbackAnchorRef.current = {
        trackKey: activeTrackKeyRef.current || '',
        baseTime: clamped,
        anchorAtMs: Date.now(),
      };
      if (duration > 0 && clamped < duration - 2) {
        lastAutoAdvanceTokenRef.current = '';
      }

      if (cfg.kind === 'audio') {
        if (isUsingNativeAudioRef.current) {
          void nativeMediaService.seekNativeTo(clamped);
          return;
        }
        if (audioRef.current) {
          audioRef.current.currentTime = clamped;
          return;
        }
      }
      if (track.platform === 'youtube') {
        postYouTubeCommand('seekTo', [clamped, true]);
      }
    },
    [duration, postYouTubeCommand]
  );

  const stopAndClose = useCallback(() => {
    playRequestSeqRef.current += 1;
    nativeSessionSeqRef.current += 1;
    lastPlayStartedAtRef.current = 0;
    clearEmbedTimers();
    isUsingNativeAudioRef.current = false;
    explicitPauseRequestedRef.current = true;
    wasNativeSessionPlayingRef.current = false;
    lastNativeSyncedSigRef.current = '';
    resetAudioElement();
    if (activeNativeSessionStartedRef.current) {
      activeNativeSessionStartedRef.current = false;
      void nativeMediaService.stopForegroundPlayback();
    }
    activeTrackKeyRef.current = null;
    hasConfirmedRemotePlayRef.current = false;
    ytHandshakeReadyRef.current = false;
    iframeDomLoadedRef.current = false;
    ytFatalErrorRef.current = false;
    lastYtPlayerStateRef.current = null;
    ytAutoplayGraceExtCountRef.current = 0;
    setHasConfirmedRemotePlay(false);
    setTrackQueue([]);
    setCurrentQueueIndex(-1);
    setCurrentTrack(null);
    setOrigin(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setIsLyricsOpen(false);
    setIsVideoOpen(false);
    setMinimized(false);
    setWebPipPreviewActive(false);
    setNativePipActive(false);
    setPlaybackError(null);
    setLyricsState(INITIAL_LYRICS_STATE);
  }, [clearEmbedTimers, resetAudioElement]);

  // 维护模式开启时立即停止全局播放器（避免后台音轨残留或与维护页冲突）
  useEffect(() => {
    const handleMaintenanceActivated = () => {
      stopAndClose();
    };
    window.addEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    return () => {
      window.removeEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    };
  }, [stopAndClose]);

  const setPipTierPreference = useCallback((pref: PipTierPreference) => {
    setPipTierPreferenceState(pref);
    persistPipTierPreference(pref);
  }, []);

  const cyclePipTierPreference = useCallback(() => {
    setPipTierPreferenceState((prev) => {
      const next = rotatePipTierPreference(prev);
      persistPipTierPreference(next);
      return next;
    });
  }, []);

  const isNativePlatform = isCapacitorNative();
  const webPipDebugEnabled = useMemo(
    () =>
      isWebPipDebugEnabled(
        location.search,
        import.meta.env.VITE_ENABLE_WEB_PIP_PREVIEW as string | boolean | undefined
      ),
    [location.search]
  );

  const { pipSupported, canUseNativePip, canUseWebPipPreview } = useMemo(
    () =>
      resolvePipCapability({
        isNativePlatform,
        nativePluginSupported: nativePipSupported,
        webDebugEnabled: webPipDebugEnabled,
      }),
    [isNativePlatform, nativePipSupported, webPipDebugEnabled]
  );

  useEffect(() => {
    if (!isNativePlatform) {
      return;
    }
    let cancelled = false;
    void nativeMediaService
      .getPipCapability()
      .then(({ pipSupported: supported, inPictureInPicture }) => {
        if (cancelled) return;
        setNativePipSupported(supported);
        if (inPictureInPicture) {
          setNativePipActive(true);
          setMinimized(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isNativePlatform]);

  const effectiveWebPipPreviewActive = canUseWebPipPreview && webPipPreviewActive;

  const enterPipMode = useCallback(async () => {
    if (!currentTrackRef.current) return;
    if (isCapacitorNative()) {
      if (!canUseNativePip) return;
      const res = await nativeMediaService.enterPictureInPicture();
      setNativePipSupported(res.supported);
      if (res.entered) {
        setNativePipActive(true);
        setMinimized(false);
      }
      return;
    }
    if (!canUseWebPipPreview) return;
    setWebPipPreviewActive(true);
    setMinimized(false);
  }, [canUseNativePip, canUseWebPipPreview]);

  const exitPipMode = useCallback(() => {
    setWebPipPreviewActive(false);
    if (!isCapacitorNative()) {
      setNativePipActive(false);
    }
  }, []);

  const isPipMode = nativePipActive || (canUseWebPipPreview && webPipPreviewActive);
  const isNativePip = nativePipActive;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('omnige:pip-active-change', { detail: { active: isPipMode } })
    );
  }, [isPipMode]);

  useEffect(() => {
    if (!isCapacitorNative()) return;
    return nativeMediaService.subscribePipModeChange((inPip) => {
      setNativePipActive(inPip);
      if (inPip) {
        setMinimized(false);
      }
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleCustomPip = (event: Event) => {
      if (!canUseWebPipPreview) return;
      const detail = (event as CustomEvent<{ active?: boolean }>).detail;
      if (typeof detail?.active === 'boolean') {
        setWebPipPreviewActive(detail.active);
        if (detail.active) {
          setMinimized(false);
        }
      } else {
        setWebPipPreviewActive((v) => !v);
      }
    };
    window.addEventListener('omnige:pip-mode', handleCustomPip);
    return () => window.removeEventListener('omnige:pip-mode', handleCustomPip);
  }, [canUseWebPipPreview]);

  const enqueueTracks = useCallback((tracks: GlobalMusicTrack[]) => {
    if (!Array.isArray(tracks) || tracks.length === 0) return;
    setTrackQueue((prev) => {
      let nextQueue = [...prev];
      for (const raw of tracks) {
        if (!raw || !raw.videoUrl) continue;
        const canonicalUrl = normalizeCanonicalVideoUrl(raw.videoUrl, raw.platform);
        const normalized: GlobalMusicTrack = {
          ...raw,
          videoUrl: canonicalUrl || raw.videoUrl,
        };
        nextQueue = upsertTrackIntoQueue<GlobalMusicTrack>(nextQueue, normalized, buildTrackKey).queue;
      }
      return nextQueue;
    });
  }, []);



  // 1. 同步浏览器 / WebView MediaSession：
  // 在 Capacitor Android 原生端统一由 MediaPlaybackForegroundService(OmniGeMediaSession) 独占系统媒体会话，
  // 防止 WebView 主页面写入 navigator.mediaSession 与原生会话在同一包名下竞争导致 Android 14 控制中心显示“未在播放”。
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const useBrowserSession = shouldUseBrowserMediaSession({
      isNative: isCapacitorNative(),
      hasActiveTrack: Boolean(currentTrack),
    });
    if (!currentTrack || !useBrowserSession) {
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
          : [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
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
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        mediaControlRef.current.playNext();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        mediaControlRef.current.playPrevious();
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
        navigator.mediaSession.setActionHandler('nexttrack', null);
        navigator.mediaSession.setActionHandler('previoustrack', null);
        navigator.mediaSession.setActionHandler('seekto', null);
        navigator.mediaSession.setActionHandler('seekbackward', null);
        navigator.mediaSession.setActionHandler('seekforward', null);
      } catch {
        // ignore
      }
    };
  }, [
    currentTrack,
    isPlaying,
    lyricsState.normalizedArtist,
    lyricsState.normalizedTitle,
  ]);

  // 2. 节流同步 MediaSession 与原生前台服务进度条（非原生音频引擎模式才需要 JS 定时回传进度）
  useEffect(() => {
    if (!currentTrack || !isPlaying || embedConfig?.kind === 'external') return;
    const now = Date.now();
    if (!isCapacitorNative() && now - lastPositionSyncAtRef.current >= 950) {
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
    }

    if (
      isCapacitorNative() &&
      !isUsingNativeAudioRef.current &&
      (duration > 0 || currentTime > 0) &&
      now - lastNativePositionSyncAtRef.current >= 3000
    ) {
      lastNativePositionSyncAtRef.current = now;
      void nativeMediaService.syncNativePosition({
        currentTime,
        duration,
        sessionId: nativeSessionSeqRef.current,
      });
    }
  }, [currentTrack, currentTime, duration, embedConfig?.kind, isPlaying]);

  // 3. Capacitor Android 前台保活服务 (mediaPlayback) 元数据/状态同步 + 锁屏/通知栏双向控制与进度回传
  useEffect(() => {
    if (!isCapacitorNative()) return;
    if (!currentTrack || embedConfig?.kind === 'external') {
      wasNativeSessionPlayingRef.current = false;
      lastNativeSyncedSigRef.current = '';
      if (activeNativeSessionStartedRef.current) {
        activeNativeSessionStartedRef.current = false;
        void nativeMediaService.stopForegroundPlayback();
      }
      return;
    }

    const effectiveNativePlaying = resolveEffectiveNativePlayingState({
      isPlaying,
      isBuffering,
      isEmbed: embedConfig?.kind === 'iframe',
      explicitUserPause: explicitPauseRequestedRef.current,
      nowMs: Date.now(),
      lastBackgroundTransitionAtMs: lastBackgroundTransitionAtRef.current,
      lastPlayStartedAtMs: lastPlayStartedAtRef.current,
      wasPreviouslyPlaying: wasNativeSessionPlayingRef.current,
    });
    wasNativeSessionPlayingRef.current = effectiveNativePlaying;

    // 暂停态也保留锁屏通知卡片（更新为 isPlaying: false），仅在停止/关闭或外链时彻底移除
    syncNativePlaybackDeduped({
      title: lyricsState.normalizedTitle || currentTrack.title,
      artist: lyricsState.normalizedArtist || currentTrack.artist,
      album: currentTrack.channelName || '万物阁音乐',
      coverUrl: currentTrack.coverUrl,
      isPlaying: effectiveNativePlaying,
      duration,
      currentTime: currentTimeRef.current,
      audioUrl: isUsingNativeAudioRef.current ? embedConfig?.src || '' : '',
      useNativeAudio: isUsingNativeAudioRef.current,
      forceReloadAudio: false,
      sessionId: nativeSessionSeqRef.current,
    });
  }, [
    currentTrack,
    duration,
    embedConfig?.kind,
    embedConfig?.src,
    isBuffering,
    isPlaying,
    lyricsState.normalizedArtist,
    lyricsState.normalizedTitle,
    syncNativePlaybackDeduped,
  ]);

  useEffect(() => {
    if (!isCapacitorNative()) return;
    const unsubActions = nativeMediaService.subscribeNativeMediaActions((event) => {
      const accepted = shouldAcceptNativeMediaAction({
        action: event.action,
        eventSessionId: event.sessionId,
        activeSessionId: nativeSessionSeqRef.current,
        hasActiveTrack: Boolean(currentTrackRef.current),
        hasNativeSession: activeNativeSessionStartedRef.current,
        nowMs: Date.now(),
        lastPlayStartedAtMs: lastPlayStartedAtRef.current,
      });
      if (!accepted) {
        return;
      }

      switch (event.action) {
        case 'play':
          if (isUsingNativeAudioRef.current) {
            setIsPlaying(true);
            setIsBuffering(false);
            setPlaybackError(null);
          } else {
            mediaControlRef.current.setPlaybackPlaying(true);
          }
          break;
        case 'pause':
          if (isUsingNativeAudioRef.current) {
            setIsPlaying(false);
            setIsBuffering(false);
          } else {
            mediaControlRef.current.setPlaybackPlaying(false);
          }
          break;
        case 'stop':
          mediaControlRef.current.stopAndClose();
          break;
        case 'nexttrack':
          mediaControlRef.current.playNext();
          break;
        case 'previoustrack':
          mediaControlRef.current.playPrevious();
          break;
        case 'seekto':
          if (typeof event.seekTime === 'number') {
            if (isUsingNativeAudioRef.current) {
              setCurrentTime(event.seekTime);
            } else {
              mediaControlRef.current.seekTo(event.seekTime);
            }
          }
          break;
        case 'seekbackward':
          mediaControlRef.current.seekTo(Math.max(0, currentTimeRef.current - 10));
          break;
        case 'seekforward':
          mediaControlRef.current.seekTo(currentTimeRef.current + 10);
          break;
        case 'ended': {
          const token = `${activeTrackKeyRef.current || ''}:${playRequestSeqRef.current}`;
          if (lastAutoAdvanceTokenRef.current !== token && !isSwitchingTrackRef.current) {
            lastAutoAdvanceTokenRef.current = token;
            setIsBuffering(false);
            if (durationRef.current > 0) {
              currentTimeRef.current = durationRef.current;
              setCurrentTime(durationRef.current);
            }
            if (trackQueueRef.current.length > 1) {
              explicitPauseRequestedRef.current = false;
              window.setTimeout(() => {
                mediaControlRef.current.playNext();
              }, 0);
            } else {
              explicitPauseRequestedRef.current = true;
              setIsPlaying(false);
            }
          }
          break;
        }
        default:
          break;
      }
    });

    const unsubPlaybackState = nativeMediaService.subscribeNativePlaybackState((state) => {
      if (!isUsingNativeAudioRef.current) return;
      if (
        !shouldAcceptNativePlaybackState({
          eventSessionId: state.sessionId,
          activeSessionId: nativeSessionSeqRef.current,
          hasActiveTrack: Boolean(currentTrackRef.current),
        })
      ) {
        return;
      }
      const track = currentTrackRef.current;
      const cfg = embedConfigRef.current;
      if (!track || !cfg || cfg.kind !== 'audio') return;
      if (state.audioUrl) {
        const eventUrl = state.audioUrl.trim().replace(/^\/\//, 'https://');
        const activeUrl = cfg.src.trim().replace(/^\/\//, 'https://');
        if (eventUrl !== activeUrl) return;
      }

      if (state.error) {
        isUsingNativeAudioRef.current = false;
        lastNativeSyncedSigRef.current = '';
        const seq = ++playRequestSeqRef.current;
        startDirectAudioPlayback(cfg.src, seq, false);
        return;
      }

      setIsPlaying(state.isPlaying);
      setIsBuffering(state.isBuffering);
      if (state.isPlaying) {
        setPlaybackError(null);
      }
      if (Number.isFinite(state.duration) && state.duration > 0) {
        setDuration(state.duration);
      }
      if (Number.isFinite(state.currentTime) && state.currentTime >= 0) {
        setCurrentTime(state.currentTime);
      }
    });

    return () => {
      unsubActions();
      unsubPlaybackState();
      if (activeNativeSessionStartedRef.current) {
        activeNativeSessionStartedRef.current = false;
        void nativeMediaService.stopForegroundPlayback();
      }
    };
  }, [startDirectAudioPlayback]);

  // 4. Capacitor App 生命周期与可见性保活：配合原生前台服务与画中画保持播放衔接
  useEffect(() => {
    if (!isCapacitorNative()) return;

    const handleBackgroundTransition = (isActive: boolean) => {
      const track = currentTrackRef.current;
      if (!track) return;

      if (!isActive) {
        lastBackgroundTransitionAtRef.current = Date.now();
        if (!isPlayingRef.current || embedConfigRef.current?.kind === 'external') return;

        if (!activeNativeSessionStartedRef.current) {
          syncNativePlaybackDeduped({
            title: lyricsStateRef.current.normalizedTitle || track.title,
            artist: lyricsStateRef.current.normalizedArtist || track.artist,
            album: track.channelName || '万物阁音乐',
            coverUrl: track.coverUrl,
            isPlaying: true,
            duration: durationRef.current,
            currentTime: currentTimeRef.current,
            audioUrl: isUsingNativeAudioRef.current ? embedConfigRef.current?.src || '' : '',
            useNativeAudio: isUsingNativeAudioRef.current,
            forceReloadAudio: false,
            sessionId: nativeSessionSeqRef.current,
          });
        }

        if (track.platform === 'audio' && !isUsingNativeAudioRef.current) {
          if (audioRef.current && audioRef.current.paused) {
            void audioRef.current.play().catch(() => {});
          }
        }
        return;
      }

      // 回到前台时校准真实音频状态，避免锁屏/系统挂起导致按钮与真实声音不同步
      if (
        embedConfigRef.current?.kind === 'audio' &&
        !isUsingNativeAudioRef.current &&
        audioRef.current &&
        !isSwitchingTrackRef.current &&
        audioRef.current.readyState >= 1
      ) {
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
  }, [syncNativePlaybackDeduped]);

  // 桌面/Web 后台节流兜底：基于权威时间轴锚点判定曲目是否自然播完并自动推进下一首（不与主动暂停混淆）
  useEffect(() => {
    if (typeof window === 'undefined' || !currentTrack) return undefined;

    const checkBackgroundAutoAdvance = (syncTimeIfVisible: boolean) => {
      const track = currentTrackRef.current;
      if (!track || isSwitchingTrackRef.current) return;
      const token = `${activeTrackKeyRef.current || ''}:${playRequestSeqRef.current}`;
      const durNow =
        embedConfigRef.current?.kind === 'audio' &&
        audioRef.current &&
        Number.isFinite(audioRef.current.duration) &&
        audioRef.current.duration > 0
          ? audioRef.current.duration
          : durationRef.current;

      // 优先捕捉直链 audio 已自然结束但因后台节流未及时切歌的情况
      if (
        embedConfigRef.current?.kind === 'audio' &&
        !isUsingNativeAudioRef.current &&
        audioRef.current?.ended &&
        !explicitPauseRequestedRef.current &&
        trackQueueRef.current.length > 1 &&
        lastAutoAdvanceTokenRef.current !== token
      ) {
        lastAutoAdvanceTokenRef.current = token;
        if (durNow > 0) {
          currentTimeRef.current = durNow;
          setCurrentTime(durNow);
        }
        setIsBuffering(false);
        window.setTimeout(() => {
          mediaControlRef.current.playNext();
        }, 0);
        return;
      }

      if (!isPlayingRef.current || explicitPauseRequestedRef.current) return;
      const anchor = playbackAnchorRef.current;
      if (!anchor.anchorAtMs || anchor.trackKey !== activeTrackKeyRef.current) return;

      const projected = projectAuthoritativePlaybackTime({
        baseTime: anchor.baseTime,
        anchorAtMs: anchor.anchorAtMs,
        nowMs: Date.now(),
        isPlaying: true,
        duration: durNow,
      });

      if (
        shouldAutoAdvanceGlobalTrack({
          queueLength: trackQueueRef.current.length,
          isPlaying: isPlayingRef.current,
          explicitUserPause: explicitPauseRequestedRef.current,
          isSwitchingTrack: isSwitchingTrackRef.current,
          currentTime: projected,
          duration: durNow,
          advanceToken: token,
          lastAdvanceToken: lastAutoAdvanceTokenRef.current,
          graceSec: 0.6,
        })
      ) {
        lastAutoAdvanceTokenRef.current = token;
        if (durNow > 0) {
          currentTimeRef.current = durNow;
          setCurrentTime(durNow);
        }
        setIsBuffering(false);
        window.setTimeout(() => {
          mediaControlRef.current.playNext();
        }, 0);
        return;
      }

      if (syncTimeIfVisible && projected > currentTimeRef.current + 0.6) {
        currentTimeRef.current = projected;
        setCurrentTime(projected);
      }
    };

    const onVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      checkBackgroundAutoAdvance(true);
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('pageshow', onVisibilityOrFocus);

    const fallbackInterval = window.setInterval(() => {
      checkBackgroundAutoAdvance(false);
    }, 1000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('pageshow', onVisibilityOrFocus);
      window.clearInterval(fallbackInterval);
    };
  }, [currentTrack]);

  // Wall-clock interpolation fallback only for confirmed active iframe embeds (never stalls 0:00->0:03 when unconfirmed/buffering)
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    if (
      !shouldRunEmbedProgressTimer(embedConfig?.kind, {
        isBuffering,
        platform: currentTrack.platform,
        hasConfirmedRemotePlay,
      })
    ) {
      return;
    }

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
          currentTimeRef.current = duration;
          return duration;
        }
        currentTimeRef.current = next;
        return next;
      });
    }, 250);

    return () => clearInterval(timer);
  }, [isPlaying, isBuffering, hasConfirmedRemotePlay, currentTrack, duration, embedConfig?.kind]);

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

      if (activeTrackKeyRef.current === nextKey && currentTrackRef.current) {
        setMinimized(false);
        togglePlayPause();
        return;
      }

      const nextEmbed = resolveTrackEmbedConfig(
        track,
        typeof window !== 'undefined' ? window.location.origin : ''
      );
      if (!nextEmbed) {
        toast.error('无法识别该歌曲的播放链接');
        return;
      }

      const seq = ++playRequestSeqRef.current;
      const nativeSessionId = ++nativeSessionSeqRef.current;
      lastPlayStartedAtRef.current = Date.now();
      explicitPauseRequestedRef.current = false;
      wasNativeSessionPlayingRef.current = false;
      clearEmbedTimers();
      activeTrackKeyRef.current = nextKey;
      lastAutoAdvanceTokenRef.current = '';
      playbackAnchorRef.current = {
        trackKey: nextKey,
        baseTime: 0,
        anchorAtMs: Date.now(),
      };
      lastRemoteTickAtRef.current = 0;
      hasConfirmedRemotePlayRef.current = false;
      ytHandshakeReadyRef.current = false;
      iframeDomLoadedRef.current = false;
      ytFatalErrorRef.current = false;
      lastYtPlayerStateRef.current = null;
      ytAutoplayGraceExtCountRef.current = 0;
      setHasConfirmedRemotePlay(false);

      const queueResult = upsertTrackIntoQueue<GlobalMusicTrack>(trackQueueRef.current, track, buildTrackKey);
      trackQueueRef.current = queueResult.queue;
      currentQueueIndexRef.current = queueResult.index;
      setTrackQueue(queueResult.queue);
      setCurrentQueueIndex(queueResult.index);

      const initialDuration =
        track.durationSeconds && track.durationSeconds > 0
          ? track.durationSeconds
          : parseDurationString(track.duration);

      setCurrentTrack(track);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      durationRef.current = initialDuration;
      setDuration(initialDuration);
      setIsVideoOpen(false);
      setMinimized(false);
      setPlaybackError(null);
      setIframeReloadNonce(0);

      if (nextEmbed.kind === 'external') {
        isUsingNativeAudioRef.current = false;
        explicitPauseRequestedRef.current = true;
        resetAudioElement();
        setIsPlaying(false);
        setIsBuffering(false);
        setIsLyricsOpen(true);
        const msg = '该平台链接暂不支持站内直接播放，请点击「在原平台打开」';
        setPlaybackError(msg);
        toast(msg, { icon: '🔗' });
      } else if (nextEmbed.kind === 'audio') {
        const useNative = isCapacitorNative();
        isUsingNativeAudioRef.current = useNative;
        if (useNative) {
          resetAudioElement();
          setIsPlaying(true);
          setIsBuffering(true);
          syncNativePlaybackDeduped(
            {
              title: track.title,
              artist: track.artist,
              album: track.channelName || '万物阁音乐',
              coverUrl: track.coverUrl,
              isPlaying: true,
              duration: initialDuration,
              currentTime: 0,
              audioUrl: nextEmbed.src,
              useNativeAudio: true,
              forceReloadAudio: true,
              sessionId: nativeSessionId,
            },
            true
          );
        } else {
          setIsPlaying(true);
          setIsBuffering(true);
          startDirectAudioPlayback(nextEmbed.src, seq, true);
        }
      } else {
        isUsingNativeAudioRef.current = false;
        resetAudioElement();
        setIsPlaying(true);
        setIsBuffering(true);
        scheduleIframeGuards(seq, track.platform);
      }

      // 按需求取消切歌/播放时自动查找歌词，仅重置为空闲态等待用户手动点击查找
      setLyricsState(INITIAL_LYRICS_STATE);
    },
    [
      clearEmbedTimers,
      location.pathname,
      location.search,
      origin,
      resetAudioElement,
      scheduleIframeGuards,
      startDirectAudioPlayback,
      syncNativePlaybackDeduped,
      togglePlayPause,
    ]
  );

  const stepQueue = useCallback(
    (direction: 'next' | 'prev') => {
      const queue = trackQueueRef.current;
      if (queue.length === 0) return;
      if (queue.length === 1) {
        seekTo(0);
        setPlaybackPlaying(true);
        return;
      }
      const nextIdx = resolveAdjacentTrackIndex(
        currentQueueIndexRef.current,
        queue.length,
        direction
      );
      const nextTrack = queue[nextIdx];
      if (nextTrack) {
        playTrack(nextTrack, origin);
      }
    },
    [origin, playTrack, seekTo, setPlaybackPlaying]
  );

  const playNext = useCallback(() => {
    stepQueue('next');
  }, [stepQueue]);

  const playPrevious = useCallback(() => {
    stepQueue('prev');
  }, [stepQueue]);

  useEffect(() => {
    setPlaybackPlayingRef.current = setPlaybackPlaying;
    seekToRef.current = seekTo;
    stopAndCloseRef.current = stopAndClose;
    playNextRef.current = playNext;
    playPreviousRef.current = playPrevious;
  }, [setPlaybackPlaying, seekTo, stopAndClose, playNext, playPrevious]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePlayTrackEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ track?: GlobalMusicTrack; origin?: PlaybackOrigin | null }>)
        .detail;
      if (detail?.track && typeof detail.track.videoUrl === 'string' && detail.track.videoUrl.trim()) {
        playTrack(detail.track, detail.origin ?? null);
      }
    };
    const handleVoiceRoomClosed = (event: Event) => {
      const detail = (event as CustomEvent<{ roomId?: string }>).detail;
      if (shouldCleanupGlobalMusicForRoom(originRef.current?.route, detail?.roomId)) {
        stopAndCloseRef.current();
      }
    };
    window.addEventListener('omnige:play-track', handlePlayTrackEvent);
    window.addEventListener('omnige:voice-room-closed', handleVoiceRoomClosed);
    return () => {
      window.removeEventListener('omnige:play-track', handlePlayTrackEvent);
      window.removeEventListener('omnige:voice-room-closed', handleVoiceRoomClosed);
    };
  }, [playTrack]);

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
    const target = originRef.current;
    if (!target?.route) return;
    setIsLyricsOpen(false);
    const voiceRoomId = extractVoiceRoomIdFromRoute(target.route);
    if (voiceRoomId) {
      void voiceApi
        .getRoomDetails(voiceRoomId)
        .then((room) => {
          if (!room || !room.isActive) {
            stopAndClose();
            toast('该语音房已关闭，已为您清理播放卡片', { icon: '🚪' });
            return;
          }
          navigate(target.route);
        })
        .catch(() => {
          stopAndClose();
          toast('该语音房已不存在或已被关闭，已为您清理播放卡片', { icon: '🚪' });
        });
      return;
    }
    navigate(target.route);
  }, [navigate, stopAndClose]);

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

  const canPlayNext = trackQueue.length > 1;
  const canPlayPrevious = trackQueue.length > 1;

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
      pipSupported,
      canUseWebPipPreview,
      webPipPreviewActive: effectiveWebPipPreviewActive,
      isPipMode,
      isNativePip,
      pipTierPreference,
      lyricsState,
      activeLyricIndex,
      canReturnToOrigin,
      playbackError,
      embedConfig,
      iframeReloadNonce,
      trackQueue,
      currentQueueIndex,
      canPlayNext,
      canPlayPrevious,
      volume,
      isMuted,
      fadeSeconds,
      canFadeCurrentSource: supportsProgrammaticVolumeFade(
        embedConfig?.kind === 'audio' ? 'audio' : currentTrack?.platform
      ),
      audioRef,
      iframeRef,
      getTrackKey: buildTrackKey,
      playTrack,
      enqueueTracks,
      playNext,
      playPrevious,
      togglePlayPause,
      seekTo,
      setVolume,
      setFadeSeconds,
      toggleMute,
      stopAndClose,
      setLyricsOpen: setIsLyricsOpen,
      toggleLyricsOpen: () => setIsLyricsOpen((v) => !v),
      setVideoOpen: setIsVideoOpen,
      toggleVideoOpen: () => setIsVideoOpen((v) => !v),
      setMinimized,
      setPipTierPreference,
      cyclePipTierPreference,
      enterPipMode,
      exitPipMode,
      retryLyrics,
      findAndSaveLyricsWithAi,
      returnToOrigin,
      notifyIframeLoaded,
      reportTimeAndDuration,
      reportBuffering,
      reportPlaybackError,
      clearPlaybackError,
    }),
    [
      activeLyricIndex,
      canPlayNext,
      canPlayPrevious,
      canReturnToOrigin,
      canUseWebPipPreview,
      clearPlaybackError,
      currentQueueIndex,
      currentTime,
      currentTrack,
      currentTrackKey,
      cyclePipTierPreference,
      duration,
      embedConfig,
      enqueueTracks,
      enterPipMode,
      exitPipMode,
      fadeSeconds,
      findAndSaveLyricsWithAi,
      iframeReloadNonce,
      isBuffering,
      isLyricsOpen,
      isMinimized,
      isMuted,
      isNativePip,
      isPipMode,
      isPlaying,
      isVideoOpen,
      lyricsState,
      notifyIframeLoaded,
      origin,
      pipSupported,
      pipTierPreference,
      playNext,
      playPrevious,
      playTrack,
      playbackError,
      reportBuffering,
      reportPlaybackError,
      reportTimeAndDuration,
      retryLyrics,
      returnToOrigin,
      seekTo,
      setFadeSeconds,
      setPipTierPreference,
      setVolume,
      stopAndClose,
      toggleMute,
      togglePlayPause,
      trackQueue,
      volume,
      effectiveWebPipPreviewActive,
    ]
  );

  return (
    <MusicPlayerContext.Provider value={value}>
      {/* 全局常驻单一 <audio> 实例：跨切歌与最小化绝不卸载重建，保证用户手势调用栈内直接触发 play() */}
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        className="hidden"
        onLoadStart={() => {
          if (!isSwitchingTrackRef.current && embedConfigRef.current?.kind === 'audio') {
            setIsBuffering(true);
          }
        }}
        onLoadedMetadata={(e) => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onCanPlay={(e) => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          clearAudioStallTimer();
          const el = e.currentTarget;
          if (!el.paused || !isPlayingRef.current) {
            setIsBuffering(false);
          }
        }}
        onTimeUpdate={(e) => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          clearAudioStallTimer();
          const el = e.currentTarget;
          if (Number.isFinite(el.currentTime) && el.currentTime >= 0) {
            const durVal =
              Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
            const smoothed = smoothPlaybackTimeTick({
              previousTime: currentTimeRef.current,
              incomingTime: el.currentTime,
              isPlaying: !el.paused,
              duration: durVal,
            });
            currentTimeRef.current = smoothed;
            setCurrentTime(smoothed);
            if (
              !el.paused &&
              !isMutedRef.current &&
              fadeSecondsRef.current > 0 &&
              fadeTimerRef.current === null &&
              !pauseFadeInFlightRef.current &&
              durVal > fadeSecondsRef.current + 1
            ) {
              const remaining = durVal - smoothed;
              if (remaining <= fadeSecondsRef.current && remaining >= 0) {
                applyVolumeToActiveOutputs(
                  volumeRef.current * computeFadeOutMultiplier(remaining, fadeSecondsRef.current),
                  false
                );
              }
            }
          }
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onWaiting={() => {
          if (!isSwitchingTrackRef.current && embedConfigRef.current?.kind === 'audio') {
            setIsBuffering(true);
            scheduleAudioStallGuard(playRequestSeqRef.current);
          }
        }}
        onPlaying={() => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          clearAudioStallTimer();
          playbackAnchorRef.current = {
            trackKey: activeTrackKeyRef.current || '',
            baseTime: audioRef.current?.currentTime || currentTimeRef.current,
            anchorAtMs: Date.now(),
          };
          setIsPlaying(true);
          setIsBuffering(false);
          setPlaybackError(null);
        }}
        onPlay={() => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          playbackAnchorRef.current = {
            trackKey: activeTrackKeyRef.current || '',
            baseTime: audioRef.current?.currentTime || currentTimeRef.current,
            anchorAtMs: Date.now(),
          };
          setIsPlaying(true);
          setPlaybackError(null);
        }}
        onPause={(e) => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          if (isUsingNativeAudioRef.current) return;
          if (
            isCapacitorNative() &&
            isPlayingRef.current &&
            Date.now() - lastBackgroundTransitionAtRef.current < 1200
          ) {
            void e.currentTarget.play().catch(() => {
              clearAudioStallTimer();
              setIsPlaying(false);
              setIsBuffering(false);
            });
            return;
          }
          clearAudioStallTimer();
          setIsPlaying(false);
          setIsBuffering(false);
        }}
        onEnded={(e) => {
          if (isSwitchingTrackRef.current || embedConfigRef.current?.kind !== 'audio') return;
          clearAudioStallTimer();
          const el = e.currentTarget;
          const finalDur =
            Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationRef.current;
          currentTimeRef.current = finalDur;
          setCurrentTime(finalDur);
          setIsBuffering(false);
          const token = `${activeTrackKeyRef.current || ''}:${playRequestSeqRef.current}`;
          if (lastAutoAdvanceTokenRef.current !== token) {
            lastAutoAdvanceTokenRef.current = token;
            if (trackQueueRef.current.length > 1) {
              explicitPauseRequestedRef.current = false;
              window.setTimeout(() => {
                mediaControlRef.current.playNext();
              }, 0);
            } else {
              explicitPauseRequestedRef.current = true;
              setIsPlaying(false);
            }
          }
        }}
        onError={(e) => {
          clearAudioStallTimer();
          const el = e.currentTarget;
          const accept = shouldAcceptAudioError({
            isSwitchingTrack: isSwitchingTrackRef.current,
            activePlatform: currentTrackRef.current?.platform,
            hasSrcAttribute: Boolean(el.getAttribute('src')),
            embedKind: embedConfigRef.current?.kind,
          });
          if (!accept) return;
          reportPlaybackError(describeAudioMediaError(el.error?.code));
        }}
      />
      {children}
    </MusicPlayerContext.Provider>
  );
};

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error('useMusicPlayer must be used within MusicPlayerProvider');
  }
  return ctx;
}
