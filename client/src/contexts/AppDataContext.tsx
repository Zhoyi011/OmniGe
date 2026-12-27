// client/src/contexts/AppDataContext.tsx
// 全量接入 Supabase Auth + PostgreSQL + Realtime 的核心全局数据中心（无 Mock 回退）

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
import toast from 'react-hot-toast';
import type { Session } from '@supabase/supabase-js';
import { formatRoomLastMessagePreview, type Room, type Persona, type User, type Message } from '../services/api';
import {
  formatMessageSenderWithNumber,
  formatPersonaNameWithNumber,
  resolvePersonaNumber,
} from '../utils/personaNumber';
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
import {
  clearIdentitySnapshot,
  getEffectiveIdentityFallback,
  parseStoredSupabaseSession,
  readCachedRoomsSnapshot,
  readIdentitySnapshot,
  updateIdentitySnapshot,
  writeCachedRoomsSnapshot,
} from '../services/identitySnapshot';
import {
  isMessageMentioningMe,
  readUnreadMentionsMap,
  writeUnreadMentionsMap,
} from '../utils/mentionHelper';
import { APP_RESUME_EVENT } from '../services/authLifecycleService';
import { emitRealtimeMailToast } from '../utils/mailboxToast';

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
  title?: string;
  message: string;
  content?: string;
  read: boolean;
  createdAt: string;
  metadata?: Record<string, unknown>;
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
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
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

function createInitialBootstrapState() {
  if (!isSupabaseConfigured) {
    return {
      authSession: null as Session | null,
      userInfo: null as User | null,
      personas: [] as Persona[],
      currentPersona: null as Persona | null,
      activePersonaId: null as string | null,
      rooms: [] as Room[],
      pendingRooms: [] as Room[],
      isInitialized: true,
      userId: null as string | null,
      accessToken: '',
      myPersonaIds: [] as string[],
    };
  }

  const stored = parseStoredSupabaseSession();
  if (!stored) {
    return {
      authSession: null as Session | null,
      userInfo: null as User | null,
      personas: [] as Persona[],
      currentPersona: null as Persona | null,
      activePersonaId: null as string | null,
      rooms: [] as Room[],
      pendingRooms: [] as Room[],
      isInitialized: false,
      userId: null as string | null,
      accessToken: '',
      myPersonaIds: [] as string[],
    };
  }

  const snapshot = readIdentitySnapshot(stored.userId);
  const roomsSnap = readCachedRoomsSnapshot(stored.userId);
  const cachedPersonas = snapshot?.personas || [];
  if (cachedPersonas.length > 0) {
    socketService.cachePersonaSummaries(cachedPersonas as unknown as Record<string, any>[]);
  }

  let storedPreferredId: string | null = null;
  try {
    storedPreferredId =
      typeof window !== 'undefined' ? window.localStorage.getItem('lastUsedPersonaId') : null;
  } catch {
    storedPreferredId = null;
  }

  const activeId =
    snapshot?.activePersonaId ||
    snapshot?.userInfo?.activePersonaId ||
    storedPreferredId ||
    cachedPersonas[0]?._id ||
    null;
  const currentP =
    cachedPersonas.find((p) => p._id === activeId) || cachedPersonas[0] || null;

  const cachedRooms = roomsSnap?.rooms || [];
  const storedMentions = readUnreadMentionsMap(stored.userId);
  const hydratedRooms = cachedRooms.map((r) => {
    const mCount = storedMentions[r._id] || 0;
    return mCount > 0 || r.hasUnreadMention
      ? { ...r, unreadMentionCount: Math.max(mCount, r.unreadMentionCount || 0), hasUnreadMention: true }
      : r;
  });

  return {
    authSession: stored.rawSession as unknown as Session,
    userInfo: snapshot?.userInfo || null,
    personas: cachedPersonas,
    currentPersona: currentP,
    activePersonaId: currentP?._id || activeId,
    rooms: hydratedRooms,
    pendingRooms: roomsSnap?.pendingRooms || [],
    isInitialized: Boolean(snapshot?.userInfo),
    userId: stored.userId,
    accessToken: stored.accessToken,
    myPersonaIds: snapshot?.myPersonaIds || [],
  };
}

export const AppDataProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [initialBootstrap] = useState(createInitialBootstrapState);
  const [authSession, setAuthSession] = useState<Session | null>(initialBootstrap.authSession);
  const [userInfo, setUserInfo] = useState<User | null>(initialBootstrap.userInfo);
  const [userStats, setUserStats] = useState<any>(null);
  const [personas, setPersonas] = useState<Persona[]>(initialBootstrap.personas);
  const [currentPersona, setCurrentPersona] = useState<Persona | null>(
    initialBootstrap.currentPersona
  );
  const [activePersonaId, setActivePersonaId] = useState<string | null>(
    initialBootstrap.activePersonaId
  );
  const [rooms, setRooms] = useState<Room[]>(initialBootstrap.rooms);
  const [pendingRooms, setPendingRooms] = useState<Room[]>(initialBootstrap.pendingRooms);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialized, setIsInitialized] = useState(initialBootstrap.isInitialized);
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const lastSessionKeyRef = React.useRef<string>(
    initialBootstrap.userId ? `${initialBootstrap.userId}:${initialBootstrap.accessToken}` : ''
  );
  const lastSyncedUserIdRef = React.useRef<string>('');
  const inFlightSyncUidRef = React.useRef<string>('');
  const userInfoRef = React.useRef<User | null>(initialBootstrap.userInfo);
  const seenRoomMsgIdsRef = React.useRef<Set<string>>(new Set());
  const selfSentMsgIdsRef = React.useRef<Set<string>>(new Set());
  const seenNotifIdsRef = React.useRef<Set<string>>(new Set());
  const currentUserIdRef = React.useRef<string | null>(initialBootstrap.userId);
  const currentPersonaIdRef = React.useRef<string | null>(
    initialBootstrap.currentPersona?._id || initialBootstrap.activePersonaId
  );
  const myPersonaIdsRef = React.useRef<Set<string>>(new Set(initialBootstrap.myPersonaIds));
  const myPersonaNamesRef = React.useRef<Set<string>>(new Set());
  const unreadMentionsMapRef = React.useRef<Record<string, number>>(
    readUnreadMentionsMap(initialBootstrap.userId)
  );
  const roomsRef = React.useRef<Room[]>(initialBootstrap.rooms);
  const pendingRoomsRef = React.useRef<Room[]>(initialBootstrap.pendingRooms);
  const refreshNotificationsRef = React.useRef<() => Promise<void>>(async () => {});
  const refreshFriendsRef = React.useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    userInfoRef.current = userInfo;
    if (userInfo) {
      notificationService.syncDefaultsFromProfile({
        desktopEnabled: userInfo.notifications,
        soundEnabled: userInfo.soundEnabled,
      });
    }
  }, [userInfo]);

  useEffect(() => {
    currentUserIdRef.current = authSession?.user?.id || userInfo?._id || null;
    unreadMentionsMapRef.current = readUnreadMentionsMap(currentUserIdRef.current);
  }, [authSession?.user?.id, userInfo?._id]);

  useEffect(() => {
    currentPersonaIdRef.current = currentPersona?._id || null;
  }, [currentPersona?._id]);

  useEffect(() => {
    const nextIds = new Set<string>();
    const nextNames = new Set<string>();
    const addPersonaMentionKeys = (p?: Persona | null) => {
      if (!p) return;
      if (p._id) nextIds.add(String(p._id));
      const num = resolvePersonaNumber(p);
      if (num) {
        // 非原创角色带编号：仅匹配带对应编号的 @提及（如 @白昼 #2），避免被 @白昼 #1 误触发
        nextNames.add(formatPersonaNameWithNumber(p).toLowerCase());
        if (p.name) {
          nextNames.add(formatPersonaNameWithNumber({ ...p, displayName: p.name }).toLowerCase());
        }
      } else {
        // 原创角色或无编号角色：匹配裸名
        if (p.displayName) nextNames.add(String(p.displayName).trim().toLowerCase());
        if (p.name) nextNames.add(String(p.name).trim().toLowerCase());
      }
    };
    for (const p of personas) {
      addPersonaMentionKeys(p);
    }
    addPersonaMentionKeys(currentPersona);
    myPersonaIdsRef.current = nextIds;
    myPersonaNamesRef.current = nextNames;
  }, [personas, currentPersona]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    pendingRoomsRef.current = pendingRooms;
  }, [pendingRooms]);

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

      const { data, error } = await supabase
        .from('personas')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });

      if (error || !data) {
        if (error) {
          console.warn('[AppDataContext] load personas skipped (keeping cached snapshot):', error.message);
        }
        return;
      }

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
      updateIdentitySnapshot(uid, {
        personas: mapped,
        activePersonaId: nextCurrent?._id || null,
      });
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

      const { data: roomRows, error: roomErr } = await supabase
        .from('rooms')
        .select('*, room_members(id, user_id, role, status, persona_id, personas:persona_id(id, name, display_name, avatar_url))')
        .in('id', allRoomIds)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });

      if (roomErr || !roomRows) {
        if (roomErr) {
          console.warn('[AppDataContext] load rooms skipped (keeping cached snapshot):', roomErr.message);
        }
        return;
      }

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
        const mentionIdentity = {
          currentUserId: uid,
          activePersonaId: currentPersonaIdRef.current,
          myPersonaIds: myPersonaIdsRef.current,
          myPersonaNames: myPersonaNamesRef.current,
        };
        const nextMentionsMap: Record<string, number> = {};

        await Promise.all(
          joined.map(async (room) => {
            const lastReadAt = lastReadByRoom.get(room._id);
            const [latestRes, countRes, unreadRowsRes] = await Promise.all([
              supabase
                .from('messages')
                .select(
                  'id, room_id, content, is_action, is_pat, is_recalled, is_emoji, is_audio, ai_persona_id, metadata, created_at, personas:persona_id(id, name, display_name, category, role_mode, ai_origin, instance_number, same_name_number)'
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
                    .select('id, user_id, persona_id, ai_persona_id, content, mentions, is_pat, pat_data, is_recalled, is_deleted, metadata, reply_to')
                    .eq('room_id', room._id)
                    .eq('is_deleted', false)
                    .eq('is_recalled', false)
                    .gt('created_at', lastReadAt)
                    .neq('user_id', uid)
                    .order('created_at', { ascending: false })
                    .limit(60)
                : Promise.resolve({ data: [] as any[] }),
            ]);

            if (typeof countRes.count === 'number') {
              room.messageCount = countRes.count;
            }
            const unreadRows = Array.isArray((unreadRowsRes as any)?.data)
              ? ((unreadRowsRes as any).data as Record<string, any>[])
              : [];
            if (lastReadAt) {
              room.unreadCount = unreadRows.length;
              const unreadReplyIds = Array.from(
                new Set(unreadRows.map((r) => r.reply_to).filter(Boolean).map(String))
              );
              const replyAuthorMap = new Map<string, { user_id?: string; persona_id?: string }>();
              if (unreadReplyIds.length > 0) {
                try {
                  const { data: rRows } = await supabase
                    .from('messages')
                    .select('id, user_id, persona_id')
                    .in('id', unreadReplyIds);
                  for (const rr of rRows || []) {
                    replyAuthorMap.set(String(rr.id), {
                      user_id: rr.user_id ? String(rr.user_id) : undefined,
                      persona_id: rr.persona_id ? String(rr.persona_id) : undefined,
                    });
                  }
                } catch {
                  // non-fatal
                }
              }
              let mentionCount = 0;
              for (const row of unreadRows) {
                const enrichedRow =
                  row.reply_to && replyAuthorMap.has(String(row.reply_to))
                    ? { ...row, reply_message: replyAuthorMap.get(String(row.reply_to)) }
                    : row;
                if (isMessageMentioningMe(enrichedRow, mentionIdentity)) {
                  mentionCount += 1;
                }
              }
              if (mentionCount > 0) {
                room.unreadMentionCount = mentionCount;
                room.hasUnreadMention = true;
                nextMentionsMap[room._id] = mentionCount;
              } else {
                room.unreadMentionCount = 0;
                room.hasUnreadMention = false;
              }
            } else if ((unreadMentionsMapRef.current[room._id] || 0) > 0) {
              room.unreadMentionCount = unreadMentionsMapRef.current[room._id];
              room.hasUnreadMention = true;
              nextMentionsMap[room._id] = unreadMentionsMapRef.current[room._id];
            }

            const last = latestRes.data as any;
            if (last) {
              const lastId = String(last.id);
              seenRoomMsgIdsRef.current.add(lastId);
              const meta =
                last.metadata && typeof last.metadata === 'object' ? last.metadata : {};
              const lastPersona = last.personas
                ? {
                    name: last.personas.name,
                    displayName: last.personas.display_name,
                    category: last.personas.category,
                    roleMode: last.personas.role_mode,
                    aiOrigin: last.personas.ai_origin,
                    instanceNumber: last.personas.instance_number,
                    sameNameNumber: last.personas.same_name_number,
                  }
                : null;
              room.lastMessage = {
                _id: lastId,
                content: formatRoomLastMessagePreview(last),
                senderName: formatMessageSenderWithNumber({
                  persona: lastPersona,
                  metadata: meta,
                  isAiReply: Boolean(last.ai_persona_id || meta.isAiReply),
                  fallbackName: '旅人',
                }),
                createdAt: String(last.created_at),
                isAction: Boolean(last.is_action),
                isRecalled: Boolean(last.is_recalled),
              };
            }
          })
        );

        unreadMentionsMapRef.current = nextMentionsMap;
        writeUnreadMentionsMap(uid, nextMentionsMap);

        joined.sort((a, b) => {
          const ta = new Date(a.lastMessage?.createdAt || a.updatedAt || a.createdAt).getTime();
          const tb = new Date(b.lastMessage?.createdAt || b.updatedAt || b.createdAt).getTime();
          return tb - ta;
        });
      }

      setRooms(joined);
      setPendingRooms(pending);
      writeCachedRoomsSnapshot(uid, joined, pending);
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
      .select('id,type,amount,currency,balance_after,description,created_at')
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
    const uid = authSession?.user?.id || currentUserIdRef.current;
    if (!isSupabaseConfigured || !uid) {
      setNotifications([]);
      return;
    }
    let { data, error } = await supabase
      .from('notifications')
      .select('id,type,title,message,content,is_read,created_at,metadata')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(120);

    if (error) {
      const retry = await supabase
        .from('notifications')
        .select('id,type,message,is_read,created_at,metadata')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(120);
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      console.warn('[AppDataContext] refreshNotifications failed:', error.message);
      return;
    }

    const list: Notification[] = (data || []).map((row: any) => ({
      _id: String(row.id),
      type: String(row.type || 'system'),
      title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : undefined,
      message: String(row.message || row.content || ''),
      content: typeof row.content === 'string' ? row.content : undefined,
      read: Boolean(row.is_read),
      createdAt: String(row.created_at),
      metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    }));
    setNotifications(list);
    setUnreadTotal(list.filter((n) => !n.read).length);
  }, [authSession?.user?.id]);

  useEffect(() => {
    refreshNotificationsRef.current = refreshNotifications;
  }, [refreshNotifications]);

  useEffect(() => {
    refreshFriendsRef.current = refreshFriends;
  }, [refreshFriends]);

  const syncUserFromSession = useCallback(
    async (session: Session | null, options?: { forceFullSync?: boolean }) => {
      const nextKey = session?.user
        ? `${session.user.id}:${session.access_token}`
        : 'signed-out';
      lastSessionKeyRef.current = nextKey;
      currentUserIdRef.current = session?.user?.id || null;
      setAuthSession(session);
      if (!session?.user) {
        lastSyncedUserIdRef.current = '';
        userInfoRef.current = null;
        myPersonaIdsRef.current = new Set();
        currentPersonaIdRef.current = null;
        selfSentMsgIdsRef.current.clear();
        clearIdentitySnapshot();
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

      const uid = session.user.id;
      socketService.connect(session.access_token, uid);

      // 同一账号的令牌续期或窗口切回仅做后台静默同步，不重置或阻塞当前界面
      const isAlreadyCloudSynced =
        !options?.forceFullSync &&
        lastSyncedUserIdRef.current === uid &&
        userInfoRef.current?._id === uid;

      if (isAlreadyCloudSynced) {
        void Promise.all([
          refreshPersonas(uid, userInfoRef.current?.activePersonaId || null),
          refreshRooms(uid),
        ]).catch(() => {});
        return;
      }

      const hasCachedIdentity = Boolean(
        userInfoRef.current?._id === uid || readIdentitySnapshot(uid)?.userInfo
      );
      if (!options?.forceFullSync && inFlightSyncUidRef.current === uid) {
        return;
      }
      inFlightSyncUidRef.current = uid;
      if (!hasCachedIdentity) {
        setIsLoading(true);
      }

      try {
        let profileRow: Record<string, unknown> | null = null;
        let profileFetchFailed = false;
        if (isSupabaseConfigured) {
          const { data, error: profileErr } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', uid)
            .maybeSingle();

          if (data) {
            profileRow = data as Record<string, unknown>;
          } else if (profileErr) {
            profileFetchFailed = true;
            console.warn('[AppDataContext] profile fetch failed (preserving cached userInfo):', profileErr.message);
          } else {
            // 💡 自愈机制：若 Trigger 因并发延迟未创建 profile，前端静默补全插入
            const meta = (session.user.user_metadata || {}) as Record<string, unknown>;
            const rawName =
              (typeof meta.username === 'string' && meta.username) ||
              (typeof meta.full_name === 'string' && meta.full_name) ||
              (session.user.email ? session.user.email.split('@')[0] : 'traveler');
            const newProfile = {
              id: uid,
              email: session.user.email || '',
              username: rawName + '_' + uid.slice(0, 4),
              display_name: rawName,
              avatar_url: (typeof meta.avatar_url === 'string' && meta.avatar_url) || '',
              my_referral_code: 'OMNIGE-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
            };
            const { data: inserted, error: upsertErr } = await supabase
              .from('profiles')
              .upsert(newProfile, { onConflict: 'id' })
              .select('*')
              .maybeSingle();
            if (inserted) {
              profileRow = inserted as Record<string, unknown>;
            } else if (upsertErr) {
              profileFetchFailed = true;
            }
          }
        }

        const cachedSnapshotUser =
          userInfoRef.current?._id === uid
            ? userInfoRef.current
            : readIdentitySnapshot(uid)?.userInfo || null;
        const mappedUser =
          profileFetchFailed && cachedSnapshotUser
            ? cachedSnapshotUser
            : mapSupabaseUserToAppUser(session.user, profileRow);
        userInfoRef.current = mappedUser;
        setUserInfo(mappedUser);
        if (!profileFetchFailed || !cachedSnapshotUser) {
          updateIdentitySnapshot(uid, { userInfo: mappedUser });
        }
        notificationService.syncDefaultsFromProfile({
          desktopEnabled: mappedUser.notifications,
          soundEnabled: mappedUser.soundEnabled,
        });
        lastSyncedUserIdRef.current = uid;
        setIsInitialized(true);

        await Promise.all([
          refreshPersonas(uid, mappedUser.activePersonaId || null),
          refreshRooms(uid),
          statsApi.getMyStats().then(setUserStats).catch(() => setUserStats(null)),
          (async () => {
            let { data, error } = await supabase
              .from('notifications')
              .select('id,type,title,message,content,is_read,created_at,metadata')
              .eq('user_id', uid)
              .order('created_at', { ascending: false })
              .limit(120);
            if (error) {
              const retry = await supabase
                .from('notifications')
                .select('id,type,message,is_read,created_at,metadata')
                .eq('user_id', uid)
                .order('created_at', { ascending: false })
                .limit(120);
              data = retry.data as typeof data;
              error = retry.error;
            }
            if (error) {
              console.warn('[AppDataContext] initial notifications fetch failed:', error.message);
              return;
            }
            const list: Notification[] = (data || []).map((row: any) => ({
              _id: String(row.id),
              type: String(row.type || 'system'),
              title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : undefined,
              message: String(row.message || row.content || ''),
              content: typeof row.content === 'string' ? row.content : undefined,
              read: Boolean(row.is_read),
              createdAt: String(row.created_at),
              metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
            }));
            setNotifications(list);
            setUnreadTotal(list.filter((n) => !n.read).length);
          })(),
          supabase
            .from('transactions')
            .select('id,type,amount,description,created_at')
            .eq('user_id', uid)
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
        if (inFlightSyncUidRef.current === uid) {
          inFlightSyncUidRef.current = '';
        }
        setIsLoading(false);
        setIsInitialized(true);
      }
    },
    [refreshPersonas, refreshRooms]
  );

  const refreshUserInfo = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const { data } = await supabase.auth.getSession();
    await syncUserFromSession(data.session, { forceFullSync: true });
  }, [syncUserFromSession]);

  const refreshAll = useCallback(async () => {
    await refreshUserInfo();
  }, [refreshUserInfo]);

  const refreshQuickSync = useCallback(async () => {
    await Promise.all([refreshRooms(), refreshNotifications(), refreshFriends()]);
    return { success: true };
  }, [refreshFriends, refreshNotifications, refreshRooms]);

  const wasOnlineRef = useRef<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!wasOnlineRef.current) {
        wasOnlineRef.current = true;
        toast.success('网络已恢复连接', { id: 'omnige-network-status', duration: 2500 });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      if (wasOnlineRef.current) {
        wasOnlineRef.current = false;
        toast.error('当前网络已断开，恢复后将自动重连', {
          id: 'omnige-network-status',
          duration: 4000,
        });
      }
    };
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
    if (initialBootstrap.userId && initialBootstrap.accessToken) {
      socketService.connect(initialBootstrap.accessToken, initialBootstrap.userId);
    }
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

    const handleRefreshEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string }>)?.detail;
      if (detail?.type === 'notifications') {
        void refreshNotificationsRef.current();
        return;
      }
      if (detail?.type === 'friends') {
        void refreshFriendsRef.current();
        return;
      }
      void refreshUserInfo();
    };

    window.addEventListener('focus', syncIfSessionChanged);
    window.addEventListener(APP_RESUME_EVENT, syncIfSessionChanged);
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

      const fallbackIdentity = getEffectiveIdentityFallback({
        currentUserId: currentUserIdRef.current,
        activePersonaId: currentPersonaIdRef.current,
        myPersonaIds: myPersonaIdsRef.current,
      });

      const isSelf = isSelfAuthoredMessage({
        rawMsg,
        fromSelfEvent,
        currentUserId: fallbackIdentity.currentUserId,
        activePersonaId: fallbackIdentity.activePersonaId,
        myPersonaIds: fallbackIdentity.myPersonaIds,
        selfSentMessageIds: selfSentMsgIdsRef.current,
      });

      const senderName = formatMessageSenderWithNumber({
        persona: typeof rawMsg.personaId === 'object' && rawMsg.personaId ? rawMsg.personaId : null,
        metadata: rawMsg.metadata,
        isAiReply: Boolean(rawMsg.aiPersonaId || rawMsg.ai_persona_id || rawMsg.metadata?.isAiReply),
        fallbackName: '旅人',
      });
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

      const shouldCountUnread = isNewMessageId && !isSelf && (!isViewingThisRoom || isPageBackground);
      const isMentioningMe =
        shouldCountUnread &&
        isMessageMentioningMe(rawMsg, {
          currentUserId: fallbackIdentity.currentUserId,
          activePersonaId: fallbackIdentity.activePersonaId,
          myPersonaIds: fallbackIdentity.myPersonaIds,
          myPersonaNames: myPersonaNamesRef.current,
        });

      if (isMentioningMe) {
        const nextCount = (unreadMentionsMapRef.current[msgRoomId] || 0) + 1;
        unreadMentionsMapRef.current = {
          ...unreadMentionsMapRef.current,
          [msgRoomId]: nextCount,
        };
        writeUnreadMentionsMap(fallbackIdentity.currentUserId, unreadMentionsMapRef.current);
      }

      setRooms((prev) => {
        const idx = prev.findIndex((r) => r._id === msgRoomId);
        if (idx === -1) return prev;
        const target = prev[idx];
        const nextUnreadMentionCount = isMentioningMe
          ? (target.unreadMentionCount || 0) + 1
          : target.unreadMentionCount || 0;

        const nextRoom: Room = {
          ...target,
          updatedAt: createdAt,
          messageCount: isNewMessageId ? (target.messageCount || 0) + 1 : target.messageCount || 0,
          unreadCount: shouldCountUnread ? (target.unreadCount || 0) + 1 : target.unreadCount || 0,
          unreadMentionCount: nextUnreadMentionCount,
          hasUnreadMention: nextUnreadMentionCount > 0 || Boolean(target.hasUnreadMention && !isViewingThisRoom),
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
        const updatedList = [nextRoom, ...rest];
        if (fallbackIdentity.currentUserId) {
          writeCachedRoomsSnapshot(fallbackIdentity.currentUserId, updatedList, pendingRoomsRef.current);
        }
        return updatedList;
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
            isPat: Boolean(rawMsg.isPat),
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
      if (unreadMentionsMapRef.current[targetRoomId]) {
        const nextMap = { ...unreadMentionsMapRef.current };
        delete nextMap[targetRoomId];
        unreadMentionsMapRef.current = nextMap;
        writeUnreadMentionsMap(currentUserIdRef.current, nextMap);
      }
      setRooms((prev) => {
        const updated = prev.map((r) =>
          r._id === targetRoomId
            ? { ...r, unreadCount: 0, unreadMentionCount: 0, hasUnreadMention: false }
            : r
        );
        if (currentUserIdRef.current) {
          writeCachedRoomsSnapshot(currentUserIdRef.current, updated, pendingRoomsRef.current);
        }
        return updated;
      });
    };

    const handleRealtimeNotif = (row: any) => {
      if (!row) return;
      const notifId = String(row.id || `notif-${Date.now()}`);
      if (seenNotifIdsRef.current.has(notifId)) return;
      seenNotifIdsRef.current.add(notifId);

      const mappedNotif: Notification = {
        _id: notifId,
        type: String(row.type || 'system'),
        title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : undefined,
        message: String(row.message || row.content || ''),
        content: typeof row.content === 'string' ? row.content : undefined,
        read: Boolean(row.is_read),
        createdAt: String(row.created_at || new Date().toISOString()),
        metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
      };

      let isNewlyInserted = false;
      setNotifications((prev) => {
        if (prev.some((n) => n._id === notifId)) return prev;
        isNewlyInserted = true;
        return [mappedNotif, ...prev];
      });
      if (!mappedNotif.read && isNewlyInserted) {
        setUnreadTotal((prev) => prev + 1);
        emitRealtimeMailToast({
          id: notifId,
          type: mappedNotif.type,
          title: mappedNotif.title,
          message: mappedNotif.message,
          content: mappedNotif.content,
          metadata: mappedNotif.metadata,
        });
        void notificationService.notifySystemNotice({
          id: notifId,
          type: mappedNotif.type,
          title: mappedNotif.title,
          message: mappedNotif.message,
        });
      }
    };

    const handleRealtimeNotifUpdated = (row: any) => {
      if (!row?.id) return;
      const notifId = String(row.id);
      setNotifications((prev) => {
        let changed = false;
        const next = prev.map((n) => {
          if (n._id !== notifId) return n;
          changed = true;
          return {
            ...n,
            type: row.type ? String(row.type) : n.type,
            title:
              typeof row.title === 'string' && row.title.trim() ? row.title.trim() : n.title,
            message:
              row.message !== undefined || row.content !== undefined
                ? String(row.message || row.content || '')
                : n.message,
            content: typeof row.content === 'string' ? row.content : n.content,
            read: row.is_read !== undefined ? Boolean(row.is_read) : n.read,
            metadata:
              row.metadata && typeof row.metadata === 'object' ? row.metadata : n.metadata,
          };
        });
        if (changed) {
          setUnreadTotal(next.filter((n) => !n.read).length);
        }
        return changed ? next : prev;
      });
    };

    const handleRealtimeNotifDeleted = (row: any) => {
      if (!row?.id) return;
      const notifId = String(row.id);
      setNotifications((prev) => {
        const next = prev.filter((n) => n._id !== notifId);
        if (next.length !== prev.length) {
          setUnreadTotal(next.filter((n) => !n.read).length);
          return next;
        }
        return prev;
      });
    };

    const handleUserChannelResync = () => {
      void refreshNotificationsRef.current();
    };

    socketService.on('notification', handleRealtimeNotif);
    socketService.on('notification-updated', handleRealtimeNotifUpdated);
    socketService.on('notification-deleted', handleRealtimeNotifDeleted);
    socketService.on('user-channel-resync', handleUserChannelResync);
    socketService.on('new-message', handleRealtimeNewMessage);
    socketService.on('background-room-message', handleBackgroundRoomMessage);
    window.addEventListener('omnige:room-message-sent', handleLocalRoomMessageSent);
    window.addEventListener('omnige:room-marked-read', handleRoomMarkedRead);

    return () => {
      mounted = false;
      subscriptionData.subscription.unsubscribe();
      window.removeEventListener('focus', syncIfSessionChanged);
      window.removeEventListener(APP_RESUME_EVENT, syncIfSessionChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('refreshData', handleRefreshEvent);
      socketService.off('notification', handleRealtimeNotif);
      socketService.off('notification-updated', handleRealtimeNotifUpdated);
      socketService.off('notification-deleted', handleRealtimeNotifDeleted);
      socketService.off('user-channel-resync', handleUserChannelResync);
      socketService.off('new-message', handleRealtimeNewMessage);
      socketService.off('background-room-message', handleBackgroundRoomMessage);
      window.removeEventListener('omnige:room-message-sent', handleLocalRoomMessageSent);
      window.removeEventListener('omnige:room-marked-read', handleRoomMarkedRead);
    };
  }, [refreshUserInfo, syncUserFromSession]);

  const switchPersona = useCallback(
    async (persona: Persona) => {
      currentPersonaIdRef.current = persona._id;
      myPersonaIdsRef.current.add(String(persona._id));
      setCurrentPersona(persona);
      setActivePersonaId(persona._id);
      try {
        localStorage.setItem('lastUsedPersonaId', persona._id);
      } catch {
        // ignore
      }
      const uid = authSession?.user?.id || currentUserIdRef.current;
      if (uid) {
        updateIdentitySnapshot(uid, { activePersonaId: persona._id });
      }
      if (isSupabaseConfigured && uid) {
        await supabase
          .from('profiles')
          .update({ active_persona_id: persona._id })
          .eq('id', uid);
      }
      window.dispatchEvent(new CustomEvent('personaChanged', { detail: persona }));
      return true;
    },
    [authSession?.user?.id]
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      const uid = authSession?.user?.id || currentUserIdRef.current;
      let prevSnapshot: Notification[] | null = null;
      setNotifications((prev) => {
        prevSnapshot = prev;
        const next = prev.map((n) => (n._id === id ? { ...n, read: true } : n));
        setUnreadTotal(next.filter((n) => !n.read).length);
        return next;
      });
      if (isSupabaseConfigured && uid) {
        const { error } = await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('id', id)
          .eq('user_id', uid);
        if (error) {
          if (prevSnapshot) {
            setNotifications(prevSnapshot);
            setUnreadTotal(prevSnapshot.filter((n) => !n.read).length);
          }
          throw error;
        }
      }
    },
    [authSession?.user?.id]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const uid = authSession?.user?.id || currentUserIdRef.current;
    let prevSnapshot: Notification[] | null = null;
    setNotifications((prev) => {
      prevSnapshot = prev;
      return prev.map((n) => ({ ...n, read: true }));
    });
    setUnreadTotal(0);
    if (isSupabaseConfigured && uid) {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', uid)
        .eq('is_read', false);
      if (error) {
        if (prevSnapshot) {
          setNotifications(prevSnapshot);
          setUnreadTotal(prevSnapshot.filter((n) => !n.read).length);
        }
        throw error;
      }
    }
  }, [authSession?.user?.id]);

  const deleteNotification = useCallback(
    async (id: string) => {
      const uid = authSession?.user?.id || currentUserIdRef.current;
      let prevSnapshot: Notification[] | null = null;
      setNotifications((prev) => {
        prevSnapshot = prev;
        const next = prev.filter((n) => n._id !== id);
        setUnreadTotal(next.filter((n) => !n.read).length);
        return next;
      });
      if (isSupabaseConfigured && uid) {
        const { error } = await supabase
          .from('notifications')
          .delete()
          .eq('id', id)
          .eq('user_id', uid);
        if (error) {
          if (prevSnapshot) {
            setNotifications(prevSnapshot);
            setUnreadTotal(prevSnapshot.filter((n) => !n.read).length);
          }
          throw error;
        }
      }
    },
    [authSession?.user?.id]
  );

  const deleteReadNotifications = useCallback(async () => {
    const uid = authSession?.user?.id || currentUserIdRef.current;
    let prevSnapshot: Notification[] | null = null;
    setNotifications((prev) => {
      prevSnapshot = prev;
      const next = prev.filter((n) => !n.read);
      setUnreadTotal(next.filter((n) => !n.read).length);
      return next;
    });
    if (isSupabaseConfigured && uid) {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('user_id', uid)
        .eq('is_read', true);
      if (error) {
        if (prevSnapshot) {
          setNotifications(prevSnapshot);
          setUnreadTotal(prevSnapshot.filter((n) => !n.read).length);
        }
        throw error;
      }
    }
  }, [authSession?.user?.id]);

  const deleteAllNotifications = useCallback(async () => {
    const uid = authSession?.user?.id || currentUserIdRef.current;
    let prevSnapshot: Notification[] | null = null;
    setNotifications((prev) => {
      prevSnapshot = prev;
      return [];
    });
    setUnreadTotal(0);
    if (isSupabaseConfigured && uid) {
      const { error } = await supabase.from('notifications').delete().eq('user_id', uid);
      if (error) {
        if (prevSnapshot) {
          setNotifications(prevSnapshot);
          setUnreadTotal(prevSnapshot.filter((n) => !n.read).length);
        }
        throw error;
      }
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