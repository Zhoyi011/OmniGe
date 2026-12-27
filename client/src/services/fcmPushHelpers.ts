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
    msgType === 'friend_accepted' ||
    msgType === 'persona_review' ||
    msgType === 'persona_approved' ||
    msgType === 'persona_rejected' ||
    msgType === 'persona_appeal' ||
    msgType === 'moderation_warning' ||
    msgType === 'room_join_rejected' ||
    msgType === 'report' ||
    msgType === 'system';

  let candidateUrl = fallbackUrl;
  if (explicitUrl) {
    candidateUrl = explicitUrl;
  } else if (musicRoomId) {
    candidateUrl = `/music-pavilion/${encodeURIComponent(musicRoomId)}`;
  } else if (voiceRoomId) {
    candidateUrl = `/voice-room/${encodeURIComponent(voiceRoomId)}`;
  } else if (msgType === 'room_join_request' && roomId) {
    candidateUrl = `/room/${encodeURIComponent(roomId)}/pending`;
  } else if (dmPersonaId && (msgType.includes('dm') || msgType.includes('private') || (!roomId && !openMailbox))) {
    candidateUrl = `/private-chat/${encodeURIComponent(dmPersonaId)}`;
  } else if (roomId && !openMailbox) {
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
  /** 仅用于在客户端本地拦截与账号用户名/邮箱完全一致的展示名，绝不会随请求发送。 */
  blockedAccountNames?: Array<string | null | undefined>;
}

const PUSH_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailLikePushLabel(value: string): boolean {
  return PUSH_EMAIL_PATTERN.test(value.trim());
}

export function sanitizePushText(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  return lower === 'null' || lower === 'undefined' ? fallback : trimmed;
}

/**
 * 清洗推送展示名：剔除 null/undefined、邮箱地址及与账号名/用户名完全一致的敏感值。
 */
export function sanitizePushSenderName(
  raw: unknown,
  fallback: string,
  blockedAccountNames?: Array<string | null | undefined>
): string {
  const cleaned = sanitizePushText(raw);
  if (!cleaned) return fallback;
  if (isEmailLikePushLabel(cleaned)) return fallback;
  if (Array.isArray(blockedAccountNames) && blockedAccountNames.length > 0) {
    const normalized = cleaned.toLowerCase();
    for (const candidate of blockedAccountNames) {
      const blocked = sanitizePushText(candidate).toLowerCase();
      if (blocked && normalized === blocked) {
        return fallback;
      }
    }
  }
  return cleaned;
}

export interface SafeRoomPushSenderNameInput {
  isAiReply?: boolean;
  aiPersonaName?: string | null;
  personaName?: string | null;
  personaDisplayName?: string | null;
  formattedPersonaName?: string | null;
  blockedAccountNames?: Array<string | null | undefined>;
  fallback?: string;
}

/**
 * 解析群聊推送发送者展示名：
 * 严格仅使用角色名/AI 名，绝不回退到账号 username、user_metadata.display_name 或 profiles.username。
 */
export function resolveSafeRoomPushSenderName(
  input: SafeRoomPushSenderNameInput
): string {
  const safeFallback = sanitizePushText(input.fallback, input.isAiReply ? 'AI 伙伴' : '群成员') || (input.isAiReply ? 'AI 伙伴' : '群成员');
  const candidates = input.isAiReply
    ? [
        input.aiPersonaName,
        input.personaDisplayName,
        input.personaName,
        input.formattedPersonaName,
      ]
    : [
        input.formattedPersonaName,
        input.personaDisplayName,
        input.personaName,
      ];

  for (const candidate of candidates) {
    const cleaned = sanitizePushSenderName(candidate, '', input.blockedAccountNames);
    if (cleaned) {
      return cleaned.slice(0, 48);
    }
  }
  return safeFallback;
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

  const rawSender = sanitizePushSenderName(
    input.senderName,
    '',
    input.blockedAccountNames
  ).slice(0, 48);
  const senderLabel = rawSender || '群成员';
  const cleanContent = sanitizePushText(input.content);
  const msgType = sanitizePushText(input.messageType, input.isPat ? 'pat' : 'text').toLowerCase() || (input.isPat ? 'pat' : 'text');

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

  const isFullPatSentence = Boolean(input.isPat && preview && preview !== '[拍了拍]');
  let composedBody = preview;
  if (isFullPatSentence) {
    composedBody = preview;
  } else if (input.isPat) {
    composedBody = rawSender ? `${senderLabel} ${preview}` : preview;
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
      messageType: input.isPat ? 'pat' : msgType || 'text',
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

export interface GenericFcmPushRequestBody {
  targetUserIds: string[];
  title: string;
  body: string;
  senderName: string;
  type: string;
  url: string;
  tag: string;
  openMailbox?: boolean;
  roomId?: string;
  senderPersonaId?: string;
  targetPersonaId?: string;
  messageId?: string;
  data?: Record<string, string>;
}

/**
 * 构造角色私聊（DM）FCM 离线推送请求体。
 */
export function buildDmPushRequestBody(input: {
  targetUserId: string;
  senderPersonaId: string;
  targetPersonaId?: string | null;
  senderName?: string | null;
  messageId?: string | null;
  content?: string | null;
  isAction?: boolean;
  isAudio?: boolean;
  audioDuration?: number | null;
  isEmoji?: boolean;
}): GenericFcmPushRequestBody {
  const senderLabel = sanitizePushSenderName(input.senderName, '好友角色').slice(0, 48) || '好友角色';
  const cleanContent = sanitizePushText(input.content);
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
  } else if (!preview) {
    preview = '发来一条私聊消息';
  }

  const body = (input.isAction ? `${senderLabel} ${preview}` : preview).slice(0, 400);
  const cleanSenderId = input.senderPersonaId.trim();
  const cleanTargetPersonaId = isValidPushUuid(input.targetPersonaId)
    ? input.targetPersonaId.trim()
    : undefined;
  const cleanMessageId =
    typeof input.messageId === 'string' && input.messageId.trim()
      ? input.messageId.trim().slice(0, 128)
      : undefined;

  return {
    targetUserIds: [input.targetUserId.trim()],
    title: `${senderLabel} 发来私聊消息`.slice(0, 120),
    body,
    senderName: senderLabel,
    type: 'dm',
    url: `/private-chat/${encodeURIComponent(cleanSenderId)}`,
    tag: `dm-${cleanSenderId}`,
    openMailbox: false,
    senderPersonaId: cleanSenderId,
    ...(cleanTargetPersonaId ? { targetPersonaId: cleanTargetPersonaId } : {}),
    ...(cleanMessageId ? { messageId: cleanMessageId } : {}),
    data: {
      senderName: senderLabel,
      senderPersonaId: cleanSenderId,
      ...(cleanTargetPersonaId ? { targetPersonaId: cleanTargetPersonaId } : {}),
    },
  };
}

/**
 * 构造好友申请 / 好友通过 FCM 推送请求体。
 */
export function buildFriendEventPushRequestBody(input: {
  event: 'friend_request' | 'friend_accepted';
  targetUserId: string;
  senderPersonaId: string;
  targetPersonaId: string;
  senderName?: string | null;
  targetPersonaName?: string | null;
  requestMessage?: string | null;
  friendshipId?: string | null;
}): GenericFcmPushRequestBody {
  const fromName = sanitizePushSenderName(input.senderName, '旅人').slice(0, 40) || '旅人';
  const toName = sanitizePushSenderName(input.targetPersonaName, '你的角色').slice(0, 40) || '你的角色';
  const cleanNote = sanitizePushText(input.requestMessage).slice(0, 160);
  const isRequest = input.event === 'friend_request';

  const title = isRequest ? '收到新的好友申请' : '好友申请已通过';
  const body = isRequest
    ? `【${fromName}】申请添加【${toName}】为好友${cleanNote ? `：${cleanNote}` : ''}`.slice(0, 400)
    : `【${fromName}】已同意【${toName}】的好友申请，快去私聊打个招呼吧 ✨`.slice(0, 400);

  return {
    targetUserIds: [input.targetUserId.trim()],
    title,
    body,
    senderName: fromName,
    type: input.event,
    url: '/chat?mailbox=1',
    tag: `friend-${input.friendshipId || input.senderPersonaId}`,
    openMailbox: true,
    senderPersonaId: input.senderPersonaId.trim(),
    targetPersonaId: input.targetPersonaId.trim(),
    ...(input.friendshipId ? { messageId: input.friendshipId.trim().slice(0, 128) } : {}),
    data: {
      event: input.event,
      senderName: fromName,
    },
  };
}

/**
 * 构造角色审核 / 角色申诉审核结果 FCM 推送请求体。
 */
export function buildPersonaReviewPushRequestBody(input: {
  event: 'persona_approved' | 'persona_rejected' | 'persona_appeal';
  targetUserId: string;
  personaId?: string | null;
  personaName?: string | null;
  decision?: 'approved' | 'rejected';
  comment?: string | null;
  referenceId?: string | null;
}): GenericFcmPushRequestBody {
  const name = sanitizePushText(input.personaName, '角色').slice(0, 48) || '角色';
  const cleanComment = sanitizePushText(input.comment).slice(0, 200);
  const isAppeal = input.event === 'persona_appeal';
  const approved = isAppeal ? input.decision === 'approved' : input.event === 'persona_approved';

  const title = isAppeal
    ? approved
      ? '角色申诉已通过'
      : '角色申诉未通过'
    : approved
      ? '角色审核已通过'
      : '角色审核未通过';
  const body = isAppeal
    ? `你对角色「${name}」提交的申诉${approved ? '已通过审核，资料已同步。' : '暂未通过审核。'}${cleanComment ? ` 备注：${cleanComment}` : ''}`.slice(0, 400)
    : `你提交的角色「${name}」${approved ? '已通过审核，现可切换出场。' : '暂未通过审核。'}${cleanComment ? ` ${approved ? '审核备注' : '原因'}：${cleanComment}` : ''}`.slice(0, 400);

  return {
    targetUserIds: [input.targetUserId.trim()],
    title,
    body,
    senderName: '万物阁审核台',
    type: input.event,
    url: '/chat?mailbox=1',
    tag: `persona-review-${input.referenceId || input.personaId || 'notice'}`,
    openMailbox: true,
    ...(isValidPushUuid(input.personaId) ? { targetPersonaId: input.personaId.trim() } : {}),
    ...(input.referenceId ? { messageId: input.referenceId.trim().slice(0, 128) } : {}),
  };
}

/**
 * 构造系统公告/广播通知 FCM 推送请求体（单批 <= 20 目标用户）。
 */
export function buildSystemNotificationPushRequestBody(input: {
  targetUserIds: string[];
  title: string;
  content: string;
  tag?: string;
}): GenericFcmPushRequestBody {
  const cleanTitle = sanitizePushText(input.title, '万物阁系统通知').slice(0, 120) || '万物阁系统通知';
  const cleanContent = sanitizePushText(input.content, '点击查看最新系统通知').slice(0, 400) || '点击查看最新系统通知';

  return {
    targetUserIds: input.targetUserIds,
    title: cleanTitle,
    body: cleanContent,
    senderName: '万物阁系统通知',
    type: 'system',
    url: '/chat?mailbox=1',
    tag: (input.tag || `system-${Date.now().toString(36)}`).slice(0, 120),
    openMailbox: true,
  };
}

/**
 * 构造群入群申请与审批结果 FCM 推送请求体。
 */
export function buildRoomJoinPushRequestBody(input: {
  event: 'room_join_request' | 'room_join_approved' | 'room_join_rejected';
  targetUserIds: string[];
  roomId: string;
  roomName?: string | null;
  applicantName?: string | null;
  isAi?: boolean;
  applicationMessage?: string | null;
}): GenericFcmPushRequestBody {
  const cleanRoomId = input.roomId.trim();
  const roomLabel = sanitizePushText(input.roomName, '万物阁群聊').slice(0, 60) || '万物阁群聊';
  const actorLabel = sanitizePushSenderName(input.applicantName, input.isAi ? 'AI 角色' : '新角色').slice(0, 48);
  const note = sanitizePushText(input.applicationMessage).slice(0, 160);

  if (input.event === 'room_join_request') {
    return {
      targetUserIds: input.targetUserIds,
      title: `「${roomLabel}」收到新入群申请`.slice(0, 120),
      body: `${actorLabel} 申请${input.isAi ? '作为 AI 成员' : ''}加入群聊${note ? `：${note}` : ''}`.slice(0, 400),
      senderName: actorLabel,
      type: 'room_join_request',
      roomId: cleanRoomId,
      url: `/room/${encodeURIComponent(cleanRoomId)}/pending`,
      tag: `room-join-${cleanRoomId}`,
      openMailbox: false,
      data: {
        isAi: input.isAi ? '1' : '0',
      },
    };
  }

  const approved = input.event === 'room_join_approved';
  return {
    targetUserIds: input.targetUserIds,
    title: approved ? `入群申请已通过` : `入群申请未通过`,
    body: approved
      ? `「${actorLabel}」已获批加入群聊「${roomLabel}」，点击进入聊天。`.slice(0, 400)
      : `「${actorLabel}」加入群聊「${roomLabel}」的申请已被拒绝。`.slice(0, 400),
    senderName: roomLabel,
    type: input.event,
    roomId: cleanRoomId,
    url: approved ? `/chat/${encodeURIComponent(cleanRoomId)}` : '/chat?mailbox=1',
    tag: `room-join-result-${cleanRoomId}`,
    openMailbox: !approved,
    data: {
      isAi: input.isAi ? '1' : '0',
    },
  };
}



