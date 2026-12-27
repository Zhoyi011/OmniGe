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
interface RawFeedPostPersonaInput {
  _id?: unknown;
  id?: unknown;
  name?: unknown;
  displayName?: unknown;
  avatar?: string;
  avatarFrame?: string | null;
  category?: FeedPost['personaId'] extends infer P
    ? P extends { category?: infer C }
      ? C
      : never
    : never;
  roleMode?: FeedPost['personaId'] extends infer P
    ? P extends { roleMode?: infer R }
      ? R
      : never
    : never;
  aiOrigin?: FeedPost['personaId'] extends infer P
    ? P extends { aiOrigin?: infer A }
      ? A
      : never
    : never;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
  equipped?: NonNullable<FeedPost['personaId']>['equipped'];
}

export interface RawFeedPostInput {
  _id?: unknown;
  id?: unknown;
  userId?: string | { _id?: unknown } | null;
  content?: unknown;
  images?: unknown;
  imageItems?: unknown;
  moderationStatus?: FeedPost['moderationStatus'];
  moderationMeta?: FeedPost['moderationMeta'];
  personaId?: RawFeedPostPersonaInput | null;
  likeCount?: number | string | null;
  likesCount?: number | string | null;
  likes?: unknown[] | null;
  commentCount?: number | string | null;
  commentsCount?: number | string | null;
  isLiked?: unknown;
  createdAt?: unknown;
}

export function normalizeToFeedPost(raw: RawFeedPostInput | unknown): FeedPost {
  const input = (raw && typeof raw === 'object' ? raw : {}) as RawFeedPostInput;
  const ownerId =
    typeof input.userId === 'string'
      ? input.userId
      : input.userId && typeof input.userId === 'object'
      ? String(input.userId._id || '')
      : undefined;

  return {
    _id: String(input._id || input.id || ''),
    userId: ownerId || undefined,
    content: String(input.content || ''),
    images: Array.isArray(input.images) ? (input.images as string[]) : [],
    imageItems: Array.isArray(input.imageItems)
      ? (input.imageItems as FeedPost['imageItems'])
      : undefined,
    moderationStatus: input.moderationStatus || 'safe',
    moderationMeta: input.moderationMeta || {},
    personaId: input.personaId
      ? {
          _id: String(input.personaId._id || input.personaId.id || ''),
          name: String(input.personaId.name || '旅人'),
          displayName: String(input.personaId.displayName || input.personaId.name || '旅人'),
          avatar: input.personaId.avatar,
          avatarFrame: input.personaId.avatarFrame || null,
          category: input.personaId.category,
          roleMode: input.personaId.roleMode,
          aiOrigin: input.personaId.aiOrigin,
          instanceNumber: input.personaId.instanceNumber,
          sameNameNumber: input.personaId.sameNameNumber,
          equipped: input.personaId.equipped || null,
        }
      : undefined,
    likeCount: Number(
      input.likeCount ?? input.likesCount ?? (Array.isArray(input.likes) ? input.likes.length : 0)
    ),
    commentCount: Number(input.commentCount ?? input.commentsCount ?? 0),
    isLiked: Boolean(input.isLiked),
    createdAt: String(input.createdAt || new Date().toISOString()),
  };
}
