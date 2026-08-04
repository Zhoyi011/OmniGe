// client/src/utils/qrProtocol.ts

export type QRType = 
  | 'APP_SHARE' 
  | 'ROOM_INVITE' 
  | 'USER_PROFILE' 
  | 'POST_DETAIL' 
  | 'WEDDING_HALL' 
  | 'EXTERNAL_URL' 
  | 'PLAIN_TEXT';

export interface QRParseResult {
  type: QRType;
  targetId?: string;
  rawUrl?: string;
  payload?: Record<string, any>;
  redirectUrl?: string;
  bannerHint?: string;
}

/**
 * 统一二维码 Schema 解析器
 * 支持内部协议 (omnige://...)、网页深链接 (https://omnige.app/...) 和 外部 URL / 纯文本
 */
export function parseQRCode(text: string): QRParseResult {
  if (!text || typeof text !== 'string') {
    return { type: 'PLAIN_TEXT', payload: { text: '' } };
  }

  const trimmed = text.trim();

  // 1. 处理自定义协议 omnige://
  if (trimmed.startsWith('omnige://')) {
    const urlStr = trimmed.replace('omnige://', 'https://omnige.app/');
    try {
      const url = new URL(urlStr);
      const pathname = url.pathname.replace(/\/$/, '');
      const parts = pathname.split('/').filter(Boolean);

      if (parts[0] === 'app' && parts[1] === 'share') {
        return {
          type: 'APP_SHARE',
          rawUrl: trimmed,
          redirectUrl: '/app/download',
          bannerHint: '欢迎使用万物阁！'
        };
      }

      if (parts[0] === 'room' && parts[1]) {
        return {
          type: 'ROOM_INVITE',
          targetId: parts[1],
          rawUrl: trimmed,
          redirectUrl: `/chat?room=${parts[1]}`,
          bannerHint: '您收到了一份群组聊天邀请，登录后将自动为您加入群聊！'
        };
      }

      if (parts[0] === 'user' && parts[1]) {
        return {
          type: 'USER_PROFILE',
          targetId: parts[1],
          rawUrl: trimmed,
          redirectUrl: `/user/${parts[1]}`,
          bannerHint: '您正在查看用户名片，登录后可加为好友！'
        };
      }

      if (parts[0] === 'post' && parts[1]) {
        return {
          type: 'POST_DETAIL',
          targetId: parts[1],
          rawUrl: trimmed,
          redirectUrl: `/post/${parts[1]}`,
          bannerHint: '您查看的动态内容，登录后即可参与互动！'
        };
      }

      if (parts[0] === 'wedding' && parts[1]) {
        return {
          type: 'WEDDING_HALL',
          targetId: parts[1],
          rawUrl: trimmed,
          redirectUrl: `/wedding/${parts[1]}`,
          bannerHint: '您收到了一份婚礼大厅邀请函，登录后将自动进入婚礼大殿！'
        };
      }
    } catch {
      // ignore parse fail
    }
  }

  // 2. 处理 HTTP / HTTPS 链接 (含深度链接与外部网站)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const isOmniGeHost = url.hostname.includes('omnige') || url.hostname.includes('localhost') || url.hostname.includes('run.app');

      if (isOmniGeHost) {
        const pathname = url.pathname.replace(/\/$/, '');
        const parts = pathname.split('/').filter(Boolean);

        if (parts[0] === 'room' && parts[1]) {
          return {
            type: 'ROOM_INVITE',
            targetId: parts[1],
            rawUrl: trimmed,
            redirectUrl: `/chat?room=${parts[1]}`,
            bannerHint: '您收到了一份群组聊天邀请，登录后将自动为您加入群聊！'
          };
        }

        if (parts[0] === 'user' && parts[1]) {
          return {
            type: 'USER_PROFILE',
            targetId: parts[1],
            rawUrl: trimmed,
            redirectUrl: `/user/${parts[1]}`,
            bannerHint: '您正在查看用户名片，登录后可加为好友！'
          };
        }

        if (parts[0] === 'post' && parts[1]) {
          return {
            type: 'POST_DETAIL',
            targetId: parts[1],
            rawUrl: trimmed,
            redirectUrl: `/post/${parts[1]}`,
            bannerHint: '您查看的动态内容，登录后即可参与互动！'
          };
        }

        if (parts[0] === 'wedding' && parts[1]) {
          return {
            type: 'WEDDING_HALL',
            targetId: parts[1],
            rawUrl: trimmed,
            redirectUrl: `/wedding/${parts[1]}`,
            bannerHint: '您收到了一份婚礼大厅邀请函，登录后将自动进入婚礼大殿！'
          };
        }

        if (parts[0] === 'download') {
          return {
            type: 'APP_SHARE',
            rawUrl: trimmed,
            redirectUrl: '/app/download',
            bannerHint: '欢迎下载体验万物阁应用！'
          };
        }
      }

      return {
        type: 'EXTERNAL_URL',
        rawUrl: trimmed,
        payload: { url: trimmed }
      };
    } catch {
      return {
        type: 'EXTERNAL_URL',
        rawUrl: trimmed,
        payload: { url: trimmed }
      };
    }
  }

  // 3. 兜底为纯文本
  return {
    type: 'PLAIN_TEXT',
    payload: { text: trimmed }
  };
}

/**
 * 生成内部 Schema 标准 URL
 */
export function generateQRUrl(type: QRType, targetId?: string): string {
  const origin = 'https://omnige.vercel.app';
  switch (type) {
    case 'APP_SHARE':
      return `${origin}/download`;
    case 'ROOM_INVITE':
      return `${origin}/room/${targetId || ''}`;
    case 'USER_PROFILE':
      return `${origin}/user/${targetId || ''}`;
    case 'POST_DETAIL':
      return `${origin}/post/${targetId || ''}`;
    case 'WEDDING_HALL':
      return `${origin}/wedding/${targetId || ''}`;
    default:
      return origin;
  }
}
