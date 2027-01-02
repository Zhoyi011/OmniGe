// client/src/contexts/MusicPavilionPlaybackContext.tsx
// 乐音阁全局持久化播放器与房间实时会话宿主：
// 1. 在 <Routes> 之外常驻挂载 <audio> / YouTube / Bilibili，缩小离房不断音、回房瞬时恢复视频画面
// 2. 通过 stageSlotEl 的 ResizeObserver/scroll 实时对齐固定视口，绝不 reparent iframe 导致黑屏重载
// 3. 切至「歌词」或缩小时切入后台保活模式，完全不遮挡歌词、不吞点击

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Disc3 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from './appDataContextShared';
import { useActiveRoom } from './ActiveRoomContext';
import type { Persona } from '../services/api';
import {
  musicPavilionService,
  type MusicPavilionMessage,
  type MusicPavilionRoom,
  type MusicPavilionState,
} from '../services/musicPavilionService';
import {
  DEFAULT_UNIFIED_VOLUME,
  MAX_ROOM_PERSONAS_PER_ACCOUNT,
  addOrKeepPersonaInRoom,
  applyPersonalVolumeChange,
  canPerformRoomAction,
  clampSeekTime,
  classifyYouTubePlayerError,
  computeAuthoritativePlaybackTime,
  formatSyncTimeLabel,
  getAccountPersonasInRoom,
  getNextQueueTrackIndex,
  getPavilionPlaybackAnchorKey,
  getPermissionModeLabel,
  getRoomRoute,
  isRoomNotFoundOrClosedError,
  resetToUnifiedVolume,
  resolveEffectiveVolume,
  resolvePreferredSyncTarget,
  shouldAcceptIncomingPavilionState,
  shouldAcceptPlaybackBeacon,
  shouldCorrectPlaybackDrift,
  shouldSkipAutoDriftSeek,
  shouldTriggerFallbackAutoAdvance,
  smoothPlaybackTimeTick,
  type ActivePersonaEntry,
  type PavilionTrack,
  type PlaybackSyncBeacon,
  type VolumePreferenceState,
} from '../utils/musicPavilionHelpers';
import {
  computeFadeOutMultiplier,
  computeFadeVolumeAtProgress,
  readAudioFadeSeconds,
  subscribeAudioFadeSeconds,
  supportsProgrammaticVolumeFade,
  writeAudioFadeSeconds,
} from '../utils/audioFadeHelpers';
import { hasVolumeDelta, isAutoplayNotAllowedError } from '../utils/voiceRoomHelpers';
import { extractBilibiliBvid, extractYouTubeVideoId } from '../services/musicApi';
import { buildBilibiliEmbedUrl } from '../utils/watchPartyParser';
import { MAINTENANCE_ACTIVATED_EVENT } from '../utils/maintenanceHelpers';
import { APP_RESUME_EVENT } from '../services/authLifecycleService';
import {
  mergeMessagesChronologically,
  shouldThrottleResync,
} from '../services/socketResilience';
import { shouldAdvancePavilionFromAuthoritativeClock } from '../utils/lyricsPipHelpers';

export interface YTPlayerHandle {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState?: () => number;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerHandle }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerHandle }) => void;
            onError?: (e: { data: number; target: YTPlayerHandle }) => void;
          };
        }
      ) => YTPlayerHandle;
      PlayerState?: { ENDED: number; PLAYING: number; PAUSED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

// eslint-disable-next-line react-refresh/only-export-components
export function isDirectAudioUrl(url: string): boolean {
  return /\.(mp3|m4a|aac|wav|ogg|flac)(\?.*)?$/i.test(url.trim());
}

function getFrameName(val: unknown): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    const obj = val as { image?: unknown; name?: unknown };
    return typeof obj.image === 'string'
      ? obj.image
      : typeof obj.name === 'string'
        ? obj.name
        : undefined;
  }
  return undefined;
}

function toActivePersonaEntry(p: Persona, userId: string): ActivePersonaEntry {
  return {
    personaId: p._id,
    userId,
    name: p.name,
    displayName: p.displayName || p.name,
    avatar: p.avatar || '',
    avatarFrame: getFrameName(p.avatarFrame || p.equipped?.avatarFrame),
    title: p.title,
    sameNameNumber: p.sameNameNumber,
  };
}

function loadPersonalVolPref(roomId: string, fallbackUnified: number): VolumePreferenceState {
  try {
    const raw = window.localStorage.getItem(`omnige_mp_personal_vol_v1:${roomId}`);
    if (!raw) return { personalVolume: fallbackUnified, isPersonalOverride: false };
    const parsed = JSON.parse(raw) as Partial<VolumePreferenceState>;
    if (
      typeof parsed.personalVolume === 'number' &&
      Number.isFinite(parsed.personalVolume) &&
      typeof parsed.isPersonalOverride === 'boolean'
    ) {
      return {
        personalVolume: Math.min(1, Math.max(0, parsed.personalVolume)),
        isPersonalOverride: parsed.isPersonalOverride,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { personalVolume: fallbackUnified, isPersonalOverride: false };
}

function savePersonalVolPref(roomId: string, pref: VolumePreferenceState) {
  try {
    window.localStorage.setItem(`omnige_mp_personal_vol_v1:${roomId}`, JSON.stringify(pref));
  } catch {
    // ignore
  }
}

let ytApiLoadPromise: Promise<void> | null = null;

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiLoadPromise) return ytApiLoadPromise;

  ytApiLoadPromise = new Promise((resolve) => {
    let settled = false;
    let timeoutId: number | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (!window.YT?.Player) {
        ytApiLoadPromise = null;
      }
      resolve();
    };

    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      finish();
    };
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => finish();
      document.head.appendChild(s);
    }
    timeoutId = window.setTimeout(finish, 3500);
  });

  return ytApiLoadPromise;
}

interface MusicPavilionPlaybackContextValue {
  activeRoomId: string | null;
  room: MusicPavilionRoom | null;
  roomState: MusicPavilionState | null;
  messages: MusicPavilionMessage[];
  loading: boolean;
  currentTrack: PavilionTrack | null;
  volPref: VolumePreferenceState;
  effectiveVolume: number;
  isLocalMuted: boolean;
  fadeSeconds: number;
  canFadeCurrentSource: boolean;
  canControlProgress: boolean;
  playbackError: string | null;
  autoplayBlocked: boolean;
  isResyncing: boolean;
  ensureRoomJoined: (roomId: string, seedPersona: Persona | null) => Promise<void>;
  setRoomStateDirect: React.Dispatch<React.SetStateAction<MusicPavilionState | null>>;
  exitRoom: (navigateToLobby?: boolean) => Promise<boolean>;
  registerStageSlot: (el: HTMLDivElement | null) => void;
  setStageMediaVisible: (visible: boolean) => void;
  togglePlay: () => Promise<void>;
  togglePlayFromCard: () => Promise<void>;
  seek: (sec: number) => Promise<void>;
  advanceTrack: (direction: 'next' | 'prev' | 'auto') => Promise<void>;
  setPersonalVolume: (val: number) => void;
  resetToUnifiedVolume: () => void;
  toggleLocalMute: () => void;
  setFadeSeconds: (sec: number) => void;
  setScrubbing: (scrubbing: boolean) => void;
  retryCurrentTrack: () => void;
  resyncPlayback: () => Promise<void>;
  resumeAudioPlayback: () => Promise<void>;
}

interface MusicPavilionClockContextValue {
  playbackTime: number;
  duration: number;
}

const MusicPavilionPlaybackContext =
  createContext<MusicPavilionPlaybackContextValue | null>(null);
const MusicPavilionClockContext =
  createContext<MusicPavilionClockContextValue>({ playbackTime: 0, duration: 0 });

export const MusicPavilionPlaybackProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { userInfo } = useAppData();
  const {
    registerActiveRoom,
    updateActiveRoomMeta,
    registerLeaveHandler,
    isRoomMinimizing,
    clearRoomForMemberLeave,
    notifyRoomClosed,
  } = useActiveRoom();

  const myUserKey = userInfo?._id || '';

  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [room, setRoom] = useState<MusicPavilionRoom | null>(null);
  const [roomState, setRoomState] = useState<MusicPavilionState | null>(null);
  const [messages, setMessages] = useState<MusicPavilionMessage[]>([]);
  const [loading, setLoading] = useState(false);

  const [playbackTime, setPlaybackTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volPref, setVolPref] = useState<VolumePreferenceState>({
    personalVolume: DEFAULT_UNIFIED_VOLUME,
    isPersonalOverride: false,
  });
  const [isLocalMuted, setIsLocalMuted] = useState(false);
  const [fadeSeconds, setFadeSecondsState] = useState<number>(() => readAudioFadeSeconds());
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [isResyncing, setIsResyncing] = useState(false);

  const [stageSlotEl, setStageSlotEl] = useState<HTMLDivElement | null>(null);
  const [stageMediaVisible, setStageMediaVisible] = useState(false);
  const [ytRetryNonce, setYtRetryNonce] = useState(0);
  const [playbackErrorEntry, setPlaybackErrorEntry] = useState<{
    trackKey: string;
    message: string;
  } | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerHandle | null>(null);
  const ytVideoIdLoadedRef = useRef<string>('');
  const mediaSurfaceRef = useRef<HTMLDivElement | null>(null);

  const activeRoomIdRef = useRef<string | null>(null);
  const roomRef = useRef<MusicPavilionRoom | null>(null);
  const roomStateRef = useRef<MusicPavilionState | null>(null);
  const myUserKeyRef = useRef<string>('');
  const exitingRef = useRef(false);
  const bootstrapSeqRef = useRef(0);
  const lastAutoAdvanceRef = useRef('');
  const autoAdvanceInFlightRef = useRef(false);
  const locationPathRef = useRef(location.pathname);
  const playbackTimeRef = useRef(playbackTime);
  const durationRef = useRef(duration);
  const seekLockUntilRef = useRef(0);
  const seekSettlingUntilRef = useRef(0);
  const isScrubbingRef = useRef(false);
  const isResyncingRef = useRef(false);
  const lastDriftSeekAtRef = useRef(0);
  const lastYtVolAppliedRef = useRef<{ volPct: number; muted: boolean } | null>(null);
  const ytReadyRef = useRef(false);
  const ytBufferingRef = useRef(false);
  const liveBeaconRef = useRef<PlaybackSyncBeacon | null>(null);
  const lastBeaconSentAtRef = useRef(0);
  const resyncWaitersRef = useRef<Array<(beacon: PlaybackSyncBeacon) => void>>([]);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  useEffect(() => {
    roomStateRef.current = roomState;
  }, [roomState]);
  useEffect(() => {
    myUserKeyRef.current = myUserKey;
  }, [myUserKey]);
  useEffect(() => {
    locationPathRef.current = location.pathname;
  }, [location.pathname]);
  useEffect(() => {
    playbackTimeRef.current = playbackTime;
  }, [playbackTime]);
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  const currentTrack = useMemo(() => {
    if (!roomState || roomState.currentIndex < 0) return null;
    return roomState.queue[roomState.currentIndex] || null;
  }, [roomState]);

  const currentTrackKey = currentTrack
    ? `${roomState?.roomId ?? ''}:${roomState?.currentIndex ?? -1}:${currentTrack.id}`
    : '';
  const currentTrackKeyRef = useRef(currentTrackKey);
  const currentTrackDurationRef = useRef<number>(0);
  useEffect(() => {
    currentTrackKeyRef.current = currentTrackKey;
    currentTrackDurationRef.current = currentTrack?.durationSeconds ?? 0;
  }, [currentTrack?.durationSeconds, currentTrackKey]);

  const playbackError =
    playbackErrorEntry && currentTrackKey && playbackErrorEntry.trackKey === currentTrackKey
      ? playbackErrorEntry.message
      : null;

  const currentTrackVideoUrl = currentTrack?.videoUrl ?? '';
  const currentIsDirectAudio = Boolean(currentTrack && isDirectAudioUrl(currentTrackVideoUrl));
  const currentYtId = useMemo(
    () => (currentTrack && !currentIsDirectAudio ? extractYouTubeVideoId(currentTrackVideoUrl) : null),
    [currentIsDirectAudio, currentTrack, currentTrackVideoUrl]
  );
  const currentBiliId = useMemo(
    () => (currentTrack && !currentIsDirectAudio ? extractBilibiliBvid(currentTrackVideoUrl) : null),
    [currentIsDirectAudio, currentTrack, currentTrackVideoUrl]
  );
  // 保持 B站嵌入 URL 仅随视频 ID 变化，避免切换静音导致 iframe 重载
  const biliEmbedSrc = useMemo(
    () => (currentBiliId ? buildBilibiliEmbedUrl(currentBiliId, 1, false) : ''),
    [currentBiliId]
  );

  const isCreator = Boolean(room && myUserKey && room.creatorId === myUserKey);
  const myJoinedPersonas = useMemo(
    () => (roomState ? getAccountPersonasInRoom(roomState.activePersonas, myUserKey) : []),
    [roomState, myUserKey]
  );
  const isAdmin = useMemo(() => {
    if (!roomState || !myUserKey) return false;
    return myJoinedPersonas.some((p) => roomState.admins.includes(p.personaId));
  }, [myJoinedPersonas, roomState, myUserKey]);

  const canControlMusic = useMemo(
    () =>
      roomState
        ? canPerformRoomAction({ isCreator, isAdmin, mode: roomState.musicControlMode })
        : false,
    [isAdmin, isCreator, roomState]
  );

  const canControlProgress = useMemo(
    () =>
      roomState
        ? canPerformRoomAction({ isCreator, isAdmin, mode: roomState.progressControlMode })
        : false,
    [isAdmin, isCreator, roomState]
  );

  const applyIncomingState = useCallback(
    (incoming: MusicPavilionState, options?: { force?: boolean }) => {
      const prev = roomStateRef.current;
      const sameRoom = !prev || prev.roomId === incoming.roomId;
      if (
        !options?.force &&
        prev &&
        sameRoom &&
        !shouldAcceptIncomingPavilionState({
          currentUpdatedAt: prev.updatedAt,
          incomingUpdatedAt: incoming.updatedAt,
          currentVersion: prev.stateVersion,
          incomingVersion: incoming.stateVersion,
          sameRoom: true,
        })
      ) {
        return false;
      }

      const prevTrackUrl =
        prev && prev.currentIndex >= 0 ? prev.queue[prev.currentIndex]?.videoUrl || '' : '';
      const nextTrackUrl =
        incoming.currentIndex >= 0 ? incoming.queue[incoming.currentIndex]?.videoUrl || '' : '';
      const prevAnchor = prev
        ? getPavilionPlaybackAnchorKey({
            currentIndex: prev.currentIndex,
            trackVideoUrl: prevTrackUrl,
            isPlaying: prev.isPlaying,
            baseTime: prev.baseTime,
            playbackUpdatedAt: prev.playbackUpdatedAt,
            updatedAt: prev.updatedAt,
          })
        : '';
      const nextAnchor = getPavilionPlaybackAnchorKey({
        currentIndex: incoming.currentIndex,
        trackVideoUrl: nextTrackUrl,
        isPlaying: incoming.isPlaying,
        baseTime: incoming.baseTime,
        playbackUpdatedAt: incoming.playbackUpdatedAt,
        updatedAt: incoming.updatedAt,
      });

      if (prev && prevAnchor !== nextAnchor) {
        // 另一端发起切歌/播停/拖动时，立即解除本地旧 seek 锁并丢弃过期实时信标
        if (!sameRoom || incoming.playbackUpdatedAt !== prev.playbackUpdatedAt || options?.force) {
          seekLockUntilRef.current = 0;
        }
        const curBeacon = liveBeaconRef.current;
        if (
          curBeacon &&
          (curBeacon.roomId !== incoming.roomId ||
            curBeacon.currentIndex !== incoming.currentIndex ||
            curBeacon.isPlaying !== incoming.isPlaying ||
            (incoming.playbackUpdatedAt > 0 &&
              curBeacon.playbackUpdatedAt > 0 &&
              Math.abs(curBeacon.playbackUpdatedAt - incoming.playbackUpdatedAt) > 2000))
        ) {
          liveBeaconRef.current = null;
        }
      }

      roomStateRef.current = incoming;
      setRoomState(incoming);
      return true;
    },
    []
  );

  const setRoomStateGuarded = useCallback<React.Dispatch<React.SetStateAction<MusicPavilionState | null>>>(
    (action) => {
      setRoomState((prev) => {
        const next = typeof action === 'function' ? action(prev) : action;
        if (!next) {
          roomStateRef.current = null;
          return null;
        }
        if (
          prev &&
          prev.roomId === next.roomId &&
          !shouldAcceptIncomingPavilionState({
            currentUpdatedAt: prev.updatedAt,
            incomingUpdatedAt: next.updatedAt,
            currentVersion: prev.stateVersion,
            incomingVersion: next.stateVersion,
            sameRoom: true,
          })
        ) {
          return prev;
        }
        roomStateRef.current = next;
        return next;
      });
    },
    []
  );

  const resolveMaxDuration = useCallback((): number => {
    if (durationRef.current > 0 && Number.isFinite(durationRef.current)) {
      return durationRef.current;
    }
    if (audioRef.current?.duration && Number.isFinite(audioRef.current.duration)) {
      return audioRef.current.duration;
    }
    if (ytReadyRef.current) {
      try {
        const ytDur = ytPlayerRef.current?.getDuration();
        if (typeof ytDur === 'number' && Number.isFinite(ytDur) && ytDur > 0) return ytDur;
      } catch {
        // ignore
      }
    }
    return currentTrackDurationRef.current > 0 ? currentTrackDurationRef.current : 0;
  }, []);

  const computeCurrentTarget = useCallback(
    (cur: MusicPavilionState, nowMs = Date.now()) => {
      const track = cur.currentIndex >= 0 ? cur.queue[cur.currentIndex] : null;
      const trackDur =
        track?.durationSeconds && Number.isFinite(track.durationSeconds) && track.durationSeconds > 0
          ? track.durationSeconds
          : 0;
      const maxDur = resolveMaxDuration() || trackDur;
      return resolvePreferredSyncTarget({
        roomId: cur.roomId,
        currentIndex: cur.currentIndex,
        trackId: track?.id || '',
        baseTime: cur.baseTime,
        playbackUpdatedAt: cur.playbackUpdatedAt || cur.updatedAt,
        stateVersion: cur.stateVersion,
        isPlaying: cur.isPlaying,
        nowMs,
        maxDuration: maxDur,
        clockOffsetMs: musicPavilionService.getServerClockOffsetMs(),
        beacon: liveBeaconRef.current,
      });
    },
    [resolveMaxDuration]
  );

  const emitPlaybackBeacon = useCallback(
    (options?: {
      overrideState?: MusicPavilionState;
      overridePos?: number;
      force?: boolean;
    }) => {
      const curRoom = roomRef.current;
      const cur = options?.overrideState ?? roomStateRef.current;
      const uid = myUserKeyRef.current;
      if (!curRoom || !cur || !uid || cur.currentIndex < 0) return;
      const track = cur.queue[cur.currentIndex];
      if (!track) return;

      const amCreator = curRoom.creatorId === uid;
      const amAdmin = getAccountPersonasInRoom(cur.activePersonas, uid).some((p) =>
        cur.admins.includes(p.personaId)
      );
      const canBroadcast =
        amCreator ||
        canPerformRoomAction({
          isCreator: amCreator,
          isAdmin: amAdmin,
          mode: cur.musicControlMode,
        });
      if (!canBroadcast && !options?.force) return;
      if (isScrubbingRef.current || ytBufferingRef.current) return;

      const now = Date.now();
      if (!options?.force && now - lastBeaconSentAtRef.current < 4500) return;

      let livePos: number | null =
        typeof options?.overridePos === 'number' && Number.isFinite(options.overridePos)
          ? Math.max(0, options.overridePos)
          : null;

      if (livePos === null) {
        const audio = audioRef.current;
        if (audio && audio.readyState >= 1 && Number.isFinite(audio.currentTime)) {
          livePos = audio.currentTime;
        } else if (ytReadyRef.current && ytPlayerRef.current) {
          try {
            const ytPos = ytPlayerRef.current.getCurrentTime();
            if (Number.isFinite(ytPos) && ytPos >= 0) livePos = ytPos;
          } catch {
            // ignore
          }
        } else {
          // B站/外部 iframe 或尚未就绪时仅由房主广播推导后的权威时间，避免播控误差扩散
          if (!amCreator) return;
          livePos = computeAuthoritativePlaybackTime({
            baseTime: cur.baseTime,
            updatedAt: cur.playbackUpdatedAt || cur.updatedAt,
            isPlaying: cur.isPlaying,
            nowMs: now,
            maxDuration: resolveMaxDuration() || track.durationSeconds || 0,
            clockOffsetMs: musicPavilionService.getServerClockOffsetMs(),
          });
        }
      }

      if (livePos === null || !Number.isFinite(livePos)) return;
      lastBeaconSentAtRef.current = now;
      void musicPavilionService.broadcastPlaybackSync(curRoom._id, {
        roomId: curRoom._id,
        senderId: uid,
        isFromHost: amCreator,
        currentIndex: cur.currentIndex,
        trackId: track.id,
        isPlaying: cur.isPlaying,
        positionSec: Math.round(livePos * 100) / 100,
        playbackUpdatedAt: cur.playbackUpdatedAt || cur.updatedAt,
        stateVersion: cur.stateVersion,
      });
    },
    [resolveMaxDuration]
  );

  const pauseFadeInFlightRef = useRef(false);

  const syncPlayerToAuthoritativeTime = useCallback(
    (
      force = false,
      options?: {
        overrideState?: MusicPavilionState;
        overrideTargetSec?: number;
        enforcePlayState?: boolean;
        playingThresholdSec?: number;
      }
    ): {
      synced: boolean;
      target: number;
      source: 'beacon' | 'server_state';
      playerMode: 'audio' | 'youtube' | 'iframe' | 'none';
      blocked?: boolean;
    } => {
      const cur = options?.overrideState ?? roomStateRef.current;
      if (!cur || cur.currentIndex < 0 || !cur.queue[cur.currentIndex]) {
        return { synced: false, target: 0, source: 'server_state', playerMode: 'none' };
      }
      if (!force && isScrubbingRef.current) {
        return {
          synced: false,
          target: playbackTimeRef.current,
          source: 'server_state',
          playerMode: 'none',
        };
      }
      const now = Date.now();
      const seekLocked = !force && now < seekLockUntilRef.current;
      if (seekLocked) {
        return {
          synced: false,
          target: playbackTimeRef.current,
          source: 'server_state',
          playerMode: 'none',
        };
      }
      if (!force && now - lastDriftSeekAtRef.current < 1800) {
        return {
          synced: false,
          target: playbackTimeRef.current,
          source: 'server_state',
          playerMode: 'none',
        };
      }

      const preferred = computeCurrentTarget(cur, now);
      const target =
        typeof options?.overrideTargetSec === 'number' && Number.isFinite(options.overrideTargetSec)
          ? clampSeekTime(
              options.overrideTargetSec,
              resolveMaxDuration() || cur.queue[cur.currentIndex]?.durationSeconds || 0
            )
          : preferred.targetTime;
      const source = typeof options?.overrideTargetSec === 'number' ? 'beacon' : preferred.source;
      const activeTrackUrl = cur.queue[cur.currentIndex]?.videoUrl || '';
      const trackIsAudio = isDirectAudioUrl(activeTrackUrl);
      const trackIsYt = !trackIsAudio && Boolean(extractYouTubeVideoId(activeTrackUrl));

      const audio = audioRef.current;
      if (trackIsAudio && audio) {
        if (audio.readyState >= 1) {
          if (
            !force &&
            shouldSkipAutoDriftSeek({ force, readyState: audio.readyState, seeking: audio.seeking })
          ) {
            return { synced: false, target, source, playerMode: 'audio' };
          }
          const localTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
          const shouldSeek = force
            ? Math.abs(target - localTime) > 0.4
            : shouldCorrectPlaybackDrift({
                localTime,
                targetTime: target,
                isPlaying: cur.isPlaying,
                isScrubbing: isScrubbingRef.current,
                seekLocked,
                playingThresholdSec: options?.playingThresholdSec,
              }).shouldSeek;
          // 房间处于暂停态且未在淡出收尾时，先强制暂停再校准进度，避免反复触发播放/回跳循环
          if (!cur.isPlaying && !pauseFadeInFlightRef.current && !audio.paused) {
            audio.pause();
          }
          if (shouldSeek) {
            try {
              audio.currentTime = target;
              lastDriftSeekAtRef.current = now;
              seekSettlingUntilRef.current = now + 1500;
              setPlaybackTime(target);
              playbackTimeRef.current = target;
            } catch {
              // ignore seek failure while media transitions
            }
          } else if (force) {
            setPlaybackTime(target);
            playbackTimeRef.current = target;
          }
          if (!cur.isPlaying && !pauseFadeInFlightRef.current) {
            if (!audio.paused) {
              audio.pause();
            }
          } else if (options?.enforcePlayState && cur.isPlaying) {
            void audio
              .play()
              .then(() => {
                setAutoplayBlocked(false);
              })
              .catch((err) => {
                if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
              });
          }
          return { synced: true, target, source, playerMode: 'audio' };
        }
        if (force) {
          setPlaybackTime(target);
          playbackTimeRef.current = target;
          seekSettlingUntilRef.current = now + 1500;
        }
        return { synced: force, target, source, playerMode: 'audio' };
      }

      const yt = ytPlayerRef.current;
      if (trackIsYt && yt && ytReadyRef.current) {
        if (!force && ytBufferingRef.current) {
          return { synced: false, target, source, playerMode: 'youtube' };
        }
        try {
          const localTime = yt.getCurrentTime();
          if (!Number.isFinite(localTime)) {
            return { synced: false, target, source, playerMode: 'youtube' };
          }
          const shouldSeek = force
            ? Math.abs(target - localTime) > 0.55
            : shouldCorrectPlaybackDrift({
                localTime,
                targetTime: target,
                isPlaying: cur.isPlaying,
                isScrubbing: isScrubbingRef.current,
                seekLocked,
                playingThresholdSec: options?.playingThresholdSec,
              }).shouldSeek;
          // 房间暂停态下若播放器仍在播放或即将执行 seekTo，必须强制 pauseVideo，防止 YouTube seekTo 自动续播导致 ~3s 循环回拉
          const ytState = typeof yt.getPlayerState === 'function' ? yt.getPlayerState() : -1;
          const ytPlayingCode = window.YT?.PlayerState?.PLAYING ?? 1;
          if (!cur.isPlaying && !pauseFadeInFlightRef.current && ytState === ytPlayingCode) {
            yt.pauseVideo();
          }
          if (shouldSeek) {
            yt.seekTo(target, true);
            lastDriftSeekAtRef.current = now;
            seekSettlingUntilRef.current = now + 1800;
            setPlaybackTime(target);
            playbackTimeRef.current = target;
            if (!cur.isPlaying && !pauseFadeInFlightRef.current) {
              yt.pauseVideo();
            }
          } else if (force) {
            setPlaybackTime(target);
            playbackTimeRef.current = target;
          }
          if (!cur.isPlaying && !pauseFadeInFlightRef.current) {
            if (options?.enforcePlayState || ytState === ytPlayingCode) {
              yt.pauseVideo();
            }
          } else if (options?.enforcePlayState && cur.isPlaying) {
            yt.playVideo();
          }
          return { synced: true, target, source, playerMode: 'youtube' };
        } catch {
          // player may not be ready yet
        }
      }

      if (force) {
        setPlaybackTime(target);
        playbackTimeRef.current = target;
        seekSettlingUntilRef.current = now + 1500;
      }
      return {
        synced: force,
        target,
        source,
        playerMode: trackIsYt ? 'youtube' : 'iframe',
      };
    },
    [computeCurrentTarget, resolveMaxDuration]
  );

  const effectiveVolume = useMemo(
    () =>
      resolveEffectiveVolume({
        unifiedVolume: roomState?.unifiedVolume ?? DEFAULT_UNIFIED_VOLUME,
        personalVolume: volPref.personalVolume,
        isPersonalOverride: volPref.isPersonalOverride,
        isMuted: isLocalMuted,
      }),
    [isLocalMuted, roomState?.unifiedVolume, volPref]
  );

  const effectiveVolumeRef = useRef(effectiveVolume);
  const isLocalMutedRef = useRef(isLocalMuted);
  const fadeSecondsRef = useRef(fadeSeconds);
  const fadeTimerRef = useRef<number | null>(null);
  const fadeActiveVolRef = useRef(effectiveVolume);

  useEffect(() => {
    effectiveVolumeRef.current = effectiveVolume;
  }, [effectiveVolume]);
  useEffect(() => {
    isLocalMutedRef.current = isLocalMuted;
  }, [isLocalMuted]);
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

  const applyRawOutputVolume = useCallback((vol: number, muted: boolean) => {
    const clamped = muted ? 0 : Math.min(1, Math.max(0, vol));
    fadeActiveVolRef.current = clamped;
    const audio = audioRef.current;
    if (audio) {
      if (hasVolumeDelta(audio.volume, clamped, 0.002)) {
        audio.volume = clamped;
      }
      if (audio.muted !== muted) {
        audio.muted = muted;
      }
    }
    const yt = ytPlayerRef.current;
    if (yt) {
      const volPct = Math.round(clamped * 100);
      const prev = lastYtVolAppliedRef.current;
      if (!prev || prev.volPct !== volPct || prev.muted !== muted) {
        lastYtVolAppliedRef.current = { volPct, muted };
        try {
          yt.setVolume(volPct);
          if (muted) yt.mute();
          else yt.unMute();
        } catch {
          // player may not be ready yet
        }
      }
    }
  }, []);

  const runVolumeFade = useCallback(
    (startVol: number, targetVol: number, durationSec: number, onComplete?: () => void) => {
      cancelVolumeFade();
      const clampedDurationMs = Math.max(0, durationSec * 1000);
      if (clampedDurationMs < 60 || isLocalMutedRef.current) {
        applyRawOutputVolume(targetVol, isLocalMutedRef.current);
        onComplete?.();
        return;
      }
      const startAt = Date.now();
      applyRawOutputVolume(startVol, false);
      fadeTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startAt;
        const progress = Math.min(1, elapsed / clampedDurationMs);
        const nextVol = computeFadeVolumeAtProgress(startVol, targetVol, progress);
        applyRawOutputVolume(nextVol, isLocalMutedRef.current);
        if (progress >= 1 || isLocalMutedRef.current) {
          cancelVolumeFade();
          onComplete?.();
        }
      }, 45);
    },
    [applyRawOutputVolume, cancelVolumeFade]
  );

  const setFadeSeconds = useCallback((sec: number) => {
    const next = writeAudioFadeSeconds(sec);
    setFadeSecondsState(next);
  }, []);

  useEffect(() => {
    return () => {
      cancelVolumeFade();
    };
  }, [cancelVolumeFade]);

  const teardownMediaAndState = useCallback((targetRoomId?: string | null) => {
    cancelVolumeFade();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
      ytVideoIdLoadedRef.current = '';
      ytReadyRef.current = false;
      ytBufferingRef.current = false;
    }
    ytContainerRef.current?.replaceChildren();

    if (targetRoomId) {
      musicPavilionService.unsubscribeRoom(targetRoomId);
    }

    roomRef.current = null;
    roomStateRef.current = null;
    liveBeaconRef.current = null;
    resyncWaitersRef.current = [];
    setActiveRoomId(null);
    setRoom(null);
    setRoomState(null);
    setMessages([]);
    setPlaybackTime(0);
    setDuration(0);
    setPlaybackErrorEntry(null);
    setAutoplayBlocked(false);
    setIsResyncing(false);
    isResyncingRef.current = false;
    seekLockUntilRef.current = 0;
    seekSettlingUntilRef.current = 0;
    isScrubbingRef.current = false;
    lastDriftSeekAtRef.current = 0;
    setStageSlotEl(null);
    setStageMediaVisible(false);
    setLoading(false);
  }, [cancelVolumeFade]);

  const requestLiveBeacon = useCallback(
    (roomId: string, state: MusicPavilionState, timeoutMs = 450): Promise<PlaybackSyncBeacon | null> => {
      const uid = myUserKeyRef.current;
      if (!uid || state.currentIndex < 0 || !state.queue[state.currentIndex]) {
        return Promise.resolve(null);
      }
      const track = state.queue[state.currentIndex];
      return new Promise((resolve) => {
        let settled = false;
        const finish = (beacon: PlaybackSyncBeacon | null) => {
          if (settled) return;
          settled = true;
          resyncWaitersRef.current = resyncWaitersRef.current.filter((fn) => fn !== onBeacon);
          window.clearTimeout(timerId);
          resolve(beacon);
        };
        const onBeacon = (beacon: PlaybackSyncBeacon) => {
          if (
            beacon.roomId === roomId &&
            beacon.currentIndex === state.currentIndex &&
            (!track.id || !beacon.trackId || beacon.trackId === track.id) &&
            beacon.isPlaying === state.isPlaying &&
            (state.playbackUpdatedAt <= 0 ||
              beacon.playbackUpdatedAt <= 0 ||
              Math.abs(beacon.playbackUpdatedAt - state.playbackUpdatedAt) <= 2000)
          ) {
            finish(beacon);
          }
        };
        resyncWaitersRef.current.push(onBeacon);
        const timerId = window.setTimeout(() => finish(null), timeoutMs);
        void musicPavilionService.broadcastPlaybackSyncRequest(roomId, {
          requesterId: uid,
          requestId: `${Date.now()}`,
        });
      });
    },
    []
  );

  const resyncPlayback = useCallback(async () => {
    const curRoom = roomRef.current;
    if (!curRoom || isResyncingRef.current) return;
    isResyncingRef.current = true;
    setIsResyncing(true);
    try {
      const detail = await musicPavilionService.getRoomDetails(curRoom._id);
      if (roomRef.current?._id !== curRoom._id) return;
      if (!detail || !detail.isActive) {
        toast('房主已解散该乐音阁房间');
        teardownMediaAndState(curRoom._id);
        notifyRoomClosed(curRoom._id, 'music_pavilion');
        if (locationPathRef.current === getRoomRoute('music_pavilion', curRoom._id)) {
          navigate('/music-pavilion', { replace: true });
        }
        return;
      }

      setRoom(detail);
      roomRef.current = detail;
      musicPavilionService.seedStateSnapshot(curRoom._id, detail.creatorId, detail.state, true);
      seekLockUntilRef.current = 0;
      lastDriftSeekAtRef.current = 0;
      liveBeaconRef.current = null;
      applyIncomingState(detail.state, { force: true });

      const activeTrack =
        detail.state.currentIndex >= 0 ? detail.state.queue[detail.state.currentIndex] : null;
      if (!activeTrack) {
        setPlaybackTime(0);
        playbackTimeRef.current = 0;
        toast('当前房间暂无在播曲目', { id: 'omnige-mp-resync' });
        return;
      }

      const amCreator = Boolean(myUserKeyRef.current && detail.creatorId === myUserKeyRef.current);
      let overrideTargetSec: number | undefined;
      if (!amCreator) {
        const freshBeacon = await requestLiveBeacon(curRoom._id, detail.state, 450);
        if (roomRef.current?._id !== curRoom._id) return;
        if (freshBeacon) {
          liveBeaconRef.current = freshBeacon;
          const elapsed = freshBeacon.isPlaying
            ? Math.max(0, (Date.now() - freshBeacon.receivedAtMs) / 1000)
            : 0;
          overrideTargetSec = freshBeacon.positionSec + elapsed;
        }
      }

      const result = syncPlayerToAuthoritativeTime(true, {
        overrideState: detail.state,
        overrideTargetSec,
        enforcePlayState: true,
      });

      const timeLabel = formatSyncTimeLabel(result.target);
      const sourceNote = result.source === 'beacon' ? '（已对齐房主）' : '';
      if (result.playerMode === 'iframe') {
        toast.success(`已同步曲目与进度条（${timeLabel}）${sourceNote}，嵌入播放器暂不支持自动跳转`, {
          id: 'omnige-mp-resync',
        });
      } else if (detail.state.isPlaying) {
        toast.success(`已同步至「${activeTrack.title}」${timeLabel}${sourceNote}`, {
          id: 'omnige-mp-resync',
        });
      } else {
        toast.success(`已同步暂停位置 ${timeLabel}${sourceNote}`, {
          id: 'omnige-mp-resync',
        });
      }

      if (amCreator) {
        emitPlaybackBeacon({ overrideState: detail.state, overridePos: result.target, force: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '同步房间进度失败');
    } finally {
      isResyncingRef.current = false;
      setIsResyncing(false);
    }
  }, [
    applyIncomingState,
    emitPlaybackBeacon,
    navigate,
    notifyRoomClosed,
    requestLiveBeacon,
    syncPlayerToAuthoritativeTime,
    teardownMediaAndState,
  ]);

  const exitRoom = useCallback(
    async (navigateToLobby = true): Promise<boolean> => {
      const currentRoom = roomRef.current;
      const roomId = currentRoom?._id || activeRoomIdRef.current;
      if (!roomId) return true;
      if (exitingRef.current) return false;
      exitingRef.current = true;
      bootstrapSeqRef.current += 1;

      const amCreator = Boolean(
        currentRoom && myUserKeyRef.current && currentRoom.creatorId === myUserKeyRef.current
      );

      try {
        if (currentRoom) {
          if (amCreator) {
            await musicPavilionService.broadcastRoomClosed(roomId).catch(() => {});
            try {
              await musicPavilionService.performAction(roomId, currentRoom.creatorId, 'close_room');
            } catch (err) {
              if (!isRoomNotFoundOrClosedError(err)) {
                toast.error(err instanceof Error ? err.message : '解散乐音阁房间失败，请重试');
                return false;
              }
            }
          } else {
            musicPavilionService.markAccountLeftRoom(roomId);
            try {
              await musicPavilionService.performAction(roomId, currentRoom.creatorId, 'leave_account');
            } catch (err) {
              if (!isRoomNotFoundOrClosedError(err)) {
                musicPavilionService.clearAccountLeftRoom(roomId);
                toast.error(err instanceof Error ? err.message : '退出乐音阁房间失败，请重试');
                return false;
              }
            }
          }
        }

        await musicPavilionService.unsubscribeRoomGracefully(roomId);
        teardownMediaAndState(roomId);
        if (amCreator) {
          notifyRoomClosed(roomId, 'music_pavilion');
        } else {
          clearRoomForMemberLeave(roomId, 'music_pavilion');
        }
        if (navigateToLobby) {
          navigate('/music-pavilion', { replace: true });
        }
        return true;
      } finally {
        exitingRef.current = false;
      }
    },
    [clearRoomForMemberLeave, navigate, notifyRoomClosed, teardownMediaAndState]
  );

  // 为当前活跃房间注册持久化退出处理器（缩小卸载详情页后仍可从悬浮卡片关闭/销毁房间）
  useEffect(() => {
    if (!activeRoomId) return undefined;
    return registerLeaveHandler(activeRoomId, () => exitRoom(false), {
      persistOnMinimize: true,
    });
  }, [activeRoomId, exitRoom, registerLeaveHandler]);

  // 页面关闭/PWA 切杀前保活清理在房角色与销毁房主房间
  useEffect(() => {
    if (!activeRoomId) return undefined;
    const handlePageHide = () => {
      const curRoom = roomRef.current;
      const curRoomId = curRoom?._id || activeRoomIdRef.current;
      if (!curRoomId || exitingRef.current) return;
      const amCreator = Boolean(
        curRoom && myUserKeyRef.current && curRoom.creatorId === myUserKeyRef.current
      );
      if (!amCreator) {
        musicPavilionService.markAccountLeftRoom(curRoomId);
      } else {
        void musicPavilionService.broadcastRoomClosed(curRoomId).catch(() => {});
      }
      musicPavilionService.keepaliveExitOrCloseRoom(curRoomId, amCreator);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [activeRoomId]);

  // 维护模式开启时立即停止乐音阁播放器、释放 iframe/audio 并断开频道订阅
  useEffect(() => {
    const handleMaintenanceActivated = () => {
      const currentRoomId = roomRef.current?._id || activeRoomIdRef.current;
      bootstrapSeqRef.current += 1;
      exitingRef.current = true;
      if (currentRoomId) {
        toast.error('系统已进入维护模式，当前乐音房即将关闭并销毁', {
          id: 'omnige-maintenance-room-teardown',
          duration: 5000,
        });
      }
      teardownMediaAndState(currentRoomId);
      musicPavilionService.unsubscribeAll();
      if (currentRoomId) {
        notifyRoomClosed(currentRoomId, 'music_pavilion');
        if (locationPathRef.current === getRoomRoute('music_pavilion', currentRoomId)) {
          navigate('/music-pavilion', { replace: true });
        }
      }
      exitingRef.current = false;
    };

    window.addEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    return () => {
      window.removeEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    };
  }, [navigate, notifyRoomClosed, teardownMediaAndState]);

  const ensureRoomJoined = useCallback(
    async (roomId: string, seedPersona: Persona | null) => {
      if (!roomId || !myUserKeyRef.current) return;

      // 若同一房间仍在宿主保活中（例如从缩小悬浮窗点击「回到房间」），直接复用实时会话与播放实例
      if (roomRef.current?._id === roomId && roomStateRef.current) {
        const curRoom = roomRef.current;
        const curState = roomStateRef.current;
        const curTrack = curState.currentIndex >= 0 ? curState.queue[curState.currentIndex] : null;
        const stayMinimized = isRoomMinimizing(roomId);
        registerActiveRoom(
          {
            type: 'music_pavilion',
            roomId,
            roomName: curRoom.name,
            subtitle: curTrack ? `${curTrack.title} · ${curTrack.artist}` : '等待点歌',
            trackTitle: curTrack?.title,
            trackArtist: curTrack?.artist,
            coverUrl: curTrack?.coverUrl || undefined,
            isPlaying: curState.isPlaying,
            isMinimized: stayMinimized,
            isCreator: curRoom.creatorId === myUserKeyRef.current,
            personaCount: getAccountPersonasInRoom(curState.activePersonas, myUserKeyRef.current).length || 1,
          },
          { preserveMinimizedIfActive: true }
        );
        return;
      }

      // 切换房间前先清理旧房间媒体与订阅
      if (roomRef.current?._id && roomRef.current._id !== roomId) {
        await exitRoom(false);
      }

      const seq = ++bootstrapSeqRef.current;
      exitingRef.current = false;
      musicPavilionService.clearAccountLeftRoom(roomId);
      setLoading(true);
      activeRoomIdRef.current = roomId;
      setActiveRoomId(roomId);

      try {
        const detail = await musicPavilionService.getRoomDetails(roomId);
        if (seq !== bootstrapSeqRef.current || exitingRef.current) return;

        if (!detail || !detail.isActive) {
          toast.error('该乐音阁房间不存在或已关闭');
          teardownMediaAndState(roomId);
          notifyRoomClosed(roomId, 'music_pavilion');
          navigate('/music-pavilion', { replace: true });
          return;
        }

        const uid = myUserKeyRef.current;
        setRoom(detail);
        roomRef.current = detail;
        musicPavilionService.seedStateSnapshot(roomId, detail.creatorId, detail.state, true);
        setVolPref(loadPersonalVolPref(roomId, detail.state.unifiedVolume));
        setIsLocalMuted(false);

        let nextState = await musicPavilionService
          .performAction(roomId, detail.creatorId, 'init_state')
          .catch(() => detail.state);

        if (seq !== bootstrapSeqRef.current || exitingRef.current) return;

        if (seedPersona) {
          nextState = await musicPavilionService
            .performAction(roomId, detail.creatorId, 'join_persona', {
              personaId: seedPersona._id,
            })
            .catch(() => {
              const localRes = addOrKeepPersonaInRoom(
                nextState.activePersonas,
                toActivePersonaEntry(seedPersona, uid),
                MAX_ROOM_PERSONAS_PER_ACCOUNT
              );
              return localRes.ok ? { ...nextState, activePersonas: localRes.next } : nextState;
            });

          // 若用户恰在 join_persona 请求在途时点击退出，立刻补发退房清理避免角色残留
          if (seq !== bootstrapSeqRef.current || exitingRef.current) {
            if (detail.creatorId !== uid) {
              void musicPavilionService
                .performAction(roomId, detail.creatorId, 'leave_account')
                .catch(() => {});
            }
            return;
          }
        }

        if (seq !== bootstrapSeqRef.current || exitingRef.current) return;
        setRoomState(nextState);
        roomStateRef.current = nextState;

        const curTrack =
          nextState.currentIndex >= 0 ? nextState.queue[nextState.currentIndex] : null;
        registerActiveRoom(
          {
            type: 'music_pavilion',
            roomId,
            roomName: detail.name,
            subtitle: curTrack ? `${curTrack.title} · ${curTrack.artist}` : '等待点歌',
            trackTitle: curTrack?.title,
            trackArtist: curTrack?.artist,
            coverUrl: curTrack?.coverUrl || undefined,
            progressPct: 0,
            isPlaying: nextState.isPlaying,
            isMinimized: isRoomMinimizing(roomId),
            isCreator: detail.creatorId === uid,
            personaCount: getAccountPersonasInRoom(nextState.activePersonas, uid).length || 1,
          },
          { preserveMinimizedIfActive: true }
        );

        const recentMsgs = await musicPavilionService.fetchMessages(roomId).catch(() => []);
        if (seq !== bootstrapSeqRef.current || exitingRef.current) return;
        setMessages(recentMsgs);

        if (seedPersona) {
          musicPavilionService.subscribeRoom(
            roomId,
            detail.creatorId,
            toActivePersonaEntry(seedPersona, uid),
            {
              onStateChange: (s) => {
                if (roomRef.current?._id !== roomId || exitingRef.current) return;
                applyIncomingState(s);
              },
              onReconnect: () => {
                if (roomRef.current?._id !== roomId || exitingRef.current) return;
                void Promise.all([
                  musicPavilionService.getRoomDetails(roomId),
                  musicPavilionService.fetchMessages(roomId).catch(() => null),
                ])
                  .then(([latest, recentMsgs]) => {
                    if (roomRef.current?._id !== roomId || exitingRef.current) return;
                    if (!latest || !latest.isActive) {
                      toast('房主已解散该乐音阁房间');
                      teardownMediaAndState(roomId);
                      notifyRoomClosed(roomId, 'music_pavilion');
                      if (locationPathRef.current === getRoomRoute('music_pavilion', roomId)) {
                        navigate('/music-pavilion', { replace: true });
                      }
                      return;
                    }
                    setRoom(latest);
                    roomRef.current = latest;
                    musicPavilionService.seedStateSnapshot(roomId, latest.creatorId, latest.state, true);
                    seekLockUntilRef.current = 0;
                    applyIncomingState(latest.state, { force: true });
                    syncPlayerToAuthoritativeTime(true, {
                      overrideState: latest.state,
                      enforcePlayState: true,
                    });
                    if (recentMsgs && recentMsgs.length > 0) {
                      setMessages((prev) => mergeMessagesChronologically(prev, recentMsgs, 120));
                    }
                  })
                  .catch(() => {});
              },
              onPlaybackSync: (beacon) => {
                if (roomRef.current?._id !== roomId || exitingRef.current) return;
                const cur = roomStateRef.current;
                if (!cur || cur.currentIndex < 0) return;
                const track = cur.queue[cur.currentIndex];
                if (
                  !shouldAcceptPlaybackBeacon({
                    beacon,
                    roomId,
                    currentIndex: cur.currentIndex,
                    trackId: track?.id || '',
                    isPlaying: cur.isPlaying,
                    playbackUpdatedAt: cur.playbackUpdatedAt || cur.updatedAt,
                    stateVersion: cur.stateVersion,
                    existingBeacon: liveBeaconRef.current,
                    nowMs: Date.now(),
                  })
                ) {
                  return;
                }
                liveBeaconRef.current = beacon;
                const waiters = resyncWaitersRef.current.slice();
                waiters.forEach((fn) => fn(beacon));
                // 收到房主/播控者实时信标后立即按更紧阈值校准漂移
                if (beacon.isFromHost && !isScrubbingRef.current) {
                  syncPlayerToAuthoritativeTime(false, {
                    playingThresholdSec: 2.2,
                  });
                }
              },
              onPlaybackSyncRequest: (req) => {
                if (roomRef.current?._id !== roomId || exitingRef.current) return;
                if (req.requesterId && req.requesterId === myUserKeyRef.current) return;
                emitPlaybackBeacon({ force: true });
              },
              onRoomClosed: () => {
                if (exitingRef.current || roomRef.current?._id !== roomId) return;
                toast('房主已解散该乐音阁房间');
                teardownMediaAndState(roomId);
                notifyRoomClosed(roomId, 'music_pavilion');
                if (locationPathRef.current === getRoomRoute('music_pavilion', roomId)) {
                  navigate('/music-pavilion', { replace: true });
                }
              },
              onMessage: (msg) => {
                if (roomRef.current?._id !== roomId || exitingRef.current) return;
                setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
              },
            }
          );
          if (detail.creatorId !== uid && nextState.currentIndex >= 0) {
            window.setTimeout(() => {
              if (roomRef.current?._id === roomId && !exitingRef.current) {
                void musicPavilionService.broadcastPlaybackSyncRequest(roomId, {
                  requesterId: uid,
                  requestId: `join-${Date.now()}`,
                });
              }
            }, 600);
          }
        }
      } catch (err) {
        if (seq === bootstrapSeqRef.current) {
          toast.error(err instanceof Error ? err.message : '加载乐音阁房间失败');
        }
      } finally {
        if (seq === bootstrapSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [
      applyIncomingState,
      emitPlaybackBeacon,
      exitRoom,
      isRoomMinimizing,
      navigate,
      notifyRoomClosed,
      registerActiveRoom,
      syncPlayerToAuthoritativeTime,
      teardownMediaAndState,
    ]
  );

  // 同步悬浮卡片元数据（含封面、曲名与整数进度百分比，避免高频重绘）
  const roundedProgressPct =
    duration > 0 ? Math.min(100, Math.max(0, Math.round((playbackTime / duration) * 100))) : 0;
  const currentIsPlaying = Boolean(roomState?.isPlaying);
  const hasActiveRoomState = Boolean(roomState);

  useEffect(() => {
    if (!activeRoomId || !hasActiveRoomState) return;
    updateActiveRoomMeta(activeRoomId, {
      subtitle: currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : '等待点歌',
      trackTitle: currentTrack?.title,
      trackArtist: currentTrack?.artist,
      coverUrl: currentTrack?.coverUrl || undefined,
      progressPct: roundedProgressPct,
      isPlaying: currentIsPlaying,
      personaCount: myJoinedPersonas.length,
    });
  }, [
    activeRoomId,
    currentIsPlaying,
    currentTrack,
    hasActiveRoomState,
    myJoinedPersonas.length,
    roundedProgressPct,
    updateActiveRoomMeta,
  ]);

  // 切歌推进
  const advanceTrack = useCallback(
    async (direction: 'next' | 'prev' | 'auto') => {
      const curRoom = roomRef.current;
      const curState = roomStateRef.current;
      if (!curRoom || !curState || curState.queue.length === 0) return;

      const uid = myUserKeyRef.current;
      const amCreator = Boolean(uid && curRoom.creatorId === uid);
      const amAdmin = getAccountPersonasInRoom(curState.activePersonas, uid).some((p) =>
        curState.admins.includes(p.personaId)
      );
      const allowed = canPerformRoomAction({
        isCreator: amCreator,
        isAdmin: amAdmin,
        mode: curState.musicControlMode,
      });

      if (direction !== 'auto' && !allowed) {
        toast.error(`当前房间仅限${getPermissionModeLabel(curState.musicControlMode)}切歌`);
        return;
      }
      if (!allowed && direction === 'auto') {
        if (curState.loopMode === 'single') {
          if (audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play().then(() => {
              setAutoplayBlocked(false);
            }).catch((err) => {
              if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
            });
          }
          ytPlayerRef.current?.seekTo(0, true);
          ytPlayerRef.current?.playVideo();
        }
        return;
      }

      const nextIdx = getNextQueueTrackIndex({
        currentIndex: curState.currentIndex,
        queueLength: curState.queue.length,
        loopMode: curState.loopMode,
        direction,
      });
      if (nextIdx < 0) return;

      if (direction === 'auto' && curState.loopMode === 'single') {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          void audioRef.current.play().then(() => {
            setAutoplayBlocked(false);
          }).catch((err) => {
            if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
          });
        }
        ytPlayerRef.current?.seekTo(0, true);
        ytPlayerRef.current?.playVideo();
      }

      if (direction === 'auto') {
        if (autoAdvanceInFlightRef.current) return;
        autoAdvanceInFlightRef.current = true;
      }

      seekLockUntilRef.current = 0;
      const attemptToken = `${curState.currentIndex}:${curState.playbackUpdatedAt || curState.updatedAt}`;
      try {
        const nextState = await musicPavilionService
          .performAction(curRoom._id, curRoom.creatorId, 'update_playback', {
            currentIndex: nextIdx,
            baseTime: 0,
            isPlaying: true,
          })
          .catch((err) => {
            // 瞬时网络异常时清空去重标记，确保后台恢复或下一周期可重试自动切歌
            if (direction === 'auto' && lastAutoAdvanceRef.current === attemptToken) {
              lastAutoAdvanceRef.current = '';
            }
            toast.error(err instanceof Error ? err.message : '切歌失败');
            return null;
          });
        if (nextState) {
          applyIncomingState(nextState);
          emitPlaybackBeacon({ overrideState: nextState, overridePos: 0, force: true });
        }
      } finally {
        if (direction === 'auto') {
          autoAdvanceInFlightRef.current = false;
        }
      }
    },
    [applyIncomingState, emitPlaybackBeacon]
  );

  const advanceTrackRef = useRef(advanceTrack);
  useEffect(() => {
    advanceTrackRef.current = advanceTrack;
  }, [advanceTrack]);

  // 直链音频音量同步（取消进行中的渐变并即时应用新音量）
  useEffect(() => {
    cancelVolumeFade();
    applyRawOutputVolume(effectiveVolume, isLocalMuted);
  }, [applyRawOutputVolume, cancelVolumeFade, effectiveVolume, isLocalMuted]);

  const isRoomPlaying = Boolean(roomState?.isPlaying);
  const roomHasState = Boolean(roomState);
  const playbackAnchorKey = useMemo(
    () =>
      getPavilionPlaybackAnchorKey({
        currentIndex: roomState?.currentIndex,
        trackVideoUrl: currentTrackVideoUrl,
        isPlaying: roomState?.isPlaying,
        baseTime: roomState?.baseTime,
        playbackUpdatedAt: roomState?.playbackUpdatedAt,
        updatedAt: roomState?.updatedAt,
      }),
    [
      currentTrackVideoUrl,
      roomState?.baseTime,
      roomState?.currentIndex,
      roomState?.isPlaying,
      roomState?.playbackUpdatedAt,
      roomState?.updatedAt,
    ]
  );

  const prevDirectTrackUrlRef = useRef('');
  const prevDirectPlayingRef = useRef(false);
  useEffect(() => {
    if (!currentIsDirectAudio || !audioRef.current || !roomHasState) return;
    const audio = audioRef.current;
    const shouldBePlaying = Boolean(roomStateRef.current?.isPlaying);
    const trackChanged = prevDirectTrackUrlRef.current !== currentTrackVideoUrl;
    const startedPlaying = shouldBePlaying && !prevDirectPlayingRef.current;
    const stoppedPlaying = !shouldBePlaying && prevDirectPlayingRef.current;
    prevDirectTrackUrlRef.current = currentTrackVideoUrl;
    prevDirectPlayingRef.current = shouldBePlaying;

    if (shouldBePlaying) {
      pauseFadeInFlightRef.current = false;
      syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
      const fadeSec = fadeSecondsRef.current;
      const shouldFadeIn = (trackChanged || startedPlaying) && fadeSec > 0 && !isLocalMutedRef.current;
      if (shouldFadeIn) {
        applyRawOutputVolume(0, false);
      } else {
        applyRawOutputVolume(effectiveVolumeRef.current, isLocalMutedRef.current);
      }
      void audio.play().then(() => {
        setAutoplayBlocked(false);
        if (shouldFadeIn) {
          runVolumeFade(0, effectiveVolumeRef.current, fadeSec);
        }
      }).catch((err) => {
        if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
      });
    } else {
      const fadeSec = fadeSecondsRef.current;
      if (stoppedPlaying && fadeSec > 0 && !isLocalMutedRef.current && !audio.paused) {
        pauseFadeInFlightRef.current = true;
        runVolumeFade(fadeActiveVolRef.current, 0, fadeSec, () => {
          audio.pause();
          syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
          applyRawOutputVolume(effectiveVolumeRef.current, isLocalMutedRef.current);
        });
      } else {
        cancelVolumeFade();
        audio.pause();
        syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
      }
    }
  }, [
    applyRawOutputVolume,
    cancelVolumeFade,
    currentIsDirectAudio,
    currentTrackVideoUrl,
    playbackAnchorKey,
    roomHasState,
    runVolumeFade,
    syncPlayerToAuthoritativeTime,
  ]);

  // YouTube IFrame API 持久化播放器（绝不因离开房间页或切到歌词页而销毁）
  useEffect(() => {
    if (!roomHasState || !currentYtId || !ytContainerRef.current) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
        ytVideoIdLoadedRef.current = '';
        ytReadyRef.current = false;
        ytBufferingRef.current = false;
      }
      ytContainerRef.current?.replaceChildren();
      return;
    }

    let cancelled = false;
    const initPlayer = async () => {
      await loadYouTubeApi();
      const hostEl = ytContainerRef.current;
      if (cancelled || !window.YT?.Player || !hostEl) return;

      if (ytPlayerRef.current && ytVideoIdLoadedRef.current === currentYtId) {
        if (!ytReadyRef.current) return;
        try {
          ytPlayerRef.current.setVolume(Math.round(effectiveVolumeRef.current * 100));
          if (isLocalMutedRef.current) ytPlayerRef.current.mute();
          else ytPlayerRef.current.unMute();
          if (roomStateRef.current?.isPlaying) ytPlayerRef.current.playVideo();
          else ytPlayerRef.current.pauseVideo();
        } catch {
          // ignore
        }
        return;
      }

      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }

      ytReadyRef.current = false;
      ytBufferingRef.current = false;
      hostEl.replaceChildren();
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      hostEl.appendChild(mountEl);

      ytVideoIdLoadedRef.current = currentYtId;
      ytPlayerRef.current = new window.YT.Player(mountEl, {
        width: '100%',
        height: '100%',
        videoId: currentYtId,
        playerVars: {
          autoplay: roomStateRef.current?.isPlaying ? 1 : 0,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          controls: 0,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            ytReadyRef.current = true;
            ytBufferingRef.current = false;
            setPlaybackErrorEntry(null);
            e.target.setVolume(Math.round(effectiveVolumeRef.current * 100));
            if (isLocalMutedRef.current) e.target.mute();
            else e.target.unMute();
            const cur = roomStateRef.current;
            if (cur) {
              const preferred = computeCurrentTarget(cur, Date.now());
              if (preferred.targetTime >= 0.4) {
                try {
                  e.target.seekTo(preferred.targetTime, true);
                  lastDriftSeekAtRef.current = Date.now();
                  seekSettlingUntilRef.current = Date.now() + 1800;
                } catch {
                  // ignore
                }
              }
              setPlaybackTime(preferred.targetTime);
              playbackTimeRef.current = preferred.targetTime;
              if (cur.isPlaying) e.target.playVideo();
              else e.target.pauseVideo();
            }
          },
          onStateChange: (e) => {
            const endedCode = window.YT?.PlayerState?.ENDED ?? 0;
            const playingCode = window.YT?.PlayerState?.PLAYING ?? 1;
            const pausedCode = window.YT?.PlayerState?.PAUSED ?? 2;
            const bufferingCode = 3;
            if (e.data === bufferingCode) {
              ytBufferingRef.current = true;
              return;
            }
            if (e.data === playingCode) {
              ytBufferingRef.current = false;
              setAutoplayBlocked(false);
              if (!roomStateRef.current?.isPlaying && !pauseFadeInFlightRef.current) {
                try {
                  e.target.pauseVideo();
                } catch {
                  // ignore
                }
                return;
              }
              // 缓冲完成起播瞬间立即核对一次漂移，避免长时间缓冲导致落后房间进度
              syncPlayerToAuthoritativeTime(false, { playingThresholdSec: 2.2 });
              return;
            }
            if (e.data === pausedCode) {
              ytBufferingRef.current = false;
              return;
            }
            if (e.data === endedCode) {
              ytBufferingRef.current = false;
              const cur = roomStateRef.current;
              const token = `${cur?.currentIndex}:${cur?.playbackUpdatedAt || cur?.updatedAt}`;
              if (lastAutoAdvanceRef.current !== token) {
                lastAutoAdvanceRef.current = token;
                void advanceTrackRef.current('auto');
              }
            }
          },
          onError: (e) => {
            ytBufferingRef.current = false;
            const info = classifyYouTubePlayerError(e.data);
            setPlaybackErrorEntry({
              trackKey: currentTrackKeyRef.current,
              message: info.message,
            });
          },
        },
      });
    };

    void initPlayer();
    return () => {
      cancelled = true;
    };
  }, [computeCurrentTarget, currentYtId, roomHasState, syncPlayerToAuthoritativeTime, ytRetryNonce]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !currentYtId || !ytReadyRef.current) return;
    const volPct = Math.round(effectiveVolume * 100);
    const prev = lastYtVolAppliedRef.current;
    if (prev && prev.volPct === volPct && prev.muted === isLocalMuted) return;
    lastYtVolAppliedRef.current = { volPct, muted: isLocalMuted };
    try {
      p.setVolume(volPct);
      if (isLocalMuted) p.mute();
      else p.unMute();
    } catch {
      // player may not be ready yet
    }
  }, [currentYtId, effectiveVolume, isLocalMuted]);

  const prevYtIdRef = useRef('');
  const prevYtPlayingRef = useRef(false);
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !currentYtId || !roomHasState || !ytReadyRef.current) return;
    const shouldBePlaying = Boolean(roomStateRef.current?.isPlaying);
    const trackChanged = prevYtIdRef.current !== currentYtId;
    const startedPlaying = shouldBePlaying && !prevYtPlayingRef.current;
    const stoppedPlaying = !shouldBePlaying && prevYtPlayingRef.current;
    prevYtIdRef.current = currentYtId;
    prevYtPlayingRef.current = shouldBePlaying;

    try {
      const fadeSec = fadeSecondsRef.current;
      if (shouldBePlaying) {
        pauseFadeInFlightRef.current = false;
        syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
        p.playVideo();
        if ((trackChanged || startedPlaying) && fadeSec > 0 && !isLocalMutedRef.current) {
          runVolumeFade(0, effectiveVolumeRef.current, fadeSec);
        }
      } else if (stoppedPlaying && fadeSec > 0 && !isLocalMutedRef.current) {
        pauseFadeInFlightRef.current = true;
        runVolumeFade(fadeActiveVolRef.current, 0, fadeSec, () => {
          try {
            p.pauseVideo();
          } catch {
            // ignore
          }
          syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
          applyRawOutputVolume(effectiveVolumeRef.current, isLocalMutedRef.current);
        });
      } else {
        cancelVolumeFade();
        p.pauseVideo();
        syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
      }
    } catch {
      // ignore
    }
  }, [
    applyRawOutputVolume,
    cancelVolumeFade,
    currentYtId,
    playbackAnchorKey,
    roomHasState,
    runVolumeFade,
    syncPlayerToAuthoritativeTime,
  ]);

  // 页面从后台/息屏/断网重连切回前台时立即对齐权威播放时间轴并核对房间状态与聊天补齐
  const lastResumeResyncAtRef = useRef(0);
  useEffect(() => {
    if (!roomHasState) return undefined;
    const checkAuthoritativeEnd = (stateOverride?: MusicPavilionState | null) => {
      const targetState = stateOverride ?? roomStateRef.current;
      const curRoom = roomRef.current;
      if (!curRoom || !targetState || !targetState.isPlaying) return;
      const uid = myUserKeyRef.current;
      const amCreator = Boolean(uid && curRoom.creatorId === uid);
      const amAdmin = getAccountPersonasInRoom(targetState.activePersonas, uid).some((p) =>
        targetState.admins.includes(p.personaId)
      );
      const canCtrl = canPerformRoomAction({
        isCreator: amCreator,
        isAdmin: amAdmin,
        mode: targetState.musicControlMode,
      });
      const activeTrack = targetState.queue[targetState.currentIndex];
      const dur =
        durationRef.current > 0
          ? durationRef.current
          : activeTrack?.durationSeconds && activeTrack.durationSeconds > 0
            ? activeTrack.durationSeconds
            : currentTrackDurationRef.current || 0;
      const authTime = computeCurrentTarget(targetState, Date.now()).targetTime;
      const token = `${targetState.currentIndex}:${targetState.playbackUpdatedAt || targetState.updatedAt}`;
      if (
        shouldAdvancePavilionFromAuthoritativeClock({
          isPlaying: Boolean(targetState.isPlaying),
          canControl: canCtrl,
          inFlight: autoAdvanceInFlightRef.current,
          smoothedTime: playbackTimeRef.current,
          authoritativeTime: authTime,
          duration: dur,
          currentToken: token,
          lastAdvanceToken: lastAutoAdvanceRef.current,
          graceSec: 0.6,
        })
      ) {
        lastAutoAdvanceRef.current = token;
        void advanceTrackRef.current('auto');
      }
    };

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      checkAuthoritativeEnd();
      syncPlayerToAuthoritativeTime(true);
      if (roomStateRef.current?.isPlaying && audioRef.current && currentIsDirectAudio) {
        void audioRef.current.play().then(() => {
          setAutoplayBlocked(false);
        }).catch((err) => {
          if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
        });
      }
      const curRoom = roomRef.current;
      if (curRoom && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const now = Date.now();
        if (shouldThrottleResync(lastResumeResyncAtRef.current, now)) return;
        lastResumeResyncAtRef.current = now;
        void Promise.all([
          musicPavilionService.getRoomDetails(curRoom._id),
          musicPavilionService.fetchMessages(curRoom._id).catch(() => null),
        ])
          .then(([latest, recentMsgs]) => {
            if (roomRef.current?._id !== curRoom._id) return;
            if (!latest || !latest.isActive) {
              toast('房主已解散该乐音阁房间');
              teardownMediaAndState(curRoom._id);
              notifyRoomClosed(curRoom._id, 'music_pavilion');
              if (locationPathRef.current === getRoomRoute('music_pavilion', curRoom._id)) {
                navigate('/music-pavilion', { replace: true });
              }
              return;
            }
            setRoom(latest);
            roomRef.current = latest;
            musicPavilionService.seedStateSnapshot(curRoom._id, latest.creatorId, latest.state, true);
            seekLockUntilRef.current = 0;
            applyIncomingState(latest.state, { force: true });
            checkAuthoritativeEnd(latest.state);
            syncPlayerToAuthoritativeTime(true, {
              overrideState: latest.state,
              enforcePlayState: true,
            });
            if (recentMsgs && recentMsgs.length > 0) {
              setMessages((prev) => mergeMessagesChronologically(prev, recentMsgs, 120));
            }
          })
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);
    window.addEventListener(APP_RESUME_EVENT, handleResume);
    window.addEventListener('pageshow', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
      window.removeEventListener(APP_RESUME_EVENT, handleResume);
      window.removeEventListener('pageshow', handleResume);
    };
  }, [
    applyIncomingState,
    computeCurrentTarget,
    currentIsDirectAudio,
    navigate,
    notifyRoomClosed,
    roomHasState,
    syncPlayerToAuthoritativeTime,
    teardownMediaAndState,
  ]);

  const resumeAudioPlayback = useCallback(async () => {
    const audio = audioRef.current;
    if (audio && currentIsDirectAudio) {
      try {
        await audio.play();
        setAutoplayBlocked(false);
      } catch (err) {
        if (isAutoplayNotAllowedError(err)) {
          setAutoplayBlocked(true);
        } else {
          toast.error('音频恢复播放失败，请稍后重试');
        }
      }
    }
    try {
      if (ytPlayerRef.current && roomStateRef.current?.isPlaying) {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.playVideo();
        setAutoplayBlocked(false);
      }
    } catch {
      // ignore yt errors
    }
  }, [currentIsDirectAudio]);

  // iOS Safari / PWA 首次用户手势自动尝试解锁音频播放
  useEffect(() => {
    if (!autoplayBlocked) return undefined;
    const handleGesture = () => {
      void resumeAudioPlayback();
    };
    window.addEventListener('pointerdown', handleGesture, { once: true, passive: true });
    window.addEventListener('touchend', handleGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('touchend', handleGesture);
    };
  }, [autoplayBlocked, resumeAudioPlayback]);

  // 播放时钟刷新、平滑防回跳、曲尾淡出与后台兜底自动切歌（不依赖详情页是否挂载）
  useEffect(() => {
    if (!roomHasState || !currentTrackKey) return undefined;
    const timer = window.setInterval(() => {
      syncPlayerToAuthoritativeTime(false);
      if (isScrubbingRef.current) return;
      const cur = roomStateRef.current;
      const isPlayingNow = Boolean(cur?.isPlaying);
      const fallbackDur = currentTrackDurationRef.current || 0;
      const now = Date.now();
      const settlingSeek = now < seekSettlingUntilRef.current;
      let rawTime = playbackTimeRef.current;
      let rawDur = fallbackDur;

      if (currentIsDirectAudio && audioRef.current) {
        if (!settlingSeek || !audioRef.current.seeking) {
          rawTime = audioRef.current.currentTime || 0;
        }
        rawDur =
          audioRef.current.duration && Number.isFinite(audioRef.current.duration)
            ? audioRef.current.duration
            : fallbackDur;
      } else if (currentYtId && ytPlayerRef.current && ytReadyRef.current) {
        try {
          const ytTime = ytPlayerRef.current.getCurrentTime();
          if (Number.isFinite(ytTime) && (!settlingSeek || Math.abs(ytTime - playbackTimeRef.current) <= 2.5)) {
            rawTime = ytTime;
          }
          const ytDur = ytPlayerRef.current.getDuration();
          rawDur = ytDur && Number.isFinite(ytDur) && ytDur > 0 ? ytDur : fallbackDur;
        } catch {
          // ignore transient iframe read failures
        }
      } else if (cur) {
        rawTime = computeCurrentTarget(cur, now).targetTime;
      }

      const smoothedTime = smoothPlaybackTimeTick({
        previousTime: playbackTimeRef.current,
        incomingTime: rawTime,
        isPlaying: isPlayingNow,
        duration: rawDur,
      });

      if (Math.abs(smoothedTime - playbackTimeRef.current) >= 0.08) {
        playbackTimeRef.current = smoothedTime;
        setPlaybackTime(smoothedTime);
      }
      if (Math.abs(rawDur - durationRef.current) >= 0.2) {
        durationRef.current = rawDur;
        setDuration(rawDur);
      }

      // 房主/播控者在稳定播放时周期性广播低频实时信标，保证新进房与跨端时钟零偏差对齐
      if (cur && isPlayingNow && !ytBufferingRef.current) {
        emitPlaybackBeacon({ overrideState: cur, overridePos: smoothedTime });
      }

      // 曲尾自然淡出（仅支持程序化音量控制的音源）
      if (
        isPlayingNow &&
        !isLocalMutedRef.current &&
        fadeSecondsRef.current > 0 &&
        fadeTimerRef.current === null &&
        !pauseFadeInFlightRef.current &&
        rawDur > fadeSecondsRef.current + 1 &&
        (currentIsDirectAudio || Boolean(currentYtId))
      ) {
        const remaining = rawDur - smoothedTime;
        if (remaining <= fadeSecondsRef.current && remaining >= 0) {
          const mult = computeFadeOutMultiplier(remaining, fadeSecondsRef.current);
          applyRawOutputVolume(effectiveVolumeRef.current * mult, false);
        }
      }

      // 后台/无原生 ended 事件（如 B站 iframe 或被浏览器节流的标签页）自动切歌兜底
      if (cur) {
        const token = `${cur.currentIndex}:${cur.playbackUpdatedAt || cur.updatedAt}`;
        const authTime = computeCurrentTarget(cur, now).targetTime;
        const effectiveAdvanceTime = Math.max(smoothedTime, authTime);
        if (
          shouldTriggerFallbackAutoAdvance({
            isPlaying: isPlayingNow,
            currentTime: effectiveAdvanceTime,
            duration: rawDur,
            currentToken: token,
            lastAdvanceToken: lastAutoAdvanceRef.current,
            graceSec: 0.6,
          }) &&
          !autoAdvanceInFlightRef.current
        ) {
          lastAutoAdvanceRef.current = token;
          void advanceTrackRef.current('auto');
        }
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [
    applyRawOutputVolume,
    computeCurrentTarget,
    currentIsDirectAudio,
    currentTrackKey,
    currentYtId,
    emitPlaybackBeacon,
    roomHasState,
    syncPlayerToAuthoritativeTime,
  ]);

  const togglePlay = useCallback(async () => {
    const curRoom = roomRef.current;
    const curState = roomStateRef.current;
    if (!curRoom || !curState || curState.currentIndex < 0 || !curState.queue[curState.currentIndex]) {
      return;
    }
    if (!canControlMusic) {
      toast.error(`当前房间仅限${getPermissionModeLabel(curState.musicControlMode)}控制播放`);
      return;
    }
    let liveTime = playbackTimeRef.current;
    if (audioRef.current && Number.isFinite(audioRef.current.currentTime)) {
      liveTime = audioRef.current.currentTime;
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        const ytTime = ytPlayerRef.current.getCurrentTime();
        if (Number.isFinite(ytTime) && ytTime >= 0) liveTime = ytTime;
      } catch {
        // fallback to latest tracked time
      }
    }
    seekLockUntilRef.current = 0;
    const nextState = await musicPavilionService
      .performAction(curRoom._id, curRoom.creatorId, 'update_playback', {
        isPlaying: !curState.isPlaying,
        baseTime: Math.max(0, liveTime),
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '操作失败');
        return null;
      });
    if (nextState) {
      applyIncomingState(nextState);
      emitPlaybackBeacon({ overrideState: nextState, overridePos: Math.max(0, liveTime), force: true });
    }
  }, [applyIncomingState, canControlMusic, emitPlaybackBeacon]);

  const togglePlayFromCard = useCallback(async () => {
    if (!currentTrack) return;
    if (canControlMusic) {
      await togglePlay();
    } else {
      setIsLocalMuted((m) => {
        const next = !m;
        toast(next ? '已静音本机乐音阁声音' : '已恢复本机乐音阁声音', { icon: next ? '🔇' : '🎵' });
        return next;
      });
    }
  }, [canControlMusic, currentTrack, togglePlay]);

  const seek = useCallback(
    async (sec: number) => {
      const curRoom = roomRef.current;
      const curState = roomStateRef.current;
      if (!curRoom || !curState || !Number.isFinite(sec)) return;
      if (!canControlProgress) {
        toast.error(`当前房间仅限${getPermissionModeLabel(curState.progressControlMode)}拖动进度条`);
        return;
      }
      const maxDur = resolveMaxDuration();
      const clampedSec = clampSeekTime(sec, maxDur);

      seekLockUntilRef.current = Date.now() + 2500;
      seekSettlingUntilRef.current = Date.now() + 1800;
      lastDriftSeekAtRef.current = Date.now();
      setPlaybackTime(clampedSec);
      playbackTimeRef.current = clampedSec;
      if (audioRef.current) audioRef.current.currentTime = clampedSec;
      if (ytReadyRef.current) {
        try {
          ytPlayerRef.current?.seekTo(clampedSec, true);
        } catch {
          // ignore player seek errors during transitions
        }
      }
      try {
        let nextState: MusicPavilionState;
        try {
          nextState = await musicPavilionService.performAction(
            curRoom._id,
            curRoom.creatorId,
            'seek_playback',
            { baseTime: clampedSec }
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('不支持的乐音阁操作')) {
            nextState = await musicPavilionService.performAction(
              curRoom._id,
              curRoom.creatorId,
              'update_playback',
              { baseTime: clampedSec }
            );
          } else {
            throw err;
          }
        }
        applyIncomingState(nextState);
        emitPlaybackBeacon({ overrideState: nextState, overridePos: clampedSec, force: true });
      } catch (err) {
        seekLockUntilRef.current = 0;
        syncPlayerToAuthoritativeTime(true);
        toast.error(err instanceof Error ? err.message : '同步进度条失败');
      }
    },
    [applyIncomingState, canControlProgress, emitPlaybackBeacon, resolveMaxDuration, syncPlayerToAuthoritativeTime]
  );

  const setScrubbing = useCallback((scrubbing: boolean) => {
    isScrubbingRef.current = scrubbing;
  }, []);

  const retryCurrentTrack = useCallback(() => {
    setPlaybackErrorEntry(null);
    if (currentIsDirectAudio && audioRef.current) {
      try {
        audioRef.current.load();
        syncPlayerToAuthoritativeTime(true);
        if (roomStateRef.current?.isPlaying) {
          void audioRef.current.play().then(() => {
            setAutoplayBlocked(false);
          }).catch((err) => {
            if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
          });
        }
      } catch {
        // ignore
      }
      return;
    }
    if (currentYtId) {
      ytVideoIdLoadedRef.current = '';
      setYtRetryNonce((n) => n + 1);
    }
  }, [currentIsDirectAudio, currentYtId, syncPlayerToAuthoritativeTime]);

  const setPersonalVolume = useCallback((val: number) => {
    const nextPref = applyPersonalVolumeChange(val);
    setVolPref(nextPref);
    setIsLocalMuted(val <= 0);
    if (roomRef.current?._id) savePersonalVolPref(roomRef.current._id, nextPref);
  }, []);

  const resetToUnified = useCallback(() => {
    const unified = roomStateRef.current?.unifiedVolume ?? DEFAULT_UNIFIED_VOLUME;
    const nextPref = resetToUnifiedVolume(unified);
    setVolPref(nextPref);
    setIsLocalMuted(false);
    if (roomRef.current?._id) savePersonalVolPref(roomRef.current._id, nextPref);
    toast.success('已恢复跟随房间统一音量');
  }, []);

  const toggleLocalMute = useCallback(() => {
    setIsLocalMuted((m) => !m);
  }, []);

  // 判断持久化固定媒体视口是否应贴合展示在当前房间舞台槽位内
  const isOnActiveRoomRoute = Boolean(
    activeRoomId && location.pathname === getRoomRoute('music_pavilion', activeRoomId)
  );
  const shouldDockVisibly = Boolean(
    isOnActiveRoomRoute && stageSlotEl && stageMediaVisible && currentTrack
  );

  // 直接通过 DOM 样式 + ResizeObserver/scroll 同步位置，零滚动卡顿、零 iframe 重载
  useEffect(() => {
    const surface = mediaSurfaceRef.current;
    if (!surface) return undefined;

    const applyHidden = () => {
      surface.style.top = '';
      surface.style.left = '';
      surface.style.right = '0px';
      surface.style.bottom = '0px';
      surface.style.width = '260px';
      surface.style.height = '148px';
      surface.style.opacity = '0.01';
      surface.style.pointerEvents = 'none';
      surface.style.zIndex = '-1';
      surface.style.borderRadius = '0px';
    };

    if (!shouldDockVisibly || !stageSlotEl) {
      applyHidden();
      return undefined;
    }

    const syncRect = () => {
      if (!stageSlotEl.isConnected) {
        applyHidden();
        return;
      }
      const rect = stageSlotEl.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 20) {
        applyHidden();
        return;
      }
      const transitionHost = stageSlotEl.closest('[data-route-transition-container="true"]');
      const roomReadyHost = stageSlotEl.closest('[data-room-ready-container="true"]');
      let syncedOpacity = 1;
      if (transitionHost) {
        const parsed = Number.parseFloat(window.getComputedStyle(transitionHost).opacity || '1');
        if (Number.isFinite(parsed)) {
          syncedOpacity *= Math.min(1, Math.max(0, parsed));
        }
      }
      if (roomReadyHost) {
        const parsedReady = Number.parseFloat(window.getComputedStyle(roomReadyHost).opacity || '1');
        if (Number.isFinite(parsedReady)) {
          syncedOpacity *= Math.min(1, Math.max(0, parsedReady));
        }
      }
      surface.style.right = '';
      surface.style.bottom = '';
      surface.style.top = `${Math.round(rect.top)}px`;
      surface.style.left = `${Math.round(rect.left)}px`;
      surface.style.width = `${Math.round(rect.width)}px`;
      surface.style.height = `${Math.round(rect.height)}px`;
      surface.style.opacity = String(syncedOpacity);
      surface.style.pointerEvents = syncedOpacity > 0.25 ? 'auto' : 'none';
      surface.style.zIndex = '20';
      surface.style.borderRadius = '16px';
    };

    syncRect();

    // 兼容路由进场/展开 AnimatePresence 的平滑尺寸与透明度跟随
    let rafId = 0;
    const startTs = performance.now();
    const followTransition = (now: number) => {
      syncRect();
      if (now - startTs < 460) {
        rafId = window.requestAnimationFrame(followTransition);
      }
    };
    rafId = window.requestAnimationFrame(followTransition);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncRect) : null;
    ro?.observe(stageSlotEl);
    window.addEventListener('resize', syncRect);
    window.addEventListener('scroll', syncRect, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', syncRect);
      window.removeEventListener('scroll', syncRect, true);
    };
  }, [shouldDockVisibly, stageSlotEl]);

  const canFadeCurrentSource = useMemo(
    () =>
      supportsProgrammaticVolumeFade(
        currentIsDirectAudio ? 'audio' : currentYtId ? 'youtube' : currentBiliId ? 'bilibili' : 'external'
      ),
    [currentBiliId, currentIsDirectAudio, currentYtId]
  );

  const registerStageSlot = useCallback((el: HTMLDivElement | null) => {
    setStageSlotEl(el);
  }, []);

  const playbackContextValue = useMemo<MusicPavilionPlaybackContextValue>(
    () => ({
      activeRoomId,
      room,
      roomState,
      messages,
      loading,
      currentTrack,
      volPref,
      effectiveVolume,
      isLocalMuted,
      fadeSeconds,
      canFadeCurrentSource,
      canControlProgress,
      playbackError,
      autoplayBlocked: autoplayBlocked && isRoomPlaying,
      isResyncing,
      ensureRoomJoined,
      setRoomStateDirect: setRoomStateGuarded,
      exitRoom,
      registerStageSlot,
      setStageMediaVisible,
      togglePlay,
      togglePlayFromCard,
      seek,
      advanceTrack,
      setPersonalVolume,
      resetToUnifiedVolume: resetToUnified,
      toggleLocalMute,
      setFadeSeconds,
      setScrubbing,
      retryCurrentTrack,
      resyncPlayback,
      resumeAudioPlayback,
    }),
    [
      activeRoomId,
      advanceTrack,
      autoplayBlocked,
      canControlProgress,
      canFadeCurrentSource,
      currentTrack,
      effectiveVolume,
      ensureRoomJoined,
      exitRoom,
      fadeSeconds,
      isLocalMuted,
      isResyncing,
      isRoomPlaying,
      loading,
      messages,
      playbackError,
      registerStageSlot,
      resetToUnified,
      resumeAudioPlayback,
      resyncPlayback,
      retryCurrentTrack,
      room,
      roomState,
      seek,
      setFadeSeconds,
      setPersonalVolume,
      setRoomStateGuarded,
      setScrubbing,
      toggleLocalMute,
      togglePlay,
      togglePlayFromCard,
      volPref,
    ]
  );

  const clockContextValue = useMemo<MusicPavilionClockContextValue>(
    () => ({ playbackTime, duration }),
    [duration, playbackTime]
  );

  return (
    <MusicPavilionPlaybackContext.Provider value={playbackContextValue}>
      <MusicPavilionClockContext.Provider value={clockContextValue}>
        {children}
      </MusicPavilionClockContext.Provider>

      {/* 持久化直链音频节点（缩小离开房间不中断，兼容 iOS 内联与自动预加载） */}
      {currentIsDirectAudio && currentTrack && (
        <audio
          ref={audioRef}
          src={currentTrack.videoUrl}
          playsInline
          preload="auto"
          onPlay={(e) => {
            if (!roomStateRef.current?.isPlaying && !pauseFadeInFlightRef.current) {
              e.currentTarget.pause();
            }
          }}
          onEnded={() => {
            const cur = roomStateRef.current;
            const token = `${cur?.currentIndex}:${cur?.playbackUpdatedAt || cur?.updatedAt}`;
            if (lastAutoAdvanceRef.current !== token && !autoAdvanceInFlightRef.current) {
              lastAutoAdvanceRef.current = token;
              void advanceTrack('auto');
            }
          }}
          onLoadedMetadata={() => {
            setPlaybackErrorEntry(null);
            if (audioRef.current?.duration && Number.isFinite(audioRef.current.duration)) {
              setDuration(audioRef.current.duration);
              durationRef.current = audioRef.current.duration;
            }
            syncPlayerToAuthoritativeTime(true, { enforcePlayState: true });
            if (roomStateRef.current?.isPlaying) {
              void audioRef.current?.play().then(() => {
                setAutoplayBlocked(false);
              }).catch((err) => {
                if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
              });
            }
          }}
          onCanPlay={() => setPlaybackErrorEntry(null)}
          onError={() =>
            setPlaybackErrorEntry({
              trackKey: currentTrackKeyRef.current,
              message: '音频直链加载失败，请检查链接或重试',
            })
          }
          className="hidden"
        />
      )}

      {/* 持久化舞台媒体宿主：在房间视频页精确贴合槽位，在歌词页或缩小时切至后台保活 */}
      {currentTrack && (
        <div
          ref={mediaSurfaceRef}
          data-music-pavilion-host="true"
          aria-hidden={!shouldDockVisibly}
          className="fixed overflow-hidden bg-slate-950"
          style={{
            right: '0px',
            bottom: '0px',
            width: '260px',
            height: '148px',
            opacity: 0.01,
            pointerEvents: 'none',
            zIndex: -1,
          }}
        >
          {currentYtId ? (
            <div
              ref={ytContainerRef}
              className="w-full h-full bg-black [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:border-0"
            />
          ) : currentBiliId ? (
            <iframe
              key={currentBiliId}
              title={currentTrack.title}
              src={biliEmbedSrc}
              referrerPolicy="no-referrer"
              className="w-full h-full border-0 bg-black"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <div className="w-full h-full flex flex-row items-center justify-center gap-4 px-5 py-4 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-950 text-white">
              {currentTrack.coverUrl ? (
                <img
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 sm:w-28 sm:h-28 lg:w-32 lg:h-32 rounded-2xl object-cover shadow-lg shrink-0"
                />
              ) : (
                <div className="w-20 h-20 sm:w-28 sm:h-28 lg:w-32 lg:h-32 rounded-2xl bg-indigo-500/20 flex items-center justify-center shrink-0">
                  <Disc3
                    className={`w-10 h-10 sm:w-12 sm:h-12 text-indigo-300 ${
                      roomState?.isPlaying ? 'animate-spin' : ''
                    }`}
                    style={{ animationDuration: '6s' }}
                  />
                </div>
              )}
              <div className="text-left min-w-0 max-w-sm">
                <p className="text-sm sm:text-base lg:text-lg font-bold truncate">
                  {currentTrack.title}
                </p>
                <p className="text-xs sm:text-sm text-indigo-200/80 mt-1 truncate">
                  {currentTrack.artist}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </MusicPavilionPlaybackContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function useMusicPavilionPlayback(): MusicPavilionPlaybackContextValue {
  const ctx = useContext(MusicPavilionPlaybackContext);
  if (!ctx) {
    throw new Error('useMusicPavilionPlayback 必须在 MusicPavilionPlaybackProvider 内使用');
  }
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useMusicPavilionClock(): MusicPavilionClockContextValue {
  return useContext(MusicPavilionClockContext);
}
