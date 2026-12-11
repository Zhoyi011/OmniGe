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
import { friendApi, type SearchPersonaResult } from '../services/friendApi';
import { useAppData } from './AppDataContext';
import { socketService } from '../services/socket';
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
  unreadCount: number;
  loading: boolean;
  fetchFriends: () => Promise<void>;
  fetchRequests: () => Promise<void>;
  sendRequest: (toPersonaId: string, message?: string, fromPersonaId?: string) => Promise<boolean>;
  acceptRequest: (requestId: string) => Promise<boolean>;
  rejectRequest: (requestId: string) => Promise<boolean>;
  removeFriend: (friendPersonaId: string) => Promise<boolean>;
  searchPersonas: (q: string) => Promise<SearchPersonaResult[]>;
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
  unreadCount: 0,
  loading: false,
  fetchFriends: async () => {},
  fetchRequests: async () => {},
  sendRequest: async () => false,
  acceptRequest: async () => false,
  rejectRequest: async () => false,
  removeFriend: async () => false,
  searchPersonas: async () => [],
  friendsMap: {},
  checkFriendship: () => false,
  getCompositeKey,
};

const FriendContext = createContext<FriendContextType>(FALLBACK_FRIEND_CONTEXT);

export const useFriend = () => {
  return useContext(FriendContext) || FALLBACK_FRIEND_CONTEXT;
};

export const FriendProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { friends, friendRequests, setFriendRequests, personas, currentPersona, refreshFriends } =
    useAppData();
  const [loading, setLoading] = useState(false);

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
  useEffect(() => {
    myPersonaIdsRef.current = myPersonaIdSet;
  }, [myPersonaIdSet]);

  // 监听 Supabase Realtime 好友表变更事件
  useEffect(() => {
    const handleIncomingRequest = (row: any) => {
      if (row?.friend_persona_id && myPersonaIdsRef.current.has(String(row.friend_persona_id))) {
        void refreshFriends();
        toast('收到一条新的角色好友申请 ✨', { icon: '💌', duration: 3000 });
      }
    };

    const handleAcceptedOrRemoved = (row: any) => {
      const p1 = row?.persona_id ? String(row.persona_id) : '';
      const p2 = row?.friend_persona_id ? String(row.friend_persona_id) : '';
      if (!p1 && !p2) {
        void refreshFriends();
        return;
      }
      if (myPersonaIdsRef.current.has(p1) || myPersonaIdsRef.current.has(p2)) {
        void refreshFriends();
      }
    };

    socketService.onFriendRequestReceived(handleIncomingRequest);
    socketService.onFriendRequestAccepted(handleAcceptedOrRemoved);
    socketService.onFriendRemoved(handleAcceptedOrRemoved);

    return () => {
      socketService.offFriendRequestReceived(handleIncomingRequest);
      socketService.offFriendRequestAccepted(handleAcceptedOrRemoved);
      socketService.offFriendRemoved(handleAcceptedOrRemoved);
    };
  }, [refreshFriends]);

  const friendsMap = useMemo(() => {
    const map: Record<string, any> = {};
    (friends || []).forEach((f) => {
      if (f && f.friend) {
        const compositeKey = getCompositeKey(f.friend.userId, f.friend.id);
        map[compositeKey] = f;
      }
    });
    return map;
  }, [friends]);

  const checkFriendship = useCallback(
    (userId: string, personaId: string) => {
      const compositeKey = getCompositeKey(userId, personaId);
      return !!friendsMap[compositeKey];
    },
    [friendsMap]
  );

  const requests = useMemo(() => {
    return (friendRequests || []).filter(
      (r) =>
        r &&
        r.fromPersona &&
        !myPersonaIdSet.has(String(r.fromPersona.id || r.fromPersona._id || ''))
    );
  }, [friendRequests, myPersonaIdSet]);

  const fetchFriends = useCallback(async () => {
    setLoading(true);
    try {
      await refreshFriends();
    } catch (err) {
      console.error('刷新好友列表失败:', err);
    } finally {
      setLoading(false);
    }
  }, [refreshFriends]);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      await refreshFriends();
    } catch (err) {
      console.error('刷新好友申请失败:', err);
    } finally {
      setLoading(false);
    }
  }, [refreshFriends]);

  const sendRequest = useCallback(
    async (toPersonaId: string, message?: string, fromPersonaId?: string) => {
      try {
        const res = await friendApi.sendRequest(toPersonaId, message, fromPersonaId);
        toast.success(res.message || '好友申请已发送 ✨');
        void refreshFriends();
        return true;
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '发送好友申请失败');
        return false;
      }
    },
    [refreshFriends]
  );

  const acceptRequest = useCallback(
    async (requestId: string) => {
      try {
        await friendApi.handleRequest(requestId, 'accept');
        setFriendRequests((prev) => prev.filter((r: any) => (r.id || r._id) !== requestId));
        await refreshFriends();
        toast.success('已同意好友申请 ✨');
        return true;
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '操作失败');
        return false;
      }
    },
    [refreshFriends, setFriendRequests]
  );

  const rejectRequest = useCallback(
    async (requestId: string) => {
      try {
        await friendApi.handleRequest(requestId, 'reject');
        setFriendRequests((prev) => prev.filter((r: any) => (r.id || r._id) !== requestId));
        toast.success('已忽略好友申请');
        return true;
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '操作失败');
        return false;
      }
    },
    [setFriendRequests]
  );

  const removeFriend = useCallback(
    async (friendPersonaId: string) => {
      try {
        await friendApi.deleteFriend(friendPersonaId);
        await refreshFriends();
        toast.success('已解除好友关系');
        return true;
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '解除好友失败');
        return false;
      }
    },
    [refreshFriends]
  );

  const searchPersonas = useCallback(async (q: string) => {
    if (q.trim().length < 1) return [];
    const res = await friendApi.searchPersonas(q);
    return res.data || [];
  }, []);

  return (
    <FriendContext.Provider
      value={{
        friends,
        requests,
        unreadCount: requests.length,
        loading,
        fetchFriends,
        fetchRequests,
        sendRequest,
        acceptRequest,
        rejectRequest,
        removeFriend,
        searchPersonas,
        friendsMap,
        checkFriendship,
        getCompositeKey,
      }}
    >
      {children}
    </FriendContext.Provider>
  );
};