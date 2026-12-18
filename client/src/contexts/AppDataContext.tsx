// client/src/contexts/AppDataContext.tsx
// 全量接入 Supabase Auth + PostgreSQL + Realtime 的核心全局数据中心（无 Mock 回退）

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { formatRoomLastMessagePreview, type Room, type Persona, type User, type Message } from '../services/api';
import {
  isSupabaseConfigured,
  mapSupabaseUserToAppUser,
  onSupabaseAuthStateChange,
  SUPABASE_AUTH_STORAGE_KEY,
  supabase,
} from '../lib/supabase';
import { mapDbPersona, mapDbRoom } from '../services/mappers';
import { friendApi } from '../services/friendApi';
import { statsApi } from '../services/statsApi';
import { socketService } from '../services/socket';
import { notificationService } from '../services/Notification';
import {
  extractNormalizedAppPath,
  isPageVisiblyBackground,
  isSelfAuthoredMessage,
  isViewingRoomConversation,
  shouldTriggerIncomingMessageAlert,
} from '../services/notificationHelpers';

export type { Room, Persona, User, Message };

export interface FriendRequest {
  _id?: string;
  id?: string;
  fromPersona?: any;
  fromPersonaId?: any;
  toPersonaId?: any;
  status?: string;
  message?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface Friend {
  _id?: string;
  id?: string;
  friend?: any;
  friendPersonaId?: any;
  personaId?: any;
  status?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface Notification {
  _id: string;
  type: string;
  message: string;
  read: boolean;
  createdAt: string;
  [key: string]: any;
}

export interface Transaction {
  _id: string;
  type: string;
  amount: number;
  description: string;
  createdAt: string;
  [key: string]: any;
}

export interface AppData {
  userInfo: User | null;
  authSession: Session | null;
  isAuthenticated: boolean;
  diamonds: number;
  paidDiamonds: number;
  freeDiamonds: number;
  userStats: any;
  personas: Persona[];
  currentPersona: Persona | null;
  activePersonaId: string | null;
  rooms: Room[];
  pendingRooms: Room[];
  unreadTotal: number;
  friends: Friend[];
  friendRequests: FriendRequest[];
  friendRequestCount: number;
  transactions: Transaction[];
  redeemHistory: any[];
  walletStats: any;
  notifications: Notification[];
  unreadNotificationCount: number;
  isLoading: boolean;
  isInitialized: boolean;
  lastUpdated: Date;
  isOnline: boolean;
}

export interface AppDataContextType extends AppData {
  refreshAll: () => Promise<void>;
  refreshRooms: (uidOverride?: string) => Promise<void>;
  refreshFriends: () => Promise<void>;
  refreshPersonas: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshUserInfo: () => Promise<void>;
  refreshQuickSync: () => Promise<any>;
  switchPersona: (persona: Persona) => Promise<boolean>;
  setRooms: React.Dispatch<React.SetStateAction<Room[]>>;
  setPendingRooms: React.Dispatch<React.SetStateAction<Room[]>>;
  setUnreadTotal: React.Dispatch<React.SetStateAction<number>>;
  setFriendRequests: React.Dispatch<React.SetStateAction<FriendRequest[]>>;
  setCurrentPersona: React.Dispatch<React.SetStateAction<Persona | null>>;
  setPersonas: React.Dispatch<React.SetStateAction<Persona[]>>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => Promise<void>;
  deleteReadNotifications: () => Promise<void>;
  deleteAllNotifications: () => Promise<void>;
  addNotification: (notification: Notification) => void;
  pausePolling: () => void;
  resumePolling: () => void;
}

const noopAsync = async () => {};
const noop = () => {};

const FALLBACK_APP_DATA: AppDataContextType = {
  userInfo: null,
  authSession: null,
  isAuthenticated: false,
  diamonds: 0,
  paidDiamonds: 0,
  freeDiamonds: 0,
  userStats: null,
  personas: [],
  currentPersona: null,
  activePersonaId: null,
  rooms: [],
  pendingRooms: [],
  unreadTotal: 0,
  friends: [],
  friendRequests: [],
  friendRequestCount: 0,
  transactions: [],
  redeemHistory: [],
  walletStats: null,
  notifications: [],
  unreadNotificationCount: 0,
  isLoading: false,
  isInitialized: false,
  lastUpdated: new Date(),
  isOnline: true,
  refreshAll: noopAsync,
  refreshRooms: noopAsync,
  refreshFriends: noopAsync,
  refreshPersonas: noopAsync,
  refreshWallet: noopAsync,
  refreshNotifications: noopAsync,
  refreshUserInfo: noopAsync,
  refreshQuickSync: noopAsync,
  switchPersona: async () => false,
  setRooms: noop as any,
  setPendingRooms: noop as any,
  setUnreadTotal: noop as any,
  setFriendRequests: noop as any,
  setCurrentPersona: noop as any,
  setPersonas: noop as any,
  markNotificationRead: noop,
  markAllNotificationsRead: noop,
  deleteNotification: noopAsync,
  deleteReadNotifications: noopAsync,
  deleteAllNotifications: noopAsync,
  addNotification: noop,
  pausePolling: noop,
  resumePolling: noop,
};

const AppDataContext = createContext<AppDataContextType>(FALLBACK_APP_DATA);

export const useAppData = (): AppDataContextType => {
  return useContext(AppDataContext) || FALLBACK_APP_DATA;
};

export const AppDataProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [userInfo, setUserInfo] = useState<User | null>(null);
  const [userStats, setUserStats] = useState<any>(null);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [currentPersona, setCurrentPersona] = useState<Persona | null>(null);
  const [activePersonaId, setActivePersonaId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [pendingRooms, setPendingRooms] = useState<Room[]>([]);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialized, setIsInitialized] = useState(!isSupabaseConfigured);
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const lastSessionKeyRef = React.useRef<string>('');
  const seenRoomMsgIdsRef = React.useRef<Set<string>>(new Set());
  const selfSentMsgIdsRef = React.useRef<Set<string>>(new Set());
  const seenNotifIdsRef = React.useRef<Set<string>>(new Set());
  const currentUserIdRef = React.useRef<string | null>(null);
  const currentPersonaIdRef = React.useRef<string | null>(null);
  const myPersonaIdsRef = React.useRef<Set<string>>(new Set());
  const roomsRef = React.useRef<Room[]>([]);

  useEffect(() => {
    currentUserIdRef.current = authSession?.user?.id || userInfo?._id || null;
  }, [authSession?.user?.id, userInfo?._id]);

  useEffect(() => {
    currentPersonaIdRef.current = currentPersona?._id || null;
  }, [currentPersona?._id]);

  useEffect(() => {
    const nextIds = new Set<string>();
    for (const p of personas) {
      if (p?._id) nextIds.add(String(p._id));
    }
    if (currentPersona?._id) nextIds.add(String(currentPersona._id));
    myPersonaIdsRef.current = nextIds;
  }, [personas, currentPersona]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  const refreshPersonas = useCallback(
    async (uidOverride?: string, activeIdOverride?: string | null) => {
      if (!isSupabaseConfigured) return;
      const uid = uidOverride || authSession?.user?.id;
      if (!uid) {
        myPersonaIdsRef.current = new Set();
        currentPersonaIdRef.current = null;
        setPersonas([]);
        setCurrentPersona(null);
        setActivePersonaId(null);
        return;
      }

      const { data } = await supabase
        .from('personas')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });

      const rawRows = (data || []) as Record<string, any>[];
      socketService.cachePersonaSummaries(rawRows);
      const mapped = rawRows.map((r) => mapDbPersona(r));
      const nextIdSet = new Set<string>();
      for (const p of mapped) {
        if (p?._id) nextIdSet.add(String(p._id));
      }
      myPersonaIdsRef.current = nextIdSet;
      setPersonas(mapped);

      let storedId: string | null = null;
      try {
        storedId = localStorage.getItem('lastUsedPersonaId');
      } catch {
        // ignore
      }

      const preferredId = activeIdOverride || storedId;
      const nextCurrent =
        mapped.find((p) => p._id === preferredId) || mapped[0] || null;
      currentPersonaIdRef.current = nextCurrent?._id || null;
      setCurrentPersona(nextCurrent);
      setActivePersonaId(nextCurrent?._id || null);
    },
    [authSession?.user?.id]
  );

  const refreshRooms = useCallback(
    async (uidOverride?: string) => {
      if (!isSupabaseConfigured) return;
      const uid = uidOverride || authSession?.user?.id;
      if (!uid) {
        setRooms([]);
        setPendingRooms([]);
        return;
      }

      const { data: myMemberships, error: memErr } = await supabase
        .from('room_members')
        .select('room_id, status, last_read_at')
        .eq('user_id', uid)
        .in('status', ['active', 'pending']);

      if (memErr) {
        console.error('[AppDataContext] load room_members failed:', memErr);
        return;
      }

      const activeIdSet = new Set<string>();
      const pendingIdSet = new Set<string>();
      const lastReadByRoom = new Map<string, string>();
      for (const m of myMemberships || []) {
        const rid = String((m as any).room_id);
        if ((m as any).status === 'pending') {
          pendingIdSet.add(rid);
        } else {
          activeIdSet.add(rid);
          if ((m as any).last_read_at) {
            const nextRead = String((m as any).last_read_at);
            const prevRead = lastReadByRoom.get(rid);
            if (!prevRead || Date.parse(nextRead) > Date.parse(prevRead)) {
              lastReadByRoom.set(rid, nextRead);
            }
          }
        }
      }

      const allRoomIds = Array.from(new Set([...activeIdSet, ...pendingIdSet]));
      if (allRoomIds.length === 0) {
        setRooms([]);
        setPendingRooms([]);
        return;
      }

      const { data: roomRows } = await supabase
        .from('rooms')
        .select('*, room_members(id, user_id, role, status, persona_id, personas:persona_id(id, name, display_name, avatar_url))')
        .in('id', allRoomIds)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });

      const joined: Room[] = [];
      const pending: Room[] = [];

      for (const r of roomRows || []) {
        const mapped = mapDbRoom(r as Record<string, any>);
        const lastReadAt = lastReadByRoom.get(mapped._id);
        if (lastReadAt) {
          (mapped as any).lastReadAt = lastReadAt;
        }
        if (activeIdSet.has(mapped._id)) {
          joined.push(mapped);
        } else if (pendingIdSet.has(mapped._id)) {
          pending.push(mapped);
        }
      }

      if (joined.length > 0) {
        await Promise.all(
          joined.map(async (room) => {
            const lastReadAt = lastReadByRoom.get(room._id);
            const [latestRes, countRes, unreadRes] = await Promise.all([
              supabase
                .from('messages')
                .select(
                  'id, room_id, content, is_action, is_recalled, is_emoji, is_audio, metadata, created_at, personas:persona_id(id, name, display_name)'
                )
                .eq('room_id', room._id)
                .eq('is_deleted', false)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle(),
              supabase
                .from('messages')
                .select('id', { count: 'exact', head: true })
                .eq('room_id', room._id)
                .eq('is_deleted', false),
              lastReadAt
                ? supabase
                    .from('messages')
                    .select('id', { count: 'exact', head: true })
                    .eq('room_id', room._id)
                    .eq('is_deleted', false)
                    .gt('created_at', lastReadAt)
                    .neq('user_id', uid)
                : Promise.resolve({ count: 0 }),
            ]);

            if (typeof countRes.count === 'number') {
              room.messageCount = countRes.count;
            }
            if (typeof (unreadRes as any)?.count === 'number') {
              room.unreadCount = (unreadRes as any).count;
            }

            const last = latestRes.data as any;
            if (last) {
              const lastId = String(last.id);
              seenRoomMsgIdsRef.current.add(lastId);
              const meta =
                last.metadata && typeof last.metadata === 'object' ? last.metadata : {};
              room.lastMessage = {
                _id: lastId,
                content: formatRoomLastMessagePreview(last),
                senderName: String(
                  last.personas?.display_name ||
                    last.personas?.name ||
                    meta.personaDisplayName ||
                    meta.personaName ||
                    meta.aiPersonaName ||
                    '旅人'
                ),
                createdAt: String(last.created_at),
                isAction: Boolean(last.is_action),
                isRecalled: Boolean(last.is_recalled),
              };
            }
          })
        );

        joined.sort((a, b) => {
          const ta = new Date(a.lastMessage?.createdAt || a.updatedAt || a.createdAt).getTime();
          const tb = new Date(b.lastMessage?.createdAt || b.updatedAt || b.createdAt).getTime();
          return tb - ta;
        });
      }

      setRooms(joined);
      setPendingRooms(pending);
    },
    [authSession?.user?.id]
  );

  const refreshFriends = useCallback(async () => {
    if (!isSupabaseConfigured || !authSession?.user?.id) {
      setFriends([]);
      setFriendRequests([]);
      return;
    }
    const [fRes, rRes] = await Promise.all([friendApi.getFriends(), friendApi.getRequests()]);
    setFriends((fRes.data || []) as Friend[]);
    setFriendRequests((rRes.data || []) as FriendRequest[]);
  }, [authSession?.user?.id]);

  const refreshWallet = useCallback(async () => {
    if (!isSupabaseConfigured || !authSession?.user?.id) {
      setTransactions([]);
      return;
    }
    const { data } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', authSession.user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    setTransactions(
      (data || []).map((row: any) => ({
        _id: String(row.id),
        type: String(row.type),
        amount: Number(row.amount ?? 0),
        currency: String(row.currency || 'free_diamonds'),
        balanceAfter: Number(row.balance_after ?? 0),
        description: String(row.description || ''),
        createdAt: String(row.created_at),
      }))
    );
  }, [authSession?.user?.id]);

  const refreshNotifications = useCallback(async () => {
    if (!isSupabaseConfigured || !authSession?.user?.id) {
      setNotifications([]);
      return;
    }
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', authSession.user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    const list: Notification[] = (data || []).map((row: any) => ({
      _id: String(row.id),
      type: String(row.type || 'system'),
      message: String(row.message || ''),
      read: Boolean(row.is_read),
      createdAt: String(row.created_at),
      metadata: row.metadata || {},
    }));
    setNotifications(list);
    setUnreadTotal(list.filter((n) => !n.read).length);
  }, [authSession?.user?.id]);

  const syncUserFromSession = useCallback(
    async (session: Session | null) => {
      const nextKey = session?.user
        ? `${session.user.id}:${session.access_token}`
        : 'signed-out';
      lastSessionKeyRef.current = nextKey;
      currentUserIdRef.current = session?.user?.id || null;
      setAuthSession(session);
      if (!session?.user) {
        myPersonaIdsRef.current = new Set();
        currentPersonaIdRef.current = null;
        selfSentMsgIdsRef.current.clear();
        setUserInfo(null);
        setPersonas([]);
        setCurrentPersona(null);
        setActivePersonaId(null);
        setRooms([]);
        setPendingRooms([]);
        setFriends([]);
        setFriendRequests([]);
        setTransactions([]);
        setNotifications([]);
        setUserStats(null);
        socketService.disconnect();
        setIsInitialized(true);
        return;
      }

      setIsLoading(true);
      try {
        let profileRow: Record<string, unknown> | null = null;
        if (isSupabaseConfigured) {
          const { data, error } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          if (data) {
            profileRow = data as Record<string, unknown>;
          } else {
            // 💡 自愈机制：若 Trigger 因并发延迟未创建 profile，前端静默补全插入
            const meta = (session.user.user_metadata || {}) as Record<string, unknown>;
            const rawName =
              (typeof meta.username === 'string' && meta.username) ||
              (typeof meta.full_name === 'string' && meta.full_name) ||
              (session.user.email ? session.user.email.split('@')[0] : 'traveler');
            const newProfile = {
              id: session.user.id,
              email: session.user.email || '',
              username: rawName + '_' + session.user.id.slice(0, 4),
              display_name: rawName,
              avatar_url: (typeof meta.avatar_url === 'string' && meta.avatar_url) || '',
              my_referral_code: 'OMNIGE-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
            };
            const { data: inserted } = await supabase
              .from('profiles')
              .upsert(newProfile, { onConflict: 'id' })
              .select('*')
              .maybeSingle();
            if (inserted) {
              profileRow = inserted as Record<string, unknown>;
            }
          }
        }

        const mappedUser = mapSupabaseUserToAppUser(session.user, profileRow);
        setUserInfo(mappedUser);
        notificationService.syncDefaultsFromProfile({
          desktopEnabled: mappedUser.notifications,
          soundEnabled: mappedUser.soundEnabled,
        });
        socketService.connect(session.access_token, session.user.id);

        await Promise.all([
          refreshPersonas(session.user.id, mappedUser.activePersonaId || null),
          refreshRooms(session.user.id),
          statsApi.getMyStats().then(setUserStats).catch(() => setUserStats(null)),
          supabase
            .from('notifications')
            .select('*')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false })
            .limit(50)
            .then(({ data }) => {
              const list = (data || []).map((row: any) => ({
                _id: String(row.id),
                type: String(row.type || 'system'),
                message: String(row.message || ''),
                read: Boolean(row.is_read),
                createdAt: String(row.created_at),
              }));
              setNotifications(list);
              setUnreadTotal(list.filter((n) => !n.read).length);
            }),
          supabase
            .from('transactions')
            .select('*')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false })
            .limit(50)
            .then(({ data }) => {
              setTransactions(
                (data || []).map((row: any) => ({
                  _id: String(row.id),
                  type: String(row.type),
                  amount: Number(row.amount ?? 0),
                  description: String(row.description || ''),
                  createdAt: String(row.created_at),
                }))
              );
            }),
          Promise.all([friendApi.getFriends(), friendApi.getRequests()]).then(([f, r]) => {
            setFriends((f.data || []) as Friend[]);
            setFriendRequests((r.data || []) as FriendRequest[]);
          }),
        ]);
        setLastUpdated(new Date());
      } finally {
        setIsLoading(false);
        setIsInitialized(true);
      }
    },
    [refreshPersonas, refreshRooms]
  );

  const refreshUserInfo = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const { data } = await supabase.auth.getSession();
    await syncUserFromSession(data.session);
  }, [syncUserFromSession]);

  const refreshAll = useCallback(async () => {
    await refreshUserInfo();
  }, [refreshUserInfo]);

  const refreshQuickSync = useCallback(async () => {
    await Promise.all([refreshRooms(), refreshNotifications(), refreshFriends()]);
    return { success: true };
  }, [refreshFriends, refreshNotifications, refreshRooms]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsInitialized(true);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        void syncUserFromSession(data.session);
      }
    });

    const { data: subscriptionData } = onSupabaseAuthStateChange((_event, session) => {
      if (mounted) {
        void syncUserFromSession(session);
      }
    });

    const syncIfSessionChanged = async () => {
      if (!mounted) return;
      try {
        const { data } = await supabase.auth.getSession();
        const nextKey = data.session?.user
          ? `${data.session.user.id}:${data.session.access_token}`
          : 'signed-out';
        if (nextKey !== lastSessionKeyRef.current) {
          await syncUserFromSession(data.session);
        }
      } catch {
        // ignore transient storage sync errors
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncIfSessionChanged();
      }
    };

    const handleStorageChange = (event: StorageEvent) => {
      if (!event.key || event.key === SUPABASE_AUTH_STORAGE_KEY) {
        void syncIfSessionChanged();
      }
    };

    const handleRefreshEvent = () => {
      void refreshUserInfo();
    };

    window.addEventListener('focus', syncIfSessionChanged);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('refreshData', handleRefreshEvent);

    const handleRoomActivityMessage = (rawMsg: any, fromSelfEvent = false) => {
      if (!rawMsg) return;
      const msgRoomId =
        typeof rawMsg.roomId === 'string' ? rawMsg.roomId : rawMsg.roomId?._id || rawMsg.room_id;
      const msgId = String(rawMsg._id || rawMsg.id || '');
      if (!msgRoomId || !msgId) return;

      const isNewMessageId = !seenRoomMsgIdsRef.current.has(msgId);
      if (isNewMessageId) {
        seenRoomMsgIdsRef.current.add(msgId);
        if (seenRoomMsgIdsRef.current.size > 500) {
          const oldest = seenRoomMsgIdsRef.current.values().next().value;
          if (oldest) seenRoomMsgIdsRef.current.delete(oldest);
        }
      }

      if (fromSelfEvent && msgId) {
        selfSentMsgIdsRef.current.add(msgId);
        if (selfSentMsgIdsRef.current.size > 200) {
          const oldestSelf = selfSentMsgIdsRef.current.values().next().value;
          if (oldestSelf) selfSentMsgIdsRef.current.delete(oldestSelf);
        }
      }

      const isSelf = isSelfAuthoredMessage({
        rawMsg,
        fromSelfEvent,
        currentUserId: currentUserIdRef.current,
        activePersonaId: currentPersonaIdRef.current,
        myPersonaIds: myPersonaIdsRef.current,
        selfSentMessageIds: selfSentMsgIdsRef.current,
      });

      const senderName = String(
        rawMsg.personaId?.displayName ||
          rawMsg.personaId?.name ||
          rawMsg.metadata?.personaDisplayName ||
          rawMsg.metadata?.personaName ||
          rawMsg.metadata?.aiPersonaName ||
          '旅人'
      );
      const previewText = formatRoomLastMessagePreview({
        content: rawMsg.content,
        isAction: rawMsg.isAction,
        isRecalled: rawMsg.isRecalled,
        isEmoji: rawMsg.isEmoji,
        isAudio: rawMsg.isAudio,
      });
      const createdAt = String(rawMsg.createdAt || new Date().toISOString());

      const loc = typeof window !== 'undefined' ? window.location : null;
      const currentPath = extractNormalizedAppPath(loc);
      const isViewingThisRoom = isViewingRoomConversation(loc, msgRoomId);
      const isPageBackground = isPageVisiblyBackground(
        typeof document !== 'undefined' ? document : null
      );

      const rawRoomName =
        typeof rawMsg.roomId === 'object' && rawMsg.roomId && typeof rawMsg.roomId.name === 'string'
          ? rawMsg.roomId.name
          : typeof rawMsg.roomName === 'string'
          ? rawMsg.roomName
          : undefined;
      const matchedRoomName =
        rawRoomName || roomsRef.current.find((r) => r._id === msgRoomId)?.name;

      setRooms((prev) => {
        const idx = prev.findIndex((r) => r._id === msgRoomId);
        if (idx === -1) return prev;
        const target = prev[idx];

        const nextRoom: Room = {
          ...target,
          updatedAt: createdAt,
          messageCount: isNewMessageId ? (target.messageCount || 0) + 1 : target.messageCount || 0,
          unreadCount:
            isNewMessageId && !isSelf && (!isViewingThisRoom || isPageBackground)
              ? (target.unreadCount || 0) + 1
              : target.unreadCount || 0,
          lastMessage: {
            _id: msgId,
            content: previewText,
            senderName,
            createdAt,
            isAction: Boolean(rawMsg.isAction),
            isRecalled: Boolean(rawMsg.isRecalled),
          },
        };

        const rest = prev.filter((_, i) => i !== idx);
        return [nextRoom, ...rest];
      });

      if (
        shouldTriggerIncomingMessageAlert({
          isNewMessageId,
          isSelf,
          isViewingConversation: isViewingThisRoom,
          isPageBackground,
        })
      ) {
        console.info('[OmniGe/Notify] 群聊新消息触发通知:', {
          msgRoomId,
          msgId,
          currentPath,
          isViewingThisRoom,
          isPageBackground,
        });
        void notificationService
          .notifyRoomMessage({
            roomId: msgRoomId,
            roomName: matchedRoomName,
            senderName,
            content: previewText,
            avatar: rawMsg.personaId?.avatar || undefined,
            messageId: msgId,
          })
          .then((shown) => {
            if (!shown) {
              console.warn('[OmniGe/Notify] notifyRoomMessage 未能展示原生/系统通知:', {
                msgRoomId,
                msgId,
                desktopEnabled: notificationService.getConfig().desktopEnabled,
                permission: notificationService.getPermissionStatus(),
              });
            }
          });
        if (typeof document !== 'undefined' && document.hidden) {
          notificationService.startTitleFlashing(`💬 ${senderName}`, 1);
        }
      }
    };

    const handleRealtimeNewMessage = (msg: any) => handleRoomActivityMessage(msg, false);
    const handleBackgroundRoomMessage = (msg: any) => handleRoomActivityMessage(msg, false);
    const handleLocalRoomMessageSent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) handleRoomActivityMessage(detail, true);
    };
    const handleRoomMarkedRead = (e: Event) => {
      const targetRoomId = (e as CustomEvent<{ roomId?: string }>).detail?.roomId;
      if (!targetRoomId) return;
      setRooms((prev) =>
        prev.map((r) => (r._id === targetRoomId ? { ...r, unreadCount: 0 } : r))
      );
    };

    const handleRealtimeNotif = (row: any) => {
      if (!row) return;
      const notifId = String(row.id || `notif-${Date.now()}`);
      if (seenNotifIdsRef.current.has(notifId)) return;
      seenNotifIdsRef.current.add(notifId);

      const mappedNotif: Notification = {
        _id: notifId,
        type: String(row.type || 'system'),
        message: String(row.message || ''),
        read: Boolean(row.is_read),
        createdAt: String(row.created_at || new Date().toISOString()),
        metadata: row.metadata || {},
      };

      setNotifications((prev) => [mappedNotif, ...prev]);
      if (!mappedNotif.read) {
        setUnreadTotal((prev) => prev + 1);
        void notificationService.notifySystemNotice({
          id: notifId,
          type: mappedNotif.type,
          title: typeof row.title === 'string' ? row.title : undefined,
          message: mappedNotif.message,
        });
      }
    };

    socketService.on('notification', handleRealtimeNotif);
    socketService.on('new-message', handleRealtimeNewMessage);
    socketService.on('background-room-message', handleBackgroundRoomMessage);
    window.addEventListener('omnige:room-message-sent', handleLocalRoomMessageSent);
    window.addEventListener('omnige:room-marked-read', handleRoomMarkedRead);

    return () => {
      mounted = false;
      subscriptionData.subscription.unsubscribe();
      window.removeEventListener('focus', syncIfSessionChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('refreshData', handleRefreshEvent);
      socketService.off('notification', handleRealtimeNotif);
      socketService.off('new-message', handleRealtimeNewMessage);
      socketService.off('background-room-message', handleBackgroundRoomMessage);
      window.removeEventListener('omnige:room-message-sent', handleLocalRoomMessageSent);
      window.removeEventListener('omnige:room-marked-read', handleRoomMarkedRead);
    };
  }, [refreshUserInfo, syncUserFromSession]);

  const switchPersona = useCallback(
    async (persona: Persona) => {
      setCurrentPersona(persona);
      setActivePersonaId(persona._id);
      try {
        localStorage.setItem('lastUsedPersonaId', persona._id);
      } catch {
        // ignore
      }
      if (isSupabaseConfigured && authSession?.user?.id) {
        await supabase
          .from('profiles')
          .update({ active_persona_id: persona._id })
          .eq('id', authSession.user.id);
      }
      window.dispatchEvent(new CustomEvent('personaChanged', { detail: persona }));
      return true;
    },
    [authSession?.user?.id]
  );

  const markNotificationRead = useCallback(
    (id: string) => {
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, read: true } : n)));
      if (isSupabaseConfigured && authSession?.user?.id) {
        void supabase.from('notifications').update({ is_read: true }).eq('id', id);
      }
    },
    [authSession?.user?.id]
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadTotal(0);
    if (isSupabaseConfigured && authSession?.user?.id) {
      void supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', authSession.user.id)
        .eq('is_read', false);
    }
  }, [authSession?.user?.id]);

  const deleteNotification = useCallback(async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n._id !== id));
    if (isSupabaseConfigured) {
      await supabase.from('notifications').delete().eq('id', id);
    }
  }, []);

  const deleteReadNotifications = useCallback(async () => {
    setNotifications((prev) => prev.filter((n) => !n.read));
    if (isSupabaseConfigured && authSession?.user?.id) {
      await supabase
        .from('notifications')
        .delete()
        .eq('user_id', authSession.user.id)
        .eq('is_read', true);
    }
  }, [authSession?.user?.id]);

  const deleteAllNotifications = useCallback(async () => {
    setNotifications([]);
    setUnreadTotal(0);
    if (isSupabaseConfigured && authSession?.user?.id) {
      await supabase.from('notifications').delete().eq('user_id', authSession.user.id);
    }
  }, [authSession?.user?.id]);

  const addNotification = useCallback((notification: Notification) => {
    setNotifications((prev) => [notification, ...prev]);
  }, []);

  const paidDiamonds = userInfo?.paidDiamonds ?? 0;
  const freeDiamonds = userInfo?.freeDiamonds ?? 0;
  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value: AppDataContextType = useMemo(
    () => ({
      userInfo,
      authSession,
      isAuthenticated: Boolean(authSession?.user),
      paidDiamonds,
      freeDiamonds,
      diamonds: paidDiamonds + freeDiamonds,
      userStats,
      personas,
      currentPersona,
      activePersonaId,
      rooms,
      pendingRooms,
      unreadTotal,
      friends,
      friendRequests,
      friendRequestCount: friendRequests.length,
      transactions,
      redeemHistory: [],
      walletStats: null,
      notifications,
      unreadNotificationCount,
      isLoading,
      isInitialized,
      lastUpdated,
      isOnline,
      refreshAll,
      refreshRooms,
      refreshFriends,
      refreshPersonas,
      refreshWallet,
      refreshNotifications,
      refreshUserInfo,
      refreshQuickSync,
      switchPersona,
      setRooms,
      setPendingRooms,
      setUnreadTotal,
      setFriendRequests,
      setCurrentPersona,
      setPersonas,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      deleteReadNotifications,
      deleteAllNotifications,
      addNotification,
      pausePolling: noop,
      resumePolling: noop,
    }),
    [
      userInfo,
      authSession,
      paidDiamonds,
      freeDiamonds,
      userStats,
      personas,
      currentPersona,
      activePersonaId,
      rooms,
      pendingRooms,
      unreadTotal,
      friends,
      friendRequests,
      transactions,
      notifications,
      unreadNotificationCount,
      isLoading,
      isInitialized,
      lastUpdated,
      isOnline,
      refreshAll,
      refreshRooms,
      refreshFriends,
      refreshPersonas,
      refreshWallet,
      refreshNotifications,
      refreshUserInfo,
      refreshQuickSync,
      switchPersona,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      deleteReadNotifications,
      deleteAllNotifications,
      addNotification,
    ]
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
};