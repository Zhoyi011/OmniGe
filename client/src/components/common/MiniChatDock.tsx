// client/src/components/common/MiniChatDock.tsx
// 应用内迷你聊天悬浮窗（Mini Chat Dock）：桌面/平板端右下角快捷消息入口、全量卡片渲染与 + 快捷功能面板

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronDown,
  Loader2,
  Maximize2,
  MessageCircle,
  Minus,
  Music2,
  PictureInPicture2,
  Plus,
  Search,
  Send,
  Smile,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/appDataContextShared';
import { useFriend } from '../../contexts/friendContextShared';
import { useMiniChatDock } from '../../contexts/MiniChatDockContext';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { useMaintenance } from '../../contexts/MaintenanceContext';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { useResponsive } from '../../hooks/useResponsive';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { roomApi, type Message, type Room } from '../../services/roomApi';
import {
  friendApi,
  type Friend,
  type PrivateChatMessage,
} from '../../services/friendApi';
import { aiApi } from '../../services/aiApi';
import type { MusicItem } from '../../services/musicApi';
import { socketService } from '../../services/socket';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import { formatDmRoomId } from '../../utils/chatHelpers';
import { computeChatScrollMetrics, resolveScrollBehavior } from '../../utils/scrollHelpers';
import {
  formatMessageSenderWithNumber,
  formatPersonaNameWithNumber,
} from '../../utils/personaNumber';
import {
  isValidPersonaUuid,
  type MentionPersonaCandidate,
  type MentionSegment,
} from '../../utils/mentionHelper';
import { maskBannedWords } from '../../utils/bannedWordFilter';
import {
  createClientMsgId,
  createTempMessageId,
  getMessageClientMsgId,
  getStableMessageRenderKey,
  reconcileIncomingMessage,
  removeOptimisticMessage,
} from '../../utils/optimisticMessageHelpers';
import { buildSpeakerAwareSuggestContext } from '../../utils/replySuggestHelpers';
import {
  buildMiniConversationList,
  buildMusicCardPayload,
  formatMiniRelativeTime,
  formatPipWindowTitle,
  formatUnreadBadgeText,
  isVoiceRoomRoute,
  MINI_CHAT_PIP_DEFAULT_HEIGHT,
  MINI_CHAT_PIP_DEFAULT_WIDTH,
  resolveMiniRoomSenderIdentity,
  sanitizeMiniSenderLabel,
  shouldShowMiniChatDock,
  type MiniChatTarget,
  type MiniConversationItem,
  type MiniRoomSenderIdentity,
} from '../../utils/miniChatHelpers';
import {
  closeDocumentPipWindow,
  observeDocumentThemeAndStyles,
  openDocumentPipWindow,
} from '../../utils/documentPipHelper';
import { MiniChatMessageItem, type MiniThreadMessage } from './MiniChatMessageItem';
import { EmojiPicker } from '../emoji/EmojiPicker';
import MusicSearchModal from '../chat/MusicSearchModal';
import ImageLightbox, { type LightboxImage } from './ImageLightbox';

type FilterTab = 'all' | 'room' | 'dm';

const AvatarWithFallback: React.FC<{
  src?: string;
  name: string;
  isRoom?: boolean;
  sizeClass?: string;
}> = React.memo(({ src, name, isRoom = false, sizeClass = 'w-10 h-10' }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initial = (name || (isRoom ? '群' : '友')).trim().slice(0, 1).toUpperCase();

  if (src && failedUrl !== src) {
    return (
      <img
        src={src}
        alt={name}
        loading="eager"
        decoding="sync"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(src)}
        className={`${sizeClass} rounded-full object-cover shrink-0 bg-slate-100 dark:bg-slate-800`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-full shrink-0 flex items-center justify-center font-semibold text-xs ${
        isRoom
          ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
          : 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300'
      }`}
    >
      {isRoom ? <Users className="w-4 h-4" /> : initial}
    </div>
  );
});
AvatarWithFallback.displayName = 'AvatarWithFallback';

function mapRoomMessageToMini(
  msg: Message,
  currentUserId: string,
  myPersonaIds: Set<string>,
  blockedAccountNames: Array<string | null | undefined>
): MiniThreadMessage {
  const senderUserId =
    typeof msg.userId === 'string'
      ? msg.userId
      : msg.userId?._id || '';
  const senderPersonaId =
    typeof msg.personaId === 'string'
      ? msg.personaId
      : msg.personaId?._id || '';
  const isAi = Boolean(msg.aiPersonaId || msg.metadata?.isAiReply);
  const isSelf =
    !isAi &&
    ((Boolean(currentUserId) && senderUserId === currentUserId) ||
      (Boolean(senderPersonaId) && myPersonaIds.has(senderPersonaId)));

  const personaObj = typeof msg.personaId === 'object' && msg.personaId ? msg.personaId : null;
  const rawMeta = (msg.metadata as Record<string, unknown> | undefined) || null;
  const rawSenderName = formatMessageSenderWithNumber({
    persona: personaObj,
    metadata: rawMeta,
    isAiReply: isAi,
    fallbackName: isAi ? 'AI 伙伴' : '群成员',
  });

  const senderAvatar =
    personaObj?.avatar ||
    (typeof rawMeta?.personaAvatar === 'string' ? rawMeta.personaAvatar : undefined);

  const safeReplySender = msg.replyTo?.senderName
    ? sanitizeMiniSenderLabel(msg.replyTo.senderName, '', blockedAccountNames)
    : undefined;

  return {
    id: String(msg._id),
    content: String(msg.content || ''),
    type: msg.type,
    userId: senderUserId || undefined,
    senderName: sanitizeMiniSenderLabel(rawSenderName, isAi ? 'AI 伙伴' : '群成员', blockedAccountNames),
    senderAvatar,
    isSelf,
    isPat: Boolean(msg.isPat),
    patData: msg.patData || null,
    isAction: Boolean(msg.isAction),
    isRecalled: Boolean(msg.isRecalled),
    isEmoji: Boolean(msg.isEmoji),
    emojiUrl: msg.emojiUrl,
    isAudio: Boolean(msg.isAudio),
    audioUrl: msg.audioUrl,
    audioDuration: msg.audioDuration,
    replyTo: msg.replyTo
      ? {
          _id: msg.replyTo._id,
          senderName: safeReplySender || undefined,
          content: msg.replyTo.content,
          type: msg.replyTo.type,
          moderationStatus: msg.replyTo.moderationStatus,
          metadata: msg.replyTo.metadata,
          isRecalled: msg.replyTo.isRecalled,
          isDeleted: msg.replyTo.isDeleted,
          isAudio: msg.replyTo.isAudio,
          isEmoji: msg.replyTo.isEmoji,
          emojiUrl: msg.replyTo.emojiUrl,
        }
      : null,
    moderationStatus: msg.moderationStatus,
    moderationMeta: (msg.moderationMeta as Record<string, unknown> | undefined) || null,
    metadata: rawMeta,
    mentions: Array.isArray(msg.mentions)
      ? msg.mentions
      : Array.isArray(rawMeta?.mentions)
      ? rawMeta.mentions
      : undefined,
    aiPersonaId: msg.aiPersonaId ?? null,
    createdAt: String(msg.createdAt || new Date().toISOString()),
    speakMode: msg.speakMode === 'self' ? 'self' : 'character',
    personaIdObj: personaObj
      ? {
          _id: personaObj._id,
          name: personaObj.name,
          displayName: personaObj.displayName,
          category: isAi ? 'ai' : personaObj.category,
          roleMode: personaObj.roleMode,
          aiOrigin: personaObj.aiOrigin ?? null,
          instanceNumber: personaObj.instanceNumber ?? null,
          sameNameNumber: personaObj.sameNameNumber,
          isAi,
          linkedPersonaId: isAi
            ? typeof rawMeta?.linkedPersonaId === 'string' && isValidPersonaUuid(rawMeta.linkedPersonaId)
              ? rawMeta.linkedPersonaId
              : msg.aiPersonaId && personaObj._id !== msg.aiPersonaId && isValidPersonaUuid(personaObj._id)
              ? personaObj._id
              : null
            : null,
        }
      : null,
  };
}

function mapPrivateMessageToMini(
  msg: PrivateChatMessage,
  currentUserId: string,
  myPersonaIds: Set<string>,
  fallbackPeerName: string,
  blockedAccountNames: Array<string | null | undefined>
): MiniThreadMessage {
  const senderUid = String(msg.senderUserId || '').trim();
  const senderPid = String(msg.senderPersonaId || msg.personaId?._id || '').trim();
  const isSelf =
    (Boolean(currentUserId) && senderUid === currentUserId) ||
    (Boolean(senderPid) && myPersonaIds.has(senderPid));

  const rawMeta = (msg.metadata as Record<string, unknown> | undefined) || null;
  const rawSenderName = msg.personaId?.displayName || msg.personaId?.name || fallbackPeerName;
  const safeSenderName = sanitizeMiniSenderLabel(rawSenderName, fallbackPeerName || '好友', blockedAccountNames);

  const metaReply =
    rawMeta?.replyTo && typeof rawMeta.replyTo === 'object'
      ? (rawMeta.replyTo as Record<string, unknown>)
      : null;

  return {
    id: String(msg._id),
    content: String(msg.content || ''),
    type: typeof rawMeta?.type === 'string' ? rawMeta.type : undefined,
    userId: senderUid || undefined,
    senderName: safeSenderName,
    senderAvatar: msg.personaId?.avatar || undefined,
    isSelf,
    isPat: Boolean(rawMeta?.isPat),
    patData: rawMeta?.patData && typeof rawMeta.patData === 'object'
      ? (rawMeta.patData as Record<string, unknown>)
      : null,
    isAction: Boolean(msg.isAction),
    isRecalled: Boolean(msg.isRecalled),
    isEmoji: Boolean(msg.isEmoji),
    emojiUrl: msg.emojiUrl || undefined,
    isAudio: Boolean(msg.isAudio),
    audioUrl: msg.audioUrl || undefined,
    audioDuration: msg.audioDuration || undefined,
    replyTo: metaReply
      ? {
          _id: typeof metaReply.id === 'string' ? metaReply.id : undefined,
          senderName:
            typeof metaReply.senderName === 'string'
              ? sanitizeMiniSenderLabel(metaReply.senderName, '', blockedAccountNames)
              : undefined,
          content: typeof metaReply.content === 'string' ? metaReply.content : '',
          type: typeof metaReply.type === 'string' ? metaReply.type : undefined,
          isRecalled: Boolean(metaReply.isRecalled),
          isAudio: Boolean(metaReply.isAudio),
          isEmoji: Boolean(metaReply.isEmoji),
          emojiUrl: typeof metaReply.emojiUrl === 'string' ? metaReply.emojiUrl : undefined,
        }
      : null,
    moderationStatus: msg.moderationStatus,
    moderationMeta: msg.moderationMeta || null,
    metadata: rawMeta,
    mentions: Array.isArray(msg.mentions)
      ? msg.mentions
      : Array.isArray(rawMeta?.mentions)
      ? rawMeta.mentions
      : undefined,
    aiPersonaId: msg.aiPersonaId ?? null,
    createdAt: String(msg.createdAt || new Date().toISOString()),
    speakMode: msg.speakMode === 'self' ? 'self' : 'character',
    personaIdObj: msg.personaId
      ? {
          _id: msg.personaId._id,
          name: msg.personaId.name,
          displayName: msg.personaId.displayName,
          category: msg.personaId.category,
          roleMode: msg.personaId.roleMode,
          aiOrigin: msg.personaId.aiOrigin ?? null,
          instanceNumber: msg.personaId.instanceNumber ?? null,
          sameNameNumber: msg.personaId.sameNameNumber,
          isAi: Boolean(msg.personaId.isAi || msg.personaId.category === 'ai'),
          linkedPersonaId:
            msg.personaId.isAi || msg.personaId.category === 'ai'
              ? typeof rawMeta?.linkedPersonaId === 'string' && isValidPersonaUuid(rawMeta.linkedPersonaId)
                ? rawMeta.linkedPersonaId
                : isValidPersonaUuid(msg.personaId._id) && msg.personaId._id !== msg.aiPersonaId
                ? msg.personaId._id
                : null
              : null,
        }
      : null,
  };
}

export const MiniChatDock: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isDesktop, isTablet } = useResponsive();
  const { keyboardHeight, isKeyboardOpen } = useKeyboardHeight();
  const { isAuthenticated, userInfo, rooms, personas, currentPersona } = useAppData();
  const { friends, dmUnreadByPersona, lastDmByPersona, markDmConversationRead } = useFriend();
  const { isPipMode } = useMusicPlayer();
  const { isBlocked: isMaintenanceBlocked } = useMaintenance();
  const { openQuickByok } = useByokPrompt();
  const {
    isOpen,
    activeTarget,
    activeKey,
    drafts,
    canUseDocumentPip,
    hasDocumentPipHandler,
    openDock,
    minimizeDock,
    closeDock,
    selectConversation,
    backToList,
    setDraft,
    clearDraft,
    expandToFullChat,
    registerDocumentPipHandler,
    requestDocumentPip,
  } = useMiniChatDock();

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<MiniThreadMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [roomSender, setRoomSender] = useState<MiniRoomSenderIdentity>({
    speakMode: 'self',
    personaId: null,
    label: '本色发言',
  });
  const [resolvedDmKey, setResolvedDmKey] = useState<string | null>(null);
  const [resolvedDmMyPersonaId, setResolvedDmMyPersonaId] = useState<string | null>(null);

  // + 快捷功能面板状态
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showCardShareModal, setShowCardShareModal] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [isGeneratingSuggest, setIsGeneratingSuggest] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ isOpen: boolean; images: LightboxImage[] }>({
    isOpen: false,
    images: [],
  });
  const [pipWindow, setPipWindow] = useState<Window | null>(null);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const composingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const plusAreaRef = useRef<HTMLDivElement | null>(null);
  const loadRequestIdRef = useRef(0);
  const pipWindowRef = useRef<Window | null>(null);
  const pipOpeningRef = useRef(false);
  const pipCleanupObserverRef = useRef<(() => void) | null>(null);
  const pipPageHideHandlerRef = useRef<(() => void) | null>(null);

  const currentUserId = userInfo?._id ? String(userInfo._id) : '';
  const blockedAccountNames = useMemo<Array<string | null | undefined>>(
    () => [userInfo?.username, userInfo?.email],
    [userInfo?.username, userInfo?.email]
  );

  const myPersonaIds = useMemo(() => {
    const set = new Set<string>();
    (personas || []).forEach((p) => {
      if (p?._id) set.add(String(p._id));
    });
    if (currentPersona?._id) set.add(String(currentPersona._id));
    return set;
  }, [personas, currentPersona]);

  const mentionCandidates = useMemo<MentionPersonaCandidate[]>(() => {
    const list: MentionPersonaCandidate[] = [];
    const seen = new Set<string>();
    const pushCandidate = (candidate: MentionPersonaCandidate) => {
      const idKey = `${candidate.personaId || ''}|${candidate.linkedPersonaId || ''}|${
        candidate.displayName || candidate.name || ''
      }`;
      if (seen.has(idKey)) return;
      seen.add(idKey);
      list.push(candidate);
    };

    if (currentPersona?._id) {
      const isAi = currentPersona.category === 'ai';
      pushCandidate({
        personaId: currentPersona._id,
        linkedPersonaId: isAi && isValidPersonaUuid(currentPersona._id) ? currentPersona._id : null,
        userId: currentPersona.userId,
        name: formatPersonaNameWithNumber(currentPersona),
        displayName: currentPersona.displayName || currentPersona.name,
        isAi,
        category: currentPersona.category,
        roleMode: currentPersona.roleMode,
        aiOrigin: currentPersona.aiOrigin ?? null,
        instanceNumber: currentPersona.instanceNumber ?? currentPersona.sameNameNumber ?? null,
      });
    }

    for (const p of personas || []) {
      if (!p?._id) continue;
      const isAi = p.category === 'ai';
      pushCandidate({
        personaId: p._id,
        linkedPersonaId: isAi && isValidPersonaUuid(p._id) ? p._id : null,
        userId: p.userId,
        name: formatPersonaNameWithNumber(p),
        displayName: p.displayName || p.name,
        isAi,
        category: p.category,
        roleMode: p.roleMode,
        aiOrigin: p.aiOrigin ?? null,
        instanceNumber: p.instanceNumber ?? p.sameNameNumber ?? null,
      });
    }

    for (const f of friends || []) {
      const peer = f?.friend;
      if (!peer?.id) continue;
      const isAi = peer.category === 'ai';
      pushCandidate({
        personaId: peer.id,
        linkedPersonaId: isAi && isValidPersonaUuid(peer.id) ? peer.id : null,
        userId: peer.userId,
        name: formatPersonaNameWithNumber({
          name: peer.name,
          displayName: peer.displayName,
          category: peer.category,
          roleMode: peer.roleMode,
          aiOrigin: peer.aiOrigin,
          isAi,
          instanceNumber: peer.instanceNumber ?? peer.sameNameNumber,
        }),
        displayName: peer.displayName || peer.name,
        isAi,
        category: peer.category,
        roleMode: peer.roleMode,
        aiOrigin: peer.aiOrigin ?? null,
        instanceNumber: peer.instanceNumber ?? peer.sameNameNumber ?? null,
      });
    }

    for (const m of messages) {
      const p = m.personaIdObj;
      if (!p?._id) continue;
      const isAi = Boolean(p.isAi || p.category === 'ai' || m.aiPersonaId || m.metadata?.isAiReply);
      pushCandidate({
        personaId: p._id,
        linkedPersonaId: isAi ? p.linkedPersonaId ?? null : null,
        userId: m.userId,
        name: formatPersonaNameWithNumber({
          name: p.name,
          displayName: p.displayName,
          category: isAi ? 'ai' : p.category,
          roleMode: p.roleMode,
          aiOrigin: p.aiOrigin,
          isAi,
          instanceNumber: p.instanceNumber ?? p.sameNameNumber,
        }),
        displayName: p.displayName || p.name || m.senderName,
        isAi,
        category: isAi ? 'ai' : p.category,
        roleMode: p.roleMode,
        aiOrigin: p.aiOrigin ?? null,
        instanceNumber: p.instanceNumber ?? p.sameNameNumber ?? null,
      });
    }

    return list;
  }, [currentPersona, personas, friends, messages]);

  const handleMentionClick = useCallback(
    (seg: Extract<MentionSegment, { type: 'mention' }>) => {
      if (!seg.targetPersonaId) return;
      navigate(`/persona/${encodeURIComponent(seg.targetPersonaId)}`);
    },
    [navigate]
  );

  const isInVoiceRoom = isVoiceRoomRoute(location.pathname);

  const visible = shouldShowMiniChatDock({
    isAuthenticated,
    pathname: location.pathname,
    isDesktopOrTablet: isDesktop || isTablet,
    isPipMode,
    isMaintenanceBlocked,
    isOpen,
    allowVoiceRoomWhenOpen: true,
  });

  const conversationData = useMemo(
    () =>
      buildMiniConversationList({
        rooms: (rooms || []) as Room[],
        friends: (friends || []) as Friend[],
        dmUnreadByPersona,
        lastDmByPersona,
        activePersonaId: currentPersona?._id || null,
        blockedAccountNames,
      }),
    [rooms, friends, dmUnreadByPersona, lastDmByPersona, currentPersona?._id, blockedAccountNames]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversationData.items.filter((item) => {
      if (filterTab !== 'all' && item.type !== filterTab) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q) ||
        (item.senderPrefix || '').toLowerCase().includes(q)
      );
    });
  }, [conversationData.items, filterTab, searchQuery]);

  const activeConversation = useMemo<MiniConversationItem | null>(() => {
    if (!activeKey) return null;
    return conversationData.items.find((item) => item.key === activeKey) || null;
  }, [conversationData.items, activeKey]);

  const activeRoomBannedWords = useMemo(() => {
    if (activeTarget?.type !== 'room') return undefined;
    const matched = (rooms || []).find((r) => r._id === activeTarget.roomId);
    return matched?.bannedWords;
  }, [activeTarget, rooms]);

  const activeRoomAllowSensitiveImages = useMemo(() => {
    if (activeTarget?.type !== 'room') return false;
    const matched = (rooms || []).find((r) => r._id === activeTarget.roomId);
    return Boolean(matched?.allowSensitiveImages);
  }, [activeTarget, rooms]);

  const activeConversationTitle = activeConversation?.title || '好友';
  const activeConversationTitleRef = useRef(activeConversationTitle);
  useEffect(() => {
    activeConversationTitleRef.current = activeConversationTitle;
  }, [activeConversationTitle]);

  const activeDraft = activeKey ? drafts[activeKey] || '' : '';

  const closeOverlays = useCallback(() => {
    setShowPlusMenu(false);
    setShowEmojiPicker(false);
  }, []);

  const isPipActive = pipWindow !== null;

  const detachPipListeners = useCallback((win: Window | null) => {
    if (pipCleanupObserverRef.current) {
      pipCleanupObserverRef.current();
      pipCleanupObserverRef.current = null;
    }
    if (win && pipPageHideHandlerRef.current) {
      try {
        win.removeEventListener('pagehide', pipPageHideHandlerRef.current);
      } catch {
        // 忽略已销毁窗口的解绑异常
      }
      pipPageHideHandlerRef.current = null;
    }
  }, []);

  const closePipWindow = useCallback(() => {
    const win = pipWindowRef.current;
    detachPipListeners(win);
    pipWindowRef.current = null;
    setPipWindow(null);
    closeDocumentPipWindow(win);
  }, [detachPipListeners]);

  const openPipWindow = useCallback(
    async (targetOverride?: MiniChatTarget | null) => {
      if (!canUseDocumentPip || pipOpeningRef.current) return;

      const existing = pipWindowRef.current;
      if (existing && !existing.closed) {
        if (targetOverride) {
          openDock(targetOverride);
        }
        try {
          existing.focus();
        } catch {
          // 忽略聚焦限制
        }
        return;
      }

      pipOpeningRef.current = true;
      try {
        const win = await openDocumentPipWindow({
          width: MINI_CHAT_PIP_DEFAULT_WIDTH,
          height: MINI_CHAT_PIP_DEFAULT_HEIGHT,
          title: activeTarget || targetOverride ? activeConversationTitleRef.current : null,
        });

        const handlePageHide = () => {
          detachPipListeners(win);
          pipWindowRef.current = null;
          setPipWindow(null);
        };

        pipPageHideHandlerRef.current = handlePageHide;
        win.addEventListener('pagehide', handlePageHide, { once: true });
        pipCleanupObserverRef.current = observeDocumentThemeAndStyles(document, win.document);

        pipWindowRef.current = win;
        closeOverlays();
        if (targetOverride) {
          openDock(targetOverride);
        } else if (!isOpen) {
          openDock(activeTarget);
        }
        setPipWindow(win);
      } catch (err: unknown) {
        const errName = err instanceof Error ? err.name : '';
        if (errName !== 'AbortError') {
          toast.error('无法打开置顶小窗，已保留应用内悬浮窗');
        }
      } finally {
        pipOpeningRef.current = false;
      }
    },
    [canUseDocumentPip, detachPipListeners, closeOverlays, openDock, isOpen, activeTarget]
  );

  // 注册到 MiniChatDockContext 预留的 Document PiP 处理器接口
  useEffect(() => {
    if (!canUseDocumentPip) {
      registerDocumentPipHandler(null);
      return undefined;
    }
    const handler = (target: MiniChatTarget | null) => {
      void openPipWindow(target);
    };
    registerDocumentPipHandler(handler);
    return () => {
      registerDocumentPipHandler(null);
    };
  }, [canUseDocumentPip, registerDocumentPipHandler, openPipWindow]);

  // 同步当前会话标题到 PiP 窗口标题栏
  useEffect(() => {
    const win = pipWindowRef.current;
    if (!win || win.closed) return;
    try {
      win.document.title = formatPipWindowTitle(activeTarget ? activeConversationTitle : null);
    } catch {
      // 忽略窗口关闭期间的写入异常
    }
  }, [pipWindow, activeTarget, activeConversationTitle]);

  // 离开允许显示悬浮窗的页面或登出时，安全关闭 PiP 窗口
  useEffect(() => {
    if (visible || !pipWindowRef.current) return undefined;
    const win = pipWindowRef.current;
    detachPipListeners(win);
    pipWindowRef.current = null;
    closeDocumentPipWindow(win);
    const timer = window.setTimeout(() => {
      setPipWindow(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [visible, detachPipListeners]);

  // 组件卸载时彻底清理 PiP 资源
  useEffect(() => {
    return () => {
      const win = pipWindowRef.current;
      detachPipListeners(win);
      pipWindowRef.current = null;
      closeDocumentPipWindow(win);
    };
  }, [detachPipListeners]);

  // 点击外部自动收起 + 菜单（兼容主文档与 PiP 文档）
  useEffect(() => {
    if (!showPlusMenu) return undefined;
    const targetDoc = pipWindow?.document || document;
    const handleOutside = (e: MouseEvent) => {
      if (plusAreaRef.current && !plusAreaRef.current.contains(e.target as Node)) {
        setShowPlusMenu(false);
      }
    };
    targetDoc.addEventListener('mousedown', handleOutside);
    return () => targetDoc.removeEventListener('mousedown', handleOutside);
  }, [showPlusMenu, pipWindow]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = listScrollRef.current;
    if (!el) return;
    const resolved = resolveScrollBehavior(behavior);
    if (resolved === 'auto') {
      el.scrollTop = el.scrollHeight;
    } else {
      el.scrollTo({ top: el.scrollHeight, behavior: resolved });
    }
    isAtBottomRef.current = true;
    setShowScrollBottom(false);
  }, []);

  const handleThreadScroll = useCallback(() => {
    const el = listScrollRef.current;
    if (!el) return;
    const metrics = computeChatScrollMetrics({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    isAtBottomRef.current = metrics.isAtBottom;
    setShowScrollBottom((prev) =>
      prev === metrics.showScrollToBottom ? prev : metrics.showScrollToBottom
    );
  }, []);

  // 按需加载选中会话历史记录、群发言身份或私聊 dmKey，并标记已读
  useEffect(() => {
    if (!visible || !isOpen || !activeTarget || !currentUserId) {
      return undefined;
    }

    let cancelled = false;
    const reqId = ++loadRequestIdRef.current;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setLoadingMessages(true);
      setLoadError(null);
      setMessages([]);
      setShowScrollBottom(false);
      setAiSuggestion(null);
      closeOverlays();
      isAtBottomRef.current = true;
    }, 0);

    const loadConversation = async () => {
      try {
        if (activeTarget.type === 'room') {
          setResolvedDmKey(null);
          setResolvedDmMyPersonaId(null);

          const [historyRes, joinedPersonas] = await Promise.all([
            roomApi.getMessagesWithLimit(activeTarget.roomId, 30),
            roomApi.getMyRoomJoinedPersonas(activeTarget.roomId).catch(() => []),
          ]);

          if (cancelled || reqId !== loadRequestIdRef.current) return;

          const senderIdentity = resolveMiniRoomSenderIdentity(joinedPersonas, currentPersona);
          setRoomSender(senderIdentity);

          const mapped = (historyRes.messages || []).map((m) =>
            mapRoomMessageToMini(m, currentUserId, myPersonaIds, blockedAccountNames)
          );
          setMessages(mapped);
          void roomApi.markRead(activeTarget.roomId);
          window.requestAnimationFrame(() => scrollToBottom('auto'));
          return;
        }

        // 人类好友私聊分支
        const peerId = activeTarget.peerPersonaId;
        let myPid = activeTarget.myPersonaId || '';
        const peerFallbackName = activeConversationTitleRef.current || '好友';

        if (!myPid) {
          const rel = await friendApi.getRelationshipDetails(peerId, currentPersona?._id || null);
          if (cancelled || reqId !== loadRequestIdRef.current) return;
          if (rel.status === 'friend' && rel.matchedMyPersonaId) {
            myPid = String(rel.matchedMyPersonaId);
          } else if (currentPersona?._id) {
            myPid = String(currentPersona._id);
          }
        }

        if (!myPid) {
          setLoadError('请先选择或创建用于私聊的角色');
          return;
        }

        const dmKey = formatDmRoomId(myPid, peerId);
        setResolvedDmMyPersonaId(myPid);
        setResolvedDmKey(dmKey);

        const history = await friendApi.getPrivateMessages(dmKey, 30);
        if (cancelled || reqId !== loadRequestIdRef.current) return;

        const mapped = (history || []).map((m) =>
          mapPrivateMessageToMini(m, currentUserId, myPersonaIds, peerFallbackName, blockedAccountNames)
        );
        setMessages(mapped);
        void markDmConversationRead(dmKey, peerId);
        window.requestAnimationFrame(() => scrollToBottom('auto'));
      } catch (err: unknown) {
        if (cancelled || reqId !== loadRequestIdRef.current) return;
        const msg = err instanceof Error ? err.message : '加载消息失败，请稍后重试';
        setLoadError(msg);
      } finally {
        if (!cancelled && reqId === loadRequestIdRef.current) {
          setLoadingMessages(false);
        }
      }
    };

    void loadConversation();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    visible,
    isOpen,
    activeTarget,
    currentUserId,
    currentPersona,
    myPersonaIds,
    blockedAccountNames,
    markDmConversationRead,
    scrollToBottom,
    closeOverlays,
  ]);

  // 订阅当前打开会话的 Supabase Realtime 更新
  useEffect(() => {
    if (!visible || !isOpen || !activeTarget || !currentUserId) return undefined;

    if (activeTarget.type === 'room') {
      const targetRoomId = activeTarget.roomId;

      const appendRoomMessage = (raw: Message) => {
        const msgRoomId =
          typeof raw?.roomId === 'string' ? raw.roomId : raw?.roomId?._id || '';
        if (msgRoomId !== targetRoomId) return;
        const mapped = mapRoomMessageToMini(raw, currentUserId, myPersonaIds, blockedAccountNames);
        setMessages((prev) =>
          reconcileIncomingMessage(prev, mapped, {
            getId: (m) => m.id,
            getClientId: (m) => getMessageClientMsgId(m),
          })
        );
        if (!mapped.isSelf) {
          void roomApi.markRead(targetRoomId);
        }
        if (isAtBottomRef.current || mapped.isSelf) {
          window.requestAnimationFrame(() => scrollToBottom('smooth'));
        }
      };

      const handleRoomRecalled = (data: { messageId?: string; roomId?: string }) => {
        if (data.roomId && data.roomId !== targetRoomId) return;
        if (!data.messageId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === data.messageId ? { ...m, isRecalled: true, content: '撤回了一条消息' } : m
          )
        );
      };

      const handleRoomDeleted = (data: { messageId?: string; roomId?: string }) => {
        if (data.roomId && data.roomId !== targetRoomId) return;
        if (!data.messageId) return;
        setMessages((prev) => prev.filter((m) => m.id !== data.messageId));
      };

      const handleLocalRoomSent = (e: Event) => {
        const detail = (e as CustomEvent<Message>).detail;
        if (detail) appendRoomMessage(detail);
      };

      socketService.on('new-message', appendRoomMessage);
      socketService.on('background-room-message', appendRoomMessage);
      socketService.on('message-recalled', handleRoomRecalled);
      socketService.on('message-deleted', handleRoomDeleted);
      window.addEventListener('omnige:room-message-sent', handleLocalRoomSent);

      return () => {
        socketService.off('new-message', appendRoomMessage);
        socketService.off('background-room-message', appendRoomMessage);
        socketService.off('message-recalled', handleRoomRecalled);
        socketService.off('message-deleted', handleRoomDeleted);
        window.removeEventListener('omnige:room-message-sent', handleLocalRoomSent);
      };
    }

    if (!resolvedDmKey || !resolvedDmMyPersonaId) return undefined;
    const targetPeerId = activeTarget.peerPersonaId;
    const peerFallbackName = activeConversationTitleRef.current || '好友';
    socketService.joinDmRoom(resolvedDmKey, currentUserId, resolvedDmMyPersonaId);

    const handleIncomingDm = (raw: PrivateChatMessage & { dmKey?: string }) => {
      const msgKey = raw?.dmKey || (typeof raw?.roomId === 'string' ? raw.roomId : '');
      if (msgKey && msgKey !== resolvedDmKey) return;
      const mapped = mapPrivateMessageToMini(
        raw,
        currentUserId,
        myPersonaIds,
        peerFallbackName,
        blockedAccountNames
      );
      setMessages((prev) =>
        reconcileIncomingMessage(prev, mapped, {
          getId: (m) => m.id,
          getClientId: (m) => getMessageClientMsgId(m),
        })
      );
      if (!mapped.isSelf) {
        void markDmConversationRead(resolvedDmKey, targetPeerId);
      }
      if (isAtBottomRef.current || mapped.isSelf) {
        window.requestAnimationFrame(() => scrollToBottom('smooth'));
      }
    };

    const handleDmRecalled = (data: { messageId?: string; dmKey?: string }) => {
      if (data.dmKey && data.dmKey !== resolvedDmKey) return;
      if (!data.messageId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === data.messageId ? { ...m, isRecalled: true, content: '撤回了一条消息' } : m
        )
      );
    };

    const handleDmUpdated = (updated: Record<string, unknown>) => {
      if (updated.dm_key && String(updated.dm_key) !== resolvedDmKey) return;
      const id = String(updated.id || '');
      if (!id) return;
      const hiddenForMe =
        (String(updated.sender_user_id) === currentUserId && Boolean(updated.is_deleted_by_sender)) ||
        (String(updated.receiver_user_id) === currentUserId && Boolean(updated.is_deleted_by_receiver));
      if (hiddenForMe) {
        setMessages((prev) => prev.filter((m) => m.id !== id));
        return;
      }
      if (updated.is_recalled) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === id ? { ...m, isRecalled: true, content: '撤回了一条消息' } : m
          )
        );
      }
    };

    socketService.on('dm-message', handleIncomingDm);
    socketService.on('dm-inbox-message', handleIncomingDm);
    socketService.on('dm-recalled', handleDmRecalled);
    socketService.on('dm-updated', handleDmUpdated);

    return () => {
      socketService.off('dm-message', handleIncomingDm);
      socketService.off('dm-inbox-message', handleIncomingDm);
      socketService.off('dm-recalled', handleDmRecalled);
      socketService.off('dm-updated', handleDmUpdated);
      socketService.leaveDmRoom(resolvedDmKey);
    };
  }, [
    visible,
    isOpen,
    activeTarget,
    resolvedDmKey,
    resolvedDmMyPersonaId,
    currentUserId,
    myPersonaIds,
    blockedAccountNames,
    markDmConversationRead,
    scrollToBottom,
  ]);

  // 在主浮窗与 PiP 独立小窗间切换挂载后，若此前处于底部则自动重新贴底
  useEffect(() => {
    if (!activeTarget || !isOpen || !isAtBottomRef.current) return undefined;
    const rafHost = pipWindow || window;
    const rafId = rafHost.requestAnimationFrame(() => scrollToBottom('auto'));
    return () => rafHost.cancelAnimationFrame(rafId);
  }, [isPipActive, pipWindow, activeTarget, isOpen, scrollToBottom]);

  // 自动调整输入框高度（最多 3 行）
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(84, Math.max(36, el.scrollHeight))}px`;
  }, [activeDraft, activeKey, isOpen, isPipActive]);

  // 统一发送入口（纯文本、表情贴纸、音乐卡片、链接）
  const dispatchMessage = useCallback(
    async (params: {
      content: string;
      isEmoji?: boolean;
      emojiUrl?: string;
      emojiId?: string;
      forcePlainLink?: boolean;
      clearInput?: boolean;
    }): Promise<boolean> => {
      if (!activeTarget || !activeKey || sending) return false;
      const content = params.content;
      if (!params.isEmoji && !content.trim()) return false;

      setSending(true);
      const clientMsgId = createClientMsgId();
      const tempMsgId = createTempMessageId(clientMsgId);
      const targetKeyForRollback = activeKey;
      try {
        if (activeTarget.type === 'room') {
          let outgoingContent = content;
          let locallyMasked = false;
          if (!params.isEmoji && Array.isArray(activeRoomBannedWords) && activeRoomBannedWords.length > 0) {
            const maskRes = maskBannedWords(content, activeRoomBannedWords);
            if (maskRes.hitCount > 0) {
              outgoingContent = maskRes.masked;
              locallyMasked = true;
              toast('部分内容命中本群敏感词，已自动替换为 *', { duration: 2200 });
            }
          }
          const optimisticRoomMsg: MiniThreadMessage = {
            id: tempMsgId,
            content: outgoingContent,
            userId: currentUserId || undefined,
            senderName: sanitizeMiniSenderLabel(roomSender.label || '我', '我', blockedAccountNames),
            senderAvatar: currentPersona?.avatar || undefined,
            isSelf: true,
            isEmoji: Boolean(params.isEmoji),
            emojiUrl: params.emojiUrl,
            metadata: {
              speakerMode: roomSender.speakMode,
              clientMsgId,
              sendStatus: 'sending',
              ...(params.emojiId ? { emojiId: params.emojiId } : {}),
              ...(params.forcePlainLink ? { forcePlainLink: true } : {}),
            },
            createdAt: new Date().toISOString(),
            speakMode: roomSender.speakMode,
          };
          setMessages((prev) => [...prev, optimisticRoomMsg]);
          if (params.clearInput) clearDraft(activeKey);
          window.requestAnimationFrame(() => scrollToBottom('smooth'));

          const res = await roomApi.sendMessageWithReply(
            activeTarget.roomId,
            outgoingContent,
            roomSender.personaId,
            {
              speakMode: roomSender.speakMode,
              clientMsgId,
              isEmoji: params.isEmoji,
              emojiUrl: params.emojiUrl,
              metadata: {
                speakerMode: roomSender.speakMode,
                clientMsgId,
                ...(params.emojiId ? { emojiId: params.emojiId } : {}),
                ...(params.forcePlainLink ? { forcePlainLink: true } : {}),
              },
            }
          );
          if (
            !params.isEmoji &&
            !locallyMasked &&
            typeof res.message.content === 'string' &&
            res.message.content !== outgoingContent
          ) {
            toast('部分内容命中本群敏感词，已自动替换为 *', { duration: 2200 });
          }
          const mapped = mapRoomMessageToMini(
            res.message,
            currentUserId,
            myPersonaIds,
            blockedAccountNames
          );
          setMessages((prev) =>
            reconcileIncomingMessage(prev, mapped, {
              getId: (m) => m.id,
              getClientId: (m) => getMessageClientMsgId(m),
            })
          );
          void roomApi.markRead(activeTarget.roomId);
          return true;
        }

        const myPid = resolvedDmMyPersonaId || activeTarget.myPersonaId || currentPersona?._id;
        if (!myPid) {
          toast.error('请先选择用于私聊的角色');
          return false;
        }
        const optimisticDmMsg: MiniThreadMessage = {
          id: tempMsgId,
          content,
          userId: currentUserId || undefined,
          senderName: sanitizeMiniSenderLabel(
            currentPersona?.displayName || currentPersona?.name || '我',
            '我',
            blockedAccountNames
          ),
          senderAvatar: currentPersona?.avatar || undefined,
          isSelf: true,
          isEmoji: Boolean(params.isEmoji),
          emojiUrl: params.emojiUrl,
          metadata: {
            clientMsgId,
            sendStatus: 'sending',
            ...(params.emojiId ? { emojiId: params.emojiId } : {}),
            ...(params.forcePlainLink ? { forcePlainLink: true } : {}),
          },
          createdAt: new Date().toISOString(),
          speakMode: 'character',
        };
        setMessages((prev) => [...prev, optimisticDmMsg]);
        if (params.clearInput) clearDraft(activeKey);
        window.requestAnimationFrame(() => scrollToBottom('smooth'));

        const sent = await friendApi.sendPrivateMessage({
          senderPersonaId: String(myPid),
          receiverPersonaId: activeTarget.peerPersonaId,
          content,
          isEmoji: params.isEmoji,
          emojiUrl: params.emojiUrl,
          metadata: {
            clientMsgId,
            ...(params.emojiId ? { emojiId: params.emojiId } : {}),
            ...(params.forcePlainLink ? { forcePlainLink: true } : {}),
          },
        });
        const mapped = mapPrivateMessageToMini(
          sent,
          currentUserId,
          myPersonaIds,
          activeConversationTitleRef.current || '好友',
          blockedAccountNames
        );
        setMessages((prev) =>
          reconcileIncomingMessage(prev, mapped, {
            getId: (m) => m.id,
            getClientId: (m) => getMessageClientMsgId(m),
          })
        );
        if (resolvedDmKey) {
          void markDmConversationRead(resolvedDmKey, activeTarget.peerPersonaId);
        }
        return true;
      } catch (err: unknown) {
        setMessages((prev) =>
          removeOptimisticMessage(prev, tempMsgId, clientMsgId, {
            getId: (m) => m.id,
            getClientId: (m) => getMessageClientMsgId(m),
          })
        );
        if (params.clearInput) setDraft(targetKeyForRollback, content);
        const msg = err instanceof Error ? err.message : '发送失败，请稍后重试';
        toast.error(msg);
        return false;
      } finally {
        setSending(false);
      }
    },
    [
      activeTarget,
      activeKey,
      sending,
      roomSender,
      activeRoomBannedWords,
      currentUserId,
      myPersonaIds,
      blockedAccountNames,
      resolvedDmMyPersonaId,
      resolvedDmKey,
      currentPersona,
      clearDraft,
      setDraft,
      markDmConversationRead,
      scrollToBottom,
    ]
  );

  const handleSend = useCallback(async () => {
    const text = activeDraft.trim();
    if (!text) return;
    closeOverlays();
    setAiSuggestion(null);
    await dispatchMessage({ content: text, clearInput: true });
  }, [activeDraft, closeOverlays, dispatchMessage]);

  const handleSendSticker = useCallback(
    async (emojiUrl: string, emojiId: string) => {
      closeOverlays();
      await dispatchMessage({
        content: emojiUrl,
        isEmoji: true,
        emojiUrl,
        emojiId,
      });
    },
    [closeOverlays, dispatchMessage]
  );

  const handleInsertUnicodeEmoji = useCallback(
    (emoji: string) => {
      if (!activeKey) return;
      const el = textareaRef.current;
      const start = el?.selectionStart ?? activeDraft.length;
      const end = el?.selectionEnd ?? activeDraft.length;
      const next = activeDraft.slice(0, start) + emoji + activeDraft.slice(end);
      setDraft(activeKey, next);
      closeOverlays();
      window.setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          const pos = start + emoji.length;
          textareaRef.current.setSelectionRange(pos, pos);
        }
      }, 40);
    },
    [activeKey, activeDraft, setDraft, closeOverlays]
  );

  const handleShareMusicCard = useCallback(
    async (music: MusicItem) => {
      const payload = buildMusicCardPayload(music);
      const ok = await dispatchMessage({ content: payload });
      if (ok) {
        toast.success(`已分享歌曲：${music.title}`);
        setShowCardShareModal(false);
        closeOverlays();
      }
    },
    [dispatchMessage, closeOverlays]
  );

  const handleShareLinkCard = useCallback(
    async (url: string, options?: { forcePlainLink?: boolean }) => {
      const ok = await dispatchMessage({
        content: url,
        forcePlainLink: options?.forcePlainLink,
      });
      if (ok) {
        setShowCardShareModal(false);
        closeOverlays();
      }
    },
    [dispatchMessage, closeOverlays]
  );

  const handleGenerateSuggest = useCallback(async () => {
    if (!activeTarget || isGeneratingSuggest) return;
    closeOverlays();

    const runSuggest = async () => {
      setIsGeneratingSuggest(true);
      try {
        const speakerMode = activeTarget.type === 'room' ? roomSender.speakMode : 'character';
        const contextMessages = messages.slice(-16).map((m) => ({
          _id: m.id,
          content: m.content,
          isAction: m.isAction,
          isEmoji: m.isEmoji,
          isAudio: m.isAudio,
          isRecalled: m.isRecalled,
          speakMode: m.speakMode,
          userId: m.isSelf && currentUserId ? { _id: currentUserId } : null,
          personaId: m.personaIdObj || { name: m.senderName, displayName: m.senderName },
          metadata: m.metadata || undefined,
        }));

        const styleProfile = buildSpeakerAwareSuggestContext({
          messages: contextMessages,
          speakerMode,
          currentUserId,
          currentUserName: roomSender.label,
          selectedPersona: currentPersona || null,
        });

        const recentMessages = styleProfile.transcript.map((entry) => ({
          role: entry.isOwnIdentity ? ('user' as const) : ('other' as const),
          content: entry.text,
          personaName: entry.speakerLabel,
        }));

        const roomIdForSuggest =
          activeTarget.type === 'room' ? activeTarget.roomId : resolvedDmKey || undefined;
        const result = await aiApi.getSuggest(roomIdForSuggest, recentMessages, styleProfile);

        if (result.success && result.suggestion) {
          setAiSuggestion(result.suggestion);
        } else {
          toast.error('生成灵感回复失败，请稍后再试');
        }
      } catch (err: unknown) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: '生成灵感回复需先配置个人 AI API Key（仅消耗个人额度）',
            onSuccess: () => {
              void runSuggest();
            },
          });
          return;
        }
        const msg = err instanceof Error ? err.message : '生成灵感回复失败，请稍后再试';
        toast.error(msg);
      } finally {
        setIsGeneratingSuggest(false);
      }
    };

    await runSuggest();
  }, [
    activeTarget,
    isGeneratingSuggest,
    closeOverlays,
    roomSender,
    messages,
    currentUserId,
    currentPersona,
    resolvedDmKey,
    openQuickByok,
  ]);

  const handleApplySuggestion = useCallback(() => {
    if (!activeKey || !aiSuggestion) return;
    setDraft(activeKey, aiSuggestion);
    setAiSuggestion(null);
    window.setTimeout(() => textareaRef.current?.focus(), 40);
  }, [activeKey, aiSuggestion, setDraft]);

  const handleOpenLightbox = useCallback((url: string, alt?: string) => {
    setLightboxState({ isOpen: true, images: [{ url, alt }] });
  }, []);

  const handleSelectItem = useCallback(
    (item: MiniConversationItem) => {
      selectConversation(item.target);
    },
    [selectConversation]
  );

  const handleExpandCurrent = useCallback(() => {
    const expandedTarget: MiniChatTarget | null =
      activeTarget?.type === 'dm' && resolvedDmMyPersonaId
        ? {
            type: 'dm',
            peerPersonaId: activeTarget.peerPersonaId,
            myPersonaId: resolvedDmMyPersonaId,
          }
        : activeTarget;
    closeOverlays();
    // 若当前位于 PiP 置顶小窗，必须先关闭并清理 PiP，再跳转至完整聊天页贴底
    if (pipWindowRef.current) {
      closePipWindow();
    }
    expandToFullChat(expandedTarget);
  }, [activeTarget, resolvedDmMyPersonaId, closeOverlays, closePipWindow, expandToFullChat]);

  const handleTogglePip = useCallback(() => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      closePipWindow();
      openDock(activeTarget);
      return;
    }
    requestDocumentPip();
  }, [closePipWindow, openDock, activeTarget, requestDocumentPip]);

  const handleMinimizeAction = useCallback(() => {
    if (pipWindowRef.current) {
      closePipWindow();
    }
    minimizeDock();
  }, [closePipWindow, minimizeDock]);

  const handleCloseAction = useCallback(() => {
    if (pipWindowRef.current) {
      closePipWindow();
    }
    closeDock();
  }, [closePipWindow, closeDock]);

  const handleFocusPipWindow = useCallback(() => {
    const win = pipWindowRef.current;
    if (win && !win.closed) {
      try {
        win.focus();
      } catch {
        // 忽略聚焦限制
      }
      return;
    }
    closePipWindow();
    openDock(activeTarget);
  }, [closePipWindow, openDock, activeTarget]);

  const totalBadge = formatUnreadBadgeText(conversationData.totalUnread);

  if (!visible) return null;

  const panelInner = (
    <>
      {/* 顶部栏 */}
      <header className="h-14 px-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {activeTarget ? (
            <>
              <button
                type="button"
                onClick={backToList}
                aria-label="返回会话列表"
                title="返回会话列表"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <AvatarWithFallback
                src={activeConversation?.avatar}
                name={activeConversation?.title || '会话'}
                isRoom={activeTarget.type === 'room'}
                sizeClass="w-8 h-8"
              />
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {activeConversation?.title || (activeTarget.type === 'room' ? '群聊会话' : '好友私聊')}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                  {activeTarget.type === 'room'
                    ? `身份：${roomSender.label}`
                    : activeConversation?.subtitle || '好友私聊'}
                </p>
              </div>
            </>
          ) : (
            <div className="flex items-baseline gap-2 pl-2 min-w-0">
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                消息
              </h2>
              {conversationData.totalUnread > 0 && (
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {conversationData.totalUnread} 条未读
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {canUseDocumentPip && hasDocumentPipHandler && (
            <button
              type="button"
              onClick={handleTogglePip}
              data-testid="mini-chat-pip-btn"
              aria-pressed={isPipActive}
              aria-label={isPipActive ? '回到应用内悬浮窗' : '置顶小窗 / 画中画'}
              title={isPipActive ? '回到应用内悬浮窗' : '置顶小窗 / 画中画'}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                isPipActive
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleExpandCurrent}
            data-testid="mini-chat-expand-btn"
            aria-label="展开到完整聊天页"
            title="展开到完整聊天页"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleMinimizeAction}
            aria-label="最小化悬浮窗"
            title="最小化"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleCloseAction}
            aria-label="关闭悬浮窗"
            title="关闭"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {!activeTarget ? (
        /* 最近会话列表视图 */
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="px-3 pt-3 pb-2 space-y-2.5 shrink-0 border-b border-slate-100 dark:border-slate-800/80">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索群聊或好友…"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'room', label: '群聊' },
                  { id: 'dm', label: '私聊' },
                ] as const
              ).map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`flex-1 h-7 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/70">
            {filteredItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center px-6 text-center gap-2">
                <MessageCircle className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {searchQuery.trim() ? '未找到匹配的会话' : '暂无最近会话'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeOverlays();
                    if (pipWindowRef.current) closePipWindow();
                    expandToFullChat(null);
                  }}
                  className="mt-1 px-3 py-1.5 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer"
                >
                  前往完整聊天页
                </button>
              </div>
            ) : (
              filteredItems.map((item) => {
                const badge = formatUnreadBadgeText(item.unreadCount);
                const timeLabel = formatMiniRelativeTime(item.updatedAt);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectItem(item)}
                    className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors text-left cursor-pointer"
                  >
                    <AvatarWithFallback
                      src={item.avatar}
                      name={item.title}
                      isRoom={item.type === 'room'}
                      sizeClass="w-10 h-10"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.title}
                        </span>
                        {timeLabel && (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                            {timeLabel}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {item.hasUnreadMention && (
                            <span className="text-rose-600 dark:text-rose-400 font-medium mr-1">
                              [@我]
                            </span>
                          )}
                          {item.senderPrefix ? `${item.senderPrefix}：${item.preview}` : item.preview}
                        </p>
                        {badge && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                            {badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* 单个会话快捷聊天视图 */
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="relative flex-1 min-h-0">
            <div
              ref={listScrollRef}
              onScroll={handleThreadScroll}
              className="h-full overflow-y-auto overscroll-contain px-3 py-3 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/40"
            >
              {loadingMessages ? (
                <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>正在加载消息…</span>
                </div>
              ) : loadError ? (
                <div className="h-full flex flex-col items-center justify-center px-6 text-center gap-2">
                  <p className="text-xs text-rose-600 dark:text-rose-400">{loadError}</p>
                  <button
                    type="button"
                    onClick={handleExpandCurrent}
                    className="px-3 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-300/70 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    在完整聊天页打开
                  </button>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 dark:text-slate-500">
                  暂无消息，发一句打个招呼吧
                </div>
              ) : (
                messages.map((msg) => (
                  <MiniChatMessageItem
                    key={getStableMessageRenderKey(msg)}
                    msg={msg}
                    isRoom={activeTarget.type === 'room'}
                    roomKey={activeTarget.type === 'room' ? activeTarget.roomId : resolvedDmKey || ''}
                    roomBannedWords={activeRoomBannedWords}
                    roomAllowSensitiveImages={activeRoomAllowSensitiveImages}
                    mentionCandidates={mentionCandidates}
                    onMentionClick={handleMentionClick}
                    onOpenImageLightbox={handleOpenLightbox}
                    onExpandToFullChat={handleExpandCurrent}
                  />
                ))
              )}
            </div>

            {showScrollBottom && (
              <button
                type="button"
                onClick={() => scrollToBottom('smooth')}
                aria-label="回到最新消息"
                className="absolute bottom-3 right-3 w-8 h-8 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 灵感回复建议条 */}
          <AnimatePresence>
            {(isGeneratingSuggest || aiSuggestion) && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="px-3 py-2 border-t border-amber-200/70 dark:border-amber-800/50 bg-amber-50/90 dark:bg-amber-950/40 flex items-start gap-2 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                {isGeneratingSuggest ? (
                  <div className="flex-1 flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-200">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>正在生成灵感回复…</span>
                  </div>
                ) : (
                  <>
                    <p className="flex-1 text-xs text-slate-800 dark:text-slate-100 leading-snug line-clamp-2 break-words">
                      {aiSuggestion}
                    </p>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={handleApplySuggestion}
                        className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium whitespace-nowrap cursor-pointer"
                      >
                        填入
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiSuggestion(null)}
                        aria-label="忽略建议"
                        className="p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-amber-200/50 dark:hover:bg-amber-900/50 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* 底部快捷输入栏 + 弹出功能面板 */}
          <div className="relative shrink-0" ref={plusAreaRef}>
            <AnimatePresence>
              {showPlusMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  data-testid="mini-chat-plus-menu"
                  className="absolute bottom-full left-2 right-2 mb-2 p-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl grid grid-cols-3 gap-1.5 z-30"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowPlusMenu(false);
                      setShowEmojiPicker(true);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Smile className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                    <span className="text-[11px] font-medium whitespace-nowrap">表情包</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPlusMenu(false);
                      setShowEmojiPicker(false);
                      setShowCardShareModal(true);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Music2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                    <span className="text-[11px] font-medium whitespace-nowrap">卡片分享</span>
                  </button>
                  <button
                    type="button"
                    disabled={isGeneratingSuggest}
                    onClick={() => void handleGenerateSuggest()}
                    className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    <span className="text-[11px] font-medium whitespace-nowrap">灵感回复</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {showEmojiPicker && (
                <EmojiPicker
                  compact
                  position="bottom"
                  initialMode="stickers"
                  onSelect={(emojiUrl, emojiId) => void handleSendSticker(emojiUrl, emojiId)}
                  onSelectUnicodeEmoji={handleInsertUnicodeEmoji}
                  onClose={() => setShowEmojiPicker(false)}
                />
              )}
            </AnimatePresence>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="p-2.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-end gap-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  if (showEmojiPicker) {
                    setShowEmojiPicker(false);
                  } else {
                    setShowPlusMenu((prev) => !prev);
                  }
                }}
                data-testid="mini-chat-plus-btn"
                aria-label="展开快捷功能菜单"
                title="表情包 / 卡片分享 / 灵感回复"
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  showPlusMenu || showEmojiPicker
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {showPlusMenu || showEmojiPicker ? (
                  <X className="w-4 h-4" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={activeDraft}
                onChange={(e) => setDraft(activeKey, e.target.value)}
                onCompositionStart={() => {
                  composingRef.current = true;
                }}
                onCompositionEnd={() => {
                  composingRef.current = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !composingRef.current) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="输入消息，Enter 发送…"
                aria-label="快捷消息输入框"
                className={`flex-1 min-h-[36px] max-h-[84px] resize-none px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 ${
                  isInVoiceRoom ? 'text-[16px] sm:text-[13px]' : 'text-[13px]'
                } text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 leading-snug`}
              />
              <button
                type="submit"
                disabled={sending || !activeDraft.trim()}
                aria-label="发送消息"
                className="w-9 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );

  const overlays = (
    <>
      {/* 卡片分享（音乐 / 链接）复用主聊天室弹窗 */}
      <MusicSearchModal
        isOpen={showCardShareModal}
        onClose={() => setShowCardShareModal(false)}
        onSelect={(music) => void handleShareMusicCard(music)}
        onSendLink={handleShareLinkCard}
      />

      {/* 图片预览灯箱 */}
      <ImageLightbox
        images={lightboxState.images}
        initialIndex={0}
        isOpen={lightboxState.isOpen}
        onClose={() => setLightboxState({ isOpen: false, images: [] })}
      />
    </>
  );

  return (
    <>
      <div
        data-unified-ui="true"
        data-mini-chat-dock="true"
        style={
          isInVoiceRoom && isOpen && isKeyboardOpen
            ? { bottom: `${Math.max(12, keyboardHeight + 12)}px` }
            : undefined
        }
        className={`fixed flex flex-col items-end pointer-events-none ${
          isInVoiceRoom
            ? 'bottom-[calc(76px+env(safe-area-inset-bottom,0px))] right-3 sm:right-5 z-[8500]'
            : isOpen
              ? 'bottom-5 right-5 z-[8600]'
              : 'bottom-5 right-5 z-[8300]'
        }`}
      >
        <AnimatePresence mode="wait" initial={false}>
          {isPipActive ? (
            <motion.button
              key="mini-chat-pip-indicator"
              type="button"
              initial={{ opacity: 0, scale: 0.9, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 12 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={handleFocusPipWindow}
              data-testid="mini-chat-pip-indicator"
              aria-label="置顶小窗已打开，点击聚焦"
              className="pointer-events-auto relative h-12 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg hover:shadow-xl transition-all flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <PictureInPicture2 className="w-4 h-4 shrink-0" />
              <span className="text-sm font-semibold whitespace-nowrap">小窗置顶中</span>
              {totalBadge && (
                <span
                  data-testid="mini-chat-unread-badge"
                  className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums leading-none"
                >
                  {totalBadge}
                </span>
              )}
            </motion.button>
          ) : !isOpen ? (
            isInVoiceRoom ? null : (
            <motion.button
              key="mini-chat-bubble"
              type="button"
              initial={{ opacity: 0, scale: 0.9, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 12 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => openDock()}
              data-testid="mini-chat-dock-toggle"
              aria-label={
                conversationData.totalUnread > 0
                  ? `打开快捷消息，当前 ${conversationData.totalUnread} 条未读`
                  : '打开快捷消息'
              }
              className="pointer-events-auto relative h-12 px-4 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <MessageCircle className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="text-sm font-semibold whitespace-nowrap">消息</span>
              {totalBadge && (
                <span
                  data-testid="mini-chat-unread-badge"
                  className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums leading-none"
                >
                  {totalBadge}
                </span>
              )}
            </motion.button>
            )
          ) : (
            <motion.section
              key="mini-chat-panel"
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 16 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-label={activeTarget ? activeConversation?.title || '快捷会话' : '快捷消息列表'}
              data-testid="mini-chat-dock-panel"
              style={
                isInVoiceRoom && isKeyboardOpen
                  ? { height: `min(380px, calc(100dvh - ${Math.max(12, keyboardHeight) + 28}px))` }
                  : undefined
              }
              className={`pointer-events-auto w-[368px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl flex flex-col overflow-hidden ${
                isInVoiceRoom
                  ? 'max-w-[calc(100vw-24px)] h-[min(480px,calc(100dvh-152px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)))]'
                  : 'max-w-[calc(100vw-32px)] h-[500px] max-h-[calc(100vh-48px)]'
              }`}
            >
              {panelInner}
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      {isPipActive && pipWindow?.document?.body ? (
        createPortal(
          <div
            data-unified-ui="true"
            data-mini-chat-pip="true"
            className="w-full h-screen flex flex-col bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 overflow-hidden"
          >
            <section
              role="dialog"
              aria-label={activeTarget ? activeConversation?.title || '快捷会话' : '快捷消息列表'}
              data-testid="mini-chat-dock-panel"
              className="w-full h-full flex flex-col overflow-hidden bg-white dark:bg-slate-900"
            >
              {panelInner}
            </section>
            {overlays}
          </div>,
          pipWindow.document.body
        )
      ) : (
        overlays
      )}
    </>
  );
};

export default MiniChatDock;
