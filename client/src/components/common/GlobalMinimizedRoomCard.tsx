// client/src/components/common/GlobalMinimizedRoomCard.tsx
// 全局房间缩小悬浮卡片：与全局音乐卡片视觉统一但形态区分，支持跨页面一键回房、拖拽贴边与退出清理

import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Disc3, Mic, ArrowUpRight, X, GripVertical } from 'lucide-react';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import { getRoomRoute } from '../../utils/musicPavilionHelpers';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';

const STORAGE_KEY_ROOM_FLOAT_POS = 'omnige_minimized_room_pos_v1';

interface FloatPos {
  right: number;
  bottom: number;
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
      return {
        right: Math.max(12, Math.min(window.innerWidth - 200, parsed.right)),
        bottom: Math.max(16, Math.min(window.innerHeight - 100, parsed.bottom)),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { right: 16, bottom: 88 };
}

export const GlobalMinimizedRoomCard: React.FC = () => {
  const location = useLocation();
  const { activeRoom, expandActiveRoom, leaveActiveRoom } = useActiveRoom();
  const { isPipMode } = useMusicPlayer();
  const { isKeyboardOpen } = useKeyboardHeight();

  const [pos, setPos] = useState<FloatPos>(loadFloatPos);
  const draggingRef = useRef<{
    startX: number;
    startY: number;
    origRight: number;
    origBottom: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setPos((prev) => ({
        right: Math.max(12, Math.min(window.innerWidth - 180, prev.right)),
        bottom: Math.max(16, Math.min(window.innerHeight - 96, prev.bottom)),
      }));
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

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRight: pos.right,
      origBottom: pos.bottom,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    const maxRight = Math.max(12, window.innerWidth - 260);
    const maxBottom = Math.max(16, window.innerHeight - 96);
    setPos({
      right: Math.max(12, Math.min(maxRight, drag.origRight - dx)),
      bottom: Math.max(16, Math.min(maxBottom, drag.origBottom - dy)),
    });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const drag = draggingRef.current;
    if (!drag) return;
    draggingRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (drag.moved) {
      try {
        window.localStorage.setItem(STORAGE_KEY_ROOM_FLOAT_POS, JSON.stringify(pos));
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
      className={`fixed z-[8500] w-[min(264px,calc(100vw-24px))] rounded-2xl border backdrop-blur-xl shadow-lg select-none touch-none transition-shadow cursor-grab active:cursor-grabbing ${
        isMusicPavilion
          ? 'bg-white/92 dark:bg-slate-900/92 border-indigo-200/80 dark:border-indigo-700/60 shadow-indigo-900/10'
          : 'bg-white/92 dark:bg-slate-900/92 border-sky-200/80 dark:border-sky-700/60 shadow-sky-900/10'
      }`}
      style={{ right: `${pos.right}px`, bottom: `${pos.bottom}px` }}
      role="region"
      aria-label={isMusicPavilion ? '已缩小的乐音阁房间' : '已缩小的星海语音房'}
    >
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm ${
            isMusicPavilion
              ? 'bg-gradient-to-br from-indigo-500 to-cyan-500'
              : 'bg-gradient-to-br from-sky-500 to-cyan-500'
          }`}
        >
          {isMusicPavilion ? (
            <Disc3 className={`w-5 h-5 ${activeRoom.isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
          ) : (
            <Mic className="w-5 h-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
            <span>{isMusicPavilion ? '乐音阁' : '星海语音房'}</span>
            {typeof activeRoom.personaCount === 'number' && activeRoom.personaCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activeRoom.personaCount} 角色</span>
              </>
            )}
          </p>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {activeRoom.roomName}
          </p>
          {activeRoom.subtitle && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {activeRoom.subtitle}
            </p>
          )}
        </div>

        <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0 hidden sm:block" />
      </div>

      <div className="flex items-center gap-1.5 px-3 pb-2.5 pt-0.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            expandActiveRoom();
          }}
          className={`flex-1 min-h-[36px] rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1 transition cursor-pointer ${
            isMusicPavilion
              ? 'bg-indigo-600 hover:bg-indigo-700'
              : 'bg-sky-600 hover:bg-sky-700'
          }`}
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
          <span>回到房间</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void leaveActiveRoom();
          }}
          className="min-w-[36px] min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 flex items-center justify-center transition cursor-pointer"
          title={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
          aria-label={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default GlobalMinimizedRoomCard;
