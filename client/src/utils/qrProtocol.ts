// client/src/utils/qrProtocol.ts
import { getPublicWebOrigin } from './platform';

export const APP_PRIMARY_SCHEME = 'omnige';
export const APP_ALIAS_SCHEMES = ['wanwuge', 'com.omnige.app'] as const;
export const SUPPORTED_INTERNAL_SCHEMES = [APP_PRIMARY_SCHEME, ...APP_ALIAS_SCHEMES] as const;

export type QRType =
  | 'APP_SHARE'
  | 'ROOM_INVITE'
  | 'USER_PROFILE'
  | 'POST_DETAIL'
  | 'PRIVATE_CHAT'
  | 'VOICE_ROOM'
  | 'FEED'
  | 'AUTH_CALLBACK'
  | 'RESET_PASSWORD'
  | 'SETTINGS'
  | 'EXTERNAL_URL'
  | 'PLAIN_TEXT';

export interface QRParseResult {
  type: QRType;
  targetId?: string;
  rawUrl?: string;
  payload?: Record<string, unknown>;
  redirectUrl?: string;
  bannerHint?: string;
  scheme?: string;
  replaceHistory?: boolean;
}

const MAX_SEGMENT_LEN = 128;

/**
 * 校验并净化动态路由参数，阻断路径穿越、控制字符与非法协议注入
 */
export function sanitizeRouteSegment(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let decoded = '';
  try {
    decoded = decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
  if (!decoded || decoded.length > MAX_SEGMENT_LEN) return null;
  if (decoded === '.' || decoded === '..' || decoded.includes('..')) return null;
  if (/[/\\<>'"`\s\r\n\0]/.test(decoded)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)) return null;
  return encodeURIComponent(decoded);
}

function matchInternalSchemePrefix(input: string): string | null {
  const lower = input.toLowerCase();
  for (const scheme of SUPPORTED_INTERNAL_SCHEMES) {
    const prefix = `${scheme}://`;
    if (lower.startsWith(prefix)) {
      return scheme;
    }
  }
  return null;
}

function isOmniGeHttpHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'omnige.ai.studio' ||
    host.endsWith('.omnige.ai.studio') ||
    host.includes('omnige') ||
    host.endsWith('.ai.studio') ||
    host.endsWith('.run.app') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

function mapInternalPathToResult(
  url: URL,
  rawUrl: string,
  scheme?: string
): QRParseResult | null {
  const rawPathname = url.pathname.replace(/\/+$/, '') || '/';
  const parts = rawPathname.split('/').filter(Boolean);
  const queryRoom = sanitizeRouteSegment(url.searchParams.get('room'));
  const queryPost = sanitizeRouteSegment(url.searchParams.get('post'));
  const queryAiId = sanitizeRouteSegment(url.searchParams.get('aiId'));
  const search = url.search || '';
  const hash = url.hash || '';

  // OAuth / 邮件验证回调（完整保留 query 与 hash token 参数）
  if (parts[0] === 'auth' && parts[1] === 'callback') {
    return {
      type: 'AUTH_CALLBACK',
      rawUrl,
      scheme,
      redirectUrl: `/auth/callback${search}${hash}`,
      replaceHistory: true,
    };
  }

  // 密码重置回调
  if (parts[0] === 'auth' && parts[1] === 'reset-password') {
    return {
      type: 'RESET_PASSWORD',
      rawUrl,
      scheme,
      redirectUrl: `/auth/reset-password${search}${hash}`,
      replaceHistory: true,
    };
  }

  // 下载 / 分享页（对齐 LandingPage 真实锚点 /#download）
  if ((parts[0] === 'app' && parts[1] === 'share') || (parts[0] === 'app' && parts[1] === 'download') || parts[0] === 'download') {
    return {
      type: 'APP_SHARE',
      rawUrl,
      scheme,
      redirectUrl: '/#download',
      bannerHint: '欢迎使用万物阁！',
    };
  }

  // 邀请码页面
  if (parts[0] === 'invite') {
    return {
      type: 'APP_SHARE',
      rawUrl,
      scheme,
      redirectUrl: `/invite${search}`,
      bannerHint: '正在打开万物阁邀请页',
    };
  }

  // 加入群聊页
  if (parts[0] === 'join' && parts[1]) {
    const safeId = sanitizeRouteSegment(parts[1]);
    if (!safeId) return null;
    return {
      type: 'ROOM_INVITE',
      targetId: decodeURIComponent(safeId),
      rawUrl,
      scheme,
      redirectUrl: `/join/${safeId}`,
      bannerHint: '您收到了一份群组聊天邀请，登录后即可加入群聊！',
    };
  }

  // 群聊房间（严格对齐 App.tsx 的 /chat/:roomId，同时兼容旧版 /chat?room=）
  if ((parts[0] === 'room' || parts[0] === 'chat') && parts[1]) {
    const safeId = sanitizeRouteSegment(parts[1]);
    if (!safeId) return null;
    return {
      type: 'ROOM_INVITE',
      targetId: decodeURIComponent(safeId),
      rawUrl,
      scheme,
      redirectUrl: `/chat/${safeId}`,
      bannerHint: '您收到了一份群组聊天邀请，登录后将自动为您打开群聊！',
    };
  }

  if (parts[0] === 'chat' || (parts[0] === 'room' && queryRoom)) {
    const targetPath = queryRoom
      ? `/chat/${queryRoom}`
      : queryAiId
      ? `/chat?aiId=${queryAiId}`
      : '/chat';
    return {
      type: 'ROOM_INVITE',
      targetId: queryRoom ? decodeURIComponent(queryRoom) : undefined,
      rawUrl,
      scheme,
      redirectUrl: targetPath,
      bannerHint: '正在为您打开万物阁聊天大厅',
    };
  }

  // 1v1 私聊
  if ((parts[0] === 'private-chat' || parts[0] === 'dm') && parts[1]) {
    const safeId = sanitizeRouteSegment(parts[1]);
    if (!safeId) return null;
    return {
      type: 'PRIVATE_CHAT',
      targetId: decodeURIComponent(safeId),
      rawUrl,
      scheme,
      redirectUrl: `/private-chat/${safeId}`,
      bannerHint: '正在为您打开私聊对话',
    };
  }

  // 角色名片 / 个人主页（对齐 App.tsx 的 /persona/:personaId，同时兼容 user/:id）
  if ((parts[0] === 'user' || parts[0] === 'persona') && parts[1]) {
    if (parts[0] === 'persona' && parts[1] === 'create') {
      return {
        type: 'USER_PROFILE',
        rawUrl,
        scheme,
        redirectUrl: '/persona/create',
        bannerHint: '正在打开创建角色页',
      };
    }
    const safeId = sanitizeRouteSegment(parts[1]);
    if (!safeId) return null;
    return {
      type: 'USER_PROFILE',
      targetId: decodeURIComponent(safeId),
      rawUrl,
      scheme,
      redirectUrl: `/persona/${safeId}`,
      bannerHint: '您正在查看角色名片，登录后可互动或加为好友！',
    };
  }

  if (parts[0] === 'persona') {
    return {
      type: 'USER_PROFILE',
      rawUrl,
      scheme,
      redirectUrl: '/persona',
      bannerHint: '正在打开角色阁',
    };
  }

  // 动态详情 / 广场（对齐 App.tsx 真实路由 /feed，附带 ?post= 安全参数）
  if (parts[0] === 'post' && parts[1]) {
    const safeId = sanitizeRouteSegment(parts[1]);
    if (!safeId) return null;
    return {
      type: 'POST_DETAIL',
      targetId: decodeURIComponent(safeId),
      rawUrl,
      scheme,
      redirectUrl: `/feed?post=${safeId}`,
      bannerHint: '您查看的动态内容，登录后即可前往万物阁动态广场互动！',
    };
  }

  if (parts[0] === 'feed') {
    return {
      type: 'FEED',
      targetId: queryPost ? decodeURIComponent(queryPost) : undefined,
      rawUrl,
      scheme,
      redirectUrl: queryPost ? `/feed?post=${queryPost}` : '/feed',
      bannerHint: '正在打开万物阁动态',
    };
  }

  // 语音房
  if (parts[0] === 'voice-room' && parts[1]) {
    const safeId = sanitizeRouteSegment(parts[1]);
    if (!safeId) return null;
    return {
      type: 'VOICE_ROOM',
      targetId: decodeURIComponent(safeId),
      rawUrl,
      scheme,
      redirectUrl: `/voice-room/${safeId}`,
      bannerHint: '正在进入语音频道',
    };
  }

  if (parts[0] === 'voice-rooms') {
    return {
      type: 'VOICE_ROOM',
      rawUrl,
      scheme,
      redirectUrl: '/voice-rooms',
      bannerHint: '正在打开语音频道列表',
    };
  }

  // 设置页
  if (parts[0] === 'settings') {
    return {
      type: 'SETTINGS',
      rawUrl,
      scheme,
      redirectUrl: '/settings',
      bannerHint: '正在打开系统设置',
    };
  }

  // 自定义协议根路径兜底：安全落到首页或聊天大厅，避免误解析
  if (scheme && parts.length === 0) {
    return {
      type: 'APP_SHARE',
      rawUrl,
      scheme,
      redirectUrl: '/chat',
      bannerHint: '欢迎回到万物阁！',
    };
  }

  return null;
}

/**
 * 统一二维码与深度链接 Schema 解析器
 * 支持内部协议 (omnige:// / wanwuge:// / com.omnige.app://)、网页深链接与外部 URL / 纯文本
 */
export function parseQRCode(text: string): QRParseResult {
  if (!text || typeof text !== 'string') {
    return { type: 'PLAIN_TEXT', payload: { text: '' } };
  }

  const trimmed = text.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) {
    return { type: 'PLAIN_TEXT', payload: { text: '' } };
  }

  // 1. 处理自定义协议 omnige://、wanwuge://、com.omnige.app://
  const matchedScheme = matchInternalSchemePrefix(trimmed);
  if (matchedScheme) {
    const rest = trimmed.slice(`${matchedScheme}://`.length);
    // 阻断诸如 omnige://javascript:alert(1) 或空后接非法路径的输入
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rest)) {
      return { type: 'PLAIN_TEXT', payload: { text: trimmed } };
    }

    const normalizedUrlStr = `https://omnige.ai.studio/${rest.replace(/^\/+/, '')}`;
    try {
      const url = new URL(normalizedUrlStr);
      // 阻断路径穿越原始字符
      if (/(^|\/)\.\.(\/|$)/.test(rest)) {
        return { type: 'PLAIN_TEXT', payload: { text: trimmed } };
      }
      const mapped = mapInternalPathToResult(url, trimmed, matchedScheme);
      if (mapped) return mapped;
    } catch {
      // ignore parse failure
    }
    return { type: 'PLAIN_TEXT', payload: { text: trimmed } };
  }

  // 2. 处理 HTTP / HTTPS 链接 (含站内深度链接与外部网站)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (isOmniGeHttpHost(url.hostname)) {
        const mapped = mapInternalPathToResult(url, trimmed);
        if (mapped) return mapped;
      }

      return {
        type: 'EXTERNAL_URL',
        rawUrl: trimmed,
        payload: { url: trimmed },
      };
    } catch {
      return { type: 'PLAIN_TEXT', payload: { text: trimmed } };
    }
  }

  // 3. 兜底为纯文本（绝不放行 javascript:/data:/file: 等非预期协议）
  return {
    type: 'PLAIN_TEXT',
    payload: { text: trimmed },
  };
}

/**
 * 生成内部 Schema 标准 URL（以当前运行域名或 omnige.ai.studio 为基准）
 */
export function generateQRUrl(type: QRType, targetId?: string): string {
  const origin = getPublicWebOrigin();
  const safeId = sanitizeRouteSegment(targetId) || '';
  switch (type) {
    case 'APP_SHARE':
      return `${origin}/#download`;
    case 'ROOM_INVITE':
      return safeId ? `${origin}/chat/${safeId}` : `${origin}/chat`;
    case 'USER_PROFILE':
      return safeId ? `${origin}/persona/${safeId}` : `${origin}/persona`;
    case 'POST_DETAIL':
      return safeId ? `${origin}/feed?post=${safeId}` : `${origin}/feed`;
    case 'PRIVATE_CHAT':
      return safeId ? `${origin}/private-chat/${safeId}` : `${origin}/chat`;
    case 'VOICE_ROOM':
      return safeId ? `${origin}/voice-room/${safeId}` : `${origin}/voice-rooms`;
    case 'FEED':
      return `${origin}/feed`;
    case 'SETTINGS':
      return `${origin}/settings`;
    default:
      return origin;
  }
}
