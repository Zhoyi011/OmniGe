// client/src/contexts/MiniChatDockContext.tsx
// 独立轻量的应用内迷你聊天悬浮窗状态层：跨路由保留展开态、当前会话与输入草稿，并预留 Document PiP 接入点

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData } from './appDataContextShared';
import { useFriend } from './friendContextShared';
import { clearStoredChatScrollAnchor } from '../hooks/useChatScrollAnchor';
import {
  buildFullChatRoute,
  detectDocumentPictureInPictureSupport,
  getMiniConversationKey,
  type MiniChatTarget,
} from '../utils/miniChatHelpers';

export interface MiniChatDockContextValue {
  isOpen: boolean;
  activeTarget: MiniChatTarget | null;
  activeKey: string;
  drafts: Record<string, string>;
  totalUnread: number;
  roomUnreadTotal: number;
  dmUnreadTotal: number;
  /** 预留：当前浏览器是否支持 Document Picture-in-Picture（第 2 步接入独立小窗） */
  canUseDocumentPip: boolean;
  /** 预留：是否已挂载 Document PiP 窗口处理器 */
  hasDocumentPipHandler: boolean;
  openDock: (target?: MiniChatTarget | null) => void;
  minimizeDock: () => void;
  closeDock: () => void;
  toggleDock: () => void;
  selectConversation: (target: MiniChatTarget) => void;
  backToList: () => void;
  setDraft: (conversationKey: string, value: string) => void;
  clearDraft: (conversationKey: string) => void;
  expandToFullChat: (targetOverride?: MiniChatTarget | null) => void;
  /** 预留：第 2 步接入 Document Picture-in-Picture 时注册打开处理器 */
  registerDocumentPipHandler: (handler: ((target: MiniChatTarget | null) => void) | null) => void;
  requestDocumentPip: (targetOverride?: MiniChatTarget | null) => boolean;
}

const MiniChatDockContext = createContext<MiniChatDockContextValue | null>(null);

export const MiniChatDockProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const { userInfo, isAuthenticated, rooms } = useAppData();
  const { totalDmUnread } = useFriend();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTarget, setActiveTarget] = useState<MiniChatTarget | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [hasDocumentPipHandler, setHasDocumentPipHandler] = useState(false);

  const prevUserIdRef = useRef<string | null>(userInfo?._id ? String(userInfo._id) : null);
  const documentPipHandlerRef = useRef<((target: MiniChatTarget | null) => void) | null>(null);

  const canUseDocumentPip = useMemo(() => detectDocumentPictureInPictureSupport().supported, []);

  // 账号登出或切换时重置悬浮窗与草稿，避免跨账号残留
  useEffect(() => {
    const nextUserId = isAuthenticated && userInfo?._id ? String(userInfo._id) : null;
    if (prevUserIdRef.current !== nextUserId) {
      prevUserIdRef.current = nextUserId;
      // 使用微任务重置避免同步 setState 触发 ESLint react-hooks/set-state-in-effect
      const timer = window.setTimeout(() => {
        setIsOpen(false);
        setActiveTarget(null);
        setDrafts({});
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isAuthenticated, userInfo?._id]);

  const roomUnreadTotal = useMemo(
    () =>
      (rooms || []).reduce((sum, room) => sum + Math.max(0, Number(room?.unreadCount || 0)), 0),
    [rooms]
  );

  const dmUnreadTotal = Math.max(0, Number(totalDmUnread || 0));
  const totalUnread = roomUnreadTotal + dmUnreadTotal;
  const activeKey = useMemo(() => getMiniConversationKey(activeTarget), [activeTarget]);

  const openDock = useCallback((target?: MiniChatTarget | null) => {
    if (target) {
      setActiveTarget(target);
    }
    setIsOpen(true);
  }, []);

  const minimizeDock = useCallback(() => {
    setIsOpen(false);
  }, []);

  const closeDock = useCallback(() => {
    setIsOpen(false);
    setActiveTarget(null);
  }, []);

  const toggleDock = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  const selectConversation = useCallback((target: MiniChatTarget) => {
    setActiveTarget(target);
    setIsOpen(true);
  }, []);

  const backToList = useCallback(() => {
    setActiveTarget(null);
  }, []);

  const setDraft = useCallback((conversationKey: string, value: string) => {
    if (!conversationKey) return;
    setDrafts((prev) => {
      if (prev[conversationKey] === value) return prev;
      if (!value) {
        if (!(conversationKey in prev)) return prev;
        const next = { ...prev };
        delete next[conversationKey];
        return next;
      }
      return { ...prev, [conversationKey]: value };
    });
  }, []);

  const clearDraft = useCallback((conversationKey: string) => {
    if (!conversationKey) return;
    setDrafts((prev) => {
      if (!(conversationKey in prev)) return prev;
      const next = { ...prev };
      delete next[conversationKey];
      return next;
    });
  }, []);

  const expandToFullChat = useCallback(
    (targetOverride?: MiniChatTarget | null) => {
      const target = targetOverride === undefined ? activeTarget : targetOverride;
      const route = buildFullChatRoute(target);

      // 清理对应会话旧的滚动锚点，确保跳转到完整聊天页后自动贴底展示最新消息
      if (target?.type === 'room') {
        clearStoredChatScrollAnchor(`room:${target.roomId}`);
      } else if (target?.type === 'dm') {
        clearStoredChatScrollAnchor(`dm:${target.peerPersonaId}`);
        if (target.myPersonaId) {
          const [a, b] = [target.myPersonaId, target.peerPersonaId].sort();
          clearStoredChatScrollAnchor(`dm:dm:${a}:${b}`);
        }
      }

      setIsOpen(false);
      navigate(route, { state: { scrollToBottom: true, fromMiniChatDock: true } });
    },
    [activeTarget, navigate]
  );

  const registerDocumentPipHandler = useCallback(
    (handler: ((target: MiniChatTarget | null) => void) | null) => {
      documentPipHandlerRef.current = handler;
      setHasDocumentPipHandler(Boolean(handler));
    },
    []
  );

  const requestDocumentPip = useCallback(
    (targetOverride?: MiniChatTarget | null): boolean => {
      const handler = documentPipHandlerRef.current;
      if (!handler || !canUseDocumentPip) return false;
      const target = targetOverride === undefined ? activeTarget : targetOverride;
      handler(target);
      return true;
    },
    [activeTarget, canUseDocumentPip]
  );

  const value = useMemo<MiniChatDockContextValue>(
    () => ({
      isOpen,
      activeTarget,
      activeKey,
      drafts,
      totalUnread,
      roomUnreadTotal,
      dmUnreadTotal,
      canUseDocumentPip,
      hasDocumentPipHandler,
      openDock,
      minimizeDock,
      closeDock,
      toggleDock,
      selectConversation,
      backToList,
      setDraft,
      clearDraft,
      expandToFullChat,
      registerDocumentPipHandler,
      requestDocumentPip,
    }),
    [
      isOpen,
      activeTarget,
      activeKey,
      drafts,
      totalUnread,
      roomUnreadTotal,
      dmUnreadTotal,
      canUseDocumentPip,
      hasDocumentPipHandler,
      openDock,
      minimizeDock,
      closeDock,
      toggleDock,
      selectConversation,
      backToList,
      setDraft,
      clearDraft,
      expandToFullChat,
      registerDocumentPipHandler,
      requestDocumentPip,
    ]
  );

  return <MiniChatDockContext.Provider value={value}>{children}</MiniChatDockContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useMiniChatDock(): MiniChatDockContextValue {
  const ctx = useContext(MiniChatDockContext);
  if (!ctx) {
    throw new Error('useMiniChatDock 必须在 MiniChatDockProvider 内使用');
  }
  return ctx;
}
