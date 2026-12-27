// client/src/utils/mediaCacheLogic.ts
// 本地图片与压缩结果持久化缓存纯逻辑：容量限制、LRU/TTL 淘汰、安全门禁与状态联动校验

import type { MediaModerationStatus } from '../services/moderationService';
import {
  isAllowedRasterMime,
  isSafeRasterDataUrl,
  normalizeRasterMime,
} from './imageCompressionHelpers';

export const MEDIA_CACHE_MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 50MB 总容量上限
export const MEDIA_CACHE_MAX_ENTRIES = 300; // 最多保留 300 条记录
export const MEDIA_CACHE_MAX_ENTRY_BYTES = 550 * 1024; // 单条最大 ~550KB
export const MEDIA_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 天过期
export const MEDIA_CACHE_TOUCH_DEBOUNCE_MS = 60 * 1000; // 访问时间节流写回

export type MediaCachePartition = 'compressed' | 'media';

export interface CompressedCacheEntry {
  cacheKey: string;
  fingerprint: string;
  precheckDataUrl: string;
  storageDataUrl: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  createdAt: number;
  lastAccessedAt: number;
  expiresAt: number;
}

export interface MediaDisplayCacheEntry {
  cacheKey: string;
  sourceUrl: string;
  dataUrl: string;
  mimeType: string;
  byteSize: number;
  moderationStatus: MediaModerationStatus;
  roomId?: string;
  targetId?: string;
  userId?: string;
  isHighSensitive?: boolean;
  isPrivateOrPersonal?: boolean;
  isRecalled?: boolean;
  isDeleted?: boolean;
  createdAt: number;
  lastAccessedAt: number;
  expiresAt: number;
}

export interface MediaCacheAccessContext {
  currentUserId?: string | null;
  roomAllowsSensitive?: boolean;
  liveStatus?: MediaModerationStatus;
  liveIsRecalled?: boolean;
  liveIsDeleted?: boolean;
  now?: number;
}

export interface MediaCacheAccessDecision {
  allowed: boolean;
  shouldEvict: boolean;
  reason?: string;
}

export function buildCompressedCacheKey(fingerprint: string): string {
  return `cmp::${fingerprint.trim()}`;
}

export function buildMediaCacheKey(params: {
  sourceKey: string;
  roomId?: string;
  targetId?: string;
}): string {
  const cleanSource = params.sourceKey.trim();
  const scope = params.targetId?.trim() || params.roomId?.trim() || 'global';
  // 使用稳定轻量摘要避免超长 DataURL 直接作为 IndexedDB 主键
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < cleanSource.length; i += 1) {
    const ch = cleanSource.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const digest = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
  return `med::${scope}::${cleanSource.length}:${digest}`;
}

export function canStoreMediaCacheEntry(input: {
  mimeType?: string;
  dataUrl?: string;
  byteSize: number;
  moderationStatus?: MediaModerationStatus;
  isHighSensitive?: boolean;
  isRecalled?: boolean;
  isDeleted?: boolean;
}): boolean {
  if (input.isRecalled || input.isDeleted) return false;
  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) return false;
  if (input.byteSize > MEDIA_CACHE_MAX_ENTRY_BYTES) return false;

  const normMime = normalizeRasterMime(input.mimeType);
  if (!isAllowedRasterMime(normMime)) return false;

  if (!isSafeRasterDataUrl(input.dataUrl, MEDIA_CACHE_MAX_ENTRY_BYTES * 2)) {
    return false;
  }

  // 非高敏允许态的 blocked 图严禁落本地缓存
  if (input.moderationStatus === 'blocked' && !input.isHighSensitive) {
    return false;
  }
  // pending 未审完成状态不缓存为已加速显示资产
  if (input.moderationStatus === 'pending') {
    return false;
  }

  return true;
}

export function canServeCachedMedia(
  entry: Pick<
    MediaDisplayCacheEntry,
    | 'dataUrl'
    | 'mimeType'
    | 'moderationStatus'
    | 'userId'
    | 'isHighSensitive'
    | 'isPrivateOrPersonal'
    | 'isRecalled'
    | 'isDeleted'
    | 'expiresAt'
  >,
  ctx: MediaCacheAccessContext = {}
): MediaCacheAccessDecision {
  const now = ctx.now ?? Date.now();
  if (entry.expiresAt <= now) {
    return { allowed: false, shouldEvict: true, reason: 'expired' };
  }
  if (!isAllowedRasterMime(entry.mimeType) || !isSafeRasterDataUrl(entry.dataUrl, MEDIA_CACHE_MAX_ENTRY_BYTES * 2)) {
    return { allowed: false, shouldEvict: true, reason: 'invalid_format' };
  }
  if (entry.isDeleted || entry.isRecalled || ctx.liveIsDeleted || ctx.liveIsRecalled) {
    return { allowed: false, shouldEvict: true, reason: 'recalled_or_deleted' };
  }

  const effectiveStatus = ctx.liveStatus ?? entry.moderationStatus;
  if (effectiveStatus === 'pending') {
    return { allowed: false, shouldEvict: false, reason: 'moderation_pending' };
  }
  if (effectiveStatus === 'blocked') {
    const allowedInRoom = Boolean(ctx.roomAllowsSensitive && entry.isHighSensitive);
    if (!allowedInRoom) {
      return { allowed: false, shouldEvict: true, reason: 'blocked_or_policy_tightened' };
    }
  }

  if (entry.isPrivateOrPersonal && entry.userId) {
    if (!ctx.currentUserId || ctx.currentUserId !== entry.userId) {
      return { allowed: false, shouldEvict: false, reason: 'user_mismatch' };
    }
  }

  return { allowed: true, shouldEvict: false };
}

export interface EvictionCandidate {
  cacheKey: string;
  byteSize: number;
  lastAccessedAt: number;
  expiresAt: number;
}

export function selectLruEvictionKeys(
  candidates: readonly EvictionCandidate[],
  incomingBytes: number,
  now = Date.now(),
  limits: { maxBytes?: number; maxEntries?: number } = {}
): string[] {
  const maxBytes = limits.maxBytes ?? MEDIA_CACHE_MAX_TOTAL_BYTES;
  const maxEntries = limits.maxEntries ?? MEDIA_CACHE_MAX_ENTRIES;

  const keysToDelete: string[] = [];
  const surviving: EvictionCandidate[] = [];

  for (const item of candidates) {
    if (item.expiresAt <= now) {
      keysToDelete.push(item.cacheKey);
    } else {
      surviving.push(item);
    }
  }

  let totalBytes = surviving.reduce((sum, item) => sum + Math.max(0, item.byteSize), 0);
  let totalCount = surviving.length;

  // 按最近访问时间升序排列，优先淘汰最久未使用条目
  surviving.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

  for (const item of surviving) {
    const exceedsBytes = totalBytes + incomingBytes > maxBytes;
    const exceedsCount = totalCount + 1 > maxEntries;
    if (!exceedsBytes && !exceedsCount) break;
    keysToDelete.push(item.cacheKey);
    totalBytes = Math.max(0, totalBytes - Math.max(0, item.byteSize));
    totalCount = Math.max(0, totalCount - 1);
  }

  return keysToDelete;
}

export function shouldDebounceTouch(
  lastAccessedAt: number,
  now = Date.now(),
  debounceMs = MEDIA_CACHE_TOUCH_DEBOUNCE_MS
): boolean {
  return now - lastAccessedAt < debounceMs;
}
