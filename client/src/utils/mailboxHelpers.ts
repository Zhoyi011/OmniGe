// client/src/utils/mailboxHelpers.ts
// 纯函数站内邮件箱数据归一化、分类映射、去重、筛选排序与安全跳转路由工具（供运行时与 Node 单元测试共用）

import { sanitizeNotificationPath } from '../services/notificationHelpers.ts';

export type MailboxCategory =
  | 'all'
  | 'friends'
  | 'review_security'
  | 'community'
  | 'social_dm'
  | 'system';

export type MailboxContentCategory = Exclude<MailboxCategory, 'all'>;

export type MailboxSource =
  | 'notification'
  | 'friend_request'
  | 'private_message'
  | 'room_join_request'
  | 'room_ai_join_request';

export type MailboxActionKind =
  | 'accept_friend'
  | 'accept_friend_chat'
  | 'reject_friend'
  | 'approve_room_join'
  | 'reject_room_join'
  | 'approve_ai_join'
  | 'reject_ai_join'
  | 'navigate';

export interface MailboxAction {
  id: string;
  kind: MailboxActionKind;
  label: string;
  variant: 'primary' | 'secondary' | 'danger' | 'accent';
  route?: string;
}

export interface MailboxSender {
  name: string;
  avatar?: string;
  frame?: string;
  personaId?: string;
  isSystem?: boolean;
}

export interface MailboxItem {
  id: string;
  source: MailboxSource;
  sourceId: string;
  category: MailboxContentCategory;
  rawType: string;
  title: string;
  summary: string;
  content: string;
  sender: MailboxSender;
  targetRoute: string | null;
  actions: MailboxAction[];
  isRead: boolean;
  createdAt: string;
  expiresAt: string | null;
  meta: Record<string, unknown>;
  actionStatus?: 'pending' | 'accepted' | 'rejected';
}

export interface MailboxCategoryMeta {
  id: MailboxCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export const MAILBOX_CATEGORIES: ReadonlyArray<MailboxCategoryMeta> = [
  { id: 'all', label: '全部邮件', shortLabel: '全部', description: '汇总所有站内消息与待办' },
  { id: 'friends', label: '好友申请', shortLabel: '好友', description: '好友请求与通过提醒' },
  { id: 'review_security', label: '审核与安全', shortLabel: '审核', description: '角色审核、申诉与内容安全' },
  { id: 'community', label: '社群与房间', shortLabel: '社群', description: '入群申请、AI 邀请与审批结果' },
  { id: 'social_dm', label: '动态与私聊', shortLabel: '私聊', description: '私聊未读与动态互动' },
  { id: 'system', label: '系统通知', shortLabel: '系统', description: '全站公告与官方提醒' },
];

export const MAILBOX_CATEGORY_LABEL_MAP: Record<MailboxContentCategory, string> = {
  friends: '好友申请',
  review_security: '审核与安全',
  community: '社群与房间',
  social_dm: '动态与私聊',
  system: '系统通知',
};

export type MailboxSortOption = 'newest' | 'unread_first';

export interface MailboxFilterOptions {
  category: MailboxCategory;
  onlyUnread: boolean;
  searchQuery: string;
  sortBy: MailboxSortOption;
}

export interface MailboxCategoryStats {
  total: Record<MailboxCategory, number>;
  unread: Record<MailboxCategory, number>;
}

export interface RawNotificationRow {
  _id?: string;
  id?: string;
  type?: string | null;
  title?: string | null;
  message?: string | null;
  content?: string | null;
  read?: boolean;
  is_read?: boolean;
  createdAt?: string | null;
  created_at?: string | null;
  expiresAt?: string | null;
  expires_at?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface RawFriendRequestLike {
  _id?: string;
  id?: string;
  fromPersona?: Record<string, unknown> | null;
  fromPersonaId?: Record<string, unknown> | string | null;
  toPersonaId?: Record<string, unknown> | string | null;
  status?: string | null;
  message?: string | null;
  request_message?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
}

export interface RawPrivateMessageRow {
  id: string;
  dm_key: string;
  sender_user_id?: string | null;
  receiver_user_id?: string | null;
  sender_persona_id?: string | null;
  receiver_persona_id?: string | null;
  content?: string | null;
  is_action?: boolean;
  is_emoji?: boolean;
  is_audio?: boolean;
  audio_duration?: number | null;
  is_read?: boolean;
  is_recalled?: boolean;
  is_deleted_by_sender?: boolean;
  is_deleted_by_receiver?: boolean;
  created_at?: string | null;
  sender_persona?: {
    id?: string;
    name?: string | null;
    display_name?: string | null;
    avatar_url?: string | null;
  } | null;
}

export interface RawPendingRoomMemberRow {
  id: string;
  room_id: string;
  room_name?: string | null;
  user_id?: string | null;
  application_message?: string | null;
  joined_at?: string | null;
  personas?: {
    id?: string;
    name?: string | null;
    display_name?: string | null;
    avatar_url?: string | null;
  } | null;
}

export interface RawPendingRoomAiMemberRow {
  id: string;
  room_id: string;
  room_name?: string | null;
  ai_persona_id: string;
  added_by_user_id?: string | null;
  application_message?: string | null;
  created_at?: string | null;
  ai_personas?: {
    id?: string;
    name?: string | null;
    avatar_url?: string | null;
  } | null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function truncateSummary(text: string, maxLen = 78): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return '';
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen).trimEnd()}…`;
}

function normalizeIso(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const ts = Date.parse(raw);
    if (Number.isFinite(ts)) return new Date(ts).toISOString();
  }
  return new Date(0).toISOString();
}

export function classifyMailboxCategory(
  rawType: string | null | undefined,
  title?: string | null,
  message?: string | null,
  metadata?: Record<string, unknown> | null
): MailboxContentCategory {
  const type = String(rawType || '').trim().toLowerCase();
  const textBlob = `${title || ''} ${message || ''}`.toLowerCase();
  const meta = asRecord(metadata);

  if (
    type === 'friend_request' ||
    type === 'friend_accepted' ||
    type === 'friend_rejected' ||
    type.startsWith('friend_')
  ) {
    return 'friends';
  }

  if (
    type === 'persona_review' ||
    type === 'persona_approved' ||
    type === 'persona_rejected' ||
    type === 'persona_appeal' ||
    type === 'persona_deleted' ||
    type === 'moderation_warning' ||
    type === 'report' ||
    type === 'safety_warning' ||
    type.includes('appeal') ||
    type.includes('moderation') ||
    type.includes('review') ||
    meta.appealId ||
    meta.deletedPersonaId ||
    meta.severity === 'blocked'
  ) {
    return 'review_security';
  }

  if (
    type === 'room_join_request' ||
    type === 'room_ai_join_request' ||
    type === 'room_join_approved' ||
    type === 'room_join_rejected' ||
    type === 'room_invite' ||
    type.startsWith('room_') ||
    type.startsWith('group_')
  ) {
    return 'community';
  }

  if (
    type === 'dm' ||
    type === 'private_message' ||
    type === 'mention' ||
    type === 'like' ||
    type === 'comment' ||
    type.includes('post_') ||
    type.includes('feed_') ||
    type.includes('reply')
  ) {
    return 'social_dm';
  }

  // 兼容旧数据：此前 personaApi.ts 写入的角色审核通知使用了 type='system'
  if (
    type === 'system' &&
    (textBlob.includes('审核') ||
      textBlob.includes('申诉') ||
      textBlob.includes('违规') ||
      textBlob.includes('安全处置') ||
      textBlob.includes('禁言') ||
      textBlob.includes('驳回'))
  ) {
    return 'review_security';
  }

  if (
    type === 'system' &&
    (textBlob.includes('入群') || textBlob.includes('进群') || textBlob.includes('群聊申请'))
  ) {
    return 'community';
  }

  return 'system';
}

export function extractMailboxTargetRoute(
  rawType: string | null | undefined,
  metadata?: Record<string, unknown> | null
): string | null {
  const type = String(rawType || '').trim().toLowerCase();
  const meta = asRecord(metadata);

  const explicit = readString(meta, ['targetRoute', 'url', 'route', 'path']);
  if (explicit) {
    const safe = sanitizeNotificationPath(explicit, '');
    return safe || null;
  }

  const roomId = readString(meta, ['roomId', 'room_id']);
  const dmPersonaId = readString(meta, ['fromPersonaId', 'senderPersonaId', 'peerPersonaId', 'from_persona_id']);
  const personaId = readString(meta, ['personaId', 'persona_id']);
  const postId = readString(meta, ['postId', 'post_id']);

  if (type === 'room_join_request' || type === 'room_ai_join_request') {
    return roomId ? sanitizeNotificationPath(`/room/${encodeURIComponent(roomId)}/pending`, '/chat') : '/chat';
  }
  if (type === 'room_join_approved' && roomId) {
    return sanitizeNotificationPath(`/chat/${encodeURIComponent(roomId)}`, '/chat');
  }
  if (type === 'friend_accepted' || type === 'private_message' || type === 'dm') {
    return dmPersonaId ? sanitizeNotificationPath(`/private-chat/${encodeURIComponent(dmPersonaId)}`, '/chat') : '/chat';
  }
  if (type === 'persona_review') {
    return '/admin';
  }
  if (type === 'persona_approved' || type === 'persona_rejected' || type === 'persona_appeal') {
    return personaId ? sanitizeNotificationPath(`/persona/${encodeURIComponent(personaId)}`, '/persona') : '/persona';
  }
  if (type === 'cosmetic_granted' || type === 'cosmetic_deleted') {
    return '/inventory';
  }
  if (type === 'cosmetic_deactivated') {
    return '/persona';
  }
  if (type === 'like' || type === 'comment' || postId) {
    return '/feed';
  }
  if (roomId) {
    return sanitizeNotificationPath(`/chat/${encodeURIComponent(roomId)}`, '/chat');
  }

  return null;
}

function defaultTitleForNotificationType(rawType: string, category: MailboxContentCategory): string {
  switch (rawType) {
    case 'friend_request':
      return '收到新的好友申请';
    case 'friend_accepted':
      return '好友申请已通过';
    case 'friend_rejected':
      return '好友申请未通过';
    case 'persona_review':
      return '角色审核待处理';
    case 'persona_approved':
      return '角色审核已通过';
    case 'persona_rejected':
      return '角色审核未通过';
    case 'persona_appeal':
      return '角色申诉审核结果';
    case 'persona_deleted':
      return '角色已删除通知';
    case 'moderation_warning':
      return '内容安全处置警告';
    case 'room_join_request':
      return '收到新的入群申请';
    case 'room_ai_join_request':
      return '收到 AI 入群邀请';
    case 'room_join_approved':
      return '入群申请已通过';
    case 'room_join_rejected':
      return '入群申请未通过';
    case 'like':
      return '动态收到新点赞';
    case 'comment':
      return '动态收到新评论';
    case 'dm':
    case 'private_message':
      return '收到新的私聊消息';
    case 'cosmetic_granted':
      return '收到新装扮道具';
    case 'cosmetic_deactivated':
      return '装扮已暂时停用';
    case 'cosmetic_deleted':
      return '装扮已移除下架';
    default:
      if (category === 'review_security') return '审核与安全通知';
      if (category === 'community') return '社群与房间通知';
      if (category === 'social_dm') return '动态与私聊提醒';
      if (category === 'friends') return '好友动态通知';
      return '系统官方公告';
  }
}

function defaultSenderForCategory(category: MailboxContentCategory, rawType: string): MailboxSender {
  if (rawType === 'moderation_warning') {
    return { name: '万物阁安全中心', isSystem: true };
  }
  if (
    rawType === 'cosmetic_granted' ||
    rawType === 'cosmetic_deactivated' ||
    rawType === 'cosmetic_deleted'
  ) {
    return { name: '万物阁装扮中心', isSystem: true };
  }
  switch (category) {
    case 'review_security':
      return { name: '万物阁审核中心', isSystem: true };
    case 'community':
      return { name: '社群管家', isSystem: true };
    case 'friends':
      return { name: '好友中心', isSystem: true };
    case 'social_dm':
      return { name: '动态与私聊', isSystem: true };
    default:
      return { name: '万物阁官方', isSystem: true };
  }
}

function defaultActionLabel(rawType: string, targetRoute: string | null): string {
  if (!targetRoute) return '前往查看';
  if (rawType === 'cosmetic_granted' && targetRoute.startsWith('/inventory')) return '前往背包使用';
  if (targetRoute.startsWith('/inventory')) return '查看背包';
  if (targetRoute.startsWith('/private-chat/')) return '前往私聊';
  if (targetRoute.endsWith('/pending')) return '前往审批页';
  if (targetRoute.startsWith('/chat/')) return '进入群聊';
  if (targetRoute.startsWith('/persona')) return '查看角色';
  if (targetRoute.startsWith('/admin')) return '前往审核台';
  if (targetRoute.startsWith('/feed')) return '查看动态';
  if (rawType === 'persona_appeal') return '查看申诉';
  return '前往查看';
}

export function mapNotificationRowToMailItem(row: RawNotificationRow): MailboxItem | null {
  const rawId = String(row._id || row.id || '').trim();
  if (!rawId) return null;

  const rawType = String(row.type || 'system').trim().toLowerCase();
  const meta = asRecord(row.metadata);
  const rawTitle = typeof row.title === 'string' && row.title.trim()
    ? row.title.trim()
    : readString(meta, ['title']);
  const rawMessage = typeof row.message === 'string' ? row.message.trim() : '';
  const rawContent = typeof row.content === 'string' ? row.content.trim() : '';

  const category = classifyMailboxCategory(rawType, rawTitle, rawMessage || rawContent, meta);
  const title = rawTitle || defaultTitleForNotificationType(rawType, category);
  const content =
    rawContent && rawMessage && rawContent !== rawMessage && !rawMessage.includes(rawContent)
      ? `${rawMessage}\n${rawContent}`
      : rawMessage || rawContent || '您有一条新的站内消息，请查收。';
  const summary = truncateSummary(rawMessage || rawContent || content);
  const targetRoute = extractMailboxTargetRoute(rawType, meta);

  const actions: MailboxAction[] = [];
  if (targetRoute) {
    actions.push({
      id: `nav_${rawId}`,
      kind: 'navigate',
      label: defaultActionLabel(rawType, targetRoute),
      variant:
        rawType === 'friend_accepted' ||
        rawType === 'room_join_approved' ||
        rawType === 'cosmetic_granted'
          ? 'primary'
          : 'secondary',
      route: targetRoute,
    });
  }

  const senderName = readString(meta, ['senderName', 'fromPersonaName', 'operatorName']);
  const senderAvatar = readString(meta, ['senderAvatar', 'fromAvatar']);
  const senderPersonaId = readString(meta, ['fromPersonaId', 'senderPersonaId', 'peerPersonaId']);
  const baseSender = defaultSenderForCategory(category, rawType);
  const sender: MailboxSender = senderName
    ? {
        name: senderName,
        avatar: senderAvatar || undefined,
        personaId: senderPersonaId || undefined,
        isSystem: false,
      }
    : {
        ...baseSender,
        personaId: senderPersonaId || undefined,
      };

  const expiresRaw = row.expiresAt || row.expires_at || (typeof meta.expiresAt === 'string' ? meta.expiresAt : null);

  return {
    id: `notif_${rawId}`,
    source: 'notification',
    sourceId: rawId,
    category,
    rawType,
    title,
    summary,
    content,
    sender,
    targetRoute,
    actions,
    isRead: Boolean(row.read ?? row.is_read),
    createdAt: normalizeIso(row.createdAt || row.created_at),
    expiresAt: expiresRaw ? normalizeIso(expiresRaw) : null,
    meta,
  };
}

export function mapFriendRequestToMailItem(
  req: RawFriendRequestLike,
  myPersonaNameById: ReadonlyMap<string, string>,
  localReadIds?: ReadonlySet<string>
): MailboxItem | null {
  const reqId = String(req.id || req._id || '').trim();
  if (!reqId) return null;

  const fromObj =
    req.fromPersona && typeof req.fromPersona === 'object'
      ? req.fromPersona
      : req.fromPersonaId && typeof req.fromPersonaId === 'object'
      ? req.fromPersonaId
      : {};
  const fromName = readString(fromObj, ['displayName', 'display_name', 'name']) || '星海旅人';
  const fromPersonaId =
    readString(fromObj, ['id', '_id']) ||
    (typeof req.fromPersonaId === 'string' ? req.fromPersonaId.trim() : '');
  const fromAvatar = readString(fromObj, ['avatar', 'avatar_url']) || undefined;
  const equipped = asRecord(fromObj.equipped);
  const fromFrame =
    readString(fromObj, ['avatarFrame', 'avatar_frame']) ||
    readString(equipped, ['avatarFrame']) ||
    undefined;

  const toPid =
    typeof req.toPersonaId === 'string'
      ? req.toPersonaId.trim()
      : readString(asRecord(req.toPersonaId), ['id', '_id']);
  const toPersonaName = toPid ? myPersonaNameById.get(toPid) : undefined;
  const note = String(req.message || req.request_message || '').trim();

  const contentLines = [
    toPersonaName
      ? `【${fromName}】请求添加你的角色【${toPersonaName}】为好友。`
      : `【${fromName}】请求添加你的角色为好友。`,
  ];
  if (note) {
    contentLines.push(`申请附言：「${note}」`);
  }

  const actions: MailboxAction[] = [
    { id: `accept_${reqId}`, kind: 'accept_friend', label: '同意好友申请', variant: 'primary' },
  ];
  if (fromPersonaId) {
    actions.push({
      id: `accept_chat_${reqId}`,
      kind: 'accept_friend_chat',
      label: '同意并私聊',
      variant: 'accent',
    });
  }
  actions.push({ id: `reject_${reqId}`, kind: 'reject_friend', label: '拒绝申请', variant: 'danger' });

  const id = `friend_req_${reqId}`;

  return {
    id,
    source: 'friend_request',
    sourceId: reqId,
    category: 'friends',
    rawType: 'friend_request',
    title: '收到新的好友申请',
    summary: truncateSummary(note ? `${fromName}：${note}` : `${fromName} 请求添加为好友`),
    content: contentLines.join('\n'),
    sender: {
      name: fromName,
      avatar: fromAvatar,
      frame: fromFrame,
      personaId: fromPersonaId || undefined,
      isSystem: false,
    },
    targetRoute: fromPersonaId ? sanitizeNotificationPath(`/persona/${encodeURIComponent(fromPersonaId)}`, '/chat') : null,
    actions,
    isRead: Boolean(localReadIds?.has(id)),
    createdAt: normalizeIso(req.createdAt || req.created_at),
    expiresAt: null,
    meta: {
      friendshipId: reqId,
      fromPersonaId: fromPersonaId || undefined,
      toPersonaId: toPid || undefined,
      note,
    },
    actionStatus: 'pending',
  };
}

function formatDmPreview(row: RawPrivateMessageRow): string {
  if (row.is_recalled) return '对方撤回了一条消息';
  if (row.is_audio) {
    const dur = Number(row.audio_duration || 0);
    return dur > 0 ? `[语音消息 ${Math.round(dur)}"]` : '[语音消息]';
  }
  if (row.is_emoji) return '[表情消息]';
  const text = String(row.content || '').trim();
  if (!text) return '发来了一条私聊消息';
  return row.is_action ? `*${text}*` : text;
}

export function aggregateIncomingPrivateMessages(
  rows: ReadonlyArray<RawPrivateMessageRow>,
  ctx: { currentUserId: string; myPersonaIds?: ReadonlySet<string> }
): MailboxItem[] {
  const byDmKey = new Map<
    string,
    {
      latest: RawPrivateMessageRow;
      unreadCount: number;
      unreadMessageIds: string[];
      latestPreview: string;
    }
  >();

  for (const row of rows) {
    if (!row || !row.dm_key) continue;
    const isReceiverMe = String(row.receiver_user_id || '') === ctx.currentUserId;
    const isSenderMe = String(row.sender_user_id || '') === ctx.currentUserId;
    if (!isReceiverMe || isSenderMe || row.is_deleted_by_receiver) continue;

    const existing = byDmKey.get(row.dm_key);
    const ts = Date.parse(normalizeIso(row.created_at));
    const isUnread = !row.is_read;

    if (!existing) {
      byDmKey.set(row.dm_key, {
        latest: row,
        unreadCount: isUnread ? 1 : 0,
        unreadMessageIds: isUnread ? [row.id] : [],
        latestPreview: formatDmPreview(row),
      });
    } else {
      const existingTs = Date.parse(normalizeIso(existing.latest.created_at));
      if (ts > existingTs) {
        existing.latest = row;
        existing.latestPreview = formatDmPreview(row);
      }
      if (isUnread) {
        existing.unreadCount += 1;
        existing.unreadMessageIds.push(row.id);
      }
    }
  }

  const items: MailboxItem[] = [];
  for (const [dmKey, group] of byDmKey.entries()) {
    const senderPersona = group.latest.sender_persona;
    const senderPid = String(group.latest.sender_persona_id || senderPersona?.id || '').trim();
    const senderName =
      (senderPersona?.display_name || senderPersona?.name || '').trim() || '私聊好友';
    const senderAvatar = senderPersona?.avatar_url ? String(senderPersona.avatar_url) : undefined;
    const route = senderPid
      ? sanitizeNotificationPath(`/private-chat/${encodeURIComponent(senderPid)}`, '/chat')
      : '/chat';
    const hasUnread = group.unreadCount > 0;
    const contentLines = [
      hasUnread
        ? `你收到来自【${senderName}】的 ${group.unreadCount} 条未读私聊消息。`
        : `你与【${senderName}】的最近一条私聊消息：`,
      `最新内容：${group.latestPreview}`,
    ];

    items.push({
      id: `dm_${dmKey}`,
      source: 'private_message',
      sourceId: dmKey,
      category: 'social_dm',
      rawType: 'private_message',
      title: hasUnread
        ? `${senderName} 发来 ${group.unreadCount} 条新私聊`
        : `与 ${senderName} 的私聊`,
      summary: truncateSummary(group.latestPreview),
      content: contentLines.join('\n'),
      sender: {
        name: senderName,
        avatar: senderAvatar,
        personaId: senderPid || undefined,
        isSystem: false,
      },
      targetRoute: route,
      actions: [
        {
          id: `reply_dm_${dmKey}`,
          kind: 'navigate',
          label: '前往私聊',
          variant: 'primary',
          route,
        },
      ],
      isRead: !hasUnread,
      createdAt: normalizeIso(group.latest.created_at),
      expiresAt: null,
      meta: {
        dmKey,
        fromPersonaId: senderPid || undefined,
        unreadCount: group.unreadCount,
        latestMessageId: group.latest.id,
      },
    });
  }

  return items;
}

export function mapPendingRoomMemberToMailItem(
  row: RawPendingRoomMemberRow,
  localReadIds?: ReadonlySet<string>
): MailboxItem | null {
  if (!row.id || !row.room_id) return null;
  const roomName = (row.room_name || '').trim() || '万物阁群聊';
  const applicantName =
    (row.personas?.display_name || row.personas?.name || '').trim() || '旅人';
  const applicantAvatar = row.personas?.avatar_url ? String(row.personas.avatar_url) : undefined;
  const applicantPersonaId = row.personas?.id ? String(row.personas.id) : undefined;
  const note = String(row.application_message || '').trim();
  const pendingRoute = sanitizeNotificationPath(
    `/room/${encodeURIComponent(row.room_id)}/pending`,
    '/chat'
  );
  const id = `room_join_${row.id}`;

  const contentLines = [`【${applicantName}】申请加入群聊「${roomName}」。`];
  if (note) contentLines.push(`入群附言：「${note}」`);

  return {
    id,
    source: 'room_join_request',
    sourceId: row.id,
    category: 'community',
    rawType: 'room_join_request',
    title: `入群申请 · ${roomName}`,
    summary: truncateSummary(note ? `${applicantName}：${note}` : `${applicantName} 申请加入群聊`),
    content: contentLines.join('\n'),
    sender: {
      name: applicantName,
      avatar: applicantAvatar,
      personaId: applicantPersonaId,
      isSystem: false,
    },
    targetRoute: pendingRoute,
    actions: [
      { id: `approve_rm_${row.id}`, kind: 'approve_room_join', label: '批准入群', variant: 'primary' },
      { id: `reject_rm_${row.id}`, kind: 'reject_room_join', label: '拒绝申请', variant: 'danger' },
      { id: `nav_rm_${row.id}`, kind: 'navigate', label: '前往审批页', variant: 'secondary', route: pendingRoute },
    ],
    isRead: Boolean(localReadIds?.has(id)),
    createdAt: normalizeIso(row.joined_at),
    expiresAt: null,
    meta: {
      roomId: row.room_id,
      roomName,
      memberId: row.id,
      applicantUserId: row.user_id || undefined,
      applicantName,
      isAi: false,
    },
    actionStatus: 'pending',
  };
}

export function mapPendingRoomAiMemberToMailItem(
  row: RawPendingRoomAiMemberRow,
  localReadIds?: ReadonlySet<string>
): MailboxItem | null {
  if (!row.id || !row.room_id || !row.ai_persona_id) return null;
  const roomName = (row.room_name || '').trim() || '万物阁群聊';
  const aiName = (row.ai_personas?.name || '').trim() || 'AI 共演角色';
  const aiAvatar = row.ai_personas?.avatar_url ? String(row.ai_personas.avatar_url) : undefined;
  const note = String(row.application_message || '').trim();
  const pendingRoute = sanitizeNotificationPath(
    `/room/${encodeURIComponent(row.room_id)}/pending`,
    '/chat'
  );
  const id = `room_ai_join_${row.id}`;

  const contentLines = [`成员申请邀请 AI 角色【${aiName}】加入群聊「${roomName}」参与共演。`];
  if (note) contentLines.push(`邀请说明：「${note}」`);

  return {
    id,
    source: 'room_ai_join_request',
    sourceId: row.id,
    category: 'community',
    rawType: 'room_ai_join_request',
    title: `AI 入群邀请 · ${roomName}`,
    summary: truncateSummary(note ? `${aiName}：${note}` : `邀请 ${aiName} 加入群聊`),
    content: contentLines.join('\n'),
    sender: {
      name: aiName,
      avatar: aiAvatar,
      isSystem: false,
    },
    targetRoute: pendingRoute,
    actions: [
      { id: `approve_ai_${row.id}`, kind: 'approve_ai_join', label: '批准 AI 入群', variant: 'primary' },
      { id: `reject_ai_${row.id}`, kind: 'reject_ai_join', label: '拒绝邀请', variant: 'danger' },
      { id: `nav_ai_${row.id}`, kind: 'navigate', label: '前往审批页', variant: 'secondary', route: pendingRoute },
    ],
    isRead: Boolean(localReadIds?.has(id)),
    createdAt: normalizeIso(row.created_at),
    expiresAt: null,
    meta: {
      roomId: row.room_id,
      roomName,
      aiPersonaId: row.ai_persona_id,
      applicantUserId: row.added_by_user_id || undefined,
      applicantName: aiName,
      isAi: true,
    },
    actionStatus: 'pending',
  };
}

export function isMailboxItemActionablePending(item: MailboxItem): boolean {
  return (
    item.actionStatus === 'pending' &&
    (item.source === 'friend_request' ||
      item.source === 'room_join_request' ||
      item.source === 'room_ai_join_request')
  );
}

export function mergeAndDedupeMailboxItems(
  items: ReadonlyArray<MailboxItem>,
  options?: {
    dismissedIds?: ReadonlySet<string>;
    localReadIds?: ReadonlySet<string>;
  }
): MailboxItem[] {
  const dismissed = options?.dismissedIds;
  const localRead = options?.localReadIds;

  // 若存在实时待处理的好友申请或入群申请，则隐藏与之重复的静态通知行，避免同一请求出现双卡片
  const liveFriendshipIds = new Set<string>();
  const liveRoomMemberIds = new Set<string>();
  const liveRoomAiKeys = new Set<string>();

  for (const item of items) {
    if (item.source === 'friend_request') {
      liveFriendshipIds.add(item.sourceId);
    } else if (item.source === 'room_join_request') {
      liveRoomMemberIds.add(item.sourceId);
    } else if (item.source === 'room_ai_join_request') {
      const roomId = typeof item.meta.roomId === 'string' ? item.meta.roomId : '';
      const aiId = typeof item.meta.aiPersonaId === 'string' ? item.meta.aiPersonaId : '';
      if (roomId && aiId) liveRoomAiKeys.add(`${roomId}:${aiId}`);
    }
  }

  const seenIds = new Set<string>();
  const result: MailboxItem[] = [];

  for (const item of items) {
    if (!item || seenIds.has(item.id)) continue;
    if (dismissed?.has(item.id) && !isMailboxItemActionablePending(item)) continue;

    if (item.source === 'notification' && item.rawType === 'friend_request') {
      const fid = typeof item.meta.friendshipId === 'string' ? item.meta.friendshipId : '';
      if (fid && liveFriendshipIds.has(fid)) continue;
    }

    if (item.source === 'notification' && item.rawType === 'room_join_request') {
      const memberId = typeof item.meta.memberId === 'string' ? item.meta.memberId : '';
      const roomId = typeof item.meta.roomId === 'string' ? item.meta.roomId : '';
      const aiId = typeof item.meta.aiPersonaId === 'string' ? item.meta.aiPersonaId : '';
      if (memberId && liveRoomMemberIds.has(memberId)) continue;
      if (roomId && aiId && liveRoomAiKeys.has(`${roomId}:${aiId}`)) continue;
    }

    seenIds.add(item.id);
    const mergedIsRead =
      item.source === 'private_message'
        ? item.isRead
        : item.isRead || Boolean(localRead?.has(item.id));
    result.push(mergedIsRead === item.isRead ? item : { ...item, isRead: mergedIsRead });
  }

  result.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return result;
}

export function computeMailboxCategoryStats(items: ReadonlyArray<MailboxItem>): MailboxCategoryStats {
  const total: Record<MailboxCategory, number> = {
    all: 0,
    friends: 0,
    review_security: 0,
    community: 0,
    social_dm: 0,
    system: 0,
  };
  const unread: Record<MailboxCategory, number> = {
    all: 0,
    friends: 0,
    review_security: 0,
    community: 0,
    social_dm: 0,
    system: 0,
  };

  for (const item of items) {
    total.all += 1;
    total[item.category] += 1;
    if (!item.isRead) {
      unread.all += 1;
      unread[item.category] += 1;
    }
  }

  return { total, unread };
}

export function filterAndSortMailboxItems(
  items: ReadonlyArray<MailboxItem>,
  options: MailboxFilterOptions
): MailboxItem[] {
  const query = options.searchQuery.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (options.category !== 'all' && item.category !== options.category) return false;
    if (options.onlyUnread && item.isRead) return false;
    if (query) {
      const haystack = `${item.title} ${item.summary} ${item.content} ${item.sender.name}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  if (options.sortBy === 'unread_first') {
    return [...filtered].sort((a, b) => {
      if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }

  return [...filtered].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function formatMailboxRelativeTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.floor((nowMs - ts) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;

  const date = new Date(ts);
  const now = new Date(nowMs);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  if (date.getFullYear() === now.getFullYear()) {
    return `${month}/${day}`;
  }
  return `${date.getFullYear()}/${month}/${day}`;
}

export function formatMailboxFullTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return '未知时间';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function computeTotalMailboxUnreadCount(input: {
  unreadNotificationCount?: number;
  friendRequestCount?: number;
  totalDmUnread?: number;
}): number {
  const safe = (v?: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return safe(input.unreadNotificationCount) + safe(input.friendRequestCount) + safe(input.totalDmUnread);
}

export function formatMailboxBadgeLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  const n = Math.floor(count);
  return n > 99 ? '99+' : String(n);
}

export interface MailboxToastCopy {
  dedupeKey: string;
  title: string;
  body: string;
  actionLabel: string;
  kind: 'mail' | 'dm' | 'friend' | 'warning';
}

export function buildMailboxNotificationToastCopy(input: {
  id: string;
  type?: string | null;
  title?: string | null;
  message?: string | null;
  content?: string | null;
  metadata?: Record<string, unknown> | null;
}): MailboxToastCopy {
  const rawType = String(input.type || 'system').trim().toLowerCase();
  const meta = asRecord(input.metadata);
  const friendshipId = readString(meta, ['friendshipId']);
  const dedupeKey =
    rawType === 'friend_request' && friendshipId
      ? `friend_req:${friendshipId}`
      : `notif:${input.id}`;

  const category = classifyMailboxCategory(rawType, input.title, input.message || input.content, meta);
  const title =
    (typeof input.title === 'string' && input.title.trim()) ||
    defaultTitleForNotificationType(rawType, category);
  const rawBody = String(input.message || input.content || '').trim();
  const body = truncateSummary(rawBody || '您有一条新的站内消息', 64);

  const kind: MailboxToastCopy['kind'] =
    rawType === 'moderation_warning' || rawType === 'cosmetic_deactivated' || rawType === 'cosmetic_deleted'
      ? 'warning'
      : rawType === 'friend_request' || rawType === 'friend_accepted'
      ? 'friend'
      : rawType === 'private_message' || rawType === 'dm'
      ? 'dm'
      : 'mail';

  return {
    dedupeKey,
    title: truncateSummary(title, 36),
    body,
    actionLabel: '查看',
    kind,
  };
}

export function buildDmRealtimeToastCopy(input: {
  messageId?: string | null;
  senderPersonaId?: string | null;
  senderName?: string | null;
  content?: string | null;
  isAudio?: boolean;
  isEmoji?: boolean;
  isRecalled?: boolean;
}): MailboxToastCopy {
  const sender = String(input.senderName || '').trim() || '好友';
  const rawBody = input.isRecalled
    ? '撤回了一条消息'
    : input.isAudio
    ? '[语音消息]'
    : input.isEmoji
    ? '[表情]'
    : String(input.content || '').trim() || '发来了一条私聊消息';
  const dedupeKey = input.messageId
    ? `dm:${String(input.messageId).trim()}`
    : `dm_sender:${String(input.senderPersonaId || 'unknown')}`;

  return {
    dedupeKey,
    title: `${truncateSummary(sender, 20)} 发来新私聊`,
    body: truncateSummary(rawBody, 64),
    actionLabel: '回复',
    kind: 'dm',
  };
}

export interface ToastDedupeTracker {
  shouldEmit: (key: string, nowMs?: number) => boolean;
  clear: () => void;
}

export function createRealtimeToastDedupeTracker(ttlMs = 8_000, maxSize = 200): ToastDedupeTracker {
  const seen = new Map<string, number>();

  return {
    shouldEmit(key: string, nowMs = Date.now()): boolean {
      const cleanKey = key.trim();
      if (!cleanKey) return true;

      for (const [k, ts] of seen.entries()) {
        if (nowMs - ts > ttlMs) {
          seen.delete(k);
        }
      }

      const prevTs = seen.get(cleanKey);
      if (prevTs !== undefined && nowMs - prevTs <= ttlMs) {
        return false;
      }

      seen.set(cleanKey, nowMs);
      if (seen.size > maxSize) {
        const oldestKey = seen.keys().next().value;
        if (oldestKey !== undefined) {
          seen.delete(oldestKey);
        }
      }
      return true;
    },
    clear() {
      seen.clear();
    },
  };
}

