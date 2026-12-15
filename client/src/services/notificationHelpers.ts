// client/src/services/notificationHelpers.ts
// 纯函数通知格式、权限映射与点击跳转解析工具（可独立进行 Node 单元测试）

export type NormalizedNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface RoomNotificationInput {
  roomId: string;
  roomName?: string;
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
  id: number;
}

export interface NotificationNavigationTarget {
  url: string;
  openMailbox: boolean;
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

export function buildRoomNotificationPayload(params: RoomNotificationInput): RoomNotificationPayload {
  const cleanRoomId = String(params.roomId || '').trim();
  const title = (params.roomName || '').trim() || '万物阁群聊';
  const sender = (params.senderName || '').trim() || '旅人';
  const content = (params.content || '').trim() || '发来了一条新消息';
  const body = `${sender}: ${content}`;
  const url = cleanRoomId ? `/chat/${cleanRoomId}` : '/chat';
  const tag = cleanRoomId ? `room-${cleanRoomId}` : 'room-chat';
  const idSeed = params.messageId ? `msg-${params.messageId}` : `${tag}-${Date.now()}-${Math.random()}`;

  return {
    title,
    body,
    url,
    tag,
    group: tag,
    icon: (params.avatar || '').trim() || '/pwa-192x192.png',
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

  return {
    url: sanitizeNotificationPath(candidateUrl, fallbackUrl),
    openMailbox: Boolean(record.openMailbox),
  };
}
