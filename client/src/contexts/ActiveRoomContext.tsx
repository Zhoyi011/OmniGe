// client/src/contexts/ActiveRoomContext.tsx
// 全局单账号单房会话管理：跨「乐音阁」与「星海语音房」互斥确认、缩小悬浮卡片状态与销毁清理

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Disc3, Mic, AlertTriangle, X } from 'lucide-react';
import {
  checkSingleRoomConflict,
  getRoomLobbyRoute,
  getRoomRoute,
  type PavilionRoomType,
} from '../utils/musicPavilionHelpers';

export interface ActiveRoomSession {
  type: PavilionRoomType;
  roomId: string;
  roomName: string;
  subtitle?: string;
  isPlaying?: boolean;
  isMinimized: boolean;
  isCreator?: boolean;
  personaCount?: number;
}

interface SwitchConfirmState {
  currentRoom: ActiveRoomSession;
  targetRoom: { type: PavilionRoomType; roomId: string; roomName: string };
  onProceed: () => void;
}

interface ActiveRoomContextValue {
  activeRoom: ActiveRoomSession | null;
  registerActiveRoom: (session: Omit<ActiveRoomSession, 'isMinimized'> & { isMinimized?: boolean }) => void;
  updateActiveRoomMeta: (roomId: string, patch: Partial<ActiveRoomSession>) => void;
  registerLeaveHandler: (roomId: string, handler: () => Promise<void> | void) => () => void;
  minimizeActiveRoom: (fallbackPath?: string) => void;
  expandActiveRoom: () => void;
  clearActiveRoom: (roomId?: string) => void;
  notifyRoomClosed: (roomId: string, roomType?: PavilionRoomType) => void;
  leaveActiveRoom: () => Promise<void>;
  requestEnterRoom: (
    target: { type: PavilionRoomType; roomId: string; roomName: string },
    onProceed: () => void
  ) => void;
}

const ActiveRoomContext = createContext<ActiveRoomContextValue | null>(null);

export const ActiveRoomProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [activeRoom, setActiveRoom] = useState<ActiveRoomSession | null>(null);
  const [switchConfirm, setSwitchConfirm] = useState<SwitchConfirmState | null>(null);
  const [switching, setSwitching] = useState(false);

  const leaveHandlersRef = useRef<Map<string, () => Promise<void> | void>>(new Map());

  const registerLeaveHandler = useCallback(
    (roomId: string, handler: () => Promise<void> | void) => {
      leaveHandlersRef.current.set(roomId, handler);
      return () => {
        if (leaveHandlersRef.current.get(roomId) === handler) {
          leaveHandlersRef.current.delete(roomId);
        }
      };
    },
    []
  );

  const registerActiveRoom = useCallback(
    (session: Omit<ActiveRoomSession, 'isMinimized'> & { isMinimized?: boolean }) => {
      setActiveRoom({
        ...session,
        isMinimized: session.isMinimized ?? false,
      });
    },
    []
  );

  const updateActiveRoomMeta = useCallback((roomId: string, patch: Partial<ActiveRoomSession>) => {
    setActiveRoom((prev) => {
      if (!prev || prev.roomId !== roomId) return prev;
      return { ...prev, ...patch };
    });
  }, []);

  const clearActiveRoom = useCallback((roomId?: string) => {
    setActiveRoom((prev) => {
      if (!prev) return null;
      if (roomId && prev.roomId !== roomId) return prev;
      return null;
    });
    if (roomId) {
      leaveHandlersRef.current.delete(roomId);
    }
  }, []);

  const notifyRoomClosed = useCallback(
    (roomId: string, roomType?: PavilionRoomType) => {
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

  const minimizeActiveRoom = useCallback(
    (fallbackPath?: string) => {
      setActiveRoom((prev) => {
        if (!prev) return null;
        const target = fallbackPath || getRoomLobbyRoute(prev.type);
        navigate(target);
        return { ...prev, isMinimized: true };
      });
    },
    [navigate]
  );

  const expandActiveRoom = useCallback(() => {
    setActiveRoom((prev) => {
      if (!prev) return null;
      navigate(getRoomRoute(prev.type, prev.roomId));
      return { ...prev, isMinimized: false };
    });
  }, [navigate]);

  const leaveActiveRoom = useCallback(async () => {
    const current = activeRoom;
    if (!current) return;
    const handler = leaveHandlersRef.current.get(current.roomId);
    if (handler) {
      await Promise.resolve(handler()).catch(() => {});
    }
    notifyRoomClosed(current.roomId, current.type);
  }, [activeRoom, notifyRoomClosed]);

  const requestEnterRoom = useCallback(
    (
      target: { type: PavilionRoomType; roomId: string; roomName: string },
      onProceed: () => void
    ) => {
      const conflict = checkSingleRoomConflict(
        activeRoom
          ? { type: activeRoom.type, roomId: activeRoom.roomId, roomName: activeRoom.roomName }
          : null,
        target
      );
      if (conflict.hasConflict && activeRoom) {
        setSwitchConfirm({
          currentRoom: activeRoom,
          targetRoom: target,
          onProceed,
        });
        return;
      }
      if (activeRoom && activeRoom.roomId === target.roomId && activeRoom.type === target.type) {
        setActiveRoom((prev) => (prev ? { ...prev, isMinimized: false } : null));
      }
      onProceed();
    },
    [activeRoom]
  );

  const handleConfirmSwitch = useCallback(async () => {
    if (!switchConfirm) return;
    try {
      setSwitching(true);
      const oldRoom = switchConfirm.currentRoom;
      const handler = leaveHandlersRef.current.get(oldRoom.roomId);
      if (handler) {
        await Promise.resolve(handler()).catch(() => {});
      }
      notifyRoomClosed(oldRoom.roomId, oldRoom.type);
      const proceed = switchConfirm.onProceed;
      setSwitchConfirm(null);
      proceed();
    } finally {
      setSwitching(false);
    }
  }, [notifyRoomClosed, switchConfirm]);

  return (
    <ActiveRoomContext.Provider
      value={{
        activeRoom,
        registerActiveRoom,
        updateActiveRoomMeta,
        registerLeaveHandler,
        minimizeActiveRoom,
        expandActiveRoom,
        clearActiveRoom,
        notifyRoomClosed,
        leaveActiveRoom,
        requestEnterRoom,
      }}
    >
      {children}

      {/* 单账号单房切换确认弹窗 */}
      {switchConfirm && (
        <div
          data-unified-ui="true"
          className="fixed inset-0 z-[12000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-sm"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden safe-bottom">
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
          </div>
        </div>
      )}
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
