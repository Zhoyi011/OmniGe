// client/src/components/common/GlobalMinimizedRoomCard.tsx
// 全局房间缩小悬浮卡片：对齐聊天室 MusicCard 紧凑卡片质感（封面缩略图、曲名/房名、播控、回到房间、退出清理与底部微进度条）

import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowUpRight, Disc3, Mic, Pause, Play, X } from 'lucide-react';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import { useMusicPavilionPlayback } from '../../contexts/MusicPavilionPlaybackContext';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { getRoomRoute } from '../../utils/musicPavilionHelpers';

const STORAGE_KEY_ROOM_FLOAT_POS = 'omnige_minimized_room_pos_v1';

interface FloatPos {
  right: number;
  bottom: number;
}

function clampFloatPos(pos: FloatPos): FloatPos {
  if (typeof window === 'undefined') return pos;
  const maxRight = Math.max(12, window.innerWidth - 260);
  const maxBottom = Math.max(16, window.innerHeight - 92);
  return {
    right: Math.max(12, Math.min(maxRight, pos.right)),
    bottom: Math.max(16, Math.min(maxBottom, pos.bottom)),
  };
}

function loadFloatPos(): FloatPos {
  if (typeof window === 'undefined') return { right: 16, bottom: 88 };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_ROOM_FLOAT_POS);
    if (!raw) return { right: 16, bottom: 88 };
    const parsed = JSON.parse(raw) as Partial<FloatPos>;
    if (
      typeof parsed.right === 'number' &&
      Number.isFinite(parsed.right) &&
      typeof parsed.bottom === 'number' &&
      Number.isFinite(parsed.bottom)
    ) {
      return clampFloatPos({ right: parsed.right, bottom: parsed.bottom });
    }
  } catch {
    // ignore storage errors
  }
  return { right: 16, bottom: 88 };
}

export const GlobalMinimizedRoomCard: React.FC = () => {
  const location = useLocation();
  const { activeRoom, expandActiveRoom, leaveActiveRoom } = useActiveRoom();
  const { togglePlayFromCard } = useMusicPavilionPlayback();
  const { isPipMode } = useMusicPlayer();
  const { isKeyboardOpen } = useKeyboardHeight();

  const [pos, setPos] = useState<FloatPos>(loadFloatPos);
  const latestPosRef = useRef<FloatPos>(pos);
  const draggingRef = useRef<{
    startX: number;
    startY: number;
    origRight: number;
    origBottom: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    latestPosRef.current = pos;
  }, [pos]);

  useEffect(() => {
    const handleResize = () => {
      setPos((prev) => clampFloatPos(prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (!activeRoom || !activeRoom.isMinimized || isPipMode || isKeyboardOpen) {
    return null;
  }

  const roomRoute = getRoomRoute(activeRoom.type, activeRoom.roomId);
  if (location.pathname === roomRoute) {
    return null;
  }

  const isMusicPavilion = activeRoom.type === 'music_pavilion';
  const hasTrack = Boolean(activeRoom.trackTitle);
  const progressPct =
    typeof activeRoom.progressPct === 'number' && Number.isFinite(activeRoom.progressPct)
      ? Math.min(100, Math.max(0, activeRoom.progressPct))
      : 0;

  const displayTitle = hasTrack ? activeRoom.trackTitle! : activeRoom.roomName;
  const displayMeta = hasTrack
    ? [activeRoom.roomName, activeRoom.trackArtist].filter(Boolean).join(' · ')
    : activeRoom.subtitle ||
      (isMusicPavilion ? '乐音阁 · 等待点歌' : '星海语音房');

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, [data-no-drag="true"]')) return;
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRight: pos.right,
      origBottom: pos.bottom,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    const nextPos = clampFloatPos({
      right: drag.origRight - dx,
      bottom: drag.origBottom - dy,
    });
    latestPosRef.current = nextPos;
    setPos(nextPos);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    draggingRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (drag.moved) {
      try {
        window.localStorage.setItem(
          STORAGE_KEY_ROOM_FLOAT_POS,
          JSON.stringify(latestPosRef.current)
        );
      } catch {
        // ignore
      }
    } else {
      expandActiveRoom();
    }
  };

  return (
    <div
      data-unified-ui="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      className={`fixed z-[8500] w-[min(324px,calc(100vw-24px))] rounded-2xl overflow-hidden bg-white/95 dark:bg-slate-800/95 backdrop-blur-xl border shadow-lg select-none touch-none transition-shadow cursor-grab active:cursor-grabbing ${
        isMusicPavilion
          ? 'border-indigo-200/80 dark:border-indigo-700/60 shadow-indigo-950/10'
          : 'border-sky-200/80 dark:border-sky-700/60 shadow-sky-950/10'
      }`}
      style={{ right: `${pos.right}px`, bottom: `${pos.bottom}px` }}
      role="region"
      aria-label={isMusicPavilion ? '已缩小的乐音阁房间' : '已缩小的星海语音房'}
    >
      <div className="px-2.5 py-2 flex items-center gap-2.5">
        {/* 左侧封面缩略图（与聊天室 MusicCard 保持一致的 48px 圆角方形视觉） */}
        <div
          className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 flex items-center justify-center text-white shadow-sm ${
            isMusicPavilion
              ? 'bg-gradient-to-br from-indigo-500 to-cyan-500'
              : 'bg-gradient-to-br from-sky-500 to-cyan-500'
          }`}
        >
          {activeRoom.coverUrl ? (
            <img
              src={activeRoom.coverUrl}
              alt={displayTitle}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : isMusicPavilion ? (
            <Disc3
              className={`w-5 h-5 ${activeRoom.isPlaying ? 'animate-spin' : ''}`}
              style={{ animationDuration: '6s' }}
            />
          ) : (
            <Mic className="w-5 h-5" />
          )}

          {activeRoom.coverUrl && activeRoom.isPlaying && (
            <span
              className="absolute inset-0 bg-slate-950/25 flex items-center justify-center"
              aria-hidden="true"
            >
              <Disc3 className="w-4 h-4 text-white animate-spin" style={{ animationDuration: '4s' }} />
            </span>
          )}
        </div>

        {/* 中间曲目/房间信息 */}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate leading-snug">
            {displayTitle}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
            {displayMeta}
            {typeof activeRoom.personaCount === 'number' && activeRoom.personaCount > 1
              ? ` · ${activeRoom.personaCount}角色`
              : ''}
          </p>
        </div>

        {/* 右侧紧凑操作组 */}
        <div className="flex items-center gap-1 shrink-0" data-no-drag="true">
          {isMusicPavilion && hasTrack && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void togglePlayFromCard();
              }}
              className="min-w-[34px] min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-700/80 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center transition cursor-pointer"
              title={activeRoom.isPlaying ? '暂停播放' : '继续播放'}
              aria-label={activeRoom.isPlaying ? '暂停播放' : '继续播放'}
            >
              {activeRoom.isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              expandActiveRoom();
            }}
            className={`min-h-[36px] px-2.5 rounded-xl text-[11px] font-semibold text-white flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
              isMusicPavilion
                ? 'bg-indigo-600 hover:bg-indigo-700'
                : 'bg-sky-600 hover:bg-sky-700'
            }`}
            title="回到房间"
            aria-label="回到房间"
          >
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            <span>回房</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void leaveActiveRoom();
            }}
            className="min-w-[32px] min-h-[36px] rounded-xl text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center transition cursor-pointer"
            title={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
            aria-label={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 底部微进度条（对齐聊天室 MusicCard 极细进度线） */}
      <div className="h-0.5 w-full bg-slate-200/80 dark:bg-slate-700/70 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            isMusicPavilion ? 'bg-indigo-500' : 'bg-sky-500'
          }`}
          style={{
            width: isMusicPavilion && hasTrack ? `${progressPct}%` : activeRoom.isPlaying ? '100%' : '0%',
          }}
        />
      </div>
    </div>
  );
};

export default GlobalMinimizedRoomCard;
