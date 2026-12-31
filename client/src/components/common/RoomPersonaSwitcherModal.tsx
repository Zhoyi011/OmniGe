// client/src/components/common/RoomPersonaSwitcherModal.tsx
// 房间多角色切换抽屉（乐音阁与星海语音房共用）：
// 支持单房单账号最多 4 角色、切换保留原角色、长按 500ms 单独退出单个角色，并保留星海语音房麦位保护提示

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, LogOut, Check, Mic } from 'lucide-react';
import AvatarFrame from './AvatarFrame';
import type { Persona } from '../../services/api';
import { useI18n } from '../../i18n/i18nContextShared';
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
  subtitle?: string;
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
  title,
  subtitle,
  onSelectPersona,
  onExitSinglePersona,
}) => {
  const { t } = useI18n();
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

  const uniqueJoinedIds = Array.from(new Set(joinedPersonaIds));
  const joinedCount = uniqueJoinedIds.length;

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

  const resolvedTitle = title || t('voiceRoom.switcherTitle', '切换 / 添加在房角色');
  const resolvedSubtitle =
    subtitle ||
    t(
      'voiceRoom.switcherSubtitle',
      '本账号已入房 {joined}/{max} · 同账号最多 1 麦 · 点选仅切换发言角色',
      { joined: joinedCount, max: maxPerAccount }
    );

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
            className="w-full sm:max-w-md max-h-[82dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-sky-100/80 dark:border-slate-700/80 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-sky-100/70 dark:border-slate-800/80 bg-sky-50/60 dark:bg-slate-800/50 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 truncate">
                  {resolvedTitle}
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums leading-snug">
                  {resolvedSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-white/80 dark:hover:bg-slate-700/70 transition cursor-pointer shrink-0"
                aria-label={t('voiceRoom.closeSwitcher', '关闭角色切换')}
                title={t('voiceRoom.closeSwitcher', '关闭角色切换')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 p-3 sm:p-3.5 overflow-y-auto overscroll-contain space-y-2">
              {personas.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8 px-4">
                  {t('voiceRoom.emptyPersonas', '暂无可用角色，请先前往角色管理创建角色')}
                </p>
              ) : (
                personas.map((persona) => {
                  const isJoined = uniqueJoinedIds.includes(persona._id);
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
                      className={`relative overflow-hidden rounded-2xl border p-3 min-h-[60px] flex items-center gap-3 select-none transition cursor-pointer ${
                        isCurrent
                          ? 'bg-sky-50/90 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 shadow-sm'
                          : isJoined
                            ? 'bg-slate-50/90 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/80 hover:border-sky-300 dark:hover:border-sky-600'
                            : canJoinNew
                              ? 'bg-white/90 dark:bg-slate-900/90 border-slate-200/70 dark:border-slate-800 hover:bg-sky-50/60 dark:hover:bg-slate-800/60'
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
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {persona.displayName || persona.name}
                          </p>
                          {isCurrent && (
                            <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                          )}
                          {isHostSeat && (
                            <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg bg-amber-100/90 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                              <Mic className="w-2.5 h-2.5" />
                              {t('voiceRoom.hostSeat', '房主主麦')}
                            </span>
                          )}
                          {!isHostSeat && isSeated && (
                            <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg bg-sky-100/90 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 text-[10px] font-semibold">
                              <Mic className="w-2.5 h-2.5" />
                              {t('voiceRoom.seatOnMic', '麦上')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {isCurrent
                            ? t('voiceRoom.currentSpeaking', '当前发言角色')
                            : isJoined
                              ? t('voiceRoom.alreadyInRoom', '已在房（长按可退出）')
                              : canJoinNew
                                ? t('voiceRoom.clickToAdd', '未在房 · 点击添加并切换')
                                : t('voiceRoom.maxLimitReached', '已满 {max} 个角色上限', {
                                    max: maxPerAccount,
                                  })}
                        </p>
                      </div>

                      {isJoined && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onExitSinglePersona(persona);
                          }}
                          className="relative z-10 shrink-0 min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900/60 text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer"
                          title={
                            isHostSeat
                              ? t('voiceRoom.exitHostHint', '请先下麦后再退出')
                              : t('voiceRoom.exitSingleHint', '仅退出该角色')
                          }
                          aria-label={`${t('voiceRoom.exitPersona', '退出')} ${persona.displayName || persona.name}`}
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{t('voiceRoom.exitPersona', '退出')}</span>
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
