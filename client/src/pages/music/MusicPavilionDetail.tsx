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
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Crown,
  Disc3,
  Film,
  ListMusic,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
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
  AudioLines,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/appDataContextShared';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import {
  isDirectAudioUrl,
  useMusicPavilionClock,
  useMusicPavilionPlayback,
} from '../../contexts/MusicPavilionPlaybackContext';
import { useLyricsPip } from '../../contexts/lyricsPipContextShared';
import AvatarFrame from '../../components/common/AvatarFrame';
import SmartBackButton from '../../components/common/SmartBackButton';
import RoomPersonaSwitcherModal from '../../components/common/RoomPersonaSwitcherModal';
import { ROOM_TRANSITION_EASE } from '../../utils/roomTransitionHelpers';
import MusicSearchModal, { type MusicResult } from '../../components/chat/MusicSearchModal';
import { musicPavilionService } from '../../services/musicPavilionService';
import { musicApi } from '../../services/musicApi';
import { lyricsApi, type LrcLine } from '../../services/lyricsApi';
import { resolveWatchPartyUrl } from '../../utils/watchPartyParser';
import {
  deduplicateImportedTracks,
  detectPlaylistInput,
  formatPlaylistImportSummary,
  type PlaylistImportResponse,
} from '../../utils/playlistImportHelpers';
import {
  MAX_ROOM_PERSONAS_PER_ACCOUNT,
  buildMusicCardMetadata,
  canPerformRoomAction,
  getAccountPersonasInRoom,
  getPermissionModeLabel,
  removeSinglePersonaFromRoom,
  reorderQueueItems,
  type PavilionLoopMode,
  type PavilionTrack,
  type RoomPermissionMode,
  type SanitizedPrivatePlaylist,
} from '../../utils/musicPavilionHelpers';
import type { Persona } from '../../services/api';

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

interface PavilionLyricsStageLayerProps {
  stageTab: 'video' | 'lyrics';
  currentTrack: PavilionTrack | null;
  lyricsLines: LrcLine[];
  plainLyrics: string;
  loadingLyrics: boolean;
  lyricsStatus: 'idle' | 'loading' | 'loaded' | 'empty' | 'error';
  lyricsError?: string;
  canControlProgress: boolean;
  progressControlMode: RoomPermissionMode;
  onGoToQueue: () => void;
  onRetryLyrics: () => void;
  onSeek: (sec: number) => Promise<void>;
}

const PavilionLyricsStageLayer = React.memo<PavilionLyricsStageLayerProps>(
  ({
    stageTab,
    currentTrack,
    lyricsLines,
    plainLyrics,
    loadingLyrics,
    lyricsStatus,
    lyricsError,
    canControlProgress,
    progressControlMode,
    onGoToQueue,
    onRetryLyrics,
    onSeek,
  }) => {
    const { playbackTime } = useMusicPavilionClock();
    const lyricsScrollRef = useRef<HTMLDivElement | null>(null);

    const activeLyricIndex = useMemo(() => {
      if (lyricsLines.length === 0) return -1;
      let idx = 0;
      for (let i = 0; i < lyricsLines.length; i++) {
        if (lyricsLines[i].time <= playbackTime + 0.2) idx = i;
        else break;
      }
      return idx;
    }, [lyricsLines, playbackTime]);

    useEffect(() => {
      if (stageTab !== 'lyrics' || activeLyricIndex < 0) return;
      const container = lyricsScrollRef.current;
      if (!container) return;
      const activeEl = container.querySelector<HTMLElement>(
        `[data-lyric-index="${activeLyricIndex}"]`
      );
      if (!activeEl) return;
      const targetTop = Math.max(
        0,
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2
      );
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }, [activeLyricIndex, stageTab]);

    return (
      <div
        data-stage-layer="lyrics"
        aria-hidden={stageTab !== 'lyrics'}
        className={`absolute inset-0 z-20 flex flex-col bg-gradient-to-b from-slate-950 via-indigo-950 to-slate-950 transition-opacity duration-150 ${
          stageTab === 'lyrics'
            ? 'opacity-100 visible pointer-events-auto'
            : 'opacity-0 invisible pointer-events-none'
        }`}
      >
        {currentTrack && (
          <div className="shrink-0 px-4 py-2 border-b border-white/10 flex items-center justify-between gap-2 text-left">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                {currentTrack.title}
              </p>
              <p className="text-[11px] text-indigo-200/75 truncate">
                {currentTrack.artist}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {lyricsLines.length > 0 && (
                <span className="text-[11px] text-indigo-200/70 shrink-0 hidden sm:inline-flex items-center gap-1">
                  {!canControlProgress && <Lock className="w-3 h-3" />}
                  {canControlProgress
                    ? '点击歌词跳转'
                    : `进度仅限${getPermissionModeLabel(progressControlMode)}`}
                </span>
              )}
              {(lyricsLines.length > 0 || Boolean(plainLyrics)) && (
                <button
                  type="button"
                  disabled={loadingLyrics}
                  onClick={onRetryLyrics}
                  className="min-h-[30px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-indigo-100 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="重新手动查找歌词"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>重查</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div
          ref={lyricsScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 text-center"
        >
          {!currentTrack ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-300 gap-2">
              <Music2 className="w-8 h-8 text-indigo-400/75" />
              <p className="text-xs sm:text-sm">点播一首歌后即可查看同步歌词</p>
              <button
                type="button"
                onClick={onGoToQueue}
                className="mt-1 min-h-[38px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
              >
                去点歌队列
              </button>
            </div>
          ) : loadingLyrics ? (
            <div className="h-full flex items-center justify-center text-slate-200 text-xs sm:text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
              正在查找歌词...
            </div>
          ) : lyricsLines.length > 0 ? (
            <div className="space-y-2.5 py-6">
              {lyricsLines.map((line, i) => (
                <button
                  key={`${line.time}-${i}`}
                  type="button"
                  data-lyric-index={i}
                  onClick={() => {
                    if (!canControlProgress) {
                      toast.error(
                        `当前房间仅限${getPermissionModeLabel(progressControlMode)}拖动进度条`
                      );
                      return;
                    }
                    void onSeek(line.time);
                  }}
                  className={`block w-full max-w-xl mx-auto px-2 py-1 rounded-lg transition leading-relaxed ${
                    canControlProgress ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    i === activeLyricIndex
                      ? 'text-white text-sm sm:text-base font-semibold bg-white/10'
                      : 'text-slate-300/75 text-xs sm:text-sm hover:text-white hover:bg-white/5'
                  }`}
                >
                  {line.text}
                </button>
              ))}
            </div>
          ) : plainLyrics ? (
            <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed max-w-xl mx-auto py-2">
              {plainLyrics}
            </p>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-300 gap-2.5 px-4">
              <Music2 className="w-7 h-7 text-indigo-300/70" />
              <p className="text-xs sm:text-sm text-slate-300/90">
                {lyricsStatus === 'error'
                  ? lyricsError || '查找歌词失败，请稍后重试'
                  : lyricsStatus === 'empty'
                    ? '暂未找到匹配歌词'
                    : '已关闭自动查词，点击按钮手动查找歌词'}
              </p>
              <button
                type="button"
                disabled={loadingLyrics}
                onClick={onRetryLyrics}
                className="min-h-[38px] px-4 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
              >
                {lyricsStatus === 'idle' ? (
                  <Search className="w-3.5 h-3.5" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>
                  {lyricsStatus === 'idle' ? '手动查找歌词' : '重新查找歌词'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
);

PavilionLyricsStageLayer.displayName = 'PavilionLyricsStageLayer';

interface PavilionProgressScrubberProps {
  canControlProgress: boolean;
  hasTrack: boolean;
  progressControlMode: RoomPermissionMode;
  setScrubbing: (scrubbing: boolean) => void;
  onSeek: (sec: number) => Promise<void>;
}

const PavilionProgressScrubber = React.memo<PavilionProgressScrubberProps>(
  ({ canControlProgress, hasTrack, progressControlMode, setScrubbing, onSeek }) => {
    const { playbackTime, duration } = useMusicPavilionClock();
    const [scrubTime, setScrubTime] = useState<number | null>(null);
    const scrubTimeRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        setScrubbing(false);
      };
    }, [setScrubbing]);

    const displayedTime = scrubTime ?? playbackTime;

    const commitScrub = (explicitVal?: number) => {
      const val = explicitVal ?? scrubTimeRef.current;
      scrubTimeRef.current = null;
      setScrubTime(null);
      setScrubbing(false);
      if (val !== null && Number.isFinite(val)) {
        void onSeek(val);
      }
    };

    const cancelScrub = () => {
      if (scrubTimeRef.current === null) {
        setScrubbing(false);
        return;
      }
      scrubTimeRef.current = null;
      setScrubTime(null);
      setScrubbing(false);
    };

    return (
      <div className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-[36px] flex items-center gap-2">
        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 w-8 text-right">
          {formatClock(displayedTime)}
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.round(duration || 100))}
          step={0.5}
          disabled={!canControlProgress || !hasTrack}
          value={Math.min(displayedTime, Math.max(1, duration || 100))}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (canControlProgress && hasTrack) setScrubbing(true);
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
            if (canControlProgress && hasTrack) setScrubbing(true);
          }}
          onTouchStart={(e) => {
            e.stopPropagation();
            if (canControlProgress && hasTrack) setScrubbing(true);
          }}
          onChange={(e) => {
            e.stopPropagation();
            if (!canControlProgress || !hasTrack) return;
            const next = Number(e.target.value);
            scrubTimeRef.current = next;
            setScrubTime(next);
          }}
          onPointerUp={() => commitScrub()}
          onMouseUp={() => commitScrub()}
          onTouchEnd={() => commitScrub()}
          onPointerCancel={cancelScrub}
          onKeyUp={(e) => {
            if (
              e.key === 'ArrowLeft' ||
              e.key === 'ArrowRight' ||
              e.key === 'ArrowUp' ||
              e.key === 'ArrowDown' ||
              e.key === 'Home' ||
              e.key === 'End' ||
              e.key === 'PageUp' ||
              e.key === 'PageDown'
            ) {
              commitScrub(Number((e.target as HTMLInputElement).value));
            }
          }}
          onBlur={cancelScrub}
          title={
            canControlProgress
              ? '拖动统一进度条（松手后同步全房）'
              : `当前房间仅限${getPermissionModeLabel(progressControlMode)}拖动进度条`
          }
          aria-label={
            canControlProgress
              ? '统一播放进度'
              : `统一播放进度（仅限${getPermissionModeLabel(progressControlMode)}调整）`
          }
          className="flex-1 min-w-0 accent-violet-600 h-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        />
        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 w-8">
          {formatClock(duration)}
        </span>
      </div>
    );
  }
);

PavilionProgressScrubber.displayName = 'PavilionProgressScrubber';

export const MusicPavilionDetail: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const { userInfo, currentPersona, personas: allMyPersonas } = useAppData();
  const { minimizeActiveRoom } = useActiveRoom();
  const { canUseLyricsPip, isLyricsPipOpen, toggleLyricsPip } = useLyricsPip();
  const {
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
    autoplayBlocked,
    isResyncing,
    ensureRoomJoined,
    setRoomStateDirect: setRoomState,
    exitRoom,
    registerStageSlot,
    setStageMediaVisible,
    togglePlay,
    seek,
    advanceTrack,
    setPersonalVolume,
    resetToUnifiedVolume,
    toggleLocalMute,
    setFadeSeconds,
    setScrubbing,
    retryCurrentTrack,
    resyncPlayback,
    resumeAudioPlayback,
  } = useMusicPavilionPlayback();

  const myUserKey = userInfo?._id || '';

  const [activePersona, setActivePersona] = useState<Persona | null>(
    () => currentPersona || allMyPersonas[0] || null
  );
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
  const [hasSearchedQueue, setHasSearchedQueue] = useState(false);
  const [queueSearchError, setQueueSearchError] = useState<string | null>(null);
  const [directUrlInput, setDirectUrlInput] = useState('');
  const [isPlaylistImportOpen, setIsPlaylistImportOpen] = useState(false);
  const [playlistImportInput, setPlaylistImportInput] = useState('');
  const [importingPlaylist, setImportingPlaylist] = useState(false);
  const [playlistImportStatus, setPlaylistImportStatus] = useState<{
    summary: string;
    playlistTitle: string;
    warnings: string[];
    unmatched: PlaylistImportResponse['unmatched'];
    error?: string;
  } | null>(null);

  // 私有待播列表（严格去标识化，仅 Supabase 云端）
  const [playlists, setPlaylists] = useState<SanitizedPrivatePlaylist[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingPlaylistTitle, setEditingPlaylistTitle] = useState('');

  // 歌词（仅手动点击「手动查找歌词」触发，内置缓存复用与防连点锁）
  const [lyricsData, setLyricsData] = useState<{
    trackId: string;
    status: 'idle' | 'loading' | 'loaded' | 'empty' | 'error';
    lines: LrcLine[];
    plain: string;
    error?: string;
  }>({ trackId: '', status: 'idle', lines: [], plain: '' });
  const lyricsMemoryCacheRef = useRef<
    Map<string, { status: 'loaded' | 'empty'; lines: LrcLine[]; plain: string }>
  >(new Map());
  const lyricsInflightRef = useRef<string | null>(null);

  // 弹窗
  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMusicSearchOpen, setIsMusicSearchOpen] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const unifiedVolTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingUnifiedVolRef = useRef<{
    roomId: string;
    creatorId: string;
    volume: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (unifiedVolTimerRef.current) {
        clearTimeout(unifiedVolTimerRef.current);
        unifiedVolTimerRef.current = null;
      }
      pendingUnifiedVolRef.current = null;
    };
  }, []);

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

  // 进入或恢复房间（若全局宿主已保活同一房间则瞬时复用播放器与实时会话）
  useEffect(() => {
    if (!roomId || !myUserKey) return;
    const seedPersona = currentPersona || allMyPersonas[0] || null;
    void ensureRoomJoined(roomId, seedPersona);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUserKey, ensureRoomJoined]);

  // 将视频舞台槽位绑定到全局持久化播放器宿主
  const handleStageSlotRef = useCallback(
    (el: HTMLDivElement | null) => {
      registerStageSlot(el);
    },
    [registerStageSlot]
  );

  useEffect(() => {
    setStageMediaVisible(Boolean(currentTrack && stageTab === 'video'));
    return () => {
      setStageMediaVisible(false);
    };
  }, [currentTrack, setStageMediaVisible, stageTab]);

  useEffect(() => {
    return () => {
      registerStageSlot(null);
      setStageMediaVisible(false);
    };
  }, [registerStageSlot, setStageMediaVisible]);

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

  const isLyricsForCurrent = Boolean(currentTrackId && lyricsData.trackId === currentTrackId);
  const lyricsLines = useMemo(
    () => (isLyricsForCurrent ? lyricsData.lines : []),
    [isLyricsForCurrent, lyricsData.lines]
  );
  const plainLyrics = isLyricsForCurrent ? lyricsData.plain : '';
  const lyricsStatus: 'idle' | 'loading' | 'loaded' | 'empty' | 'error' = isLyricsForCurrent
    ? lyricsData.status
    : 'idle';
  const lyricsError = isLyricsForCurrent ? lyricsData.error : undefined;
  const loadingLyrics = lyricsStatus === 'loading';

  // 手动查找当前曲目歌词（取消切歌/播放/展开歌词面板时的自动请求，保留缓存复用与防连点）
  const handleManualFetchLyrics = useCallback(async () => {
    if (!currentTrackId) return;
    if (lyricsInflightRef.current === currentTrackId) return;

    const cached = lyricsMemoryCacheRef.current.get(currentTrackId);
    if (cached && cached.status === 'loaded') {
      setLyricsData({
        trackId: currentTrackId,
        status: 'loaded',
        lines: cached.lines,
        plain: cached.plain,
      });
      toast.success('已从缓存加载歌词', { id: 'omnige-mp-lyrics-cache' });
      return;
    }

    lyricsInflightRef.current = currentTrackId;
    const reqTrackId = currentTrackId;
    setLyricsData({ trackId: reqTrackId, status: 'loading', lines: [], plain: '' });

    try {
      const res = await lyricsApi.getLyrics(
        currentTrackTitle,
        currentTrackArtist,
        currentTrackDuration,
        undefined,
        currentTrackVideoUrl,
        currentTrackPlatform,
        reqTrackId
      );
      const lines = res?.lines || [];
      const plain = res?.plain || '';
      const hasLyrics = lines.length > 0 || Boolean(plain.trim());
      if (hasLyrics) {
        lyricsMemoryCacheRef.current.set(reqTrackId, { status: 'loaded', lines, plain });
        setLyricsData({ trackId: reqTrackId, status: 'loaded', lines, plain });
      } else {
        lyricsMemoryCacheRef.current.set(reqTrackId, { status: 'empty', lines: [], plain: '' });
        setLyricsData({ trackId: reqTrackId, status: 'empty', lines: [], plain: '' });
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : '查找歌词失败，请稍后重试';
      setLyricsData({ trackId: reqTrackId, status: 'error', lines: [], plain: '', error: msg });
      toast.error(msg);
    } finally {
      if (lyricsInflightRef.current === reqTrackId) {
        lyricsInflightRef.current = null;
      }
    }
  }, [
    currentTrackArtist,
    currentTrackDuration,
    currentTrackId,
    currentTrackPlatform,
    currentTrackTitle,
    currentTrackVideoUrl,
  ]);

  const handleRetryLyrics = useCallback(() => {
    void handleManualFetchLyrics();
  }, [handleManualFetchLyrics]);

  // 媒体播放、切歌推进与进度时钟已上提至全局 MusicPavilionPlaybackProvider 保活

  // 离开 / 销毁房间（委托全局宿主清理播放器、Realtime 与历史记录）
  const handleExitRoom = async () => {
    await exitRoom(true);
  };

  const handleMinimize = () => {
    setStageMediaVisible(false);
    minimizeActiveRoom('/music-pavilion');
  };

  // 播放控制（委托全局宿主）
  const handleAdvanceTrack = advanceTrack;
  const handleTogglePlay = togglePlay;
  const handleSeek = seek;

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
  const handlePersonalVolumeChange = setPersonalVolume;
  const handleResetToUnifiedVolume = resetToUnifiedVolume;

  const flushUnifiedVolumeRpc = useCallback(() => {
    if (unifiedVolTimerRef.current) {
      clearTimeout(unifiedVolTimerRef.current);
      unifiedVolTimerRef.current = null;
    }
    const pending = pendingUnifiedVolRef.current;
    if (!pending) return;
    pendingUnifiedVolRef.current = null;
    void musicPavilionService
      .performAction(pending.roomId, pending.creatorId, 'set_unified_volume', {
        unifiedVolume: pending.volume,
      })
      .then((nextState) => {
        if (nextState) setRoomState(nextState);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : '调整统一音量失败'));
  }, [setRoomState]);

  // 统一音量（受房主设置权限控制；滑块拖动防抖，松手立即落库同步）
  const handleUnifiedVolumeChange = (val: number) => {
    if (!roomId || !room || !roomState) return;
    if (!canControlUnifiedVolume) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.volumeControlMode)}调整统一音量`);
      return;
    }
    const clamped = Math.min(1, Math.max(0, Math.round(val * 100) / 100));
    setRoomState((prev) => (prev ? { ...prev, unifiedVolume: clamped } : prev));
    pendingUnifiedVolRef.current = {
      roomId,
      creatorId: room.creatorId,
      volume: clamped,
    };
    if (unifiedVolTimerRef.current) {
      clearTimeout(unifiedVolTimerRef.current);
    }
    unifiedVolTimerRef.current = setTimeout(() => {
      flushUnifiedVolumeRpc();
    }, 180);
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
      setHasSearchedQueue(true);
      setQueueSearchError(null);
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
      const msg = err instanceof Error ? err.message : '搜索歌曲失败';
      setQueueSearchError(msg);
      setSearchResults([]);
      toast.error(msg);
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
    if ('error' in parsed) {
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

  // 导入外部歌单（YouTube Playlist / Spotify / Apple Music -> YT MV 优先）
  const handleImportPlaylist = async () => {
    if (!roomId || !room || !roomState) return;
    if (!canControlMusic) {
      toast.error(`当前房间仅限${getPermissionModeLabel(roomState.musicControlMode)}点歌`);
      return;
    }
    const raw = playlistImportInput.trim();
    if (!raw) {
      toast.error('请粘贴 YouTube / Spotify / Apple Music 歌单链接或 YouTube 歌单 ID');
      return;
    }
    const detected = detectPlaylistInput(raw);
    if (!detected) {
      setPlaylistImportStatus({
        playlistTitle: '',
        summary: '',
        warnings: [],
        unmatched: [],
        error: '无法识别该链接，请粘贴公开的 YouTube / Spotify / Apple Music 歌单链接或 YouTube 歌单 ID',
      });
      return;
    }

    setImportingPlaylist(true);
    setPlaylistImportStatus(null);
    try {
      const result = await musicApi.resolvePlaylist(raw);
      const { toAdd, duplicateCount } = deduplicateImportedTracks(roomState.queue, result.tracks);
      let addedCount = 0;
      const shouldStartPlayingFirst = roomState.queue.length === 0;
      let latestState = roomState;

      for (let i = 0; i < toAdd.length; i += 1) {
        try {
          const nextState = await musicPavilionService.performAction(
            roomId,
            room.creatorId,
            'queue_add',
            {
              track: toAdd[i],
              playNow: shouldStartPlayingFirst && i === 0,
            }
          );
          if (nextState) latestState = nextState;
          addedCount += 1;
        } catch {
          // 单首入队失败不阻断其余曲目与现有队列
        }
      }

      if (addedCount > 0) {
        setRoomState(latestState);
        setPlaylistImportInput('');
      }

      const summary = formatPlaylistImportSummary({
        added: addedCount,
        duplicateSkipped: duplicateCount,
        sourceSkipped: result.skipped,
        unmatchedCount: result.unmatched.length,
      });

      setPlaylistImportStatus({
        playlistTitle: result.playlistTitle,
        summary,
        warnings: result.warnings,
        unmatched: result.unmatched,
      });

      if (addedCount > 0) {
        toast.success(`「${result.playlistTitle}」${summary}`);
      } else {
        toast(summary, { icon: 'ℹ️' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入歌单失败，请稍后重试';
      setPlaylistImportStatus({
        playlistTitle: '',
        summary: '',
        warnings: [],
        unmatched: [],
        error: msg,
      });
      toast.error(msg);
    } finally {
      setImportingPlaylist(false);
    }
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

  const handleSelectMusicFromModal = async (item: MusicResult) => {
    const track: PavilionTrack = {
      id: item.id,
      title: item.title,
      artist: item.artist,
      coverUrl: item.coverUrl || '',
      videoUrl: item.videoUrl,
      platform: item.platform,
      duration: item.duration,
      durationSeconds: item.durationSeconds,
    };
    setIsMusicSearchOpen(false);
    await handleShareMusicCard(track);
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
    kind: 'music' | 'volume' | 'progress',
    mode: RoomPermissionMode
  ) => {
    if (!roomId || !room || !isCreator) return;
    const action =
      kind === 'music'
        ? 'set_music_control_mode'
        : kind === 'volume'
          ? 'set_volume_control_mode'
          : 'set_progress_control_mode';
    const payload =
      kind === 'music'
        ? { musicControlMode: mode }
        : kind === 'volume'
          ? { volumeControlMode: mode }
          : { progressControlMode: mode };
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

  return (
    <AnimatePresence mode="wait">
      {loading ? (
        <motion.div
          key="music-pavilion-loading"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: ROOM_TRANSITION_EASE }}
          className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300"
        >
          <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
          <p className="text-sm">正在进入乐音阁...</p>
        </motion.div>
      ) : room && roomState ? (
        <motion.div
          key={`music-pavilion-ready-${room._id}`}
          data-unified-ui="true"
          data-room-ready-container="true"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
          className="h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden"
        >
      {/* 播放器节点已常驻于 MusicPavilionPlaybackProvider 中 */}

      {/* 顶栏（单行紧凑、触控热区 >= 40px、窄屏不溢出） */}
      <header className="shrink-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-5 pt-[max(0.45rem,env(safe-area-inset-top,0px))] pb-2">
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
              <h1 className="text-sm sm:text-base font-bold leading-tight truncate">{room.name}</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5 truncate tabular-nums">
                乐音阁 · {roomState.activePersonas.length} 角色 ·{' '}
                {roomState.loopMode === 'single' ? '单曲循环' : '列表循环'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setIsPersonaModalOpen(true)}
              className="min-h-[40px] px-2 sm:px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="切换或添加在房角色"
            >
              <UserCheck className="w-4 h-4 text-indigo-500 shrink-0" />
              <span className="hidden sm:inline max-w-[84px] truncate">
                {activePersona?.displayName || activePersona?.name || '角色'}
              </span>
              <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {myJoinedPersonas.length}/{MAX_ROOM_PERSONAS_PER_ACCOUNT}
              </span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={handleMinimize}
              className="min-w-[40px] min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              title="缩小为全局悬浮卡片"
              aria-label="缩小为全局悬浮卡片"
            >
              <Minimize2 className="w-4 h-4" />
              <span className="hidden md:inline">缩小</span>
            </motion.button>

            {isCreator && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setIsSettingsOpen(true)}
                className="min-w-[40px] min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                title="房主管理"
                aria-label="房主管理"
              >
                <Crown className="w-4 h-4" />
                <span className="hidden md:inline">管理</span>
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => void handleExitRoom()}
              className="min-w-[40px] min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              title={isCreator ? '退出并解散房间' : '退出房间'}
            >
              <X className="w-4 h-4" />
              <span className="hidden md:inline">{isCreator ? '解散' : '退出'}</span>
            </motion.button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {autoplayBlocked && (
          <motion.button
            key="music-autoplay-banner"
            type="button"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
            onClick={() => void resumeAudioPlayback()}
            className="shrink-0 w-full px-4 py-2 bg-amber-50 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Volume2 className="w-4 h-4 animate-pulse" />
            <span>浏览器限制了自动播放 · 点击此处立即开启乐音阁声音</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* 主体：单树智能弹性布局 — 桌面常规双栏，宽屏与窄屏上下分层，切换零重建播放器 */}
      <div
        className={`flex-1 min-h-0 flex flex-col max-w-7xl w-full mx-auto overflow-hidden ${
          isTheaterExpanded ? '' : 'lg:flex-row'
        }`}
      >
        {/* 舞台区：MV 画面 / 歌词 + 播控 + 双轨音量 */}
        <section
          className={`bg-white/95 dark:bg-slate-900/95 border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-4 lg:px-5 pt-2 pb-2.5 lg:py-3.5 flex flex-col gap-2 ${
            isTheaterExpanded
              ? 'shrink-0 border-b'
              : 'shrink-0 border-b lg:w-[54%] xl:w-[56%] lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:border-b-0 lg:border-r'
          }`}
        >
          {/* 画面 / 歌词切换工具栏 */}
          <div className="shrink-0 flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="舞台视图"
              className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={stageTab === 'video'}
                onClick={() => setStageTab('video')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  stageTab === 'video'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Film className="w-3.5 h-3.5 shrink-0" />
                MV 画面
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={stageTab === 'lyrics'}
                onClick={() => setStageTab('lyrics')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  stageTab === 'lyrics'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Music2 className="w-3.5 h-3.5 shrink-0" />
                歌词
              </button>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              {currentTrack && canUseLyricsPip && (
                <button
                  type="button"
                  onClick={() => void toggleLyricsPip()}
                  aria-pressed={isLyricsPipOpen}
                  className={`min-h-[36px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition ${
                    isLyricsPipOpen
                      ? 'bg-sky-500 text-white shadow-sm'
                      : 'bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-600 dark:text-sky-400'
                  }`}
                  title={isLyricsPipOpen ? '关闭画中画歌词小窗' : '画中画歌词 / 挂起小窗'}
                  aria-label={isLyricsPipOpen ? '关闭画中画歌词小窗' : '画中画歌词 / 挂起小窗'}
                >
                  <PictureInPicture2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{isLyricsPipOpen ? '关闭小窗' : '画中画歌词'}</span>
                </button>
              )}
              {currentTrack && (
                <button
                  type="button"
                  onClick={() => void handleShareMusicCard(currentTrack)}
                  className="min-h-[36px] px-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="分享到公屏"
                  aria-label="分享到公屏"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">分享到公屏</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsTheaterExpanded((v) => !v)}
                aria-pressed={isTheaterExpanded}
                className="min-h-[36px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title={isTheaterExpanded ? '还原布局' : '展开宽屏'}
                aria-label={isTheaterExpanded ? '还原布局' : '展开宽屏'}
              >
                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{isTheaterExpanded ? '收起' : '宽屏'}</span>
              </button>
            </div>
          </div>

          {/* 独立层叠舞台：底层常驻播放器（切换歌词不断音）+ 顶层隔离歌词层（绝不遮挡/吞点击） */}
          <div
            className={`relative isolate w-full rounded-2xl overflow-hidden bg-slate-950 mx-auto ${
              stageTab === 'lyrics'
                ? isTheaterExpanded
                  ? 'h-[clamp(220px,42dvh,420px)] max-w-5xl'
                  : 'h-[clamp(186px,31dvh,272px)] lg:h-auto lg:flex-1 lg:min-h-[260px] lg:max-h-[calc(100dvh-248px)]'
                : isTheaterExpanded
                  ? 'aspect-video max-w-[min(100%,calc(42dvh*16/9))] max-h-[42dvh]'
                  : 'aspect-video max-w-[min(100%,calc(26dvh*16/9))] max-h-[clamp(146px,26dvh,228px)] lg:max-w-full lg:max-h-[calc(100dvh-280px)]'
            }`}
          >
            {/* 媒体常驻层：切至歌词时仅视觉隐藏并禁用指针事件，保留 iframe 与播放状态 */}
            <div
              data-stage-layer="media"
              aria-hidden={stageTab === 'lyrics'}
              className={`absolute inset-0 transition-opacity duration-150 ${
                stageTab === 'lyrics'
                  ? 'opacity-0 invisible pointer-events-none z-0'
                  : 'opacity-100 visible pointer-events-auto z-10'
              }`}
            >
              {!currentTrack ? (
                <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 gap-2 p-4 text-center bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/70">
                  <Disc3 className="w-9 h-9 text-indigo-400/80" />
                  <p className="text-sm font-medium">暂无播放曲目</p>
                  <button
                    type="button"
                    onClick={() => setBottomTab('queue')}
                    className="mt-0.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    前往点歌队列添加
                  </button>
                </div>
              ) : (
                <div ref={handleStageSlotRef} className="w-full h-full bg-slate-950" />
              )}
            </div>

            {/* 歌词独立浮层：显式 z-20 与不透明渐变背景，完全隔离播放器合成层与高频进度时钟重绘 */}
            <PavilionLyricsStageLayer
              stageTab={stageTab}
              currentTrack={currentTrack}
              lyricsLines={lyricsLines}
              plainLyrics={plainLyrics}
              loadingLyrics={loadingLyrics}
              lyricsStatus={lyricsStatus}
              lyricsError={lyricsError}
              canControlProgress={canControlProgress}
              progressControlMode={roomState.progressControlMode}
              onGoToQueue={() => setBottomTab('queue')}
              onRetryLyrics={handleRetryLyrics}
              onSeek={handleSeek}
            />
          </div>

          {/* 当前曲目摘要（仅在视频模式显示，歌词模式顶部已内置避免重复占用） */}
          {currentTrack && stageTab === 'video' && (
            <div className="shrink-0 flex items-center justify-between gap-2 min-w-0 px-0.5">
              <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentTrack.title}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  {' '}
                  · {currentTrack.artist}
                </span>
              </p>
              <span
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap"
                title={`进度条控制权限：${getPermissionModeLabel(roomState.progressControlMode)}`}
              >
                {!canControlProgress && <Lock className="w-3 h-3 text-amber-500" />}
                <span>进度：{getPermissionModeLabel(roomState.progressControlMode)}</span>
              </span>
            </div>
          )}

          {/* 播放失败恢复提示条 */}
          {playbackError && currentTrack && (
            <div
              role="alert"
              className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 text-xs"
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="truncate">{playbackError}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={retryCurrentTrack}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-semibold hover:bg-amber-100/70 dark:hover:bg-amber-900/50 cursor-pointer whitespace-nowrap"
                >
                  重试播放
                </button>
                {canControlMusic && roomState.queue.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleAdvanceTrack('next')}
                    className="min-h-[32px] px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer whitespace-nowrap"
                  >
                    下一首
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 播控与统一进度条（窄屏分两行防拥挤，触控热区更舒适；桌面自适应单行） */}
          <div className="shrink-0 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <div className="flex items-center gap-1.5 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => void handleAdvanceTrack('prev')}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="上一首"
              >
                <SkipBack className="w-4 h-4" />
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => void handleTogglePlay()}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center cursor-pointer shrink-0 shadow-sm"
                aria-label={roomState.isPlaying ? '暂停' : '播放'}
              >
                {roomState.isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => void handleAdvanceTrack('next')}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="下一首"
              >
                <SkipForward className="w-4 h-4" />
              </motion.button>
              <button
                type="button"
                onClick={() => void handleToggleLoopMode()}
                className={`min-w-[38px] min-h-[38px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                  roomState.loopMode === 'single'
                    ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
                title={roomState.loopMode === 'single' ? '当前：单曲循环' : '当前：列表循环'}
                aria-label={roomState.loopMode === 'single' ? '切换为列表循环' : '切换为单曲循环'}
              >
                {roomState.loopMode === 'single' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
                <span className="hidden sm:inline lg:hidden xl:inline">
                  {roomState.loopMode === 'single' ? '单曲循环' : '列表循环'}
                </span>
              </button>
              <button
                type="button"
                disabled={isResyncing}
                aria-busy={isResyncing}
                onClick={() => void resyncPlayback()}
                className="min-w-[36px] min-h-[38px] px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed text-slate-600 dark:text-slate-300 text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-opacity"
                title={isResyncing ? '正在同步房间进度…' : '重新与房间进度同步'}
                aria-label={isResyncing ? '正在同步房间进度' : '重新与房间进度同步'}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isResyncing ? 'animate-spin' : ''}`} />
                <span className="hidden min-[420px]:inline sm:inline lg:hidden xl:inline">
                  {isResyncing ? '同步中' : '同步'}
                </span>
              </button>
            </div>

            <PavilionProgressScrubber
              canControlProgress={canControlProgress}
              hasTrack={Boolean(currentTrack)}
              progressControlMode={roomState.progressControlMode}
              setScrubbing={setScrubbing}
              onSeek={handleSeek}
            />
          </div>

          {/* 双轨音量（窄屏单列宽敞易拖，横屏/大屏双列与单行自适应） */}
          <div className="shrink-0 grid grid-cols-1 min-[430px]:grid-cols-2 gap-x-3 gap-y-1.5 sm:flex sm:items-center sm:gap-4 text-xs pt-0.5">
            <div className="flex items-center gap-1.5 min-w-0 sm:flex-1 min-h-[34px]">
              <button
                type="button"
                onClick={toggleLocalMute}
                className="min-w-[34px] min-h-[34px] rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
                aria-label={isLocalMuted ? '取消静音' : '静音'}
              >
                {isLocalMuted || effectiveVolume <= 0 ? (
                  <VolumeX className="w-4 h-4 text-rose-500" />
                ) : (
                  <Volume2 className="w-4 h-4 text-indigo-500" />
                )}
              </button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                {volPref.isPersonalOverride ? '自调' : '跟随'}
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isLocalMuted ? 0 : effectiveVolume}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onChange={(e) => {
                  e.stopPropagation();
                  handlePersonalVolumeChange(Number(e.target.value));
                }}
                className="flex-1 min-w-0 accent-indigo-600 h-1.5 cursor-pointer"
                aria-label="我的音量"
              />
              <span className="text-[11px] tabular-nums w-8 text-right text-slate-600 dark:text-slate-300 shrink-0">
                {Math.round((isLocalMuted ? 0 : effectiveVolume) * 100)}%
              </span>
              {volPref.isPersonalOverride && (
                <button
                  type="button"
                  onClick={handleResetToUnifiedVolume}
                  className="p-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer shrink-0"
                  title="恢复跟随统一音量"
                  aria-label="恢复跟随统一音量"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 min-w-0 sm:flex-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                统一
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                disabled={!canControlUnifiedVolume}
                value={roomState.unifiedVolume}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onChange={(e) => {
                  e.stopPropagation();
                  handleUnifiedVolumeChange(Number(e.target.value));
                }}
                onPointerUp={flushUnifiedVolumeRpc}
                onMouseUp={flushUnifiedVolumeRpc}
                onTouchEnd={flushUnifiedVolumeRpc}
                onBlur={flushUnifiedVolumeRpc}
                className="flex-1 min-w-0 accent-cyan-600 h-1.5 cursor-pointer disabled:opacity-40"
                aria-label="房间统一音量"
              />
              <span className="text-[11px] tabular-nums w-8 text-right text-slate-500 dark:text-slate-400 shrink-0">
                {Math.round(roomState.unifiedVolume * 100)}%
              </span>
            </div>
          </div>

          {/* 淡入淡出时长调节（0–12秒，本地偏好并同步全局播放器） */}
          <div className="shrink-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs pt-0.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
                title="设置播放、暂停、切歌及曲尾淡入淡出时长（0–12秒）"
              >
                <AudioLines className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                淡入淡出
              </span>
              <input
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={fadeSeconds}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onChange={(e) => {
                  e.stopPropagation();
                  setFadeSeconds(Number(e.target.value));
                }}
                className="flex-1 min-w-0 max-w-[220px] accent-cyan-600 h-1.5 cursor-pointer"
                aria-label="音频淡入淡出时长（0到12秒）"
              />
              <span className="text-[11px] tabular-nums w-10 text-slate-500 dark:text-slate-400 shrink-0">
                {fadeSeconds > 0 ? `${fadeSeconds}s` : '关闭'}
              </span>
            </div>
            {!canFadeCurrentSource && fadeSeconds > 0 && currentTrack && (
              <span className="text-[11px] text-amber-600 dark:text-amber-400 leading-tight">
                当前外链音源（如 B站 iframe）不支持程序化调节音量，已安全降级
              </span>
            )}
          </div>
        </section>

        {/* 互动面板：桌面常规位于右侧通高，宽屏/移动端位于舞台下方 */}
        <section className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-50/70 dark:bg-slate-950/60">
          <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200/80 dark:border-slate-800 px-2.5 sm:px-4 py-1.5 flex items-center gap-1 overflow-x-auto">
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
                  className={`shrink-0 min-h-[36px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap tabular-nums ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* 内容区 */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <AnimatePresence mode="wait">
          {bottomTab === 'chat' && (
            <motion.div
              key="music-tab-chat"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 min-h-0 flex flex-col w-full"
            >
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-2.5 sm:px-5 py-3 space-y-2.5 w-full">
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
                        <div className="w-8 h-8 aspect-square shrink-0 flex items-center justify-center">
                          <AvatarFrame
                            avatarUrl={msg.senderAvatar || ''}
                            frameName={
                              roomState.activePersonas.find((ap) => ap.personaId === msg.personaId)
                                ?.avatarFrame || null
                            }
                            pixelSize={32}
                            alt={msg.sender}
                          />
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
                                    {currentTrack?.id === cardTrack.id && roomState.isPlaying ? ' · 播放中' : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex border-t border-indigo-100 dark:border-indigo-900/60 divide-x divide-indigo-100 dark:divide-indigo-900/60">
                                <button
                                  type="button"
                                  onClick={() => void handleAddTrackToQueue(cardTrack, true)}
                                  className="flex-1 min-h-[40px] bg-indigo-600/5 hover:bg-indigo-600/10 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                  <span>立即播放</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAddTrackToQueue(cardTrack, false)}
                                  className="flex-1 min-h-[40px] bg-indigo-50/60 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>加入待播</span>
                                </button>
                              </div>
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
                <button
                  type="button"
                  onClick={() => setIsMusicSearchOpen(true)}
                  className="min-w-[42px] min-h-[42px] rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 cursor-pointer"
                  title="搜歌并分享音乐卡片到公屏"
                  aria-label="搜歌并分享音乐卡片到公屏"
                >
                  <Search className="w-4 h-4" />
                </button>
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => void handleShareMusicCard(currentTrack)}
                    className="min-w-[42px] min-h-[42px] rounded-xl bg-cyan-50 dark:bg-cyan-950/40 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0 cursor-pointer"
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
                  className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-indigo-400/50"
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
            </motion.div>
          )}

          {bottomTab === 'queue' && (
            <motion.div
              key="music-tab-queue"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-3 sm:px-5 py-3 space-y-4"
            >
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
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-sm outline-none focus:border-indigo-400"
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

                {/* 歌单导入面板（YouTube Playlist / Spotify / Apple Music -> YT MV） */}
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsPlaylistImportOpen((v) => !v)}
                    aria-expanded={isPlaylistImportOpen}
                    className="w-full min-h-[42px] px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <ListMusic className="w-4 h-4 text-sky-500 shrink-0" />
                      <span className="truncate">导入歌单（YouTube / Spotify / Apple Music）</span>
                    </span>
                    {isPlaylistImportOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>

                  {isPlaylistImportOpen && (
                    <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        支持公开 YouTube 播放列表链接/ID，或 Spotify / Apple Music 分享歌单（自动在 YouTube 优先匹配官方 MV 加入队列，自动去重且不覆盖现有队列）。
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={playlistImportInput}
                          onChange={(e) => setPlaylistImportInput(e.target.value)}
                          placeholder="粘贴歌单链接或 YouTube Playlist ID..."
                          className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs outline-none focus:border-sky-400"
                        />
                        <button
                          type="button"
                          disabled={importingPlaylist || !playlistImportInput.trim()}
                          onClick={() => void handleImportPlaylist()}
                          className="min-h-[40px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          {importingPlaylist ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>解析匹配中...</span>
                            </>
                          ) : (
                            <span>导入到队列</span>
                          )}
                        </button>
                      </div>

                      {playlistImportStatus?.error && (
                        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60 px-3 py-2 text-[11px] text-rose-600 dark:text-rose-300 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{playlistImportStatus.error}</span>
                        </div>
                      )}

                      {playlistImportStatus && !playlistImportStatus.error && (
                        <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50 px-3 py-2 space-y-1.5 text-[11px]">
                          <p className="font-semibold text-sky-800 dark:text-sky-200">
                            {playlistImportStatus.playlistTitle}：{playlistImportStatus.summary}
                          </p>
                          {playlistImportStatus.warnings.map((w, idx) => (
                            <p key={idx} className="text-amber-700 dark:text-amber-300">
                              • {w}
                            </p>
                          ))}
                          {playlistImportStatus.unmatched.length > 0 && (
                            <details className="text-slate-600 dark:text-slate-300">
                              <summary className="cursor-pointer font-medium">
                                查看未匹配的 {playlistImportStatus.unmatched.length} 首曲目
                              </summary>
                              <ul className="mt-1 space-y-0.5 pl-3 list-disc max-h-28 overflow-y-auto">
                                {playlistImportStatus.unmatched.map((u, idx) => (
                                  <li key={idx}>
                                    {u.title}
                                    {u.artist ? ` - ${u.artist}` : ''}
                                    {u.reason ? `（${u.reason}）` : ''}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {searching ? (
                <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  <span>正在搜索歌曲...</span>
                </div>
              ) : queueSearchError ? (
                <div className="rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-rose-50/70 dark:bg-rose-950/30 p-3 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{queueSearchError}</span>
                </div>
              ) : hasSearchedQueue && searchResults.length === 0 ? (
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-4 text-center text-xs text-slate-400">
                  未找到匹配曲目，请尝试更换关键词或切换平台
                </div>
              ) : searchResults.length > 0 ? (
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
                        aria-label="发送音乐卡片到聊天"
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
              ) : null}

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
            </motion.div>
          )}

          {bottomTab === 'playlists' && (
            <motion.div
              key="music-tab-playlists"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-4"
            >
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
            </motion.div>
          )}

          {bottomTab === 'members' && (
            <motion.div
              key="music-tab-members"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-2"
            >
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
            </motion.div>
          )}
          </AnimatePresence>
          </div>
        </section>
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
      <AnimatePresence>
        {isSettingsOpen && isCreator && (
          <motion.div
            key="music-settings-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-sm"
            onClick={() => setIsSettingsOpen(false)}
          >
            <motion.div
              key="music-settings-dialog"
              initial={{ opacity: 0, y: 26, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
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

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  谁可以拖动统一进度条
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['host_only', 'host_and_admin', 'everyone'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void handleUpdatePermission('progress', mode)}
                      className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        roomState.progressControlMode === mode
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {getPermissionModeLabel(mode)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <MusicSearchModal
        isOpen={isMusicSearchOpen}
        onClose={() => setIsMusicSearchOpen(false)}
        onSelect={(item) => void handleSelectMusicFromModal(item)}
      />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

export default MusicPavilionDetail;
