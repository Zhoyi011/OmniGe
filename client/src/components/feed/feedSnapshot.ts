// client/src/components/feed/feedSnapshot.ts
// 万物阁动态本地快照缓存：支持“秒开渲染 + 后台静默同步”

import type { FeedPost } from '../../services/friendApi';

const FEED_CACHE_PREFIX = 'omnige_feed_snapshot_v1:';
const TAGS_CACHE_KEY = 'omnige_feed_popular_tags_v1';
const MAX_CACHED_POSTS = 30;

export interface CachedPopularTag {
  name: string;
  count: number;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readFeedSnapshot(scopeKey: string): FeedPost[] | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(FEED_CACHE_PREFIX + scopeKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.posts)) return null;
    return parsed.posts as FeedPost[];
  } catch {
    return null;
  }
}

export function writeFeedSnapshot(scopeKey: string, posts: FeedPost[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(
      FEED_CACHE_PREFIX + scopeKey,
      JSON.stringify({
        updatedAt: Date.now(),
        posts: posts.slice(0, MAX_CACHED_POSTS),
      })
    );
  } catch {
    // 忽略配额溢出等本地缓存写入失败
  }
}

export function readPopularTagsSnapshot(): CachedPopularTag[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(TAGS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedPopularTag[]) : [];
  } catch {
    return [];
  }
}

export function writePopularTagsSnapshot(tags: CachedPopularTag[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(TAGS_CACHE_KEY, JSON.stringify(tags.slice(0, 12)));
  } catch {
    // ignore
  }
}

/**
 * 将 postApi 返回的 Post 统一映射为 FeedPost 结构，保证三视图共用一套卡片组件
 */
export function normalizeToFeedPost(raw: any): FeedPost {
  const ownerId =
    typeof raw?.userId === 'string'
      ? raw.userId
      : raw?.userId && typeof raw.userId === 'object'
      ? String(raw.userId._id || '')
      : undefined;

  return {
    _id: String(raw?._id || raw?.id || ''),
    userId: ownerId || undefined,
    content: String(raw?.content || ''),
    images: Array.isArray(raw?.images) ? raw.images : [],
    imageItems: Array.isArray(raw?.imageItems) ? raw.imageItems : undefined,
    moderationStatus: raw?.moderationStatus || 'safe',
    moderationMeta: raw?.moderationMeta || {},
    personaId: raw?.personaId
      ? {
          _id: String(raw.personaId._id || raw.personaId.id || ''),
          name: String(raw.personaId.name || '旅人'),
          displayName: String(raw.personaId.displayName || raw.personaId.name || '旅人'),
          avatar: raw.personaId.avatar,
          avatarFrame: raw.personaId.avatarFrame || null,
          category: raw.personaId.category,
          roleMode: raw.personaId.roleMode,
          aiOrigin: raw.personaId.aiOrigin,
          instanceNumber: raw.personaId.instanceNumber,
          sameNameNumber: raw.personaId.sameNameNumber,
          equipped: raw.personaId.equipped || null,
        }
      : undefined,
    likeCount: Number(raw?.likeCount ?? raw?.likesCount ?? raw?.likes?.length ?? 0),
    commentCount: Number(raw?.commentCount ?? raw?.commentsCount ?? 0),
    isLiked: Boolean(raw?.isLiked),
    createdAt: String(raw?.createdAt || new Date().toISOString()),
  };
}
