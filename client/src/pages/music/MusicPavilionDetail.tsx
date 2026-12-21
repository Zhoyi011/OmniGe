// client/src/pages/music/MusicPavilionDetail.tsx
// 乐音阁纯听歌聊天房间详情页：
// - 不开麦、不上座、不接入 Agora 语音服务
// - 上方宽屏 16:9 MV 画面 ↔ 歌词切换，下方宽敞聊天区（窄屏手机可用宽度充足）
// - 列表循环 / 单曲循环、点歌权限与统一音量调整权限
// - 统一音量 vs 个人自调音量分离（一旦手动自调即锁定，不被统一音量覆盖，支持一键恢复跟随）
// - 聊天区音乐卡片（底部「快速加入待播」）+ 可调整顺序的共享待播队列 + 账号私有待播列表（零身份标识）
// - 单账号单房互斥、单房最多 4 角色、切换保留原角色、长按退出单个角色
// - 支持缩小为全局浮窗并一键回房，销毁/退出彻底清理

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Crown,
  Disc3,
  Film,
  ListMusic,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Music2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  Search,
  Send,
  Share2,
  SkipBack,
  SkipForward,
  Trash2,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  X,
  BookmarkPlus,
  Edit3,
  Check,
  Link2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/AppDataContext';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import AvatarFrame from '../../components/common/AvatarFrame';
import SmartBackButton from '../../components/common/SmartBackButton';
import RoomPersonaSwitcherModal from '../../components/common/RoomPersonaSwitcherModal';
import {
  musicPavilionService,
  type MusicPavilionMessage,
  type MusicPavilionRoom,
  type MusicPavilionState,
} from '../../services/musicPavilionService';
import { musicApi, extractYouTubeVideoId, extractBilibiliBvid } from '../../services/musicApi';
import { lyricsApi, type LrcLine } from '../../services/lyricsApi';
import { buildBilibiliEmbedUrl, resolveWatchPartyUrl } from '../../utils/watchPartyParser';
import {
  DEFAULT_UNIFIED_VOLUME,
  MAX_ROOM_PERSONAS_PER_ACCOUNT,
  addOrKeepPersonaInRoom,
  applyPersonalVolumeChange,
  buildMusicCardMetadata,
  canPerformRoomAction,
  getAccountPersonasInRoom,
  getNextQueueTrackIndex,
  getPermissionModeLabel,
  removeSinglePersonaFromRoom,
  reorderQueueItems,
  resetToUnifiedVolume,
  resolveEffectiveVolume,
  type ActivePersonaEntry,
  type PavilionLoopMode,
  type PavilionTrack,
  type RoomPermissionMode,
  type SanitizedPrivatePlaylist,
  type VolumePreferenceState,
} from '../../utils/musicPavilionHelpers';
import type { Persona } from '../../types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: string | HTMLElement,
        config: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerHandle }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerHandle }) => void;
          };
        }
      ) => YTPlayerHandle;
      PlayerState?: { ENDED: number; PLAYING: number; PAUSED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerHandle {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (sec: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  if (typeof url === 'string') return url;
  if (typeof url === 'object') {
    const obj = url as { image?: unknown; name?: unknown };
    return typeof obj.image === 'string'
      ? obj.image
      : typeof obj.name === 'string'
        ? obj.name
        : null;
  }
  return null;
};

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function isDirectAudioUrl(url: string): boolean {
  return /\.(mp3|m4a|wav|ogg|flac|aac)(\?|$)/i.test(url || '');
}

function toActivePersonaEntry(persona: Persona, userId: string): ActivePersonaEntry {
  return {
    personaId: persona._id,
    userId,
    name: persona.name,
    displayName: persona.displayName || persona.name,
    avatar: persona.avatar || '',
    avatarFrame: getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame) || undefined,
    title: persona.title,
    sameNameNumber: persona.sameNameNumber,
    joinedAt: new Date().toISOString(),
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

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((resolve) => {
    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      document.head.appendChild(s);
    }
    window.setTimeout(() => resolve(), 3500);
  });
}

export const MusicPavilionDetail: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { userInfo, currentPersona, personas: allMyPersonas } = useAppData();
  const {
    registerActiveRoom,
    updateActiveRoomMeta,
    registerLeaveHandler,
    minimizeActiveRoom,
    notifyRoomClosed,
  } = useActiveRoom();

  const myUserKey = userInfo?._id || '';

  const [room, setRoom] = useState<MusicPavilionRoom | null>(null);
  const [roomState, setRoomState] = useState<MusicPavilionState | null>(null);
  const [messages, setMessages] = useState<MusicPavilionMessage[]>([]);
  const [loading, setLoading] = useState(true);

  const [activePersona, setActivePersona] = useState<Persona | null>(currentPersona || null);
  const [stageTab, setStageTab] = useState<'video' | 'lyrics'>('video');
  const [isTheaterExpanded, setIsTheaterExpanded] = useState(false);
  const [bottomTab, setBottomTab] = useState<'chat' | 'queue' | 'playlists' | 'members'>('chat');

  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);

  // 搜索/点歌
  const [searchQuery, setSearchQuery] = useState('');
  const [searchPlatform, setSearchPlatform] = useState<'youtube' | 'bilibili'>('youtube');
  const [searchResults, setSearchResults] = useState<PavilionTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [directUrlInput, setDirectUrlInput] = useState('');

  // 私有待播列表（严格去标识化，仅 Supabase 云端）
  const [playlists, setPlaylists] = useState<SanitizedPrivatePlaylist[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingPlaylistTitle, setEditingPlaylistTitle] = useState('');

  // 歌词与播放进度（按曲目 ID 关联，避免 effect 内同步 reset 状态）
  const [lyricsData, setLyricsData] = useState<{
    trackId: string;
    lines: LrcLine[];
    plain: string;
  }>({ trackId: '', lines: [], plain: '' });
  const [playbackTime, setPlaybackTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // 音量（统一 vs 个人自调覆盖）
  const [volPref, setVolPref] = useState<VolumePreferenceState>(() =>
    roomId ? loadPersonalVolPref(roomId, DEFAULT_UNIFIED_VOLUME) : { personalVolume: DEFAULT_UNIFIED_VOLUME, isPersonalOverride: false }
  );
  const [isLocalMuted, setIsLocalMuted] = useState(false);

  // 弹窗
  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerHandle | null>(null);
  const ytVideoIdLoadedRef = useRef<string>('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const exitingRef = useRef(false);
  const isMinimizingRef = useRef(false);
  const lastAutoAdvanceRef = useRef<string>('');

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

  const canControlUnifiedVolume = useMemo(
    () =>
      roomState
        ? canPerformRoomAction({ isCreator, isAdmin, mode: roomState.volumeControlMode })
        : false,
    [isAdmin, isCreator, roomState]
  );

  const currentTrack = useMemo(() => {
    if (!roomState || roomState.currentIndex < 0) return null;
    return roomState.queue[roomState.currentIndex] || null;
  }, [roomState]);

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

  // 初始化房间
  useEffect(() => {
    if (!roomId || !myUserKey) return;
    let cancelled = false;
    const seedPersona = currentPersona || allMyPersonas[0] || null;

    const bootstrap = async () => {
      try {
        setLoading(true);
        const detail = await musicPavilionService.getRoomDetails(roomId);
        if (!detail || !detail.isActive) {
          toast.error('该乐音阁房间不存在或已关闭');
          notifyRoomClosed(roomId, 'music_pavilion');
          navigate('/music-pavilion', { replace: true });
          return;
        }
        if (cancelled) return;
        setActivePersona(seedPersona);
        setRoom(detail);
        setVolPref(loadPersonalVolPref(roomId, detail.state.unifiedVolume));

        let nextState = await musicPavilionService
          .performAction(roomId, detail.creatorId, 'init_state')
          .catch(() => detail.state);

        if (seedPersona) {
          nextState = await musicPavilionService
            .performAction(roomId, detail.creatorId, 'join_persona', {
              personaId: seedPersona._id,
            })
            .catch(() => {
              const localRes = addOrKeepPersonaInRoom(
                nextState.activePersonas,
                toActivePersonaEntry(seedPersona, myUserKey),
                MAX_ROOM_PERSONAS_PER_ACCOUNT
              );
              return localRes.ok
                ? { ...nextState, activePersonas: localRes.next }
                : nextState;
            });
        }

        if (cancelled) return;
        setRoomState(nextState);

        registerActiveRoom({
          type: 'music_pavilion',
          roomId,
          roomName: detail.name,
          subtitle:
            nextState.currentIndex >= 0 && nextState.queue[nextState.currentIndex]
              ? nextState.queue[nextState.currentIndex].title
              : '等待点歌',
          isPlaying: nextState.isPlaying,
          isMinimized: false,
          isCreator: detail.creatorId === myUserKey,
          personaCount: getAccountPersonasInRoom(nextState.activePersonas, myUserKey).length || 1,
        });

        const recentMsgs = await musicPavilionService.fetchMessages(roomId).catch(() => []);
        if (!cancelled) setMessages(recentMsgs);

        if (seedPersona) {
          musicPavilionService.subscribeRoom(
            roomId,
            detail.creatorId,
            toActivePersonaEntry(seedPersona, myUserKey),
            {
              onStateChange: (s) => setRoomState(s),
              onRoomClosed: () => {
                if (exitingRef.current) return;
                toast('房主已解散该乐音阁房间');
                notifyRoomClosed(roomId, 'music_pavilion');
                navigate('/music-pavilion', { replace: true });
              },
              onMessage: (msg) => {
                setMessages((prev) =>
                  prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                );
              },
            }
          );
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : '加载乐音阁房间失败');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
      if (!isMinimizingRef.current) {
        musicPavilionService.unsubscribeRoom(roomId);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUserKey]);

  // 同步浮窗元数据
  useEffect(() => {
    if (!roomId || !roomState) return;
    updateActiveRoomMeta(roomId, {
      subtitle: currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : '等待点歌',
      isPlaying: roomState.isPlaying,
      personaCount: myJoinedPersonas.length,
    });
  }, [currentTrack, myJoinedPersonas.length, roomId, roomState, updateActiveRoomMeta]);

  // 自动滚动聊天
  useEffect(() => {
    if (bottomTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, bottomTab]);

  const currentTrackId = currentTrack?.id ?? '';
  const currentTrackTitle = currentTrack?.title ?? '';
  const currentTrackArtist = currentTrack?.artist ?? '';
  const currentTrackVideoUrl = currentTrack?.videoUrl ?? '';
  const currentTrackDuration = currentTrack?.durationSeconds;
  const currentTrackPlatform = currentTrack?.platform ?? '';
  const isRoomPlaying = Boolean(roomState?.isPlaying);
  const roomHasState = Boolean(roomState);
  const roomUpdatedAt = roomState?.updatedAt ?? 0;

  const lyricsLines = useMemo(
    () => (currentTrackId && lyricsData.trackId === currentTrackId ? lyricsData.lines : []),
    [currentTrackId, lyricsData]
  );
  const plainLyrics =
    currentTrackId && lyricsData.trackId === currentTrackId ? lyricsData.plain : '';
  const loadingLyrics = Boolean(currentTrackId && lyricsData.trackId !== currentTrackId);

  // 拉取当前曲目歌词
  useEffect(() => {
    if (!currentTrackId) return;
    let cancelled = false;
    lyricsApi
      .getLyrics(
        currentTrackTitle,
        currentTrackArtist,
        currentTrackDuration,
        undefined,
        currentTrackVideoUrl,
        currentTrackPlatform,
        currentTrackId
      )
      .then((res) => {
        if (cancelled) return;
        setLyricsData({
          trackId: currentTrackId,
          lines: res?.lines || [],
          plain: res?.plain || '',
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLyricsData({ trackId: currentTrackId, lines: [], plain: '' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    currentTrackId,
    currentTrackTitle,
    currentTrackArtist,
    currentTrackVideoUrl,
    currentTrackDuration,
    currentTrackPlatform,
  ]);

  // 切歌推进（支持列表循环 / 单曲循环）
  const handleAdvanceTrack = useCallback(
    async (direction: 'next' | 'prev' | 'auto') => {
      if (!roomId || !room || !roomState || roomState.queue.length === 0) return;
      if (direction !== 'auto' && !canControlMusic) {
        toast.error(`当前房间仅限${getPermissionModeLabel(roomState.musicControlMode)}切歌`);
        return;
      }
      if (!canControlMusic && direction === 'auto') {
        // 非控播成员仅做单曲循环本地重播，避免越权报错
        if (roomState.loopMode === 'single') {
          if (audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play().catch(() => {});
          }
          ytPlayerRef.current?.seekTo(0, true);
          ytPlayerRef.current?.playVideo();
        }
        return;
      }

      const nextIdx = getNextQueueTrackIndex({
        currentIndex: roomState.currentIndex,
        queueLength: roomState.queue.length,
        loopMode: roomState.loopMode,
        direction,
      });
      if (nextIdx < 0) return;

      if (direction === 'auto' && roomState.loopMode === 'single') {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          void audioRef.current.play().catch(() => {});
        }
        ytPlayerRef.current?.seekTo(0, true);
        ytPlayerRef.current?.playVideo();
      }

      const nextState = await musicPavilionService
        .performAction(roomId, room.creatorId, 'update_playback', {
          currentIndex: nextIdx,
          baseTime: 0,
          isPlaying: true,
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : '切歌失败');
          return null;
        });
      if (nextState) setRoomState(nextState);
    },
    [canControlMusic, room, roomId, roomState]
  );

  // 同步直接音频播放
  const currentIsDirectAudio = Boolean(currentTrack && isDirectAudioUrl(currentTrack.videoUrl));
  const currentYtId = useMemo(
    () => (currentTrack && !currentIsDirectAudio ? extractYouTubeVideoId(currentTrack.videoUrl) : null),
    [currentIsDirectAudio, currentTrack]
  );
  const currentBiliId = useMemo(
    () => (currentTrack && !currentIsDirectAudio ? extractBilibiliBvid(currentTrack.videoUrl) : null),
    [currentIsDirectAudio, currentTrack]
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = effectiveVolume;
    audio.muted = isLocalMuted;
  }, [effectiveVolume, isLocalMuted]);

  useEffect(() => {
    if (!currentIsDirectAudio || !audioRef.current || !roomHasState) return;
    const audio = audioRef.current;
    audio.volume = effectiveVolume;
    if (isRoomPlaying) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [currentIsDirectAudio, currentTrackVideoUrl, roomHasState, isRoomPlaying, effectiveVolume]);

  // YouTube IFrame API 播放器同步
  useEffect(() => {
    if (!currentYtId || !ytContainerRef.current) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
        ytVideoIdLoadedRef.current = '';
      }
      return;
    }

    let cancelled = false;
    const initPlayer = async () => {
      await loadYouTubeApi();
      if (cancelled || !window.YT?.Player || !ytContainerRef.current) return;
      if (ytPlayerRef.current && ytVideoIdLoadedRef.current === currentYtId) {
        ytPlayerRef.current.setVolume(Math.round(effectiveVolume * 100));
        if (isLocalMuted) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
        if (roomState?.isPlaying) ytPlayerRef.current.playVideo();
        else ytPlayerRef.current.pauseVideo();
        return;
      }

      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
      }

      ytVideoIdLoadedRef.current = currentYtId;
      ytPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
        videoId: currentYtId,
        playerVars: {
          autoplay: roomState?.isPlaying ? 1 : 0,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          controls: 0,
        },
        events: {
          onReady: (e) => {
            e.target.setVolume(Math.round(effectiveVolume * 100));
            if (isLocalMuted) e.target.mute();
            else e.target.unMute();
            if (roomState?.baseTime && roomState.baseTime > 1) {
              e.target.seekTo(roomState.baseTime, true);
            }
            if (roomState?.isPlaying) e.target.playVideo();
            else e.target.pauseVideo();
          },
          onStateChange: (e) => {
            const endedCode = window.YT?.PlayerState?.ENDED ?? 0;
            if (e.data === endedCode) {
              const token = `${roomState?.currentIndex}:${roomState?.updatedAt}`;
              if (lastAutoAdvanceRef.current !== token) {
                lastAutoAdvanceRef.current = token;
                void handleAdvanceTrack('auto');
              }
            }
          },
        },
      });
    };

    void initPlayer();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentYtId]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !currentYtId) return;
    try {
      p.setVolume(Math.round(effectiveVolume * 100));
      if (isLocalMuted) p.mute();
      else p.unMute();
    } catch {
      // player may not be ready
    }
  }, [currentYtId, effectiveVolume, isLocalMuted]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !currentYtId || !roomHasState) return;
    try {
      if (isRoomPlaying) p.playVideo();
      else p.pauseVideo();
    } catch {
      // ignore
    }
  }, [currentYtId, roomHasState, isRoomPlaying, roomUpdatedAt]);

  // 定时刷新当前进度（支持歌词高亮与进度条）
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (currentIsDirectAudio && audioRef.current) {
        setPlaybackTime(audioRef.current.currentTime || 0);
        setDuration(audioRef.current.duration || currentTrack?.durationSeconds || 0);
      } else if (currentYtId && ytPlayerRef.current) {
        try {
          setPlaybackTime(ytPlayerRef.current.getCurrentTime() || 0);
          setDuration(ytPlayerRef.current.getDuration() || currentTrack?.durationSeconds || 0);
        } catch {
          // ignore
        }
      } else if (roomState?.isPlaying) {
        const elapsed = Math.max(0, (Date.now() - roomState.updatedAt) / 1000);
        setPlaybackTime((roomState.baseTime || 0) + elapsed);
        setDuration(currentTrack?.durationSeconds || 0);
      } else {
        setPlaybackTime(roomState?.baseTime || 0);
        setDuration(currentTrack?.durationSeconds || 0);
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [currentIsDirectAudio, currentTrack?.durationSeconds, currentYtId, roomState]);

  // 当前歌词高亮行
  const activeLyricIndex = useMemo(() => {
    if (lyricsLines.length === 0) return -1;
    let idx = 0;
    for (let i = 0; i < lyricsLines.length; i++) {
      if (lyricsLines[i].time <= playbackTime + 0.2) idx = i;
      else break;
    }
    return idx;
  }, [lyricsLines, playbackTime]);

  // 离开 / 销毁房间清理
  const performExitCleanup = useCallback(async () => {
    if (!roomId || exitingRef.current) return;
    exitingRef.current = true;
    try {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      if (room) {
        if (isCreator) {
          await musicPavilionService.broadcastRoomClosed(roomId);
          await musicPavilionService
            .performAction(roomId, room.creatorId, 'close_room')
            .catch(() => {});
        } else {
          await musicPavilionService
            .performAction(roomId, room.creatorId, 'leave_account')
            .catch(() => {});
        }
      }
    } finally {
      musicPavilionService.unsubscribeRoom(roomId);
      notifyRoomClosed(roomId, 'music_pavilion');
    }
  }, [isCreator, notifyRoomClosed, room, roomId]);

  useEffect(() => {
    if (!roomId) return undefined;
    return registerLeaveHandler(roomId, performExitCleanup);
  }, [performExitCleanup, registerLeaveHandler, roomId]);

  const handleExitRoom = async () => {
    await performExitCleanup();
    navigate('/music-pavilion');
  };

  const handleMinimize = () => {
    isMinimizingRef.current = true;
    minimizeActiveRoom('/music-pavilion');
  };

  // 播放控制
  const handleTogglePlay = async () => {
    if (!roomId || !room || !roomState || !currentTrack) return;
    if (!canControlMusic) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.musicControlMode)}控制播放`);
      return;
    }
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'update_playback', {
        isPlaying: !roomState.isPlaying,
        baseTime: playbackTime,
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '操作失败');
        return null;
      });
    if (nextState) setRoomState(nextState);
  };

  const handleSeek = async (sec: number) => {
    setPlaybackTime(sec);
    if (audioRef.current) audioRef.current.currentTime = sec;
    ytPlayerRef.current?.seekTo(sec, true);
    if (!roomId || !room || !canControlMusic) return;
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'update_playback', { baseTime: sec })
      .catch(() => null);
    if (nextState) setRoomState(nextState);
  };

  const handleToggleLoopMode = async () => {
    if (!roomId || !room || !roomState) return;
    if (!canControlMusic) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.musicControlMode)}切换循环模式`);
      return;
    }
    const nextMode: PavilionLoopMode = roomState.loopMode === 'list' ? 'single' : 'list';
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'set_loop_mode', { loopMode: nextMode })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '切换循环模式失败');
        return null;
      });
    if (nextState) {
      setRoomState(nextState);
      toast.success(nextMode === 'single' ? '已切换为单曲循环' : '已切换为列表循环');
    }
  };

  // 个人音量（锁定后不被统一音量覆盖）
  const handlePersonalVolumeChange = (val: number) => {
    const nextPref = applyPersonalVolumeChange(val);
    setVolPref(nextPref);
    setIsLocalMuted(val <= 0);
    if (roomId) savePersonalVolPref(roomId, nextPref);
  };

  const handleResetToUnifiedVolume = () => {
    const unified = roomState?.unifiedVolume ?? DEFAULT_UNIFIED_VOLUME;
    const nextPref = resetToUnifiedVolume(unified);
    setVolPref(nextPref);
    setIsLocalMuted(false);
    if (roomId) savePersonalVolPref(roomId, nextPref);
    toast.success('已恢复跟随房间统一音量');
  };

  // 统一音量（受房主设置权限控制）
  const handleUnifiedVolumeChange = async (val: number) => {
    if (!roomId || !room || !roomState) return;
    if (!canControlUnifiedVolume) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.volumeControlMode)}调整统一音量`);
      return;
    }
    const clamped = Math.min(1, Math.max(0, Math.round(val * 100) / 100));
    setRoomState((prev) => (prev ? { ...prev, unifiedVolume: clamped } : prev));
    await musicPavilionService
      .performAction(roomId, room.creatorId, 'set_unified_volume', { unifiedVolume: clamped })
      .catch((err) => toast.error(err instanceof Error ? err.message : '调整统一音量失败'));
  };

  // 队列操作
  const handleAddTrackToQueue = async (track: PavilionTrack, playNow = false) => {
    if (!roomId || !room || !roomState) return;
    if (!canControlMusic) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.musicControlMode)}点歌`);
      return;
    }
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'queue_add', { track, playNow })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '加入待播失败');
        return null;
      });
    if (nextState) {
      setRoomState(nextState);
      toast.success(playNow ? `正在播放：${track.title}` : `已加入待播：${track.title}`);
    }
  };

  const handleQueueReorder = async (fromIdx: number, toIdx: number) => {
    if (!roomId || !room || !roomState || !canControlMusic) return;
    if (toIdx < 0 || toIdx >= roomState.queue.length) return;
    const optimistic = reorderQueueItems(roomState.queue, fromIdx, toIdx);
    setRoomState((prev) => (prev ? { ...prev, queue: optimistic } : prev));
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'queue_reorder', {
        fromIndex: fromIdx,
        toIndex: toIdx,
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '调整顺序失败');
        return null;
      });
    if (nextState) setRoomState(nextState);
  };

  const handleQueueRemove = async (idx: number) => {
    if (!roomId || !room || !canControlMusic) return;
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'queue_remove', { index: idx })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '移除曲目失败');
        return null;
      });
    if (nextState) setRoomState(nextState);
  };

  const handleQueuePlayIndex = async (idx: number) => {
    if (!roomId || !room || !canControlMusic) return;
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'queue_play_index', { index: idx })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '切换曲目失败');
        return null;
      });
    if (nextState) setRoomState(nextState);
  };

  // 搜索歌曲 & 直接链接点歌
  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    try {
      setSearching(true);
      const items = await musicApi.searchMusic(searchQuery.trim(), searchPlatform);
      setSearchResults(
        items.map((item) => ({
          id: item.id,
          title: item.title,
          artist: item.artist,
          coverUrl: item.coverUrl || '',
          videoUrl: item.videoUrl,
          platform: item.platform,
          duration: item.duration,
          durationSeconds: item.durationSeconds,
        }))
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '搜索歌曲失败');
    } finally {
      setSearching(false);
    }
  };

  const handleAddDirectUrl = async () => {
    const raw = directUrlInput.trim();
    if (!raw) return;
    if (isDirectAudioUrl(raw)) {
      const title = raw.split('/').pop()?.split('?')[0] || '音频直链';
      await handleAddTrackToQueue(
        {
          id: `audio-${Date.now()}`,
          title,
          artist: '音频流',
          coverUrl: '',
          videoUrl: raw,
          platform: 'audio',
        },
        true
      );
      setDirectUrlInput('');
      return;
    }
    const parsed = await resolveWatchPartyUrl(raw);
    if (!parsed.ok) {
      toast.error(parsed.error);
      return;
    }
    await handleAddTrackToQueue(
      {
        id: `${parsed.data.platform}-${parsed.data.videoId}`,
        title: parsed.data.title,
        artist: parsed.data.platform === 'youtube' ? 'YouTube' : 'Bilibili',
        coverUrl: '',
        videoUrl: parsed.data.rawUrl,
        platform: parsed.data.platform,
      },
      true
    );
    setDirectUrlInput('');
  };

  // 私有待播列表（仅 Supabase 云端，严格去标识化）
  const fetchPlaylists = useCallback(async () => {
    try {
      setLoadingPlaylists(true);
      const list = await musicPavilionService.listPrivatePlaylists();
      setPlaylists(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '读取私有待播列表失败');
    } finally {
      setLoadingPlaylists(false);
    }
  }, []);

  const handleCreatePlaylist = async (fromQueue: boolean) => {
    const title = newPlaylistTitle.trim();
    if (!title) {
      toast.error('请输入待播列表名称');
      return;
    }
    try {
      const created = await musicPavilionService.createPrivatePlaylist(
        title,
        fromQueue && roomState ? roomState.queue : []
      );
      setPlaylists((prev) => [created, ...prev]);
      setNewPlaylistTitle('');
      toast.success(fromQueue ? '已将当前待播保存为私有列表' : '已创建私有待播列表');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存待播列表失败');
    }
  };

  const handleRenamePlaylist = async (id: string) => {
    const title = editingPlaylistTitle.trim();
    if (!title) return;
    try {
      const updated = await musicPavilionService.updatePrivatePlaylist(id, { title });
      setPlaylists((prev) => prev.map((p) => (p.id === id ? updated : p)));
      setEditingPlaylistId(null);
      setEditingPlaylistTitle('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '重命名失败');
    }
  };

  const handleDeletePlaylist = async (id: string) => {
    try {
      await musicPavilionService.deletePrivatePlaylist(id);
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
      toast.success('已删除私有待播列表');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleLoadPlaylistToRoom = async (pl: SanitizedPrivatePlaylist) => {
    if (!roomId || !room || !roomState) return;
    if (!canControlMusic) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.musicControlMode)}载入待播列表`);
      return;
    }
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'load_playlist', { tracks: pl.tracks })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '载入待播列表失败');
        return null;
      });
    if (nextState) {
      setRoomState(nextState);
      toast.success(`已载入「${pl.title}」（${pl.tracks.length} 首）`);
    }
  };

  // 发送聊天 & 音乐卡片
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !roomId || !myUserKey) return;
    try {
      setSending(true);
      await musicPavilionService.sendMessage({
        roomId,
        userId: myUserKey,
        personaId: activePersona?._id || null,
        senderName: activePersona?.displayName || activePersona?.name || '旅人',
        senderAvatar: activePersona?.avatar || '',
        content: text,
        msgType: 'text',
      });
      setChatInput('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发送消息失败');
    } finally {
      setSending(false);
    }
  };

  const handleShareMusicCard = async (track: PavilionTrack) => {
    if (!roomId || !myUserKey) return;
    try {
      await musicPavilionService.sendMessage({
        roomId,
        userId: myUserKey,
        personaId: activePersona?._id || null,
        senderName: activePersona?.displayName || activePersona?.name || '旅人',
        senderAvatar: activePersona?.avatar || '',
        content: `分享了歌曲《${track.title}》`,
        msgType: 'music_card',
        metadata: buildMusicCardMetadata(track),
      });
      setBottomTab('chat');
      toast.success('已发送音乐卡片到公屏');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发送音乐卡片失败');
    }
  };

  // 多角色添加 / 切换 / 长按单独退出
  const handleSelectPersona = async (persona: Persona) => {
    if (!roomId || !room || !roomState || !myUserKey) return;
    const isAlreadyIn = myJoinedPersonas.some((p) => p.personaId === persona._id);
    if (!isAlreadyIn && myJoinedPersonas.length >= MAX_ROOM_PERSONAS_PER_ACCOUNT) {
      toast.error(`单间房间同一账号最多同时存在 ${MAX_ROOM_PERSONAS_PER_ACCOUNT} 个角色，请先长按退出一个角色`);
      return;
    }

    if (!isAlreadyIn) {
      const nextState = await musicPavilionService
        .performAction(roomId, room.creatorId, 'join_persona', { personaId: persona._id })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : '添加角色失败');
          return null;
        });
      if (nextState) setRoomState(nextState);
    }

    setActivePersona(persona);
    setIsPersonaModalOpen(false);
    toast.success(
      isAlreadyIn
        ? `已切换发言角色：${persona.displayName || persona.name}`
        : `已添入并切换角色：${persona.displayName || persona.name}（原角色保留在房）`
    );
  };

  const handleExitSinglePersona = async (persona: Persona) => {
    if (!roomId || !room || !roomState || !myUserKey) return;
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'leave_persona', { personaId: persona._id })
      .catch(() => {
        const filtered = removeSinglePersonaFromRoom(roomState.activePersonas, myUserKey, persona._id);
        return { ...roomState, activePersonas: filtered };
      });
    setRoomState(nextState);

    if (activePersona?._id === persona._id) {
      const remaining = getAccountPersonasInRoom(nextState.activePersonas, myUserKey);
      if (remaining.length > 0) {
        const fallback = allMyPersonas.find((p) => p._id === remaining[0].personaId) || null;
        setActivePersona(fallback);
      } else {
        setActivePersona(null);
      }
    }
    toast.success(`已退出角色「${persona.displayName || persona.name}」`);
  };

  // 房主设置
  const handleUpdatePermission = async (
    kind: 'music' | 'volume',
    mode: RoomPermissionMode
  ) => {
    if (!roomId || !room || !isCreator) return;
    const action = kind === 'music' ? 'set_music_control_mode' : 'set_volume_control_mode';
    const payload =
      kind === 'music' ? { musicControlMode: mode } : { volumeControlMode: mode };
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, action, payload)
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '修改权限失败');
        return null;
      });
    if (nextState) {
      setRoomState(nextState);
      toast.success('权限已更新');
    }
  };

  const handleToggleAdmin = async (personaId: string, add: boolean) => {
    if (!roomId || !room || !isCreator) return;
    const nextState = await musicPavilionService
      .performAction(roomId, room.creatorId, 'toggle_admin', { personaId, add })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '操作房管失败');
        return null;
      });
    if (nextState) setRoomState(nextState);
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
        <p className="text-sm">正在进入乐音阁...</p>
      </div>
    );
  }

  if (!room || !roomState) {
    return null;
  }

  return (
    <div
      data-unified-ui="true"
      className="h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden"
    >
      {/* 隐藏直链音频节点 */}
      {currentIsDirectAudio && currentTrack && (
        <audio
          ref={audioRef}
          src={currentTrack.videoUrl}
          onEnded={() => void handleAdvanceTrack('auto')}
          className="hidden"
        />
      )}

      {/* 顶栏（单行紧凑、触控热区 >= 40px） */}
      <header className="shrink-0 z-20 bg-white/92 dark:bg-slate-900/92 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-5 pt-[max(0.5rem,env(safe-area-inset-top,0px))] pb-2">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SmartBackButton
              fallback="/music-pavilion"
              onClick={handleMinimize}
              variant="glass"
              className="!rounded-xl !bg-indigo-50 dark:!bg-slate-800 !border-indigo-100 dark:!border-slate-700 min-w-[40px] min-h-[40px]"
              iconClassName="w-5 h-5 text-slate-600 dark:text-slate-300"
              title="缩小返回乐音阁大厅"
              ariaLabel="缩小返回乐音阁大厅"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold truncate">{room.name}</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                乐音阁 · {roomState.activePersonas.length} 角色 ·{' '}
                {roomState.loopMode === 'single' ? '单曲循环' : '列表循环'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsPersonaModalOpen(true)}
              className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="切换或添加在房角色"
            >
              <UserCheck className="w-4 h-4 text-indigo-500 shrink-0" />
              <span className="hidden sm:inline max-w-[80px] truncate">
                {activePersona?.displayName || activePersona?.name || '角色'}
              </span>
              <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {myJoinedPersonas.length}/{MAX_ROOM_PERSONAS_PER_ACCOUNT}
              </span>
            </button>

            <button
              type="button"
              onClick={handleMinimize}
              className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-600 dark:text-indigo-400 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              title="缩小为全局悬浮卡片"
              aria-label="缩小为全局悬浮卡片"
            >
              <Minimize2 className="w-4 h-4" />
              <span className="hidden md:inline">缩小</span>
            </button>

            {isCreator && (
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                title="房主管理"
                aria-label="房主管理"
              >
                <Crown className="w-4 h-4" />
                <span className="hidden md:inline">管理</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleExitRoom()}
              className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              title={isCreator ? '退出并解散房间' : '退出房间'}
            >
              <X className="w-4 h-4" />
              <span className="hidden md:inline">{isCreator ? '解散' : '退出'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 主体：上方宽屏 MV 画面 ↔ 歌词，下方宽敞聊天区 */}
      <div className="flex-1 min-h-0 flex flex-col max-w-7xl w-full mx-auto overflow-hidden">
        {/* 上半区：宽屏视觉舞台 + 播放控制与双轨音量 */}
        <section
          className={`shrink-0 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-5 pt-2.5 pb-3 space-y-2.5 ${
            isTheaterExpanded ? 'max-h-[68dvh] overflow-y-auto' : ''
          }`}
        >
          {/* 画面 / 歌词切换栏 */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setStageTab('video')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  stageTab === 'video'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                MV 画面
              </button>
              <button
                type="button"
                onClick={() => setStageTab('lyrics')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  stageTab === 'lyrics'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Music2 className="w-3.5 h-3.5" />
                歌词
              </button>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              {currentTrack && (
                <button
                  type="button"
                  onClick={() => void handleShareMusicCard(currentTrack)}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">分享到公屏</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsTheaterExpanded((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title={isTheaterExpanded ? '还原高度' : '展开宽屏'}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isTheaterExpanded ? '收起' : '宽屏'}</span>
              </button>
            </div>
          </div>

          {/* 宽屏舞台容器 */}
          <div
            className={`relative w-full rounded-2xl overflow-hidden bg-slate-900 ${
              isTheaterExpanded
                ? 'aspect-video max-h-[48dvh] mx-auto'
                : 'h-[190px] sm:h-[240px] lg:h-[280px]'
            }`}
          >
            {stageTab === 'video' ? (
              !currentTrack ? (
                <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 gap-2 p-4 text-center">
                  <Disc3 className="w-10 h-10 text-indigo-400/80" />
                  <p className="text-sm font-medium">暂无播放曲目</p>
                  <button
                    type="button"
                    onClick={() => setBottomTab('queue')}
                    className="mt-1 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    前往点歌队列添加
                  </button>
                </div>
              ) : currentYtId ? (
                <div ref={ytContainerRef} className="w-full h-full" />
              ) : currentBiliId ? (
                <iframe
                  title={currentTrack.title}
                  src={buildBilibiliEmbedUrl(currentBiliId, 1, isLocalMuted)}
                  className="w-full h-full border-0"
                  allow="autoplay; fullscreen; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <div className="w-full h-full flex flex-col sm:flex-row items-center justify-center gap-4 p-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 sm:w-32 sm:h-32 rounded-2xl object-cover shadow-lg"
                    />
                  ) : (
                    <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-2xl bg-indigo-500/20 flex items-center justify-center">
                      <Disc3 className={`w-12 h-12 text-indigo-300 ${roomState.isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
                    </div>
                  )}
                  <div className="text-center sm:text-left min-w-0">
                    <p className="text-base sm:text-lg font-bold truncate">{currentTrack.title}</p>
                    <p className="text-xs sm:text-sm text-indigo-200/80 mt-1 truncate">
                      {currentTrack.artist}
                    </p>
                  </div>
                </div>
              )
            ) : (
              <div className="w-full h-full overflow-y-auto px-4 py-5 bg-gradient-to-b from-slate-900 via-indigo-950/90 to-slate-900 text-center space-y-2.5">
                {loadingLyrics ? (
                  <div className="h-full flex items-center justify-center text-slate-300 text-xs gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在查找歌词...
                  </div>
                ) : lyricsLines.length > 0 ? (
                  lyricsLines.map((line, i) => (
                    <p
                      key={`${line.time}-${i}`}
                      onClick={() => void handleSeek(line.time)}
                      className={`text-sm sm:text-base transition cursor-pointer ${
                        i === activeLyricIndex
                          ? 'text-white font-semibold scale-[1.02]'
                          : 'text-slate-400/85 hover:text-slate-200'
                      }`}
                    >
                      {line.text}
                    </p>
                  ))
                ) : plainLyrics ? (
                  <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed max-w-2xl mx-auto">
                    {plainLyrics}
                  </p>
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                    暂无匹配歌词
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 播放控制与进度条 */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 lg:gap-4">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => void handleAdvanceTrack('prev')}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="上一首"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleTogglePlay()}
                className="min-w-[42px] min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center cursor-pointer shrink-0 shadow-sm"
                aria-label={roomState.isPlaying ? '暂停' : '播放'}
              >
                {roomState.isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleAdvanceTrack('next')}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="下一首"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleToggleLoopMode()}
                className={`min-w-[38px] min-h-[38px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                  roomState.loopMode === 'single'
                    ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
                title={roomState.loopMode === 'single' ? '当前：单曲循环' : '当前：列表循环'}
              >
                {roomState.loopMode === 'single' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {roomState.loopMode === 'single' ? '单曲循环' : '列表循环'}
                </span>
              </button>

              <div className="flex-1 min-w-0 flex items-center gap-2">
                <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                  {formatClock(playbackTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.round(duration || 100))}
                  value={Math.min(playbackTime, Math.max(1, duration || 100))}
                  onChange={(e) => void handleSeek(Number(e.target.value))}
                  className="w-full accent-indigo-600 h-1.5 cursor-pointer"
                  aria-label="播放进度"
                />
                <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                  {formatClock(duration)}
                </span>
              </div>
            </div>

            {/* 双轨音量：我的音量（自调锁定不覆盖） + 房间统一音量 */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 min-w-[165px]">
                <button
                  type="button"
                  onClick={() => setIsLocalMuted((m) => !m)}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label={isLocalMuted ? '取消静音' : '静音'}
                >
                  {isLocalMuted || effectiveVolume <= 0 ? (
                    <VolumeX className="w-4 h-4 text-rose-500" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-indigo-500" />
                  )}
                </button>
                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                  {volPref.isPersonalOverride ? '自调' : '跟随'}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={isLocalMuted ? 0 : effectiveVolume}
                  onChange={(e) => handlePersonalVolumeChange(Number(e.target.value))}
                  className="w-20 accent-indigo-600 h-1.5 cursor-pointer"
                  aria-label="我的音量"
                />
                <span className="text-[11px] tabular-nums w-8 text-right text-slate-600 dark:text-slate-300">
                  {Math.round((isLocalMuted ? 0 : effectiveVolume) * 100)}%
                </span>
                {volPref.isPersonalOverride && (
                  <button
                    type="button"
                    onClick={handleResetToUnifiedVolume}
                    className="p-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 cursor-pointer"
                    title="恢复跟随统一音量"
                    aria-label="恢复跟随统一音量"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 min-w-[155px]">
                <span className="text-[11px] text-slate-500 whitespace-nowrap">统一</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!canControlUnifiedVolume}
                  value={roomState.unifiedVolume}
                  onChange={(e) => void handleUnifiedVolumeChange(Number(e.target.value))}
                  className="w-20 accent-cyan-600 h-1.5 cursor-pointer disabled:opacity-40"
                  aria-label="房间统一音量"
                />
                <span className="text-[11px] tabular-nums w-8 text-right text-slate-500">
                  {Math.round(roomState.unifiedVolume * 100)}%
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 下半区：宽敞功能页签与聊天区（手机端全宽展示） */}
        <div className="shrink-0 bg-white/90 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-5 py-1.5 flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'chat', label: '公屏聊天', icon: MessageSquare },
              { id: 'queue', label: `待播队列 (${roomState.queue.length})`, icon: ListMusic },
              { id: 'playlists', label: '私有待播', icon: BookmarkPlus },
              { id: 'members', label: `在房角色 (${roomState.activePersonas.length})`, icon: Users },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = bottomTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setBottomTab(tab.id);
                  if (tab.id === 'playlists') {
                    void fetchPlaylists();
                  }
                }}
                className={`shrink-0 min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* 内容区 */}
        <div className="flex-1 min-h-0 flex flex-col bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
          {bottomTab === 'chat' && (
            <div className="flex-1 min-h-0 flex flex-col w-full">
              <div className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-5 py-3 space-y-2.5 w-full">
                {messages.length === 0 ? (
                  <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-center text-xs text-slate-400">
                    <MessageSquare className="w-6 h-6 mb-1.5 text-indigo-400/70" />
                    <p>发句话或分享一首歌到乐音阁公屏吧</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const cardTrack = msg.metadata?.track;
                    const isMine = activePersona && msg.personaId === activePersona._id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex items-start gap-2 w-full ${isMine ? 'flex-row-reverse' : ''}`}
                      >
                        <div className="w-8 h-8 aspect-square shrink-0 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
                          {msg.senderAvatar ? (
                            <img
                              src={msg.senderAvatar}
                              alt={msg.sender}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-slate-500">
                              {msg.sender.slice(0, 1)}
                            </div>
                          )}
                        </div>

                        <div
                          className={`min-w-0 max-w-[90%] sm:max-w-[78%] flex flex-col ${
                            isMine ? 'items-end' : 'items-start'
                          }`}
                        >
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                            {msg.sender}
                          </span>

                          {msg.msgType === 'music_card' && cardTrack ? (
                            <div className="w-full min-w-[230px] max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-800/70 overflow-hidden shadow-sm">
                              <div className="p-3 flex items-center gap-3">
                                {cardTrack.coverUrl ? (
                                  <img
                                    src={cardTrack.coverUrl}
                                    alt={cardTrack.title}
                                    referrerPolicy="no-referrer"
                                    className="w-12 h-12 rounded-xl object-cover shrink-0"
                                  />
                                ) : (
                                  <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center shrink-0">
                                    <Disc3 className="w-6 h-6 text-indigo-500" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {cardTrack.title}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {cardTrack.artist}
                                    {cardTrack.duration ? ` · ${cardTrack.duration}` : ''}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleAddTrackToQueue(cardTrack, false)}
                                className="w-full min-h-[40px] border-t border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                快速加入待播
                              </button>
                            </div>
                          ) : (
                            <div
                              className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                                isMine
                                  ? 'bg-indigo-600 text-white rounded-tr-sm'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-tl-sm'
                              }`}
                            >
                              {msg.content}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* 宽敞的聊天输入框 */}
              <form
                onSubmit={handleSendChat}
                className="shrink-0 w-full bg-white/95 dark:bg-slate-900/95 border-t border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex items-center gap-2"
              >
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => void handleShareMusicCard(currentTrack)}
                    className="min-w-[42px] min-h-[42px] rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 cursor-pointer"
                    title="发送当前歌曲卡片"
                    aria-label="发送当前歌曲卡片"
                  >
                    <Music2 className="w-4 h-4" />
                  </button>
                )}
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={
                    activePersona
                      ? `以「${activePersona.displayName || activePersona.name}」发言...`
                      : '说点什么...'
                  }
                  className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-indigo-400/50"
                />
                <button
                  type="submit"
                  disabled={sending || !chatInput.trim()}
                  className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white flex items-center justify-center gap-1 text-sm font-semibold shrink-0 cursor-pointer"
                  aria-label="发送"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}

          {bottomTab === 'queue' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-4">
              {/* 搜索与链接点歌 */}
              <div className="space-y-2.5">
                <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <select
                      value={searchPlatform}
                      onChange={(e) => setSearchPlatform(e.target.value as 'youtube' | 'bilibili')}
                      className="h-10 px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs shrink-0"
                    >
                      <option value="youtube">YouTube</option>
                      <option value="bilibili">B站</option>
                    </select>
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索歌曲或艺人..."
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-indigo-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching}
                    className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {searching ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    搜索
                  </button>
                </form>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={directUrlInput}
                      onChange={(e) => setDirectUrlInput(e.target.value)}
                      placeholder="或粘贴 YouTube / B站 / 音频直链..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm outline-none focus:border-indigo-400"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAddDirectUrl()}
                    className="h-10 px-3.5 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    解析并播放
                  </button>
                </div>
              </div>

              {searchResults.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-500">搜索结果</p>
                  {searchResults.slice(0, 8).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {item.artist}
                          {item.duration ? ` · ${item.duration}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleShareMusicCard(item)}
                        className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                        title="发送音乐卡片到聊天"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAddTrackToQueue(item, false)}
                        className="min-h-[36px] px-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        + 待播
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* 当前房间待播队列 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500">
                    当前房间待播（{roomState.queue.length} 首 ·{' '}
                    {getPermissionModeLabel(roomState.musicControlMode)}可管理）
                  </p>
                </div>

                {roomState.queue.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">待播队列为空</p>
                ) : (
                  roomState.queue.map((track, idx) => {
                    const active = idx === roomState.currentIndex;
                    return (
                      <div
                        key={`${track.id}-${idx}`}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                          active
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
                            : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
                        }`}
                      >
                        <span className="text-xs text-slate-400 tabular-nums w-5 text-center shrink-0">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleQueuePlayIndex(idx)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className="text-sm font-semibold truncate">{track.title}</p>
                          <p className="text-xs text-slate-500 truncate">{track.artist}</p>
                        </button>
                        {canControlMusic && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleQueueReorder(idx, idx - 1)}
                              className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              aria-label="上移"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === roomState.queue.length - 1}
                              onClick={() => void handleQueueReorder(idx, idx + 1)}
                              className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              aria-label="下移"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleQueueRemove(idx)}
                              className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-rose-50 text-rose-500 flex items-center justify-center cursor-pointer"
                              aria-label="移出队列"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {bottomTab === 'playlists' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  仅保存于云端私有空间，不会展示或关联任何可见用户名与账号标识。
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={60}
                    value={newPlaylistTitle}
                    onChange={(e) => setNewPlaylistTitle(e.target.value)}
                    placeholder="新建私有待播列表名称..."
                    className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-indigo-400"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCreatePlaylist(false)}
                      className="h-10 px-3 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      新建空列表
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreatePlaylist(true)}
                      className="h-10 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      保存当前队列
                    </button>
                  </div>
                </div>
              </div>

              {loadingPlaylists ? (
                <div className="py-10 flex items-center justify-center text-xs text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  读取中...
                </div>
              ) : playlists.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">
                  暂无私有待播列表，点击上方保存或新建
                </p>
              ) : (
                <div className="space-y-2">
                  {playlists.map((pl) => (
                    <div
                      key={pl.id}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        {editingPlaylistId === pl.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingPlaylistTitle}
                              onChange={(e) => setEditingPlaylistTitle(e.target.value)}
                              className="flex-1 h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-sm outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenamePlaylist(pl.id)}
                              className="p-1.5 rounded-lg bg-indigo-600 text-white cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <p className="text-sm font-semibold truncate">{pl.title}</p>
                            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                              {pl.tracks.length} 首曲目
                            </p>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleLoadPlaylistToRoom(pl)}
                          className="min-h-[36px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          载入播放
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlaylistId(pl.id);
                            setEditingPlaylistTitle(pl.title);
                          }}
                          className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                          aria-label="重命名"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePlaylist(pl.id)}
                          className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-rose-50 text-rose-500 flex items-center justify-center cursor-pointer"
                          aria-label="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {bottomTab === 'members' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-2">
              {roomState.activePersonas.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">暂无在房角色</p>
              ) : (
                roomState.activePersonas.map((p) => {
                  const isHostPersona = p.userId === room.creatorId;
                  const isPersonaAdmin = roomState.admins.includes(p.personaId);
                  return (
                    <div
                      key={`${p.userId}:${p.personaId}`}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 aspect-square shrink-0 flex items-center justify-center">
                          <AvatarFrame
                            avatarUrl={p.avatar}
                            frameName={p.avatarFrame || null}
                            size="sm"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{p.displayName}</p>
                          <p className="text-xs text-slate-500">
                            {isHostPersona ? '房主' : isPersonaAdmin ? '房管' : '听众'}
                            {p.userId === myUserKey ? ' · 我的角色' : ''}
                          </p>
                        </div>
                      </div>

                      {isCreator && !isHostPersona && (
                        <button
                          type="button"
                          onClick={() => void handleToggleAdmin(p.personaId, !isPersonaAdmin)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                            isPersonaAdmin
                              ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {isPersonaAdmin ? '撤销房管' : '设为房管'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* 多角色切换抽屉（支持保留原角色 & 长按单独退出） */}
      <RoomPersonaSwitcherModal
        isOpen={isPersonaModalOpen}
        onClose={() => setIsPersonaModalOpen(false)}
        personas={allMyPersonas}
        currentPersonaId={activePersona?._id}
        joinedPersonaIds={myJoinedPersonas.map((p) => p.personaId)}
        title="乐音阁 · 在房角色管理"
        onSelectPersona={handleSelectPersona}
        onExitSinglePersona={handleExitSinglePersona}
      />

      {/* 房主权限管理弹窗 */}
      {isSettingsOpen && isCreator && (
        <div
          className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-sm"
          onClick={() => setIsSettingsOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold">房主权限管理</h3>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  谁可以点歌与控播
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['host_only', 'host_and_admin', 'everyone'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void handleUpdatePermission('music', mode)}
                      className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        roomState.musicControlMode === mode
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {getPermissionModeLabel(mode)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  谁可以调整房间统一音量
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['host_only', 'host_and_admin', 'everyone'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void handleUpdatePermission('volume', mode)}
                      className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        roomState.volumeControlMode === mode
                          ? 'bg-cyan-600 text-white border-cyan-600'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {getPermissionModeLabel(mode)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MusicPavilionDetail;
