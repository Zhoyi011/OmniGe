// client/src/services/mailboxApi.ts
// 站内邮件箱真实数据聚合与持久化操作层（直连 Supabase，无假数据回退）

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  aggregateIncomingPrivateMessages,
  mapNotificationRowToMailItem,
  mapPendingRoomAiMemberToMailItem,
  mapPendingRoomMemberToMailItem,
  type MailboxItem,
  type RawNotificationRow,
  type RawPendingRoomAiMemberRow,
  type RawPendingRoomMemberRow,
  type RawPrivateMessageRow,
} from '../utils/mailboxHelpers';
import { dispatchRoomJoinDecisionFcmPush } from './fcmPushDispatch';
import { groupAiService } from './groupAiService';
import { p2pHistorySync } from './p2pHistorySync';

const NOTIFICATION_FULL_SELECT = 'id,type,title,message,content,is_read,created_at,metadata';
const NOTIFICATION_LEGACY_SELECT = 'id,type,message,is_read,created_at,metadata';

const LOCAL_READ_PREFIX = 'omnige_mailbox_local_read_v1:';
const DISMISSED_PREFIX = 'omnige_mailbox_dismissed_v1:';

function readUserIdSet(prefix: string, userId: string): Set<string> {
  if (!userId || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${prefix}${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

function writeUserIdSet(prefix: string, userId: string, values: ReadonlySet<string>): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(values).slice(-500);
    window.localStorage.setItem(`${prefix}${userId}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function readMailboxLocalReadIds(userId: string): Set<string> {
  return readUserIdSet(LOCAL_READ_PREFIX, userId);
}

export function writeMailboxLocalReadIds(userId: string, ids: ReadonlySet<string>): void {
  writeUserIdSet(LOCAL_READ_PREFIX, userId, ids);
}

export function readMailboxDismissedIds(userId: string): Set<string> {
  return readUserIdSet(DISMISSED_PREFIX, userId);
}

export function writeMailboxDismissedIds(userId: string, ids: ReadonlySet<string>): void {
  writeUserIdSet(DISMISSED_PREFIX, userId, ids);
}

export function isLegacyMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('column') && (msg.includes('title') || msg.includes('content') || msg.includes('metadata'))
  );
}

export async function fetchUserNotificationRows(userId: string, limit = 100): Promise<RawNotificationRow[]> {
  if (!isSupabaseConfigured || !userId) return [];

  let { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_FULL_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error && isLegacyMissingColumnError(error)) {
    const retry = await supabase
      .from('notifications')
      .select(NOTIFICATION_LEGACY_SELECT)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    data = retry.data as typeof data;
    error = retry.error;
  }

  if (error) {
    throw error;
  }

  return (data || []) as RawNotificationRow[];
}

export interface MailboxSnapshot {
  notificationItems: MailboxItem[];
  privateMessageItems: MailboxItem[];
  roomJoinItems: MailboxItem[];
  roomAiJoinItems: MailboxItem[];
  partialErrors: string[];
}

async function fetchManagedRoomIds(userId: string): Promise<Map<string, string>> {
  const roomMap = new Map<string, string>();
  const [{ data: createdRooms }, { data: managedMembers }] = await Promise.all([
    supabase.from('rooms').select('id, name').eq('creator_user_id', userId).limit(80),
    supabase
      .from('room_members')
      .select('room_id, rooms:room_id(id, name)')
      .eq('user_id', userId)
      .eq('status', 'active')
      .in('role', ['owner', 'admin'])
      .limit(80),
  ]);

  for (const r of (createdRooms || []) as Array<{ id?: string; name?: string | null }>) {
    if (r?.id) roomMap.set(String(r.id), String(r.name || '万物阁群聊'));
  }
  for (const m of (managedMembers || []) as Array<{
    room_id?: string;
    rooms?: { id?: string; name?: string | null } | Array<{ id?: string; name?: string | null }> | null;
  }>) {
    const roomObj = Array.isArray(m.rooms) ? m.rooms[0] : m.rooms;
    const rid = m.room_id ? String(m.room_id) : roomObj?.id ? String(roomObj.id) : '';
    if (rid) {
      roomMap.set(rid, String(roomObj?.name || roomMap.get(rid) || '万物阁群聊'));
    }
  }
  return roomMap;
}

export async function fetchMailboxSnapshot(userId: string): Promise<MailboxSnapshot> {
  if (!isSupabaseConfigured || !userId) {
    return {
      notificationItems: [],
      privateMessageItems: [],
      roomJoinItems: [],
      roomAiJoinItems: [],
      partialErrors: [],
    };
  }

  const partialErrors: string[] = [];
  const localReadIds = readMailboxLocalReadIds(userId);

  const [notifResult, dmResult, managedRoomMap] = await Promise.all([
    fetchUserNotificationRows(userId, 120).catch((err: unknown) => {
      partialErrors.push(err instanceof Error ? err.message : '加载站内通知失败');
      return [] as RawNotificationRow[];
    }),
    (async () => {
      const { data, error } = await supabase
        .from('private_messages')
        .select(
          'id, dm_key, sender_user_id, receiver_user_id, sender_persona_id, receiver_persona_id, content, is_action, is_emoji, is_audio, audio_duration, is_read, is_recalled, is_deleted_by_sender, is_deleted_by_receiver, created_at, sender_persona:sender_persona_id(id, name, display_name, avatar_url)'
        )
        .eq('receiver_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(120);
      if (error) throw error;
      return (data || []) as RawPrivateMessageRow[];
    })().catch((err: unknown) => {
      partialErrors.push(err instanceof Error ? err.message : '加载私聊摘要失败');
      return [] as RawPrivateMessageRow[];
    }),
    fetchManagedRoomIds(userId).catch((err: unknown) => {
      partialErrors.push(err instanceof Error ? err.message : '加载管理群聊列表失败');
      return new Map<string, string>();
    }),
  ]);

  const notificationItems: MailboxItem[] = [];
  for (const row of notifResult) {
    const mapped = mapNotificationRowToMailItem(row);
    if (mapped) notificationItems.push(mapped);
  }

  const privateMessageItems = aggregateIncomingPrivateMessages(dmResult, {
    currentUserId: userId,
  });

  const roomIds = Array.from(managedRoomMap.keys());
  let roomJoinItems: MailboxItem[] = [];
  let roomAiJoinItems: MailboxItem[] = [];

  if (roomIds.length > 0) {
    const [pendingMembersRes, pendingAiRes] = await Promise.all([
      (async () => {
        const { data, error } = await supabase
          .from('room_members')
          .select(
            'id, room_id, user_id, application_message, joined_at, personas:persona_id(id, name, display_name, avatar_url)'
          )
          .in('room_id', roomIds)
          .eq('status', 'pending')
          .order('joined_at', { ascending: false })
          .limit(60);
        if (error) throw error;
        return (data || []) as Array<Record<string, unknown>>;
      })().catch((err: unknown) => {
        partialErrors.push(err instanceof Error ? err.message : '加载待审批入群申请失败');
        return [] as Array<Record<string, unknown>>;
      }),
      (async () => {
        const { data, error } = await supabase
          .from('room_ai_members')
          .select(
            'id, room_id, ai_persona_id, added_by_user_id, application_message, created_at, ai_personas:ai_persona_id(id, name, avatar_url)'
          )
          .in('room_id', roomIds)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(60);
        if (error) throw error;
        return (data || []) as Array<Record<string, unknown>>;
      })().catch((err: unknown) => {
        partialErrors.push(err instanceof Error ? err.message : '加载 AI 入群邀请失败');
        return [] as Array<Record<string, unknown>>;
      }),
    ]);

    roomJoinItems = pendingMembersRes
      .map((raw) => {
        const personaObj = Array.isArray(raw.personas) ? raw.personas[0] : raw.personas;
        const rid = String(raw.room_id || '');
        const row: RawPendingRoomMemberRow = {
          id: String(raw.id || ''),
          room_id: rid,
          room_name: managedRoomMap.get(rid) || '万物阁群聊',
          user_id: raw.user_id ? String(raw.user_id) : null,
          application_message: raw.application_message ? String(raw.application_message) : null,
          joined_at: raw.joined_at ? String(raw.joined_at) : null,
          personas: personaObj && typeof personaObj === 'object'
            ? (personaObj as RawPendingRoomMemberRow['personas'])
            : null,
        };
        return mapPendingRoomMemberToMailItem(row, localReadIds);
      })
      .filter((item): item is MailboxItem => Boolean(item));

    roomAiJoinItems = pendingAiRes
      .map((raw) => {
        const aiObj = Array.isArray(raw.ai_personas) ? raw.ai_personas[0] : raw.ai_personas;
        const rid = String(raw.room_id || '');
        const row: RawPendingRoomAiMemberRow = {
          id: String(raw.id || ''),
          room_id: rid,
          room_name: managedRoomMap.get(rid) || '万物阁群聊',
          ai_persona_id: String(raw.ai_persona_id || ''),
          added_by_user_id: raw.added_by_user_id ? String(raw.added_by_user_id) : null,
          application_message: raw.application_message ? String(raw.application_message) : null,
          created_at: raw.created_at ? String(raw.created_at) : null,
          ai_personas: aiObj && typeof aiObj === 'object'
            ? (aiObj as RawPendingRoomAiMemberRow['ai_personas'])
            : null,
        };
        return mapPendingRoomAiMemberToMailItem(row, localReadIds);
      })
      .filter((item): item is MailboxItem => Boolean(item));
  }

  return {
    notificationItems,
    privateMessageItems,
    roomJoinItems,
    roomAiJoinItems,
    partialErrors,
  };
}

export async function respondRoomJoinRequestFromMailbox(params: {
  roomId: string;
  memberId: string;
  approve: boolean;
  roomName: string;
  applicantUserId?: string;
  applicantName?: string;
}): Promise<void> {
  if (params.approve) {
    const { error } = await supabase
      .from('room_members')
      .update({ status: 'active' })
      .eq('id', params.memberId);
    if (error) throw error;
    void p2pHistorySync.notifyNewMemberJoined(params.roomId, params.memberId, { isSelfJoin: false });
  } else {
    const { error } = await supabase.from('room_members').delete().eq('id', params.memberId);
    if (error) throw error;
  }

  if (params.applicantUserId) {
    void dispatchRoomJoinDecisionFcmPush({
      roomId: params.roomId,
      applicantUserId: params.applicantUserId,
      approved: params.approve,
      roomName: params.roomName,
      applicantName: params.applicantName,
      isAi: false,
    });
  }
  window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
}

export async function respondRoomAiJoinRequestFromMailbox(params: {
  roomId: string;
  aiPersonaId: string;
  approve: boolean;
  roomName: string;
  applicantUserId?: string;
  applicantName?: string;
}): Promise<void> {
  await groupAiService.approveAiMember(params.roomId, params.aiPersonaId, params.approve);

  if (params.applicantUserId) {
    void dispatchRoomJoinDecisionFcmPush({
      roomId: params.roomId,
      applicantUserId: params.applicantUserId,
      approved: params.approve,
      roomName: params.roomName,
      applicantName: params.applicantName,
      isAi: true,
    });
  }
  window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
}
