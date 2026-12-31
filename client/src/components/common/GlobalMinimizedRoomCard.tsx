// client/src/components/common/GlobalMinimizedRoomCard.tsx
// 全局房间缩小悬浮卡片：支持乐音阁与星海语音房统一最小化、安全区边界裁剪、松手吸附左右边缘、快捷静音/播控、一键回房与安全退出

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Disc3, Mic, MicOff, Pause, PhoneOff, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import { useMusicPavilionPlayback } from '../../contexts/MusicPavilionPlaybackContext';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import {
  clampFloatingRoomPos,
  getRoomRoute,
  shouldShowMinimizedRoomCard,
  snapFloatingRoomPosToEdge,
  type FloatingCardPos,
  type FloatingCardViewport,
} from '../../utils/musicPavilionHelpers';
import {
  buildMinimizedCardMotion,
  ROOM_CARD_SPRING,
  ROOM_TRANSITION_EASE,
} from '../../utils/roomTransitionHelpers';
import { getMinimizedVoiceCardControls } from '../../utils/voiceRoomHelpers';

const STORAGE_KEY_ROOM_FLOAT_POS = 'omnige_minimized_room_pos_v2';
const DEFAULT_BOTTOM_OFFSET = 88;

function getViewportMetrics(cardHeight = 76): FloatingCardViewport {
  if (typeof window === 'undefined') {
    return { width: 390, height: 844, safeTop: 0, safeRight: 0, safeBottom: 0, safeLeft: 0, cardHeight };
  }
  const vv = window.visualViewport;
  const width = Math.round(vv?.width || window.innerWidth || 390);
  const height = Math.round(vv?.height || window.innerHeight || 844);

  let safeTop = 0;
  let safeRight = 0;
  let safeBottom = 0;
  let safeLeft = 0;
  if (typeof document !== 'undefined' && document.documentElement) {
    const computed = window.getComputedStyle(document.documentElement);
    safeTop = parseFloat(computed.getPropertyValue('--sat') || '0') || 0;
    safeRight = parseFloat(computed.getPropertyValue('--sar') || '0') || 0;
    safeBottom = parseFloat(computed.getPropertyValue('--sab') || '0') || 0;
    safeLeft = parseFloat(computed.getPropertyValue('--sal') || '0') || 0;
  }

  return { width, height, safeTop, safeRight, safeBottom, safeLeft, cardHeight };
}

function loadFloatPos(): FloatingCardPos {
  if (typeof window === 'undefined') return { right: 12, bottom: DEFAULT_BOTTOM_OFFSET };
  const vp = getViewportMetrics();
  const fallback: FloatingCardPos = clampFloatingRoomPos(
    { right: 12 + (vp.safeRight || 0), bottom: DEFAULT_BOTTOM_OFFSET + (vp.safeBottom || 0) },
    vp
  );
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_ROOM_FLOAT_POS);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<FloatingCardPos>;
    if (
      typeof parsed.right === 'number' &&
      Number.isFinite(parsed.right) &&
      typeof parsed.bottom === 'number' &&
      Number.isFinite(parsed.bottom)
    ) {
      return clampFloatingRoomPos({ right: parsed.right, bottom: parsed.bottom }, vp);
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export const GlobalMinimizedRoomCard: React.FC = () => {
  const location = useLocation();
  const {
    activeRoom,
    expandActiveRoom,
    leaveActiveRoom,
    toggleActiveRoomMute,
    toggleActiveRoomSpeakerMute,
  } = useActiveRoom();
  const { togglePlayFromCard } = useMusicPavilionPlayback();
  const { isPipMode } = useMusicPlayer();
  const { isKeyboardOpen } = useKeyboardHeight();

  const cardRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<FloatingCardPos>(loadFloatPos);
  const [isDragging, setIsDragging] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const latestPosRef = useRef<FloatingCardPos>(pos);
  const draggingRef = useRef<{
    startX: number;
    startY: number;
    origRight: number;
    origBottom: number;
    moved: boolean;
    pointerId: number;
  } | null>(null);

  useEffect(() => {
    latestPosRef.current = pos;
  }, [pos]);

  const reclampPosition = useCallback((shouldSnap = false) => {
    const cardH = cardRef.current?.offsetHeight || 108;
    const vp = getViewportMetrics(cardH);
    setPos((prev) => {
      const next = shouldSnap
        ? snapFloatingRoomPosToEdge(prev, vp)
        : clampFloatingRoomPos(prev, vp);
      const clamped: FloatingCardPos = { right: next.right, bottom: next.bottom };
      latestPosRef.current = clamped;
      return clamped;
    });
  }, []);

  useEffect(() => {
    const handleViewportChange = () => {
      reclampPosition(false);
    };
    window.addEventListener('resize', handleViewportChange, { passive: true });
    window.addEventListener('orientationchange', handleViewportChange, { passive: true });
    window.visualViewport?.addEventListener('resize', handleViewportChange, { passive: true });
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
      window.visualViewport?.removeEventListener('resize', handleViewportChange);
    };
  }, [reclampPosition]);

  const roomRoute = activeRoom ? getRoomRoute(activeRoom.type, activeRoom.roomId) : '';
  const visible = shouldShowMinimizedRoomCard({
    hasRoom: Boolean(activeRoom),
    isMinimized: Boolean(activeRoom?.isMinimized),
    isPipMode,
    currentPathname: location.pathname,
    roomRoute,
  });

  // 每次重新展示或切页时重新校正坐标，确保不会被越界裁切
  useEffect(() => {
    if (visible && !isKeyboardOpen) {
      reclampPosition(false);
    }
  }, [visible, isKeyboardOpen, activeRoom?.roomId, location.pathname, reclampPosition]);

  const showCard = Boolean(activeRoom && visible && !isKeyboardOpen);
  const cardMotion = buildMinimizedCardMotion(isDragging);

  const isMusicPavilion = activeRoom?.type === 'music_pavilion';
  const hasTrack = Boolean(activeRoom?.trackTitle);
  const progressPct =
    typeof activeRoom?.progressPct === 'number' && Number.isFinite(activeRoom.progressPct)
      ? Math.min(100, Math.max(0, activeRoom.progressPct))
      : 0;

  const displayTitle = hasTrack ? activeRoom!.trackTitle! : activeRoom?.roomName || '';
  const countLabel =
    typeof activeRoom?.onlineCount === 'number' && activeRoom.onlineCount > 0
      ? `${activeRoom.onlineCount}人在线`
      : typeof activeRoom?.personaCount === 'number' && activeRoom.personaCount > 0
        ? `${activeRoom.personaCount}角色`
        : '';

  const voiceControls = getMinimizedVoiceCardControls(activeRoom);

  const displayMeta = hasTrack
    ? [activeRoom?.roomName, activeRoom?.trackArtist].filter(Boolean).join(' · ')
    : activeRoom?.subtitle ||
      (isMusicPavilion ? '乐音阁 · 等待点歌' : `星海语音房 · ${voiceControls.statusLabel}`);

  const finishDrag = (el: HTMLDivElement, pointerId: number, cancelled: boolean) => {
    const drag = draggingRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    draggingRef.current = null;
    setIsDragging(false);
    try {
      el.releasePointerCapture(pointerId);
    } catch {
      // ignore
    }
    if (drag.moved) {
      const vp = getViewportMetrics(cardRef.current?.offsetHeight || 108);
      const snapped = snapFloatingRoomPosToEdge(latestPosRef.current, vp);
      const nextPos: FloatingCardPos = { right: snapped.right, bottom: snapped.bottom };
      latestPosRef.current = nextPos;
      setPos(nextPos);
      try {
        window.localStorage.setItem(STORAGE_KEY_ROOM_FLOAT_POS, JSON.stringify(nextPos));
      } catch {
        // ignore
      }
    } else if (!cancelled) {
      expandActiveRoom();
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, [data-no-drag="true"]')) return;
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRight: pos.right,
      origBottom: pos.bottom,
      moved: false,
      pointerId: e.pointerId,
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = draggingRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    const vp = getViewportMetrics(cardRef.current?.offsetHeight || 108);
    const nextPos = clampFloatingRoomPos(
      {
        right: drag.origRight - dx,
        bottom: drag.origBottom - dy,
      },
      vp
    );
    latestPosRef.current = nextPos;
    setPos(nextPos);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    finishDrag(e.currentTarget, e.pointerId, false);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    finishDrag(e.currentTarget, e.pointerId, true);
  };

  const handleLeave = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (leaving) return;
    try {
      setLeaving(true);
      await leaveActiveRoom();
    } finally {
      setLeaving(false);
    }
  };

  return (
    <AnimatePresence>
      {showCard && activeRoom && (
        <motion.div
          key={`minimized-room-card-${activeRoom.type}-${activeRoom.roomId}`}
          ref={cardRef}
          data-unified-ui="true"
          initial={cardMotion.initial}
          animate={cardMotion.animate}
          exit={cardMotion.exit}
          transition={{
            opacity: { duration: 0.18, ease: ROOM_TRANSITION_EASE },
            y: ROOM_CARD_SPRING,
            scale: ROOM_CARD_SPRING,
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          className={`fixed z-[8400] ${
            isMusicPavilion ? 'w-[min(356px,calc(100vw-24px))]' : 'w-[min(360px,calc(100vw-24px))]'
          } origin-bottom-right rounded-2xl overflow-hidden bg-white/95 dark:bg-slate-800/95 backdrop-blur-xl border shadow-xl select-none touch-none cursor-grab active:cursor-grabbing ${
            isDragging
              ? 'transition-shadow shadow-2xl'
              : 'transition-[right,bottom,box-shadow] duration-200 ease-out'
          } ${
            isMusicPavilion
              ? 'border-indigo-200/80 dark:border-indigo-700/60 shadow-indigo-950/15'
              : 'border-sky-200/80 dark:border-sky-700/60 shadow-sky-950/15'
          }`}
          style={{ right: `${pos.right}px`, bottom: `${pos.bottom}px` }}
          role="region"
          aria-label={isMusicPavilion ? '已缩小的乐音阁房间' : '已缩小的星海语音房'}
        >
          <div className={`px-2.5 ${isMusicPavilion ? 'py-2' : 'pt-2.5 pb-1.5'} flex items-center gap-2.5`}>
            <div
              className={`relative w-11 h-11 rounded-xl overflow-hidden shrink-0 flex items-center justify-center text-white shadow-sm ${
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
                  className={`w-5 h-5 ${activeRoom.isPlaying ? 'animate-[spin_6s_linear_infinite]' : ''}`}
                />
              ) : activeRoom.isMuted || activeRoom.isMutedByHost || !activeRoom.isOnSeat ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5" />
              )}

              {activeRoom.coverUrl && activeRoom.isPlaying && (
                <span
                  className="absolute inset-0 bg-slate-950/25 flex items-center justify-center"
                  aria-hidden="true"
                >
                  <Disc3 className="w-4 h-4 text-white animate-[spin_4s_linear_infinite]" />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate leading-snug">
                  {displayTitle}
                </p>
                {!isMusicPavilion && (
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none ${
                      voiceControls.micTone === 'live'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : voiceControls.micTone === 'muted_host'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                          : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                    }`}
                  >
                    {voiceControls.statusLabel}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                {displayMeta}
                {countLabel ? ` · ${countLabel}` : ''}
              </p>
            </div>

            {isMusicPavilion && (
              <div className="flex items-center gap-1 shrink-0" data-no-drag="true">
                {hasTrack && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void togglePlayFromCard();
                    }}
                    className="min-w-[36px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-700/80 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center transition cursor-pointer"
                    title={activeRoom.isPlaying ? '暂停播放' : '继续播放'}
                    aria-label={activeRoom.isPlaying ? '暂停播放' : '继续播放'}
                  >
                    {activeRoom.isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    )}
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    expandActiveRoom();
                  }}
                  className="min-h-[38px] px-2.5 rounded-xl text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                  title="展开回到房间"
                  aria-label="展开回到房间"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  <span>回房</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  disabled={leaving}
                  onClick={(e) => void handleLeave(e)}
                  className="min-w-[34px] min-h-[38px] rounded-xl text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-50 flex items-center justify-center transition cursor-pointer"
                  title={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
                  aria-label={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>
            )}
          </div>

          {!isMusicPavilion && (
            <div
              className="px-2.5 pb-2 pt-1 grid grid-cols-4 gap-1.5"
              data-no-drag="true"
            >
              <motion.button
                type="button"
                whileTap={voiceControls.micDisabled ? undefined : { scale: 0.94 }}
                disabled={voiceControls.micDisabled}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleActiveRoomMute();
                }}
                className={`min-h-[38px] px-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                  voiceControls.micTone === 'off_seat'
                    ? 'bg-slate-100 dark:bg-slate-700/60 text-slate-400 dark:text-slate-400 cursor-not-allowed'
                    : voiceControls.micTone === 'muted_host'
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 cursor-pointer'
                      : voiceControls.micTone === 'muted'
                        ? 'bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 cursor-pointer'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 cursor-pointer'
                }`}
                title={voiceControls.micTitle}
                aria-label={voiceControls.micTitle}
                data-testid="minimized-voice-mic-btn"
              >
                {voiceControls.micTone === 'live' ? (
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <MicOff className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{voiceControls.micLabel}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleActiveRoomSpeakerMute();
                }}
                className={`min-h-[38px] px-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  voiceControls.isRemoteMuted
                    ? 'bg-slate-200 dark:bg-slate-700 text-rose-600 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/50'
                    : 'bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60'
                }`}
                title={voiceControls.speakerTitle}
                aria-label={voiceControls.speakerTitle}
                data-testid="minimized-voice-speaker-btn"
              >
                {voiceControls.isRemoteMuted ? (
                  <VolumeX className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{voiceControls.speakerLabel === '恢复声音' ? '恢复' : '静音'}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={(e) => {
                  e.stopPropagation();
                  expandActiveRoom();
                }}
                className="min-h-[38px] px-1.5 rounded-xl text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                title="展开回到房间"
                aria-label="展开回到房间"
                data-testid="minimized-voice-return-btn"
              >
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                <span>回房</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                disabled={leaving}
                onClick={(e) => void handleLeave(e)}
                className="min-h-[38px] px-1.5 rounded-xl text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 disabled:opacity-50 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                title={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
                aria-label={activeRoom.isCreator ? '退出并关闭房间' : '退出房间'}
                data-testid="minimized-voice-leave-btn"
              >
                <PhoneOff className="w-3.5 h-3.5 shrink-0" />
                <span>退出</span>
              </motion.button>
            </div>
          )}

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
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default GlobalMinimizedRoomCard;
