// client/src/components/common/RoomPersonaSwitcherModal.tsx
// 房间多角色切换抽屉（乐音阁与星海语音房共用）：
// 支持单房单账号最多 4 角色、切换保留原角色、长按 500ms 单独退出单个角色，并保留星海语音房麦位保护提示

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, LogOut, Check, Mic } from 'lucide-react';
import AvatarFrame from './AvatarFrame';
import type { Persona } from '../../services/api';
import { MAX_ROOM_PERSONAS_PER_ACCOUNT } from '../../utils/musicPavilionHelpers';
import { ROOM_TRANSITION_EASE } from '../../utils/roomTransitionHelpers';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  personas: Persona[];
  currentPersonaId?: string;
  joinedPersonaIds: string[];
  seatedPersonaIds?: string[];
  hostSeatPersonaId?: string;
  maxPerAccount?: number;
  title?: string;
  onSelectPersona: (persona: Persona) => Promise<void> | void;
  onExitSinglePersona: (persona: Persona) => Promise<void> | void;
}

const LONG_PRESS_MS = 520;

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

export const RoomPersonaSwitcherModal: React.FC<Props> = ({
  isOpen,
  onClose,
  personas,
  currentPersonaId,
  joinedPersonaIds,
  seatedPersonaIds = [],
  hostSeatPersonaId,
  maxPerAccount = MAX_ROOM_PERSONAS_PER_ACCOUNT,
  title = '切换 / 添加在房角色',
  onSelectPersona,
  onExitSinglePersona,
}) => {
  const [pressingId, setPressingId] = useState<string | null>(null);
  const [longPressTriggered, setLongPressTriggered] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimerOnly = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const clearTimer = () => {
    clearTimerOnly();
    setPressingId(null);
  };

  useEffect(() => {
    if (!isOpen) clearTimerOnly();
    return () => clearTimerOnly();
  }, [isOpen]);

  const joinedCount = joinedPersonaIds.length;

  const handlePointerDown = (persona: Persona, isJoined: boolean) => {
    setLongPressTriggered(false);
    if (!isJoined) return;
    clearTimer();
    setPressingId(persona._id);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setPressingId(null);
      setLongPressTriggered(true);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(28);
        } catch {
          // ignore
        }
      }
      void onExitSinglePersona(persona);
    }, LONG_PRESS_MS);
  };

  const handlePointerCancel = () => {
    clearTimer();
  };

  const handleClick = (persona: Persona) => {
    if (longPressTriggered) {
      setLongPressTriggered(false);
      return;
    }
    void onSelectPersona(persona);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="room-persona-switcher-backdrop"
          data-unified-ui="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
          className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            key="room-persona-switcher-dialog"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              已在房 {joinedCount}/{maxPerAccount} · 点选保留原角色 · 长按已入房角色退出
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="关闭角色切换"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 max-h-[62dvh] overflow-y-auto space-y-2">
          {personas.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
              暂无可用角色，请先前往角色中心创建角色
            </p>
          ) : (
            personas.map((persona) => {
              const isJoined = joinedPersonaIds.includes(persona._id);
              const isCurrent = currentPersonaId === persona._id;
              const isSeated = seatedPersonaIds.includes(persona._id);
              const isHostSeat = hostSeatPersonaId === persona._id;
              const isPressing = isOpen && pressingId === persona._id;
              const frame = getFrameNameFromUrl(
                persona.avatarFrame || persona.equipped?.avatarFrame
              );
              const canJoinNew = isJoined || joinedCount < maxPerAccount;

              return (
                <div
                  key={persona._id}
                  onPointerDown={() => handlePointerDown(persona, isJoined)}
                  onPointerUp={handlePointerCancel}
                  onPointerLeave={handlePointerCancel}
                  onPointerCancel={handlePointerCancel}
                  onContextMenu={(e) => {
                    if (isJoined) e.preventDefault();
                  }}
                  onClick={() => handleClick(persona)}
                  className={`relative overflow-hidden rounded-xl border p-3 flex items-center gap-3 select-none transition cursor-pointer ${
                    isCurrent
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
                      : isJoined
                        ? 'bg-slate-50/80 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                        : canJoinNew
                          ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          : 'bg-slate-50/50 dark:bg-slate-900/40 border-slate-100 dark:border-slate-800 opacity-60'
                  }`}
                >
                  {/* 长按进度提示条 */}
                  {isPressing && (
                    <span
                      className="absolute inset-y-0 left-0 bg-rose-500/20 dark:bg-rose-500/25 pointer-events-none transition-all duration-500 w-full"
                      aria-hidden="true"
                    />
                  )}

                  <div className="shrink-0 w-10 h-10 aspect-square flex items-center justify-center relative z-10">
                    <AvatarFrame
                      avatarUrl={persona.avatar || ''}
                      frameName={frame}
                      size="sm"
                    />
                  </div>

                  <div className="min-w-0 flex-1 relative z-10">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {persona.displayName || persona.name}
                      </p>
                      {isCurrent && (
                        <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 flex items-center gap-1">
                      <span>
                        {isCurrent
                          ? '当前发言角色'
                          : isJoined
                            ? '已在房（长按可退出）'
                            : canJoinNew
                              ? '未在房 · 点击添加并切换'
                              : `已满 ${maxPerAccount} 个角色上限`}
                      </span>
                      {isHostSeat && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5">
                            <Mic className="w-3 h-3" />
                            房主主麦
                          </span>
                        </>
                      )}
                      {!isHostSeat && isSeated && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-600 dark:text-sky-400 inline-flex items-center gap-0.5">
                            <Mic className="w-3 h-3" />
                            麦上
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {isJoined && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onExitSinglePersona(persona);
                      }}
                      className="relative z-10 shrink-0 min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer"
                      title={isHostSeat ? '房主主麦需先换角' : '仅退出该角色'}
                      aria-label={`退出角色 ${persona.displayName || persona.name}`}
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">退出</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default RoomPersonaSwitcherModal;
