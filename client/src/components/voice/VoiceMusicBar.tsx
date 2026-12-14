// client/src/components/voice/VoiceMusicBar.tsx
// 万物阁语音房共享音乐条：与全站 MusicPlayerContext 双向联动 + 说话时温和音频闪避 + 支持本地伴奏静音

import React, { useEffect, useRef, useState } from 'react';
import { Disc3, Music2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import MusicSearchModal, { type MusicResult } from '../chat/MusicSearchModal';
import type { VoiceSharedMusicState } from '../../services/voiceTypes';

interface VoiceMusicBarProps {
  roomId: string;
  roomName: string;
  sharedMusic: VoiceSharedMusicState | null;
  canControlMusic: boolean;
  isAnyoneSpeaking: boolean;
  currentUserId: string;
  currentPersonaName: string;
  onUpdateSharedMusic: (next: VoiceSharedMusicState | null) => Promise<void>;
}

export const VoiceMusicBar: React.FC<VoiceMusicBarProps> = ({
  roomId,
  roomName,
  sharedMusic,
  canControlMusic,
  isAnyoneSpeaking,
  currentUserId,
  currentPersonaName,
  onUpdateSharedMusic,
}) => {
  const {
    currentTrack,
    isPlaying: localIsPlaying,
    audioRef,
    playTrack,
    togglePlayPause,
    seekTo,
    stopAndClose,
    getTrackKey,
  } = useMusicPlayer();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [localMuted, setLocalMuted] = useState(false);
  const lastSyncSigRef = useRef<string>('');

  // 将房间权威共享音乐同步至全站全局播放器（避免循环）
  useEffect(() => {
    if (!sharedMusic || !sharedMusic.track || localMuted) {
      return;
    }

    const sig = `${sharedMusic.track.videoUrl}:${sharedMusic.isPlaying}:${sharedMusic.baseTime}:${sharedMusic.updatedAt}`;
    if (sig === lastSyncSigRef.current) return;
    lastSyncSigRef.current = sig;

    const targetKey = getTrackKey({
      videoUrl: sharedMusic.track.videoUrl,
      platform: sharedMusic.track.platform as MusicResult['platform'],
      id: sharedMusic.track.id,
    });
    const currentKey = currentTrack ? getTrackKey(currentTrack) : null;

    if (currentKey !== targetKey) {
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
      const elapsed = sharedMusic.isPlaying
        ? Math.max(0, (Date.now() - (sharedMusic.updatedAt || Date.now())) / 1000)
        : 0;
      const targetPos = Number(sharedMusic.baseTime || 0) + elapsed;
      if (targetPos > 2) {
        setTimeout(() => seekTo(targetPos), 450);
      }
    } else if (sharedMusic.isPlaying !== localIsPlaying) {
      togglePlayPause();
    }
  }, [
    currentTrack,
    getTrackKey,
    localIsPlaying,
    localMuted,
    playTrack,
    roomId,
    roomName,
    seekTo,
    sharedMusic,
    togglePlayPause,
  ]);

  // 人声闪避（Ducking）：有人说话时柔和降低直链音频伴奏音量
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    if (localMuted) {
      audioEl.volume = 0;
    } else {
      audioEl.volume = isAnyoneSpeaking ? 0.22 : 0.72;
    }
  }, [audioRef, isAnyoneSpeaking, localMuted]);

  const handleSelectTrack = async (item: MusicResult) => {
    try {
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
      toast.success(`已为全房点播「${item.title}」`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '点播共享音乐失败');
    }
  };

  const handleToggleSharedPlay = async () => {
    if (!sharedMusic) return;
    if (!canControlMusic) {
      toast('仅房主、房管或麦上成员可切歌或暂停全房音乐（您可点击右侧静音）', { icon: '🎵' });
      return;
    }
    const elapsed = sharedMusic.isPlaying
      ? Math.max(0, (Date.now() - (sharedMusic.updatedAt || Date.now())) / 1000)
      : 0;
    await onUpdateSharedMusic({
      ...sharedMusic,
      isPlaying: !sharedMusic.isPlaying,
      baseTime: Number(sharedMusic.baseTime || 0) + elapsed,
      updatedAt: Date.now(),
      updatedBy: {
        userId: currentUserId,
        personaName: currentPersonaName,
      },
    }).catch((err: unknown) =>
      toast.error(err instanceof Error ? err.message : '操作失败')
    );
  };

  const handleClearMusic = async () => {
    if (!canControlMusic) return;
    await onUpdateSharedMusic(null).catch(() => {});
    stopAndClose();
    toast.success('已关闭房间共享背景音乐');
  };

  const handleToggleLocalMute = () => {
    const nextMuted = !localMuted;
    setLocalMuted(nextMuted);
    if (nextMuted && localIsPlaying) {
      togglePlayPause();
    } else if (!nextMuted && sharedMusic?.isPlaying && !localIsPlaying) {
      togglePlayPause();
    }
  };

  return (
    <>
      <div
        data-unified-ui="true"
        className="rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-sky-100 dark:border-slate-700/80 px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            {sharedMusic?.isPlaying && !localMuted ? (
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
              {sharedMusic?.track
                ? `${sharedMusic.track.artist} · 点歌：${sharedMusic.updatedBy?.personaName || '嘉宾'}`
                : '与全局播放器联动，支持自动人声闪避'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {sharedMusic && (
            <>
              <button
                type="button"
                onClick={handleToggleLocalMute}
                className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
                title={localMuted ? '恢复本地伴奏' : '本地静音伴奏'}
              >
                {localMuted ? (
                  <VolumeX className="w-4 h-4 text-rose-500" />
                ) : (
                  <Volume2 className="w-4 h-4 text-sky-500" />
                )}
              </button>

              {canControlMusic && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleSharedPlay}
                    className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-xl bg-sky-50 dark:bg-sky-900/40 hover:bg-sky-100 text-sky-600 dark:text-sky-300 flex items-center justify-center transition cursor-pointer"
                    title={sharedMusic.isPlaying ? '全房暂停音乐' : '全房继续音乐'}
                  >
                    {sharedMusic.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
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
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (!canControlMusic) {
                toast('仅房主、房管或麦上成员可点播全房共享音乐', { icon: '🎵' });
                return;
              }
              setIsSearchOpen(true);
            }}
            className={`min-h-[38px] sm:min-h-[32px] px-3 rounded-xl text-xs font-semibold transition cursor-pointer ${
              canControlMusic
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {sharedMusic ? '切歌' : '点歌'}
          </button>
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
