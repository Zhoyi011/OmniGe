// client/src/components/chat/chatHomeHelpers.ts
// 从 ChatHome 抽离的纯辅助函数与动画变体（零 any、可独立单元测试）

export const pageVariants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.3 } },
  exit: { opacity: 0, transition: { duration: 0.2 } },
};

export const messageVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.95 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, damping: 20, stiffness: 300 },
  },
  exit: { opacity: 0, x: -20, transition: { duration: 0.2 } },
};

export const patMessageVariants = {
  hidden: { opacity: 0, scale: 0.8, y: 10 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { type: 'spring' as const, damping: 15, stiffness: 400 },
  },
  exit: { opacity: 0, scale: 0.8, transition: { duration: 0.15 } },
};

export type FrameInput = string | { image?: string | null; name?: string | null } | null | undefined;

export const getFrameNameFromUrl = (url: FrameInput): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

function parseJsonMessageType(content: string): string | null {
  if (!content) return null;
  const trimmed = content.trimStart();
  if (trimmed.charCodeAt(0) !== 123 /* '{' */ || !trimmed.includes('"type"')) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && 'type' in parsed) {
      const t = (parsed as { type?: unknown }).type;
      return typeof t === 'string' ? t : null;
    }
    return null;
  } catch {
    return null;
  }
}

export const isMusicMessage = (content: string): boolean => parseJsonMessageType(content) === 'music';

export const isGiftMessage = (content: string): boolean => parseJsonMessageType(content) === 'gift';

export const isRedPacketMessage = (content: string): boolean => {
  const type = parseJsonMessageType(content);
  return type === 'redpacket' || type === 'random' || type === 'fixed' || type === 'personal';
};

export const getMessageTimestampMs = (iso: string): number => {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
};

export const formatBubbleTime = (iso: string): string => {
  const ms = getMessageTimestampMs(iso);
  if (ms <= 0) return '';
  const date = new Date(ms);
  return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
};

export const shouldShowTimeDivider = (
  prevMsg: { createdAt: string } | null,
  currentMsg: { createdAt: string }
): boolean => {
  if (!prevMsg) return true;
  const prevTime = getMessageTimestampMs(prevMsg.createdAt);
  const currentTime = getMessageTimestampMs(currentMsg.createdAt);
  const diffMinutes = (currentTime - prevTime) / 60000;
  return diffMinutes > 30;
};

export const formatDividerTime = (date: Date, now: Date = new Date()): string => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const hhmm = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;

  if (msgDate.getTime() === today.getTime()) {
    return `今天 ${hhmm}`;
  }
  if (msgDate.getTime() === today.getTime() - 86400000) {
    return `昨天 ${hhmm}`;
  }
  return `${date.getFullYear()}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getDate().toString().padStart(2, '0')} ${hhmm}`;
};
