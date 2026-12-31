// client/src/components/voice/VoiceMusicBar.tsx
// 万物阁语音房共享音乐条：观影互斥锁定、点歌权限提示、统一音量与人声闪避

import React, { useEffect, useRef, useState } from 'react';
import { Disc3, Film, Lock, Music2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import MusicSearchModal, { type MusicResult } from '../chat/MusicSearchModal';
import type { MusicControlMode, VoiceSharedMusicState } from '../../services/voiceTypes';
import {
  MUSIC_CONTROL_MODE_DESCRIPTIONS,
  computeDuckedVolume,
  getVoiceSharedMusicAnchorKey,
  hasVolumeDelta,
  shouldCleanupGlobalMusicForRoom,
} from '../../utils/voiceRoomHelpers';
import { computeAuthoritativePlaybackTime } from '../../utils/musicPavilionHelpers';
import { voiceRealtimeService } from '../../services/voiceRealtimeService';

interface VoiceMusicBarProps {
  roomId: string;
  roomName: string;
  sharedMusic: VoiceSharedMusicState | null;
  canControlMusic: boolean;
  musicControlMode: MusicControlMode;
  isWatchPartyActive: boolean;
  isAnyoneSpeaking: boolean;
  currentUserId: string;
  currentPersonaName: string;
  onUpdateSharedMusic: (next: VoiceSharedMusicState | null) => Promise<void>;
  onRequestStopWatchParty?: () => Promise<void>;
}

export const VoiceMusicBar: React.FC<VoiceMusicBarProps> = ({
  roomId,
  roomName,
  sharedMusic,
  canControlMusic,
  musicControlMode,
  isWatchPartyActive,
  isAnyoneSpeaking,
  currentUserId,
  currentPersonaName,
  onUpdateSharedMusic,
  onRequestStopWatchParty,
}) => {
  const {
    currentTrack,
    origin,
    isPlaying: localIsPlaying,
    volume,
    isMuted: globalMuted,
    audioRef,
    playTrack,
    togglePlayPause,
    seekTo,
    setVolume,
    toggleMute,
    stopAndClose,
    getTrackKey,
  } = useMusicPlayer();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [localMuted, setLocalMuted] = useState(false);
  const lastSyncSigRef = useRef<string>('');
  const lastAppliedVolumeRef = useRef<number | null>(null);
  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const permissionDeniedMsg = MUSIC_CONTROL_MODE_DESCRIPTIONS[musicControlMode];
  const effectiveMuted = localMuted || globalMuted;

  // 当同步观影开启时，自动暂停本机来自该语音房的音乐播放，防止双音轨混响
  useEffect(() => {
    if (!isWatchPartyActive) return;
    if (localIsPlaying && shouldCleanupGlobalMusicForRoom(origin?.route, roomId)) {
      togglePlayPause();
    }
  }, [isWatchPartyActive, localIsPlaying, origin?.route, roomId, togglePlayPause]);

  // 将房间权威共享音乐同步至全站全局播放器（观影活跃时不自动抢播）
  useEffect(() => {
    if (!sharedMusic || !sharedMusic.track || localMuted || isWatchPartyActive) {
      return;
    }

    const sig = getVoiceSharedMusicAnchorKey(sharedMusic);
    if (!sig || sig === lastSyncSigRef.current) return;
    lastSyncSigRef.current = sig;

    const targetKey = getTrackKey({
      videoUrl: sharedMusic.track.videoUrl,
      platform: sharedMusic.track.platform as MusicResult['platform'],
      id: sharedMusic.track.id,
    });
    const currentKey = currentTrack ? getTrackKey(currentTrack) : null;

    if (currentKey !== targetKey) {
      // 房间共享音乐处于暂停状态时，不主动调用 playTrack 自动开播以免造成静音/暂停却响起
      if (!sharedMusic.isPlaying) {
        return;
      }
      playTrack(
        {
          id: sharedMusic.track.id,
          title: sharedMusic.track.title,
          artist: sharedMusic.track.artist,
          coverUrl: sharedMusic.track.coverUrl,
          videoUrl: sharedMusic.track.videoUrl,
          platform: sharedMusic.track.platform as MusicResult['platform'],
          duration: sharedMusic.track.duration,
          durationSeconds: sharedMusic.track.durationSeconds,
        },
        {
          route: `/voice-room/${roomId}`,
          label: `语音房 · ${roomName}`,
          type: 'other',
        }
      );
      const targetPos = computeAuthoritativePlaybackTime({
        baseTime: Number(sharedMusic.baseTime || 0),
        updatedAt: Number(sharedMusic.updatedAt || 0),
        isPlaying: true,
        nowMs: Date.now(),
        clockOffsetMs: voiceRealtimeService.getServerClockOffsetMs(),
      });
      if (seekTimerRef.current) {
        clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
      if (targetPos > 2) {
        seekTimerRef.current = setTimeout(() => {
          seekTimerRef.current = null;
          seekTo(targetPos);
        }, 450);
      }
    } else if (sharedMusic.isPlaying !== localIsPlaying) {
      togglePlayPause();
    }
  }, [
    currentTrack,
    getTrackKey,
    isWatchPartyActive,
    localIsPlaying,
    localMuted,
    playTrack,
    roomId,
    roomName,
    seekTo,
    sharedMusic,
    togglePlayPause,
  ]);

  // 仅在组件卸载时清理待执行的进度校准定时器，避免 localIsPlaying 变化误取消 seek
  useEffect(() => {
    return () => {
      if (seekTimerRef.current) {
        clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
    };
  }, []);

  // 统一音量 + 人声闪避（Ducking）：仅在音量发生真实变化时写入 audio.volume
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    const nextVol = computeDuckedVolume(volume, isAnyoneSpeaking, effectiveMuted);
    if (
      hasVolumeDelta(lastAppliedVolumeRef.current, nextVol, 0.002) ||
      hasVolumeDelta(audioEl.volume, nextVol, 0.002)
    ) {
      lastAppliedVolumeRef.current = nextVol;
      audioEl.volume = nextVol;
    }
  }, [audioRef, effectiveMuted, isAnyoneSpeaking, volume]);

  // 若房间共享音乐被清空且全局播放器正在播放本房来源歌曲，同步关闭清理
  useEffect(() => {
    if (!sharedMusic && shouldCleanupGlobalMusicForRoom(origin?.route, roomId)) {
      lastSyncSigRef.current = '';
      stopAndClose();
    }
  }, [origin?.route, roomId, sharedMusic, stopAndClose]);

  const handleSelectTrack = async (item: MusicResult) => {
    try {
      if (isWatchPartyActive && onRequestStopWatchParty) {
        await onRequestStopWatchParty();
      }
      await onUpdateSharedMusic({
        track: {
          id: item.id,
          title: item.title,
          artist: item.artist,
          coverUrl: item.coverUrl,
          videoUrl: item.videoUrl,
          platform: item.platform,
          duration: item.duration,
          durationSeconds: item.durationSeconds,
        },
        isPlaying: true,
        baseTime: 0,
        updatedAt: Date.now(),
        updatedBy: {
          userId: currentUserId,
          personaName: currentPersonaName,
        },
      });
      setLocalMuted(false);
      toast.success(
        isWatchPartyActive
          ? `已切换为共享音乐「${item.title}」，同步观影已退出`
          : `已为全房点播「${item.title}」`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '点播共享音乐失败');
    }
  };

  const handleToggleSharedPlay = async () => {
    if (!sharedMusic) return;
    if (!canControlMusic) {
      toast(`${permissionDeniedMsg}（您可调节本地音量或静音）`, { icon: '🎵' });
      return;
    }
    const willPlay = !sharedMusic.isPlaying;
    if (willPlay && isWatchPartyActive && onRequestStopWatchParty) {
      await onRequestStopWatchParty();
      toast('已退出同步观影并恢复音乐播放', { icon: '🎵' });
    }
    const calibratedBaseTime = computeAuthoritativePlaybackTime({
      baseTime: Number(sharedMusic.baseTime || 0),
      updatedAt: Number(sharedMusic.updatedAt || 0),
      isPlaying: Boolean(sharedMusic.isPlaying),
      nowMs: Date.now(),
      clockOffsetMs: voiceRealtimeService.getServerClockOffsetMs(),
    });
    await onUpdateSharedMusic({
      ...sharedMusic,
      isPlaying: willPlay,
      baseTime: calibratedBaseTime,
      updatedAt: Date.now(),
      updatedBy: {
        userId: currentUserId,
        personaName: currentPersonaName,
      },
    }).catch((err: unknown) => {
      lastSyncSigRef.current = '';
      toast.error(err instanceof Error ? err.message : '操作失败');
    });
  };

  const handleClearMusic = async () => {
    if (!canControlMusic) return;
    await onUpdateSharedMusic(null).catch(() => {});
    if (shouldCleanupGlobalMusicForRoom(origin?.route, roomId)) {
      stopAndClose();
    }
    toast.success('已关闭房间共享背景音乐');
  };

  const handleToggleLocalMute = () => {
    if (globalMuted) {
      toggleMute();
      setLocalMuted(false);
      return;
    }
    const nextMuted = !localMuted;
    setLocalMuted(nextMuted);
    if (nextMuted && localIsPlaying && shouldCleanupGlobalMusicForRoom(origin?.route, roomId)) {
      togglePlayPause();
    } else if (
      !nextMuted &&
      !isWatchPartyActive &&
      sharedMusic?.isPlaying &&
      !localIsPlaying &&
      shouldCleanupGlobalMusicForRoom(origin?.route, roomId)
    ) {
      togglePlayPause();
    }
  };

  const handleOpenSearch = () => {
    if (!canControlMusic) {
      toast(permissionDeniedMsg, { icon: '🔒' });
      return;
    }
    if (isWatchPartyActive) {
      toast('同步观影中，点歌后将自动退出同步观影', { icon: 'ℹ️' });
    }
    setIsSearchOpen(true);
  };

  return (
    <>
      <div
        data-unified-ui="true"
        className="rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-sky-100 dark:border-slate-700/80 px-3.5 py-2.5 shadow-sm space-y-2"
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-sm ${
                isWatchPartyActive
                  ? 'bg-slate-400 dark:bg-slate-700'
                  : 'bg-gradient-to-br from-sky-500 to-cyan-500'
              }`}
            >
              {isWatchPartyActive ? (
                <Film className="w-4 h-4" />
              ) : sharedMusic?.isPlaying && !effectiveMuted ? (
                <Disc3 className="w-4 h-4 animate-spin" />
              ) : (
                <Music2 className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {sharedMusic?.track?.title || '房间共享音乐（未点播）'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isWatchPartyActive
                  ? '同步观影进行中 · 已自动暂停并锁定点歌播放'
                  : sharedMusic?.track
                    ? `${sharedMusic.track.artist} · 点歌：${sharedMusic.updatedBy?.personaName || '嘉宾'}`
                    : `${permissionDeniedMsg} · 支持统一音量`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {sharedMusic && canControlMusic && (
              <>
                <button
                  type="button"
                  onClick={handleToggleSharedPlay}
                  className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-xl bg-sky-50 dark:bg-sky-900/40 hover:bg-sky-100 text-sky-600 dark:text-sky-300 flex items-center justify-center transition cursor-pointer"
                  title={
                    isWatchPartyActive
                      ? '退出观影并播放音乐'
                      : sharedMusic.isPlaying
                        ? '全房暂停音乐'
                        : '全房继续音乐'
                  }
                >
                  {sharedMusic.isPlaying && !isWatchPartyActive ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleClearMusic}
                  className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 text-slate-500 hover:text-rose-500 flex items-center justify-center transition cursor-pointer"
                  title="停止并关闭房间音乐"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleOpenSearch}
              className={`min-h-[38px] sm:min-h-[32px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1 transition cursor-pointer ${
                canControlMusic
                  ? isWatchPartyActive
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-100 dark:hover:bg-slate-700'
                    : 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
              }`}
              title={
                !canControlMusic
                  ? permissionDeniedMsg
                  : isWatchPartyActive
                    ? '点歌将自动退出同步观影'
                    : undefined
              }
            >
              {!canControlMusic && <Lock className="w-3 h-3" />}
              <span>{sharedMusic ? '切歌' : '点歌'}</span>
            </button>
          </div>
        </div>

        {/* 统一媒体音量控制条（联动全局播放器与同步观影） */}
        <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={handleToggleLocalMute}
            className="min-w-[30px] min-h-[28px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer shrink-0"
            title={effectiveMuted ? '取消静音' : '静音媒体'}
            aria-label={effectiveMuted ? '取消静音' : '静音媒体'}
          >
            {effectiveMuted || volume <= 0 ? (
              <VolumeX className="w-3.5 h-3.5 text-rose-500" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-sky-500" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={effectiveMuted ? 0 : volume}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onChange={(e) => {
              e.stopPropagation();
              const next = parseFloat(e.target.value);
              if (next > 0 && localMuted) setLocalMuted(false);
              setVolume(next);
            }}
            aria-label="房间与全局统一音量"
            className="flex-1 h-1.5 accent-sky-500 cursor-pointer"
          />
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums w-9 text-right shrink-0">
            {Math.round((effectiveMuted ? 0 : volume) * 100)}%
          </span>
        </div>
      </div>

      <MusicSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onSelect={handleSelectTrack}
        initialTab="music"
      />
    </>
  );
};

export default VoiceMusicBar;
