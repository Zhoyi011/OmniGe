// client/src/services/fcmPushHelpers.ts
// 纯函数工具：FCM 推送路由解析、消息去重、前台静默抑制、Token/设备 ID 校验与 Android 原生环境判定

import {
  appendMailboxParamToPath,
  sanitizeNotificationPath,
  type NotificationNavigationTarget,
} from './notificationHelpers.ts';

export const FCM_LAST_TOKEN_STORAGE_KEY = 'omnige_fcm_last_token_v1';
export const FCM_DEVICE_ID_STORAGE_KEY = 'omnige_push_device_id_v1';
export const FCM_DEFAULT_CHANNEL_ID = 'omnige_chat_channel_v2';

export interface CapacitorPlatformProbe {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

/**
 * 严格判定是否处于 Capacitor Android 原生环境：
 * Web / PWA / Tauri / iOS 一律返回 false，确保非 Android 端零副作用。
 */
export function isAndroidCapacitorPlatform(
  cap: CapacitorPlatformProbe | null | undefined,
  userAgent = ''
): boolean {
  if (!cap || typeof cap !== 'object') return false;
  let isNative = false;
  try {
    if (typeof cap.isNativePlatform === 'function') {
      isNative = Boolean(cap.isNativePlatform());
    }
  } catch {
    return false;
  }
  if (!isNative) return false;

  try {
    if (typeof cap.getPlatform === 'function') {
      const platform = String(cap.getPlatform() || '').trim().toLowerCase();
      if (platform) {
        return platform === 'android';
      }
    }
  } catch {
    // fall through to UA fallback
  }

  return /android/i.test(userAgent);
}

export function normalizeFcmToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096) return null;
  if (/\s/.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeDeviceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[^\w.:-]/g, '');
  return cleaned.slice(0, 200);
}

/**
 * 解析 FCM data 字段中的目标路由，严格净化防开放重定向，
 * 支持群聊、私聊、星海语音房、乐音阁、收件箱与直接站内 url。
 */
export function buildPushNavigationTarget(
  rawData: unknown,
  fallbackUrl = '/chat'
): NotificationNavigationTarget {
  if (!rawData || typeof rawData !== 'object') {
    return { url: fallbackUrl, openMailbox: false };
  }
  const data = rawData as Record<string, unknown>;
  const readStr = (key: string): string =>
    typeof data[key] === 'string' ? (data[key] as string).trim() : '';

  const explicitUrl = readStr('url') || readStr('route') || readStr('path');
  const roomId = readStr('roomId') || readStr('room_id');
  const dmPersonaId =
    readStr('targetPersonaId') ||
    readStr('senderPersonaId') ||
    readStr('sender_persona_id') ||
    readStr('peerPersonaId') ||
    readStr('peer_persona_id');
  const voiceRoomId = readStr('voiceRoomId') || readStr('voice_room_id');
  const musicRoomId =
    readStr('musicPavilionRoomId') ||
    readStr('music_pavilion_room_id') ||
    readStr('musicRoomId');
  const msgType = readStr('type').toLowerCase();

  const openMailbox =
    data.openMailbox === true ||
    data.openMailbox === '1' ||
    data.openMailbox === 'true' ||
    data.open_mailbox === '1' ||
    data.open_mailbox === 'true' ||
    msgType === 'friend_request' ||
    msgType === 'persona_review' ||
    msgType === 'persona_approved' ||
    msgType === 'persona_rejected' ||
    msgType === 'report' ||
    msgType === 'system';

  let candidateUrl = fallbackUrl;
  if (explicitUrl) {
    candidateUrl = explicitUrl;
  } else if (musicRoomId) {
    candidateUrl = `/music-pavilion/${encodeURIComponent(musicRoomId)}`;
  } else if (voiceRoomId) {
    candidateUrl = `/voice-room/${encodeURIComponent(voiceRoomId)}`;
  } else if (dmPersonaId && (msgType.includes('dm') || msgType.includes('private') || !roomId)) {
    candidateUrl = `/private-chat/${encodeURIComponent(dmPersonaId)}`;
  } else if (roomId) {
    candidateUrl = `/chat/${encodeURIComponent(roomId)}`;
  }

  const safeUrl = sanitizeNotificationPath(candidateUrl, fallbackUrl);
  return {
    url: openMailbox ? appendMailboxParamToPath(safeUrl) : safeUrl,
    openMailbox,
  };
}

/**
 * 提取推送消息唯一去重键（优先 messageId，其次 tag / google.message_id / id）。
 */
export function extractPushDedupeKey(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as Record<string, unknown>;
  const data =
    rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : rec;

  const candidates = [
    data.messageId,
    data.message_id,
    data.notificationId,
    data.notification_id,
    data.tag,
    data['google.message_id'],
    rec.id,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return null;
}

/**
 * 滑动 TTL 去重器：防止同一条推送在短时间内重复弹出或重复触发前台刷新。
 */
export function createNotificationDeduplicator(
  ttlMs = 60_000,
  maxEntries = 300
): {
  shouldProcess: (key: string | null | undefined, now?: number) => boolean;
  clear: () => void;
} {
  const seen = new Map<string, number>();

  return {
    shouldProcess(key: string | null | undefined, now = Date.now()): boolean {
      const normalized = typeof key === 'string' ? key.trim() : '';
      if (!normalized) return true;

      for (const [k, at] of seen.entries()) {
        if (now - at >= ttlMs) {
          seen.delete(k);
        }
      }

      const prev = seen.get(normalized);
      if (prev !== undefined && now - prev < ttlMs) {
        return false;
      }

      if (seen.size >= maxEntries) {
        const oldestKey = seen.keys().next().value;
        if (oldestKey !== undefined) {
          seen.delete(oldestKey);
        }
      }

      seen.set(normalized, now);
      return true;
    },
    clear() {
      seen.clear();
    },
  };
}

export function shouldSuppressForegroundSystemNotification(params: {
  visibilityState?: string;
  hidden?: boolean;
}): boolean {
  if (params.hidden) return false;
  if (params.visibilityState === undefined) return false;
  return params.visibilityState === 'visible';
}

export const FCM_PUSH_MAX_TARGETS_PER_REQUEST = 20;

const PUSH_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidPushUuid(raw: unknown): raw is string {
  return typeof raw === 'string' && PUSH_UUID_REGEX.test(raw.trim());
}

export interface RoomMemberPushRow {
  user_id?: unknown;
  status?: unknown;
}

/**
 * 从群成员记录中提取需要接收 FCM 推送的目标用户 UUID 列表：
 * 1) 若记录携带 status 字段，仅保留 active 成员；
 * 2) 过滤无效 UUID 并自动去重（同一用户可能用多个角色入群）；
 * 3) 严格排除发送者自身。
 */
export function extractRoomPushTargetUserIds(
  memberRows: ReadonlyArray<RoomMemberPushRow> | null | undefined,
  senderUserId: string
): string[] {
  if (!Array.isArray(memberRows) || memberRows.length === 0) {
    return [];
  }
  const normalizedSender = isValidPushUuid(senderUserId)
    ? senderUserId.trim().toLowerCase()
    : '';
  const uniqueIds = new Set<string>();

  for (const row of memberRows) {
    if (!row || typeof row !== 'object') continue;
    if (row.status !== undefined && row.status !== null && String(row.status).trim() !== '') {
      if (String(row.status).trim().toLowerCase() !== 'active') {
        continue;
      }
    }
    const rawUserId = typeof row.user_id === 'string' ? row.user_id.trim() : '';
    if (!isValidPushUuid(rawUserId)) continue;
    if (normalizedSender && rawUserId.toLowerCase() === normalizedSender) continue;
    uniqueIds.add(rawUserId);
  }

  return Array.from(uniqueIds);
}

/**
 * send-fcm-push Edge Function 对非 service_role 调用方限制单次最多 20 个 targetUserIds，
 * 超出时按固定批大小切分，避免群人数 > 20 时触发 400 Too many targets。
 */
export function chunkPushTargetUserIds(
  userIds: readonly string[],
  maxBatchSize = FCM_PUSH_MAX_TARGETS_PER_REQUEST
): string[][] {
  const safeBatchSize =
    Number.isFinite(maxBatchSize) && maxBatchSize >= 1
      ? Math.floor(maxBatchSize)
      : FCM_PUSH_MAX_TARGETS_PER_REQUEST;

  const uniqueValid: string[] = [];
  const seen = new Set<string>();
  for (const id of userIds) {
    const clean = typeof id === 'string' ? id.trim() : '';
    if (!isValidPushUuid(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueValid.push(clean);
  }

  const batches: string[][] = [];
  for (let i = 0; i < uniqueValid.length; i += safeBatchSize) {
    batches.push(uniqueValid.slice(i, i + safeBatchSize));
  }
  return batches;
}

export interface RoomPushPayloadInput {
  targetUserIds: string[];
  roomId: string;
  roomName?: string | null;
  messageId?: string | null;
  senderPersonaId?: string | null;
  senderName?: string | null;
  content?: string | null;
  messageType?: string | null;
  isAction?: boolean;
  isAudio?: boolean;
  audioDuration?: number | null;
  isEmoji?: boolean;
  isPat?: boolean;
}

export function sanitizePushText(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  return lower === 'null' || lower === 'undefined' ? fallback : trimmed;
}

export interface RoomPushRequestBody {
  targetUserIds: string[];
  title: string;
  body: string;
  roomId: string;
  senderName: string;
  messageId?: string;
  senderPersonaId?: string;
  type: 'chat';
  url: string;
  tag: string;
  data: Record<string, string>;
}

/**
 * 构造符合 supabase/functions/send-fcm-push 协议的群聊离线推送请求体。
 */
export function buildRoomPushRequestBody(
  input: RoomPushPayloadInput
): RoomPushRequestBody {
  const cleanRoomId = input.roomId.trim();
  const title = sanitizePushText(input.roomName, '万物阁群聊').slice(0, 120) || '万物阁群聊';

  const rawSender = sanitizePushText(input.senderName).slice(0, 48);
  const senderLabel = rawSender || '群成员';
  const cleanContent = sanitizePushText(input.content);
  const msgType = sanitizePushText(input.messageType, 'text').toLowerCase() || 'text';

  let preview = cleanContent;
  if (input.isAudio) {
    const dur =
      typeof input.audioDuration === 'number' &&
      Number.isFinite(input.audioDuration) &&
      input.audioDuration > 0
        ? ` ${Math.round(input.audioDuration)}″`
        : '';
    preview = `[语音消息${dur}]`;
  } else if (input.isEmoji) {
    preview = '[表情包]';
  } else if (input.isPat) {
    preview = cleanContent || '[拍了拍]';
  } else if (msgType === 'image') {
    preview = cleanContent && !cleanContent.startsWith('http') ? `[图片] ${cleanContent}` : '[图片]';
  } else if (msgType === 'music_card' || msgType === 'music') {
    preview = '[音乐分享]';
  } else if (msgType === 'red_packet') {
    preview = '[红包消息]';
  } else if (!preview) {
    preview = '发来一条新消息';
  }

  let composedBody = preview;
  if (input.isPat && !rawSender) {
    composedBody = preview;
  } else if (input.isAction) {
    composedBody = `${senderLabel} ${preview}`;
  } else {
    composedBody = `${senderLabel}: ${preview}`;
  }

  const body = composedBody.slice(0, 400) || '点击查看新消息';
  const messageId =
    typeof input.messageId === 'string' && input.messageId.trim()
      ? input.messageId.trim().slice(0, 128)
      : undefined;
  const senderPersonaId = isValidPushUuid(input.senderPersonaId)
    ? input.senderPersonaId.trim()
    : undefined;

  return {
    targetUserIds: input.targetUserIds,
    title,
    body,
    roomId: cleanRoomId,
    senderName: senderLabel,
    ...(messageId ? { messageId } : {}),
    ...(senderPersonaId ? { senderPersonaId } : {}),
    type: 'chat',
    url: `/chat/${encodeURIComponent(cleanRoomId)}`,
    tag: `room-${cleanRoomId}`,
    data: {
      messageType: msgType || 'text',
      senderName: senderLabel,
    },
  };
}

/**
 * 解析上报 push_tokens.app_version 的版本号：
 * 优先取显式传入的 VITE_APP_VERSION，否则回退到 Vite 构建注入的 __APP_VERSION__，
 * 去掉前导 v 并限制 64 字符，确保不再上报空字符串。
 */
export function resolveFcmAppVersion(
  envVersion?: string | null,
  buildVersion?: string | null
): string {
  const candidates = [envVersion, buildVersion];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim().replace(/^v/i, '').trim();
    if (cleaned) {
      return cleaned.slice(0, 64);
    }
  }
  return '1.0.0';
}

/**
 * 判定 Token 上报失败是否值得做轻量退避重试：
 * 涵盖网络抖动/超时、鉴权会话尚未水合（42501 / PGRST301 / JWT）、限流与临时 5xx。
 */
export function isRetryablePushTokenUploadError(error: unknown): boolean {
  if (!error) return false;
  const errObj =
    typeof error === 'object' ? (error as { code?: unknown; status?: unknown; message?: unknown }) : null;
  const code = String(errObj?.code || '').trim().toUpperCase();
  const status = Number(errObj?.status ?? 0);
  const message =
    typeof errObj?.message === 'string'
      ? errObj.message.toLowerCase()
      : typeof error === 'string'
        ? error.toLowerCase()
        : '';

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    code === '57014' ||
    code === '53300' ||
    code === '08000' ||
    code === '08006'
  ) {
    return true;
  }
  if (status === 401 || status === 408 || status === 429 || (status >= 500 && status <= 599)) {
    return true;
  }
  return (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('abort') ||
    message.includes('jwt') ||
    message.includes('authentication required') ||
    message.includes('fetch error') ||
    message.includes('502') ||
    message.includes('503') ||
    message.includes('504')
  );
}

/**
 * 从 send-fcm-push 响应体提取脱敏的失败摘要文本，便于诊断日志留痕。
 */
export function extractPushFailureSummary(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const rec = data as Record<string, unknown>;
  const summary = rec.errorSummary;
  if (summary && typeof summary === 'object') {
    const s = summary as {
      totalFailed?: unknown;
      countsByCode?: unknown;
      sample?: unknown;
    };
    const parts: string[] = [];
    if (s.countsByCode && typeof s.countsByCode === 'object') {
      const entries = Object.entries(s.countsByCode as Record<string, unknown>)
        .filter(([, count]) => Number(count) > 0)
        .map(([code, count]) => `${code}:${Number(count)}`);
      if (entries.length > 0) {
        parts.push(entries.join(','));
      }
    }
    if (typeof s.sample === 'string' && s.sample.trim()) {
      parts.push(s.sample.trim().slice(0, 200));
    }
    if (parts.length > 0) {
      return parts.join(' | ').slice(0, 260);
    }
  }
  if (typeof rec.error === 'string' && rec.error.trim()) {
    return rec.error.trim().slice(0, 220);
  }
  return null;
}


