// client/src/utils/miniChatHelpers.ts
// 应用内迷你聊天悬浮窗（Mini Chat Dock）纯逻辑工具：路由显隐、会话聚合排序、脱敏名称、发送角色选择与 PiP 能力检测

import type { Room } from '../services/roomApi';
import type { DmLastMessageSummary, Friend } from '../services/friendApi';
import type { MusicItem } from '../services/musicApi';
import { formatPersonaNameWithNumber } from './personaNumber';
import { sanitizePushSenderName } from '../services/fcmPushHelpers';
import {
  isGiftMessage,
  isMusicMessage,
  isRedPacketMessage,
} from '../components/chat/chatHomeHelpers';
import { parseCodeBundleContent } from './codeSandboxHelpers';
import { applyRoomWordFilter } from './bannedWordFilter';

export type MiniMessageKind =
  | 'recalled'
  | 'system'
  | 'pat'
  | 'action'
  | 'emoji'
  | 'gift'
  | 'redpacket'
  | 'code_bundle'
  | 'music'
  | 'image'
  | 'audio'
  | 'text';

export type MiniChatTarget =
  | {
      type: 'room';
      roomId: string;
    }
  | {
      type: 'dm';
      peerPersonaId: string;
      myPersonaId?: string;
    };

export interface MiniConversationItem {
  key: string;
  target: MiniChatTarget;
  type: 'room' | 'dm';
  title: string;
  avatar?: string;
  preview: string;
  senderPrefix?: string;
  timestampMs: number;
  updatedAt?: string;
  unreadCount: number;
  hasUnreadMention?: boolean;
  memberCount?: number;
  subtitle?: string;
}

export interface MiniRoomSenderIdentity {
  speakMode: 'character' | 'self';
  personaId: string | null;
  label: string;
}

export interface DocumentPipSupportResult {
  supported: boolean;
  reason?: 'no_window' | 'unsupported_browser';
}

const HIDDEN_EXACT_ROUTES = new Set([
  '/',
  '/login',
  '/register',
  '/chat',
  '/privacy',
  '/terms',
  '/invite',
  '/onboarding',
  '/crop',
]);

const HIDDEN_PREFIX_ROUTES = [
  '/chat/',
  '/private-chat/',
  '/auth/',
  '/voice-room/',
  '/music-pavilion/',
];

function normalizePath(pathname: string): string {
  const clean = (pathname || '').trim().split('?')[0].split('#')[0];
  if (!clean) return '/';
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean;
}

export function isVoiceRoomRoute(pathname: string): boolean {
  const normalized = normalizePath(pathname);
  return normalized.startsWith('/voice-room/');
}

/**
 * 判断当前路由是否属于完整聊天室、登录引导或沉浸式音视频房页面（这些页面默认不显示悬浮聊天入口）。
 */
export function isMiniChatSuppressedRoute(pathname: string): boolean {
  const normalized = normalizePath(pathname);
  if (HIDDEN_EXACT_ROUTES.has(normalized)) return true;
  return HIDDEN_PREFIX_ROUTES.some((prefix) => normalized.startsWith(prefix));
}

export function shouldShowMiniChatDock(params: {
  isAuthenticated: boolean;
  pathname: string;
  isDesktopOrTablet: boolean;
  isPipMode?: boolean;
  isMaintenanceBlocked?: boolean;
  isOpen?: boolean;
  allowVoiceRoomWhenOpen?: boolean;
}): boolean {
  if (!params.isAuthenticated) return false;
  if (params.isPipMode) return false;
  if (params.isMaintenanceBlocked) return false;
  if (
    params.allowVoiceRoomWhenOpen &&
    params.isOpen &&
    isVoiceRoomRoute(params.pathname)
  ) {
    return true;
  }
  if (!params.isDesktopOrTablet) return false;
  return !isMiniChatSuppressedRoute(params.pathname);
}

export function getMiniConversationKey(target: MiniChatTarget | null | undefined): string {
  if (!target) return '';
  return target.type === 'room'
    ? `room:${target.roomId.trim()}`
    : `dm:${target.peerPersonaId.trim()}`;
}

export function buildFullChatRoute(target: MiniChatTarget | null | undefined): string {
  if (!target) return '/chat';
  if (target.type === 'room') {
    const cleanRoomId = target.roomId.trim();
    return cleanRoomId ? `/chat/${encodeURIComponent(cleanRoomId)}` : '/chat';
  }
  const cleanPeerId = target.peerPersonaId.trim();
  return cleanPeerId ? `/private-chat/${encodeURIComponent(cleanPeerId)}` : '/chat';
}

export function sanitizeMiniSenderLabel(
  raw: unknown,
  fallback = '群成员',
  blockedAccountNames?: Array<string | null | undefined>
): string {
  return sanitizePushSenderName(raw, fallback, blockedAccountNames);
}

function parseTimestamp(iso?: string | null): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function formatStructuredMiniPreview(rawContent: string): string {
  const cleaned = String(rawContent || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    if (isMusicMessage(cleaned)) {
      try {
        const parsed = JSON.parse(cleaned) as { title?: unknown };
        const title = typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '';
        return title ? `[音乐] ${title}` : '[音乐分享]';
      } catch {
        return '[音乐分享]';
      }
    }
    if (isGiftMessage(cleaned)) {
      try {
        const parsed = JSON.parse(cleaned) as { itemName?: unknown };
        const itemName = typeof parsed.itemName === 'string' && parsed.itemName.trim() ? parsed.itemName.trim() : '';
        return itemName ? `[礼物] ${itemName}` : '[礼物]';
      } catch {
        return '[礼物]';
      }
    }
    if (isRedPacketMessage(cleaned)) {
      return '[红包]';
    }
    if (cleaned.includes('"code_bundle"')) {
      const bundle = parseCodeBundleContent(cleaned);
      if (bundle) {
        return `[代码] ${bundle.title || 'frontend-code'}`;
      }
    }
  }
  return cleaned;
}

export function classifyMiniMessageKind(input: {
  content?: string | null;
  type?: string | null;
  userId?: string | null;
  isRecalled?: boolean;
  isPat?: boolean;
  isAction?: boolean;
  isEmoji?: boolean;
  emojiUrl?: string | null;
  isAudio?: boolean;
  audioUrl?: string | null;
  metadata?: Record<string, unknown> | null;
}): MiniMessageKind {
  if (input.isRecalled) return 'recalled';
  if (
    input.userId === 'system' ||
    input.type === 'system' ||
    input.metadata?.isSystem === true
  ) {
    return 'system';
  }
  if (input.isPat === true || input.type === 'pat' || input.metadata?.isPat === true) {
    return 'pat';
  }
  if (input.isAction === true) return 'action';
  if (input.isEmoji && input.emojiUrl) return 'emoji';

  const content = String(input.content || '').trim();
  if (content) {
    if (isGiftMessage(content)) return 'gift';
    if (isRedPacketMessage(content)) return 'redpacket';
    if (
      (input.type === 'code_bundle' || content.includes('"code_bundle"')) &&
      parseCodeBundleContent(content)
    ) {
      return 'code_bundle';
    }
    if (isMusicMessage(content)) return 'music';
  }

  if (input.type === 'image' || Boolean(input.metadata?.imageUrl)) return 'image';
  if (input.isAudio && input.audioUrl) return 'audio';
  return 'text';
}

export function buildMusicCardPayload(music: MusicItem): string {
  return JSON.stringify({
    type: 'music',
    id: music.id,
    title: music.title,
    artist: music.artist,
    channelName: music.channelName || music.artist,
    publishDate: music.publishDate || null,
    coverUrl: music.coverUrl,
    videoUrl: music.videoUrl,
    platform: music.platform || 'youtube',
    duration: music.duration,
    durationSeconds: music.durationSeconds,
    cleanTitle: music.cleanTitle,
  });
}

function formatDmPreviewText(summary?: DmLastMessageSummary): string {
  if (!summary) return '点击开始快速私聊';
  if (summary.isRecalled) return '消息已撤回';
  if (summary.isAudio) return '[语音消息]';
  if (summary.isEmoji) return '[表情]';
  const cleaned = formatStructuredMiniPreview(String(summary.content || ''));
  return cleaned || '发来了一条消息';
}

function formatRoomPreview(room: Room): { preview: string; senderPrefix?: string } {
  const last = room.lastMessage;
  if (!last) {
    return { preview: '暂无消息' };
  }
  if (last.isRecalled) {
    return { preview: '撤回了一条消息' };
  }
  const rawContent = formatStructuredMiniPreview(String(last.content || '')) || '[消息]';
  const content = applyRoomWordFilter(rawContent, room.bannedWords);
  const senderPrefix = sanitizeMiniSenderLabel(last.senderName, '');
  return {
    preview: content,
    senderPrefix: senderPrefix || undefined,
  };
}

/**
 * 复用 AppDataContext.rooms 与 FriendContext.friends/私聊摘要，
 * 聚合出统一排序的最近会话列表（群聊 + 私聊），并计算真实聊天未读总数（不含邮件箱通知未读）。
 */
export function buildMiniConversationList(params: {
  rooms: Room[];
  friends: Friend[];
  dmUnreadByPersona: Record<string, number>;
  lastDmByPersona: Record<string, DmLastMessageSummary>;
  activePersonaId?: string | null;
  blockedAccountNames?: Array<string | null | undefined>;
}): {
  items: MiniConversationItem[];
  roomUnreadTotal: number;
  dmUnreadTotal: number;
  totalUnread: number;
} {
  const items: MiniConversationItem[] = [];
  let roomUnreadTotal = 0;

  for (const room of params.rooms || []) {
    if (!room?._id) continue;
    const unreadCount = Math.max(0, Number(room.unreadCount || 0));
    roomUnreadTotal += unreadCount;
    const updatedAt = room.lastMessage?.createdAt || room.updatedAt || room.createdAt;
    const { preview, senderPrefix } = formatRoomPreview(room);
    const safeSenderPrefix = senderPrefix
      ? sanitizeMiniSenderLabel(senderPrefix, '', params.blockedAccountNames)
      : undefined;

    items.push({
      key: `room:${room._id}`,
      target: { type: 'room', roomId: room._id },
      type: 'room',
      title: String(room.name || '未命名群聊').trim() || '未命名群聊',
      avatar: room.avatar,
      preview,
      senderPrefix: safeSenderPrefix || undefined,
      timestampMs: parseTimestamp(updatedAt),
      updatedAt,
      unreadCount,
      hasUnreadMention: Boolean(room.hasUnreadMention || (room.unreadMentionCount || 0) > 0),
      memberCount: room.memberCount,
      subtitle: room.memberCount ? `${room.memberCount} 人群聊` : '群聊',
    });
  }

  const seenPeerIds = new Set<string>();
  let dmUnreadTotal = 0;

  for (const entry of params.friends || []) {
    const peer = entry?.friend;
    const peerId = String(peer?.id || peer?._id || '').trim();
    if (!peerId || seenPeerIds.has(peerId)) continue;
    seenPeerIds.add(peerId);

    const unreadCount = Math.max(0, Number(params.dmUnreadByPersona?.[peerId] || 0));
    dmUnreadTotal += unreadCount;
    const summary = params.lastDmByPersona?.[peerId];
    const updatedAt = summary?.createdAt || entry.createdAt;
    const displayName = sanitizeMiniSenderLabel(
      formatPersonaNameWithNumber(
        {
          name: peer.name,
          displayName: peer.displayName,
          category: peer.category,
          roleMode: peer.roleMode,
          aiOrigin: peer.aiOrigin,
          instanceNumber: peer.instanceNumber,
          sameNameNumber: peer.sameNameNumber,
        },
        '好友角色'
      ),
      '好友角色',
      params.blockedAccountNames
    );

    const preferredMyPersonaId =
      (entry.myPersonaId && String(entry.myPersonaId).trim()) ||
      (params.activePersonaId ? String(params.activePersonaId).trim() : '') ||
      undefined;

    items.push({
      key: `dm:${peerId}`,
      target: {
        type: 'dm',
        peerPersonaId: peerId,
        myPersonaId: preferredMyPersonaId,
      },
      type: 'dm',
      title: displayName,
      avatar: peer.avatar,
      preview: formatDmPreviewText(summary),
      timestampMs: parseTimestamp(updatedAt),
      updatedAt,
      unreadCount,
      subtitle: peer.category === 'ai' ? 'AI 私聊' : '好友私聊',
    });
  }

  // 未读优先，其次按最新消息时间倒序
  items.sort((a, b) => {
    const aHasUnread = a.unreadCount > 0 ? 1 : 0;
    const bHasUnread = b.unreadCount > 0 ? 1 : 0;
    if (aHasUnread !== bHasUnread) return bHasUnread - aHasUnread;
    if (a.timestampMs !== b.timestampMs) return b.timestampMs - a.timestampMs;
    return a.title.localeCompare(b.title, 'zh-CN');
  });

  return {
    items,
    roomUnreadTotal,
    dmUnreadTotal,
    totalUnread: roomUnreadTotal + dmUnreadTotal,
  };
}

/**
 * 为群聊快捷发送解析当前应使用的发言身份：
 * 优先当前激活且已入群角色 -> 第一个已入群角色 -> 本色（self）发言模式。
 */
export function resolveMiniRoomSenderIdentity(
  joinedPersonas: Array<{
    _id?: string;
    id?: string;
    name?: string;
    displayName?: string;
    category?: string;
    roleMode?: string;
    aiOrigin?: string | null;
    instanceNumber?: number | null;
  }>,
  currentPersona?: { _id?: string; id?: string } | null
): MiniRoomSenderIdentity {
  const validList = (joinedPersonas || []).filter((p) => Boolean(p?._id || p?.id));
  const currentId = String(currentPersona?._id || currentPersona?.id || '').trim();
  const matched =
    (currentId
      ? validList.find((p) => String(p._id || p.id || '').trim() === currentId)
      : undefined) || validList[0];

  if (!matched) {
    return {
      speakMode: 'self',
      personaId: null,
      label: '本色发言',
    };
  }

  const personaId = String(matched._id || matched.id || '').trim();
  const label = formatPersonaNameWithNumber(matched, '已入群角色');
  return {
    speakMode: 'character',
    personaId,
    label,
  };
}

export function formatMiniRelativeTime(iso?: string | null, nowMs = Date.now()): string {
  const targetMs = parseTimestamp(iso);
  if (!targetMs) return '';
  const diffSec = Math.floor((nowMs - targetMs) / 1000);
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;

  const date = new Date(targetMs);
  const now = new Date(nowMs);
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  const diffDay = Math.floor(diffSec / 86400);
  if (diffDay === 1) return '昨天';
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
}

export function formatUnreadBadgeText(count: number): string {
  const safe = Math.max(0, Math.floor(Number(count) || 0));
  if (safe === 0) return '';
  return safe > 99 ? '99+' : String(safe);
}

export const MINI_CHAT_PIP_DEFAULT_WIDTH = 380;
export const MINI_CHAT_PIP_DEFAULT_HEIGHT = 540;

export function resolvePipWindowOptions(overrides?: {
  width?: number;
  height?: number;
}): { width: number; height: number } {
  const rawWidth = Number(overrides?.width);
  const rawHeight = Number(overrides?.height);
  const width =
    Number.isFinite(rawWidth) && rawWidth > 0
      ? Math.min(720, Math.max(300, Math.round(rawWidth)))
      : MINI_CHAT_PIP_DEFAULT_WIDTH;
  const height =
    Number.isFinite(rawHeight) && rawHeight > 0
      ? Math.min(900, Math.max(360, Math.round(rawHeight)))
      : MINI_CHAT_PIP_DEFAULT_HEIGHT;
  return { width, height };
}

export function formatPipWindowTitle(activeTitle?: string | null): string {
  const clean = String(activeTitle || '').trim();
  return clean ? `${clean} · 快捷消息 · OmniGe` : '快捷消息 · OmniGe';
}

/**
 * Document Picture-in-Picture (PiP) 能力检测入口。
 */
export function detectDocumentPictureInPictureSupport(): DocumentPipSupportResult {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'no_window' };
  }
  const win = window as Window & {
    documentPictureInPicture?: {
      requestWindow?: (options?: { width?: number; height?: number }) => Promise<Window>;
    };
  };
  if (typeof win.documentPictureInPicture?.requestWindow === 'function') {
    return { supported: true };
  }
  return { supported: false, reason: 'unsupported_browser' };
}
