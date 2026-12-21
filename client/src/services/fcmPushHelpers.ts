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
