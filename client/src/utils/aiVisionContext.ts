// client/src/utils/aiVisionContext.ts
// 群聊与私聊通用的 AI 多模态图片上下文提取与安全状态门禁
// 核心安全规范：
// - blocked / 已撤回图片：严禁向模型泄露原图 URL，仅提供已撤回文本占位
// - pending（审核中）图片：暂不传入图片像素，避免未审核内容入模
// - warning（毛玻璃敏感遮罩）图片：按安全规则不直接传入原图，提供脱敏提示
// - safe 且合法 https:// 图片：按优先级（被引用回复图 > 最新对话图）去重后传入模型

import type { MediaModerationStatus } from '../services/moderationService';
import type { AiProxyImageInput } from './aiProxyClient';
import { isSafeDisplayImageSrc } from './imageCompressionHelpers';

export interface VisionContextImageCandidate {
  id?: string;
  content?: string | null;
  type?: string | null;
  isRecalled?: boolean;
  isDeleted?: boolean;
  moderationStatus?: MediaModerationStatus | string | null;
  moderationMeta?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  speakerLabel?: string;
  isReplyTarget?: boolean;
}

export interface ParsedImagePayload {
  isImage: boolean;
  url: string;
  status: MediaModerationStatus;
  reason?: string;
  isRecalled: boolean;
  highSensitiveAllowed?: boolean;
}

export interface VisionContextExtractionResult {
  /** 允许送入多模态模型的安全图片列表（按优先级排序、已去重并限流） */
  visionImages: AiProxyImageInput[];
  /** 与每条消息对应的文本语义描述（若含图片则包含安全占位或附图索引） */
  messageDescriptions: Map<string, string>;
}

const VALID_MOD_STATUSES = new Set<MediaModerationStatus>([
  'safe',
  'pending',
  'warning',
  'blocked',
]);

function normalizeModStatus(
  rawStatus: unknown,
  isRecalled: boolean
): MediaModerationStatus {
  if (isRecalled) return 'blocked';
  const s = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  if (VALID_MOD_STATUSES.has(s as MediaModerationStatus)) {
    return s as MediaModerationStatus;
  }
  return 'safe';
}

export function isTrustedHttpsImageUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function parseStructuredImageFromMessage(
  candidate: VisionContextImageCandidate
): ParsedImagePayload {
  const isRecalled = Boolean(candidate.isRecalled);
  const meta =
    candidate.metadata && typeof candidate.metadata === 'object' ? candidate.metadata : {};
  const modMeta =
    candidate.moderationMeta && typeof candidate.moderationMeta === 'object'
      ? candidate.moderationMeta
      : {};

  // 兼容私聊 ai_messages 无 metadata 列时直接将图片信息编码在 content JSON 中的场景
  let jsonImageObj: Record<string, unknown> | null = null;
  const rawContent = typeof candidate.content === 'string' ? candidate.content.trim() : '';
  if (rawContent.startsWith('{') && rawContent.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawContent) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.type === 'image') {
        jsonImageObj = parsed;
      }
    } catch {
      // ignore non-json
    }
  }

  const rawUrl =
    (typeof meta.imageUrl === 'string' && meta.imageUrl.trim()) ||
    (typeof meta.url === 'string' && meta.url.trim()) ||
    (typeof jsonImageObj?.imageUrl === 'string' && jsonImageObj.imageUrl.trim()) ||
    (typeof jsonImageObj?.url === 'string' && jsonImageObj.url.trim()) ||
    '';

  const isImage =
    candidate.type === 'image' || Boolean(rawUrl) || Boolean(jsonImageObj);

  const status = normalizeModStatus(
    candidate.moderationStatus ??
      meta.moderationStatus ??
      jsonImageObj?.moderationStatus ??
      jsonImageObj?.status,
    isRecalled
  );

  const highSensitiveAllowed = Boolean(
    modMeta.highSensitiveAllowed ||
      meta.highSensitiveAllowed ||
      jsonImageObj?.highSensitiveAllowed
  );

  const reason =
    (typeof modMeta.reason === 'string' && modMeta.reason.trim()) ||
    (typeof meta.moderationReason === 'string' && meta.moderationReason.trim()) ||
    (typeof jsonImageObj?.reason === 'string' && jsonImageObj.reason.trim()) ||
    undefined;

  // blocked、非 safe、或 Base64 DataURL 图片绝不向视觉模型传原图
  const safeUrl =
    status !== 'safe' || isRecalled || !isTrustedHttpsImageUrl(rawUrl)
      ? ''
      : rawUrl.trim();

  return {
    isImage,
    url: safeUrl,
    status,
    reason,
    isRecalled,
    highSensitiveAllowed,
  };
}

/**
 * 专用于前端 UI 展示的图片载荷解析（允许安全的 HTTPS 外链与合法光栅 Base64 DataURL；
 * 当群聊允许高敏感隔离时保留 blocked 对应 Base64 供遮罩点击确认查看；严禁用于 AI 视觉入模）
 */
export function parseStructuredImageForDisplay(
  candidate: VisionContextImageCandidate,
  options: { roomAllowsSensitive?: boolean } = {}
): ParsedImagePayload {
  const visionParsed = parseStructuredImageFromMessage(candidate);
  if (!visionParsed.isImage) {
    return visionParsed;
  }

  const meta =
    candidate.metadata && typeof candidate.metadata === 'object' ? candidate.metadata : {};
  let jsonImageObj: Record<string, unknown> | null = null;
  const rawContent = typeof candidate.content === 'string' ? candidate.content.trim() : '';
  if (rawContent.startsWith('{') && rawContent.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawContent) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.type === 'image') {
        jsonImageObj = parsed;
      }
    } catch {
      // ignore non-json
    }
  }

  const rawUrl =
    (typeof meta.imageUrl === 'string' && meta.imageUrl.trim()) ||
    (typeof meta.url === 'string' && meta.url.trim()) ||
    (typeof jsonImageObj?.imageUrl === 'string' && jsonImageObj.imageUrl.trim()) ||
    (typeof jsonImageObj?.url === 'string' && jsonImageObj.url.trim()) ||
    '';

  const canDisplayBlocked =
    visionParsed.status === 'blocked' &&
    Boolean(visionParsed.highSensitiveAllowed) &&
    options.roomAllowsSensitive === true;

  const displayUrl =
    visionParsed.isRecalled ||
    (visionParsed.status === 'blocked' && !canDisplayBlocked) ||
    !isSafeDisplayImageSrc(rawUrl)
      ? ''
      : rawUrl.trim();

  return {
    ...visionParsed,
    url: displayUrl,
  };
}

export function formatMessageContentForAiContext(
  candidate: VisionContextImageCandidate
): string {
  if (candidate.isDeleted) {
    return '[消息已删除]';
  }
  if (candidate.isRecalled) {
    return '[消息已撤回]';
  }

  const img = parseStructuredImageFromMessage(candidate);
  if (img.isImage) {
    const caption =
      typeof candidate.metadata?.caption === 'string' && candidate.metadata.caption.trim()
        ? ` 附言：「${candidate.metadata.caption.trim()}」`
        : '';
    if (img.status === 'blocked') {
      if (img.highSensitiveAllowed) {
        return '[图片：高敏感内容已做隔离遮罩处理，按安全规则不传画面给模型]';
      }
      return '[图片：涉嫌严重违规已被系统移除并撤回，严禁猜测或还原原图]';
    }
    if (img.status === 'pending') {
      return `[图片：正在进行安全检测中，按安全规则暂不可读取画面]${caption}`;
    }
    if (img.status === 'warning') {
      const reasonText = img.reason ? `（${img.reason}）` : '';
      return `[图片：敏感内容提示遮罩状态${reasonText}，按安全规则未传原图给模型]${caption}`;
    }
    if (!img.url) {
      return `[图片：链接不可用或未授权]${caption}`;
    }
    return `[发送了一张已通过安全校验的图片，请结合真实画面内容理解]${caption}`;
  }

  const raw = typeof candidate.content === 'string' ? candidate.content.trim() : '';
  if (!raw) return '';

  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        if (parsed.type === 'music') {
          const title = String(parsed.title || '分享音乐');
          const artist = String(parsed.artist || parsed.channelName || '').trim();
          return artist ? `[音乐分享卡片：《${title}》 - ${artist}]` : `[音乐分享卡片：《${title}》]`;
        }
        if (parsed.type === 'gift') {
          return `[礼物卡片：${String(parsed.itemName || parsed.giftName || '礼物')}]`;
        }
        if (
          parsed.type === 'redpacket' ||
          parsed.type === 'random' ||
          parsed.type === 'fixed' ||
          parsed.type === 'personal'
        ) {
          return `[红包卡片：${String(parsed.message || '恭喜发财')}]`;
        }
      }
    } catch {
      // fall through
    }
  }

  return raw;
}

export function extractVisionContextFromMessages(
  candidates: readonly VisionContextImageCandidate[],
  options: { maxImages?: number } = {}
): VisionContextExtractionResult {
  const maxImages = Math.max(1, Math.min(options.maxImages ?? 3, 4));
  const messageDescriptions = new Map<string, string>();
  const prioritizedSafeImages: Array<{
    url: string;
    label: string;
    priority: number;
    order: number;
  }> = [];

  candidates.forEach((cand, index) => {
    const key = cand.id || `idx-${index}`;
    const desc = formatMessageContentForAiContext(cand);
    messageDescriptions.set(key, desc);

    if (cand.isDeleted || cand.isRecalled) return;
    const img = parseStructuredImageFromMessage(cand);
    if (!img.isImage || img.status !== 'safe' || !img.url) return;

    const who = cand.speakerLabel ? `${cand.speakerLabel} ` : '';
    const label = cand.isReplyTarget
      ? `被引用回复的图片（来自 ${who.trim() || '对话成员'}）`
      : `${who.trim() || '对话成员'}发送的图片`;

    prioritizedSafeImages.push({
      url: img.url,
      label,
      // 引用回复图与最近消息图优先保留
      priority: cand.isReplyTarget ? 10000 + index : index,
      order: index,
    });
  });

  prioritizedSafeImages.sort((a, b) => b.priority - a.priority);

  const seenUrls = new Set<string>();
  const selected: AiProxyImageInput[] = [];
  for (const item of prioritizedSafeImages) {
    if (seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    selected.push({ url: item.url, label: item.label });
    if (selected.length >= maxImages) break;
  }

  return {
    visionImages: selected,
    messageDescriptions,
  };
}
