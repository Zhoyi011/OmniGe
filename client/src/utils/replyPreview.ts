export type ReplyPreviewKind =
  | 'hidden'
  | 'text'
  | 'music'
  | 'gift'
  | 'redpacket'
  | 'audio'
  | 'emoji';

export interface ParsedReplyPreview {
  kind: ReplyPreviewKind;
  badge: string;
  text: string;
  title?: string;
  subtitle?: string;
  thumbUrl?: string;
}

export interface ReplyPreviewInput {
  content?: string | null;
  type?: string | null;
  moderationStatus?: string | null;
  metadata?: Record<string, unknown> | null;
  isRecalled?: boolean;
  isDeleted?: boolean;
  isAudio?: boolean;
  isEmoji?: boolean;
  emojiUrl?: string | null;
}

export function parseReplyPreview(input?: ReplyPreviewInput | null): ParsedReplyPreview {
  if (!input || input.isRecalled || input.isDeleted) {
    return {
      kind: 'hidden',
      badge: '',
      text: '[消息已不可见]',
    };
  }

  if (input.isAudio) {
    return {
      kind: 'audio',
      badge: '语音',
      text: '[语音消息]',
    };
  }

  if (input.isEmoji) {
    const rawEmoji = String(input.emojiUrl || input.content || '').trim();
    const thumbUrl = /^https?:\/\//i.test(rawEmoji) ? rawEmoji : undefined;
    return {
      kind: 'emoji',
      badge: '表情',
      text: '[动画表情]',
      thumbUrl,
    };
  }

  const metaImageUrl =
    input.metadata && typeof input.metadata.imageUrl === 'string'
      ? input.metadata.imageUrl.trim()
      : '';
  if (input.type === 'image' || metaImageUrl) {
    const modStatus = String(
      input.moderationStatus || input.metadata?.moderationStatus || 'safe'
    ).toLowerCase();
    const safeThumb = modStatus === 'safe' && /^https:\/\//i.test(metaImageUrl) ? metaImageUrl : '';
    return {
      kind: 'text',
      badge: '图片',
      text:
        modStatus === 'blocked'
          ? '[图片已移除]'
          : modStatus === 'pending'
          ? '[图片检测中]'
          : '[图片]',
      thumbUrl: safeThumb || undefined,
    };
  }

  const rawText = String(input.content || '').trim();
  if (!rawText) {
    return {
      kind: 'text',
      badge: '',
      text: '',
    };
  }

  if (rawText.startsWith('{') && rawText.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const type = typeof parsed.type === 'string' ? parsed.type : '';

        if (type === 'music') {
          const title =
            (typeof parsed.title === 'string' && parsed.title.trim()) || '分享音乐';
          const artist =
            (typeof parsed.artist === 'string' && parsed.artist.trim()) ||
            (typeof parsed.channelName === 'string' && parsed.channelName.trim()) ||
            '';
          const thumbUrl =
            typeof parsed.coverUrl === 'string' ? parsed.coverUrl.trim() : '';
          return {
            kind: 'music',
            badge: '音乐卡片',
            title,
            subtitle: artist || undefined,
            text: artist ? `${title} · ${artist}` : title,
            thumbUrl: thumbUrl || undefined,
          };
        }

        if (type === 'code_bundle') {
          const files = Array.isArray(parsed.files) ? parsed.files : [];
          const title =
            typeof parsed.title === 'string' && parsed.title.trim()
              ? parsed.title.trim()
              : 'frontend-code';
          const text =
            files.length > 1 ? `${title} 等 ${files.length} 个文件` : title;
          return {
            kind: 'text',
            badge: '前端代码',
            title,
            text,
          };
        }

        if (type === 'gift') {
          const itemName =
            (typeof parsed.itemName === 'string' && parsed.itemName.trim()) ||
            (typeof parsed.giftName === 'string' && parsed.giftName.trim()) ||
            '精美礼物';
          const giftMsg =
            typeof parsed.message === 'string' ? parsed.message.trim() : '';
          const thumbUrl =
            typeof parsed.itemImage === 'string' ? parsed.itemImage.trim() : '';
          return {
            kind: 'gift',
            badge: '礼物卡片',
            title: itemName,
            subtitle: giftMsg || undefined,
            text: giftMsg ? `送出 ${itemName} · ${giftMsg}` : `送出 ${itemName}`,
            thumbUrl: thumbUrl || undefined,
          };
        }

        if (
          type === 'redpacket' ||
          type === 'random' ||
          type === 'fixed' ||
          type === 'personal'
        ) {
          const rpMsg =
            (typeof parsed.message === 'string' && parsed.message.trim()) ||
            '恭喜发财，大吉大利';
          return {
            kind: 'redpacket',
            badge: '红包卡片',
            title: rpMsg,
            text: rpMsg,
          };
        }

        if (type === 'image') {
          const modStatus = String(parsed.moderationStatus || parsed.status || 'safe').toLowerCase();
          const candidateThumb =
            typeof parsed.imageUrl === 'string'
              ? parsed.imageUrl.trim()
              : typeof parsed.url === 'string'
              ? parsed.url.trim()
              : '';
          const safeThumb =
            modStatus === 'safe' && /^https:\/\//i.test(candidateThumb) ? candidateThumb : '';
          return {
            kind: 'text',
            badge: '图片',
            text:
              modStatus === 'blocked'
                ? '[图片已移除]'
                : modStatus === 'pending'
                ? '[图片检测中]'
                : '[图片]',
            thumbUrl: safeThumb || undefined,
          };
        }

        const fallbackTitle =
          (typeof parsed.title === 'string' && parsed.title.trim()) ||
          (typeof parsed.message === 'string' && parsed.message.trim()) ||
          (typeof parsed.content === 'string' && parsed.content.trim());
        if (fallbackTitle) {
          return {
            kind: 'text',
            badge: type ? '卡片消息' : '',
            text: fallbackTitle,
          };
        }
      }
    } catch {
      // Fallback to raw text
    }
  }

  return {
    kind: 'text',
    badge: '',
    text: rawText,
  };
}
