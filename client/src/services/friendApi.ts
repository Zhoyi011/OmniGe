// client/src/services/friendApi.ts
// 角色好友关系、好友动态流与独立私聊（private_messages）Supabase 原生接口

import { OFFICIAL_WEIMING_PERSONA_ID, resolvePersonaAvatar } from '../constants/assets';
import {
  getFastAuthSession,
  getFastAuthUser,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import type { SpeechStyleConfig } from '../types/ai';
import { mapDbPrivateMessage } from './mappers';
import {
  normalizeModeratedImages,
  type MediaModerationStatus,
  type ModeratedImageItem,
} from './moderationService';
import { socketService } from './socket';
import { statsApi } from './statsApi';
import { recordClientLog } from './clientLogService';
import { dispatchDmFcmPush, dispatchFriendEventFcmPush } from './fcmPushDispatch';
import {
  classifyFriendErrorMessage,
  expandFriendshipPerspectives,
  isFriendshipPermissionDeniedError,
  resolvePersonaPairRelationship,
  validateFriendRequestPair,
} from '../utils/friendRelationshipHelpers';

export { OFFICIAL_WEIMING_PERSONA_ID };

const PRIVATE_MESSAGE_SELECT =
  '*, sender_persona:sender_persona_id(id, name, display_name, avatar_url, role_mode, category, ai_origin, instance_number, same_name_number, equipped, level, title)';

export interface FriendPersona {
  id: string;
  _id?: string;
  userId?: string;
  name: string;
  displayName?: string;
  avatar?: string;
  avatarFrame?: string | null;
  equipped?: {
    avatarFrame?: {
      name?: string;
      image?: string;
    } | string | null;
  } | null;
  category?: 'public' | 'original' | 'ai';
  roleMode?: 'normal' | 'oc';
  aiOrigin?: 'public' | 'original' | null;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
  linkedAiPersonaId?: string | null;
  speechStyleConfig?: SpeechStyleConfig;
  isPublic?: boolean;
  status?: string;
  isDefaultPinnedAi?: boolean;
  signature?: string;
  friendCode?: string;
  lastUsedAt?: string;
  createdAt?: string;
}

export interface Friend {
  id: string;
  _id?: string;
  myPersonaId?: string;
  friend: FriendPersona;
  createdAt: string;
}

export type RequestPersona = FriendPersona;

export interface FriendRequest {
  id: string;
  _id?: string;
  toPersonaId?: string;
  fromPersona: RequestPersona;
  message: string;
  createdAt: string;
}

export interface OutgoingFriendRequest {
  id: string;
  _id?: string;
  fromPersonaId: string;
  fromPersona?: RequestPersona;
  toPersona: RequestPersona;
  message: string;
  createdAt: string;
}

export interface SearchPersonaResult extends FriendPersona {
  isFriend: boolean;
  requestStatus: 'sent' | 'received' | null;
  pendingRequestId?: string;
}

export interface RelationshipDetails {
  status: 'self' | 'friend' | 'sent' | 'received' | 'none';
  matchedMyPersonaId?: string;
  friendshipId?: string;
  incomingRequestId?: string;
  outgoingRequestId?: string;
  isAiAuto?: boolean;
}

export type PrivateChatMessage = ReturnType<typeof mapDbPrivateMessage>;

export interface DmLastMessageSummary {
  content: string;
  createdAt: string;
  isAction?: boolean;
  isRecalled?: boolean;
  isEmoji?: boolean;
  isAudio?: boolean;
  senderPersonaId?: string;
}

export interface DmInboxSummary {
  unreadByPersona: Record<string, number>;
  lastMessageByPersona: Record<string, DmLastMessageSummary>;
  totalDmUnread: number;
}

export interface FeedPost {
  _id: string;
  userId?: string;
  content: string;
  images?: string[];
  imageItems?: ModeratedImageItem[];
  moderationStatus?: MediaModerationStatus;
  moderationMeta?: Record<string, unknown>;
  personaId?: {
    _id: string;
    name: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string | null;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
    equipped?: {
      avatarFrame?: {
        name?: string;
        image?: string;
      } | null;
    } | null;
  };
  likeCount: number;
  commentCount: number;
  isLiked?: boolean;
  createdAt: string;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

type DbRow = Record<string, unknown>;

type FriendshipJoinRow = {
  id: string;
  persona_id: string;
  friend_persona_id: string;
  status?: string | null;
  request_message?: string | null;
  created_at: string;
  requester?: DbRow | DbRow[] | null;
  recipient?: DbRow | DbRow[] | null;
};

type FriendshipBasicRow = {
  id?: unknown;
  persona_id?: unknown;
  friend_persona_id?: unknown;
  status?: string | null;
};

type DmInboxMessageRow = {
  sender_user_id?: unknown;
  receiver_user_id?: unknown;
  sender_persona_id?: unknown;
  receiver_persona_id?: unknown;
  content?: unknown;
  is_action?: unknown;
  is_emoji?: unknown;
  is_audio?: unknown;
  is_read?: unknown;
  is_recalled?: unknown;
  is_deleted_by_sender?: unknown;
  is_deleted_by_receiver?: unknown;
  created_at?: unknown;
};

type FeedPostRow = {
  id?: unknown;
  user_id?: unknown;
  content?: unknown;
  images?: unknown;
  image_items?: unknown;
  moderation_status?: unknown;
  moderation_meta?: unknown;
  likes_count?: unknown;
  comments_count?: unknown;
  created_at?: unknown;
  post_likes?: Array<{ user_id?: unknown }> | null;
  personas?: DbRow | null;
};

function asFrameObject(value: unknown): { name?: string; image?: string } | null {
  if (!value || typeof value !== 'object') return null;
  const obj = value as Record<string, unknown>;
  return {
    name: typeof obj.name === 'string' ? obj.name : undefined,
    image: typeof obj.image === 'string' ? obj.image : undefined,
  };
}

function isMissingRpcOrTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const errObj = err as { code?: unknown; message?: unknown };
  const code = String(errObj.code ?? '');
  const msg = String(errObj.message ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the function') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

async function ensureActiveFriendAuthSession(): Promise<boolean> {
  const session = await getFastAuthSession();
  return Boolean(session?.user?.id && session.access_token);
}

export async function getCurrentPersonaContext(requireAuth = true) {
  if (!isSupabaseConfigured) {
    if (requireAuth) throw new Error('Supabase 未配置');
    return {
      userId: null,
      activePersonaId: null,
      myPersonaIds: [] as string[],
      approvedPersonaIds: [] as string[],
    };
  }
  const user = await getFastAuthUser();
  if (!user) {
    if (requireAuth) throw new Error('请先登录');
    return {
      userId: null,
      activePersonaId: null,
      myPersonaIds: [] as string[],
      approvedPersonaIds: [] as string[],
    };
  }

  const [{ data: profile }, { data: personas, error: personaErr }] = await Promise.all([
    supabase.from('profiles').select('active_persona_id').eq('id', user.id).maybeSingle(),
    supabase
      .from('personas')
      .select('id, status')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }),
  ]);

  if (personaErr) throw personaErr;

  const rows = (personas || []) as Array<{ id: string; status?: string | null }>;
  const myIds = rows.map((p) => String(p.id));
  const approvedIds = rows
    .filter((p) => !p.status || p.status === 'approved')
    .map((p) => String(p.id));

  const savedLocal = (() => {
    try {
      return localStorage.getItem('lastUsedPersonaId');
    } catch {
      return null;
    }
  })();

  const activeId =
    (profile?.active_persona_id && myIds.includes(profile.active_persona_id)
      ? profile.active_persona_id
      : null) ||
    (savedLocal && myIds.includes(savedLocal) ? savedLocal : null) ||
    approvedIds[0] ||
    myIds[0] ||
    null;

  return {
    userId: user.id,
    activePersonaId: activeId,
    myPersonaIds: myIds,
    approvedPersonaIds: approvedIds,
  };
}

function mapFriendPersona(p: DbRow): FriendPersona {
  const equippedObj =
    p.equipped && typeof p.equipped === 'object' ? (p.equipped as Record<string, unknown>) : null;
  const rawFrame = equippedObj ? equippedObj.avatarFrame : p.avatar_frame || null;
  const frameObj = asFrameObject(rawFrame);
  const roleMode: 'normal' | 'oc' = p.role_mode === 'oc' ? 'oc' : 'normal';
  const category: 'public' | 'original' | 'ai' =
    p.category === 'ai' || p.category === 'original' || p.category === 'public'
      ? p.category
      : roleMode === 'oc'
      ? 'original'
      : 'public';
  const aiOrigin: 'public' | 'original' | null =
    category === 'ai' ? (p.ai_origin === 'public' ? 'public' : 'original') : null;
  const isOriginal =
    category === 'original' || (category === 'ai' && aiOrigin === 'original');
  const rawNum = p.instance_number ?? p.same_name_number;
  const instanceNumber = !isOriginal && rawNum != null ? Number(rawNum) : null;
  const pid = String(p.id);

  return {
    id: pid,
    _id: pid,
    userId: p.user_id ? String(p.user_id) : undefined,
    name: String(p.name || '旅人'),
    displayName: String(p.display_name || p.name || '旅人'),
    avatar: resolvePersonaAvatar({
      id: p.id ? pid : null,
      linkedId: p.linked_ai_persona_id ? String(p.linked_ai_persona_id) : null,
      name: p.name ? String(p.name) : null,
      category,
      avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
    }),
    avatarFrame:
      typeof rawFrame === 'string'
        ? rawFrame
        : frameObj
        ? frameObj.image || frameObj.name || null
        : null,
    equipped:
      typeof rawFrame === 'string'
        ? { avatarFrame: { name: rawFrame, image: rawFrame } }
        : frameObj
        ? { avatarFrame: frameObj }
        : null,
    category,
    roleMode,
    aiOrigin,
    instanceNumber,
    sameNameNumber: instanceNumber,
    linkedAiPersonaId: p.linked_ai_persona_id ? String(p.linked_ai_persona_id) : null,
    speechStyleConfig:
      p.speech_style_config && typeof p.speech_style_config === 'object'
        ? (p.speech_style_config as SpeechStyleConfig)
        : undefined,
    isPublic: p.is_public !== false,
    status: p.status ? String(p.status) : undefined,
    isDefaultPinnedAi: pid === OFFICIAL_WEIMING_PERSONA_ID,
    signature: String(p.signature || p.description || ''),
    friendCode: typeof p.friend_code === 'string' && p.friend_code ? p.friend_code : undefined,
    lastUsedAt: typeof p.last_used_at === 'string' && p.last_used_at ? p.last_used_at : undefined,
    createdAt: typeof p.created_at === 'string' && p.created_at ? p.created_at : undefined,
  };
}

export const friendApi = {
  getFriends: async (): Promise<ApiResponse<Friend[]>> => {
    const { userId, activePersonaId, myPersonaIds } = await getCurrentPersonaContext(false);
    if (!userId) return { success: true, data: [] };

    const seenPairKeys = new Set<string>();
    const list: Friend[] = [];
    const rawPersonaRows: DbRow[] = [];

    if (myPersonaIds.length > 0) {
      if (!(await ensureActiveFriendAuthSession())) {
        return { success: true, data: [] };
      }
      const idList = myPersonaIds.join(',');
      const { data, error } = await supabase
        .from('friendships')
        .select(
          'id, persona_id, friend_persona_id, status, created_at, requester:personas!friendships_persona_id_fkey(*), recipient:personas!friendships_friend_persona_id_fkey(*)'
        )
        .eq('status', 'accepted')
        .or(`persona_id.in.(${idList}),friend_persona_id.in.(${idList})`)
        .order('created_at', { ascending: false });

      if (error) {
        if (isFriendshipPermissionDeniedError(error) && !(await ensureActiveFriendAuthSession())) {
          return { success: true, data: [] };
        }
        const friendly = classifyFriendErrorMessage(error, '加载好友列表失败');
        recordClientLog({
          level: 'error',
          module: 'friendApi.getFriends',
          message: friendly,
          meta: { activePersonaId },
        });
        throw new Error(friendly);
      }

      const expandableRows = ((data || []) as unknown as FriendshipJoinRow[]).filter(
        (
          row
        ): row is FriendshipJoinRow & {
          requester: DbRow | DbRow[];
          recipient: DbRow | DbRow[];
        } => Boolean(row.requester && row.recipient)
      );
      const expanded = expandFriendshipPerspectives<DbRow>({
        rows: expandableRows,
        myPersonaIds,
        activePersonaId,
      });

      for (const entry of expanded) {
        const pairKey = `${entry.myPersonaId}->${entry.otherPersonaId}`;
        if (seenPairKeys.has(pairKey)) continue;
        seenPairKeys.add(pairKey);
        rawPersonaRows.push(entry.otherPersona);
        list.push({
          id: entry.entryId,
          _id: entry.entryId,
          myPersonaId: entry.myPersonaId,
          friend: mapFriendPersona(entry.otherPersona),
          createdAt: entry.createdAt,
        });
      }
    }

    // 合并官方常驻 AI 伙伴「未明」与用户自创 AI 角色进入私聊/好友列表
    const { data: aiRows } = await supabase
      .from('personas')
      .select('*')
      .eq('status', 'approved')
      .eq('category', 'ai')
      .or(`id.eq.${OFFICIAL_WEIMING_PERSONA_ID},user_id.eq.${userId}`)
      .order('created_at', { ascending: true });

    const effectiveAiOwnerId = activePersonaId || myPersonaIds[0] || '';
    const aiPinnedList: Friend[] = [];
    for (const row of (aiRows || []) as DbRow[]) {
      const pid = String(row.id);
      if (effectiveAiOwnerId && seenPairKeys.has(`${effectiveAiOwnerId}->${pid}`)) continue;
      // 如果当前激活角色刚好就是这个 AI 角色卡本身，不展示自己和自己私聊
      if (activePersonaId && pid === String(activePersonaId)) continue;
      if (effectiveAiOwnerId) {
        seenPairKeys.add(`${effectiveAiOwnerId}->${pid}`);
      }
      rawPersonaRows.push(row);
      const aiRowId = `ai-contact-${pid}`;
      aiPinnedList.push({
        id: aiRowId,
        _id: aiRowId,
        myPersonaId: effectiveAiOwnerId || undefined,
        friend: mapFriendPersona(row),
        createdAt: String(row.created_at || new Date().toISOString()),
      });
    }

    if (rawPersonaRows.length > 0) {
      socketService.cachePersonaSummaries(rawPersonaRows);
    }

    // 「未明」置顶在前，方便直接发起 AI 私聊
    aiPinnedList.sort((a, b) => {
      if (a.friend.id === OFFICIAL_WEIMING_PERSONA_ID) return -1;
      if (b.friend.id === OFFICIAL_WEIMING_PERSONA_ID) return 1;
      return 0;
    });

    return { success: true, data: [...aiPinnedList, ...list] };
  },

  getRequests: async (): Promise<ApiResponse<FriendRequest[]>> => {
    const { userId, myPersonaIds } = await getCurrentPersonaContext(false);
    if (!userId || myPersonaIds.length === 0) return { success: true, data: [] };
    if (!(await ensureActiveFriendAuthSession())) return { success: true, data: [] };

    const { data, error } = await supabase
      .from('friendships')
      .select(
        'id, persona_id, friend_persona_id, request_message, created_at, requester:personas!friendships_persona_id_fkey(*)'
      )
      .eq('status', 'pending')
      .in('friend_persona_id', myPersonaIds)
      .order('created_at', { ascending: false });

    if (error) {
      if (isFriendshipPermissionDeniedError(error) && !(await ensureActiveFriendAuthSession())) {
        return { success: true, data: [] };
      }
      throw new Error(classifyFriendErrorMessage(error, '加载好友申请失败'));
    }
    const rawRequesters: DbRow[] = [];
    const list: FriendRequest[] = ((data || []) as unknown as FriendshipJoinRow[])
      .filter((row) => Boolean(row.requester))
      .map((row) => {
        const reqObj = Array.isArray(row.requester) ? row.requester[0] : row.requester;
        if (reqObj) rawRequesters.push(reqObj);
        return {
          id: String(row.id),
          _id: String(row.id),
          toPersonaId: row.friend_persona_id ? String(row.friend_persona_id) : undefined,
          fromPersona: mapFriendPersona(reqObj || {}),
          message: String(row.request_message || '').trim() || '请求添加为角色好友',
          createdAt: String(row.created_at),
        };
      });

    if (rawRequesters.length > 0) {
      socketService.cachePersonaSummaries(rawRequesters);
    }

    return { success: true, data: list };
  },

  getOutgoingRequests: async (): Promise<ApiResponse<OutgoingFriendRequest[]>> => {
    const { userId, myPersonaIds } = await getCurrentPersonaContext(false);
    if (!userId || myPersonaIds.length === 0) return { success: true, data: [] };
    if (!(await ensureActiveFriendAuthSession())) return { success: true, data: [] };

    const { data, error } = await supabase
      .from('friendships')
      .select(
        'id, persona_id, friend_persona_id, request_message, created_at, requester:personas!friendships_persona_id_fkey(*), recipient:personas!friendships_friend_persona_id_fkey(*)'
      )
      .eq('status', 'pending')
      .in('persona_id', myPersonaIds)
      .order('created_at', { ascending: false });

    if (error) {
      if (isFriendshipPermissionDeniedError(error) && !(await ensureActiveFriendAuthSession())) {
        return { success: true, data: [] };
      }
      throw new Error(classifyFriendErrorMessage(error, '加载发出的好友申请失败'));
    }

    const rawPersonas: DbRow[] = [];
    const list: OutgoingFriendRequest[] = ((data || []) as unknown as FriendshipJoinRow[])
      .filter((row) => Boolean(row.recipient))
      .map((row) => {
        const recObj = Array.isArray(row.recipient) ? row.recipient[0] : row.recipient;
        const reqObj = Array.isArray(row.requester) ? row.requester[0] : row.requester;
        if (recObj) rawPersonas.push(recObj);
        if (reqObj) rawPersonas.push(reqObj);
        return {
          id: String(row.id),
          _id: String(row.id),
          fromPersonaId: String(row.persona_id),
          fromPersona: reqObj ? mapFriendPersona(reqObj) : undefined,
          toPersona: mapFriendPersona(recObj || {}),
          message: String(row.request_message || '').trim() || '等待对方确认中',
          createdAt: String(row.created_at),
        };
      });

    if (rawPersonas.length > 0) {
      socketService.cachePersonaSummaries(rawPersonas);
    }

    return { success: true, data: list };
  },

  getRelationshipDetails: async (
    targetPersonaId: string,
    activePersonaIdOverride?: string | null
  ): Promise<RelationshipDetails> => {
    const cleanTarget = (targetPersonaId || '').trim();
    if (!cleanTarget) return { status: 'none', isAiAuto: false };

    const ctx = await getCurrentPersonaContext(false);
    if (!ctx.userId) {
      return { status: 'none', isAiAuto: false };
    }

    const activePersonaId =
      activePersonaIdOverride !== undefined
        ? String(activePersonaIdOverride || '').trim()
        : String(ctx.activePersonaId || '').trim();

    const { data: targetRow, error: targetErr } = await supabase
      .from('personas')
      .select('id, user_id, category, is_public, status')
      .eq('id', cleanTarget)
      .maybeSingle();

    if (targetErr) {
      const friendly = classifyFriendErrorMessage(targetErr, '读取目标角色信息失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.getRelationshipDetails',
        message: friendly,
        meta: { activePersonaId, targetPersonaId: cleanTarget },
      });
      throw new Error(friendly);
    }

    const isAiAuto =
      targetRow?.category === 'ai' &&
      (!targetRow.status || targetRow.status === 'approved') &&
      (targetRow.is_public !== false || !targetRow.user_id || targetRow.user_id === ctx.userId);

    if (activePersonaId && activePersonaId === cleanTarget) {
      return { status: 'self', isAiAuto };
    }
    if (isAiAuto) {
      return {
        status: 'friend',
        matchedMyPersonaId: activePersonaId || undefined,
        isAiAuto: true,
      };
    }
    if (!activePersonaId) {
      return { status: 'none', isAiAuto: false };
    }

    if (!(await ensureActiveFriendAuthSession())) {
      return { status: 'none', isAiAuto: false };
    }

    const { data: rels, error: relErr } = await supabase
      .from('friendships')
      .select('id, persona_id, friend_persona_id, status')
      .in('status', ['accepted', 'pending'])
      .or(
        `and(persona_id.eq.${activePersonaId},friend_persona_id.eq.${cleanTarget}),and(friend_persona_id.eq.${activePersonaId},persona_id.eq.${cleanTarget})`
      );

    if (relErr) {
      if (isFriendshipPermissionDeniedError(relErr) && !(await ensureActiveFriendAuthSession())) {
        return { status: 'none', isAiAuto: false };
      }
      const friendly = classifyFriendErrorMessage(relErr, '查询好友关系失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.getRelationshipDetails',
        message: friendly,
        meta: { activePersonaId, targetPersonaId: cleanTarget },
      });
      throw new Error(friendly);
    }

    return resolvePersonaPairRelationship({
      activePersonaId,
      targetPersonaId: cleanTarget,
      targetIsAiAuto: isAiAuto,
      rows: (rels || []) as Array<{
        id: string;
        persona_id: string;
        friend_persona_id: string;
        status: string;
      }>,
    });
  },

  sendRequest: async (
    toPersonaId: string,
    message?: string,
    fromPersonaId?: string
  ): Promise<
    ApiResponse<{
      status?: string;
      autoAccepted?: boolean;
      alreadyPending?: boolean;
      alreadyFriends?: boolean;
      friendshipId?: string;
    } | null>
  > => {
    const { userId, activePersonaId, myPersonaIds, approvedPersonaIds } =
      await getCurrentPersonaContext(true);
    if (!userId) throw new Error('请先登录后再发送好友申请');

    const cleanToId = (toPersonaId || '').trim();
    const { data: targetPersona, error: targetErr } = await supabase
      .from('personas')
      .select('id, category, is_public, user_id, status, name, display_name')
      .eq('id', cleanToId)
      .maybeSingle();

    if (targetErr) {
      recordClientLog({
        level: 'error',
        module: 'friendApi.sendRequest',
        message: classifyFriendErrorMessage(targetErr, '查询目标角色失败'),
        meta: { toPersonaId: cleanToId },
      });
      throw targetErr;
    }

    const isAutoAcceptAi =
      targetPersona?.category === 'ai' &&
      (!targetPersona.status || targetPersona.status === 'approved') &&
      (targetPersona.is_public !== false ||
        !targetPersona.user_id ||
        String(targetPersona.user_id) === userId);

    const resolvedFromId =
      (fromPersonaId && myPersonaIds.includes(fromPersonaId) ? fromPersonaId : null) ||
      (activePersonaId && (isAutoAcceptAi || approvedPersonaIds.includes(activePersonaId))
        ? activePersonaId
        : null) ||
      approvedPersonaIds[0] ||
      activePersonaId;

    // 严格按角色 ID 维度校验：允许同账号不同角色互加好友，仅拦截同角色加自己
    const validation = validateFriendRequestPair({
      isAuthenticated: Boolean(userId),
      fromPersonaId: resolvedFromId,
      toPersonaId: cleanToId,
      targetExists: Boolean(targetPersona),
    });
    if (!validation.ok) {
      const errMsg = validation.message || '无法发送好友申请';
      recordClientLog({
        level: 'warn',
        module: 'friendApi.sendRequest',
        message: errMsg,
        meta: { code: validation.code, fromPersonaId: resolvedFromId, toPersonaId: cleanToId },
      });
      throw new Error(errMsg);
    }

    const cleanMessage = (message || '').trim();

    // 优先走 SECURITY DEFINER RPC（自带双向并发锁定、反向申请自动互加与跨账号通知派发）
    const { data: rpcData, error: rpcError } = await supabase.rpc('rpc_send_friend_request', {
      p_from_persona_id: resolvedFromId,
      p_to_persona_id: cleanToId,
      p_message: cleanMessage,
    });

    if (!rpcError) {
      const payload = (rpcData || {}) as DbRow;
      const targetUserId = targetPersona?.user_id ? String(targetPersona.user_id) : '';
      if (
        targetUserId &&
        targetUserId !== userId &&
        !payload.autoAccepted &&
        !payload.alreadyPending &&
        !payload.alreadyFriends &&
        resolvedFromId
      ) {
        void (async () => {
          let senderName = '';
          try {
            const { data: fromRow } = await supabase
              .from('personas')
              .select('display_name, name')
              .eq('id', resolvedFromId)
              .maybeSingle();
            senderName = String(fromRow?.display_name || fromRow?.name || '').trim();
          } catch {
            // ignore name lookup failure
          }
          await dispatchFriendEventFcmPush({
            event: 'friend_request',
            targetUserId,
            senderPersonaId: resolvedFromId,
            targetPersonaId: cleanToId,
            senderName: senderName || undefined,
            targetPersonaName: String(targetPersona?.display_name || targetPersona?.name || '').trim() || undefined,
            requestMessage: cleanMessage,
            friendshipId: payload.friendshipId ? String(payload.friendshipId) : undefined,
          });
        })();
      }
      return {
        success: true,
        data: {
          status: payload.status ? String(payload.status) : undefined,
          autoAccepted: Boolean(payload.autoAccepted),
          alreadyPending: Boolean(payload.alreadyPending),
          alreadyFriends: Boolean(payload.alreadyFriends),
          friendshipId: payload.friendshipId ? String(payload.friendshipId) : undefined,
        },
        message:
          (typeof payload.message === 'string' && payload.message) ||
          (isAutoAcceptAi ? '已添加 AI 角色为好友 ✨' : '好友申请已发送 ✨'),
      };
    }

    if (!isMissingRpcOrTableError(rpcError)) {
      const friendly = classifyFriendErrorMessage(rpcError, '发送好友申请失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.sendRequest',
        message: friendly,
        meta: { fromPersonaId: resolvedFromId, toPersonaId: cleanToId, code: rpcError.code },
      });
      throw new Error(friendly);
    }

    // 兼容未执行最新 SQL 迁移的回退路径
    const { data: existingRows, error: checkErr } = await supabase
      .from('friendships')
      .select('id, persona_id, friend_persona_id, status')
      .or(
        `and(persona_id.eq.${resolvedFromId},friend_persona_id.eq.${cleanToId}),and(persona_id.eq.${cleanToId},friend_persona_id.eq.${resolvedFromId})`
      );

    if (checkErr) throw checkErr;

    const existing = ((existingRows || [])[0] || null) as FriendshipBasicRow | null;
    if (existing) {
      if (existing.status === 'accepted') {
        return {
          success: true,
          data: { status: 'accepted', alreadyFriends: true, friendshipId: String(existing.id) },
          message: '你们已经是好友了 ✨',
        };
      }
      if (existing.status === 'pending') {
        if (String(existing.persona_id) === String(cleanToId)) {
          const { error: acceptErr } = await supabase
            .from('friendships')
            .update({ status: 'accepted', updated_at: new Date().toISOString() })
            .eq('id', existing.id);
          if (acceptErr) throw acceptErr;
          return {
            success: true,
            data: { status: 'accepted', autoAccepted: true, friendshipId: String(existing.id) },
            message: '对方此前已向你发出申请，已自动互加为好友 ✨',
          };
        }
        return {
          success: true,
          data: { status: 'pending', alreadyPending: true, friendshipId: String(existing.id) },
          message: '好友申请已发送，请等待对方确认',
        };
      }
      if (existing.status === 'blocked') {
        throw new Error('当前无法向该角色发送好友申请');
      }
    }

    const { error } = await supabase.from('friendships').insert({
      user_id: userId,
      persona_id: resolvedFromId,
      friend_persona_id: cleanToId,
      status: isAutoAcceptAi ? 'accepted' : 'pending',
      request_message: cleanMessage,
    });
    if (error) {
      const friendly = classifyFriendErrorMessage(error, '发送好友申请失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.sendRequest',
        message: friendly,
        meta: { fromPersonaId: resolvedFromId, toPersonaId: cleanToId, code: error.code },
      });
      throw new Error(friendly);
    }

    return {
      success: true,
      data: { status: isAutoAcceptAi ? 'accepted' : 'pending', autoAccepted: isAutoAcceptAi },
      message: isAutoAcceptAi ? '已添加 AI 角色为好友 ✨' : '好友申请已发送 ✨',
    };
  },

  handleRequest: async (
    requestId: string,
    action: 'accept' | 'reject' | 'cancel'
  ): Promise<ApiResponse<null>> => {
    await getCurrentPersonaContext(true);
    let acceptMeta: {
      requesterUserId: string;
      requesterPersonaId: string;
      accepterPersonaId: string;
      accepterName: string;
      requesterName: string;
    } | null = null;

    if (action === 'accept' && (await ensureActiveFriendAuthSession())) {
      try {
        const { data: reqRow } = await supabase
          .from('friendships')
          .select('id, persona_id, friend_persona_id')
          .eq('id', requestId)
          .maybeSingle();
        if (reqRow?.persona_id && reqRow?.friend_persona_id) {
          const { data: pairRows } = await supabase
            .from('personas')
            .select('id, user_id, name, display_name')
            .in('id', [String(reqRow.persona_id), String(reqRow.friend_persona_id)]);
          const fromP = (pairRows || []).find((p) => String(p.id) === String(reqRow.persona_id));
          const toP = (pairRows || []).find((p) => String(p.id) === String(reqRow.friend_persona_id));
          if (fromP?.user_id && toP?.user_id && String(fromP.user_id) !== String(toP.user_id)) {
            acceptMeta = {
              requesterUserId: String(fromP.user_id),
              requesterPersonaId: String(fromP.id),
              accepterPersonaId: String(toP.id),
              accepterName: String(toP.display_name || toP.name || '').trim(),
              requesterName: String(fromP.display_name || fromP.name || '').trim(),
            };
          }
        }
      } catch {
        // ignore pre-fetch error
      }
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc('rpc_respond_friend_request', {
      p_request_id: requestId,
      p_action: action,
    });

    if (!rpcError) {
      if (action === 'accept' && acceptMeta) {
        void dispatchFriendEventFcmPush({
          event: 'friend_accepted',
          targetUserId: acceptMeta.requesterUserId,
          senderPersonaId: acceptMeta.accepterPersonaId,
          targetPersonaId: acceptMeta.requesterPersonaId,
          senderName: acceptMeta.accepterName || undefined,
          targetPersonaName: acceptMeta.requesterName || undefined,
          friendshipId: requestId,
        });
      }
      const payload = (rpcData || {}) as DbRow;
      return {
        success: true,
        data: null,
        message:
          (typeof payload.message === 'string' && payload.message) ||
          (action === 'accept'
            ? '已同意好友申请 ✨'
            : action === 'cancel'
            ? '已撤回好友申请'
            : '已忽略好友申请'),
      };
    }

    if (!isMissingRpcOrTableError(rpcError)) {
      const friendly = classifyFriendErrorMessage(rpcError, '处理好友申请失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.handleRequest',
        message: friendly,
        meta: { requestId, action, code: rpcError.code },
      });
      throw new Error(friendly);
    }

    if (action === 'accept') {
      const { error } = await supabase
        .from('friendships')
        .update({ status: 'accepted', updated_at: new Date().toISOString() })
        .eq('id', requestId);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('friendships').delete().eq('id', requestId);
      if (error) throw error;
    }

    return {
      success: true,
      data: null,
      message:
        action === 'accept'
          ? '已同意好友申请 ✨'
          : action === 'cancel'
          ? '已撤回好友申请'
          : '已忽略好友申请',
    };
  },

  deleteFriend: async (
    friendPersonaId: string,
    myPersonaId?: string
  ): Promise<ApiResponse<null>> => {
    const { error: rpcError } = await supabase.rpc('rpc_remove_friend', {
      p_friend_persona_id: friendPersonaId,
      p_my_persona_id: myPersonaId || null,
    });

    if (!rpcError) {
      return {
        success: true,
        data: null,
        message: '已解除好友关系',
      };
    }

    if (!isMissingRpcOrTableError(rpcError)) {
      const friendly = classifyFriendErrorMessage(rpcError, '解除好友失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.deleteFriend',
        message: friendly,
        meta: { friendPersonaId, myPersonaId, code: rpcError.code },
      });
      throw new Error(friendly);
    }

    const { myPersonaIds } = await getCurrentPersonaContext(true);
    const scopeIds = myPersonaId ? [myPersonaId] : myPersonaIds;
    if (scopeIds.length === 0) return { success: true, data: null };

    const idList = scopeIds.join(',');
    const { error } = await supabase
      .from('friendships')
      .delete()
      .or(
        `and(persona_id.in.(${idList}),friend_persona_id.eq.${friendPersonaId}),and(friend_persona_id.in.(${idList}),persona_id.eq.${friendPersonaId})`
      );
    if (error) {
      const friendly = classifyFriendErrorMessage(error, '解除好友失败');
      recordClientLog({
        level: 'error',
        module: 'friendApi.deleteFriend',
        message: friendly,
        meta: { friendPersonaId, myPersonaId },
      });
      throw new Error(friendly);
    }

    return {
      success: true,
      data: null,
      message: '已解除好友关系',
    };
  },

  searchPersonas: async (q: string): Promise<ApiResponse<SearchPersonaResult[]>> => {
    const queryText = q.replace(/[,()]/g, ' ').trim();
    if (!queryText) return { success: true, data: [] };

    const { userId, activePersonaId, myPersonaIds } = await getCurrentPersonaContext(true);
    const escaped = escapeIlikePattern(queryText);

    const { data: rows, error } = await supabase
      .from('personas')
      .select('*')
      .eq('status', 'approved')
      .or(
        `name.ilike.%${escaped}%,display_name.ilike.%${escaped}%,friend_code.ilike.%${escaped}%`
      )
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) throw error;

    const friendSet = new Set<string>();
    const sentSet = new Set<string>();
    const receivedMap = new Map<string, string>();
    const scopeIds = activePersonaId ? [activePersonaId] : myPersonaIds;

    if (scopeIds.length > 0 && (await ensureActiveFriendAuthSession())) {
      const idList = scopeIds.join(',');
      const { data: rels } = await supabase
        .from('friendships')
        .select('id, persona_id, friend_persona_id, status')
        .in('status', ['accepted', 'pending'])
        .or(`persona_id.in.(${idList}),friend_persona_id.in.(${idList})`);

      for (const rel of (rels || []) as FriendshipBasicRow[]) {
        const reqId = String(rel.persona_id);
        const recId = String(rel.friend_persona_id);
        const isMineReq = scopeIds.includes(reqId);
        const otherId = isMineReq ? recId : reqId;

        if (rel.status === 'accepted') {
          friendSet.add(otherId);
        } else if (rel.status === 'pending') {
          if (isMineReq) {
            sentSet.add(otherId);
          } else {
            receivedMap.set(otherId, String(rel.id));
          }
        }
      }
    }

    // 仅排除当前使用角色本身，允许搜索到同一账号下的其他角色并互相加好友
    const filteredRows = ((rows || []) as DbRow[]).filter((r) => {
      const rid = String(r.id);
      if (activePersonaId && rid === String(activePersonaId)) return false;
      const isOwnPersona = Boolean(userId && String(r.user_id) === userId);
      return r.is_public !== false || isOwnPersona;
    });
    if (filteredRows.length > 0) {
      socketService.cachePersonaSummaries(filteredRows);
    }

    const results: SearchPersonaResult[] = filteredRows.map((r) => {
      const pid = String(r.id);
      const isFriend = friendSet.has(pid) || pid === OFFICIAL_WEIMING_PERSONA_ID;
      const pendingRequestId = receivedMap.get(pid);
      const requestStatus: 'sent' | 'received' | null = isFriend
        ? null
        : pendingRequestId
        ? 'received'
        : sentSet.has(pid)
        ? 'sent'
        : null;

      return {
        ...mapFriendPersona(r),
        isFriend,
        requestStatus,
        pendingRequestId,
      };
    });

    return { success: true, data: results };
  },

  // ==================== 独立私聊 API（public.private_messages） ====================

  getPrivateMessages: async (
    dmKey: string,
    limit = 60,
    beforeIso?: string
  ): Promise<PrivateChatMessage[]> => {
    const cleanKey = (dmKey || '').trim();
    if (!cleanKey) return [];

    const { userId } = await getCurrentPersonaContext(false);

    let builder = supabase
      .from('private_messages')
      .select(PRIVATE_MESSAGE_SELECT)
      .eq('dm_key', cleanKey)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (beforeIso) {
      builder = builder.lt('created_at', beforeIso);
    }

    const { data, error } = await builder;
    if (error) {
      if (isMissingRpcOrTableError(error)) {
        throw new Error('请先在 Supabase SQL Editor 执行最新数据库迁移脚本 20261215_friends_dm_realtime_fix.sql');
      }
      throw error;
    }

    const rawSenders: DbRow[] = [];
    const visibleRows = ((data || []) as unknown as DbRow[]).filter((row) => {
      if (userId && String(row.sender_user_id) === userId && row.is_deleted_by_sender) {
        return false;
      }
      if (userId && String(row.receiver_user_id) === userId && row.is_deleted_by_receiver) {
        return false;
      }
      if (row.sender_persona && typeof row.sender_persona === 'object') {
        rawSenders.push(row.sender_persona as DbRow);
      }
      return true;
    });

    if (rawSenders.length > 0) {
      socketService.cachePersonaSummaries(rawSenders);
    }

    return visibleRows.reverse().map((row) => mapDbPrivateMessage(row));
  },

  sendPrivateMessage: async (params: {
    senderPersonaId: string;
    receiverPersonaId: string;
    content: string;
    speakMode?: 'character' | 'self';
    isAction?: boolean;
    isEmoji?: boolean;
    emojiUrl?: string;
    isAudio?: boolean;
    audioUrl?: string;
    audioDuration?: number;
    replyToId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<PrivateChatMessage> => {
    const { data, error } = await supabase.rpc('rpc_send_private_message', {
      p_sender_persona_id: params.senderPersonaId,
      p_receiver_persona_id: params.receiverPersonaId,
      p_content: params.content,
      p_speak_mode: params.speakMode || 'character',
      p_is_action: Boolean(params.isAction),
      p_is_emoji: Boolean(params.isEmoji),
      p_emoji_url: params.emojiUrl || null,
      p_is_audio: Boolean(params.isAudio),
      p_audio_url: params.audioUrl || null,
      p_audio_duration: params.audioDuration ?? null,
      p_reply_to: params.replyToId || null,
      p_metadata: params.metadata || {},
    });

    if (error) {
      if (isMissingRpcOrTableError(error)) {
        throw new Error('请先在 Supabase SQL Editor 执行最新数据库迁移脚本 20261215_friends_dm_realtime_fix.sql');
      }
      throw new Error(error.message || '发送私聊消息失败');
    }

    const row = data as DbRow;
    if (row?.sender_persona && typeof row.sender_persona === 'object') {
      socketService.cachePersonaSummary(row.sender_persona as DbRow);
    }

    const receiverUserId =
      typeof row?.receiver_user_id === 'string' ? row.receiver_user_id.trim() : '';
    const senderUserId =
      typeof row?.sender_user_id === 'string' ? row.sender_user_id.trim() : '';
    if (receiverUserId && receiverUserId !== senderUserId) {
      const sp = row?.sender_persona as Record<string, unknown> | undefined;
      const senderLabel =
        (typeof sp?.display_name === 'string' && sp.display_name.trim()) ||
        (typeof sp?.name === 'string' && sp.name.trim()) ||
        undefined;
      void dispatchDmFcmPush({
        targetUserId: receiverUserId,
        senderPersonaId: params.senderPersonaId,
        targetPersonaId: params.receiverPersonaId,
        senderName: senderLabel,
        messageId: row?.id ? String(row.id) : undefined,
        content: params.content,
        isAction: params.isAction,
        isAudio: params.isAudio,
        audioDuration: params.audioDuration,
        isEmoji: params.isEmoji,
      });
    }

    const mappedDm = mapDbPrivateMessage(row);
    // 私聊成功落库后异步结算发送角色每日经验（每 5 条 +1 XP，与群聊共享 10 XP/日上限）
    statsApi.settleChatMessageExp({
      personaId: params.senderPersonaId,
      messageId: mappedDm._id,
      source: 'chat_dm',
    });

    return mappedDm;
  },

  markDmRead: async (dmKey: string): Promise<void> => {
    if (!dmKey) return;
    const { error } = await supabase.rpc('rpc_mark_dm_read', { p_dm_key: dmKey });
    if (error && !isMissingRpcOrTableError(error)) {
      console.warn('[friendApi] markDmRead failed:', error.message);
    }
  },

  recallPrivateMessage: async (messageId: string): Promise<void> => {
    const { error } = await supabase.rpc('rpc_recall_private_message', {
      p_message_id: messageId,
    });
    if (error) throw new Error(error.message || '撤回失败');
  },

  deletePrivateMessage: async (messageId: string): Promise<void> => {
    const { error } = await supabase.rpc('rpc_delete_private_message', {
      p_message_id: messageId,
    });
    if (error) throw new Error(error.message || '删除失败');
  },

  getDmInboxSummaries: async (): Promise<DmInboxSummary> => {
    const empty: DmInboxSummary = {
      unreadByPersona: {},
      lastMessageByPersona: {},
      totalDmUnread: 0,
    };

    const { userId, myPersonaIds } = await getCurrentPersonaContext(false);
    if (!userId) return empty;

    const { data, error } = await supabase
      .from('private_messages')
      .select(
        'id, dm_key, sender_user_id, receiver_user_id, sender_persona_id, receiver_persona_id, content, is_action, is_emoji, is_audio, is_read, is_recalled, is_deleted_by_sender, is_deleted_by_receiver, created_at'
      )
      .or(`sender_user_id.eq.${userId},receiver_user_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      if (isMissingRpcOrTableError(error)) {
        return empty;
      }
      return empty;
    }

    const mySet = new Set(myPersonaIds);
    const unreadByPersona: Record<string, number> = {};
    const lastMessageByPersona: Record<string, DmLastMessageSummary> = {};
    let totalDmUnread = 0;

    for (const row of (data || []) as unknown as DmInboxMessageRow[]) {
      const isMeSender = String(row.sender_user_id) === userId;
      const isMeReceiver = String(row.receiver_user_id) === userId;
      if (isMeSender && row.is_deleted_by_sender) continue;
      if (isMeReceiver && row.is_deleted_by_receiver) continue;

      const senderPid = String(row.sender_persona_id || '');
      const receiverPid = String(row.receiver_persona_id || '');
      const peerPid = isMeSender
        ? receiverPid
        : mySet.has(senderPid) && !mySet.has(receiverPid)
        ? receiverPid
        : senderPid;

      if (!peerPid) continue;

      if (!lastMessageByPersona[peerPid]) {
        lastMessageByPersona[peerPid] = {
          content: row.is_recalled
            ? '消息已撤回'
            : row.is_audio
            ? '[语音消息]'
            : row.is_emoji
            ? '[表情]'
            : String(row.content || ''),
          createdAt: String(row.created_at),
          isAction: Boolean(row.is_action),
          isRecalled: Boolean(row.is_recalled),
          isEmoji: Boolean(row.is_emoji),
          isAudio: Boolean(row.is_audio),
          senderPersonaId: senderPid,
        };
      }

      if (isMeReceiver && !isMeSender && !row.is_read) {
        unreadByPersona[peerPid] = (unreadByPersona[peerPid] || 0) + 1;
        totalDmUnread += 1;
      }
    }

    return {
      unreadByPersona,
      lastMessageByPersona,
      totalDmUnread,
    };
  },

  getFriendFeed: async (
    limit = 30,
    options?: { onlyFriends?: boolean }
  ): Promise<ApiResponse<FeedPost[]>> => {
    const { userId } = await getCurrentPersonaContext(false);
    const friendRes = await friendApi.getFriends();
    const friendIds = friendRes.data.map((f) => f.friend.id);

    if (options?.onlyFriends && friendIds.length === 0) {
      return { success: true, data: [] };
    }

    let builder = supabase
      .from('posts')
      .select(
        '*, personas(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped), post_likes(user_id)'
      )
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (friendIds.length > 0) {
      builder = builder.in('persona_id', friendIds);
    }

    const { data, error } = await builder;
    if (error) throw error;

    const posts: FeedPost[] = ((data || []) as unknown as FeedPostRow[]).map((row) => {
      const likes = Array.isArray(row.post_likes) ? row.post_likes : [];
      const persona = row.personas && typeof row.personas === 'object' ? row.personas : null;
      if (persona) {
        socketService.cachePersonaSummary(persona);
      }
      const equippedObj =
        persona?.equipped && typeof persona.equipped === 'object'
          ? (persona.equipped as Record<string, unknown>)
          : null;
      const frame = equippedObj?.avatarFrame;
      const frameObj = asFrameObject(frame);
      const pCategory =
        persona?.category === 'ai' || persona?.category === 'original' || persona?.category === 'public'
          ? persona.category
          : persona?.role_mode === 'oc'
          ? 'original'
          : 'public';
      const pAiOrigin =
        pCategory === 'ai' ? (persona?.ai_origin === 'public' ? 'public' : 'original') : null;
      const isOrig = pCategory === 'original' || (pCategory === 'ai' && pAiOrigin === 'original');
      const rawNum = persona?.instance_number ?? persona?.same_name_number;
      const pNum = !isOrig && rawNum != null ? Number(rawNum) : null;
      const rawStatus = String(row.moderation_status || '').toLowerCase();
      const moderationStatus: MediaModerationStatus =
        rawStatus === 'pending' ||
        rawStatus === 'warning' ||
        rawStatus === 'blocked' ||
        rawStatus === 'safe'
          ? rawStatus
          : 'safe';
      const imageItems = normalizeModeratedImages(
        Array.isArray(row.images) ? row.images : [],
        row.image_items,
        moderationStatus
      );

      return {
        _id: String(row.id),
        userId: row.user_id ? String(row.user_id) : undefined,
        content: String(row.content || ''),
        images: Array.isArray(row.images) ? row.images : [],
        imageItems,
        moderationStatus,
        moderationMeta:
          row.moderation_meta && typeof row.moderation_meta === 'object'
            ? (row.moderation_meta as Record<string, unknown>)
            : {},
        personaId: persona
          ? {
              _id: String(persona.id),
              name: String(persona.name || '旅人'),
              displayName: String(persona.display_name || persona.name || '旅人'),
              avatar: resolvePersonaAvatar({
                id: persona.id ? String(persona.id) : null,
                linkedId: persona.linked_ai_persona_id ? String(persona.linked_ai_persona_id) : null,
                name: persona.name ? String(persona.name) : null,
                category: pCategory,
                isAi: pCategory === 'ai',
                avatarUrl: persona.avatar_url ? String(persona.avatar_url) : null,
              }),
              avatarFrame:
                typeof frame === 'string'
                  ? frame
                  : frameObj
                  ? frameObj.image || frameObj.name || null
                  : null,
              category: pCategory,
              roleMode: persona.role_mode === 'oc' ? 'oc' : 'normal',
              aiOrigin: pAiOrigin,
              instanceNumber: pNum,
              sameNameNumber: pNum,
              equipped:
                typeof frame === 'string'
                  ? { avatarFrame: { name: frame, image: frame } }
                  : frameObj
                  ? { avatarFrame: frameObj }
                  : null,
            }
          : undefined,
        likeCount: Number(row.likes_count ?? likes.length ?? 0),
        commentCount: Number(row.comments_count ?? 0),
        isLiked: userId ? likes.some((l) => String(l.user_id) === userId) : false,
        createdAt: String(row.created_at),
      };
    });

    return { success: true, data: posts };
  },
};

export default friendApi;