// client/src/components/chat/ChatHome.tsx
import React, { Suspense, useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useResponsive } from '../../hooks/useResponsive';
import DesktopLayout from '../layout/DesktopLayout';
import TabletLayout from '../layout/TabletLayout';
import MobileLayout from '../layout/MobileLayout';
import ChatInput from './ChatInput';
import toast from 'react-hot-toast';
import { notificationService } from '../../services/Notification';
import { nativeChatReplyBridge } from '../../services/nativeChatReplyBridge';
import { isSelfAuthoredMessage } from '../../services/notificationHelpers';
import {
  getCachedRoomPersonas,
  getCachedRoomSpeakerId,
  getEffectiveIdentityFallback,
  setCachedRoomSpeakerId,
  updateIdentitySnapshot,
} from '../../services/identitySnapshot';
import { roomApi, personaApi, authApi, uploadApi, aiApi, type Room, type Persona, type Message, type User } from '../../services/api';
import { syncRoomBannedWordsCache, type PinnedMessageItem } from '../../services/roomApi';
import { socketService } from '../../services/socket';
import { shouldThrottleResync } from '../../services/socketResilience';
import { APP_RESUME_EVENT } from '../../services/authLifecycleService';
import { extractStandaloneMusicUrl } from '../../utils/linkParser';
import AvatarFrame from '../common/AvatarFrame';
import { useQuickSwitchPersona } from '../../hooks/useQuickSwitchPersona';
import type { PatSendPayload } from './PatPanel';
import { buildAiPatPrompt, resolveSafePatActorName } from '../../utils/patActions';
import {
  buildMentionPayload,
  hasExactAtMention,
  type MentionPersonaCandidate,
} from '../../utils/mentionHelper';
import { formatPersonaNameWithNumber, resolvePersonaNumber } from '../../utils/personaNumber';
import { ArrowLeft, Users, MessageCircle, Plus, Search, X, Bot, Clock, Compass, UserPlus, BellRing, Archive, History, RefreshCw, WifiOff, Maximize2 } from 'lucide-react';
import {
  resolveMobileChatWindowSync,
  shouldHideMobileBottomNav,
} from '../../utils/viewportHelpers';
import {
  captureFirstVisibleRowAnchor,
  computePrependCompensatedScrollTop,
  measureAnchorOffsetTop,
  scrollElementToCenterInContainer,
  type ChatScrollMetrics,
  type VisibleRowAnchor,
} from '../../utils/scrollHelpers';
import { useChatScrollAnchor } from '../../hooks/useChatScrollAnchor';
import { buildSpeakerAwareSuggestContext } from '../../utils/replySuggestHelpers';
import type { MusicResult } from './MusicSearchModal';
import {
  serializeCodeBundle,
  type CodeBundleFile,
  type SecurityScanResult,
} from '../../utils/codeSandboxHelpers';
import { ChatOriginProvider } from '../../contexts/ChatOriginContext';
import { musicApi } from '../../services/musicApi';
import { useChatOnboarding } from '../../hooks/useChatOnboarding';
import { useAppData } from '../../contexts/appDataContextShared';
import { useFriend } from '../../contexts/friendContextShared';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { AiRateLimitError, ByokRequiredError } from '../../utils/aiProxyClient';
import { supabase } from '../../lib/supabase';
import { OFFICIAL_WEIMING_PERSONA_ID } from '../../services/friendApi';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { DEFAULT_AVATAR_URL, resolvePersonaAvatar } from '../../constants/assets';
import { groupAiService, type RoomAiMember } from '../../services/groupAiService';
import {
  applyRoomWordFilter,
  areBannedWordListsEqual,
  maskBannedWords,
  normalizeBannedWords,
} from '../../utils/bannedWordFilter';
import {
  createClientMsgId,
  createTempMessageId,
  getMessageClientMsgId,
  reconcileIncomingMessage,
  removeOptimisticMessage,
} from '../../utils/optimisticMessageHelpers';
import {
  prepareAndModerateImage,
  type MediaModerationStatus,
} from '../../services/moderationService';
import { mediaCacheService } from '../../services/mediaCacheService';
import type { LightboxImage } from '../common/ImageLightbox';
import {
  chatArchiveDb,
  archivedToChatMessage,
  CLOUD_RETENTION_MS,
} from '../../services/chatArchiveDb';
import { useRoomArchive } from '../../hooks/useRoomArchive';
import { createLazyWithRetry } from '../../utils/routeLoading';
import {
  LazyAddFriendModal,
  LazyFriendList,
  LazyFriendRequests,
  LazyPrivateChat,
} from '../../routes/lazyPages';

// 与 CreateRoom 内部草稿键保持一致，避免为了读取常量而静态打包整个弹窗
const CREATE_ROOM_DRAFT_KEY = 'create_room';
const CREATE_ROOM_CROP_SCOPE = 'create_room_avatar';

// 按需懒加载重型弹窗、导览与次级面板，大幅压缩 ChatHome 首屏包体并消除隐藏态无效渲染
const LazyJoyride = createLazyWithRetry(() =>
  import('react-joyride').then((m) => ({ default: m.Joyride }))
).Component;
const LazyCreateRoom = createLazyWithRetry(() => import('./CreateRoom')).Component;
const LazyPatPanel = createLazyWithRetry(() => import('./PatPanel')).Component;
const LazyMusicSearchModal = createLazyWithRetry(() => import('./MusicSearchModal')).Component;
const LazyCodeUploadModal = createLazyWithRetry(() => import('./CodeUploadModal')).Component;
const LazyRedPacketDetail = createLazyWithRetry(() =>
  import('../redpacket/RedPacketDetail').then((m) => ({ default: m.RedPacketDetail }))
).Component;
const LazyRedPacketModal = createLazyWithRetry(() =>
  import('../redpacket/RedPacketModal').then((m) => ({ default: m.RedPacketModal }))
).Component;
const LazyPersonaSwitchPanel = createLazyWithRetry(
  () => import('../common/PersonaSwitchPanel')
).Component;
const LazyOnboardingModal = createLazyWithRetry(() =>
  import('../onboarding/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
).Component;
const LazyImageLightbox = createLazyWithRetry(() => import('../common/ImageLightbox')).Component;
const LazyRoomArchiveModal = createLazyWithRetry(() =>
  import('./P2PHistorySyncModal').then((m) => ({ default: m.RoomArchiveModal }))
).Component;

// [ChatHome] 组件模块加载

import {
  getFrameNameFromUrl,
  isGiftMessage,
  isRedPacketMessage,
} from './chatHomeHelpers';

import { ReplyPreviewBar } from './ReplyPreviewBar';

import { MessageList, type MessageListHandle } from './MessageList';
import {
  MAX_IN_MEMORY_MESSAGES,
  TRIM_TARGET_MESSAGES,
  batchReconcileIncomingMessages,
  trimMessagesForMemory,
} from '../../utils/messageVirtualizer';

// ========== 主组件 ==========
const ChatHome = () => {
  // [ChatHome] 主组件渲染
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const isMiniBubbleMode = searchParams.get('mini') === '1';
  const { isMobile, isTablet, isDesktop } = useResponsive();
  const { roomId, targetPersonaId } = useParams();
  
  // 🔥 从全局获取数据（自动轮询）
  const {
    rooms,
    setRooms,
    pendingRooms,
    friends,
    personas: myAccountPersonas,
    userInfo,
    refreshRooms,
    isInitialized,
    isAuthenticated,
    isLoading: appLoading,
    refreshUserInfo,
  } = useAppData();
  
  const {
    unreadCount: friendRequestCount,
    dmUnreadByPersona,
    lastDmByPersona,
  } = useFriend();
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showFriendRequestsModal, setShowFriendRequestsModal] = useState(false);

  const currentRoomIdRef = useRef<string | null>(null);
  const selectedRoomRef = useRef<Room | null>(null);
  const selectedPersonaRef = useRef<Persona | null>(null);
  const initialIdentityFallback = useMemo(
    () =>
      getEffectiveIdentityFallback({
        currentUserId: userInfo?._id ? String(userInfo._id) : null,
        myPersonaIds: (myAccountPersonas || []).map((p) => String(p._id)).filter(Boolean),
      }),
    [userInfo?._id, myAccountPersonas]
  );
  const currentUserIdRef = useRef<string | null>(initialIdentityFallback.currentUserId);
  const myPersonaIdsRef = useRef<Set<string>>(initialIdentityFallback.myPersonaIds);
  const myAccountPersonasRef = useRef<Persona[]>(myAccountPersonas || []);
  const [authChecked, setAuthChecked] = useState(
    Boolean(userInfo || initialIdentityFallback.currentUserId)
  );
  const [user, setUser] = useState<(User & { uid?: string }) | null>(() =>
    userInfo ? { ...userInfo, uid: userInfo._id } : null
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<Persona | null>(null);
  const [roomPersonas, setRoomPersonas] = useState<Persona[]>([]);
  const [showChatWindow, setShowChatWindow] = useState(false);
  const [loading, setLoading] = useState(() => !userInfo);
  const [error, setError] = useState('');
  const [isRoomAdmin, setIsRoomAdmin] = useState(false);
  const [isRoomOwner, setIsRoomOwner] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [showUserList, setShowUserList] = useState(tabParam === 'private' || tabParam === 'ai');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const { getDraft, hasCropResult, clearDraft } = useCropDraft();
  const { openQuickByok } = useByokPrompt();
  const [selectedPrivateChat, setSelectedPrivateChat] = useState<{ id: string; name: string; avatar?: string; number?: number } | null>(null);
  const [showCreateRoom, setShowCreateRoom] = useState<boolean>(() => {
    return Boolean(getDraft<{ isOpen?: boolean }>(CREATE_ROOM_DRAFT_KEY)?.isOpen) || hasCropResult(CREATE_ROOM_CROP_SCOPE);
  });
  const [replyToMessage, setReplyToMessage] = useState<Message | null>(null);
  const [pendingReplyMention, setPendingReplyMention] = useState<{ token: number; name: string } | null>(null);
  const [patPanelTarget, setPatPanelTarget] = useState<{
    id: string;
    name: string;
    userId?: string;
    isAi?: boolean;
    category?: string;
    roleMode?: string;
    aiOrigin?: string | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
  } | null>(null);
  const [roomAiMembers, setRoomAiMembers] = useState<RoomAiMember[]>([]);
  const [roomMemberPersonas, setRoomMemberPersonas] = useState<MentionPersonaCandidate[]>([]);
  const [aiThinkingNames, setAiThinkingNames] = useState<string[]>([]);
  const inFlightAiTriggerKeysRef = useRef<Set<string>>(new Set());
  const lastAiTriggerAtRef = useRef<Map<string, number>>(new Map());
  const triggeredMessageKeysRef = useRef<Set<string>>(new Set());
  const roomAiRateLimitUntilRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    selectedRoomRef.current = selectedRoom;
  }, [selectedRoom]);

  useEffect(() => {
    myAccountPersonasRef.current = myAccountPersonas || [];
  }, [myAccountPersonas]);

  useEffect(() => {
    selectedPersonaRef.current = selectedPersona;
    if (selectedPersona) {
      socketService.cachePersonaSummary(selectedPersona as unknown as Record<string, unknown>);
    }
  }, [selectedPersona]);

  useEffect(() => {
    currentUserIdRef.current =
      user?.uid || user?._id || userInfo?._id || initialIdentityFallback.currentUserId || null;
  }, [user?.uid, user?._id, userInfo?._id, initialIdentityFallback.currentUserId]);

  const myPersonaIdSet = useMemo(() => {
    const fallback = getEffectiveIdentityFallback({
      currentUserId: user?.uid || user?._id || userInfo?._id || null,
      activePersonaId: selectedPersona?._id || null,
      myPersonaIds: [
        ...(myAccountPersonas || []).map((p) => String(p._id)).filter(Boolean),
        ...(roomPersonas || []).map((p) => String(p._id)).filter(Boolean),
      ],
    });
    return fallback.myPersonaIds;
  }, [user?.uid, user?._id, userInfo?._id, myAccountPersonas, roomPersonas, selectedPersona?._id]);

  useEffect(() => {
    myPersonaIdsRef.current = myPersonaIdSet;
  }, [myPersonaIdSet]);
  const [speakerMode, setSpeakerMode] = useState<'character' | 'self'>(() => {
    try {
      return localStorage.getItem('omnige_speaker_mode') === 'self' ? 'self' : 'character';
    } catch {
      return 'character';
    }
  });

  const handleSpeakerModeChange = useCallback((mode: 'character' | 'self') => {
    setSpeakerMode(mode);
    try {
      localStorage.setItem('omnige_speaker_mode', mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  // 🧭 统一 Onboarding + 自适应三端 react-joyride 导览系统
  const uKey = user?._id || user?.uid || userInfo?._id;
  const {
    showOnboardingModal,
    runLobbyTour,
    runRoomTour,
    activeLobbySteps,
    activeRoomSteps,
    lobbyTourSteps,
    roomTourSteps,
    handleOnboardingClose,
    handleOnboardingComplete,
    handleLobbyTourCallback,
    handleRoomTourCallback,
  } = useChatOnboarding({
    isInitialized,
    isAuthenticated,
    loading,
    userInfo,
    uKey,
    roomId,
    selectedRoom,
    showChatWindow,
    isMobile,
    isTablet,
    refreshUserInfo,
    getDraft,
    hasCropResult,
    clearDraft,
  });
  
  // 🆕 局部搜索、置顶、正在输入状态
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [pinnedMessages, setPinnedMessages] = useState<PinnedMessageItem[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, { name: string; timestamp: number }>>({});
  const [chatLightbox, setChatLightbox] = useState<{ isOpen: boolean; images: LightboxImage[] }>({
    isOpen: false,
    images: [],
  });

  // 实时监听当前房间消息更新与群敏感图片策略变更
  useEffect(() => {
    const activeRoomId = selectedRoom?._id;
    if (!activeRoomId || !/^[0-9a-f-]{36}$/i.test(activeRoomId)) return;

    const channel = supabase
      .channel(`room_messages_moderation_${activeRoomId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `room_id=eq.${activeRoomId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row?.id) return;
          const msgId = String(row.id);
          const rawStatus = String(row.moderation_status || 'safe');
          const status: MediaModerationStatus =
            rawStatus === 'pending' ||
            rawStatus === 'warning' ||
            rawStatus === 'blocked' ||
            rawStatus === 'safe'
              ? rawStatus
              : 'safe';
          const isRevoked =
            Boolean(row.is_recalled) ||
            Boolean(row.is_deleted) ||
            (status === 'blocked' && !selectedRoomRef.current?.allowSensitiveImages);
          if (isRevoked) {
            void mediaCacheService.invalidateByTarget(msgId);
            setChatLightbox((prev) => (prev.isOpen ? { isOpen: false, images: [] } : prev));
          }
          setMessages((prev) =>
            prev.map((m) =>
              m._id === msgId
                ? {
                    ...m,
                    isRecalled: row.is_recalled != null ? Boolean(row.is_recalled) : m.isRecalled,
                    content: row.content != null ? String(row.content) : m.content,
                    moderationStatus: status,
                    moderationMeta:
                      row.moderation_meta && typeof row.moderation_meta === 'object'
                        ? (row.moderation_meta as Record<string, unknown>)
                        : m.moderationMeta,
                    metadata:
                      row.metadata && typeof row.metadata === 'object'
                        ? (row.metadata as Record<string, unknown>)
                        : m.metadata,
                  }
                : m
            )
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'rooms',
          filter: `id=eq.${activeRoomId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row) return;
          const hasAllowFlag = typeof row.allow_sensitive_images === 'boolean';
          const hasBannedWords = Array.isArray(row.banned_words);
          if (!hasAllowFlag && !hasBannedWords) return;

          const nextAllow = hasAllowFlag ? Boolean(row.allow_sensitive_images) : undefined;
          const nextBannedWords = hasBannedWords
            ? syncRoomBannedWordsCache(activeRoomId, normalizeBannedWords(row.banned_words))
            : undefined;

          setSelectedRoom((prev) => {
            if (!prev || prev._id !== activeRoomId) return prev;
            const allowChanged = nextAllow !== undefined && prev.allowSensitiveImages !== nextAllow;
            const wordsChanged =
              nextBannedWords !== undefined &&
              !areBannedWordListsEqual(prev.bannedWords, nextBannedWords);
            if (!allowChanged && !wordsChanged) return prev;
            return {
              ...prev,
              ...(nextAllow !== undefined ? { allowSensitiveImages: nextAllow } : {}),
              ...(nextBannedWords !== undefined ? { bannedWords: nextBannedWords } : {}),
            };
          });
          setRooms((prev) =>
            prev.map((r) => {
              if (r._id !== activeRoomId) return r;
              return {
                ...r,
                ...(nextAllow !== undefined ? { allowSensitiveImages: nextAllow } : {}),
                ...(nextBannedWords !== undefined ? { bannedWords: nextBannedWords } : {}),
              };
            })
          );
          if (nextAllow === false) {
            void mediaCacheService.invalidateByRoom(activeRoomId, { onlyRestricted: true });
            setChatLightbox((prev) => (prev.isOpen ? { isOpen: false, images: [] } : prev));
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedRoom?._id, setRooms]);

  // 监听 typingUsers 定时清除过期状态（仅在有人输入时启用定时器，避免空转与重复重建）
  const hasTypingUsers = Object.keys(typingUsers).length > 0;
  useEffect(() => {
    if (!hasTypingUsers) return undefined;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        let changed = false;
        const updated: Record<string, { name: string; timestamp: number }> = {};
        for (const [key, val] of Object.entries(prev)) {
          if (now - val.timestamp > 4000) {
            changed = true;
          } else {
            updated[key] = val;
          }
        }
        return changed ? updated : prev;
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [hasTypingUsers]);

  // 同步当前聊天室的置顶消息列表，并在切换聊天室时重置搜索状态
  useEffect(() => {
    const room = selectedRoomRef.current;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (room) {
        setPinnedMessages(room.pinnedMessages || []);
        setSearchQuery('');
        setShowSearchBar(false);
        setTypingUsers({});
      } else {
        setPinnedMessages([]);
        setTypingUsers({});
      }
    });
    return () => {
      active = false;
    };
  }, [selectedRoom?._id]);

  const handlePinMessage = useCallback(async (messageId: string) => {
    if (!selectedRoom) return;
    try {
      const res = await roomApi.pinMessage(selectedRoom._id, messageId);
      if (res.success) {
        toast.success(res.message);
        setPinnedMessages(res.pinnedMessages || []);
        setSelectedRoom(prev => prev ? { ...prev, pinnedMessages: res.pinnedMessages } : null);
      } else {
        toast.error((res as { error?: string }).error || '置顶失败');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '置顶失败');
    }
  }, [selectedRoom]);

  const handleUnpinMessage = useCallback(async (messageId: string) => {
    if (!selectedRoom) return;
    try {
      const res = await roomApi.unpinMessage(selectedRoom._id, messageId);
      if (res.success) {
        toast.success(res.message);
        setPinnedMessages(res.pinnedMessages || []);
        setSelectedRoom(prev => prev ? { ...prev, pinnedMessages: res.pinnedMessages } : null);
      } else {
        toast.error((res as { error?: string }).error || '取消置顶失败');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '取消置顶失败');
    }
  }, [selectedRoom]);

  // 🎵 音乐搜索弹窗状态
  const [showMusicSearch, setShowMusicSearch] = useState(false);
  // 💻 前端代码上传与沙箱预览弹窗状态
  const [showCodeUpload, setShowCodeUpload] = useState(false);
  
  // 🧧 红包相关状态
  const [showRedPacketModal, setShowRedPacketModal] = useState(false);
  const [selectedRedPacketId, setSelectedRedPacketId] = useState<string | null>(null);
  const [showRedPacketDetail, setShowRedPacketDetail] = useState(false);
  
  // 🧠 AI 建议相关状态
  const [isGeneratingSuggest, setIsGeneratingSuggest] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [oldestMessageDate, setOldestMessageDate] = useState<string | null>(null);
  const [initialLoadEpoch, setInitialLoadEpoch] = useState(0);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messageListRef = useRef<MessageListHandle | null>(null);
  const cachePersistTimerRef = useRef<number | null>(null);
  const pendingCachePayloadRef = useRef<{ roomId: string; messages: Message[] } | null>(null);
  const [messagesContainerEl, setMessagesContainerEl] = useState<HTMLDivElement | null>(null);
  const [messagesContentEl, setMessagesContentEl] = useState<HTMLDivElement | null>(null);
  const handleMessagesContainerRef = useCallback((el: HTMLDivElement | null) => {
    messagesContainerRef.current = el;
    setMessagesContainerEl(el);
  }, []);
  const handleMessagesContentRef = useCallback((el: HTMLDivElement | null) => {
    setMessagesContentEl(el);
  }, []);
  const scrollMetricsHandlerRef = useRef<
    ((container: HTMLDivElement, metrics: ChatScrollMetrics, source: 'scroll' | 'resize' | 'sync') => void) | null
  >(null);

  // 🆕 WhatsApp-style smooth infinite scroll refs and layout effect
  const isPrependingRef = useRef(false);
  const prevScrollHeightRef = useRef(0);
  const prevScrollTopRef = useRef(0);
  const prependAnchorRef = useRef<VisibleRowAnchor | null>(null);
  const messagesRef = useRef<Message[]>(messages);
  const initialScrollSettledRef = useRef(false);

  useLayoutEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // 🆕 群历史归档 & P2P 补位状态
  const {
    showArchiveModal,
    setShowArchiveModal,
    localArchiveStats,
    setLocalArchiveStats,
    p2pPeers,
    p2pSessions,
    isRequestingBackfill,
    handleRequestMissingRange,
  } = useRoomArchive({
    roomId: selectedRoom?._id,
    roomName: selectedRoom?.name,
    userId: user?.uid || user?._id,
    currentRoomIdRef,
    messagesContainerRef,
    isPrependingRef,
    prevScrollHeightRef,
    prevScrollTopRef,
    setMessages,
    setOldestMessageDate,
  });

  const scrollConversationKey = selectedRoom?._id ? `room:${selectedRoom._id}` : null;
  const lastRoomMessageId = messages.length > 0 ? messages[messages.length - 1]._id : '';
  const handleAnchorMetricsUpdate = useCallback(
    (container: HTMLDivElement, metrics: ChatScrollMetrics, source: 'scroll' | 'resize' | 'sync') => {
      scrollMetricsHandlerRef.current?.(container, metrics, source);
    },
    []
  );
  const {
    showScrollBottomBtn,
    isAtBottomRef,
    getAnchor: getSavedRoomScrollAnchor,
    saveAnchor: saveRoomScrollAnchor,
    recomputeScrollState: recomputeRoomScrollState,
    scrollToBottom: scrollRoomToBottom,
    markPinnedBottom: markRoomPinnedBottom,
  } = useChatScrollAnchor({
    conversationKey: scrollConversationKey,
    containerEl: messagesContainerEl,
    contentEl: messagesContentEl,
    contentVersion: `${messages.length}:${lastRoomMessageId}:${initialLoadEpoch}`,
    hasContent: messages.length > 0,
    onMetricsUpdate: handleAnchorMetricsUpdate,
    suspendResizeReconcileRef: isPrependingRef,
  });

  // 防抖写入 localStorage 消息缓存，避免高并发消息突发期主线程频繁 JSON 序列化
  const flushCachedMessages = useCallback(() => {
    if (cachePersistTimerRef.current !== null) {
      window.clearTimeout(cachePersistTimerRef.current);
      cachePersistTimerRef.current = null;
    }
    const payload = pendingCachePayloadRef.current;
    pendingCachePayloadRef.current = null;
    if (!payload) return;
    try {
      localStorage.setItem(
        `cached_messages_${payload.roomId}`,
        JSON.stringify(payload.messages.slice(-40))
      );
    } catch {
      // ignore cache failure
    }
  }, []);

  const scheduleCacheMessages = useCallback(
    (targetRoomId: string, list: Message[]) => {
      pendingCachePayloadRef.current = { roomId: targetRoomId, messages: list };
      if (cachePersistTimerRef.current !== null) return;
      cachePersistTimerRef.current = window.setTimeout(() => {
        flushCachedMessages();
      }, 800);
    },
    [flushCachedMessages]
  );

  useEffect(() => {
    return () => {
      flushCachedMessages();
    };
  }, [flushCachedMessages, selectedRoom?._id]);

  // 顶层稳定引用过滤结果与灯箱回调，确保 React.memo(MessageList) 不被无关状态重渲染击穿
  const filteredMessages = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return messages;
    const q = trimmed.toLowerCase();
    return messages.filter(
      (msg) => msg.content && typeof msg.content === 'string' && msg.content.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const handleOpenImageLightbox = useCallback((url: string, alt?: string) => {
    setChatLightbox({ isOpen: true, images: [{ url, alt }] });
  }, []);

  const handleInitialScrollSettled = useCallback(() => {
    initialScrollSettledRef.current = true;
    saveRoomScrollAnchor();
    recomputeRoomScrollState(undefined, 'sync');
  }, [saveRoomScrollAnchor, recomputeRoomScrollState]);

  const handleMessageListMetricsChange = useCallback(() => {
    recomputeRoomScrollState(undefined, 'sync');
  }, [recomputeRoomScrollState]);

  React.useLayoutEffect(() => {
    if (!isPrependingRef.current) return;
    const container = messagesContainerRef.current;
    const anchor = prependAnchorRef.current;
    prependAnchorRef.current = null;
    if (container && container.isConnected) {
      const anchorNextOffsetTop = anchor
        ? measureAnchorOffsetTop(container, anchor.messageId)
        : null;
      const targetScrollTop = computePrependCompensatedScrollTop({
        prevScrollHeight: prevScrollHeightRef.current,
        prevScrollTop: prevScrollTopRef.current,
        nextScrollHeight: container.scrollHeight,
        nextClientHeight: container.clientHeight,
        currentScrollTop: container.scrollTop,
        anchorPrevOffsetTop: anchor?.offsetTop ?? null,
        anchorNextOffsetTop,
      });
      if (Math.abs(container.scrollTop - targetScrollTop) >= 0.5) {
        container.scrollTop = targetScrollTop;
      }
      isPrependingRef.current = false;
      messageListRef.current?.syncViewport();
      saveRoomScrollAnchor(container);
      recomputeRoomScrollState(container, 'sync');
    } else {
      isPrependingRef.current = false;
    }
  }, [messages, saveRoomScrollAnchor, recomputeRoomScrollState]);

  // 🆕 未读消息与回到最底部导航状态
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(null);
  const [initialUnreadCount, setInitialUnreadCount] = useState<number>(0);
  
  const [showPersonaQuickSwitch, setShowPersonaQuickSwitch] = useState(false);
  const [availablePersonas, setAvailablePersonas] = useState<Persona[]>([]);
  const personaSwitchPanelRef = useRef<HTMLDivElement>(null);

  // 🆕 跳转到上次阅读位置（兼容虚拟滚动窗口外消息定位）
  const handleJumpToLastRead = useCallback(() => {
    if (!lastSeenAt || messages.length === 0) return;
    const lastSeenMs = Date.parse(lastSeenAt);
    const firstUnread = Number.isFinite(lastSeenMs)
      ? messages.find((m) => Date.parse(m.createdAt) > lastSeenMs)
      : undefined;
    const targetMsg = firstUnread || messages[0];
    if (!targetMsg) return;

    const jumpedViaList = messageListRef.current?.scrollToMessage(targetMsg._id, {
      behavior: 'smooth',
      highlightClasses: [],
    });
    if (jumpedViaList) {
      if (firstUnread) {
        setTimeout(() => {
          setInitialUnreadCount(0);
          setLastSeenAt(null);
        }, 4000);
      }
      return;
    }

    const element = document.getElementById(`msg-${targetMsg._id}`);
    if (element && scrollElementToCenterInContainer(messagesContainerRef.current, element, 'smooth')) {
      if (firstUnread) {
        setTimeout(() => {
          setInitialUnreadCount(0);
          setLastSeenAt(null);
        }, 4000);
      }
    } else if (firstUnread) {
      toast.error('未找到消息位置');
    }
  }, [messages, lastSeenAt]);

  // 🆕 回到最底部（优先委托虚拟列表执行预跳+贴底稳定窗，确保跨未测高行不中断不回弹）
  const handleScrollToBottom = useCallback(() => {
    markRoomPinnedBottom();
    if (messageListRef.current) {
      messageListRef.current.scrollToBottom('smooth');
      return;
    }
    scrollRoomToBottom('smooth');
  }, [markRoomPinnedBottom, scrollRoomToBottom]);

  // ========== 🧠 生成灵感回复 ==========
  const handleGenerateSuggest = useCallback(async () => {
    if (!selectedRoom || isGeneratingSuggest) {
      if (!selectedRoom) toast.error('请先选择一个聊天室');
      return;
    }

    const runSuggest = async () => {
      setIsGeneratingSuggest(true);
      try {
        const styleProfile = buildSpeakerAwareSuggestContext({
          messages,
          speakerMode,
          currentUserId: user?._id || user?.uid,
          currentUserName: user?.displayName || user?.username,
          selectedPersona,
        });

        const recentMessages: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }> =
          styleProfile.transcript.map((entry) => ({
            role: entry.isOwnIdentity ? ('user' as const) : ('other' as const),
            content: entry.text,
            personaName: entry.speakerLabel,
          }));

        const result = await aiApi.getSuggest(
          selectedRoom._id,
          recentMessages,
          styleProfile
        );

        if (result.success && result.suggestion) {
          setAiSuggestion(result.suggestion);
          toast.success('灵感回复已生成，点击"使用"填入输入框', { duration: 3000 });
          setTimeout(() => {
            setAiSuggestion(null);
          }, 8000);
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
        console.error('生成灵感回复失败:', err);
        toast.error(err instanceof Error ? err.message : '生成灵感回复失败，请稍后再试');
      } finally {
        setIsGeneratingSuggest(false);
      }
    };

    await runSuggest();
  }, [selectedRoom, messages, speakerMode, user, selectedPersona, isGeneratingSuggest, openQuickByok]);

  const handleClearSuggestion = useCallback(() => {
    setAiSuggestion(null);
  }, []);

  const saveRoomSpeakerPersona = useCallback((targetRoomId: string, personaId: string) => {
    setCachedRoomSpeakerId(targetRoomId, personaId, currentUserIdRef.current);
    const matched = roomPersonas.find((p) => p._id === personaId);
    nativeChatReplyBridge.syncRoomSpeakerPersona(
      targetRoomId,
      personaId,
      matched ? formatPersonaNameWithNumber(matched) : undefined
    );
  }, [roomPersonas]);

  const loadRoomPersonas = useCallback(async () => {
    const targetRoomId = selectedRoom?._id;
    if (!targetRoomId) {
      setRoomPersonas([]);
      setAvailablePersonas([]);
      setSelectedPersona(null);
      return;
    }

    const uid = currentUserIdRef.current;
    const storedRoomPid = getCachedRoomSpeakerId(targetRoomId, uid);
    const cachedJoined = getCachedRoomPersonas(targetRoomId, uid);
    const fallbackSeed =
      cachedJoined.length > 0
        ? cachedJoined
        : storedRoomPid
        ? myAccountPersonasRef.current.filter((p) => p._id === storedRoomPid)
        : [];

    if (fallbackSeed.length > 0) {
      setRoomPersonas(fallbackSeed);
      setAvailablePersonas(fallbackSeed);
      const currentObj = selectedPersonaRef.current;
      const instantPick =
        (currentObj && fallbackSeed.find((p) => p._id === currentObj._id)) ||
        (storedRoomPid && fallbackSeed.find((p) => p._id === storedRoomPid)) ||
        fallbackSeed[0];
      setSelectedPersona(instantPick);
    }

    try {
      const joined = await roomApi.getMyRoomJoinedPersonas(targetRoomId);
      if (selectedRoomRef.current?._id !== targetRoomId) return;

      setRoomPersonas(joined);
      setAvailablePersonas(joined);

      if (joined.length === 0) {
        setSelectedPersona(null);
        if (uid) {
          updateIdentitySnapshot(uid, {
            roomId: targetRoomId,
            roomJoinedPersonas: [],
            roomSpeakerPersonaId: null,
          });
        }
        return;
      }

      const latestStoredRoomPid = getCachedRoomSpeakerId(targetRoomId, uid);
      const currentPersonaObj = selectedPersonaRef.current;
      const preferredPersona =
        (currentPersonaObj && joined.find((p) => p._id === currentPersonaObj._id)) ||
        (latestStoredRoomPid && joined.find((p) => p._id === latestStoredRoomPid)) ||
        joined[0];
      setSelectedPersona(preferredPersona);

      if (uid) {
        updateIdentitySnapshot(uid, {
          roomId: targetRoomId,
          roomJoinedPersonas: joined,
          roomSpeakerPersonaId: preferredPersona?._id || null,
        });
      }
    } catch (error) {
      console.error('加载群内已加入角色失败:', error);
      if (fallbackSeed.length === 0) {
        setRoomPersonas([]);
        setAvailablePersonas([]);
        setSelectedPersona(null);
      }
    }
  }, [selectedRoom?._id]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (personaSwitchPanelRef.current && !personaSwitchPanelRef.current.contains(e.target as Node)) {
        setShowPersonaQuickSwitch(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleQuickSwitchPersona = useCallback(async (persona: Persona) => {
    if (!selectedRoom) return;

    const isJoinedInRoom = roomPersonas.some((p) => p._id === persona._id);
    if (!isJoinedInRoom) {
      toast.error('该角色尚未加入当前群聊，请先申请入群');
      return;
    }

    if (selectedPersona?._id === persona._id) {
      setShowPersonaQuickSwitch(false);
      return;
    }

    setSelectedPersona(persona);
    saveRoomSpeakerPersona(selectedRoom._id, persona._id);

    if (user) {
      socketService.switchPersona(user.uid || user._id, persona._id);
    }

    toast.success(`群内发言已切换至 ${persona.displayName || persona.name}`, { icon: '🎭', duration: 2000 });
    setShowPersonaQuickSwitch(false);
  }, [selectedRoom, roomPersonas, selectedPersona, user, saveRoomSpeakerPersona]);

  useQuickSwitchPersona({
    enabled: selectedRoom !== null && availablePersonas.length > 1,
    personas: availablePersonas,
    currentPersona: selectedPersona,
    onSwitch: handleQuickSwitchPersona,
    shortcutKey: 'Tab'
  });

  const handleMessagesChange = useCallback((newMessages: Message[]) => {
    setMessages(newMessages);
  }, []);

  const handleRecall = useCallback(async (message: Message) => {
    const diffMinutes = (Date.now() - new Date(message.createdAt).getTime()) / 1000 / 60;
    if (diffMinutes > 5) {
      toast.error('只能撤回5分钟内的消息');
      return;
    }
    
    try {
      await roomApi.recallMessage(message._id);
      toast.success('消息已撤回');
      
      setMessages(prev => prev.map(msg => 
        msg._id === message._id 
          ? { 
              ...msg, 
              content: `${msg.personaId?.displayName || msg.personaId?.name || '用户'} 撤回了一条消息`, 
              isRecalled: true 
            }
          : msg
      ));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : '撤回失败');
    }
  }, []);

  const handleDeleteSelf = useCallback(async (message: Message) => {
    try {
      await roomApi.deleteMessage(message._id);
      toast.success('消息已删除（仅自己不可见）');
      setMessages(prev => prev.filter(m => m._id !== message._id));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : '删除失败');
    }
  }, []);

  const handleJumpToMessage = useCallback((targetMsgId: string) => {
    if (!targetMsgId) return;
    if (messageListRef.current?.scrollToMessage(targetMsgId, { behavior: 'smooth' })) {
      return;
    }
    const el = document.getElementById(`msg-${targetMsgId}`);
    if (!el) {
      toast('原消息不在当前已加载范围内，可上滑加载更多历史记录', { duration: 2200 });
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-blue-400/70', 'rounded-2xl', 'bg-blue-50/40', 'dark:bg-blue-900/20', 'transition-colors');
    window.setTimeout(() => {
      el.classList.remove('ring-2', 'ring-blue-400/70', 'rounded-2xl', 'bg-blue-50/40', 'dark:bg-blue-900/20');
    }, 1400);
  }, []);

  const handleJumpToPinnedMessage = useCallback(() => {
    const pm = pinnedMessages[pinnedMessages.length - 1];
    if (!pm) return;
    const jumped = messageListRef.current?.scrollToMessage(pm.messageId, {
      behavior: 'smooth',
      highlightClasses: ['ring-2', 'ring-amber-400', 'ring-offset-2'],
      highlightDurationMs: 2000,
    });
    if (jumped) return;
    const element = document.getElementById(`msg-${pm.messageId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      element.classList.add('ring-2', 'ring-amber-400', 'ring-offset-2');
      setTimeout(() => element.classList.remove('ring-2', 'ring-amber-400', 'ring-offset-2'), 2000);
    } else {
      toast.error('置顶消息太久远，无法在当前加载的记录中定位');
    }
  }, [pinnedMessages]);

  const handleOpenPat = useCallback(
    (target: {
      id: string;
      name: string;
      userId?: string;
      isAi?: boolean;
      category?: string;
      roleMode?: string;
      aiOrigin?: string | null;
      instanceNumber?: number | null;
      sameNameNumber?: number | null;
    }) => {
      if (!selectedRoom) return;
      const matchedAi = roomAiMembers.find((member) => {
        const aiId = member.aiPersona._id;
        const linkedId = member.aiPersona.linkedPersonaId || '';
        const aiName = (member.aiPersona.name || '').trim().toLowerCase();
        return (
          (target.id && (target.id === aiId || (linkedId && target.id === linkedId))) ||
          (target.isAi && aiName && aiName === target.name.trim().toLowerCase())
        );
      });
      if (matchedAi) {
        setPatPanelTarget({
          ...target,
          id: matchedAi.aiPersona._id,
          name: matchedAi.aiPersona.name,
          isAi: true,
          category: 'ai',
          aiOrigin: matchedAi.aiPersona.aiOrigin,
          instanceNumber:
            matchedAi.aiPersona.aiOrigin === 'public'
              ? matchedAi.aiPersona.instanceNumber ?? null
              : null,
          sameNameNumber: null,
        });
      } else {
        setPatPanelTarget(target);
      }
    },
    [selectedRoom, roomAiMembers]
  );

  const handleReply = useCallback((message: Message) => {
    setReplyToMessage(message);
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    const isAiMsg = Boolean(message.metadata?.isAiReply || message.aiPersonaId || pObj?.isAi);
    const rawName = (
      pObj?.displayName ||
      pObj?.name ||
      (message.metadata?.aiPersonaName as string) ||
      ''
    ).trim();
    if (rawName) {
      const formattedTarget = formatPersonaNameWithNumber({
        name: pObj?.name || (message.metadata?.aiPersonaName as string) || rawName,
        displayName: pObj?.displayName || (message.metadata?.aiPersonaName as string) || rawName,
        category: isAiMsg ? 'ai' : pObj?.category ?? (message.metadata?.personaCategory as string | undefined),
        roleMode: pObj?.roleMode ?? (message.metadata?.personaRoleMode as string | undefined),
        aiOrigin: pObj?.aiOrigin ?? (message.metadata?.personaAiOrigin as string | null | undefined),
        isAi: isAiMsg,
        instanceNumber: pObj?.instanceNumber ?? (message.metadata?.personaInstanceNumber as number | null | undefined),
        sameNameNumber: pObj?.sameNameNumber,
      });
      setPendingReplyMention({ token: Date.now() + Math.random(), name: formattedTarget });
    }
  }, []);

  const handleCancelReply = useCallback(() => {
    setReplyToMessage(null);
  }, []);

  const triggerAiMemberSafelyRef = useRef<
    (params: {
      member: RoomAiMember;
      callerDisplayName: string;
      callerSpeakerMode: 'character' | 'self';
      userMessageText: string;
      reasonLabel: string;
      cooldownMs?: number;
      replyToMessage?: Message | null;
      triggerMessage?: Message | null;
    }) => Promise<'ok' | 'byok_required' | 'rate_limited' | 'error' | 'skipped'>
  >(async () => 'skipped');

  const triggerAiMemberSafely = useCallback(
    async (params: {
      member: RoomAiMember;
      callerDisplayName: string;
      callerSpeakerMode: 'character' | 'self';
      userMessageText: string;
      reasonLabel: string;
      cooldownMs?: number;
      replyToMessage?: Message | null;
      triggerMessage?: Message | null;
    }): Promise<'ok' | 'byok_required' | 'rate_limited' | 'error' | 'skipped'> => {
      if (!selectedRoom) return 'skipped';
      const {
        member,
        callerDisplayName,
        callerSpeakerMode,
        userMessageText,
        reasonLabel,
        cooldownMs = 4500,
        replyToMessage: quotedMsg,
        triggerMessage,
      } = params;
      const roomId = selectedRoom._id;
      const guardKey = `${roomId}:${member.aiPersona._id}`;
      const msgDedupKey = triggerMessage?._id ? `${guardKey}:${triggerMessage._id}` : null;
      const now = Date.now();
      const rateLimitUntil = roomAiRateLimitUntilRef.current.get(roomId) || 0;
      if (now < rateLimitUntil) {
        const remainSec = Math.max(1, Math.ceil((rateLimitUntil - now) / 1000));
        toast(`AI 当前处于限流冷却中，请约 ${remainSec} 秒后再试`, { icon: '⏳' });
        return 'rate_limited';
      }
      if (msgDedupKey && triggeredMessageKeysRef.current.has(msgDedupKey)) {
        return 'skipped';
      }
      const lastAt = lastAiTriggerAtRef.current.get(guardKey) || 0;
      if (inFlightAiTriggerKeysRef.current.has(guardKey) || now - lastAt < cooldownMs) {
        return 'skipped';
      }

      if (msgDedupKey) {
        triggeredMessageKeysRef.current.add(msgDedupKey);
        if (triggeredMessageKeysRef.current.size > 200) {
          const oldest = triggeredMessageKeysRef.current.values().next().value;
          if (oldest) triggeredMessageKeysRef.current.delete(oldest);
        }
      }
      inFlightAiTriggerKeysRef.current.add(guardKey);
      lastAiTriggerAtRef.current.set(guardKey, now);
      setAiThinkingNames((prev) => Array.from(new Set([...prev, member.aiPersona.name])));
      try {
        const aiReplies = await groupAiService.triggerGroupAiReply({
          roomId: selectedRoom._id,
          roomName: selectedRoom.name,
          aiPersona: member.aiPersona,
          callerName: callerDisplayName,
          callerSpeakerMode,
          userMessageText,
          activePersonaName: selectedPersona?.displayName || selectedPersona?.name,
          replyToMessage: quotedMsg,
          triggerMessage,
          onSegmentSent: (segMsg) => {
            setMessages((prev) => (prev.some((m) => m._id === segMsg._id) ? prev : [...prev, segMsg]));
          },
        });
        if (Array.isArray(aiReplies) && aiReplies.length > 0) {
          setMessages((prev) => {
            const existing = new Set(prev.map((m) => m._id));
            const next = aiReplies.filter((m) => !existing.has(m._id));
            return next.length > 0 ? [...prev, ...next] : prev;
          });
        }
        return 'ok';
      } catch (aiErr: unknown) {
        if (aiErr instanceof ByokRequiredError) {
          openQuickByok({
            reason: `${reasonLabel} @${member.aiPersona.name} 需要先配置个人 AI API Key（仅消耗个人额度）`,
            onSuccess: () => {
              inFlightAiTriggerKeysRef.current.delete(guardKey);
              lastAiTriggerAtRef.current.delete(guardKey);
              roomAiRateLimitUntilRef.current.delete(roomId);
              if (msgDedupKey) triggeredMessageKeysRef.current.delete(msgDedupKey);
              void triggerAiMemberSafelyRef.current(params);
            },
          });
          return 'byok_required';
        }
        if (aiErr instanceof AiRateLimitError) {
          const cooldownDuration = Math.min(Math.max(aiErr.retryAfterMs ?? 12_000, 8_000), 30_000);
          roomAiRateLimitUntilRef.current.set(roomId, Date.now() + cooldownDuration);
          console.warn('群聊 AI 共演触发限流（已脱敏）:', {
            keySource: aiErr.keySource,
            keyField: aiErr.keyField,
            keyHint: aiErr.keyHint || null,
            model: aiErr.model || null,
            projectNumber: aiErr.projectNumber,
            quotaKind: aiErr.quotaKind,
            quotaId: aiErr.quotaId,
            quotaMetric: aiErr.quotaMetric,
            quotaValue: aiErr.quotaValue,
            retryAfterMs: aiErr.retryAfterMs,
            fallbackAttemptsCount: aiErr.fallbackAttempts?.length ?? 0,
            roomCooldownMs: cooldownDuration,
          });
          toast.error(aiErr.message, { duration: 6500 });
          return 'rate_limited';
        }
        console.error('群聊 AI 共演回复失败:', aiErr);
        toast.error(aiErr instanceof Error ? aiErr.message : `${member.aiPersona.name} 暂时无法回应`);
        return 'error';
      } finally {
        inFlightAiTriggerKeysRef.current.delete(guardKey);
        setAiThinkingNames((prev) => prev.filter((n) => n !== member.aiPersona.name));
      }
    },
    [selectedRoom, selectedPersona, openQuickByok]
  );

  useEffect(() => {
    triggerAiMemberSafelyRef.current = triggerAiMemberSafely;
  }, [triggerAiMemberSafely]);

  const handleSendPat = useCallback(
    async (payload: PatSendPayload) => {
      if (!selectedRoom || !user) {
        toast.error('请先选择聊天室');
        return;
      }
      const effectiveMode: 'character' | 'self' = speakerMode;
      const joinedSpeakerPersona = selectedPersona?._id
        ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
        : null;
      const pid = joinedSpeakerPersona ? joinedSpeakerPersona._id : null;
      const actorDisplayName = resolveSafePatActorName({
        explicitActorName: selectedPersona
          ? formatPersonaNameWithNumber(selectedPersona)
          : payload.actorName,
        blockedAccountNames: [user?.username, user?.email],
        fallback: '群成员',
      });

      const activeBannedWords = selectedRoom.bannedWords;
      const patText =
        Array.isArray(activeBannedWords) && activeBannedWords.length > 0
          ? maskBannedWords(payload.renderedText, activeBannedWords).masked
          : payload.renderedText;

      const actorNum = effectiveMode === 'character' ? resolvePersonaNumber(selectedPersona) : null;
      const patData = {
        actionId: payload.action.id,
        icon: payload.action.icon,
        name: payload.action.name,
        pattern: payload.action.pattern,
        actorName: actorDisplayName,
        actorPersonaId: pid,
        actorNumber: actorNum,
        actorCategory: effectiveMode === 'character' ? selectedPersona?.category ?? null : null,
        targetPersonaId: payload.targetPersonaId,
        targetPersonaName: payload.targetPersonaName,
        targetNumber: payload.targetInstanceNumber ?? null,
        targetCategory: payload.targetIsAi ? 'ai' : payload.targetCategory ?? null,
        targetUserId: payload.targetUserId,
        targetIsAi: Boolean(payload.targetIsAi),
      };

      const { message } = await roomApi.sendMessageWithReply(selectedRoom._id, patText, pid, {
        isPat: true,
        patData,
        speakMode: effectiveMode,
        mentions: [
          {
            ...(payload.targetUserId ? { userId: payload.targetUserId } : {}),
            ...(payload.targetPersonaId ? { personaId: payload.targetPersonaId } : {}),
            name: payload.targetPersonaName,
            ...(payload.targetIsAi ? { isAi: true } : {}),
          },
        ],
        metadata: {
          speakerMode: effectiveMode,
          patData,
          ...(selectedPersona
            ? {
                personaName: selectedPersona.name,
                personaDisplayName: selectedPersona.displayName || selectedPersona.name,
                personaAvatar: selectedPersona.avatar,
                personaCategory: selectedPersona.category,
                personaRoleMode: selectedPersona.roleMode,
                personaAiOrigin: selectedPersona.aiOrigin ?? null,
                personaInstanceNumber: resolvePersonaNumber(selectedPersona),
                personaAvatarFrame:
                  selectedPersona.avatarFrame || selectedPersona.equipped?.avatarFrame || null,
              }
            : {}),
        },
      });

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => {
        const next = prev.some((m) => m._id === message._id) ? prev : [...prev, message];
        scheduleCacheMessages(selectedRoom._id, next);
        return next;
      });

      // 若拍的是群内 AI 角色，防抖/防重复触发 AI 回应
      if (roomAiMembers.length > 0) {
        const matchedAi = roomAiMembers.find((member) => {
          const aiId = member.aiPersona._id;
          const linkedId = member.aiPersona.linkedPersonaId || '';
          const aiName = (member.aiPersona.name || '').trim().toLowerCase();
          return (
            (payload.targetPersonaId &&
              (payload.targetPersonaId === aiId ||
                (linkedId && payload.targetPersonaId === linkedId))) ||
            (payload.targetIsAi && aiName && payload.targetPersonaName.trim().toLowerCase().startsWith(aiName))
          );
        });
        if (matchedAi) {
          const targetFormattedAiName = formatPersonaNameWithNumber({
            name: matchedAi.aiPersona.name,
            category: 'ai',
            aiOrigin: matchedAi.aiPersona.aiOrigin,
            isAi: true,
            instanceNumber: matchedAi.aiPersona.instanceNumber,
          });
          void triggerAiMemberSafely({
            member: matchedAi,
            callerDisplayName: actorDisplayName,
            callerSpeakerMode: effectiveMode,
            userMessageText: buildAiPatPrompt({
              actorName: actorDisplayName,
              targetName: targetFormattedAiName,
              patText,
            }),
            reasonLabel: '拍一拍召唤',
            cooldownMs: 4500,
          });
        }
      }
    },
    [selectedRoom, user, speakerMode, selectedPersona, roomPersonas, roomAiMembers, triggerAiMemberSafely, scheduleCacheMessages]
  );

  const handleSwitchRoomPersona = useCallback(async (persona: Persona) => {
    if (!selectedRoom) return;
    const isJoinedInRoom = roomPersonas.some((p) => p._id === persona._id);
    if (!isJoinedInRoom) {
      toast.error('该角色尚未加入当前群聊，请先申请入群');
      return;
    }
    setSelectedPersona(persona);
    saveRoomSpeakerPersona(selectedRoom._id, persona._id);
    if (user) {
      socketService.switchPersona(user.uid || user._id, persona._id);
    }
    toast.success(`群内发言已切换至 ${persona.displayName || persona.name}`);
  }, [selectedRoom, roomPersonas, user, saveRoomSpeakerPersona]);

  // ========== 🎨 发送消息 ==========
  const handleSendMessage = useCallback(async (
    content: string, 
    isAction = false, 
    personaId?: string,
    isEmoji = false,
    _emojiId?: string,
    msgSpeakerMode?: 'character' | 'self',
    forcePlainLink = false
  ) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    if (!isEmoji && !content.trim()) return;
    const effectiveMode: 'character' | 'self' = msgSpeakerMode || speakerMode;
    const candidatePid = personaId || selectedPersona?._id || null;
    const joinedSpeakerPersona = candidatePid
      ? roomPersonas.find((p) => p._id === candidatePid) || null
      : null;

    if (effectiveMode === 'character') {
      if (!joinedSpeakerPersona) {
        toast.error('当前角色尚未加入本群，请先申请角色入群后再发言');
        return;
      }
    }
    const pid = joinedSpeakerPersona ? joinedSpeakerPersona._id : null;
    let messageContent: string;
    if (isEmoji) {
      messageContent = '[表情]';
    } else if (isAction) {
      messageContent = `/me ${content}`;
    } else {
      messageContent = content;
    }

    // 群敏感词发送前拦截替换（全员生效，含群主/管理员，等长 * 替换）
    let locallyMaskedByBannedWords = false;
    const activeBannedWords = selectedRoom?.bannedWords;
    if (!isEmoji && Array.isArray(activeBannedWords) && activeBannedWords.length > 0) {
      const maskResult = maskBannedWords(messageContent, activeBannedWords);
      if (maskResult.hitCount > 0) {
        messageContent = maskResult.masked;
        locallyMaskedByBannedWords = true;
        toast('部分内容命中本群敏感词，已自动替换为 *', { duration: 2200 });
      }
    }

    const standaloneMusicUrl =
      !isEmoji && !isAction && !forcePlainLink ? extractStandaloneMusicUrl(content) : null;

    const currentReplyMsg = replyToMessage;
    const currentReplyId = currentReplyMsg?._id;
    setReplyToMessage(null);

    const replyTargetPersonaObj =
      currentReplyMsg && typeof currentReplyMsg.personaId === 'object' && currentReplyMsg.personaId !== null
        ? currentReplyMsg.personaId
        : null;
    const replyTargetIsAi = Boolean(
      currentReplyMsg &&
        (currentReplyMsg.metadata?.isAiReply ||
          currentReplyMsg.aiPersonaId ||
          replyTargetPersonaObj?.isAi)
    );
    const rawReplyTargetName =
      replyTargetPersonaObj?.displayName ||
      replyTargetPersonaObj?.name ||
      (currentReplyMsg?.metadata?.aiPersonaName as string) ||
      '';
    const replyTargetName = rawReplyTargetName
      ? formatPersonaNameWithNumber({
          name: replyTargetPersonaObj?.name || (currentReplyMsg?.metadata?.aiPersonaName as string) || rawReplyTargetName,
          displayName: replyTargetPersonaObj?.displayName || (currentReplyMsg?.metadata?.aiPersonaName as string) || rawReplyTargetName,
          category: replyTargetIsAi
            ? 'ai'
            : replyTargetPersonaObj?.category ?? (currentReplyMsg?.metadata?.personaCategory as string | undefined),
          roleMode: replyTargetPersonaObj?.roleMode ?? (currentReplyMsg?.metadata?.personaRoleMode as string | undefined),
          aiOrigin: replyTargetPersonaObj?.aiOrigin ?? (currentReplyMsg?.metadata?.personaAiOrigin as string | null | undefined),
          isAi: replyTargetIsAi,
          instanceNumber:
            replyTargetPersonaObj?.instanceNumber ??
            (currentReplyMsg?.metadata?.personaInstanceNumber as number | null | undefined),
          sameNameNumber: replyTargetPersonaObj?.sameNameNumber,
        })
      : '';
    const replyTargetUserId =
      currentReplyMsg && typeof currentReplyMsg.userId === 'object'
        ? currentReplyMsg.userId?._id
        : undefined;
    const replyTargetPersonaId =
      (replyTargetIsAi
        ? currentReplyMsg?.aiPersonaId || (currentReplyMsg?.metadata?.aiPersonaId as string | undefined)
        : undefined) || replyTargetPersonaObj?._id;

    const replyPreviewPayload = currentReplyMsg
      ? {
          _id: currentReplyMsg._id,
          content: currentReplyMsg.content,
          isRecalled: Boolean(currentReplyMsg.isRecalled),
          isDeleted: Boolean(currentReplyMsg.isDeleted),
          isAudio: Boolean(currentReplyMsg.isAudio),
          isEmoji: Boolean(currentReplyMsg.isEmoji),
          emojiUrl: currentReplyMsg.emojiUrl,
          senderName: replyTargetName || undefined,
          type: currentReplyMsg.type,
          moderationStatus: currentReplyMsg.moderationStatus,
          metadata: currentReplyMsg.metadata as Record<string, unknown> | undefined,
        }
      : null;

    const mentionCandidates: MentionPersonaCandidate[] = [
      ...roomAiMembers.map((m) => ({
        personaId: m.aiPersona._id,
        linkedPersonaId: m.aiPersona.linkedPersonaId || null,
        name: formatPersonaNameWithNumber({
          name: m.aiPersona.name,
          category: 'ai',
          aiOrigin: m.aiPersona.aiOrigin,
          isAi: true,
          instanceNumber: m.aiPersona.instanceNumber,
        }),
        displayName: m.aiPersona.name,
        isAi: true,
        category: 'ai',
        aiOrigin: m.aiPersona.aiOrigin ?? null,
        instanceNumber: m.aiPersona.instanceNumber ?? null,
      })),
      ...roomMemberPersonas,
      ...roomPersonas.map((p) => ({
        personaId: p._id,
        name: formatPersonaNameWithNumber(p),
        displayName: p.displayName || p.name,
        userId: p.userId,
        isAi: Boolean(p.category === 'ai'),
        category: p.category,
        roleMode: p.roleMode,
        aiOrigin: p.aiOrigin ?? null,
        instanceNumber: p.instanceNumber ?? p.sameNameNumber ?? null,
      })),
    ];
    const mentionsPayload = isEmoji
      ? []
      : buildMentionPayload({
          text: messageContent,
          replyTarget: currentReplyMsg
            ? {
                userId: replyTargetIsAi ? undefined : replyTargetUserId,
                personaId: replyTargetPersonaId,
                name: replyTargetName,
                isAi: replyTargetIsAi,
                category: replyTargetIsAi ? 'ai' : replyTargetPersonaObj?.category,
                roleMode: replyTargetPersonaObj?.roleMode,
                aiOrigin: replyTargetPersonaObj?.aiOrigin ?? null,
                instanceNumber:
                  replyTargetPersonaObj?.instanceNumber ?? replyTargetPersonaObj?.sameNameNumber ?? null,
              }
            : null,
          candidates: mentionCandidates,
        });

    const clientMsgId = createClientMsgId();
    const tempMsgId = createTempMessageId(clientMsgId);
    const activeUid = String(user.uid || user._id || '');
    const optimisticPersona = joinedSpeakerPersona || selectedPersona;
    const optimisticMessage: Message = {
      _id: tempMsgId,
      content: messageContent,
      isAction,
      mentions: mentionsPayload,
      isEmoji,
      emojiUrl: isEmoji ? content : undefined,
      speakMode: effectiveMode,
      createdAt: new Date().toISOString(),
      roomId: selectedRoom._id,
      userId: { _id: activeUid, firebaseUid: user.uid || undefined },
      personaId: optimisticPersona
        ? {
            _id: optimisticPersona._id,
            name: optimisticPersona.name,
            displayName: optimisticPersona.displayName || optimisticPersona.name,
            avatar: optimisticPersona.avatar,
            category: optimisticPersona.category,
            roleMode: optimisticPersona.roleMode,
            aiOrigin: optimisticPersona.aiOrigin ?? null,
            instanceNumber: optimisticPersona.instanceNumber ?? optimisticPersona.sameNameNumber ?? null,
            sameNameNumber: optimisticPersona.sameNameNumber,
            avatarFrame: optimisticPersona.avatarFrame || optimisticPersona.equipped?.avatarFrame || null,
            equipped: optimisticPersona.equipped,
          }
        : {
            _id: '',
            name: effectiveMode === 'self' ? '本色发言' : '旅人',
            displayName: effectiveMode === 'self' ? '本色发言' : '旅人',
            avatar: DEFAULT_AVATAR_URL,
          },
      replyTo: replyPreviewPayload,
      type: 'text',
      moderationStatus: 'safe',
      metadata: {
        speakerMode: effectiveMode,
        clientMsgId,
        sendStatus: 'sending',
        ...(currentReplyMsg
          ? {
              replyToUserId: replyTargetIsAi ? null : replyTargetUserId || null,
              replyToPersonaId: replyTargetPersonaId || null,
            }
          : {}),
        ...(optimisticPersona
          ? {
              personaName: optimisticPersona.name,
              personaDisplayName: optimisticPersona.displayName || optimisticPersona.name,
              personaAvatar: optimisticPersona.avatar,
              personaCategory: optimisticPersona.category,
              personaRoleMode: optimisticPersona.roleMode,
              personaAiOrigin: optimisticPersona.aiOrigin ?? null,
              personaInstanceNumber:
                optimisticPersona.instanceNumber ?? optimisticPersona.sameNameNumber ?? null,
              personaAvatarFrame:
                optimisticPersona.avatarFrame || optimisticPersona.equipped?.avatarFrame || null,
            }
          : {}),
      },
    };

    // 乐观更新：发送瞬间立即上屏并滚到底部，不阻塞等待后端落库或音乐解析
    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      let finalOutboundContent = messageContent;
      if (standaloneMusicUrl) {
        const resolved = await musicApi.resolveMediaUrl(standaloneMusicUrl).catch(() => null);
        const fallbackPlatform =
          standaloneMusicUrl.includes('b23.tv') || standaloneMusicUrl.includes('bilibili.com')
            ? 'bilibili'
            : standaloneMusicUrl.includes('youtu')
            ? 'youtube'
            : 'audio';
        finalOutboundContent = JSON.stringify(
          resolved
            ? {
                type: 'music',
                id: resolved.id,
                title: resolved.title,
                artist: resolved.artist,
                channelName: resolved.channelName || resolved.artist,
                publishDate: resolved.publishDate || null,
                coverUrl: resolved.coverUrl,
                videoUrl: resolved.videoUrl,
                platform: resolved.platform,
                duration: resolved.duration,
                durationSeconds: resolved.durationSeconds,
                cleanTitle: resolved.cleanTitle,
              }
            : {
                type: 'music',
                id: standaloneMusicUrl,
                title: standaloneMusicUrl,
                artist:
                  fallbackPlatform === 'youtube'
                    ? 'YouTube'
                    : fallbackPlatform === 'bilibili'
                    ? 'Bilibili'
                    : '音乐链接',
                coverUrl: '',
                videoUrl: standaloneMusicUrl,
                platform: fallbackPlatform,
              }
        );
        setMessages((prev) =>
          prev.map((m) => (m._id === tempMsgId ? { ...m, content: finalOutboundContent } : m))
        );
      }

      if (selectedPersona) {
        socketService.cachePersonaSummary(selectedPersona as unknown as Record<string, unknown>);
      }
      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        finalOutboundContent,
        pid,
        {
          isAction,
          replyToId: currentReplyId,
          replyPreview: replyPreviewPayload,
          clientMsgId,
          mentions: mentionsPayload,
          isEmoji,
          emojiUrl: isEmoji ? content : undefined,
          speakMode: effectiveMode,
          metadata: {
            speakerMode: effectiveMode,
            clientMsgId,
            ...(currentReplyMsg
              ? {
                  replyToUserId: replyTargetIsAi ? null : replyTargetUserId || null,
                  replyToPersonaId: replyTargetPersonaId || null,
                }
              : {}),
            ...(selectedPersona
              ? {
                  personaName: selectedPersona.name,
                  personaDisplayName: selectedPersona.displayName || selectedPersona.name,
                  personaAvatar: selectedPersona.avatar,
                  personaCategory: selectedPersona.category,
                  personaRoleMode: selectedPersona.roleMode,
                  personaAiOrigin: selectedPersona.aiOrigin ?? null,
                  personaInstanceNumber:
                    selectedPersona.instanceNumber ?? selectedPersona.sameNameNumber ?? null,
                  personaAvatarFrame:
                    selectedPersona.avatarFrame || selectedPersona.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );

      if (
        !isEmoji &&
        !standaloneMusicUrl &&
        !locallyMaskedByBannedWords &&
        typeof message.content === 'string' &&
        message.content !== finalOutboundContent
      ) {
        toast('部分内容命中本群敏感词，已自动替换为 *', { duration: 2200 });
      }

      setMessages((prev) => {
        const next = reconcileIncomingMessage(prev, message, {
          getId: (m) => m._id,
          getClientId: (m) => getMessageClientMsgId(m),
          merge: (existing, incoming) => ({
            ...incoming,
            replyTo: incoming.replyTo || existing.replyTo || null,
          }),
        });
        scheduleCacheMessages(selectedRoom._id, next);
        return next;
      });
      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });

      // 检测是否 @ 了群内 AI，或引用回复了群内 AI 消息（去重、单条最多触发 2 位）
      if (!isEmoji && roomAiMembers.length > 0) {
        const triggeredMap = new Map<string, RoomAiMember>();

        // 1) 引用回复目标属于 AI 角色
        if (currentReplyMsg) {
          const replyAi = roomAiMembers.find((member) => {
            const aiId = member.aiPersona._id;
            const linkedId = member.aiPersona.linkedPersonaId || '';
            const aiName = (member.aiPersona.name || '').trim().toLowerCase();
            return (
              (replyTargetPersonaId &&
                (replyTargetPersonaId === aiId || (linkedId && replyTargetPersonaId === linkedId))) ||
              (currentReplyMsg.replyTo?.aiPersonaId &&
                currentReplyMsg.replyTo.aiPersonaId === aiId) ||
              (replyTargetIsAi && aiName && aiName === replyTargetName.trim().toLowerCase())
            );
          });
          if (replyAi) {
            triggeredMap.set(replyAi.aiPersona._id, replyAi);
          }
        }

        // 2) 文本中 @ 了 AI 角色（精确边界匹配，兼容 @名称 与 @名称 #编号）
        for (const member of roomAiMembers) {
          const bareName = (member.aiPersona?.name || '').trim();
          const formattedAiName = formatPersonaNameWithNumber({
            name: bareName,
            category: 'ai',
            aiOrigin: member.aiPersona.aiOrigin,
            isAi: true,
            instanceNumber: member.aiPersona.instanceNumber,
          });
          if (
            (formattedAiName && hasExactAtMention(content, formattedAiName)) ||
            (bareName && hasExactAtMention(content, bareName))
          ) {
            triggeredMap.set(member.aiPersona._id, member);
          }
        }

        const allTriggeredAis = Array.from(triggeredMap.values());
        const triggeredAis = allTriggeredAis.slice(0, 1);

        if (allTriggeredAis.length > 1) {
          toast(`为避免触发配额限制，单条消息优先回应 @${triggeredAis[0].aiPersona.name}`, {
            duration: 3500,
          });
        }

        if (triggeredAis.length > 0) {
          const callerDisplayName = selectedPersona
            ? formatPersonaNameWithNumber(selectedPersona)
            : effectiveMode === 'self'
            ? '匿名旅人'
            : '旅人';

          const contextText = currentReplyMsg
            ? `（引用「${replyTargetName || '消息'}」：“${String(currentReplyMsg.content || '').slice(0, 120)}”）\n${messageContent}`
            : messageContent;

          for (const member of triggeredAis) {
            const outcome = await triggerAiMemberSafely({
              member,
              callerDisplayName,
              callerSpeakerMode: effectiveMode,
              userMessageText: contextText,
              reasonLabel: currentReplyMsg ? '引用回复召唤' : '召唤',
              cooldownMs: 4500,
              replyToMessage: currentReplyMsg,
              triggerMessage: message,
            });
            // 若第一位 AI 已触发缺失密钥或限流，立即停止同一条消息下的后续 AI 调用以免放大 429
            if (outcome === 'byok_required' || outcome === 'rate_limited') {
              break;
            }
          }
        }
      }
    } catch (error: unknown) {
      setMessages((prev) =>
        removeOptimisticMessage(prev, tempMsgId, clientMsgId, {
          getId: (m) => m._id,
          getClientId: (m) => getMessageClientMsgId(m),
        })
      );
      console.error('发送消息失败:', error);
      toast.error(error instanceof Error ? error.message : '发送失败，请稍后重试');
    }
  }, [selectedRoom, selectedPersona, roomPersonas, roomMemberPersonas, user, replyToMessage, speakerMode, roomAiMembers, triggerAiMemberSafely, scheduleCacheMessages]);

  // ========== 🎙️ 发送语音消息 ==========
  const handleSendAudio = useCallback(async (audioBlob: Blob, duration: number) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再发言');
      return;
    }
    
    try {
      const uploadResult = await uploadApi.uploadAudio(audioBlob);
      
      if (!uploadResult.success || !uploadResult.url) {
        throw new Error('上传失败');
      }
      
      const currentReplyId = replyToMessage?._id;
      if (joinedSpeaker) {
        socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, unknown>);
      }
      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        '[语音消息]',
        joinedSpeaker?._id || null,
        {
          isAction: false,
          replyToId: currentReplyId,
          isAudio: true,
          audioUrl: uploadResult.url,
          audioDuration: duration,
          speakMode: speakerMode,
          metadata: {
            speakerMode,
            ...(joinedSpeaker
              ? {
                  personaName: joinedSpeaker.name,
                  personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                  personaAvatar: joinedSpeaker.avatar,
                  personaCategory: joinedSpeaker.category,
                  personaRoleMode: joinedSpeaker.roleMode,
                  personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                  personaInstanceNumber: joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                  personaAvatarFrame:
                    joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setReplyToMessage(null);
      toast.success('语音消息已发送');
    } catch (error: unknown) {
      console.error('发送语音消息失败:', error);
      toast.error(error instanceof Error ? error.message : '发送失败，请重试');
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 🖼️ 发送图片消息（先压缩预检分流：安全图传图床，敏感/群允许高敏图存 ≤500KB Base64） ==========
  const handleSendImage = useCallback(async (file: File) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    if (file.type === 'image/svg+xml') {
      toast.error('为保障安全，不支持上传 SVG 矢量图');
      return;
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再发送图片');
      return;
    }

    const loadingToast = toast.loading('正在安全检测并处理图片...');
    try {
      const prep = await prepareAndModerateImage(file, {
        targetType: 'message',
        roomId: selectedRoom._id,
        folder: 'general',
        tags: ['chat-image'],
      });

      if (prep.storageMode === 'rejected' || !prep.displayUrl) {
        toast.error('该图片涉嫌严重违规，已被系统拦截并移除', { id: loadingToast });
        return;
      }

      const currentReplyId = replyToMessage?._id;
      if (joinedSpeaker) {
        socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, unknown>);
      }

      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        '[图片]',
        joinedSpeaker?._id || null,
        {
          isAction: false,
          replyToId: currentReplyId,
          speakMode: speakerMode,
          type: 'image',
          moderationStatus: prep.status,
          mediaPublicIds: prep.publicId ? [prep.publicId] : [],
          moderationMeta: {
            reason: prep.reason,
            storageMode: prep.storageMode,
            highSensitiveAllowed: prep.highSensitiveAllowed,
          },
          metadata: {
            speakerMode,
            imageUrl: prep.displayUrl,
            imagePublicId: prep.publicId,
            imageReason: prep.reason,
            imageWidth: prep.width,
            imageHeight: prep.height,
            moderationStatus: prep.status,
            highSensitiveAllowed: prep.highSensitiveAllowed,
            ...(joinedSpeaker
              ? {
                  personaName: joinedSpeaker.name,
                  personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                  personaAvatar: joinedSpeaker.avatar,
                  personaCategory: joinedSpeaker.category,
                  personaRoleMode: joinedSpeaker.roleMode,
                  personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                  personaInstanceNumber:
                    joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                  personaAvatarFrame:
                    joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setReplyToMessage(null);

      if (prep.status === 'blocked' && prep.highSensitiveAllowed) {
        // 群聊开启允许高敏感图片时不弹违规警告，直接以高敏感遮罩呈现在消息区
        toast.success('图片已发送', { id: loadingToast });
      } else if (prep.status === 'warning') {
        toast.success('敏感图片已启用本地加密遮罩（未上传图床）', { id: loadingToast });
      } else {
        toast.success('图片已发送', { id: loadingToast });
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : '图片发送失败，请重试', { id: loadingToast });
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 🎵 分享音乐 ==========
  const handleShareMusic = useCallback(async (music: MusicResult) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再分享音乐');
      return;
    }
    
    const musicData = {
      type: 'music',
      id: music.id,
      title: music.title,
      artist: music.artist,
      channelName: music.channelName || music.artist,
      publishDate: music.publishDate || null,
      coverUrl: music.coverUrl,
      videoUrl: music.videoUrl,
      platform: music.platform || 'youtube',
      duration: music.duration,
      durationSeconds: music.durationSeconds,
      cleanTitle: music.cleanTitle,
    };
    
    try {
      if (joinedSpeaker) {
        socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, unknown>);
      }
      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        JSON.stringify(musicData),
        joinedSpeaker?._id || null,
        {
          isAction: false,
          replyToId: replyToMessage?._id,
          speakMode: speakerMode,
          metadata: {
            speakerMode,
            ...(joinedSpeaker
              ? {
                  personaName: joinedSpeaker.name,
                  personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                  personaAvatar: joinedSpeaker.avatar,
                  personaCategory: joinedSpeaker.category,
                  personaRoleMode: joinedSpeaker.roleMode,
                  personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                  personaInstanceNumber: joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                  personaAvatarFrame:
                    joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );
      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setReplyToMessage(null);
      toast.success(`🎵 分享歌曲: ${music.title}`);
      setShowMusicSearch(false);
    } catch (error: unknown) {
      console.error('分享音乐失败:', error);
      toast.error(error instanceof Error ? error.message : '分享歌曲失败');
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 💻 发送前端代码文件包 ==========
  const handleSendCodeBundle = useCallback(async (files: CodeBundleFile[], scan: SecurityScanResult) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      throw new Error('未选择聊天室');
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再发送代码文件');
      throw new Error('角色未入群');
    }
    if (!scan.safe) {
      toast.error('检测到高危代码模式，已阻止发送');
      throw new Error('代码安全扫描未通过');
    }

    const payloadJson = serializeCodeBundle(files, scan);
    if (joinedSpeaker) {
      socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, unknown>);
    }
    const { message } = await roomApi.sendMessageWithReply(
      selectedRoom._id,
      payloadJson,
      joinedSpeaker?._id || null,
      {
        type: 'code_bundle',
        isAction: false,
        replyToId: replyToMessage?._id,
        speakMode: speakerMode,
        metadata: {
          speakerMode,
          codeFileCount: files.length,
          ...(joinedSpeaker
            ? {
                personaName: joinedSpeaker.name,
                personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                personaAvatar: joinedSpeaker.avatar,
                personaCategory: joinedSpeaker.category,
                personaRoleMode: joinedSpeaker.roleMode,
                personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                personaInstanceNumber: joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                personaAvatarFrame:
                  joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
              }
            : {}),
        },
      }
    );
    void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
    setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
    setReplyToMessage(null);
    toast.success(`已发送 ${files.length} 个代码文件`);
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 🧧 打开红包 ==========
  const handleOpenRedPacket = useCallback((redPacketId: string) => {
    setSelectedRedPacketId(redPacketId);
    setShowRedPacketDetail(true);
  }, []);

  // ========== 加载消息 ==========
  const loadInitialMessages = useCallback(async () => {
    const activeRoomId = selectedRoom?._id;
    const activeUserUid = user?.uid;
    if (!activeRoomId || !activeUserUid) return;

    const targetRoomId = activeRoomId;
    const isRoomChanged = currentRoomIdRef.current !== targetRoomId;
    currentRoomIdRef.current = targetRoomId;

    const cacheKey = `cached_messages_${targetRoomId}`;
    
    // 只有在真正切换房间时才重新清空消息 state，防止同房间后台刷新把消息重置变空
    if (isRoomChanged) {
      setMessages([]);
    }

    // 1. 尝试从本地储存读取缓存
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          setOldestMessageDate(parsed[0].createdAt);
          setHasMoreMessages(true); // 默认为有更多，允许向上滑动加载
          setLoading(false); // 结束加载状态以展示缓存
        }
      }
    } catch (e) {
      console.warn('❌ 读取本地消息缓存失败:', e);
    }
    
    try {
      // 🆕 动态计算拉取的消息数量：确保所有未读消息均一次性拉取成功
      const unreadCount = selectedRoomRef.current?.unreadCount || initialUnreadCount || 0;
      const fetchLimit = Math.max(40, Math.min(unreadCount + 10, 150));
      
      const response = await roomApi.getMessagesWithLimit(targetRoomId, fetchLimit);
      
      // 保护机制：确保返回时未切换房间
      if (currentRoomIdRef.current === targetRoomId) {
        if (response && response.messages && Array.isArray(response.messages)) {
          const seenIds = new Set<string>();
          const uniqueMessages: Message[] = [];
          for (let i = 0; i < response.messages.length; i++) {
            const msg = response.messages[i];
            if (!seenIds.has(msg._id)) {
              seenIds.add(msg._id);
              uniqueMessages.push(msg);
            }
          }
          
          if (uniqueMessages.length > 0) {
            void chatArchiveDb
              .upsertMessages(targetRoomId, uniqueMessages, 'cloud', { silent: true })
              .then(() => chatArchiveDb.getRoomArchiveStats(targetRoomId))
              .then((stats) => {
                if (currentRoomIdRef.current === targetRoomId) {
                  setLocalArchiveStats(stats);
                }
              })
              .catch(() => {});

            let mergedMessages = uniqueMessages;
            let effectiveHasMore = response.hasMore;

            if (!response.hasMore && uniqueMessages.length < 40) {
              const localOlder = await chatArchiveDb.getMessagesRange(targetRoomId, {
                beforeIso: uniqueMessages[0].createdAt,
                limit: 40 - uniqueMessages.length,
              });
              if (localOlder.length > 0) {
                const map = new Map<string, Message>();
                for (const item of localOlder) {
                  map.set(item.id, archivedToChatMessage(item));
                }
                for (const msg of uniqueMessages) {
                  map.set(msg._id, msg);
                }
                mergedMessages = Array.from(map.values()).sort(
                  (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
                );
                const evenOlder = await chatArchiveDb.getMessagesRange(targetRoomId, {
                  beforeIso: mergedMessages[0].createdAt,
                  limit: 1,
                });
                effectiveHasMore = evenOlder.length > 0;
              }
            }

            setMessages(mergedMessages);
            setOldestMessageDate(mergedMessages[0].createdAt);
            setHasMoreMessages(effectiveHasMore);
            setInitialLoadEpoch((n) => n + 1);
            
            // 2. 将最新 40 条消息防抖存入本地缓存（避免写入过大体积阻塞主线程）
            scheduleCacheMessages(targetRoomId, uniqueMessages);
          } else {
            const localLatest = await chatArchiveDb.getMessagesRange(targetRoomId, { limit: 40 });
            if (localLatest.length > 0) {
              const restored = localLatest.slice(-40).map(archivedToChatMessage);
              const earlierCheck = await chatArchiveDb.getMessagesRange(targetRoomId, {
                beforeIso: restored[0].createdAt,
                limit: 1,
              });
              setMessages(restored);
              setOldestMessageDate(restored[0].createdAt);
              setHasMoreMessages(earlierCheck.length > 0);
            } else {
              // 如果 API 返回空数组，但已有缓存/已存消息，保持原 state 不做无故清空覆盖
              setMessages(prev => (prev.length > 0 ? prev : []));
              setHasMoreMessages(false);
            }
            setInitialLoadEpoch((n) => n + 1);
          }
        }
        socketService.joinRoom(targetRoomId, activeUserUid, selectedPersonaRef.current?._id || '');
      }
    } catch (err) { 
      console.error('❌ [loadInitialMessages] 加载消息失败:', err); 
    } finally {
      if (currentRoomIdRef.current === targetRoomId) {
        setLoading(false);
      }
    }
  }, [selectedRoom?._id, user?.uid, initialUnreadCount, setLocalArchiveStats, scheduleCacheMessages]);

  const loadInitialMessagesRef = useRef(loadInitialMessages);
  useEffect(() => {
    loadInitialMessagesRef.current = loadInitialMessages;
  }, [loadInitialMessages]);

  const loadMoreMessages = useCallback(async () => {
    if (
      !selectedRoom ||
      isLoadingMore ||
      isPrependingRef.current ||
      !hasMoreMessages ||
      !oldestMessageDate
    ) {
      return;
    }

    const targetRoomId = selectedRoom._id;
    const container = messagesContainerRef.current;
    if (!container) return;

    setIsLoadingMore(true);

    try {
      const [response, localOlder] = await Promise.all([
        roomApi
          .getMessagesWithLimit(targetRoomId, 40, oldestMessageDate)
          .catch(() => ({ messages: [] as Message[], hasMore: false })),
        chatArchiveDb.getMessagesRange(targetRoomId, {
          beforeIso: oldestMessageDate,
          limit: 40,
        }),
      ]);

      if (currentRoomIdRef.current !== targetRoomId) {
        return;
      }

      const cloudMessages = Array.isArray(response?.messages) ? response.messages : [];
      if (cloudMessages.length > 0) {
        void chatArchiveDb.upsertMessages(targetRoomId, cloudMessages, 'cloud', { silent: true });
      }

      const combinedMap = new Map<string, Message>();
      for (const item of localOlder) {
        combinedMap.set(item.id, archivedToChatMessage(item));
      }
      for (const msg of cloudMessages) {
        combinedMap.set(msg._id, msg);
      }
      const combinedSorted = Array.from(combinedMap.values()).sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      );

      if (combinedSorted.length > 0) {
        const newOldest = combinedSorted[0].createdAt;
        const evenOlderLocal = await chatArchiveDb.getMessagesRange(targetRoomId, {
          beforeIso: newOldest,
          limit: 1,
        });

        if (currentRoomIdRef.current !== targetRoomId) {
          return;
        }

        const existingIds = new Set(messagesRef.current.map((m) => m._id));
        const newMessages = combinedSorted.filter((m) => !existingIds.has(m._id));

        if (newMessages.length > 0) {
          // 在提交 state 前一刻采集最新 DOM 锚点与滚动快照，避免网络等待期间用户滚动导致偏移失真
          const latestContainer = messagesContainerRef.current;
          if (latestContainer && latestContainer.isConnected) {
            isPrependingRef.current = true;
            prevScrollHeightRef.current = latestContainer.scrollHeight;
            prevScrollTopRef.current = latestContainer.scrollTop;
            prependAnchorRef.current = captureFirstVisibleRowAnchor(latestContainer);
          }

          setMessages((prev) => {
            const prevIds = new Set(prev.map((m) => m._id));
            const uniqueNew = newMessages.filter((m) => !prevIds.has(m._id));
            return uniqueNew.length > 0 ? [...uniqueNew, ...prev] : prev;
          });
        }

        setOldestMessageDate(newOldest);
        setHasMoreMessages(Boolean(response?.hasMore) || evenOlderLocal.length > 0);
      } else {
        setHasMoreMessages(false);
      }
    } catch (err) {
      console.error('❌ [loadMoreMessages] 加载更多消息失败:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [selectedRoom, isLoadingMore, hasMoreMessages, oldestMessageDate]);

  useLayoutEffect(() => {
    scrollMetricsHandlerRef.current = (container, metrics, source) => {
      if (source !== 'scroll') return;
      if (!initialScrollSettledRef.current) return;
      if (
        container.scrollTop <= 100 &&
        hasMoreMessages &&
        !isLoadingMore &&
        !isPrependingRef.current &&
        container.scrollHeight > container.clientHeight + 40
      ) {
        loadMoreMessages();
      }

      if (metrics.isAtBottom && initialUnreadCount > 0) {
        setInitialUnreadCount(0);
        setLastSeenAt(null);
      }
    };
  }, [hasMoreMessages, isLoadingMore, initialUnreadCount, loadMoreMessages]);

  // ========== 认证和初始化（优先使用全局水合用户，消除重复 getCurrentUser RTT） ==========
  useEffect(() => {
    let cancelled = false;
    if (userInfo) {
      try {
        localStorage.setItem('userId', userInfo._id);
      } catch {
        // ignore
      }
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setUser({ ...userInfo, uid: userInfo._id });
        setAuthChecked(true);
        setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }
    authApi
      .getCurrentUser()
      .then((current) => {
        if (!cancelled && current) {
          setUser({ ...current, uid: current._id });
          try {
            localStorage.setItem('userId', current._id);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setAuthChecked(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userInfo]);

  // 监听 URL 参数 roomId，自动选择对应的已加入群聊房间（有本地缓存房间的不再被 appLoading 阻塞）
  useEffect(() => {
    if (!isInitialized || !rooms) return;
    if (roomId) {
      const room = rooms.find(r => r._id === roomId);
      if (room) {
        syncRoomBannedWordsCache(room._id, room.bannedWords);
        const currentSelected = selectedRoomRef.current;
        if (!currentSelected || currentSelected._id !== roomId) {
          let active = true;
          void Promise.resolve().then(() => {
            if (!active) return;
            // 保存进入房间前的最后阅读时间和未读消息数
            setLastSeenAt((room as Room & { lastReadAt?: string }).lastReadAt || null);
            setInitialUnreadCount(room.unreadCount || 0);
            initialScrollSettledRef.current = Boolean(getSavedRoomScrollAnchor(`room:${room._id}`));

            roomApi.markRead(room._id).catch(() => {});

            setSelectedRoom(room);
            setSelectedPrivateChat(null);
            setShowUserList(false);
            setReplyToMessage(null);
            setAiSuggestion(null);
            if (isMobile) setShowChatWindow(true);
          });
          return () => {
            active = false;
          };
        } else {
          const wordsChanged = !areBannedWordListsEqual(currentSelected.bannedWords, room.bannedWords);
          const allowChanged =
            Boolean(currentSelected.allowSensitiveImages) !== Boolean(room.allowSensitiveImages);
          if (wordsChanged || allowChanged) {
            let active = true;
            void Promise.resolve().then(() => {
              if (!active) return;
              setSelectedRoom((prev) =>
                prev && prev._id === room._id
                  ? {
                      ...prev,
                      bannedWords: room.bannedWords,
                      allowSensitiveImages: room.allowSensitiveImages,
                    }
                  : prev
              );
            });
            return () => {
              active = false;
            };
          }
        }
      } else if (!appLoading) {
        // 未加入或已退出该群：若是待审批群跳转入群状态页，否则返回大厅避免越权拉取消息
        let active = true;
        currentRoomIdRef.current = null;
        void Promise.resolve().then(() => {
          if (!active) return;
          setSelectedRoom(null);
          setMessages([]);
          const isPending = (pendingRooms || []).some((pr) => pr._id === roomId);
          navigate(isPending ? `/join/${roomId}` : '/chat', { replace: true });
        });
        return () => {
          active = false;
        };
      }
    }
  }, [
    isInitialized,
    appLoading,
    roomId,
    rooms,
    pendingRooms,
    isMobile,
    selectedRoom?._id,
    navigate,
    getSavedRoomScrollAnchor,
  ]);

  // 监听 URL 参数 targetPersonaId，自动加载/选择对应的私聊
  const selectedPrivateChatId = selectedPrivateChat?.id;
  useEffect(() => {
    if (!targetPersonaId || selectedPrivateChatId === targetPersonaId) return;
    let active = true;

    const friend = friends?.find(
      (f) => f.friend && (f.friend._id === targetPersonaId || f.friend.id === targetPersonaId)
    );
    if (friend && friend.friend) {
      const friendTarget = friend.friend;
      void Promise.resolve().then(() => {
        if (!active) return;
        setSelectedPrivateChat({
          id: targetPersonaId,
          name: friendTarget.displayName || friendTarget.name,
          avatar: friendTarget.avatar,
          number: friendTarget.instanceNumber ?? friendTarget.sameNameNumber,
        });
        setSelectedRoom(null);
        setShowUserList(true);
        setReplyToMessage(null);
        setAiSuggestion(null);
        if (isMobile) setShowChatWindow(true);
      });
    } else {
      // 否则，从 personaApi 加载该角色或 AI 伙伴的信息
      const fetchTargetPersona = async () => {
        try {
          const data = await personaApi.getPersonaDetail(targetPersonaId);
          if (active && data) {
            setSelectedPrivateChat({
              id: targetPersonaId,
              name: data.displayName || data.name,
              avatar: data.avatar,
              number: data.instanceNumber ?? data.sameNameNumber,
            });
            setSelectedRoom(null);
            setShowUserList(true);
            setReplyToMessage(null);
            setAiSuggestion(null);
            if (isMobile) setShowChatWindow(true);
          }
        } catch {
          const aiRes = await supabase
            .from('ai_personas')
            .select('id, name, avatar_url, instance_number, is_default, linked_persona_id')
            .eq('id', targetPersonaId)
            .maybeSingle();
          if (active && aiRes.data) {
            setSelectedPrivateChat({
              id: aiRes.data.id,
              name: aiRes.data.name,
              avatar: resolvePersonaAvatar({
                id: aiRes.data.id,
                linkedId: aiRes.data.linked_persona_id,
                name: aiRes.data.name,
                category: 'ai',
                isAi: true,
                isDefault: Boolean(aiRes.data.is_default),
                avatarUrl: aiRes.data.avatar_url,
              }),
              number: aiRes.data.instance_number ?? undefined,
            });
            setSelectedRoom(null);
            setShowUserList(true);
            setReplyToMessage(null);
            setAiSuggestion(null);
            if (isMobile) setShowChatWindow(true);
          }
        }
      };
      void fetchTargetPersona();
    }

    return () => {
      active = false;
    };
  }, [targetPersonaId, friends, isMobile, selectedPrivateChatId]);

  // 当 URL 中既没有 roomId 也没有 targetPersonaId 时，根据 tabParam 同步 Tab 视图状态
  useEffect(() => {
    if (roomId || targetPersonaId) return;
    if (tabParam === 'ai') {
      const targetAiId = searchParams.get('aiId');
      if (targetAiId) {
        navigate(`/private-chat/${targetAiId}`, { replace: true });
      } else {
        navigate('/chat?tab=private', { replace: true });
      }
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setShowUserList(tabParam === 'private');
      setSelectedRoom(null);
      setSelectedPrivateChat(null);
      if (isMobile) setShowChatWindow(false);
    });
    return () => {
      active = false;
    };
  }, [roomId, targetPersonaId, tabParam, isMobile, navigate, searchParams]);

  // 窄屏/全屏缩放联动兜底：大屏进入会话后缩窄至移动端保持在当前会话；若无活跃会话则收敛回列表，杜绝空态死锁
  useEffect(() => {
    const nextVisible = resolveMobileChatWindowSync({
      isMobile,
      showChatWindow,
      roomId,
      targetPersonaId,
      tabParam,
      hasSelectedRoom: Boolean(selectedRoom),
      hasSelectedPrivateChat: Boolean(selectedPrivateChat),
      showUserList,
    });
    if (nextVisible === null) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        setShowChatWindow(nextVisible);
      }
    });
    return () => {
      active = false;
    };
  }, [
    isMobile,
    showChatWindow,
    roomId,
    targetPersonaId,
    tabParam,
    selectedRoom,
    selectedPrivateChat,
    showUserList,
  ]);

  // ⚡ 全局 Smart Polling 触发房间最新消息静默拉取与平滑增量追加 + 自动修复“旅人”占位角色信息
  useEffect(() => {
    const handleSmartPollChat = async () => {
      const activeRoom = selectedRoomRef.current;
      if (!activeRoom || !activeRoom._id) return;
      try {
        const response = await roomApi.getMessagesWithLimit(activeRoom._id, 30);
        if (response && Array.isArray(response.messages) && response.messages.length > 0) {
          void chatArchiveDb.upsertMessages(activeRoom._id, response.messages, 'cloud', { silent: true });
          setMessages((prev) => {
            const incomingById = new Map<string, Message>();
            for (const m of response.messages) {
              incomingById.set(m._id, m);
            }

            let changed = false;
            const merged = prev.map((oldMsg) => {
              const fresh = incomingById.get(oldMsg._id);
              if (!fresh) return oldMsg;
              const oldIsFallback =
                !oldMsg.personaId?.name ||
                oldMsg.personaId.name === '旅人' ||
                !oldMsg.personaId.avatar;
              const freshHasIdentity =
                Boolean(fresh.personaId?.name && fresh.personaId.name !== '旅人') ||
                Boolean(fresh.personaId?.avatar && fresh.personaId.avatar !== oldMsg.personaId?.avatar);
              if (oldIsFallback && freshHasIdentity) {
                changed = true;
                return fresh;
              }
              return oldMsg;
            });

            const existingIds = new Set(merged.map((m) => m._id));
            const newMsgs = response.messages.filter((m) => !existingIds.has(m._id));
            if (newMsgs.length > 0) {
              changed = true;
            }
            if (!changed) return prev;

            const nextList = newMsgs.length > 0 ? [...merged, ...newMsgs] : merged;
            scheduleCacheMessages(activeRoom._id, nextList);
            const trimmedResult = trimMessagesForMemory(nextList, {
              isAtBottom: isAtBottomRef.current,
              maxMessages: MAX_IN_MEMORY_MESSAGES,
              targetCount: TRIM_TARGET_MESSAGES,
            });
            if (trimmedResult.trimmed && trimmedResult.newOldestDate) {
              setOldestMessageDate(trimmedResult.newOldestDate);
              setHasMoreMessages(true);
            }
            return trimmedResult.messages;
          });
        }
      } catch {
        // 静默失败
      }
    };

    window.addEventListener('smart_poll_chat_messages', handleSmartPollChat);
    return () => {
      window.removeEventListener('smart_poll_chat_messages', handleSmartPollChat);
    };
  }, [selectedRoom?._id, scheduleCacheMessages, isAtBottomRef]);

  const selectedRoomId = selectedRoom?._id;
  const selectedRoomCreatorUserId = selectedRoom?.creatorUserId;
  const permissionUserId = user?.uid || user?._id;

  const loadRoomPermissions = useCallback(async () => {
    if (!selectedRoomId || !permissionUserId || !/^[0-9a-f-]{36}$/i.test(selectedRoomId)) {
      setIsRoomAdmin(false);
      setIsRoomOwner(false);
      setPendingCount(0);
      return;
    }

    try {
      const [{ data: roomRow }, { data: memberRows }] = await Promise.all([
        supabase
          .from('rooms')
          .select('creator_user_id')
          .eq('id', selectedRoomId)
          .maybeSingle(),
        supabase
          .from('room_members')
          .select('role')
          .eq('room_id', selectedRoomId)
          .eq('user_id', permissionUserId)
          .eq('status', 'active'),
      ]);

      const roles = ((memberRows || []) as Array<{ role?: string | null }>).map((r) =>
        String(r.role || 'member')
      );
      const ownerFlag =
        roomRow?.creator_user_id === permissionUserId ||
        selectedRoomCreatorUserId === permissionUserId ||
        roles.includes('owner');
      const adminFlag = ownerFlag || roles.includes('admin');
      setIsRoomOwner(Boolean(ownerFlag));
      setIsRoomAdmin(Boolean(adminFlag));

      if (adminFlag) {
        const [{ count: memberPending }, { count: aiPending }] = await Promise.all([
          supabase
            .from('room_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', selectedRoomId)
            .eq('status', 'pending'),
          supabase
            .from('room_ai_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', selectedRoomId)
            .eq('status', 'pending'),
        ]);
        setPendingCount((memberPending || 0) + (aiPending || 0));
      } else {
        setPendingCount(0);
      }
    } catch {
      setIsRoomOwner(false);
      setIsRoomAdmin(false);
      setPendingCount(0);
    }
  }, [selectedRoomId, selectedRoomCreatorUserId, permissionUserId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadRoomPermissions();
      }
    });
    return () => {
      active = false;
    };
  }, [loadRoomPermissions]);

  // selectedPersonaRef 已在上方同步维护

  const loadRoomAiMembers = useCallback(async () => {
    if (!selectedRoomId) {
      setRoomAiMembers([]);
      return;
    }
    try {
      const members = await groupAiService.getRoomAiMembers(selectedRoomId);
      setRoomAiMembers(members);
    } catch (error) {
      console.error('加载群内 AI 角色失败:', error);
    }
  }, [selectedRoomId]);

  const loadRoomMemberDirectory = useCallback(async () => {
    if (!selectedRoomId || !/^[0-9a-f-]{36}$/i.test(selectedRoomId)) {
      setRoomMemberPersonas([]);
      return;
    }
    try {
      const { data } = await supabase
        .from('room_members')
        .select(
          'user_id, personas:persona_id(id, name, display_name, category, role_mode, ai_origin, instance_number, same_name_number)'
        )
        .eq('room_id', selectedRoomId)
        .eq('status', 'active')
        .limit(120);

      type RawDirRow = {
        user_id?: string | null;
        personas?: {
          id?: string | null;
          name?: string | null;
          display_name?: string | null;
          category?: string | null;
          role_mode?: string | null;
          ai_origin?: string | null;
          instance_number?: number | string | null;
          same_name_number?: number | string | null;
        } | null;
      };

      const rows = (data || []) as unknown as RawDirRow[];
      const mapped: MentionPersonaCandidate[] = [];
      for (const row of rows) {
        const p = row.personas;
        if (!p?.id) continue;
        const formatted = formatPersonaNameWithNumber({
          name: p.name ?? undefined,
          displayName: p.display_name ?? undefined,
          category: p.category ?? undefined,
          roleMode: p.role_mode ?? undefined,
          aiOrigin: p.ai_origin ?? undefined,
          instanceNumber: p.instance_number ?? undefined,
          sameNameNumber: p.same_name_number ?? undefined,
        });
        mapped.push({
          personaId: String(p.id),
          userId: row.user_id ? String(row.user_id) : null,
          name: formatted,
          displayName: p.display_name || p.name || undefined,
          isAi: p.category === 'ai',
          category: p.category ?? null,
          roleMode: p.role_mode ?? null,
          aiOrigin: p.ai_origin ?? null,
          instanceNumber:
            p.instance_number != null
              ? Number(p.instance_number)
              : p.same_name_number != null
                ? Number(p.same_name_number)
                : null,
        });
      }
      setRoomMemberPersonas(mapped);
    } catch {
      // 目录拉取失败时仍可依靠消息自身 mentions 与历史发言者兜底解析
    }
  }, [selectedRoomId]);

  const loadRoomPersonasRef = useRef(loadRoomPersonas);
  const loadRoomPermissionsRef = useRef(loadRoomPermissions);
  const loadRoomAiMembersRef = useRef(loadRoomAiMembers);
  const loadRoomMemberDirectoryRef = useRef(loadRoomMemberDirectory);
  useEffect(() => {
    loadRoomPersonasRef.current = loadRoomPersonas;
    loadRoomPermissionsRef.current = loadRoomPermissions;
    loadRoomAiMembersRef.current = loadRoomAiMembers;
    loadRoomMemberDirectoryRef.current = loadRoomMemberDirectory;
  }, [loadRoomPersonas, loadRoomPermissions, loadRoomAiMembers, loadRoomMemberDirectory]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (selectedRoom?._id) {
        void loadRoomPersonas();
        void loadRoomAiMembers();
        void loadRoomMemberDirectory();
      } else {
        setRoomPersonas([]);
        setAvailablePersonas([]);
        setSelectedPersona(null);
        setRoomAiMembers([]);
        setRoomMemberPersonas([]);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedRoom?._id, loadRoomPersonas, loadRoomAiMembers, loadRoomMemberDirectory]);

  useEffect(() => {
    const handleFocusRefresh = () => {
      void loadRoomAiMembers();
      void loadRoomPermissions();
      void loadRoomPersonas();
      void loadRoomMemberDirectory();
    };
    window.addEventListener('focus', handleFocusRefresh);
    window.addEventListener('omnige:room-ai-updated', handleFocusRefresh);
    return () => {
      window.removeEventListener('focus', handleFocusRefresh);
      window.removeEventListener('omnige:room-ai-updated', handleFocusRefresh);
    };
  }, [loadRoomAiMembers, loadRoomPermissions, loadRoomPersonas, loadRoomMemberDirectory]);

  // ========== Socket 连接与事件（不破坏全局 Friend / AppData 监听器） ==========
  useEffect(() => {
    const userUid = user?.uid || user?._id;
    if (!authChecked || !userUid) return;
    const token = localStorage.getItem('token') || '';
    const userId = userUid || localStorage.getItem('userId');
    if (!userId) return;

    socketService.connect(token, String(userId));
  }, [authChecked, user?.uid, user?._id]);

  useEffect(() => {
    const userUid = user?.uid || user?._id;
    if (!authChecked || !userUid) return;

    // 突发消息 32ms 微批合并，降低高并发聊天与语音房并行时的 React 重渲染压力
    let incomingQueue: Message[] = [];
    let incomingFlushTimer: number | null = null;
    const flushIncomingQueue = () => {
      incomingFlushTimer = null;
      const activeRoom = selectedRoomRef.current;
      if (incomingQueue.length === 0) return;
      const batch = incomingQueue;
      incomingQueue = [];

      if (activeRoom) {
        void chatArchiveDb.upsertMessages(activeRoom._id, batch, 'cloud', { silent: true });
      }

      setMessages((prev) => {
        const updated = batchReconcileIncomingMessages(prev, batch, {
          getId: (m) => m._id,
          getClientId: (m) => getMessageClientMsgId(m),
          merge: (oldMsg, incoming) => {
            const oldIsTemp = oldMsg._id.startsWith('temp:') || oldMsg.metadata?.sendStatus === 'sending';
            if (oldIsTemp) {
              return {
                ...incoming,
                replyTo: incoming.replyTo || oldMsg.replyTo || null,
              };
            }
            const oldIsFallback =
              !oldMsg.personaId?.name || oldMsg.personaId.name === '旅人' || !oldMsg.personaId.avatar;
            const incomingIsRich = Boolean(
              incoming.personaId?.name && incoming.personaId.name !== '旅人'
            );
            if (!oldIsFallback || !incomingIsRich) {
              return oldMsg;
            }
            return incoming;
          },
        });

        if (activeRoom && updated !== prev) {
          scheduleCacheMessages(activeRoom._id, updated);
        }

        const trimmedResult = trimMessagesForMemory(updated, {
          isAtBottom: isAtBottomRef.current,
          maxMessages: MAX_IN_MEMORY_MESSAGES,
          targetCount: TRIM_TARGET_MESSAGES,
        });
        if (trimmedResult.trimmed && trimmedResult.newOldestDate) {
          setOldestMessageDate(trimmedResult.newOldestDate);
          setHasMoreMessages(true);
        }
        return trimmedResult.messages;
      });
    };

    const handleNewMessage = (message: Message) => {
      const activeRoom = selectedRoomRef.current;
      const activePersona = selectedPersonaRef.current;
      const msgRoomId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;

      // 仅将属于当前已打开群聊的消息合入当前对话窗口，防止串房
      if (!msgRoomId || !activeRoom || msgRoomId === activeRoom._id) {
        incomingQueue.push(message);
        if (incomingFlushTimer === null) {
          incomingFlushTimer = window.setTimeout(flushIncomingQueue, 32);
        }
      }

      const effectiveIdentity = getEffectiveIdentityFallback({
        currentUserId: currentUserIdRef.current || userUid || null,
        activePersonaId: activePersona?._id || null,
        myPersonaIds: myPersonaIdsRef.current,
      });

      const isSelf = isSelfAuthoredMessage({
        rawMsg: message as unknown as Record<string, unknown>,
        currentUserId: effectiveIdentity.currentUserId,
        activePersonaId: effectiveIdentity.activePersonaId,
        myPersonaIds: effectiveIdentity.myPersonaIds,
      });
      if (!isSelf && !message.isEmoji && !isGiftMessage(message.content) && !isRedPacketMessage(message.content)) {
        const frameName = getFrameNameFromUrl(message.personaId?.avatarFrame || message.personaId?.equipped?.avatarFrame);
        toast.custom(
          (t) => (
            <div
              className={`bg-white dark:bg-gray-800 rounded-xl shadow-lg p-3 flex items-center gap-3 cursor-pointer ${
                t.visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
              }`}
              onClick={() => toast.dismiss(t.id)}
            >
              <AvatarFrame
                avatarUrl={message.personaId?.avatar || ''}
                frameName={frameName}
                size="sm"
                className="notification"
              />
              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm truncate text-gray-800 dark:text-gray-200">
                  {message.personaId?.displayName || message.personaId?.name || '旅人'}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {message.content || '[表情]'}
                </p>
              </div>
            </div>
          ),
          { duration: 3000, position: 'top-right' }
        );
        notificationService.onNewMessage();
      }

      if (msgRoomId && activeRoom && activeRoom._id === msgRoomId) {
        try {
          void roomApi.markRead(activeRoom._id);
        } catch (e) {
          console.error('自动已读失败:', e);
        }
      }
    };

    const handleMessageRecalled = (data: { messageId: string; recalledByName?: string }) => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg._id === data.messageId
            ? {
                ...msg,
                content: `${msg.personaId?.displayName || msg.personaId?.name || '用户'} 撤回了一条消息`,
                isRecalled: true,
              }
            : msg
        )
      );
    };

    const handleMessageDeleted = (data: { messageId: string }) => {
      setMessages((prev) => prev.filter((m) => m._id !== data.messageId));
    };

    const catchupRoomMessagesAfterReconnect = async (targetRoomId: string) => {
      const activeUid = user?.uid;
      if (!activeUid || currentRoomIdRef.current !== targetRoomId) return;

      void loadRoomPermissionsRef.current();
      void loadRoomPersonasRef.current();
      void loadRoomAiMembersRef.current();
      void loadRoomMemberDirectoryRef.current();
      socketService.joinRoom(targetRoomId, activeUid, selectedPersonaRef.current?._id || '');

      // 仅在当前尚无消息（如首屏断网后首次连上）时走全量初始化；已有列表时做增量补齐避免滚动跳动与乐观消息丢失
      if (messagesRef.current.length === 0) {
        await loadInitialMessagesRef.current();
        return;
      }

      try {
        const unreadCount = selectedRoomRef.current?.unreadCount || 0;
        const fetchLimit = Math.max(40, Math.min(unreadCount + 15, 150));
        const response = await roomApi.getMessagesWithLimit(targetRoomId, fetchLimit);
        if (currentRoomIdRef.current !== targetRoomId) return;

        const fetched = Array.isArray(response?.messages) ? response.messages : [];
        if (fetched.length > 0) {
          void chatArchiveDb.upsertMessages(targetRoomId, fetched, 'cloud', { silent: true });

          setMessages((prev) => {
            const updated = batchReconcileIncomingMessages(prev, fetched, {
              getId: (m) => m._id,
              getClientId: (m) => getMessageClientMsgId(m),
              merge: (oldMsg, incoming) => {
                const oldIsTemp =
                  oldMsg._id.startsWith('temp:') || oldMsg.metadata?.sendStatus === 'sending';
                if (oldIsTemp) {
                  return {
                    ...incoming,
                    replyTo: incoming.replyTo || oldMsg.replyTo || null,
                  };
                }
                if (incoming.isRecalled && !oldMsg.isRecalled) {
                  return incoming;
                }
                const oldIsFallback =
                  !oldMsg.personaId?.name ||
                  oldMsg.personaId.name === '旅人' ||
                  !oldMsg.personaId.avatar;
                const incomingIsRich = Boolean(
                  incoming.personaId?.name && incoming.personaId.name !== '旅人'
                );
                if (!oldIsFallback || !incomingIsRich) {
                  return oldMsg;
                }
                return incoming;
              },
            });

            if (updated !== prev) {
              scheduleCacheMessages(targetRoomId, updated);
            }

            const trimmedResult = trimMessagesForMemory(updated, {
              isAtBottom: isAtBottomRef.current,
              maxMessages: MAX_IN_MEMORY_MESSAGES,
              targetCount: TRIM_TARGET_MESSAGES,
            });
            if (trimmedResult.trimmed && trimmedResult.newOldestDate) {
              setOldestMessageDate(trimmedResult.newOldestDate);
              setHasMoreMessages(true);
            }
            return trimmedResult.messages;
          });
        }

        if (isAtBottomRef.current) {
          void roomApi.markRead(targetRoomId).catch(() => {});
        }
      } catch (err) {
        console.warn('[ChatHome] 重连增量补齐消息失败:', err);
      }
    };

    let lastResyncAtMs = 0;
    const handleReconnect = (payload?: { roomId?: string }) => {
      const activeRoomId = currentRoomIdRef.current;
      if (!activeRoomId) return;
      if (payload?.roomId && payload.roomId !== activeRoomId) return;
      const now = Date.now();
      if (shouldThrottleResync(lastResyncAtMs, now)) return;
      lastResyncAtMs = now;
      void catchupRoomMessagesAfterReconnect(activeRoomId);
    };

    const handleWakeOrOnlineResync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      handleReconnect();
    };

    const handleUserTyping = (data: {
      roomId?: string;
      personaId?: string;
      personaName?: string;
      isTyping?: boolean;
    }) => {
      const activeRoom = selectedRoomRef.current;
      const activePersona = selectedPersonaRef.current;
      if (
        data.roomId === activeRoom?._id &&
        data.personaId &&
        data.personaId !== activePersona?._id
      ) {
        const typingPersonaId = data.personaId;
        setTypingUsers((prev) => {
          const updated = { ...prev };
          if (data.isTyping) {
            updated[typingPersonaId] = { name: data.personaName || '', timestamp: Date.now() };
          } else {
            delete updated[typingPersonaId];
          }
          return updated;
        });
      }
    };

    const handleRoomOnlineCount = () => {
      // 全局数据自动更新
    };

    const handleRedpacketSent = (data: {
      type?: string;
      redPacketId?: string;
      senderPersonaId?: string;
      senderPersonaName?: string;
      totalAmount?: number;
      count?: number;
      remainingCount?: number;
      message?: string;
      targetPersonaId?: string;
      createdAt?: string;
    }) => {
      const activeRoom = selectedRoomRef.current;
      const redpacketMessage = {
        _id: `temp_redpacket_${Date.now()}_${Math.random()}`,
        content: JSON.stringify({
          type: data.type || 'redpacket',
          redPacketId: data.redPacketId,
          senderName: data.senderPersonaName,
          redPacketType: data.type,
          totalAmount: data.totalAmount,
          count: data.count,
          remainingCount: data.remainingCount,
          message: data.message,
          targetPersonaName: data.targetPersonaId || undefined,
          createdAt: data.createdAt,
          status: 'active',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }),
        isAction: false,
        createdAt: data.createdAt || new Date().toISOString(),
        roomId: activeRoom?._id || '',
        personaId: {
          _id: data.senderPersonaId || '',
          name: data.senderPersonaName || '',
          displayName: data.senderPersonaName || '',
          avatar: undefined,
        },
        userId: { _id: '' },
      };

      setMessages((prev) => [...prev, redpacketMessage]);
    };

    const handleRedpacketClaimed = (data: {
      redPacketId?: string;
      remainingCount?: number;
      isFinished?: boolean;
    }) => {
      if (!data.redPacketId) return;
      const targetId = data.redPacketId;
      setMessages((prev) => {
        let changed = false;
        const next = prev.map((msg) => {
          if (msg.content && msg.content.includes(targetId) && isRedPacketMessage(msg.content)) {
            try {
              const content = JSON.parse(msg.content);
              if (content.redPacketId === targetId) {
                content.remainingCount = data.remainingCount;
                if (data.isFinished) content.status = 'finished';
                changed = true;
                return { ...msg, content: JSON.stringify(content) };
              }
            } catch {
              // ignore
            }
          }
          return msg;
        });
        return changed ? next : prev;
      });
    };

    const handleRedpacketFinished = (data: { redPacketId?: string }) => {
      if (!data.redPacketId) return;
      const targetId = data.redPacketId;
      setMessages((prev) => {
        let changed = false;
        const next = prev.map((msg) => {
          if (msg.content && msg.content.includes(targetId) && isRedPacketMessage(msg.content)) {
            try {
              const content = JSON.parse(msg.content);
              if (content.redPacketId === targetId) {
                content.status = 'finished';
                content.remainingCount = 0;
                changed = true;
                return { ...msg, content: JSON.stringify(content) };
              }
            } catch {
              // ignore
            }
          }
          return msg;
        });
        return changed ? next : prev;
      });
    };

    socketService.onNewMessage(handleNewMessage);
    socketService.on('message-recalled', handleMessageRecalled);
    socketService.on('message-deleted', handleMessageDeleted);
    socketService.on('reconnect', handleReconnect);
    socketService.on('room-channel-resync', handleReconnect);
    window.addEventListener('online', handleWakeOrOnlineResync);
    window.addEventListener(APP_RESUME_EVENT, handleWakeOrOnlineResync);
    socketService.on('user-typing', handleUserTyping);
    socketService.onRoomOnlineCount(handleRoomOnlineCount);
    socketService.on('redpacket-sent', handleRedpacketSent);
    socketService.on('redpacket-claimed', handleRedpacketClaimed);
    socketService.on('redpacket-finished', handleRedpacketFinished);

    return () => {
      if (incomingFlushTimer !== null) {
        window.clearTimeout(incomingFlushTimer);
        incomingFlushTimer = null;
      }
      incomingQueue = [];
      socketService.offNewMessage(handleNewMessage);
      socketService.off('message-recalled', handleMessageRecalled);
      socketService.off('message-deleted', handleMessageDeleted);
      socketService.off('reconnect', handleReconnect);
      socketService.off('room-channel-resync', handleReconnect);
      window.removeEventListener('online', handleWakeOrOnlineResync);
      window.removeEventListener(APP_RESUME_EVENT, handleWakeOrOnlineResync);
      socketService.off('user-typing', handleUserTyping);
      socketService.offRoomOnlineCount(handleRoomOnlineCount);
      socketService.off('redpacket-sent', handleRedpacketSent);
      socketService.off('redpacket-claimed', handleRedpacketClaimed);
      socketService.off('redpacket-finished', handleRedpacketFinished);
    };
  }, [authChecked, user?.uid, user?._id, scheduleCacheMessages, isAtBottomRef]);

  useEffect(() => {
    const roomIdStr = selectedRoom?._id;
    const uidStr = user?.uid;

    if (!roomIdStr || !uidStr) return;

    initialScrollSettledRef.current = false;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setHasMoreMessages(true);
      setIsLoadingMore(false);
      setOldestMessageDate(null);
      void loadInitialMessages();
    });

    return () => {
      active = false;
      if (roomIdStr) {
        socketService.leaveRoom(roomIdStr);
      }
    };
  }, [selectedRoom?._id, user?.uid, loadInitialMessages]);

  // ========== 选择房间等 ==========
  const handleSelectRoom = useCallback(async (room: Room) => {
    navigate(`/chat/${room._id}`);
  }, [navigate]);

  const handleBackToList = useCallback(() => { 
    setShowChatWindow(false); 
    setSelectedPrivateChat(null);
    setSelectedRoom(null);
    setReplyToMessage(null);
    setAiSuggestion(null);
    navigate(showUserList ? '/chat?tab=private' : '/chat');
  }, [navigate, showUserList]);

  const handleLeaveRoom = async () => {
    if (!selectedRoom) return;
    const leavingRoomId = selectedRoom._id;
    const uid = user?.uid || user?._id;
    toast.custom((t) => (
      <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 max-w-sm mx-4 border border-gray-100 dark:border-gray-700 ${t.visible ? 'animate-in fade-in slide-in-from-bottom-2' : 'animate-out fade-out slide-out-to-bottom-2'}`}>
        <p className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">退出群聊</p>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">确定要退出「{selectedRoom.name}」吗？</p>
        <div className="flex gap-3">
          <button onClick={() => toast.dismiss(t.id)} className="flex-1 py-2 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition">取消</button>
          <button onClick={async () => {
            toast.dismiss(t.id);
            try {
              if (uid) {
                const { error: leaveErr } = await supabase
                  .from('room_members')
                  .delete()
                  .eq('room_id', leavingRoomId)
                  .eq('user_id', uid);
                if (leaveErr) throw leaveErr;
              }
              toast.success('已退出群聊');
              socketService.leaveRoom(leavingRoomId);
              currentRoomIdRef.current = null;
              setSelectedRoom(null);
              setMessages([]);
              setReplyToMessage(null);
              setAiSuggestion(null);
              setShowChatWindow(false);
              if (refreshRooms) {
                await refreshRooms();
              }
              navigate('/chat', { replace: true });
            } catch (err: unknown) {
              toast.error(err instanceof Error ? err.message : '退出群聊失败');
            }
          }} className="flex-1 py-2 bg-red-500 text-white rounded-xl hover:bg-red-600 transition shadow-md">确定退出</button>
        </div>
      </div>
    ), { duration: Infinity });
  };

  const handleReport = () => toast('举报功能开发中，请通过邮件联系我们：zhoyi.lee@gmail.com', { icon: '📧', duration: 5000 });

  // 缓存侧边栏筛选结果，避免高频新消息到达时反复遍历群聊与好友列表
  const sidebarSearchQuery = sidebarSearch.trim().toLowerCase();
  const sidebarFilteredLists = useMemo(() => {
    const q = sidebarSearchQuery;
    const roomList = (rooms || []).filter((r) => !q || r.name.toLowerCase().includes(q));
    const pendingRoomList = (pendingRooms || []).filter(
      (r) => !q || r.name.toLowerCase().includes(q)
    );
    const friendList = (friends || []).filter((f) => {
      const name = (f.friend?.displayName || f.friend?.name || '').toLowerCase();
      return !q || name.includes(q);
    });
    const aiPartners = friendList.filter(
      (f) => f.friend?.category === 'ai' || f.friend?._id === OFFICIAL_WEIMING_PERSONA_ID
    );
    const humanFriends = friendList.filter(
      (f) => !(f.friend?.category === 'ai' || f.friend?._id === OFFICIAL_WEIMING_PERSONA_ID)
    );
    return { roomList, pendingRoomList, friendList, aiPartners, humanFriends };
  }, [rooms, pendingRooms, friends, sidebarSearchQuery]);

  if (!authChecked) return <div className="min-h-[100dvh] bg-slate-950 flex items-center justify-center"><div className="text-white/70 text-base font-medium">正在加载万物阁...</div></div>;
  if (error) return <div className="h-[100dvh] flex items-center justify-center bg-gray-50 dark:bg-gray-900"><div className="text-center"><div className="text-6xl mb-4">😢</div><p className="text-red-500 mb-6">{error}</p><button onClick={() => setError('')} className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-6 py-3 rounded-xl shadow-md hover:shadow-lg transition">重试</button></div></div>;

  // ========== 渲染函数 ==========
  const renderChatList = () => {
    const q = sidebarSearchQuery;
    const { roomList, pendingRoomList, aiPartners, humanFriends } = sidebarFilteredLists;
    
    return (
      <div className="h-full flex flex-col bg-white dark:bg-gray-900">
        <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          <div className="bg-gray-100 dark:bg-gray-800 rounded-full px-4 py-2.5 flex items-center text-gray-400">
            <Search className="w-4 h-4 mr-2 flex-shrink-0" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder={showUserList ? '搜索 AI 伙伴或好友' : '搜索已加入的群聊'}
              className="bg-transparent flex-1 min-w-0 outline-none text-gray-600 dark:text-gray-300 placeholder-gray-400 text-base sm:text-sm"
            />
            {sidebarSearch && (
              <button
                type="button"
                onClick={() => setSidebarSearch('')}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 ml-1"
                aria-label="清空搜索"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {!showUserList ? (
          <div className="px-4 py-2 flex items-center gap-2 flex-shrink-0">
            <button onClick={() => setShowCreateRoom(true)} className="flex-1 min-h-[40px] bg-gradient-to-r from-blue-500 to-cyan-500 text-white py-2 px-3 rounded-xl hover:from-blue-600 hover:to-cyan-600 transition flex items-center justify-center gap-1.5 shadow-md text-xs sm:text-sm font-medium whitespace-nowrap">
              <Plus className="w-4 h-4" />
              创建聊天室
            </button>
            <button
              type="button"
              onClick={() => navigate('/search?tab=room')}
              className="min-h-[40px] px-3 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium whitespace-nowrap"
              title="搜索并加入公开群聊"
            >
              <Compass className="w-4 h-4 text-sky-500" />
              发现公开群
            </button>
          </div>
        ) : (
          <div className="px-4 py-2 space-y-2 flex-shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddFriendModal(true)}
                className="flex-1 min-h-[38px] bg-gradient-to-r from-sky-500 to-cyan-500 text-white py-2 px-3 rounded-xl hover:from-sky-600 hover:to-cyan-600 transition flex items-center justify-center gap-1.5 shadow-sm text-xs sm:text-sm font-medium whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                添加好友
              </button>
              <button
                type="button"
                onClick={() => setShowFriendRequestsModal(true)}
                className="relative min-h-[38px] px-3 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium whitespace-nowrap"
              >
                <BellRing className="w-4 h-4 text-sky-500" />
                申请
                {friendRequestCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.5 text-[10px] leading-none rounded-full bg-rose-500 text-white font-bold">
                    {friendRequestCount > 99 ? '99+' : friendRequestCount}
                  </span>
                )}
              </button>
            </div>
            {isMobile && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPrivateChat(null);
                  setShowChatWindow(true);
                }}
                className="w-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition flex items-center justify-center gap-2 text-xs font-medium"
              >
                <Users className="w-4 h-4 text-sky-500" />
                <span>打开好友与 AI 管理中心</span>
              </button>
            )}
          </div>
        )}
        
        <div className="flex border-b border-gray-200 dark:border-gray-800 flex-shrink-0">
          <button 
            onClick={() => { 
              setShowUserList(false); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(false);
              navigate('/chat');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${!showUserList ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <MessageCircle className="w-4 h-4 inline mr-1" />
            群聊
            {!showUserList && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" />}
          </button>
          <button 
            onClick={() => { 
              setShowUserList(true); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(false);
              navigate('/chat?tab=private');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${showUserList ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <Users className="w-4 h-4 inline mr-1" />
            私聊
            {showUserList && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" />}
          </button>
        </div>
        
        <div className="tour-room-list flex-1 min-h-0 overflow-y-auto">
          {!showUserList && !loading && roomList.length === 0 && pendingRoomList.length === 0 && (
            <div className="text-center py-12 flex flex-col items-center gap-3 px-4">
              <svg className="w-20 h-20 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              <p className="text-gray-400 dark:text-gray-500 text-sm">{q ? '未找到匹配群聊' : '还没有加入任何聊天室'}</p>
              {!q && (
                <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/search?tab=room')}
                    className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-4 py-2 rounded-xl text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                  >
                    去搜索发现公开群
                  </button>
                  <button onClick={() => setShowCreateRoom(true)} className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-4 py-2 rounded-xl text-sm font-medium hover:shadow-lg transition shadow-md">创建新聊天室 →</button>
                </div>
              )}
            </div>
          )}
          {!showUserList && roomList.length > 0 && (
            roomList.map(room => (
              <div 
                key={room._id} 
                onClick={() => handleSelectRoom(room)} 
                className={`px-4 py-3.5 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer border-b border-gray-100 dark:border-gray-800 active:bg-gray-100 transition ${selectedRoom?._id === room._id && !isMobile ? 'bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-200 dark:ring-sky-800/60' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <div className="relative flex-shrink-0">
                    {room.avatar ? (
                      <img
                        src={room.avatar}
                        alt={room.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover shadow-md border border-slate-200/70 dark:border-slate-700/70"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center text-white font-bold text-lg shadow-md">
                        {room?.name?.charAt(0) || '?'}
                      </div>
                    )}
                    {room.onlineCount ? (
                      <div className="absolute -bottom-1 -right-1 bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full border-2 border-white dark:border-gray-900 font-medium">
                        {room.onlineCount}
                      </div>
                    ) : null}
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="font-medium text-gray-800 dark:text-gray-200 truncate">{room.name}</h3>
                        {room.unreadCount > 0 ? (
                          <span className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0">
                            {room.unreadCount > 99 ? '99+' : room.unreadCount}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs text-gray-400 ml-2 flex-shrink-0">{room.messageCount || 0} 条</span>
                    </div>
                    
                    {room.lastMessage ? (
                      <div className="mt-0.5 flex items-center gap-1 min-w-0">
                        {(room.hasUnreadMention || (room.unreadMentionCount ?? 0) > 0) && (
                          <span className="text-xs font-semibold text-red-500 dark:text-red-400 flex-shrink-0">
                            [有人@我]
                          </span>
                        )}
                        {room.lastMessage.isAction ? (
                          <p className="text-xs text-purple-500 dark:text-purple-400 truncate min-w-0">
                            * {room.lastMessage.senderName} {applyRoomWordFilter(room.lastMessage.content, room.bannedWords)} *
                          </p>
                        ) : (
                          <p className="text-xs text-gray-400 truncate min-w-0">
                            <span className="font-medium text-gray-500 dark:text-gray-400">{room.lastMessage.senderName}:</span>{' '}
                            {(() => {
                              const filtered = applyRoomWordFilter(room.lastMessage.content, room.bannedWords);
                              return filtered.length > 35 ? filtered.substring(0, 35) + '...' : filtered;
                            })()}
                          </p>
                        )}
                      </div>
                    ) : (room.hasUnreadMention || (room.unreadMentionCount ?? 0) > 0) ? (
                      <p className="text-xs font-semibold text-red-500 dark:text-red-400 mt-0.5">[有人@我]</p>
                    ) : (
                      <p className="text-xs text-gray-400 mt-0.5">暂无消息</p>
                    )}
                    
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-gray-400">
                      {room.creatorAvatar && (
                        <img
                          src={room.creatorAvatar}
                          alt={room.creatorName || '群主'}
                          referrerPolicy="no-referrer"
                          className="w-3.5 h-3.5 rounded-full object-cover shrink-0 border border-gray-200 dark:border-gray-700"
                        />
                      )}
                      <span className="truncate">群主: {room.creatorName || '星海群主'}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}

          {!showUserList && pendingRoomList.length > 0 && (
            <div className="border-t border-gray-100 dark:border-gray-800 bg-amber-50/40 dark:bg-amber-950/10">
              <div className="px-4 py-2 flex items-center justify-between text-xs font-semibold text-amber-700 dark:text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  待审批加入的群聊
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-[11px]">
                  {pendingRoomList.length}
                </span>
              </div>
              {pendingRoomList.map((room) => (
                <div
                  key={`pending-${room._id}`}
                  onClick={() => navigate(`/join/${room._id}`)}
                  className="px-4 py-3 hover:bg-amber-50/80 dark:hover:bg-amber-950/25 cursor-pointer border-t border-amber-100/70 dark:border-amber-900/30 transition flex items-center gap-3"
                >
                  {room.avatar ? (
                    <img
                      src={room.avatar}
                      alt={room.name}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover shrink-0 border border-amber-200 dark:border-amber-800"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white font-bold text-sm shrink-0">
                      {room?.name?.charAt(0) || '?'}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">
                        {room.name}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 shrink-0">
                        待审核
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                      点击查看申请进度或撤回申请
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showUserList && (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {aiPartners.length > 0 && (
                <div>
                  <div className="px-4 py-2 bg-sky-50/60 dark:bg-sky-950/30 text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    <span>AI 专属伙伴</span>
                  </div>
                  {aiPartners.map((item) => {
                    const target = item.friend;
                    if (!target) return null;
                    const tid = target._id || target.id || '';
                    const isSelected = selectedPrivateChat?.id === tid && !isMobile;
                    const unread = dmUnreadByPersona[tid] || 0;
                    const lastMsg = lastDmByPersona[tid];
                    const frameName = getFrameNameFromUrl(target.avatarFrame || target.equipped?.avatarFrame);
                    return (
                      <div
                        key={`ai-${tid || item.id || item._id}`}
                        onClick={() => {
                          if (isMobile) setShowChatWindow(true);
                          navigate(`/private-chat/${tid}`);
                        }}
                        className={`px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition ${
                          isSelected ? 'bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-200 dark:ring-sky-800/60' : ''
                        }`}
                      >
                        <AvatarFrame
                          avatarUrl={target.avatar || DEFAULT_AVATAR_URL}
                          frameName={frameName}
                          size="sm"
                          className="flex-shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate">
                                {target.displayName || target.name}
                              </span>
                              <RoleIdentityBadges
                                category={target.category || 'ai'}
                                roleMode={target.roleMode}
                                aiOrigin={target.aiOrigin}
                                instanceNumber={target.instanceNumber}
                                sameNameNumber={target.sameNameNumber}
                              />
                            </div>
                            {unread > 0 && (
                              <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0">
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </div>
                          {(lastMsg?.content || target.signature || target.description) && (
                            <p className="text-xs text-gray-400 truncate mt-0.5">
                              {lastMsg?.content || target.signature || target.description}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {humanFriends.length > 0 && (
                <div>
                  <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    角色好友 ({humanFriends.length})
                  </div>
                  {humanFriends.map((item) => {
                    const target = item.friend;
                    if (!target) return null;
                    const tid = target._id || target.id || '';
                    const isSelected = selectedPrivateChat?.id === tid && !isMobile;
                    const unread = dmUnreadByPersona[tid] || 0;
                    const lastMsg = lastDmByPersona[tid];
                    const frameName = getFrameNameFromUrl(target.avatarFrame || target.equipped?.avatarFrame);
                    return (
                      <div
                        key={`fr-${tid || item.id || item._id}`}
                        onClick={() => {
                          if (isMobile) setShowChatWindow(true);
                          navigate(`/private-chat/${tid}`);
                        }}
                        className={`px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition ${
                          isSelected ? 'bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-200 dark:ring-sky-800/60' : ''
                        }`}
                      >
                        <AvatarFrame
                          avatarUrl={target.avatar || DEFAULT_AVATAR_URL}
                          frameName={frameName}
                          size="sm"
                          className="flex-shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate">
                                {target.displayName || target.name}
                              </span>
                              <RoleIdentityBadges
                                category={target.category}
                                roleMode={target.roleMode}
                                aiOrigin={target.aiOrigin}
                                instanceNumber={target.instanceNumber}
                                sameNameNumber={target.sameNameNumber}
                              />
                            </div>
                            {unread > 0 && (
                              <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0">
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </div>
                          {(lastMsg?.content || target.signature || target.description) && (
                            <p className="text-xs text-gray-400 truncate mt-0.5">
                              {lastMsg?.content || target.signature || target.description}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {aiPartners.length === 0 && humanFriends.length === 0 && (
                <div className="text-center py-10 px-4 text-sm text-gray-400 dark:text-gray-500">
                  {q ? '未找到匹配好友或 AI 伙伴' : '点击上方「添加好友」或右侧好友面板开始聊天'}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderChatWindow = () => {
    if (isMobile && !showChatWindow && !isMiniBubbleMode) return null;

    if (selectedPrivateChat) {
      return (
        <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-sm text-slate-400">正在加载私聊...</div>}>
          <LazyPrivateChat
            isOpen={true}
            embedded={true}
            miniMode={isMiniBubbleMode}
            onClose={() => {
              setSelectedPrivateChat(null);
              handleBackToList();
            }}
            targetPersonaId={selectedPrivateChat.id}
            targetPersonaName={selectedPrivateChat.name}
            targetPersonaAvatar={selectedPrivateChat.avatar}
            targetPersonaNumber={selectedPrivateChat.number}
          />
        </Suspense>
      );
    }

    if (showUserList) {
      return (
        <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-sm text-slate-400">正在加载联系人...</div>}>
          <LazyFriendList 
            onSelectFriend={(personaId) => {
              setShowUserList(true);
              if (isMobile) {
                setShowChatWindow(true);
              }
              navigate(`/private-chat/${personaId}`);
            }}
            onClose={() => setShowUserList(false)}
          />
        </Suspense>
      );
    }
    
    if (!selectedRoom) {
      return (
        <div className="h-full flex flex-col items-center justify-center gap-3 px-4 text-center text-gray-400">
          <p className="text-sm">选择一个聊天室开始聊天</p>
          {isMobile && (
            <button
              type="button"
              onClick={handleBackToList}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 text-white text-sm font-medium hover:bg-sky-600 transition cursor-pointer shadow-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>返回会话列表</span>
            </button>
          )}
        </div>
      );
    }
    
    const headerStyle = (() => {
      if (!selectedRoom?.headerBg) return {};
      const bg = selectedRoom.headerBg;
      if (bg.startsWith('#') || bg.startsWith('rgb') || bg.startsWith('linear-gradient')) {
        return { background: bg };
      }
      if (bg.startsWith('http') || bg.startsWith('/')) {
        return { backgroundImage: `url(${bg})`, backgroundSize: 'cover', backgroundPosition: 'center' };
      }
      return {};
    })();

    const hasCustomBg = !!selectedRoom?.headerBg;
    const headerClass = (() => {
      if (!selectedRoom?.headerBg) return 'bg-white/90 dark:bg-gray-800/90 border-b border-gray-100 dark:border-gray-700';
      const bg = selectedRoom.headerBg;
      if (bg.startsWith('#') || bg.startsWith('rgb') || bg.startsWith('linear-gradient') || bg.startsWith('http') || bg.startsWith('/')) {
        return 'text-white border-b border-white/10 shadow-lg';
      }
      return `${bg} text-white border-b border-white/10 shadow-lg`; // e.g. Tailwind gradients
    })();

    const accentStyle = (() => {
      if (!selectedRoom?.accentColor) return {};
      return { color: selectedRoom.accentColor };
    })();

    const accentBgStyle = (() => {
      if (!selectedRoom?.accentColor) return {};
      return { backgroundColor: selectedRoom.accentColor };
    })();

    // filteredMessages 已在组件顶层通过 useMemo 缓存，保持引用稳定

    return (
      <div className="h-full min-h-0 min-w-0 flex flex-col bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
        <div style={headerStyle} className={`tour-room-header backdrop-blur-xl px-2.5 sm:px-4 py-2 sm:py-2 flex items-center gap-2 sm:gap-3 flex-shrink-0 shadow-sm transition-all duration-300 ${headerClass}`}>
          {isMobile && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleBackToList();
              }}
              aria-label="返回会话列表"
              title="返回会话列表"
              className={`relative z-10 shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center p-2 rounded-full transition cursor-pointer ${hasCustomBg ? 'hover:bg-white/10' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <svg className={`w-5 h-5 ${hasCustomBg ? 'text-white' : 'text-gray-600 dark:text-gray-300'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )}
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-shrink-0">
              {selectedRoom?.avatar ? (
                <img
                  src={selectedRoom.avatar}
                  alt={selectedRoom.name}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover shadow-md border border-white/40"
                />
              ) : (
                <div 
                  style={accentBgStyle} 
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-white font-bold shadow-md ${!selectedRoom?.accentColor ? 'bg-gradient-to-br from-blue-400 to-cyan-500' : ''}`}
                >
                  {selectedRoom?.name?.charAt(0) || '?'}
                </div>
              )}
              {selectedRoom?.onlineCount ? <div className="absolute -bottom-1 -right-1 bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full border-2 border-white dark:border-gray-800">{selectedRoom.onlineCount}</div> : null}
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <h2 className={`font-medium text-sm sm:text-[15px] leading-tight truncate ${hasCustomBg ? 'text-white font-bold' : 'text-gray-800 dark:text-gray-200'}`} style={!hasCustomBg ? accentStyle : {}}>
                {selectedRoom?.name || '请选择聊天室'}
              </h2>
              <button 
                onClick={() => setShowPersonaQuickSwitch(true)}
                className={`text-xs truncate max-w-full transition flex items-center gap-1 ${hasCustomBg ? 'text-white/80 hover:text-white' : 'text-gray-500 dark:text-gray-400 hover:text-blue-500'}`}
              >
                {selectedPersona ? (
                  <>
                    <span className="truncate">发言: {formatPersonaNameWithNumber(selectedPersona)}</span>
                    <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </>
                ) : (
                  <>
                    <span className="truncate">未选入群角色</span>
                    <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </>
                )}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {selectedRoom && (
              <button 
                onClick={() => {
                  setShowSearchBar(!showSearchBar);
                  if (showSearchBar) setSearchQuery('');
                }} 
                className={`min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center p-2 sm:p-1.5 rounded-full transition ${showSearchBar ? (hasCustomBg ? 'bg-white/20 text-white' : 'bg-blue-100 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400') : (hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400')}`} 
                title="搜索当前房间消息"
              >
                <Search className="w-5 h-5 sm:w-[18px] sm:h-[18px]" />
              </button>
            )}
            {selectedRoom && (isRoomAdmin || isRoomOwner) && (
              <button onClick={() => navigate(`/room/${selectedRoom._id}/pending`)} className={`min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center p-2 sm:p-1.5 rounded-full transition relative ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'}`} title="待审核申请">
                <svg className="w-5 h-5 sm:w-[18px] sm:h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                {pendingCount > 0 && <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">{pendingCount > 99 ? '99+' : pendingCount}</span>}
              </button>
            )}
            {isMiniBubbleMode && selectedRoom && (
              <button
                type="button"
                onClick={async () => {
                  const fullRoute = `/chat/${selectedRoom._id}`;
                  const opened = await nativeChatReplyBridge.openFullChatFromBubble(fullRoute);
                  if (!opened) {
                    navigate(fullRoute, { replace: true });
                  }
                }}
                className={`min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-full transition cursor-pointer ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-sky-600 dark:text-sky-400'}`}
                title="展开到完整聊天"
                aria-label="展开到完整聊天"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            )}
            {selectedRoom && (
              <button onClick={() => setShowRoomMenu(!showRoomMenu)} className={`min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center p-2 sm:p-1.5 rounded-full transition ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'}`} title="群菜单">
                <svg className="w-5 h-5 sm:w-[18px] sm:h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" /></svg>
              </button>
            )}
          </div>
        </div>

        {/*置顶消息 Banner */}
        {selectedRoom && pinnedMessages.length > 0 && (
          <div className="bg-amber-500/5 dark:bg-amber-500/10 border-b border-amber-500/10 px-4 py-2 flex items-center justify-between text-xs text-amber-700 dark:text-amber-400 gap-3 flex-shrink-0 animate-fadeIn select-none">
            <div className="flex items-center gap-2 min-w-0">
              <span className="bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 p-1 rounded-md flex-shrink-0">
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" /></svg>
              </span>
              <div className="truncate">
                <span className="font-bold">置顶消息: </span>
                <span>{applyRoomWordFilter(pinnedMessages[pinnedMessages.length - 1].content, selectedRoom?.bannedWords)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button 
                onClick={handleJumpToPinnedMessage}
                className="text-[10px] bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 rounded transition"
              >
                定位
              </button>
              {(isRoomAdmin || isRoomOwner) && (
                <button 
                  onClick={() => handleUnpinMessage(pinnedMessages[pinnedMessages.length - 1].messageId)} 
                  className="text-[10px] text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 px-2 py-0.5 rounded transition"
                >
                  取消置顶
                </button>
              )}
            </div>
          </div>
        )}

        {/* 局部搜索区域 */}
        {showSearchBar && (
          <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800 border-b border-gray-150 dark:border-gray-700 flex items-center gap-2 flex-shrink-0 animate-fadeIn">
            <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="在当前房间消息记录中搜索..." 
              className="flex-1 min-w-0 bg-transparent border-none outline-none text-base sm:text-xs text-gray-700 dark:text-gray-200"
              autoFocus
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        <div className="flex-1 relative flex flex-col min-h-0 overflow-hidden">
          {isLoadingMore && (
            <div
              className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 rounded-full bg-white/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-700/70 px-3 py-1.5 shadow-sm backdrop-blur-xl text-xs font-medium text-slate-600 dark:text-slate-300"
              role="status"
              aria-live="polite"
            >
              <RefreshCw className="w-3.5 h-3.5 text-sky-500 animate-spin" />
              <span>正在加载更早的消息...</span>
            </div>
          )}
          <div 
            ref={handleMessagesContainerRef}
            className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y [overflow-anchor:none] min-h-0 p-3 sm:px-5 sm:py-3.5 bg-inherit"
          >
            <div ref={handleMessagesContentRef} className="min-h-full">

            {selectedRoom && !isLoadingMore && !hasMoreMessages && (() => {
              const oldestMs = oldestMessageDate ? Date.parse(oldestMessageDate) : Date.now();
              const isPast30Days = Date.now() - oldestMs >= CLOUD_RETENTION_MS - 24 * 60 * 60 * 1000;
              const assistPeers = p2pPeers.filter((p) => p.allowAssist && p.hasArchive);
              const rangeSession = p2pSessions.find((s) => s.mode === 'range') || null;
              const boundaryIso = oldestMessageDate || new Date(Date.now() - CLOUD_RETENTION_MS).toISOString();
              return (
                <div className="mx-auto max-w-md bg-white/85 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 text-center space-y-2 shadow-sm">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <History className="w-3.5 h-3.5 text-sky-500" />
                    <span>
                      {isPast30Days
                        ? '已到达 30 天云端保留边界'
                        : '云端及本地暂未见更早历史'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {oldestMessageDate
                      ? `当前最早记录：${new Date(oldestMessageDate).toLocaleString()} · 本地已持久归档 ${localArchiveStats?.count || messages.length} 条`
                      : `本地已持久归档 ${localArchiveStats?.count || messages.length} 条`}
                  </p>
                  {rangeSession && (
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded-xl p-2.5 text-left space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        <span className="flex items-center gap-1">
                          {rangeSession.status === 'timeout' || rangeSession.status === 'failed' ? (
                            <WifiOff className="w-3.5 h-3.5 text-amber-500" />
                          ) : (
                            <RefreshCw className="w-3 h-3 text-sky-500 animate-spin" />
                          )}
                          <span>
                            {rangeSession.status === 'completed'
                              ? `已从匿名协助节点补拉 ${rangeSession.insertedMessages} 条缺失记录`
                              : rangeSession.status === 'timeout' || rangeSession.status === 'failed'
                              ? '匿名补拉连接超时/中断'
                              : `正在从匿名协助节点补拉（${rangeSession.completedChunks}/${Math.max(1, rangeSession.totalChunks)} 片）`}
                          </span>
                        </span>
                      </div>
                      {rangeSession.errorMessage && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                          {rangeSession.errorMessage}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-center gap-2 pt-0.5 flex-wrap">
                    <button
                      type="button"
                      disabled={isRequestingBackfill || assistPeers.length === 0}
                      onClick={() => {
                        void handleRequestMissingRange(boundaryIso);
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold disabled:opacity-45 transition inline-flex items-center gap-1.5"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>
                        {assistPeers.length > 0
                          ? `匿名补拉缺失历史 (${assistPeers.length} 个节点)`
                          : '暂无在线匿名协助节点'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowArchiveModal(true)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition inline-flex items-center gap-1.5"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>历史归档与匿名补位</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            <ChatOriginProvider
              value={
                selectedRoom
                  ? {
                      route: `/chat/${selectedRoom._id}`,
                      label: selectedRoom.name,
                      type: 'room',
                      roomId: selectedRoom._id,
                    }
                  : null
              }
            >
              <MessageList 
                ref={messageListRef}
                messages={filteredMessages} 
                user={user} 
                currentUserId={uKey || initialIdentityFallback.currentUserId}
                myPersonaIds={myPersonaIdSet}
                selectedPersona={selectedPersona} 
                isMobile={isMobile} 
                navigate={navigate}
                onMessagesChange={handleMessagesChange}
                onReply={handleReply}
                onRecall={handleRecall}
                onDeleteSelf={handleDeleteSelf}
                onOpenRedPacket={handleOpenRedPacket}
                lastSeenAt={lastSeenAt}
                roomId={selectedRoom?._id}
                initialUnreadCount={initialUnreadCount}
                messagesContainerRef={messagesContainerRef}
                pinnedMessages={pinnedMessages}
                onPinMessage={handlePinMessage}
                onUnpinMessage={handleUnpinMessage}
                isRoomAdmin={isRoomAdmin}
                isRoomOwner={isRoomOwner}
                initialLoadEpoch={initialLoadEpoch}
                onInitialScrollSettled={handleInitialScrollSettled}
                getSavedScrollAnchor={getSavedRoomScrollAnchor}
                onScrollMetricsChange={handleMessageListMetricsChange}
                roomBannedWords={selectedRoom?.bannedWords}
                roomAllowSensitiveImages={Boolean(selectedRoom?.allowSensitiveImages)}
                onOpenImageLightbox={handleOpenImageLightbox}
                onOpenPat={handleOpenPat}
                onJumpToMessage={handleJumpToMessage}
                isPrependingRef={isPrependingRef}
                roomMemberPersonas={roomMemberPersonas}
                roomAiMembers={roomAiMembers}
              />
            </ChatOriginProvider>
            </div>
          </div>

          {/* Floating Actions for Navigation */}
          <div className="absolute bottom-4 right-4 z-20 flex flex-col gap-2 items-end">
            {initialUnreadCount > 0 && lastSeenAt && (
              <button
                onClick={handleJumpToLastRead}
                className="flex items-center gap-1.5 bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold px-3 py-2 rounded-full shadow-lg transition-all transform hover:scale-105 active:scale-95 select-none border border-red-400/30"
                title="跳转到上次阅读位置"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                </svg>
                <span>{initialUnreadCount} 条新消息</span>
              </button>
            )}

            {showScrollBottomBtn && (
              <button
                type="button"
                data-testid="scroll-to-bottom-btn"
                onClick={handleScrollToBottom}
                className="p-2.5 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white rounded-full shadow-lg border border-gray-100 dark:border-gray-700 transition-all transform hover:scale-110 active:scale-90 flex items-center justify-center select-none"
                title="回到最底部"
                aria-label="回到最底部"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 13l-7 7-7-7" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {replyToMessage && (() => {
          const rPersona = typeof replyToMessage.personaId === 'object' && replyToMessage.personaId !== null ? replyToMessage.personaId : null;
          const rIsAi = Boolean(replyToMessage.metadata?.isAiReply || replyToMessage.aiPersonaId || rPersona?.isAi);
          const rSenderName = formatPersonaNameWithNumber(
            {
              name: rPersona?.name || (replyToMessage.metadata?.aiPersonaName as string) || undefined,
              displayName: rPersona?.displayName || (replyToMessage.metadata?.personaDisplayName as string) || undefined,
              category: rIsAi ? 'ai' : rPersona?.category ?? (replyToMessage.metadata?.personaCategory as string | undefined),
              roleMode: rPersona?.roleMode ?? (replyToMessage.metadata?.personaRoleMode as string | undefined),
              aiOrigin: rPersona?.aiOrigin ?? (replyToMessage.metadata?.personaAiOrigin as string | null | undefined),
              isAi: rIsAi,
              instanceNumber: rPersona?.instanceNumber ?? (replyToMessage.metadata?.personaInstanceNumber as number | null | undefined),
              sameNameNumber: rPersona?.sameNameNumber,
            },
            ''
          );
          return (
            <div className="px-4">
              <ReplyPreviewBar
                replyTo={{
                  _id: replyToMessage._id,
                  content: applyRoomWordFilter(replyToMessage.content, selectedRoom?.bannedWords),
                  type: replyToMessage.type,
                  moderationStatus: replyToMessage.moderationStatus,
                  metadata: replyToMessage.metadata,
                  senderName: rSenderName || undefined,
                  isRecalled: replyToMessage.isRecalled || false,
                  isDeleted: replyToMessage.isDeleted || false,
                  isAudio: replyToMessage.isAudio || false,
                  isEmoji: replyToMessage.isEmoji || false,
                  emojiUrl: replyToMessage.emojiUrl,
                }}
                onCancel={handleCancelReply}
              />
            </div>
          );
        })()}

        {/* 输入状态指示器 */}
        {Object.keys(typingUsers).length > 0 && (
          <div className="px-4 py-1 text-[10px] text-blue-600 dark:text-blue-400 flex items-center gap-1.5 bg-blue-500/5 dark:bg-blue-500/10 border-t border-blue-500/10 flex-shrink-0">
            <div className="flex gap-1">
              <span className="w-1 h-1 bg-blue-500 dark:bg-blue-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1 h-1 bg-blue-500 dark:bg-blue-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1 h-1 bg-blue-500 dark:bg-blue-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
            <span>
              {Object.values(typingUsers).map(u => u.name).join(', ')} 正在输入...
            </span>
          </div>
        )}

        <ChatInput
          onSendMessage={handleSendMessage}
          onSendAudio={handleSendAudio}
          onSendImage={handleSendImage}
          onOpenMusicSearch={() => setShowMusicSearch(true)}
          onOpenCodeUpload={() => setShowCodeUpload(true)}
          disabled={!selectedRoom}
          roomId={selectedRoom?._id}
          selectedPersona={selectedPersona}
          roomPersonas={roomPersonas}
          onSwitchPersona={handleSwitchRoomPersona}
          onLoadRoomPersonas={loadRoomPersonas}
          onApplyNewPersona={() => selectedRoom && navigate(`/join/${selectedRoom._id}`)}
          placeholder="输入消息... "
          aiSuggestion={aiSuggestion}
          onUseSuggestion={handleClearSuggestion}
          onGetSuggest={handleGenerateSuggest}
          speakerMode={speakerMode}
          onSpeakerModeChange={handleSpeakerModeChange}
          roomAiMembers={roomAiMembers}
          aiThinkingNames={aiThinkingNames}
          pendingReplyMention={pendingReplyMention}
          onTyping={(isTyping) => {
            if (selectedRoom && selectedPersona) {
              socketService.sendTyping(selectedRoom._id, {
                personaId: selectedPersona._id,
                personaName: formatPersonaNameWithNumber(selectedPersona),
                isTyping
              });
            }
          }}
        />
        
        {showMusicSearch && (
          <Suspense fallback={null}>
            <LazyMusicSearchModal
              isOpen={true}
              onClose={() => setShowMusicSearch(false)}
              onSelect={handleShareMusic}
              onSendLink={(url, opts) =>
                handleSendMessage(url, false, undefined, false, undefined, undefined, opts?.forcePlainLink)
              }
            />
          </Suspense>
        )}

        {showCodeUpload && (
          <Suspense fallback={null}>
            <LazyCodeUploadModal
              isOpen={true}
              onClose={() => setShowCodeUpload(false)}
              onSend={handleSendCodeBundle}
            />
          </Suspense>
        )}

        {showRedPacketModal && (
          <Suspense fallback={null}>
            <LazyRedPacketModal
              isOpen={true}
              onClose={() => setShowRedPacketModal(false)}
              roomId={selectedRoom?._id || ''}
              onSuccess={() => {}}
            />
          </Suspense>
        )}

        {chatLightbox.isOpen && (
          <Suspense fallback={null}>
            <LazyImageLightbox
              images={chatLightbox.images}
              initialIndex={0}
              isOpen={true}
              onClose={() => setChatLightbox({ isOpen: false, images: [] })}
            />
          </Suspense>
        )}

        {patPanelTarget && selectedRoom && (
          <Suspense fallback={null}>
            <LazyPatPanel
              isOpen={true}
              onClose={() => setPatPanelTarget(null)}
              targetPersonaId={patPanelTarget.id}
              targetPersonaName={patPanelTarget.name}
              targetUserId={patPanelTarget.userId}
              targetIsAi={patPanelTarget.isAi}
              targetCategory={patPanelTarget.category}
              targetRoleMode={patPanelTarget.roleMode}
              targetAiOrigin={patPanelTarget.aiOrigin}
              targetInstanceNumber={patPanelTarget.instanceNumber}
              targetSameNameNumber={patPanelTarget.sameNameNumber}
              actorName={resolveSafePatActorName({
                personaName: selectedPersona ? formatPersonaNameWithNumber(selectedPersona) : undefined,
                blockedAccountNames: [user?.username, user?.email],
                fallback: '群成员',
              })}
              roomId={selectedRoom._id}
              onSendPat={handleSendPat}
            />
          </Suspense>
        )}

        {selectedRedPacketId && showRedPacketDetail && (
          <Suspense fallback={null}>
            <LazyRedPacketDetail
              isOpen={true}
              onClose={() => {
                setShowRedPacketDetail(false);
                setSelectedRedPacketId(null);
              }}
              redPacketId={selectedRedPacketId}
              onClaimSuccess={() => {
                loadInitialMessages();
              }}
            />
          </Suspense>
        )}

        <AnimatePresence>
          {showPersonaQuickSwitch && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[10000] bg-black/50 backdrop-blur-sm"
              onClick={() => {
                setShowPersonaQuickSwitch(false);
              }}
            >
              <div 
                ref={personaSwitchPanelRef}
                className="absolute"
                style={{
                  top: isMobile ? '50%' : 'calc(4rem + 8px)',
                  bottom: 'auto',
                  left: isMobile ? '50%' : '1rem',
                  right: 'auto',
                  transform: isMobile ? 'translate(-50%, -50%)' : 'none',
                  marginTop: '0'
                }}
              >
                <Suspense fallback={null}>
                  <LazyPersonaSwitchPanel
                    personas={availablePersonas}
                    currentPersona={selectedPersona}
                    onSelect={handleQuickSwitchPersona}
                    onApplyNewPersona={() => selectedRoom && navigate(`/join/${selectedRoom._id}`)}
                    onClose={() => {
                      setShowPersonaQuickSwitch(false);
                    }}
                    position={isMobile ? 'bottom' : 'top'}
                    align="left"
                  />
                </Suspense>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const chatWindowNode = renderChatWindow();

  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden bg-inherit">
      {isMiniBubbleMode ? (
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-inherit overflow-hidden">
          {chatWindowNode}
        </div>
      ) : (
        <>
          {isDesktop && (
            <DesktopLayout>
              <div className="flex-1 min-h-0 flex min-w-0">
                <div className="w-[264px] xl:w-[296px] border-r border-gray-200 dark:border-gray-700 flex-shrink-0 flex flex-col min-h-0 bg-white dark:bg-gray-900">
                  {renderChatList()}
                </div>
                <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-inherit">
                  {chatWindowNode}
                </div>
              </div>
            </DesktopLayout>
          )}
          {isTablet && (
            <TabletLayout>
              <div className="flex-1 min-h-0 flex min-w-0">
                <div className="w-72 border-r border-gray-200 dark:border-gray-700 flex-shrink-0 flex flex-col min-h-0 bg-white dark:bg-gray-900">
                  {renderChatList()}
                </div>
                <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-inherit">
                  {chatWindowNode}
                </div>
              </div>
            </TabletLayout>
          )}
          {isMobile && (
            <MobileLayout
              hideBottomNav={shouldHideMobileBottomNav({
                showChatWindow,
                roomId,
                targetPersonaId,
                hasSelectedRoom: Boolean(selectedRoom),
                hasSelectedPrivateChat: Boolean(selectedPrivateChat),
                showUserList,
              })}
            >
              <div className="flex-1 min-h-0 min-w-0 flex flex-col bg-inherit overflow-hidden">
                {!showChatWindow ? renderChatList() : chatWindowNode}
              </div>
            </MobileLayout>
          )}
        </>
      )}
      
      <AnimatePresence>
        {showRoomMenu && selectedRoom && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[9999]" onClick={() => setShowRoomMenu(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="absolute right-4 top-20 mt-2 w-56 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 py-1.5"
              onClick={(e) => e.stopPropagation()}>
              <button onClick={() => { navigate(`/group/${selectedRoom._id}`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition">群资料</button>
              <button onClick={() => { navigate(`/room/${selectedRoom._id}/members`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition">成员列表</button>
              <button onClick={() => { setShowArchiveModal(true); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/30 flex items-center gap-2.5 transition">
                <Archive className="w-4 h-4" />
                <span>历史归档与匿名补位</span>
              </button>
              {(isRoomAdmin || isRoomOwner) && <button onClick={() => { navigate(`/group/${selectedRoom._id}/settings`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 flex items-center gap-3 transition">群管理</button>}
              <div className="border-t border-gray-100 dark:border-gray-700 my-1"></div>
              <button onClick={() => { handleReport(); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/30 flex items-center gap-3 transition">举报群组</button>
              <button onClick={() => { setShowRoomMenu(false); setTimeout(handleLeaveRoom, 150); }} className="w-full px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 flex items-center gap-3 transition">退出群聊</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {selectedRoom && showArchiveModal && (
        <Suspense fallback={null}>
          <LazyRoomArchiveModal
            isOpen={true}
            onClose={() => setShowArchiveModal(false)}
            roomId={selectedRoom._id}
            roomName={selectedRoom.name}
            oldestLoadedIso={oldestMessageDate}
          />
        </Suspense>
      )}

      {/* 创建房间弹窗（挂载于根节点，避免响应式断点切换丢失状态） */}
      {showCreateRoom && (
        <Suspense fallback={null}>
          <LazyCreateRoom
            onClose={() => {
              clearDraft(CREATE_ROOM_DRAFT_KEY);
              setShowCreateRoom(false);
            }}
            onSuccess={() => {
              clearDraft(CREATE_ROOM_DRAFT_KEY);
              setShowCreateRoom(false);
              refreshRooms();
            }}
          />
        </Suspense>
      )}

      {/* 添加好友 & 好友申请弹窗（跨三端一致） */}
      {showAddFriendModal && (
        <Suspense fallback={null}>
          <LazyAddFriendModal
            isOpen={true}
            onClose={() => setShowAddFriendModal(false)}
          />
        </Suspense>
      )}
      {showFriendRequestsModal && (
        <Suspense fallback={null}>
          <LazyFriendRequests
            isOpen={true}
            onClose={() => setShowFriendRequestsModal(false)}
            onAccept={(personaId) => {
              setShowFriendRequestsModal(false);
              if (personaId) {
                if (isMobile) setShowChatWindow(true);
                navigate(`/private-chat/${personaId}`);
              }
            }}
          />
        </Suspense>
      )}

      {/* 统一三端新手初始化向导 */}
      {showOnboardingModal && (
        <Suspense fallback={null}>
          <LazyOnboardingModal
            isOpen={true}
            onClose={handleOnboardingClose}
            onComplete={handleOnboardingComplete}
            allowSkip={false}
          />
        </Suspense>
      )}

      {/* 阶段 1：自适应大厅/导航引导（按需加载 react-joyride / tour-vendor） */}
      {runLobbyTour && !showOnboardingModal && (
        <Suspense fallback={null}>
          <LazyJoyride
            steps={activeLobbySteps.length > 0 ? activeLobbySteps : lobbyTourSteps}
            run={true}
            continuous={true}
            scrollToFirstStep={true}
            onEvent={handleLobbyTourCallback}
            options={{
              buttons: ['back', 'close', 'primary', 'skip'],
              closeButtonAction: 'skip',
              showProgress: true,
              primaryColor: '#0284c7',
              backgroundColor: '#ffffff',
              arrowColor: '#ffffff',
              textColor: '#0f172a',
              overlayColor: 'rgba(15, 23, 42, 0.5)',
              zIndex: 10000,
            }}
            styles={{
              buttonClose: { display: 'none' },
              tooltipContainer: { textAlign: 'left' },
            }}
            locale={{
              back: '上一步',
              close: '我知道了',
              last: '完成大厅引导',
              next: '下一步',
              skip: '跳过',
            }}
          />
        </Suspense>
      )}

      {/* 阶段 2：自适应群内功能引导 */}
      {runRoomTour && !showOnboardingModal && (
        <Suspense fallback={null}>
          <LazyJoyride
            steps={activeRoomSteps.length > 0 ? activeRoomSteps : roomTourSteps}
            run={true}
            continuous={true}
            scrollToFirstStep={true}
            onEvent={handleRoomTourCallback}
            options={{
              buttons: ['back', 'close', 'primary', 'skip'],
              closeButtonAction: 'skip',
              showProgress: true,
              primaryColor: '#0284c7',
              backgroundColor: '#ffffff',
              arrowColor: '#ffffff',
              textColor: '#0f172a',
              overlayColor: 'rgba(15, 23, 42, 0.5)',
              zIndex: 10000,
            }}
            styles={{
              buttonClose: { display: 'none' },
              tooltipContainer: { textAlign: 'left' },
            }}
            locale={{
              back: '上一步',
              close: '我知道了',
              last: '完成全套引导',
              next: '下一步',
              skip: '跳过',
            }}
          />
        </Suspense>
      )}

    </div>
  );
};

export default ChatHome;