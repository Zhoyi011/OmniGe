// client/src/services/roomApi.ts
// 万物阁 (OmniGe) — 聊天室、消息收发与群聊推送 API（从 api.ts 拆出）

import {
  getFastAuthUser,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import {
  mapDbMessage,
  mapDbPersona,
  mapDbRoom,
} from './mappers';
import { personaApi } from './personaApi';
import { socketService } from './socket';
import { statsApi } from './statsApi';
import {
  applyRoomWordFilter,
  normalizeBannedWords,
} from '../utils/bannedWordFilter';
import {
  formatMessageSenderWithNumber,
  formatPersonaNameWithNumber,
  resolvePersonaNumber,
} from '../utils/personaNumber';
import type { MediaModerationStatus, ModeratedImageItem } from './moderationService';
import { recordClientLog } from './clientLogService';
import {
  buildRoomPushRequestBody,
  chunkPushTargetUserIds,
  extractPushFailureSummary,
  extractRoomPushTargetUserIds,
  isValidPushUuid,
  resolveSafeRoomPushSenderName,
} from './fcmPushHelpers';
import type { Persona } from './api';

const ROOM_BANNED_WORDS_CACHE_TTL_MS = 10_000;
const PROFILE_STATUS_CACHE_TTL_MS = 30_000;
const ROOM_MEMBERSHIP_CACHE_TTL_MS = 60_000;
const roomBannedWordsCache = new Map<string, { words: string[]; fetchedAt: number }>();
const profileStatusCache = new Map<
  string,
  { status: string; frozenUntil: string | null; freezeReason: string | null; fetchedAt: number }
>();
const roomMembershipCache = new Map<string, { ok: boolean; fetchedAt: number }>();

function getMembershipCacheKey(roomId: string, userId: string, personaId: string): string {
  return `${roomId}:${userId}:${personaId}`;
}

export function syncRoomBannedWordsCache(roomId: string, rawWords: unknown): string[] {
  const normalized = normalizeBannedWords(rawWords);
  if (roomId && /^[0-9a-f-]{36}$/i.test(roomId)) {
    roomBannedWordsCache.set(roomId, {
      words: normalized,
      fetchedAt: Date.now(),
    });
  }
  return normalized;
}

export async function getLatestRoomBannedWords(
  roomId: string,
  maxAgeMs = ROOM_BANNED_WORDS_CACHE_TTL_MS
): Promise<string[]> {
  if (!roomId || !/^[0-9a-f-]{36}$/i.test(roomId)) return [];
  const cached = roomBannedWordsCache.get(roomId);
  if (cached && Date.now() - cached.fetchedAt < maxAgeMs) {
    return cached.words;
  }
  try {
    const { data, error } = await supabase
      .from('rooms')
      .select('banned_words')
      .eq('id', roomId)
      .maybeSingle();
    if (!error && data) {
      return syncRoomBannedWordsCache(roomId, (data as { banned_words?: unknown }).banned_words);
    }
  } catch {
    // 离线或弱网时回退到缓存词库，不阻断消息发送
  }
  return cached?.words || [];
}

export interface PinnedMessageItem {
  _id?: string;
  messageId?: string;
  content?: string;
  senderName?: string;
  pinnedBy?: string;
  pinnedAt?: string;
}

export interface Room {
  _id: string;
  name: string;
  description?: string;
  avatar?: string;
  announcement?: string;
  createdBy?: string;
  creatorUserId?: string;
  creatorPersonaId?: string;
  creatorName?: string;
  creatorAvatar?: string;
  createdAt: string;
  updatedAt?: string;
  isPublic?: boolean;
  requireApproval?: boolean;
  isActive?: boolean;
  messageCount?: number;
  unreadCount?: number;
  hasUnreadMention?: boolean;
  unreadMentionCount?: number;
  memberCount?: number;
  onlineCount?: number;
  inviteCode?: string;
  pinnedMessages?: PinnedMessageItem[];
  headerBg?: string;
  accentColor?: string;
  bannedWords?: string[];
  allowSensitiveImages?: boolean;
  lastMessage?: {
    _id?: string;
    content: string;
    senderName: string;
    createdAt: string;
    isAction?: boolean;
    isRecalled?: boolean;
  };
}

export interface ReplyToInfo {
  _id: string;
  content: string;
  isRecalled: boolean;
  isDeleted: boolean;
  isAudio?: boolean;
  isEmoji?: boolean;
  emojiUrl?: string;
  userId?: string;
  personaId?: string;
  aiPersonaId?: string | null;
  senderName?: string;
  senderCategory?: 'public' | 'original' | 'ai';
  senderRoleMode?: 'normal' | 'oc';
  senderAiOrigin?: 'public' | 'original' | null;
  senderInstanceNumber?: number | null;
  senderSameNameNumber?: number;
  isAi?: boolean;
  type?: string;
  moderationStatus?: MediaModerationStatus;
  metadata?: Record<string, unknown>;
}

export interface Message {
  _id: string;
  content: string;
  isAction: boolean;
  isPat?: boolean;
  patData?: Record<string, unknown> | null;
  mentions?: unknown[];
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
  isEmoji?: boolean;
  emojiId?: string;
  emojiUrl?: string;
  speakMode?: 'character' | 'self';
  aiPersonaId?: string | null;
  createdAt: string;
  roomId: string | { _id: string; name: string };
  personaId: {
    _id: string;
    name: string;
    displayName: string;
    avatar?: string;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number;
    isAi?: boolean;
    avatarFrame?: string | null;
    equipped?: {
      avatarFrame?: string | null;
    };
    level?: number;
    title?: string;
    roomRole?: string;
    roomTitle?: string;
  };
  userId: {
    _id: string;
    firebaseUid?: string;
  };
  isRecalled?: boolean;
  isDeleted?: boolean;
  type?: string;
  moderationStatus?: MediaModerationStatus;
  mediaPublicIds?: string[];
  moderationMeta?: Record<string, unknown>;
  replyTo?: ReplyToInfo | null;
  metadata?: {
    speakerMode?: 'character' | 'self';
    isAiReply?: boolean;
    aiPersonaId?: string;
    aiPersonaName?: string;
    aiPersonaAvatar?: string;
    imageUrl?: string;
    imagePublicId?: string;
    imageReason?: string;
    imageItems?: ModeratedImageItem[];
    [key: string]: unknown;
  };
}

export interface ActivePersonaResponse {
  activePersona: {
    _id: string;
    userId: string;
    personaId: Persona;
  } | null;
}

export interface RoomSettingsUpdate {
  name?: string;
  description?: string;
  announcement?: string;
  avatar?: string;
  isPublic?: boolean;
  requireApproval?: boolean;
  headerBg?: string;
  accentColor?: string;
  bannedWords?: string[] | string;
  allowSensitiveImages?: boolean;
}

export interface SendMessageWithReplyOptions {
  isAction?: boolean;
  replyToId?: string;
  replyPreview?: ReplyToInfo | null;
  clientMsgId?: string;
  isEmoji?: boolean;
  emojiUrl?: string;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
  isPat?: boolean;
  patData?: Record<string, unknown>;
  mentions?: unknown[];
  speakMode?: 'character' | 'self';
  aiPersonaId?: string | null;
  metadata?: Record<string, unknown>;
  type?: string;
  moderationStatus?: MediaModerationStatus;
  mediaPublicIds?: string[];
  moderationMeta?: Record<string, unknown>;
}

export function formatRoomLastMessagePreview(raw: {
  content?: string | null;
  is_action?: boolean;
  is_recalled?: boolean;
  is_emoji?: boolean;
  is_audio?: boolean;
  isAction?: boolean;
  isRecalled?: boolean;
  isEmoji?: boolean;
  isAudio?: boolean;
}): string {
  const isRecalled = Boolean(raw.is_recalled ?? raw.isRecalled);
  if (isRecalled) return '撤回了一条消息';
  const isEmoji = Boolean(raw.is_emoji ?? raw.isEmoji);
  if (isEmoji) return '[表情]';
  const isAudio = Boolean(raw.is_audio ?? raw.isAudio);
  if (isAudio) return '[语音消息]';

  const text = String(raw.content || '').trim();
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        const rec = parsed as Record<string, unknown>;
        if (rec.type === 'music') {
          return `🎵 ${typeof rec.title === 'string' && rec.title ? rec.title : '分享音乐'}`;
        }
        if (rec.type === 'gift') {
          const giftTitle =
            (typeof rec.itemName === 'string' && rec.itemName) ||
            (typeof rec.giftName === 'string' && rec.giftName) ||
            '';
          return `🎁 ${giftTitle ? `送出了 ${giftTitle}` : '送出一份礼物'}`;
        }
        if (
          rec.type === 'redpacket' ||
          rec.type === 'random' ||
          rec.type === 'fixed' ||
          rec.type === 'personal'
        ) {
          return `🧧 ${typeof rec.message === 'string' && rec.message ? rec.message : '发了一个红包'}`;
        }
      }
    } catch {
      // keep raw text fallback
    }
  }
  return text;
}

const MESSAGE_SELECT =
  '*, personas:persona_id(id, name, display_name, avatar_url, role_mode, category, ai_origin, instance_number, same_name_number, equipped, level, title)';

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 服务未配置，请检查环境变量');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('请先登录后再继续操作');
  }
  return user;
}

export async function dispatchGroupMessageFcmPush(params: {
  roomId: string;
  senderUserId: string;
  senderPersonaId?: string | null;
  senderName?: string | null;
  messageId?: string | null;
  content: string;
  messageType?: string;
  isAction?: boolean;
  isAudio?: boolean;
  audioDuration?: number;
  isEmoji?: boolean;
  isPat?: boolean;
  blockedAccountNames?: Array<string | null | undefined>;
}): Promise<void> {
  if (!isValidPushUuid(params.roomId) || !isValidPushUuid(params.senderUserId)) {
    return;
  }

  try {
    const [membersRes, roomRes] = await Promise.all([
      supabase
        .from('room_members')
        .select('user_id, status')
        .eq('room_id', params.roomId)
        .eq('status', 'active'),
      supabase
        .from('rooms')
        .select('name, title')
        .eq('id', params.roomId)
        .maybeSingle(),
    ]);

    if (membersRes.error) {
      const msg = membersRes.error.message || '读取群成员失败';
      console.warn('[FCM] 群聊推送读取活跃成员失败（不阻断消息发送）', {
        roomId: params.roomId,
        error: msg,
      });
      recordClientLog({
        level: 'warn',
        module: 'fcmPush',
        message: `群聊推送读取活跃成员失败：${msg}`,
        meta: { roomId: params.roomId, messageId: params.messageId },
      });
      return;
    }

    const targetUserIds = extractRoomPushTargetUserIds(
      (membersRes.data as Array<{ user_id?: unknown; status?: unknown }> | null) || [],
      params.senderUserId
    );

    if (targetUserIds.length === 0) {
      console.info('[FCM] 群聊消息无其他活跃成员，跳过 send-fcm-push', {
        roomId: params.roomId,
        messageId: params.messageId,
      });
      return;
    }

    const roomRow = roomRes.data as { name?: string | null; title?: string | null } | null;
    const roomName = (roomRow?.title || roomRow?.name || '').trim() || '万物阁群聊';
    const batches = chunkPushTargetUserIds(targetUserIds);

    const results = await Promise.allSettled(
      batches.map((batchIds) =>
        supabase.functions.invoke('send-fcm-push', {
          body: buildRoomPushRequestBody({
            ...params,
            targetUserIds: batchIds,
            roomName,
          }),
        })
      )
    );

    const errors: string[] = [];
    const failureSummaries: string[] = [];
    let totalSent = 0;
    let totalFailed = 0;
    let totalRemovedInvalid = 0;
    let totalTokens = 0;

    for (const outcome of results) {
      if (outcome.status === 'rejected') {
        errors.push(
          outcome.reason instanceof Error
            ? outcome.reason.message
            : String(outcome.reason || 'invoke rejected')
        );
        continue;
      }
      const { data, error } = outcome.value;
      if (error) {
        const ctxStatus = Number(
          (error as { context?: { status?: unknown } })?.context?.status ?? 0
        );
        const statusPrefix = ctxStatus > 0 ? `[HTTP ${ctxStatus}] ` : '';
        errors.push(`${statusPrefix}${error.message || 'send-fcm-push returned error'}`);
        const summaryFromData = extractPushFailureSummary(data);
        if (summaryFromData) {
          failureSummaries.push(summaryFromData);
        }
        continue;
      }
      const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      if (rec) {
        totalSent += Number(rec.sent ?? 0) || 0;
        const batchFailed = Number(rec.failed ?? 0) || 0;
        totalFailed += batchFailed;
        totalRemovedInvalid += Number(rec.removedInvalid ?? 0) || 0;
        totalTokens += Number(rec.totalTokens ?? 0) || 0;
        if (batchFailed > 0) {
          const summary = extractPushFailureSummary(rec);
          if (summary) {
            failureSummaries.push(summary);
          }
        }
      }
    }

    if (errors.length > 0 || totalFailed > 0) {
      console.warn('[FCM] send-fcm-push 存在失败结果（不阻断消息发送）', {
        roomId: params.roomId,
        messageId: params.messageId,
        targetCount: targetUserIds.length,
        sent: totalSent,
        failed: totalFailed,
        removedInvalid: totalRemovedInvalid,
        totalTokens,
        errors,
        failureSummaries,
      });
      recordClientLog({
        level: 'warn',
        module: 'fcmPush',
        message:
          errors.length > 0
            ? '群聊消息触发 send-fcm-push 失败'
            : `群聊消息 FCM 推送存在失败 (${totalFailed}/${totalTokens || totalSent + totalFailed})`,
        meta: {
          roomId: params.roomId,
          messageId: params.messageId,
          targetCount: targetUserIds.length,
          sent: totalSent,
          failed: totalFailed,
          removedInvalid: totalRemovedInvalid,
          totalTokens,
          ...(errors.length > 0 ? { errors } : {}),
          ...(failureSummaries.length > 0 ? { failureSummaries } : {}),
        },
      });
      return;
    }

    console.info('[FCM] send-fcm-push 已触发', {
      roomId: params.roomId,
      messageId: params.messageId,
      targetCount: targetUserIds.length,
      batchCount: batches.length,
      sent: totalSent,
      failed: totalFailed,
      totalTokens,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[FCM] 群聊触发推送流程异常（已降级忽略）', {
      roomId: params.roomId,
      messageId: params.messageId,
      error: message,
    });
    recordClientLog({
      level: 'warn',
      module: 'fcmPush',
      message: `群聊触发推送异常：${message}`,
      meta: { roomId: params.roomId, messageId: params.messageId },
    });
  }
}

interface RawReplyPersonaRow {
  id?: string;
  name?: string | null;
  display_name?: string | null;
  category?: string | null;
  role_mode?: string | null;
  ai_origin?: string | null;
  instance_number?: number | string | null;
  same_name_number?: number | string | null;
}

interface RawReplyMessageRow {
  id: string;
  content?: string | null;
  is_recalled?: boolean | null;
  is_deleted?: boolean | null;
  is_audio?: boolean | null;
  is_emoji?: boolean | null;
  emoji_url?: string | null;
  user_id?: string | null;
  persona_id?: string | null;
  ai_persona_id?: string | null;
  metadata?: unknown;
  personas?: RawReplyPersonaRow | null;
}

interface RawRoomMemberRow {
  user_id?: unknown;
}

interface RawLatestMessageRow {
  id: string;
  content?: string | null;
  is_action?: boolean | null;
  is_recalled?: boolean | null;
  is_emoji?: boolean | null;
  is_audio?: boolean | null;
  ai_persona_id?: string | null;
  metadata?: unknown;
  created_at: string;
  personas?: Record<string, unknown> | null;
}

export const roomApi = {
  getRooms: async (_signal?: AbortSignal) => {
    void _signal;
    const user = await requireAuthUser();
    const { data: myMemberships, error: memErr } = await supabase
      .from('room_members')
      .select('room_id')
      .eq('user_id', user.id)
      .eq('status', 'active');

    if (memErr) throw memErr;
    const activeIds = Array.from(
      new Set(
        (myMemberships || [])
          .map((m: { room_id?: unknown }) => String(m.room_id || ''))
          .filter(Boolean)
      )
    );

    let rawRooms: Record<string, unknown>[] = [];
    if (activeIds.length > 0) {
      const { data: roomRows, error } = await supabase
        .from('rooms')
        .select(
          '*, room_members(id, user_id, role, status, last_read_at, persona_id, personas:persona_id(id, name, display_name, avatar_url))'
        )
        .in('id', activeIds)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });
      if (error) throw error;
      rawRooms = (roomRows || []) as Record<string, unknown>[];
    }

    const rooms = rawRooms.map((row) => {
      const mapped = mapDbRoom(row);
      syncRoomBannedWordsCache(mapped._id, mapped.bannedWords);
      return mapped;
    });

    // 对历史遗留房间（owner member 缺少 persona_id），仅尝试从 settings.creatorPersonaId 补全角色信息，绝不读取账号 profiles 显示名/用户名
    const missingPersonaIds = Array.from(
      new Set(
        rooms
          .filter((r) => !r.creatorName && r.creatorPersonaId)
          .map((r) => r.creatorPersonaId!)
          .filter(Boolean)
      )
    );

    const personaInfoMap = new Map<string, { name: string; avatar?: string }>();
    if (missingPersonaIds.length > 0) {
      const { data: ownerPersonas } = await supabase
        .from('personas')
        .select('id, name, display_name, avatar_url')
        .in('id', missingPersonaIds);

      for (const p of ownerPersonas || []) {
        const display = String(p.display_name || p.name || '').trim();
        if (display) {
          personaInfoMap.set(String(p.id), {
            name: display,
            avatar: p.avatar_url ? String(p.avatar_url) : undefined,
          });
        }
      }
    }

    for (let i = 0; i < rooms.length; i++) {
      const room = rooms[i];
      if (!room.creatorName) {
        const fromPersonaMap = room.creatorPersonaId
          ? personaInfoMap.get(room.creatorPersonaId)
          : undefined;
        room.creatorName = fromPersonaMap?.name || '星海群主';
        if (!room.creatorAvatar && fromPersonaMap?.avatar) {
          room.creatorAvatar = fromPersonaMap.avatar;
        }
      }
    }

    // 获取最新激活角色
    const { activePersona } = await roomApi.getActivePersona();
    const myPersonas = await personaApi.getMyPersonas().catch(() => []);
    const currentPersona =
      activePersona?.personaId ||
      myPersonas.find((p) => p.status === 'approved') ||
      myPersonas[0] ||
      null;

    // 填充每个房间最后一条消息与消息总数（并发轻查询，避免单次 limit 漏掉低频群）
    if (rooms.length > 0) {
      await Promise.all(
        rooms.map(async (room, idx) => {
          const raw = rawRooms[idx];
          const members = Array.isArray(raw?.room_members)
            ? (raw.room_members as RawRoomMemberRow[])
            : [];
          const myMember = members.find((m) => m.user_id === user.id);

          const [latestRes, countRes] = await Promise.all([
            supabase
              .from('messages')
              .select(
                'id, room_id, content, is_action, is_pat, is_recalled, is_emoji, is_audio, ai_persona_id, metadata, created_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number)'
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
          ]);

          room.messageCount = typeof countRes.count === 'number' ? countRes.count : 0;

          const last = latestRes.data as unknown as RawLatestMessageRow | null;
          if (last) {
            const meta =
              last.metadata && typeof last.metadata === 'object'
                ? (last.metadata as Record<string, unknown>)
                : {};
            const formattedSender = formatMessageSenderWithNumber({
              persona: last.personas ?? undefined,
              metadata: meta,
              isAiReply: Boolean(last.ai_persona_id || meta.isAiReply),
              fallbackName: '旅人',
            });
            room.lastMessage = {
              _id: String(last.id),
              content: formatRoomLastMessagePreview({
                content: last.content,
                is_action: Boolean(last.is_action),
                is_recalled: Boolean(last.is_recalled),
                is_emoji: Boolean(last.is_emoji),
                is_audio: Boolean(last.is_audio),
              }),
              senderName: formattedSender,
              createdAt: String(last.created_at),
              isAction: Boolean(last.is_action),
              isRecalled: Boolean(last.is_recalled),
            };
          }

          if (!myMember) {
            room.unreadCount = 0;
          }
        })
      );
    }

    return { rooms, currentPersona };
  },

  createRoom: async (
    name: string,
    description?: string,
    avatar?: string,
    options?: { isPublic?: boolean; requireApproval?: boolean; ownerPersonaId?: string }
  ) => {
    const user = await requireAuthUser();
    const inviteCode = `RM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    // 必须绑定一个已通过审核的非 AI 角色作为群主（严禁将账号显示名或 AI 角色写入群主身份）
    let ownerPersona: Persona | null = null;
    const requestedOwnerPersonaId = options?.ownerPersonaId?.trim();
    if (requestedOwnerPersonaId) {
      const candidate = await personaApi.getPersonaDetail(requestedOwnerPersonaId).catch(() => null);
      if (
        candidate &&
        candidate.userId === user.id &&
        candidate.status === 'approved' &&
        candidate.category !== 'ai'
      ) {
        ownerPersona = candidate;
      } else {
        throw new Error('所选群主角色无效（需为本人名下已通过审核的非 AI 角色）');
      }
    } else {
      const [{ activePersona }, myPersonas] = await Promise.all([
        roomApi.getActivePersona().catch(() => ({ activePersona: null })),
        personaApi.getMyPersonas().catch(() => [] as Persona[]),
      ]);
      const activeP = activePersona?.personaId;
      if (activeP && activeP.status === 'approved' && activeP.category !== 'ai') {
        ownerPersona = activeP;
      } else {
        ownerPersona =
          myPersonas.find((p) => p.status === 'approved' && p.category !== 'ai') || null;
      }
    }

    if (!ownerPersona) {
      throw new Error('请先创建并审核通过至少一个扮演角色后再创建聊天室');
    }

    const ownerPersonaDisplayName = ownerPersona.displayName || ownerPersona.name;
    const cleanName = name.trim();
    const { data: roomRow, error } = await supabase
      .from('rooms')
      .insert({
        name: cleanName,
        title: cleanName,
        description: (description || '').trim(),
        avatar_url: avatar || '',
        creator_user_id: user.id,
        is_public: options?.isPublic ?? true,
        require_approval: options?.requireApproval ?? false,
        is_active: true,
        invite_code: inviteCode,
        settings: {
          creatorPersonaId: ownerPersona._id,
          creatorPersonaName: ownerPersonaDisplayName,
          creatorPersonaAvatar: ownerPersona.avatar || '',
        },
      })
      .select('*')
      .single();

    if (error) throw error;

    const { error: ownerJoinErr } = await supabase.from('room_members').insert({
      room_id: roomRow.id,
      user_id: user.id,
      persona_id: ownerPersona._id,
      role: 'owner',
      status: 'active',
    });
    if (ownerJoinErr) throw ownerJoinErr;

    const mapped = mapDbRoom(roomRow as Record<string, unknown>);
    mapped.memberCount = 1;
    mapped.creatorPersonaId = ownerPersona._id;
    mapped.creatorName = ownerPersonaDisplayName;
    mapped.creatorAvatar = ownerPersona.avatar;
    return {
      message: '聊天室创建成功',
      room: mapped,
    };
  },

  getMessages: async (roomId: string): Promise<Message[]> => {
    const { messages } = await roomApi.getMessagesWithLimit(roomId, 50);
    return messages;
  },

  getMessagesWithLimit: async (
    roomId: string,
    limit = 30,
    beforeIso?: string
  ): Promise<{ messages: Message[]; hasMore: boolean }> => {
    await requireAuthUser();
    let query = supabase
      .from('messages')
      .select(MESSAGE_SELECT)
      .eq('room_id', roomId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit + 1);

    if (beforeIso) {
      query = query.lt('created_at', beforeIso);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = (data || []) as Record<string, unknown>[];
    const hasMore = rows.length > limit;
    const trimmed = rows.slice(0, limit).reverse();

    // 补充引用消息内容
    const replyIds = Array.from(
      new Set(trimmed.map((r) => r.reply_to).filter(Boolean).map(String))
    );
    const replyMap = new Map<string, ReplyToInfo>();
    if (replyIds.length > 0) {
      const { data: replyRows } = await supabase
        .from('messages')
        .select(
          'id, content, is_recalled, is_deleted, is_audio, is_emoji, emoji_url, user_id, persona_id, ai_persona_id, metadata, personas:persona_id(id, name, display_name, category, role_mode, ai_origin, instance_number, same_name_number)'
        )
        .in('id', replyIds);
      for (const rr of (replyRows || []) as unknown as RawReplyMessageRow[]) {
        const meta =
          rr.metadata && typeof rr.metadata === 'object'
            ? (rr.metadata as Record<string, unknown>)
            : {};
        const rp = rr.personas && typeof rr.personas === 'object' ? rr.personas : null;
        const rIsAi = Boolean(
          meta.isAiReply || rr.ai_persona_id || meta.aiPersonaId || rp?.category === 'ai'
        );
        const rCategory: 'public' | 'original' | 'ai' = rIsAi
          ? 'ai'
          : rp?.category === 'original' || meta.personaCategory === 'original' || rp?.role_mode === 'oc'
          ? 'original'
          : 'public';
        const rAiOrigin: 'public' | 'original' | null = rIsAi
          ? (rp?.ai_origin ?? meta.personaAiOrigin) === 'public'
            ? 'public'
            : 'original'
          : null;
        const rNumber = resolvePersonaNumber({
          category: rCategory,
          roleMode: (rp?.role_mode ?? meta.personaRoleMode) as string | undefined,
          aiOrigin: rAiOrigin,
          isAi: rIsAi,
          instanceNumber: (rp?.instance_number ?? meta.personaInstanceNumber) as
            | number
            | string
            | null
            | undefined,
          sameNameNumber: rp?.same_name_number as number | string | null | undefined,
        });
        const formattedSender = formatPersonaNameWithNumber(
          {
            name: (rp?.name || (rIsAi ? meta.aiPersonaName : meta.personaName)) as
              | string
              | undefined,
            displayName: (rp?.display_name ||
              rp?.name ||
              (rIsAi ? meta.aiPersonaName : meta.personaDisplayName || meta.personaName)) as
              | string
              | undefined,
            category: rCategory,
            roleMode: (rp?.role_mode ?? meta.personaRoleMode) as string | undefined,
            aiOrigin: rAiOrigin,
            isAi: rIsAi,
            instanceNumber: rNumber,
          },
          ''
        );
        replyMap.set(String(rr.id), {
          _id: String(rr.id),
          content: String(rr.content || ''),
          isRecalled: Boolean(rr.is_recalled),
          isDeleted: Boolean(rr.is_deleted),
          isAudio: Boolean(rr.is_audio),
          isEmoji: Boolean(rr.is_emoji),
          emojiUrl: rr.emoji_url ? String(rr.emoji_url) : undefined,
          userId: rr.user_id ? String(rr.user_id) : undefined,
          personaId: rr.persona_id ? String(rr.persona_id) : undefined,
          aiPersonaId: rr.ai_persona_id
            ? String(rr.ai_persona_id)
            : meta.aiPersonaId
            ? String(meta.aiPersonaId)
            : null,
          senderName: formattedSender || undefined,
          senderCategory: rCategory,
          senderRoleMode: rp?.role_mode === 'oc' ? 'oc' : 'normal',
          senderAiOrigin: rAiOrigin,
          senderInstanceNumber: rNumber,
          senderSameNameNumber: rNumber ?? undefined,
          isAi: rIsAi,
        });
      }
    }

    const personaRowsToCache = trimmed
      .map((row) =>
        row.personas && typeof row.personas === 'object'
          ? (row.personas as Record<string, unknown>)
          : null
      )
      .filter((row): row is Record<string, unknown> => row !== null);
    if (personaRowsToCache.length > 0) {
      socketService.cachePersonaSummaries(personaRowsToCache);
    }

    const messages = trimmed.map((row) => {
      const mapped = mapDbMessage(row);
      if (row.reply_to && replyMap.has(String(row.reply_to))) {
        mapped.replyTo = replyMap.get(String(row.reply_to)) || null;
      }
      return mapped;
    });

    return { messages, hasMore };
  },

  sendMessageWithReply: async (
    roomId: string,
    content: string,
    personaId: string | null,
    options?: SendMessageWithReplyOptions
  ): Promise<{ success: boolean; message: Message }> => {
    const user = await requireAuthUser();
    const resolvedSpeakMode: 'character' | 'self' =
      options?.speakMode === 'self' || options?.metadata?.speakerMode === 'self'
        ? 'self'
        : 'character';
    const resolvedAiPersonaId =
      options?.aiPersonaId ||
      (typeof options?.metadata?.aiPersonaId === 'string' ? options.metadata.aiPersonaId : null) ||
      null;

    if (!roomId || !user?.id) {
      throw new Error('会话身份或聊天室无效，请重新登录后重试');
    }

    const cleanContent = typeof content === 'string' ? content : String(content ?? '');
    if (!cleanContent.trim() && !options?.isEmoji && !options?.isAudio && !options?.isPat) {
      throw new Error('消息内容不能为空');
    }

    const isUuidRoom = /^[0-9a-f-]{36}$/i.test(roomId);
    const shouldFilterText =
      Boolean(cleanContent) &&
      !options?.isEmoji &&
      !options?.isAudio &&
      options?.type !== 'image' &&
      options?.type !== 'code_bundle' &&
      isUuidRoom;

    const nowMs = Date.now();
    const cachedProfile = profileStatusCache.get(user.id);
    const needProfileCheck = !cachedProfile || nowMs - cachedProfile.fetchedAt >= PROFILE_STATUS_CACHE_TTL_MS;

    let validatedPersonaId: string | null = personaId || null;
    if (!resolvedAiPersonaId && isUuidRoom && resolvedSpeakMode === 'character' && !validatedPersonaId) {
      throw new Error('请先选择已正式加入当前群聊的角色再发言');
    }

    const membershipKey =
      !resolvedAiPersonaId && isUuidRoom && validatedPersonaId
        ? getMembershipCacheKey(roomId, user.id, validatedPersonaId)
        : '';
    const cachedMembership = membershipKey ? roomMembershipCache.get(membershipKey) : undefined;
    const needMembershipCheck =
      Boolean(membershipKey) &&
      (!cachedMembership || !cachedMembership.ok || nowMs - cachedMembership.fetchedAt >= ROOM_MEMBERSHIP_CACHE_TTL_MS);

    // 将未命中的前置校验并发执行，消除原本 4~6 次串行网络往返造成的发送卡顿
    const [profileRes, latestBannedWords, memberRes] = await Promise.all([
      needProfileCheck
        ? (async () => {
            try {
              const { data: profStatus } = await supabase
                .from('profiles')
                .select('status, frozen_until, freeze_reason')
                .eq('id', user.id)
                .maybeSingle();
              if (profStatus) {
                const entry = {
                  status: String(profStatus.status || 'active'),
                  frozenUntil: profStatus.frozen_until ? String(profStatus.frozen_until) : null,
                  freezeReason: profStatus.freeze_reason ? String(profStatus.freeze_reason) : null,
                  fetchedAt: Date.now(),
                };
                profileStatusCache.set(user.id, entry);
                return entry;
              }
            } catch {
              // ignore transient profile check error
            }
            return cachedProfile || null;
          })()
        : Promise.resolve(cachedProfile),
      shouldFilterText ? getLatestRoomBannedWords(roomId) : Promise.resolve([] as string[]),
      needMembershipCheck && validatedPersonaId
        ? supabase
            .from('room_members')
            .select('id')
            .eq('room_id', roomId)
            .eq('user_id', user.id)
            .eq('persona_id', validatedPersonaId)
            .eq('status', 'active')
            .limit(1)
            .maybeSingle()
        : Promise.resolve(null),
    ]);

    if (profileRes?.status === 'banned') {
      throw new Error('当前账号已被封禁，无法发送消息');
    }
    if (profileRes?.status === 'muted') {
      const untilMs = profileRes.frozenUntil ? new Date(profileRes.frozenUntil).getTime() : null;
      if (untilMs && Number.isFinite(untilMs) && untilMs <= Date.now()) {
        profileStatusCache.delete(user.id);
        void supabase.rpc('rpc_sync_my_freeze_status');
      } else {
        const untilText = untilMs ? `至 ${new Date(untilMs).toLocaleString()}` : '';
        throw new Error(
          `当前账号处于冻结状态${untilText}${
            profileRes.freezeReason ? `（${profileRes.freezeReason}）` : ''
          }，暂无法发言`
        );
      }
    }

    if (memberRes) {
      if (memberRes.error) {
        if (resolvedSpeakMode === 'character') throw memberRes.error;
        validatedPersonaId = null;
      } else if (!memberRes.data) {
        if (membershipKey) roomMembershipCache.delete(membershipKey);
        if (resolvedSpeakMode === 'character') {
          throw new Error('该角色尚未加入当前群聊，请先申请入群后再发言');
        }
        validatedPersonaId = null;
      } else if (membershipKey) {
        roomMembershipCache.set(membershipKey, { ok: true, fetchedAt: Date.now() });
      }
    }

    // 统一以房间最新敏感词词库在入库前执行兜底脱敏，覆盖主聊天窗、迷你窗、拍一拍与 AI 回复
    const finalContent =
      shouldFilterText && latestBannedWords.length > 0
        ? applyRoomWordFilter(cleanContent, latestBannedWords)
        : cleanContent;

    let personaName = options?.metadata?.personaName;
    let personaDisplayName = options?.metadata?.personaDisplayName;
    let personaAvatar = options?.metadata?.personaAvatar;
    let personaCategory = options?.metadata?.personaCategory;
    let personaRoleMode = options?.metadata?.personaRoleMode;
    let personaAiOrigin = options?.metadata?.personaAiOrigin;
    let personaInstanceNumber = options?.metadata?.personaInstanceNumber;
    let personaAvatarFrame = options?.metadata?.personaAvatarFrame;

    if (personaId && (!personaName || !personaDisplayName || !personaCategory)) {
      try {
        const { data: pData } = await supabase
          .from('personas')
          .select(
            'id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped'
          )
          .eq('id', personaId)
          .maybeSingle();
        if (pData) {
          socketService.cachePersonaSummary(pData as Record<string, unknown>);
          personaName = personaName || pData.name;
          personaDisplayName = personaDisplayName || pData.display_name || pData.name;
          personaAvatar = personaAvatar || pData.avatar_url;
          personaCategory = personaCategory || pData.category;
          personaRoleMode = personaRoleMode || pData.role_mode;
          personaAiOrigin = personaAiOrigin ?? pData.ai_origin ?? null;
          personaInstanceNumber =
            personaInstanceNumber ?? pData.instance_number ?? pData.same_name_number ?? null;
          const equippedRec =
            pData.equipped && typeof pData.equipped === 'object'
              ? (pData.equipped as Record<string, unknown>)
              : null;
          personaAvatarFrame = personaAvatarFrame ?? equippedRec?.avatarFrame ?? null;
        }
      } catch {
        // ignore
      }
    }

    const basePayload = {
      room_id: roomId,
      user_id: user.id,
      sender_user_id: user.id,
      persona_id: validatedPersonaId,
      ai_persona_id: resolvedAiPersonaId,
      speak_mode: resolvedSpeakMode,
      content: finalContent,
      is_action: Boolean(options?.isAction),
      is_audio: Boolean(options?.isAudio),
      audio_url: options?.audioUrl || null,
      audio_duration: options?.audioDuration ?? null,
      is_pat: Boolean(options?.isPat),
      pat_data: options?.patData || null,
      is_emoji: Boolean(options?.isEmoji),
      emoji_url: options?.emojiUrl || null,
      reply_to: options?.replyToId || null,
      mentions: options?.mentions || [],
      type: options?.type || 'text',
      moderation_status: options?.moderationStatus || 'safe',
      media_public_ids: options?.mediaPublicIds || [],
      moderation_meta: options?.moderationMeta || {},
      metadata: {
        ...(options?.metadata || {}),
        ...(options?.clientMsgId ? { clientMsgId: options.clientMsgId } : {}),
        speakerMode: resolvedSpeakMode,
        ...(resolvedAiPersonaId ? { aiPersonaId: resolvedAiPersonaId } : {}),
        ...(personaName ? { personaName } : {}),
        ...(personaDisplayName ? { personaDisplayName } : {}),
        ...(personaAvatar ? { personaAvatar } : {}),
        ...(personaCategory ? { personaCategory } : {}),
        ...(personaRoleMode ? { personaRoleMode } : {}),
        ...(personaAiOrigin !== undefined ? { personaAiOrigin } : {}),
        ...(personaInstanceNumber !== undefined ? { personaInstanceNumber } : {}),
        ...(personaAvatarFrame ? { personaAvatarFrame } : {}),
      },
    };

    let { data, error } = await supabase
      .from('messages')
      .insert(basePayload)
      .select(MESSAGE_SELECT)
      .single();

    // 兼容尚未新增 sender_user_id / type / moderation_status / media_public_ids / moderation_meta 列的早期库结构
    if (error) {
      const msgLower = String(error.message || '').toLowerCase();
      if (
        (error.code === 'PGRST204' || error.code === '42703') &&
        (msgLower.includes('sender_user_id') ||
          msgLower.includes('moderation_status') ||
          msgLower.includes('media_public_ids') ||
          msgLower.includes('moderation_meta') ||
          msgLower.includes('column messages.type') ||
          msgLower.includes("'type' column"))
      ) {
        const legacyPayload = {
          room_id: basePayload.room_id,
          user_id: basePayload.user_id,
          persona_id: basePayload.persona_id,
          ai_persona_id: basePayload.ai_persona_id,
          speak_mode: basePayload.speak_mode,
          content: basePayload.content,
          is_action: basePayload.is_action,
          is_audio: basePayload.is_audio,
          audio_url: basePayload.audio_url,
          audio_duration: basePayload.audio_duration,
          is_pat: basePayload.is_pat,
          pat_data: basePayload.pat_data,
          is_emoji: basePayload.is_emoji,
          emoji_url: basePayload.emoji_url,
          reply_to: basePayload.reply_to,
          mentions: basePayload.mentions,
          metadata: basePayload.metadata,
        };
        const retry = await supabase
          .from('messages')
          .insert(legacyPayload)
          .select(MESSAGE_SELECT)
          .single();
        data = retry.data;
        error = retry.error;
      }
    }

    if (error) {
      if (membershipKey && (error.code === '42501' || String(error.message || '').toLowerCase().includes('policy'))) {
        roomMembershipCache.delete(membershipKey);
      }
      throw error;
    }

    // 刷新房间活跃时间（仅 UUID 群聊）
    if (/^[0-9a-f-]{36}$/i.test(roomId)) {
      supabase
        .from('rooms')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', roomId)
        .then(() => {});
    }

    const msg = mapDbMessage(data as Record<string, unknown>);
    if (options?.replyPreview) {
      msg.replyTo = options.replyPreview;
    } else if (options?.replyToId) {
      const { data: replyRow } = await supabase
        .from('messages')
        .select('id, content, is_recalled, is_deleted, is_audio, is_emoji, emoji_url')
        .eq('id', options.replyToId)
        .maybeSingle();
      if (replyRow) {
        msg.replyTo = {
          _id: String(replyRow.id),
          content: String(replyRow.content || ''),
          isRecalled: Boolean(replyRow.is_recalled),
          isDeleted: Boolean(replyRow.is_deleted),
          isAudio: Boolean(replyRow.is_audio),
          isEmoji: Boolean(replyRow.is_emoji),
          emojiUrl: replyRow.emoji_url ? String(replyRow.emoji_url) : undefined,
        };
      }
    }
    if (typeof window !== 'undefined' && /^[0-9a-f-]{36}$/i.test(roomId)) {
      window.dispatchEvent(new CustomEvent('omnige:room-message-sent', { detail: msg }));
    }

    if (isValidPushUuid(roomId)) {
      const sanitizePushName = (raw: unknown): string => {
        if (typeof raw !== 'string') return '';
        const cleaned = raw.trim();
        if (!cleaned) return '';
        const lower = cleaned.toLowerCase();
        return lower === 'null' || lower === 'undefined' ? '' : cleaned;
      };

      void (async () => {
        const metaObj = user.user_metadata as Record<string, unknown> | undefined;
        // 仅在本地用于拦截意外泄露的账号名/邮箱，绝不会发送到服务端或推送内容中
        const blockedAccountNames: Array<string | null | undefined> = [
          typeof metaObj?.username === 'string' ? metaObj.username : null,
          typeof user.email === 'string' ? user.email : null,
        ];

        const metaAiName = sanitizePushName(options?.metadata?.aiPersonaName);
        const cleanPersonaName =
          sanitizePushName(personaName) || sanitizePushName(msg.personaId?.name);
        const cleanPersonaDisplayName =
          sanitizePushName(personaDisplayName) || sanitizePushName(msg.personaId?.displayName);
        const formattedPersonaName =
          cleanPersonaDisplayName || cleanPersonaName
            ? formatPersonaNameWithNumber(
                {
                  name: cleanPersonaName || undefined,
                  displayName: cleanPersonaDisplayName || undefined,
                  category:
                    typeof personaCategory === 'string'
                      ? personaCategory
                      : msg.personaId?.category,
                  roleMode:
                    typeof personaRoleMode === 'string'
                      ? personaRoleMode
                      : msg.personaId?.roleMode,
                  aiOrigin:
                    typeof personaAiOrigin === 'string'
                      ? personaAiOrigin
                      : personaAiOrigin === null
                      ? null
                      : msg.personaId?.aiOrigin,
                  instanceNumber:
                    typeof personaInstanceNumber === 'number' ||
                    typeof personaInstanceNumber === 'string'
                      ? personaInstanceNumber
                      : msg.personaId?.instanceNumber ?? null,
                },
                ''
              )
            : '';

        const resolvedSenderName = resolveSafeRoomPushSenderName({
          isAiReply: Boolean(resolvedAiPersonaId),
          aiPersonaName: metaAiName,
          personaDisplayName:
            resolvedSpeakMode === 'self'
              ? cleanPersonaDisplayName
              : sanitizePushName(msg.personaId?.displayName) || cleanPersonaDisplayName,
          personaName:
            resolvedSpeakMode === 'self'
              ? cleanPersonaName
              : sanitizePushName(msg.personaId?.name) || cleanPersonaName,
          formattedPersonaName,
          blockedAccountNames,
          fallback: resolvedAiPersonaId ? 'AI 伙伴' : '群成员',
        });

        await dispatchGroupMessageFcmPush({
          roomId,
          senderUserId: user.id,
          senderPersonaId: validatedPersonaId || resolvedAiPersonaId,
          senderName: resolvedSenderName,
          messageId: msg._id,
          content: cleanContent,
          messageType: options?.isPat ? 'pat' : options?.type || 'text',
          isAction: Boolean(options?.isAction),
          isAudio: Boolean(options?.isAudio),
          audioDuration: options?.audioDuration,
          isEmoji: Boolean(options?.isEmoji),
          isPat: Boolean(options?.isPat),
          blockedAccountNames,
        });
      })();
    }

    // 聊天成功落库后异步结算角色每日经验（每 5 条 +1 XP，上限 10 XP/日；排除 AI 代发与拍一拍）
    if (validatedPersonaId && !resolvedAiPersonaId && !options?.isPat) {
      statsApi.settleChatMessageExp({
        personaId: validatedPersonaId,
        messageId: msg._id,
        source: 'chat_group',
        roomId,
      });
    }

    return { success: true, message: msg };
  },

  setActivePersona: async (personaId: string) => {
    const user = await requireAuthUser();
    const { error: profileErr } = await supabase
      .from('profiles')
      .update({ active_persona_id: personaId })
      .eq('id', user.id);
    if (profileErr) throw profileErr;

    await supabase
      .from('personas')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', personaId)
      .eq('user_id', user.id);

    const persona = await personaApi.getPersonaDetail(personaId);
    localStorage.setItem('lastUsedPersonaId', personaId);
    return {
      message: `已切换至 ${persona.displayName || persona.name}`,
      activePersona: {
        _id: persona._id,
        userId: user.id,
        personaId: persona,
      },
    };
  },

  getMyRoomJoinedPersonas: async (roomId: string): Promise<Persona[]> => {
    if (!roomId || !/^[0-9a-f-]{36}$/i.test(roomId)) return [];
    const user = await requireAuthUser();
    const { data, error } = await supabase
      .from('room_members')
      .select('id, role, joined_at, personas:persona_id(*)')
      .eq('room_id', roomId)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .order('joined_at', { ascending: true });

    if (error) throw error;

    const seen = new Set<string>();
    const result: Persona[] = [];
    for (const row of (data || []) as unknown as Array<{
      personas?: Record<string, unknown> | null;
    }>) {
      const pRow = row?.personas;
      if (!pRow || !pRow.id) continue;
      if (pRow.status && pRow.status !== 'approved') continue;
      const pid = String(pRow.id);
      if (seen.has(pid)) continue;
      seen.add(pid);
      socketService.cachePersonaSummary(pRow);
      result.push(mapDbPersona(pRow));
    }
    return result;
  },

  getActivePersona: async (): Promise<ActivePersonaResponse> => {
    const user = await requireAuthUser();
    const { data: profile } = await supabase
      .from('profiles')
      .select('active_persona_id')
      .eq('id', user.id)
      .maybeSingle();

    const activeId = profile?.active_persona_id || localStorage.getItem('lastUsedPersonaId');
    if (activeId) {
      const { data: pRow } = await supabase
        .from('personas')
        .select('*')
        .eq('id', activeId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (pRow) {
        return {
          activePersona: {
            _id: String(pRow.id),
            userId: user.id,
            personaId: mapDbPersona(pRow as Record<string, unknown>),
          },
        };
      }
    }

    const { data: firstPersona } = await supabase
      .from('personas')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!firstPersona) {
      return { activePersona: null };
    }

    return {
      activePersona: {
        _id: String(firstPersona.id),
        userId: user.id,
        personaId: mapDbPersona(firstPersona as Record<string, unknown>),
      },
    };
  },

  getUnreadCount: async (roomId: string) => {
    const user = await requireAuthUser();
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) {
      return { unreadCount: 0 };
    }
    const { data: member } = await supabase
      .from('room_members')
      .select('last_read_at')
      .eq('room_id', roomId)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .order('last_read_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!member?.last_read_at) return { unreadCount: 0 };

    const { count } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('room_id', roomId)
      .eq('is_deleted', false)
      .gt('created_at', member.last_read_at)
      .neq('user_id', user.id);

    return { unreadCount: count || 0 };
  },

  markRead: async (roomId: string) => {
    const user = await requireAuthUser().catch(() => null);
    if (!user || !/^[0-9a-f-]{36}$/i.test(roomId)) {
      return { message: '已标记为已读' };
    }
    await supabase
      .from('room_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('room_id', roomId)
      .eq('user_id', user.id);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('omnige:room-marked-read', { detail: { roomId } }));
    }
    return { message: '已标记为已读' };
  },

  recallMessage: async (messageId: string) => {
    await requireAuthUser();
    const { error } = await supabase
      .from('messages')
      .update({ is_recalled: true, content: '撤回了一条消息' })
      .eq('id', messageId);
    if (error) throw error;
    return { success: true };
  },

  deleteMessage: async (messageId: string) => {
    await requireAuthUser();
    const { error } = await supabase
      .from('messages')
      .update({ is_deleted: true })
      .eq('id', messageId);
    if (error) throw error;
    return { success: true };
  },

  updateSettings: async (roomId: string, settings: RoomSettingsUpdate) => {
    await requireAuthUser();
    const updates: Record<string, unknown> = {};
    if (settings.name !== undefined) {
      updates.name = settings.name;
      updates.title = settings.name;
    }
    if (settings.description !== undefined) updates.description = settings.description;
    if (settings.announcement !== undefined) updates.announcement = settings.announcement;
    if (settings.avatar !== undefined) updates.avatar_url = settings.avatar;
    if (settings.isPublic !== undefined) updates.is_public = settings.isPublic;
    if (settings.requireApproval !== undefined) updates.require_approval = settings.requireApproval;
    if (settings.headerBg !== undefined) updates.header_bg = settings.headerBg;
    if (settings.accentColor !== undefined) updates.accent_color = settings.accentColor;
    if (settings.bannedWords !== undefined) {
      updates.banned_words = normalizeBannedWords(settings.bannedWords);
    }
    if (settings.allowSensitiveImages !== undefined) {
      updates.allow_sensitive_images = Boolean(settings.allowSensitiveImages);
    }

    const { data, error } = await supabase
      .from('rooms')
      .update(updates)
      .eq('id', roomId)
      .select('*')
      .single();
    if (error) throw error;
    const mappedRoom = mapDbRoom(data as Record<string, unknown>);
    syncRoomBannedWordsCache(roomId, mappedRoom.bannedWords);
    return {
      message: '房间设置已保存',
      room: mappedRoom,
    };
  },

  pinMessage: async (roomId: string, messageId: string) => {
    const user = await requireAuthUser();
    const { data: msgRow, error: msgErr } = await supabase
      .from('messages')
      .select('id, content, created_at, personas:persona_id(name, display_name)')
      .eq('id', messageId)
      .single();
    if (msgErr) throw msgErr;

    const { data: roomRow, error: roomErr } = await supabase
      .from('rooms')
      .select('pinned_messages')
      .eq('id', roomId)
      .single();
    if (roomErr) throw roomErr;

    const existing = Array.isArray(roomRow?.pinned_messages)
      ? (roomRow.pinned_messages as PinnedMessageItem[])
      : [];
    const alreadyPinned = existing.some((p) => String(p.messageId || p._id || '') === messageId);
    const msgPersonas = (msgRow as { personas?: { name?: string; display_name?: string } | null })
      .personas;
    const nextPinned: PinnedMessageItem[] = alreadyPinned
      ? existing
      : [
          ...existing,
          {
            messageId,
            content: String(msgRow.content || ''),
            senderName: String(msgPersonas?.display_name || msgPersonas?.name || '旅人'),
            pinnedBy: user.id,
            pinnedAt: new Date().toISOString(),
          },
        ];

    const { error: updateErr } = await supabase
      .from('rooms')
      .update({ pinned_messages: nextPinned })
      .eq('id', roomId);
    if (updateErr) throw updateErr;

    return {
      success: true,
      message: '消息已置顶',
      pinnedMessages: nextPinned,
    };
  },

  unpinMessage: async (roomId: string, messageId: string) => {
    await requireAuthUser();
    const { data: roomRow, error: roomErr } = await supabase
      .from('rooms')
      .select('pinned_messages')
      .eq('id', roomId)
      .single();
    if (roomErr) throw roomErr;

    const existing = Array.isArray(roomRow?.pinned_messages)
      ? (roomRow.pinned_messages as PinnedMessageItem[])
      : [];
    const nextPinned = existing.filter((p) => String(p.messageId || p._id || '') !== messageId);

    const { error: updateErr } = await supabase
      .from('rooms')
      .update({ pinned_messages: nextPinned })
      .eq('id', roomId);
    if (updateErr) throw updateErr;

    return {
      success: true,
      message: '已取消置顶',
      pinnedMessages: nextPinned,
    };
  },
};
