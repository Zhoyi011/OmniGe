// client/src/services/notificationHelpers.ts
// 纯函数通知格式、自发消息过滤、权限映射与点击跳转解析工具（可独立进行 Node 单元测试）

export type NormalizedNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export const CHAT_CHANNEL_ID = 'omnige_chat_channel_v2';
export const ANDROID_IMPORTANCE_HIGH = 4; // NotificationManager.IMPORTANCE_HIGH (Android 8+)

export interface RouteLocationLike {
  pathname?: string;
  hash?: string;
}

export interface RoomNotificationInput {
  roomId: string;
  roomName?: string;
  senderName?: string;
  content?: string;
  avatar?: string;
  messageId?: string;
  isPat?: boolean;
}

export interface DirectMessageNotificationInput {
  senderPersonaId: string;
  senderName?: string;
  content?: string;
  avatar?: string;
  messageId?: string;
}

export interface RoomNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  group: string;
  icon: string;
  badge: string;
  id: number;
}

export interface NotificationNavigationTarget {
  url: string;
  openMailbox: boolean;
}

export interface ExtractedSenderIdentifiers {
  msgId: string;
  senderUserId: string;
  senderPersonaId: string;
  isAiReply: boolean;
}

export interface SelfAuthoredCheckInput {
  rawMsg: Record<string, unknown> | null | undefined;
  fromSelfEvent?: boolean;
  currentUserId?: string | null;
  activePersonaId?: string | null;
  myPersonaIds?: Iterable<string> | null;
  selfSentMessageIds?: ReadonlySet<string> | null;
}

export interface IncomingAlertDecisionInput {
  isNewMessageId: boolean;
  isSelf: boolean;
  isViewingConversation: boolean;
  isPageBackground: boolean;
}

export function extractNormalizedAppPath(loc?: RouteLocationLike | null): string {
  if (!loc) return '';
  const rawHash = typeof loc.hash === 'string' ? loc.hash : '';
  const rawPath = rawHash.startsWith('#/')
    ? rawHash.slice(1).split('?')[0]
    : typeof loc.pathname === 'string'
    ? loc.pathname.split('?')[0]
    : '';
  if (!rawPath) return '';
  const trimmed = rawPath.replace(/\/+$/, '');
  return trimmed || '/';
}

export function isViewingRoomConversation(
  loc: RouteLocationLike | null | undefined,
  roomId: string
): boolean {
  const cleanRoomId = String(roomId || '').trim();
  if (!cleanRoomId) return false;
  return extractNormalizedAppPath(loc) === `/chat/${cleanRoomId}`;
}

export function isViewingDirectConversation(
  loc: RouteLocationLike | null | undefined,
  peerPersonaId: string
): boolean {
  const cleanPeerId = String(peerPersonaId || '').trim();
  if (!cleanPeerId) return false;
  return extractNormalizedAppPath(loc) === `/private-chat/${cleanPeerId}`;
}

export function mapCapacitorPermissionDisplay(display?: string): 'granted' | 'denied' | 'default' {
  if (display === 'granted') return 'granted';
  if (display === 'denied') return 'denied';
  return 'default';
}

export function computeSafeNotificationId(seed?: string): number {
  if (!seed || !seed.trim()) {
    return Math.floor(Math.random() * 2_000_000_000) + 1;
  }
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash & 0x7fffffff;
  return positive > 0 ? positive : 1;
}

export function extractSenderIdentifiers(
  rawMsg: Record<string, unknown> | null | undefined
): ExtractedSenderIdentifiers {
  if (!rawMsg || typeof rawMsg !== 'object') {
    return {
      msgId: '',
      senderUserId: '',
      senderPersonaId: '',
      isAiReply: false,
    };
  }

  const msgId = String(rawMsg._id || rawMsg.id || '').trim();
  const userObj =
    rawMsg.userId && typeof rawMsg.userId === 'object'
      ? (rawMsg.userId as Record<string, unknown>)
      : null;
  const senderUserId = String(
    userObj?._id ||
      userObj?.id ||
      (typeof rawMsg.userId === 'string' ? rawMsg.userId : '') ||
      rawMsg.user_id ||
      rawMsg.senderUserId ||
      rawMsg.sender_user_id ||
      ''
  ).trim();

  const personaObj =
    rawMsg.personaId && typeof rawMsg.personaId === 'object'
      ? (rawMsg.personaId as Record<string, unknown>)
      : null;
  const senderPersonaObj =
    rawMsg.sender_persona && typeof rawMsg.sender_persona === 'object'
      ? (rawMsg.sender_persona as Record<string, unknown>)
      : null;
  const senderPersonaId = String(
    personaObj?._id ||
      personaObj?.id ||
      senderPersonaObj?._id ||
      senderPersonaObj?.id ||
      (typeof rawMsg.personaId === 'string' ? rawMsg.personaId : '') ||
      rawMsg.persona_id ||
      rawMsg.senderPersonaId ||
      rawMsg.sender_persona_id ||
      ''
  ).trim();

  const metadata =
    rawMsg.metadata && typeof rawMsg.metadata === 'object'
      ? (rawMsg.metadata as Record<string, unknown>)
      : {};
  const isAiReply = Boolean(
    metadata.isAiReply ||
      rawMsg.aiPersonaId ||
      rawMsg.ai_persona_id ||
      personaObj?.isAi ||
      personaObj?.category === 'ai'
  );

  return {
    msgId,
    senderUserId,
    senderPersonaId,
    isAiReply,
  };
}

export function isSelfAuthoredMessage(input: SelfAuthoredCheckInput): boolean {
  if (input.fromSelfEvent) return true;
  const { msgId, senderUserId, senderPersonaId, isAiReply } = extractSenderIdentifiers(input.rawMsg);
  if (msgId && input.selfSentMessageIds?.has(msgId)) {
    return true;
  }

  // AI 回复消息行在数据库中通常携带触发者的 user_id，不应仅因 user_id 匹配就把别人/后台的 AI 回复误判为“本人发言”
  if (isAiReply) {
    return false;
  }

  const currentUid = input.currentUserId ? String(input.currentUserId).trim() : '';
  if (currentUid && senderUserId && senderUserId === currentUid) {
    return true;
  }

  const activePid = input.activePersonaId ? String(input.activePersonaId).trim() : '';
  if (activePid && senderPersonaId && senderPersonaId === activePid) {
    return true;
  }

  if (senderPersonaId && input.myPersonaIds) {
    for (const ownPid of input.myPersonaIds) {
      if (String(ownPid).trim() === senderPersonaId) {
        return true;
      }
    }
  }

  return false;
}

export interface GroupChatSelfCheckInput {
  rawMsg: Record<string, unknown> | null | undefined;
  currentUserId?: string | null;
  selectedPersonaId?: string | null;
  myPersonaIds?: Iterable<string> | null;
}

/**
 * 群聊/私聊气泡归属判定（“本账号名下所有角色与本人发言均靠右”，严格排除 AI 代演回复）。
 */
export function isGroupChatMessageSelf(input: GroupChatSelfCheckInput): boolean {
  const { senderUserId, senderPersonaId, isAiReply } = extractSenderIdentifiers(input.rawMsg);
  if (isAiReply) {
    return false;
  }

  const selectedPid = input.selectedPersonaId ? String(input.selectedPersonaId).trim() : '';
  if (selectedPid && senderPersonaId && senderPersonaId === selectedPid) {
    return true;
  }

  if (senderPersonaId && input.myPersonaIds) {
    for (const ownPid of input.myPersonaIds) {
      if (String(ownPid).trim() === senderPersonaId) {
        return true;
      }
    }
  }

  const currentUid = input.currentUserId ? String(input.currentUserId).trim() : '';
  if (currentUid && senderUserId && senderUserId === currentUid) {
    return true;
  }

  return false;
}

/**
 * 仅依据可见性判断应用是否处于后台：
 * 绝不使用 `!document.hasFocus()`，防止 Android WebView 收起键盘、弹出 Toast 或点击输入框外区域时失焦误触发提示音。
 */
export function isPageVisiblyBackground(
  doc?: { hidden?: boolean; visibilityState?: string } | null
): boolean {
  if (!doc) return false;
  return Boolean(doc.hidden || (doc.visibilityState !== undefined && doc.visibilityState !== 'visible'));
}

export function shouldTriggerIncomingMessageAlert(input: IncomingAlertDecisionInput): boolean {
  if (!input.isNewMessageId || input.isSelf) return false;
  return input.isPageBackground || !input.isViewingConversation;
}

export const DEFAULT_NOTIFICATION_ICON_PATH = 'icons/icon-192.png';
export const DEFAULT_NOTIFICATION_BADGE_PATH = 'icons/badge-96x96.png';

export function sanitizeNotificationText(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  return lower === 'null' || lower === 'undefined' ? fallback : trimmed;
}

const NOTIFICATION_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeNotificationSender(raw: unknown, fallback: string): string {
  const cleaned = sanitizeNotificationText(raw, fallback);
  if (NOTIFICATION_EMAIL_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export function resolveAppAssetUrl(relativePath: string, baseUrl?: string): string {
  const rawBase =
    baseUrl !== undefined
      ? baseUrl
      : typeof import.meta !== 'undefined' &&
        (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL
      ? String((import.meta as { env?: { BASE_URL?: string } }).env.BASE_URL)
      : '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const cleanRelative = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanRelative}`;
}

export function getDefaultNotificationIconUrl(baseUrl?: string): string {
  return resolveAppAssetUrl(DEFAULT_NOTIFICATION_ICON_PATH, baseUrl);
}

export function getDefaultNotificationBadgeUrl(baseUrl?: string): string {
  return resolveAppAssetUrl(DEFAULT_NOTIFICATION_BADGE_PATH, baseUrl);
}

export function buildRoomNotificationPayload(params: RoomNotificationInput): RoomNotificationPayload {
  const cleanRoomId = String(params.roomId || '').trim();
  const title = sanitizeNotificationText(params.roomName, '万物阁群聊');
  const sender = sanitizeNotificationSender(params.senderName, '旅人');
  const content = sanitizeNotificationText(params.content, '发来了一条新消息');
  const isFullPatSentence = Boolean(params.isPat && content && content !== '[拍了拍]');
  const body = isFullPatSentence ? content : params.isPat ? `${sender} ${content}` : `${sender}: ${content}`;
  const url = cleanRoomId ? `/chat/${cleanRoomId}` : '/chat';
  const tag = cleanRoomId ? `room-${cleanRoomId}` : 'room-chat';
  const idSeed = params.messageId ? `msg-${params.messageId}` : `${tag}-${Date.now()}-${Math.random()}`;
  const avatar = sanitizeNotificationText(params.avatar);

  return {
    title,
    body,
    url,
    tag,
    group: tag,
    icon: avatar || getDefaultNotificationIconUrl(),
    badge: getDefaultNotificationBadgeUrl(),
    id: computeSafeNotificationId(idSeed),
  };
}

export function buildDirectMessageNotificationPayload(
  params: DirectMessageNotificationInput
): RoomNotificationPayload {
  const cleanSenderPid = String(params.senderPersonaId || '').trim();
  const sender = sanitizeNotificationSender(params.senderName, '好友');
  const content = sanitizeNotificationText(params.content, '发来了一条私聊消息');
  const url = cleanSenderPid ? `/private-chat/${cleanSenderPid}` : '/chat';
  const tag = cleanSenderPid ? `dm-${cleanSenderPid}` : 'dm-chat';
  const idSeed = params.messageId ? `dm-${params.messageId}` : `${tag}-${Date.now()}-${Math.random()}`;
  const avatar = sanitizeNotificationText(params.avatar);

  return {
    title: `${sender}（私聊）`,
    body: content,
    url,
    tag,
    group: tag,
    icon: avatar || getDefaultNotificationIconUrl(),
    badge: getDefaultNotificationBadgeUrl(),
    id: computeSafeNotificationId(idSeed),
  };
}

export function sanitizeNotificationPath(rawUrl?: unknown, fallback = '/chat'): string {
  if (typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export function appendMailboxParamToPath(rawPath: string): string {
  const safePath = sanitizeNotificationPath(rawPath, '/chat');
  const hashIdx = safePath.indexOf('#');
  const withoutHash = hashIdx >= 0 ? safePath.slice(0, hashIdx) : safePath;
  const hashPart = hashIdx >= 0 ? safePath.slice(hashIdx) : '';
  const queryIdx = withoutHash.indexOf('?');
  const pathPart = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const queryPart = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : '';
  const params = new URLSearchParams(queryPart);
  if (params.get('mailbox') !== '1') {
    params.set('mailbox', '1');
  }
  const nextQuery = params.toString();
  return `${pathPart}${nextQuery ? `?${nextQuery}` : ''}${hashPart}`;
}

export function parseNotificationNavigation(
  extraOrData: unknown,
  fallbackUrl = '/chat'
): NotificationNavigationTarget {
  if (!extraOrData || typeof extraOrData !== 'object') {
    return { url: fallbackUrl, openMailbox: false };
  }
  const record = extraOrData as Record<string, unknown>;
  const rawRoomId = typeof record.roomId === 'string' ? record.roomId.trim() : '';
  const candidateUrl =
    typeof record.url === 'string' && record.url.trim()
      ? record.url
      : rawRoomId
      ? `/chat/${rawRoomId}`
      : fallbackUrl;

  const openMailbox = Boolean(record.openMailbox);
  const cleanUrl = sanitizeNotificationPath(candidateUrl, fallbackUrl);
  return {
    url: openMailbox ? appendMailboxParamToPath(cleanUrl) : cleanUrl,
    openMailbox,
  };
}

