// client/src/contexts/ActiveRoomContext.tsx
// 全局单账号单房会话管理：跨「乐音阁」与「星海语音房」互斥确认、缩小悬浮卡片状态、路由历史去回跳与销毁清理

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Disc3, Mic, AlertTriangle, X } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  checkSingleRoomConflict,
  getRoomLobbyRoute,
  getRoomRoute,
  type PavilionRoomType,
} from '../utils/musicPavilionHelpers';
import {
  ROOM_TRANSITION_EASE,
  type RoomTransitionIntent,
} from '../utils/roomTransitionHelpers';
import {
  clearRoomClosedPath,
  getMinimizedRoomPath,
  markRoomClosedPath,
  removePathsFromHistory,
  setMinimizedRoomPath,
} from '../utils/navigationHistory';
import { MAINTENANCE_ACTIVATED_EVENT } from '../utils/maintenanceHelpers';
import { voiceRealtimeService } from '../services/voiceRealtimeService';
import { musicPavilionService } from '../services/musicPavilionService';

export interface ActiveRoomSession {
  type: PavilionRoomType;
  roomId: string;
  roomName: string;
  subtitle?: string;
  coverUrl?: string;
  trackTitle?: string;
  trackArtist?: string;
  progressPct?: number;
  isPlaying?: boolean;
  isMinimized: boolean;
  isCreator?: boolean;
  personaCount?: number;
  onlineCount?: number;
  isOnSeat?: boolean;
  isMuted?: boolean;
  isMutedByHost?: boolean;
  isRemoteMuted?: boolean;
  isWatchPartyActive?: boolean;
  canToggleMute?: boolean;
}

interface SwitchConfirmState {
  currentRoom: ActiveRoomSession;
  targetRoom: { type: PavilionRoomType; roomId: string; roomName: string };
  onProceed: () => void;
}

interface ActiveRoomContextValue {
  activeRoom: ActiveRoomSession | null;
  roomTransitionIntent: RoomTransitionIntent;
  registerActiveRoom: (
    session: Omit<ActiveRoomSession, 'isMinimized'> & { isMinimized?: boolean },
    options?: { preserveMinimizedIfActive?: boolean }
  ) => void;
  updateActiveRoomMeta: (roomId: string, patch: Partial<ActiveRoomSession>) => void;
  registerLeaveHandler: (
    roomId: string,
    handler: () => Promise<boolean | void> | boolean | void,
    options?: { persistOnMinimize?: boolean }
  ) => () => void;
  registerMuteHandler: (
    roomId: string,
    handler: () => Promise<void> | void,
    options?: { persistOnMinimize?: boolean }
  ) => () => void;
  registerSpeakerMuteHandler: (
    roomId: string,
    handler: () => Promise<void> | void,
    options?: { persistOnMinimize?: boolean }
  ) => () => void;
  toggleActiveRoomMute: () => Promise<void>;
  toggleActiveRoomSpeakerMute: () => Promise<void>;
  isRoomMinimizing: (roomId: string) => boolean;
  minimizeActiveRoom: (fallbackPath?: string) => void;
  expandActiveRoom: () => void;
  clearActiveRoom: (roomId?: string) => void;
  clearRoomForMemberLeave: (roomId: string, roomType: PavilionRoomType) => void;
  notifyRoomClosed: (roomId: string, roomType?: PavilionRoomType) => void;
  leaveActiveRoom: () => Promise<boolean>;
  requestEnterRoom: (
    target: { type: PavilionRoomType; roomId: string; roomName: string },
    onProceed: () => void
  ) => void;
}

const ActiveRoomContext = createContext<ActiveRoomContextValue | null>(null);

export const ActiveRoomProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [activeRoom, setActiveRoom] = useState<ActiveRoomSession | null>(null);
  const [roomTransitionIntent, setRoomTransitionIntent] = useState<RoomTransitionIntent>('idle');
  const [switchConfirm, setSwitchConfirm] = useState<SwitchConfirmState | null>(null);
  const [switching, setSwitching] = useState(false);

  const activeRoomRef = useRef<ActiveRoomSession | null>(null);
  const minimizingRoomIdRef = useRef<string | null>(null);
  const leaveHandlersRef = useRef<Map<string, () => Promise<boolean | void> | boolean | void>>(new Map());
  const muteHandlersRef = useRef<Map<string, () => Promise<void> | void>>(new Map());
  const speakerMuteHandlersRef = useRef<Map<string, () => Promise<void> | void>>(new Map());

  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  const registerLeaveHandler = useCallback(
    (
      roomId: string,
      handler: () => Promise<boolean | void> | boolean | void,
      options?: { persistOnMinimize?: boolean }
    ) => {
      leaveHandlersRef.current.set(roomId, handler);
      return () => {
        if (options?.persistOnMinimize && minimizingRoomIdRef.current === roomId) {
          return;
        }
        if (leaveHandlersRef.current.get(roomId) === handler) {
          leaveHandlersRef.current.delete(roomId);
        }
      };
    },
    []
  );

  const registerMuteHandler = useCallback(
    (
      roomId: string,
      handler: () => Promise<void> | void,
      options?: { persistOnMinimize?: boolean }
    ) => {
      muteHandlersRef.current.set(roomId, handler);
      return () => {
        if (options?.persistOnMinimize && minimizingRoomIdRef.current === roomId) {
          return;
        }
        if (muteHandlersRef.current.get(roomId) === handler) {
          muteHandlersRef.current.delete(roomId);
        }
      };
    },
    []
  );

  const registerSpeakerMuteHandler = useCallback(
    (
      roomId: string,
      handler: () => Promise<void> | void,
      options?: { persistOnMinimize?: boolean }
    ) => {
      speakerMuteHandlersRef.current.set(roomId, handler);
      return () => {
        if (options?.persistOnMinimize && minimizingRoomIdRef.current === roomId) {
          return;
        }
        if (speakerMuteHandlersRef.current.get(roomId) === handler) {
          speakerMuteHandlersRef.current.delete(roomId);
        }
      };
    },
    []
  );

  const toggleActiveRoomMute = useCallback(async () => {
    const current = activeRoomRef.current;
    if (!current) return;
    const handler = muteHandlersRef.current.get(current.roomId);
    if (!handler) {
      toast('请在房间内操作麦克风或音频', { duration: 2000 });
      return;
    }
    try {
      await Promise.resolve(handler());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换静音状态失败');
    }
  }, []);

  const toggleActiveRoomSpeakerMute = useCallback(async () => {
    const current = activeRoomRef.current;
    if (!current) return;
    const handler = speakerMuteHandlersRef.current.get(current.roomId);
    if (!handler) {
      toast('请在房间内切换收听音量', { duration: 2000 });
      return;
    }
    try {
      await Promise.resolve(handler());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换收听静音失败');
    }
  }, []);

  const isRoomMinimizing = useCallback((roomId: string) => {
    return minimizingRoomIdRef.current === roomId;
  }, []);

  const registerActiveRoom = useCallback(
    (
      session: Omit<ActiveRoomSession, 'isMinimized'> & { isMinimized?: boolean },
      options?: { preserveMinimizedIfActive?: boolean }
    ) => {
      const prevSameRoom =
        activeRoomRef.current && activeRoomRef.current.roomId === session.roomId
          ? activeRoomRef.current
          : null;
      const shouldPreserveMinimized = Boolean(
        minimizingRoomIdRef.current === session.roomId ||
          (options?.preserveMinimizedIfActive && prevSameRoom?.isMinimized)
      );
      const isMinimized = shouldPreserveMinimized ? true : (session.isMinimized ?? false);
      const roomRoute = getRoomRoute(session.type, session.roomId);
      clearRoomClosedPath(roomRoute);
      if (!isMinimized) {
        if (minimizingRoomIdRef.current === session.roomId) {
          minimizingRoomIdRef.current = null;
        }
        if (getMinimizedRoomPath() === roomRoute) {
          setMinimizedRoomPath(null);
        }
      } else {
        setMinimizedRoomPath(roomRoute);
      }
      const next: ActiveRoomSession = {
        ...session,
        isMinimized,
      };
      activeRoomRef.current = next;
      setActiveRoom(next);
    },
    []
  );

  const updateActiveRoomMeta = useCallback((roomId: string, patch: Partial<ActiveRoomSession>) => {
    setActiveRoom((prev) => {
      if (!prev || prev.roomId !== roomId) return prev;
      const entries = Object.entries(patch) as Array<[keyof ActiveRoomSession, unknown]>;
      let changed = false;
      for (const [key, value] of entries) {
        if (!Object.is(prev[key], value)) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      const next = { ...prev, ...patch };
      activeRoomRef.current = next;
      return next;
    });
  }, []);

  const clearActiveRoom = useCallback((roomId?: string) => {
    const current = activeRoomRef.current;
    if (roomId && minimizingRoomIdRef.current === roomId) {
      minimizingRoomIdRef.current = null;
    } else if (!roomId) {
      minimizingRoomIdRef.current = null;
    }
    if (roomId) {
      leaveHandlersRef.current.delete(roomId);
      muteHandlersRef.current.delete(roomId);
      speakerMuteHandlersRef.current.delete(roomId);
    } else {
      leaveHandlersRef.current.clear();
      muteHandlersRef.current.clear();
      speakerMuteHandlersRef.current.clear();
    }
    if (!current) return;
    if (roomId && current.roomId !== roomId) return;
    const roomRoute = getRoomRoute(current.type, current.roomId);
    if (getMinimizedRoomPath() === roomRoute) {
      setMinimizedRoomPath(null);
    }
    activeRoomRef.current = null;
    setActiveRoom(null);
  }, []);

  const clearRoomForMemberLeave = useCallback(
    (roomId: string, roomType: PavilionRoomType) => {
      setRoomTransitionIntent('leave');
      const roomRoute = getRoomRoute(roomType, roomId);
      removePathsFromHistory((p) => p === roomRoute);
      clearActiveRoom(roomId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('omnige:room-member-left', { detail: { roomId, roomType } })
        );
      }
    },
    [clearActiveRoom]
  );

  const notifyRoomClosed = useCallback(
    (roomId: string, roomType?: PavilionRoomType) => {
      setRoomTransitionIntent('leave');
      const musicRoute = getRoomRoute('music_pavilion', roomId);
      const voiceRoute = getRoomRoute('voice_room', roomId);

      if (!roomType || roomType === 'music_pavilion') {
        markRoomClosedPath(musicRoute);
      }
      if (!roomType || roomType === 'voice_room') {
        markRoomClosedPath(voiceRoute);
      }
      removePathsFromHistory((p) => {
        if (!roomType) return p === musicRoute || p === voiceRoute;
        return p === getRoomRoute(roomType, roomId);
      });

      clearActiveRoom(roomId);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('omnige:room-closed', { detail: { roomId, roomType } })
        );
        if (!roomType || roomType === 'voice_room') {
          window.dispatchEvent(
            new CustomEvent('omnige:voice-room-closed', { detail: { roomId } })
          );
        }
        if (!roomType || roomType === 'music_pavilion') {
          window.dispatchEvent(
            new CustomEvent('omnige:music-pavilion-closed', { detail: { roomId } })
          );
        }
      }
    },
    [clearActiveRoom]
  );

  // 注意：绝不在 setState updater 内调用 navigate，避免 React 渲染期跨组件 setState 警告
  const minimizeActiveRoom = useCallback(
    (fallbackPath?: string) => {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setRoomTransitionIntent('minimize');
      const current = activeRoomRef.current;
      if (!current) {
        if (fallbackPath) {
          navigate(fallbackPath, { replace: true });
        }
        return;
      }
      const roomRoute = getRoomRoute(current.type, current.roomId);
      const target = fallbackPath || getRoomLobbyRoute(current.type);

      minimizingRoomIdRef.current = current.roomId;
      setMinimizedRoomPath(roomRoute);
      removePathsFromHistory((p) => p === roomRoute);

      const next: ActiveRoomSession = { ...current, isMinimized: true };
      activeRoomRef.current = next;
      setActiveRoom(next);

      navigate(target, { replace: true });
    },
    [navigate]
  );

  const expandActiveRoom = useCallback(() => {
    const current = activeRoomRef.current;
    if (!current) return;
    setRoomTransitionIntent('expand');
    const roomRoute = getRoomRoute(current.type, current.roomId);

    minimizingRoomIdRef.current = null;
    setMinimizedRoomPath(null);
    clearRoomClosedPath(roomRoute);

    const next: ActiveRoomSession = { ...current, isMinimized: false };
    activeRoomRef.current = next;
    setActiveRoom(next);

    navigate(roomRoute);
  }, [navigate]);

  const leaveActiveRoom = useCallback(async (): Promise<boolean> => {
    setRoomTransitionIntent('leave');
    const current = activeRoomRef.current;
    if (!current) return true;
    const handler = leaveHandlersRef.current.get(current.roomId);
    if (handler) {
      try {
        const res = await Promise.resolve(handler());
        if (res === false) {
          return false;
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '退出房间失败，请重试');
        return false;
      }
    }
    minimizingRoomIdRef.current = null;
    if (current.isCreator) {
      notifyRoomClosed(current.roomId, current.type);
    } else {
      clearRoomForMemberLeave(current.roomId, current.type);
    }
    return true;
  }, [clearRoomForMemberLeave, notifyRoomClosed]);

  const requestEnterRoom = useCallback(
    (
      target: { type: PavilionRoomType; roomId: string; roomName: string },
      onProceed: () => void
    ) => {
      const current = activeRoomRef.current;
      const conflict = checkSingleRoomConflict(
        current
          ? { type: current.type, roomId: current.roomId, roomName: current.roomName }
          : null,
        target
      );
      if (conflict.hasConflict && current) {
        setSwitchConfirm({
          currentRoom: current,
          targetRoom: target,
          onProceed,
        });
        return;
      }
      const targetRoute = getRoomRoute(target.type, target.roomId);
      clearRoomClosedPath(targetRoute);
      if (current && current.roomId === target.roomId && current.type === target.type) {
        setRoomTransitionIntent('expand');
        minimizingRoomIdRef.current = null;
        if (getMinimizedRoomPath() === targetRoute) {
          setMinimizedRoomPath(null);
        }
        const next: ActiveRoomSession = { ...current, isMinimized: false };
        activeRoomRef.current = next;
        setActiveRoom(next);
      } else {
        setRoomTransitionIntent('enter');
      }
      onProceed();
    },
    []
  );

  const handleConfirmSwitch = useCallback(async () => {
    if (!switchConfirm || switching) return;
    const { currentRoom: oldRoom, targetRoom, onProceed } = switchConfirm;
    try {
      setSwitching(true);
      const handler = leaveHandlersRef.current.get(oldRoom.roomId);
      if (handler) {
        try {
          const res = await Promise.resolve(handler());
          if (res === false) {
            return;
          }
        } catch (err) {
          toast.error(err instanceof Error ? err.message : '退出原房间失败，请重试');
          return;
        }
      }
      minimizingRoomIdRef.current = null;
      if (oldRoom.isCreator) {
        notifyRoomClosed(oldRoom.roomId, oldRoom.type);
      } else {
        clearRoomForMemberLeave(oldRoom.roomId, oldRoom.type);
      }
      setSwitchConfirm(null);
      setRoomTransitionIntent('enter');
      clearRoomClosedPath(getRoomRoute(targetRoom.type, targetRoom.roomId));
      onProceed();
    } finally {
      setSwitching(false);
    }
  }, [clearRoomForMemberLeave, notifyRoomClosed, switchConfirm, switching]);

  // 维护模式开启时强制释放所有活跃语音房与乐音房（包括处于缩小悬浮状态的房间）
  useEffect(() => {
    const handleMaintenanceActivated = () => {
      const current = activeRoomRef.current;
      const roomType = current?.type;
      const roomId = current?.roomId;

      if (current) {
        toast.error(
          roomType === 'music_pavilion'
            ? '系统已进入维护模式，当前乐音房即将关闭并销毁'
            : '系统已进入维护模式，当前语音房即将关闭并销毁',
          { id: 'omnige-maintenance-room-teardown', duration: 5000 }
        );
      }

      setSwitchConfirm(null);
      minimizingRoomIdRef.current = null;
      setMinimizedRoomPath(null);

      if (current) {
        void import('../services/agoraService')
          .then(({ agoraService }) => agoraService.destroy())
          .catch(() => {});
      }
      voiceRealtimeService.unsubscribeAll();
      musicPavilionService.unsubscribeAll();

      if (roomId && roomType) {
        notifyRoomClosed(roomId, roomType);
      } else {
        clearActiveRoom();
      }
    };

    window.addEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    return () => {
      window.removeEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    };
  }, [clearActiveRoom, notifyRoomClosed]);

  const contextValue = useMemo<ActiveRoomContextValue>(
    () => ({
      activeRoom,
      roomTransitionIntent,
      registerActiveRoom,
      updateActiveRoomMeta,
      registerLeaveHandler,
      registerMuteHandler,
      registerSpeakerMuteHandler,
      toggleActiveRoomMute,
      toggleActiveRoomSpeakerMute,
      isRoomMinimizing,
      minimizeActiveRoom,
      expandActiveRoom,
      clearActiveRoom,
      clearRoomForMemberLeave,
      notifyRoomClosed,
      leaveActiveRoom,
      requestEnterRoom,
    }),
    [
      activeRoom,
      clearActiveRoom,
      clearRoomForMemberLeave,
      expandActiveRoom,
      isRoomMinimizing,
      leaveActiveRoom,
      minimizeActiveRoom,
      notifyRoomClosed,
      registerActiveRoom,
      registerLeaveHandler,
      registerMuteHandler,
      registerSpeakerMuteHandler,
      requestEnterRoom,
      roomTransitionIntent,
      toggleActiveRoomMute,
      toggleActiveRoomSpeakerMute,
      updateActiveRoomMeta,
    ]
  );

  return (
    <ActiveRoomContext.Provider value={contextValue}>
      {children}

      {/* 单账号单房切换确认弹窗 */}
      <AnimatePresence>
        {switchConfirm && (
          <motion.div
            key="active-room-switch-backdrop"
            data-unified-ui="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
            className="fixed inset-0 z-[12000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-sm"
          >
            <motion.div
              key="active-room-switch-dialog"
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.96 }}
              transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden safe-bottom"
            >
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  切换房间确认
                </h3>
              </div>
              <button
                type="button"
                disabled={switching}
                onClick={() => setSwitchConfirm(null)}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="取消切换"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                同一账号同一时间只能停留在一间房间。确认后将自动退出当前房间并进入新房间。
              </p>

              <div className="space-y-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 p-3.5 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  {switchConfirm.currentRoom.type === 'music_pavilion' ? (
                    <Disc3 className="w-4 h-4 text-indigo-500 shrink-0" />
                  ) : (
                    <Mic className="w-4 h-4 text-sky-500 shrink-0" />
                  )}
                  <span className="text-slate-400 shrink-0">退出</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {switchConfirm.currentRoom.roomName}
                    {switchConfirm.currentRoom.isCreator ? '（房主退出将解散房间）' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  {switchConfirm.targetRoom.type === 'music_pavilion' ? (
                    <Disc3 className="w-4 h-4 text-indigo-500 shrink-0" />
                  ) : (
                    <Mic className="w-4 h-4 text-sky-500 shrink-0" />
                  )}
                  <span className="text-slate-400 shrink-0">进入</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {switchConfirm.targetRoom.roomName}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => setSwitchConfirm(null)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  留在原房
                </button>
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => void handleConfirmSwitch()}
                  className="flex-1 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer transition"
                >
                  {switching ? '切换中...' : '确认退出并进入'}
                </button>
              </div>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ActiveRoomContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function useActiveRoom(): ActiveRoomContextValue {
  const ctx = useContext(ActiveRoomContext);
  if (!ctx) {
    throw new Error('useActiveRoom 必须在 ActiveRoomProvider 内使用');
  }
  return ctx;
}
