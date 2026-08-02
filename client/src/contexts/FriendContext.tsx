// client/src/contexts/FriendContext.tsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import { friendApi } from '../services/friendApi';
import type { Friend, FriendRequest, SearchPersonaResult } from '../services/friendApi';
import { socketService } from '../services/socket';
import { useAppData } from './AppDataContext';
import toast from 'react-hot-toast';

// 规范生成复合唯一编号 (格式: 'User_ID#Role_ID')
export const getCompositeKey = (userId: string | undefined | null, personaId: string | undefined | null): string => {
  return `${userId || 'system'}#${personaId || ''}`;
};

interface FriendContextType {
  friends: any[];  // 🔥 改为 any[] 避免类型冲突
  requests: any[]; // 🔥 改为 any[] 避免类型冲突
  unreadCount: number;
  loading: boolean;
  fetchFriends: () => Promise<void>;
  fetchRequests: () => Promise<void>;
  sendRequest: (toPersonaId: string, message?: string) => Promise<boolean>;
  acceptRequest: (requestId: string) => Promise<boolean>;
  rejectRequest: (requestId: string) => Promise<boolean>;
  removeFriend: (friendPersonaId: string) => Promise<boolean>;
  searchPersonas: (q: string) => Promise<SearchPersonaResult[]>;
  friendsMap: Record<string, any>;
  checkFriendship: (userId: string, personaId: string) => boolean;
  getCompositeKey: (userId: string | undefined | null, personaId: string | undefined | null) => string;
}

const FriendContext = createContext<FriendContextType | undefined>(undefined);

export const useFriend = () => {
  const context = useContext(FriendContext);
  if (!context) throw new Error('useFriend must be used within FriendProvider');
  return context;
};

export const FriendProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // 🔥 从全局获取好友数据（自动轮询）
  const { friends, friendRequests, refreshFriends, currentPersona } = useAppData();
  
  const [loading, setLoading] = useState(false);
  const [friendsMap, setFriendsMap] = useState<Record<string, any>>({});

  // 🔥 映射好友数据结构，基于复合唯一编号 (User_ID#Role_ID) 映射
  useEffect(() => {
    const map: Record<string, any> = {};
    (friends || []).forEach(f => {
      if (f && f.friend) {
        const compositeKey = getCompositeKey(f.friend.userId, f.friend.id);
        map[compositeKey] = f;
      }
    });
    setFriendsMap(map);
  }, [friends]);

  const checkFriendship = useCallback((userId: string, personaId: string) => {
    const compositeKey = getCompositeKey(userId, personaId);
    return !!friendsMap[compositeKey];
  }, [friendsMap]);

  // 🔥 直接使用全局数据并过滤掉自己发送的申请
  const requests = useMemo(() => {
    return (friendRequests || []).filter(r => 
      r &&
      r.fromPersona && 
      r.fromPersona.id !== currentPersona?._id && 
      r.fromPersona._id !== currentPersona?._id
    );
  }, [friendRequests, currentPersona]);

  const unreadCount = requests.length;

  const fetchFriends = useCallback(async () => {
    await refreshFriends();
  }, [refreshFriends]);

  const fetchRequests = useCallback(async () => {
    await refreshFriends();
  }, [refreshFriends]);

  const sendRequest = useCallback(async (toPersonaId: string, message?: string) => {
    try {
      const res = await friendApi.sendRequest(toPersonaId, message);
      if (res.success) {
        toast.success(res.message);
        await refreshFriends();
        return true;
      }
      return false;
    } catch (error: any) {
      toast.error(error.message || '发送失败');
      return false;
    }
  }, [refreshFriends]);

  const acceptRequest = useCallback(async (requestId: string) => {
    try {
      const res = await friendApi.handleRequest(requestId, 'accept');
      if (res.success) {
        toast.success(res.message);
        await refreshFriends();
        return true;
      }
      return false;
    } catch (error: any) {
      toast.error(error.message || '操作失败');
      return false;
    }
  }, [refreshFriends]);

  const rejectRequest = useCallback(async (requestId: string) => {
    try {
      const res = await friendApi.handleRequest(requestId, 'reject');
      if (res.success) {
        toast.success(res.message);
        await refreshFriends();
        return true;
      }
      return false;
    } catch (error: any) {
      toast.error(error.message || '操作失败');
      return false;
    }
  }, [refreshFriends]);

  const removeFriend = useCallback(async (friendPersonaId: string) => {
    try {
      const res = await friendApi.deleteFriend(friendPersonaId);
      if (res.success) {
        toast.success(res.message);
        await refreshFriends();
        return true;
      }
      return false;
    } catch (error: any) {
      toast.error(error.message || '删除失败');
      return false;
    }
  }, [refreshFriends]);

  const searchPersonas = useCallback(async (q: string) => {
    if (q.length < 2) return [];
    try {
      const res = await friendApi.searchPersonas(q);
      if (res.success) return res.data;
      return [];
    } catch (error) {
      console.error('搜索失败:', error);
      return [];
    }
  }, []);

  // Socket 监听
  useEffect(() => {
    const onRequestReceived = (data: any) => {
      console.log('📨 收到好友申请:', data);
      toast.success(`${data.fromPersona?.displayName || data.fromPersona?.name} 向你发送了好友申请`);
      refreshFriends();
    };
    
    const onRequestAccepted = (data: any) => {
      console.log('📨 申请被接受:', data);
      toast.success('好友申请已被接受');
      refreshFriends();
    };
    
    socketService.on('friend-request-received', onRequestReceived);
    socketService.on('friend-request-accepted', onRequestAccepted);
    
    return () => {
      socketService.off('friend-request-received', onRequestReceived);
      socketService.off('friend-request-accepted', onRequestAccepted);
    };
  }, [refreshFriends]);

  return (
    <FriendContext.Provider value={{
      friends,
      requests,
      unreadCount,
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
    }}>
      {children}
    </FriendContext.Provider>
  );
};