// client/src/utils/messageVirtualizer.ts
// 聊天长列表虚拟化、高度估算、LRU 高度缓存、内存滑窗裁剪与高并发批量消息合并（纯函数、零 DOM 依赖、零 any）

import { reconcileIncomingMessage } from './optimisticMessageHelpers';

export const VIRTUALIZATION_THRESHOLD = 45;
export const DEFAULT_ESTIMATED_ROW_HEIGHT = 96;
export const DEFAULT_OVERSCAN_PX = 720;
export const MAX_IN_MEMORY_MESSAGES = 500;
export const TRIM_TARGET_MESSAGES = 400;
export const MAX_MEASURED_HEIGHT_ENTRIES = 1200;

export interface VirtualizableMessageLike {
  _id: string;
  content?: string | null;
  type?: string | null;
  isRecalled?: boolean;
  isPat?: boolean;
  isAction?: boolean;
  isEmoji?: boolean;
  emojiUrl?: string | null;
  isAudio?: boolean;
  replyTo?: unknown | null;
  userId?: { _id?: string | null } | string | null;
  metadata?: {
    isSystem?: boolean;
    systemKind?: string;
    imageUrl?: string | null;
  } | null;
  createdAt: string;
}

export interface RowHeightOptions {
  hasTimeDivider?: boolean;
  hasUnreadDivider?: boolean;
  isCompactWidth?: boolean;
}

function isLikelyJsonType(content: string, typeName: string): boolean {
  const trimmed = content.trimStart();
  if (!trimmed.startsWith('{')) return false;
  return trimmed.includes(`"${typeName}"`);
}

/**
 * 基于消息类型与文本长度估算单行高度，减少滚动占位跳变。
 */
export function estimateMessageRowHeight(
  msg: VirtualizableMessageLike,
  options?: RowHeightOptions
): number {
  let height = DEFAULT_ESTIMATED_ROW_HEIGHT;
  const content = typeof msg.content === 'string' ? msg.content : '';
  const userIdVal =
    typeof msg.userId === 'object' && msg.userId !== null ? msg.userId._id : msg.userId;

  if (msg.isRecalled) {
    height = 38;
  } else if (userIdVal === 'system' || msg.type === 'system' || msg.metadata?.isSystem === true) {
    height = msg.metadata?.systemKind === 'persona_deleted_cleanup' ? 76 : 42;
  } else if (msg.isPat === true || msg.isAction === true) {
    height = 42;
  } else if (msg.isEmoji && msg.emojiUrl) {
    height = 156;
  } else if (msg.type === 'image' || Boolean(msg.metadata?.imageUrl)) {
    height = options?.isCompactWidth ? 236 : 264;
  } else if (msg.type === 'code_bundle' || isLikelyJsonType(content, 'code_bundle')) {
    height = 172;
  } else if (
    isLikelyJsonType(content, 'gift') ||
    isLikelyJsonType(content, 'redpacket') ||
    isLikelyJsonType(content, 'random') ||
    isLikelyJsonType(content, 'fixed') ||
    isLikelyJsonType(content, 'personal')
  ) {
    height = 136;
  } else if (isLikelyJsonType(content, 'music')) {
    height = 132;
  } else if (msg.isAudio) {
    height = 98;
  } else {
    const charsPerLine = options?.isCompactWidth ? 18 : 30;
    let lineBreaks = 0;
    for (let i = 0; i < content.length; i++) {
      if (content.charCodeAt(i) === 10) lineBreaks++;
    }
    const wrappedLines = Math.max(1, Math.ceil(content.length / charsPerLine) + lineBreaks);
    const clampedLines = Math.min(wrappedLines, 24);
    height = 68 + clampedLines * 22;
  }

  if (msg.replyTo) {
    height += 46;
  }
  if (options?.hasTimeDivider) {
    height += 46;
  }
  if (options?.hasUnreadDivider) {
    height += 54;
  }

  return Math.max(32, Math.round(height));
}

/**
 * 写入 LRU 高度缓存并限制最大条目数，防止长会话内存持续增长。
 */
export function setCachedHeight(
  cache: Map<string, number>,
  key: string,
  height: number,
  maxEntries: number = MAX_MEASURED_HEIGHT_ENTRIES
): boolean {
  if (!key || !Number.isFinite(height) || height <= 0) return false;
  const rounded = Math.round(height);
  const existing = cache.get(key);
  if (existing !== undefined && Math.abs(existing - rounded) < 1) {
    // 刷新 LRU 位置
    cache.delete(key);
    cache.set(key, existing);
    return false;
  }
  if (existing !== undefined) {
    cache.delete(key);
  }
  cache.set(key, rounded);
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  return true;
}

export interface HeightMetricsResult {
  heights: number[];
  /** 前缀和数组，长度 = messages.length + 1，offsets[0] = 0，offsets[N] = totalHeight */
  offsets: number[];
  totalHeight: number;
}

export function buildMessageHeightMetrics<T extends VirtualizableMessageLike>(
  messages: readonly T[],
  heightCache: ReadonlyMap<string, number>,
  options?: {
    getKey?: (msg: T, index: number) => string;
    gapPx?: number;
    isCompactWidth?: boolean;
    getRowFlags?: (msg: T, index: number) => { hasTimeDivider?: boolean; hasUnreadDivider?: boolean };
  }
): HeightMetricsResult {
  const count = messages.length;
  const gapPx = options?.gapPx ?? 0;
  const heights = new Array<number>(count);
  const offsets = new Array<number>(count + 1);
  offsets[0] = 0;

  let total = 0;
  for (let i = 0; i < count; i++) {
    const msg = messages[i];
    const key = options?.getKey ? options.getKey(msg, i) : msg._id;
    const cached = heightCache.get(key);
    const flags = options?.getRowFlags ? options.getRowFlags(msg, i) : undefined;
    const rowHeight =
      cached !== undefined && Number.isFinite(cached) && cached > 0
        ? cached
        : estimateMessageRowHeight(msg, {
            hasTimeDivider: flags?.hasTimeDivider,
            hasUnreadDivider: flags?.hasUnreadDivider,
            isCompactWidth: options?.isCompactWidth,
          });
    const effectiveHeight = i < count - 1 ? rowHeight + gapPx : rowHeight;
    heights[i] = effectiveHeight;
    total += effectiveHeight;
    offsets[i + 1] = total;
  }

  return { heights, offsets, totalHeight: total };
}

/**
 * 二分查找首个 bottom > targetOffset 的消息索引。
 */
export function findIndexAtOffset(offsets: readonly number[], targetOffset: number): number {
  const count = Math.max(0, offsets.length - 1);
  if (count === 0) return 0;
  if (targetOffset <= 0) return 0;
  const total = offsets[count];
  if (targetOffset >= total) return count - 1;

  let low = 0;
  let high = count - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (offsets[mid + 1] <= targetOffset) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

export interface VirtualWindowInput {
  count: number;
  offsets: readonly number[];
  totalHeight: number;
  scrollTop: number;
  viewportHeight: number;
  threshold?: number;
  overscanPx?: number;
  forcedIncludeIndex?: number | null;
}

export interface VirtualWindowResult {
  isVirtualized: boolean;
  startIndex: number;
  /** 闭区间结束索引（包含 endIndex） */
  endIndex: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  totalHeight: number;
}

export function computeVirtualWindow(input: VirtualWindowInput): VirtualWindowResult {
  const {
    count,
    offsets,
    totalHeight,
    scrollTop,
    viewportHeight,
    threshold = VIRTUALIZATION_THRESHOLD,
    overscanPx = DEFAULT_OVERSCAN_PX,
    forcedIncludeIndex = null,
  } = input;

  if (count <= 0) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: -1,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      totalHeight: 0,
    };
  }

  // 小列表直接全量渲染，零虚拟化开销
  if (count <= threshold || viewportHeight <= 0) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: count - 1,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      totalHeight: Math.max(0, totalHeight),
    };
  }

  const safeScrollTop = Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0);
  const safeViewport = Math.max(1, Number.isFinite(viewportHeight) ? viewportHeight : 0);
  const safeOverscan = Math.max(0, overscanPx);

  const visibleStart = Math.max(0, safeScrollTop - safeOverscan);
  const visibleEnd = safeScrollTop + safeViewport + safeOverscan;

  let startIndex = findIndexAtOffset(offsets, visibleStart);
  let endIndex = findIndexAtOffset(offsets, visibleEnd);

  // 确保强制包含的目标消息（例如引用跳转、未读红线、置顶定位）在当前窗口内
  if (
    typeof forcedIncludeIndex === 'number' &&
    Number.isInteger(forcedIncludeIndex) &&
    forcedIncludeIndex >= 0 &&
    forcedIncludeIndex < count
  ) {
    const paddedStart = Math.max(0, forcedIncludeIndex - 2);
    const paddedEnd = Math.min(count - 1, forcedIncludeIndex + 2);
    if (paddedStart < startIndex) startIndex = paddedStart;
    if (paddedEnd > endIndex) endIndex = paddedEnd;
  }

  // 边界兜底，保证窗口合法且至少包含一条消息
  startIndex = Math.max(0, Math.min(startIndex, count - 1));
  endIndex = Math.max(startIndex, Math.min(endIndex, count - 1));

  const topSpacerHeight = Math.max(0, offsets[startIndex] ?? 0);
  const endOffset = offsets[endIndex + 1] ?? totalHeight;
  const bottomSpacerHeight = Math.max(0, totalHeight - endOffset);

  return {
    isVirtualized: true,
    startIndex,
    endIndex,
    topSpacerHeight,
    bottomSpacerHeight,
    totalHeight: Math.max(0, totalHeight),
  };
}

/**
 * 计算将指定索引消息居中显示的 scrollTop（按容器可滚范围裁剪）。
 */
export function computeCenteredScrollTop(
  offsets: readonly number[],
  heights: readonly number[],
  index: number,
  viewportHeight: number
): number {
  const count = heights.length;
  if (count === 0 || index < 0 || index >= count) return 0;
  const totalHeight = offsets[count] ?? 0;
  const maxScrollTop = Math.max(0, totalHeight - Math.max(0, viewportHeight));
  const rowTop = offsets[index] ?? 0;
  const rowHeight = heights[index] ?? 0;
  const centered = rowTop - (viewportHeight - rowHeight) / 2;
  return Math.max(0, Math.min(maxScrollTop, centered));
}

export interface MemoryTrimResult<T> {
  messages: T[];
  trimmed: boolean;
  droppedCount: number;
  newOldestDate: string | null;
}

/**
 * 仅在用户停留在底部时对超限历史消息做滑窗内存裁剪（已归档至 IndexedDB，可上滑无缝恢复）。
 */
export function trimMessagesForMemory<T extends { createdAt: string }>(
  messages: T[],
  options: {
    isAtBottom: boolean;
    maxMessages?: number;
    targetCount?: number;
  }
): MemoryTrimResult<T> {
  const maxMessages = options.maxMessages ?? MAX_IN_MEMORY_MESSAGES;
  const targetCount = Math.min(maxMessages, Math.max(1, options.targetCount ?? TRIM_TARGET_MESSAGES));

  if (!options.isAtBottom || messages.length <= maxMessages) {
    return {
      messages,
      trimmed: false,
      droppedCount: 0,
      newOldestDate: messages.length > 0 ? messages[0].createdAt : null,
    };
  }

  const droppedCount = messages.length - targetCount;
  const next = messages.slice(droppedCount);
  return {
    messages: next,
    trimmed: true,
    droppedCount,
    newOldestDate: next.length > 0 ? next[0].createdAt : null,
  };
}

/**
 * 高并发突发消息批量合并：单次 state 更新内按序去重与乐观替换，避免多帧连环重渲染。
 */
export function batchReconcileIncomingMessages<T>(
  prev: T[],
  incomingBatch: readonly T[],
  options: {
    getId: (item: T) => string;
    getClientId: (item: T) => string | null;
    merge?: (existing: T, incoming: T) => T;
  }
): T[] {
  if (!incomingBatch || incomingBatch.length === 0) return prev;
  let current = prev;
  for (let i = 0; i < incomingBatch.length; i++) {
    current = reconcileIncomingMessage(current, incomingBatch[i], options);
  }
  return current;
}

/**
 * 根据消息数组与缓存计算某次窗口变化时可视区上方高度增量（用于消除历史行异步重测导致的滚动跳动）。
 */
export function computeHeightDeltaAboveIndex(
  updates: ReadonlyArray<{ index: number; prevHeight: number; nextHeight: number }>,
  anchorIndex: number
): number {
  let delta = 0;
  for (let i = 0; i < updates.length; i++) {
    const item = updates[i];
    if (item.index < anchorIndex) {
      delta += item.nextHeight - item.prevHeight;
    }
  }
  return delta;
}
