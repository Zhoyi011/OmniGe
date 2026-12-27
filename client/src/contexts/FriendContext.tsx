// client/src/contexts/FriendContext.tsx
import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
import {
  friendApi,
  type DmLastMessageSummary,
  type OutgoingFriendRequest,
  type RelationshipDetails,
  type SearchPersonaResult,
} from '../services/friendApi';
import { useAppData } from './AppDataContext';
import { socketService } from '../services/socket';
import { notificationService } from '../services/Notification';
import {
  extractNormalizedAppPath,
  isPageVisiblyBackground,
  isViewingDirectConversation,
  shouldTriggerIncomingMessageAlert,
} from '../services/notificationHelpers';
import { getEffectiveIdentityFallback } from '../services/identitySnapshot';
import { emitRealtimeDmToast, emitRealtimeFriendRequestToast } from '../utils/mailboxToast';
import { recordClientLog } from '../services/clientLogService';
import {
  classifyFriendErrorMessage,
  filterIncomingFriendRequests,
} from '../utils/friendRelationshipHelpers';
import toast from 'react-hot-toast';

export const getCompositeKey = (
  userId: string | undefined | null,
  personaId: string | undefined | null
): string => {
  return `${userId || 'system'}#${personaId || ''}`;
};

interface FriendContextType {
  friends: any[];
  requests: any[];
  outgoingRequests: OutgoingFriendRequest[];
  unreadCount: number;
  loading: boolean;
  dmUnreadByPersona: Record<string, number>;
  lastDmByPersona: Record<string, DmLastMessageSummary>;
  totalDmUnread: number;
  fetchFriends: () => Promise<void>;
  fetchRequests: () => Promise<void>;
  fetchOutgoingRequests: () => Promise<void>;
  refreshDmSummaries: () => Promise<void>;
  markDmConversationRead: (dmKey: string, peerPersonaId?: string) => Promise<void>;
  sendRequest: (toPersonaId: string, message?: string, fromPersonaId?: string) => Promise<boolean>;
  acceptRequest: (requestId: string) => Promise<boolean>;
  rejectRequest: (requestId: string) => Promise<boolean>;
  cancelRequest: (requestId: string) => Promise<boolean>;
  removeFriend: (friendPersonaId: string, myPersonaId?: string) => Promise<boolean>;
  searchPersonas: (q: string) => Promise<SearchPersonaResult[]>;
  getRelationshipWithPersona: (
    targetPersonaId: string,
    activePersonaIdOverride?: string | null
  ) => Promise<RelationshipDetails>;
  friendsMap: Record<string, any>;
  checkFriendship: (userId: string, personaId: string) => boolean;
  getCompositeKey: (
    userId: string | undefined | null,
    personaId: string | undefined | null
  ) => string;
}

const FALLBACK_FRIEND_CONTEXT: FriendContextType = {
  friends: [],
  requests: [],
  outgoingRequests: [],
  unreadCount: 0,
  loading: false,
  dmUnreadByPersona: {},
  lastDmByPersona: {},
  totalDmUnread: 0,
  fetchFriends: async () => {},
  fetchRequests: async () => {},
  fetchOutgoingRequests: async () => {},
  refreshDmSummaries: async () => {},
  markDmConversationRead: async () => {},
  sendRequest: async () => false,
  acceptRequest: async () => false,
  rejectRequest: async () => false,
  cancelRequest: async () => false,
  removeFriend: async () => false,
  searchPersonas: async () => [],
  getRelationshipWithPersona: async () => ({ status: 'none' }),
  friendsMap: {},
  checkFriendship: () => false,
  getCompositeKey,
};

const FriendContext = createContext<FriendContextType>(FALLBACK_FRIEND_CONTEXT);

export const useFriend = () => {
  return useContext(FriendContext) || FALLBACK_FRIEND_CONTEXT;
};

export const FriendProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const {
    userInfo,
    friends,
    friendRequests,
    setFriendRequests,
    personas,
    currentPersona,
    refreshFriends,
  } = useAppData();
  const [loading, setLoading] = useState(false);
  const [outgoingRequests, setOutgoingRequests] = useState<OutgoingFriendRequest[]>([]);
  const [dmUnreadByPersona, setDmUnreadByPersona] = useState<Record<string, number>>({});
  const [lastDmByPersona, setLastDmByPersona] = useState<Record<string, DmLastMessageSummary>>({});
  const [totalDmUnread, setTotalDmUnread] = useState(0);

  const myPersonaIdSet = useMemo(() => {
    const ids = new Set<string>();
    (personas || []).forEach((p: any) => {
      if (p?._id) ids.add(String(p._id));
      if (p?.id) ids.add(String(p.id));
    });
    if (currentPersona?._id) ids.add(String(currentPersona._id));
    return ids;
  }, [personas, currentPersona]);

  const myPersonaIdsRef = useRef<Set<string>>(new Set());
  const currentUserIdRef = useRef<string | null>(null);
  const activePersonaIdRef = useRef<string | null>(null);
  const seenDmMsgIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    myPersonaIdsRef.current = myPersonaIdSet;
  }, [myPersonaIdSet]);
  useEffect(() => {
    currentUserIdRef.current = userInfo?._id ? String(userInfo._id) : null;
  }, [userInfo?._id]);
  useEffect(() => {
    activePersonaIdRef.current = currentPersona?._id ? String(currentPersona._id) : null;
  }, [currentPersona?._id]);

  const fetchOutgoingRequests = useCallback(async () => {
    if (!userInfo?._id) {
      setOutgoingRequests([]);
      return;
    }
    try {
      const res = await friendApi.getOutgoingRequests();
      setOutgoingRequests(res.data || []);
    } catch {
      // ignore non-critical fetch error
    }
  }, [userInfo?._id]);

  const refreshDmSummaries = useCallback(async () => {
    if (!userInfo?._id) {
      setDmUnreadByPersona({});
      setLastDmByPersona({});
      setTotalDmUnread(0);
      return;
    }
    try {
      const summary = await friendApi.getDmInboxSummaries();
      setDmUnreadByPersona(summary.unreadByPersona);
      setLastDmByPersona(summary.lastMessageByPersona);
      setTotalDmUnread(summary.totalDmUnread);
    } catch {
      // ignore if table isn't initialized yet
    }
  }, [userInfo?._id]);

  const markDmConversationRead = useCallback(
    async (dmKey: string, peerPersonaId?: string) => {
      if (peerPersonaId) {
        setDmUnreadByPersona((prev) => {
          const prevCount = prev[peerPersonaId] || 0;
          if (prevCount === 0) return prev;
          const next = { ...prev };
          delete next[peerPersonaId];
          setTotalDmUnread((t) => Math.max(0, t - prevCount));
          return next;
        });
      }
      await friendApi.markDmRead(dmKey);
      void refreshDmSummaries();
    },
    [refreshDmSummaries]
  );

  // 初始化或账号/当前使用角色变化时同步好友视角、发出申请与私聊摘要
  useEffect(() => {
    if (!userInfo?._id) {
      setOutgoingRequests([]);
      setDmUnreadByPersona({});
      setLastDmByPersona({});
      setTotalDmUnread(0);
      return;
    }
    void refreshFriends();
    void fetchOutgoingRequests();
    void refreshDmSummaries();
  }, [
    userInfo?._id,
    currentPersona?._id,
    myPersonaIdSet.size,
    refreshFriends,
    fetchOutgoingRequests,
    refreshDmSummaries,
  ]);

  // 监听 Supabase Realtime 好友表与私聊收件箱变更事件
  useEffect(() => {
    const resolveIdentity = () =>
      getEffectiveIdentityFallback({
        currentUserId: currentUserIdRef.current,
        activePersonaId: activePersonaIdRef.current,
        myPersonaIds: myPersonaIdsRef.current,
      });

    const handleIncomingRequest = (row: any) => {
      const { myPersonaIds } = resolveIdentity();
      if (row?.friend_persona_id && myPersonaIds.has(String(row.friend_persona_id))) {
        void Promise.all([refreshFriends(), fetchOutgoingRequests()]);
        const fromPid = row?.persona_id ? String(row.persona_id) : '';
        // 同账号内部跨角色互发申请时静默刷新列表，避免自弹通知打扰
        if (!fromPid || !myPersonaIds.has(fromPid)) {
          emitRealtimeFriendRequestToast({
            friendshipId: row?.id ? String(row.id) : null,
            message: typeof row?.request_message === 'string' ? row.request_message : undefined,
          });
        }
      }
    };

    const handleAcceptedOrRemoved = (row: any) => {
      const p1 = row?.persona_id ? String(row.persona_id) : '';
      const p2 = row?.friend_persona_id ? String(row.friend_persona_id) : '';
      if (!p1 && !p2) {
        void refreshFriends();
        void fetchOutgoingRequests();
        return;
      }
      const { myPersonaIds } = resolveIdentity();
      if (myPersonaIds.has(p1) || myPersonaIds.has(p2)) {
        void refreshFriends();
        void fetchOutgoingRequests();
      }
    };

    const handleDmInbox = (msg: any) => {
      const senderPid = String(msg?.senderPersonaId || msg?.personaId?._id || '').trim();
      const senderUid = String(msg?.senderUserId || msg?.userId?._id || '').trim();
      if (!senderPid) return;
      const { currentUserId, myPersonaIds } = resolveIdentity();
      if (myPersonaIds.has(senderPid)) return;
      if (currentUserId && senderUid && senderUid === currentUserId) return;

      const msgId = String(msg?._id || msg?.id || '').trim();
      const isNewDmId = !msgId || !seenDmMsgIdsRef.current.has(msgId);
      if (msgId && isNewDmId) {
        seenDmMsgIdsRef.current.add(msgId);
        if (seenDmMsgIdsRef.current.size > 300) {
          const oldest = seenDmMsgIdsRef.current.values().next().value;
          if (oldest) seenDmMsgIdsRef.current.delete(oldest);
        }
      }

      const previewContent = msg.isRecalled
        ? '消息已撤回'
        : msg.isAudio
        ? '[语音消息]'
        : msg.isEmoji
        ? '[表情]'
        : String(msg.content || '');

      setLastDmByPersona((prev) => ({
        ...prev,
        [senderPid]: {
          content: previewContent,
          createdAt: String(msg.createdAt || new Date().toISOString()),
          isAction: Boolean(msg.isAction),
          isRecalled: Boolean(msg.isRecalled),
          isEmoji: Boolean(msg.isEmoji),
          isAudio: Boolean(msg.isAudio),
          senderPersonaId: senderPid,
        },
      }));
      void refreshDmSummaries();

      const loc = typeof window !== 'undefined' ? window.location : null;
      const currentPath = extractNormalizedAppPath(loc);
      const isViewingThisDm = isViewingDirectConversation(loc, senderPid);
      const isPageBackground = isPageVisiblyBackground(
        typeof document !== 'undefined' ? document : null
      );

      if (
        shouldTriggerIncomingMessageAlert({
          isNewMessageId: isNewDmId,
          isSelf: false,
          isViewingConversation: isViewingThisDm,
          isPageBackground,
        })
      ) {
        const senderName = String(
          msg.personaId?.displayName || msg.personaId?.name || '好友'
        );
        if (!isPageBackground) {
          emitRealtimeDmToast({
            messageId: msgId || null,
            senderPersonaId: senderPid,
            senderName,
            content: previewContent,
            isAudio: Boolean(msg.isAudio),
            isEmoji: Boolean(msg.isEmoji),
            isRecalled: Boolean(msg.isRecalled),
          });
        }
        console.info('[OmniGe/Notify] 私聊新消息触发通知:', {
          senderPid,
          msgId,
          currentPath,
          isViewingThisDm,
          isPageBackground,
        });
        void notificationService
          .notifyDirectMessage({
            senderPersonaId: senderPid,
            senderName,
            content: previewContent,
            avatar: msg.personaId?.avatar || undefined,
            messageId: msgId || undefined,
          })
          .then((shown) => {
            if (!shown) {
              console.warn('[OmniGe/Notify] notifyDirectMessage 未能展示原生/系统通知:', {
                senderPid,
                msgId,
                desktopEnabled: notificationService.getConfig().desktopEnabled,
                permission: notificationService.getPermissionStatus(),
              });
            }
          });
      }
    };

    const handleDmInboxUpdated = () => {
      void refreshDmSummaries();
    };

    const handleUserChannelResync = () => {
      void Promise.all([refreshFriends(), fetchOutgoingRequests(), refreshDmSummaries()]);
    };

    socketService.onFriendRequestReceived(handleIncomingRequest);
    socketService.onFriendRequestAccepted(handleAcceptedOrRemoved);
    socketService.onFriendRemoved(handleAcceptedOrRemoved);
    socketService.on('dm-inbox-message', handleDmInbox);
    socketService.on('dm-inbox-updated', handleDmInboxUpdated);
    socketService.on('user-channel-resync', handleUserChannelResync);

    return () => {
      socketService.offFriendRequestReceived(handleIncomingRequest);
      socketService.offFriendRequestAccepted(handleAcceptedOrRemoved);
      socketService.offFriendRemoved(handleAcceptedOrRemoved);
      socketService.off('dm-inbox-message', handleDmInbox);
      socketService.off('dm-inbox-updated', handleDmInboxUpdated);
      socketService.off('user-channel-resync', handleUserChannelResync);
    };
  }, [fetchOutgoingRequests, refreshDmSummaries, refreshFriends]);

  const friendsMap = useMemo(() => {
    const map: Record<string, any> = {};
    (friends || []).forEach((f) => {
      if (f && f.friend) {
        const fid = String(f.friend.id || f.friend._id || '');
        if (fid) {
          map[fid] = f;
          map[`system#${fid}`] = f;
        }
        const compositeKey = getCompositeKey(f.friend.userId, fid);
        map[compositeKey] = f;
      }
    });
    return map;
  }, [friends]);

  const checkFriendship = useCallback(
    (userId: string, personaId: string) => {
      if (!personaId) return false;
      if (friendsMap[personaId]) return true;
      const compositeKey = getCompositeKey(userId, personaId);
      return !!friendsMap[compositeKey];
    },
    [friendsMap]
  );

  const requests = useMemo(() => {
    return filterIncomingFriendRequests(friendRequests);
  }, [friendRequests]);

  const fetchFriends = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([refreshFriends(), fetchOutgoingRequests(), refreshDmSummaries()]);
    } catch (err) {
      recordClientLog({
        level: 'error',
        module: 'friendContext.fetchFriends',
        message: classifyFriendErrorMessage(err, '刷新好友列表失败'),
      });
      console.error('刷新好友列表失败:', err);
    } finally {
      setLoading(false);
    }
  }, [fetchOutgoingRequests, refreshDmSummaries, refreshFriends]);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([refreshFriends(), fetchOutgoingRequests()]);
    } catch (err) {
      recordClientLog({
        level: 'error',
        module: 'friendContext.fetchRequests',
        message: classifyFriendErrorMessage(err, '刷新好友申请失败'),
      });
      console.error('刷新好友申请失败:', err);
    } finally {
      setLoading(false);
    }
  }, [fetchOutgoingRequests, refreshFriends]);

  const sendRequest = useCallback(
    async (toPersonaId: string, message?: string, fromPersonaId?: string) => {
      try {
        const res = await friendApi.sendRequest(toPersonaId, message, fromPersonaId);
        toast.success(res.message || '好友申请已发送 ✨');
        await Promise.all([refreshFriends(), fetchOutgoingRequests()]);
        return true;
      } catch (err: unknown) {
        const msg = classifyFriendErrorMessage(err, '发送好友申请失败');
        recordClientLog({
          level: 'error',
          module: 'friendContext.sendRequest',
          message: msg,
          meta: { toPersonaId, fromPersonaId: fromPersonaId || currentPersona?._id || null },
        });
        toast.error(msg);
        return false;
      }
    },
    [currentPersona?._id, fetchOutgoingRequests, refreshFriends]
  );

  const acceptRequest = useCallback(
    async (requestId: string) => {
      try {
        const res = await friendApi.handleRequest(requestId, 'accept');
        setFriendRequests((prev) => prev.filter((r: any) => (r.id || r._id) !== requestId));
        await Promise.all([refreshFriends(), fetchOutgoingRequests()]);
        toast.success(res.message || '已同意好友申请 ✨');
        return true;
      } catch (err: unknown) {
        const msg = classifyFriendErrorMessage(err, '同意好友申请失败');
        recordClientLog({
          level: 'error',
          module: 'friendContext.acceptRequest',
          message: msg,
          meta: { requestId },
        });
        toast.error(msg);
        return false;
      }
    },
    [fetchOutgoingRequests, refreshFriends, setFriendRequests]
  );

  const rejectRequest = useCallback(
    async (requestId: string) => {
      try {
        await friendApi.handleRequest(requestId, 'reject');
        setFriendRequests((prev) => prev.filter((r: any) => (r.id || r._id) !== requestId));
        await Promise.all([refreshFriends(), fetchOutgoingRequests()]);
        toast.success('已忽略好友申请');
        return true;
      } catch (err: unknown) {
        const msg = classifyFriendErrorMessage(err, '忽略好友申请失败');
        recordClientLog({
          level: 'error',
          module: 'friendContext.rejectRequest',
          message: msg,
          meta: { requestId },
        });
        toast.error(msg);
        return false;
      }
    },
    [fetchOutgoingRequests, refreshFriends, setFriendRequests]
  );

  const cancelRequest = useCallback(
    async (requestId: string) => {
      try {
        await friendApi.handleRequest(requestId, 'cancel');
        setOutgoingRequests((prev) => prev.filter((r) => r.id !== requestId));
        await Promise.all([refreshFriends(), fetchOutgoingRequests()]);
        toast.success('已撤回好友申请');
        return true;
      } catch (err: unknown) {
        const msg = classifyFriendErrorMessage(err, '撤回好友申请失败');
        recordClientLog({
          level: 'error',
          module: 'friendContext.cancelRequest',
          message: msg,
          meta: { requestId },
        });
        toast.error(msg);
        return false;
      }
    },
    [fetchOutgoingRequests, refreshFriends]
  );

  const removeFriend = useCallback(
    async (friendPersonaId: string, myPersonaId?: string) => {
      try {
        await friendApi.deleteFriend(friendPersonaId, myPersonaId);
        await Promise.all([refreshFriends(), fetchOutgoingRequests()]);
        toast.success('已解除好友关系');
        return true;
      } catch (err: unknown) {
        const msg = classifyFriendErrorMessage(err, '解除好友失败');
        recordClientLog({
          level: 'error',
          module: 'friendContext.removeFriend',
          message: msg,
          meta: { friendPersonaId, myPersonaId: myPersonaId || currentPersona?._id || null },
        });
        toast.error(msg);
        return false;
      }
    },
    [currentPersona?._id, fetchOutgoingRequests, refreshFriends]
  );

  const searchPersonas = useCallback(async (q: string) => {
    if (q.trim().length < 1) return [];
    const res = await friendApi.searchPersonas(q);
    return res.data || [];
  }, []);

  const getRelationshipWithPersona = useCallback(
    async (
      targetPersonaId: string,
      activePersonaIdOverride?: string | null
    ): Promise<RelationshipDetails> => {
      const effectiveActiveId =
        activePersonaIdOverride !== undefined
          ? activePersonaIdOverride
          : currentPersona?._id || null;
      return friendApi.getRelationshipDetails(targetPersonaId, effectiveActiveId);
    },
    [currentPersona?._id]
  );

  return (
    <FriendContext.Provider
      value={{
        friends,
        requests,
        outgoingRequests,
        unreadCount: requests.length,
        loading,
        dmUnreadByPersona,
        lastDmByPersona,
        totalDmUnread,
        fetchFriends,
        fetchRequests,
        fetchOutgoingRequests,
        refreshDmSummaries,
        markDmConversationRead,
        sendRequest,
        acceptRequest,
        rejectRequest,
        cancelRequest,
        removeFriend,
        searchPersonas,
        getRelationshipWithPersona,
        friendsMap,
        checkFriendship,
        getCompositeKey,
      }}
    >
      {children}
    </FriendContext.Provider>
  );
};