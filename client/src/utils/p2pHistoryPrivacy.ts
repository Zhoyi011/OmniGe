// client/src/utils/p2pHistoryPrivacy.ts
// 群历史匿名补位纯逻辑：字段脱敏、单账号单次防重发、匿名节点标识与单包体积安全裁剪

export const MAX_BACKFILL_PACKET_MESSAGES = 120;
export const MAX_BACKFILL_PACKET_BYTES = 96 * 1024;
export const MAX_STORED_SENT_EVENTS = 200;

export interface AnonymousWireMessage {
  id: string;
  content: string;
  senderName: string;
  speakMode?: 'character' | 'self';
  createdAt: string;
  emojiUrl?: string;
  audioUrl?: string;
  audioDuration?: number;
  mediaUrls?: string[];
  isAction?: boolean;
  isPat?: boolean;
  isEmoji?: boolean;
  isAudio?: boolean;
  isRecalled?: boolean;
}

export interface AnonymousBackfillPacket {
  v: 2;
  eventId: string;
  packetId: string;
  totalMessages: number;
  messages: AnonymousWireMessage[];
}

export const FORBIDDEN_ANON_WIRE_KEYS = [
  'userId',
  'personaId',
  'senderAvatar',
  'fromUserId',
  'fromName',
  'requesterUserId',
  'requesterName',
  'targetUserId',
  'peerUserId',
  'peerName',
  'exportedBy',
  'deviceId',
  'userAgent',
  'senderCategory',
  'senderRoleMode',
  'senderAiOrigin',
  'senderInstanceNumber',
  'senderSameNameNumber',
  'metadata',
  'moderationStatus',
  'moderationMeta',
] as const;

export function hashOpaqueId(input: string): string {
  // FNV-1a 64-bit split into two 32-bit hashes for deterministic, non-reversible local dedup tokens
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}

export function createAnonymousToken(prefix: string): string {
  const randomBytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = '';
  for (let i = 0; i < randomBytes.length; i += 1) {
    hex += randomBytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

export function createAnonymousNodeId(): string {
  return createAnonymousToken('anon');
}

export function buildOpaqueJoinEventId(roomId: string, membershipEventSeed: string): string {
  return `evt_${hashOpaqueId(`${roomId}::${membershipEventSeed}`)}`;
}

export function toDayOnlyIso(iso: string | null | undefined): string | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isValidUrlScheme(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || hasControlChars(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeMediaUrls(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const next: string[] = [];
  for (const item of raw) {
    if (isValidUrlScheme(item)) {
      next.push(item.trim());
    }
    if (next.length >= 8) break;
  }
  return next.length > 0 ? next : undefined;
}

/**
 * 严格白名单脱敏：仅保留历史消息展示与按 ID 去重必需字段。
 * 彻底移除 userId、personaId、senderAvatar、实例编号、设备/账号信息等可反查原主的字段。
 */
export function sanitizeMessageForAnonymousWire(
  raw: Record<string, unknown> | null | undefined
): AnonymousWireMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || id.startsWith('temp_')) return null;

  const createdAtRaw = typeof raw.createdAt === 'string' ? raw.createdAt.trim() : '';
  const createdAtParsed = createdAtRaw ? Date.parse(createdAtRaw) : Number.NaN;
  const createdAt = Number.isFinite(createdAtParsed)
    ? new Date(createdAtParsed).toISOString()
    : new Date().toISOString();
  const senderNameRaw = typeof raw.senderName === 'string' ? raw.senderName.trim() : '';

  const sanitized: AnonymousWireMessage = {
    id,
    content: typeof raw.content === 'string' ? raw.content : '',
    senderName: senderNameRaw || '旅人',
    createdAt,
  };

  if (raw.speakMode === 'self' || raw.speakMode === 'character') {
    sanitized.speakMode = raw.speakMode;
  }
  if (isValidUrlScheme(raw.emojiUrl)) {
    sanitized.emojiUrl = raw.emojiUrl.trim();
  }
  if (isValidUrlScheme(raw.audioUrl)) {
    sanitized.audioUrl = raw.audioUrl.trim();
  }
  if (typeof raw.audioDuration === 'number' && Number.isFinite(raw.audioDuration) && raw.audioDuration > 0) {
    sanitized.audioDuration = raw.audioDuration;
  }
  const isRestrictedMedia =
    Boolean(raw.isRecalled) ||
    raw.moderationStatus === 'blocked' ||
    raw.moderationStatus === 'warning';
  const mediaUrls = isRestrictedMedia ? undefined : sanitizeMediaUrls(raw.mediaUrls);
  if (mediaUrls) {
    sanitized.mediaUrls = mediaUrls;
  }
  if (raw.isAction) sanitized.isAction = true;
  if (raw.isPat) sanitized.isPat = true;
  if (raw.isEmoji) sanitized.isEmoji = true;
  if (raw.isAudio) sanitized.isAudio = true;
  if (raw.isRecalled) sanitized.isRecalled = true;

  return sanitized;
}

function estimateUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

/**
 * 将本地归档消息打包为单条匿名补位消息（严格限制条数与字节上限，避免拆多条刷屏或暴露时序）。
 * 优先保留最新历史片段，保证新角色入群能迅速补齐上下文。
 */
export function buildAnonymousBackfillPacket(
  rawMessages: Array<Record<string, unknown>>,
  eventId: string,
  options?: {
    maxMessages?: number;
    maxBytes?: number;
  }
): AnonymousBackfillPacket | null {
  if (!eventId || !Array.isArray(rawMessages) || rawMessages.length === 0) return null;

  const maxMessages = Math.max(1, options?.maxMessages ?? MAX_BACKFILL_PACKET_MESSAGES);
  const maxBytes = Math.max(2048, options?.maxBytes ?? MAX_BACKFILL_PACKET_BYTES);

  const sanitizedList: AnonymousWireMessage[] = [];
  const seenIds = new Set<string>();
  for (let i = rawMessages.length - 1; i >= 0 && sanitizedList.length < maxMessages; i -= 1) {
    const clean = sanitizeMessageForAnonymousWire(rawMessages[i]);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    sanitizedList.push(clean);
  }

  if (sanitizedList.length === 0) return null;

  // 按时间正序装包，同时严格受 maxBytes 限制
  const selected: AnonymousWireMessage[] = [];
  let currentBytes = 128; // envelope overhead
  for (const msg of sanitizedList) {
    const msgBytes = estimateUtf8Bytes(JSON.stringify(msg)) + 2;
    if (selected.length > 0 && currentBytes + msgBytes > maxBytes) {
      break;
    }
    if (selected.length === 0 && msgBytes > maxBytes) {
      // 单条超长消息截断保护，避免整包被拒绝
      continue;
    }
    selected.push(msg);
    currentBytes += msgBytes;
  }

  if (selected.length === 0) return null;
  selected.reverse();

  return {
    v: 2,
    eventId,
    packetId: createAnonymousToken('pkt'),
    totalMessages: selected.length,
    messages: selected,
  };
}

export function validateIncomingBackfillPacket(
  payload: unknown,
  options?: { maxMessages?: number; maxBytes?: number }
): AnonymousBackfillPacket | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const eventId = typeof obj.eventId === 'string' ? obj.eventId.trim() : '';
  const packetId = typeof obj.packetId === 'string' ? obj.packetId.trim() : '';
  if (!eventId || !packetId || !Array.isArray(obj.messages)) return null;

  const maxMessages = Math.max(1, options?.maxMessages ?? MAX_BACKFILL_PACKET_MESSAGES);
  const maxBytes = Math.max(2048, options?.maxBytes ?? MAX_BACKFILL_PACKET_BYTES);
  const messages: AnonymousWireMessage[] = [];
  const seenIds = new Set<string>();
  let currentBytes = 128;

  for (const item of obj.messages) {
    if (messages.length >= maxMessages) break;
    if (!item || typeof item !== 'object') continue;
    const clean = sanitizeMessageForAnonymousWire(item as Record<string, unknown>);
    if (!clean || seenIds.has(clean.id)) continue;
    const msgBytes = estimateUtf8Bytes(JSON.stringify(clean)) + 2;
    if (currentBytes + msgBytes > maxBytes) {
      if (messages.length === 0) continue;
      break;
    }
    seenIds.add(clean.id);
    messages.push(clean);
    currentBytes += msgBytes;
  }

  if (messages.length === 0) return null;
  return {
    v: 2,
    eventId,
    packetId,
    totalMessages: messages.length,
    messages,
  };
}

/**
 * 构建单账号单次防重发键（仅在发送方本地使用，绝不随网络传输）。
 * 同一账号即使在群内拥有多个角色或打开多个标签页，针对同一次入群事件也只发一条补位消息。
 */
export function buildLocalAccountEventKey(
  roomId: string,
  eventId: string,
  accountDedupKey?: string
): string {
  const acctHash = accountDedupKey ? hashOpaqueId(accountDedupKey) : 'local';
  return `${hashOpaqueId(roomId)}:${eventId}:${acctHash}`;
}

export function buildAnonymousFallbackPersonaId(senderName: string): string {
  return `archived-anon-${hashOpaqueId(senderName || '旅人')}`;
}
