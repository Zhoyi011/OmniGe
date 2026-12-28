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
  getAccountPersonasInRoom,
  getNextQueueTrackIndex,
  getPavilionPlaybackAnchorKey,
  getPermissionModeLabel,
  getRoomRoute,
  isRoomNotFoundOrClosedError,
  resetToUnifiedVolume,
  resolveEffectiveVolume,
  shouldAcceptIncomingPavilionState,
  shouldCorrectPlaybackDrift,
  shouldSkipAutoDriftSeek,
  type ActivePersonaEntry,
  type PavilionTrack,
  type VolumePreferenceState,
} from '../utils/musicPavilionHelpers';
import { hasVolumeDelta, isAutoplayNotAllowedError } from '../utils/voiceRoomHelpers';
import { extractBilibiliBvid, extractYouTubeVideoId } from '../services/musicApi';
import { buildBilibiliEmbedUrl } from '../utils/watchPartyParser';
import { MAINTENANCE_ACTIVATED_EVENT } from '../utils/maintenanceHelpers';
import { APP_RESUME_EVENT } from '../services/authLifecycleService';
import {
  mergeMessagesChronologically,
  shouldThrottleResync,
} from '../services/socketResilience';

export interface YTPlayerHandle {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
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
  canControlProgress: boolean;
  playbackError: string | null;
  autoplayBlocked: boolean;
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
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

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
  const locationPathRef = useRef(location.pathname);
  const playbackTimeRef = useRef(playbackTime);
  const durationRef = useRef(duration);
  const seekLockUntilRef = useRef(0);
  const isScrubbingRef = useRef(false);
  const lastDriftSeekAtRef = useRef(0);
  const lastYtVolAppliedRef = useRef<{ volPct: number; muted: boolean } | null>(null);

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

  const applyIncomingState = useCallback((incoming: MusicPavilionState) => {
    const prev = roomStateRef.current;
    const sameRoom = !prev || prev.roomId === incoming.roomId;
    if (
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
      return;
    }
    roomStateRef.current = incoming;
    setRoomState(incoming);
  }, []);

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
    try {
      const ytDur = ytPlayerRef.current?.getDuration();
      if (typeof ytDur === 'number' && Number.isFinite(ytDur) && ytDur > 0) return ytDur;
    } catch {
      // ignore
    }
    return currentTrackDurationRef.current > 0 ? currentTrackDurationRef.current : 0;
  }, []);

  const syncPlayerToAuthoritativeTime = useCallback(
    (force = false) => {
      const cur = roomStateRef.current;
      if (!cur || cur.currentIndex < 0 || !cur.queue[cur.currentIndex]) return;
      if (isScrubbingRef.current) return;
      const now = Date.now();
      const seekLocked = now < seekLockUntilRef.current;
      if (seekLocked) return;
      if (!force && now - lastDriftSeekAtRef.current < 2000) return;

      const maxDur = resolveMaxDuration();
      const target = computeAuthoritativePlaybackTime({
        baseTime: cur.baseTime,
        updatedAt: cur.playbackUpdatedAt || cur.updatedAt,
        isPlaying: cur.isPlaying,
        nowMs: now,
        maxDuration: maxDur,
        clockOffsetMs: musicPavilionService.getServerClockOffsetMs(),
      });

      const audio = audioRef.current;
      if (audio && audio.readyState >= 1) {
        if (shouldSkipAutoDriftSeek({ force, readyState: audio.readyState, seeking: audio.seeking })) {
          return;
        }
        const localTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        const shouldSeek = force
          ? Math.abs(target - localTime) > 0.45
          : shouldCorrectPlaybackDrift({
              localTime,
              targetTime: target,
              isPlaying: cur.isPlaying,
              isScrubbing: isScrubbingRef.current,
              seekLocked,
            }).shouldSeek;
        if (shouldSeek) {
          try {
            audio.currentTime = target;
            lastDriftSeekAtRef.current = now;
            setPlaybackTime(target);
            playbackTimeRef.current = target;
          } catch {
            // ignore seek failure while media transitions
          }
        }
        return;
      }

      const yt = ytPlayerRef.current;
      if (yt) {
        try {
          const localTime = yt.getCurrentTime();
          if (!Number.isFinite(localTime)) return;
          const shouldSeek = force
            ? Math.abs(target - localTime) > 0.8
            : shouldCorrectPlaybackDrift({
                localTime,
                targetTime: target,
                isPlaying: cur.isPlaying,
                isScrubbing: isScrubbingRef.current,
                seekLocked,
              }).shouldSeek;
          if (shouldSeek) {
            yt.seekTo(target, true);
            lastDriftSeekAtRef.current = now;
            setPlaybackTime(target);
            playbackTimeRef.current = target;
          }
        } catch {
          // player may not be ready yet
        }
      }
    },
    [resolveMaxDuration]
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
  useEffect(() => {
    effectiveVolumeRef.current = effectiveVolume;
  }, [effectiveVolume]);
  useEffect(() => {
    isLocalMutedRef.current = isLocalMuted;
  }, [isLocalMuted]);

  const teardownMediaAndState = useCallback((targetRoomId?: string | null) => {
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
    }
    ytContainerRef.current?.replaceChildren();

    if (targetRoomId) {
      musicPavilionService.unsubscribeRoom(targetRoomId);
    }

    roomRef.current = null;
    roomStateRef.current = null;
    setActiveRoomId(null);
    setRoom(null);
    setRoomState(null);
    setMessages([]);
    setPlaybackTime(0);
    setDuration(0);
    setPlaybackErrorEntry(null);
    setAutoplayBlocked(false);
    seekLockUntilRef.current = 0;
    isScrubbingRef.current = false;
    lastDriftSeekAtRef.current = 0;
    setStageSlotEl(null);
    setStageMediaVisible(false);
    setLoading(false);
  }, []);

  const resyncPlayback = useCallback(async () => {
    const curRoom = roomRef.current;
    if (!curRoom) return;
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
      seekLockUntilRef.current = 0;
      applyIncomingState(detail.state);
      syncPlayerToAuthoritativeTime(true);
      toast.success('已同步到房间最新进度', { id: 'omnige-mp-resync' });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '同步房间进度失败');
    }
  }, [applyIncomingState, navigate, notifyRoomClosed, syncPlayerToAuthoritativeTime, teardownMediaAndState]);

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
                    seekLockUntilRef.current = 0;
                    applyIncomingState(latest.state);
                    syncPlayerToAuthoritativeTime(true);
                    if (recentMsgs && recentMsgs.length > 0) {
                      setMessages((prev) => mergeMessagesChronologically(prev, recentMsgs, 120));
                    }
                  })
                  .catch(() => {});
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

      seekLockUntilRef.current = 0;
      const nextState = await musicPavilionService
        .performAction(curRoom._id, curRoom.creatorId, 'update_playback', {
          currentIndex: nextIdx,
          baseTime: 0,
          isPlaying: true,
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : '切歌失败');
          return null;
        });
      if (nextState) applyIncomingState(nextState);
    },
    [applyIncomingState]
  );

  const advanceTrackRef = useRef(advanceTrack);
  useEffect(() => {
    advanceTrackRef.current = advanceTrack;
  }, [advanceTrack]);

  // 直链音频音量同步（仅变化时写入 DOM，绝不触碰播放进度）
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (hasVolumeDelta(audio.volume, effectiveVolume, 0.002)) {
      audio.volume = effectiveVolume;
    }
    if (audio.muted !== isLocalMuted) {
      audio.muted = isLocalMuted;
    }
  }, [effectiveVolume, isLocalMuted]);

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

  useEffect(() => {
    if (!currentIsDirectAudio || !audioRef.current || !roomHasState) return;
    const audio = audioRef.current;
    if (hasVolumeDelta(audio.volume, effectiveVolumeRef.current, 0.002)) {
      audio.volume = effectiveVolumeRef.current;
    }
    syncPlayerToAuthoritativeTime(true);
    if (roomStateRef.current?.isPlaying) {
      void audio.play().then(() => {
        setAutoplayBlocked(false);
      }).catch((err) => {
        if (isAutoplayNotAllowedError(err)) setAutoplayBlocked(true);
      });
    } else {
      audio.pause();
    }
  }, [
    currentIsDirectAudio,
    currentTrackVideoUrl,
    playbackAnchorKey,
    roomHasState,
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
            setPlaybackErrorEntry(null);
            e.target.setVolume(Math.round(effectiveVolumeRef.current * 100));
            if (isLocalMutedRef.current) e.target.mute();
            else e.target.unMute();
            const cur = roomStateRef.current;
            if (cur) {
              const target = computeAuthoritativePlaybackTime({
                baseTime: cur.baseTime,
                updatedAt: cur.playbackUpdatedAt || cur.updatedAt,
                isPlaying: cur.isPlaying,
                nowMs: Date.now(),
                maxDuration: currentTrackDurationRef.current,
                clockOffsetMs: musicPavilionService.getServerClockOffsetMs(),
              });
              if (target > 1) {
                try {
                  e.target.seekTo(target, true);
                  lastDriftSeekAtRef.current = Date.now();
                } catch {
                  // ignore
                }
              }
            }
            if (cur?.isPlaying) e.target.playVideo();
            else e.target.pauseVideo();
          },
          onStateChange: (e) => {
            const endedCode = window.YT?.PlayerState?.ENDED ?? 0;
            if (e.data === endedCode) {
              const cur = roomStateRef.current;
              const token = `${cur?.currentIndex}:${cur?.playbackUpdatedAt || cur?.updatedAt}`;
              if (lastAutoAdvanceRef.current !== token) {
                lastAutoAdvanceRef.current = token;
                void advanceTrackRef.current('auto');
              }
            }
          },
          onError: (e) => {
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
  }, [currentYtId, roomHasState, ytRetryNonce]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !currentYtId) return;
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

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !currentYtId || !roomHasState) return;
    try {
      syncPlayerToAuthoritativeTime(true);
      if (roomStateRef.current?.isPlaying) p.playVideo();
      else p.pauseVideo();
    } catch {
      // ignore
    }
  }, [
    currentYtId,
    playbackAnchorKey,
    roomHasState,
    syncPlayerToAuthoritativeTime,
  ]);

  // 页面从后台/息屏/断网重连切回前台时立即对齐权威播放时间轴并核对房间状态与聊天补齐
  const lastResumeResyncAtRef = useRef(0);
  useEffect(() => {
    if (!roomHasState) return undefined;
    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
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
            applyIncomingState(latest.state);
            syncPlayerToAuthoritativeTime(true);
            if (recentMsgs && recentMsgs.length > 0) {
              setMessages((prev) => mergeMessagesChronologically(prev, recentMsgs, 120));
            }
          })
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);
    window.addEventListener(APP_RESUME_EVENT, handleResume);
    window.addEventListener('pageshow', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
      window.removeEventListener(APP_RESUME_EVENT, handleResume);
      window.removeEventListener('pageshow', handleResume);
    };
  }, [
    applyIncomingState,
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

  // 播放时钟刷新与漂移自动纠正（用于进度条、歌词同步与悬浮卡片微进度条）
  useEffect(() => {
    if (!roomHasState || !currentTrackKey) return undefined;
    const timer = window.setInterval(() => {
      syncPlayerToAuthoritativeTime(false);
      if (isScrubbingRef.current) return;
      const fallbackDur = currentTrackDurationRef.current || 0;
      if (currentIsDirectAudio && audioRef.current) {
        setPlaybackTime(audioRef.current.currentTime || 0);
        setDuration(audioRef.current.duration || fallbackDur);
      } else if (currentYtId && ytPlayerRef.current) {
        try {
          setPlaybackTime(ytPlayerRef.current.getCurrentTime() || 0);
          setDuration(ytPlayerRef.current.getDuration() || fallbackDur);
        } catch {
          // ignore
        }
      } else if (roomStateRef.current) {
        const cur = roomStateRef.current;
        setPlaybackTime(
          computeAuthoritativePlaybackTime({
            baseTime: cur.baseTime,
            updatedAt: cur.playbackUpdatedAt || cur.updatedAt,
            isPlaying: cur.isPlaying,
            nowMs: Date.now(),
            maxDuration: fallbackDur,
            clockOffsetMs: musicPavilionService.getServerClockOffsetMs(),
          })
        );
        setDuration(fallbackDur);
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [currentIsDirectAudio, currentTrackKey, currentYtId, roomHasState, syncPlayerToAuthoritativeTime]);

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
    } else if (ytPlayerRef.current) {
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
    if (nextState) applyIncomingState(nextState);
  }, [applyIncomingState, canControlMusic]);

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
      lastDriftSeekAtRef.current = Date.now();
      setPlaybackTime(clampedSec);
      playbackTimeRef.current = clampedSec;
      if (audioRef.current) audioRef.current.currentTime = clampedSec;
      try {
        ytPlayerRef.current?.seekTo(clampedSec, true);
      } catch {
        // ignore player seek errors during transitions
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
      } catch (err) {
        seekLockUntilRef.current = 0;
        syncPlayerToAuthoritativeTime(true);
        toast.error(err instanceof Error ? err.message : '同步进度条失败');
      }
    },
    [applyIncomingState, canControlProgress, resolveMaxDuration, syncPlayerToAuthoritativeTime]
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
      canControlProgress,
      playbackError,
      autoplayBlocked: autoplayBlocked && isRoomPlaying,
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
      currentTrack,
      effectiveVolume,
      ensureRoomJoined,
      exitRoom,
      isLocalMuted,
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
          onEnded={() => void advanceTrack('auto')}
          onLoadedMetadata={() => {
            setPlaybackErrorEntry(null);
            if (audioRef.current?.duration && Number.isFinite(audioRef.current.duration)) {
              setDuration(audioRef.current.duration);
              durationRef.current = audioRef.current.duration;
            }
            syncPlayerToAuthoritativeTime(true);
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
