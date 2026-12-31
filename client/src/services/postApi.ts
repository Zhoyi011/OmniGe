// client/src/services/postApi.ts
// 动态 / 广场帖子与评论 API（Supabase，零 any）

import { getFastAuthUser, isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapDbPost } from './mappers';
import { personaApi } from './personaApi';
import { socketService } from './socket';
import { resolvePersonaNumber } from '../utils/personaNumber';
import {
  aggregateModerationStatus,
  type MediaModerationStatus,
  type ModeratedImageItem,
} from './moderationService';
import { statsApi } from './statsApi';

export interface PostComment {
  _id: string;
  postId: string;
  userId: string;
  content: string;
  createdAt: string;
  personaId?: {
    _id: string;
    name: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string | null;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number;
  };
}

export interface Post {
  _id: string;
  content: string;
  images?: string[];
  imageItems?: ModeratedImageItem[];
  moderationStatus?: MediaModerationStatus;
  moderationMeta?: Record<string, unknown>;
  userId: {
    _id: string;
    username: string;
    avatar?: string;
  };
  personaId?: {
    _id: string;
    name: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string;
    equipped?: { avatarFrame?: string | { name?: string; image?: string } };
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
  };
  likes: string[];
  likeCount: number;
  commentCount: number;
  isLiked?: boolean;
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

interface RawAvatarFrameObject {
  image?: string;
  name?: string;
}

interface RawCommentPersona {
  id: string;
  name?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  category?: string | null;
  role_mode?: string | null;
  ai_origin?: string | null;
  instance_number?: number | null;
  same_name_number?: number | null;
  equipped?: {
    avatarFrame?: string | RawAvatarFrameObject | null;
  } | null;
}

interface RawPostCommentRow {
  id: string;
  post_id: string;
  user_id: string;
  content?: string | null;
  created_at: string;
  personas?: RawCommentPersona | null;
}

interface RawPostRow extends Record<string, unknown> {
  personas?: Record<string, unknown> | null;
}

const POST_SELECT =
  '*, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped), post_likes(user_id)';

const COMMENT_SELECT =
  'id, post_id, user_id, content, created_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped)';

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 服务未配置，请检查环境变量');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('请先登录后再继续操作');
  }
  return user;
}

function mapCommentPersona(
  p: RawCommentPersona | null | undefined
): PostComment['personaId'] {
  if (!p) return undefined;
  const frame = p.equipped?.avatarFrame;
  const pCategory: 'public' | 'original' | 'ai' =
    p.category === 'ai' || p.category === 'original' || p.category === 'public'
      ? p.category
      : p.role_mode === 'oc'
      ? 'original'
      : 'public';
  const pAiOrigin: 'public' | 'original' | null =
    pCategory === 'ai' ? (p.ai_origin === 'public' ? 'public' : 'original') : null;
  const resolvedNum = resolvePersonaNumber({
    category: pCategory,
    roleMode: p.role_mode,
    aiOrigin: pAiOrigin,
    instanceNumber: p.instance_number,
    sameNameNumber: p.same_name_number,
  });
  return {
    _id: String(p.id),
    name: String(p.name || '旅人'),
    displayName: String(p.display_name || p.name || '旅人'),
    avatar: p.avatar_url || undefined,
    avatarFrame:
      typeof frame === 'string' ? frame : frame?.image || frame?.name || null,
    category: pCategory,
    roleMode: p.role_mode === 'oc' ? 'oc' : 'normal',
    aiOrigin: pAiOrigin,
    instanceNumber: resolvedNum,
    sameNameNumber: resolvedNum ?? undefined,
  };
}

function mapCommentRow(row: RawPostCommentRow): PostComment {
  return {
    _id: String(row.id),
    postId: String(row.post_id),
    userId: String(row.user_id),
    content: String(row.content || ''),
    createdAt: String(row.created_at),
    personaId: mapCommentPersona(row.personas),
  };
}

export const postApi = {
  createPost: async (personaId: string, content: string, images?: string[]) => {
    const res = await personaApi.addPost(personaId, content, images);
    return { success: true, post: res.posts?.[0] || null, posts: res.posts };
  },

  getSquarePosts: async (limit = 40, offset = 0) => {
    const user = await getFastAuthUser();
    const { data, error } = await supabase
      .from('posts')
      .select(POST_SELECT)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const posts = ((data || []) as RawPostRow[]).map((row) => {
      if (row.personas && typeof row.personas === 'object') {
        socketService.cachePersonaSummary(row.personas);
      }
      return mapDbPost(row, user?.id || null);
    });
    return { success: true, posts };
  },

  createModeratedPost: async (
    personaId: string,
    content: string,
    imageItems: ModeratedImageItem[] = []
  ) => {
    const user = await requireAuthUser();
    const urls = imageItems.map((item) => item.url).filter(Boolean);
    const initialStatus: MediaModerationStatus =
      imageItems.length > 0
        ? aggregateModerationStatus(imageItems.map((item) => item.status || 'safe'))
        : 'safe';

    const { data, error } = await supabase
      .from('posts')
      .insert({
        user_id: user.id,
        persona_id: personaId,
        content: content.trim(),
        images: urls,
        image_items: imageItems,
        moderation_status: initialStatus,
      })
      .select(POST_SELECT)
      .single();

    if (error) throw error;
    const post = mapDbPost(data as Record<string, unknown>, user.id);
    statsApi.settlePostExp({
      personaId,
      postId: post._id,
    });
    return {
      success: true,
      post,
    };
  },

  deletePost: async (postId: string) => {
    const user = await requireAuthUser();
    const { error } = await supabase
      .from('posts')
      .update({ is_deleted: true })
      .eq('id', postId)
      .eq('user_id', user.id);
    if (error) throw error;
    return { success: true };
  },

  getComments: async (postId: string): Promise<{ success: boolean; comments: PostComment[] }> => {
    const { data, error } = await supabase
      .from('post_comments')
      .select(COMMENT_SELECT)
      .eq('post_id', postId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(100);
    if (error) throw error;

    const comments: PostComment[] = ((data || []) as unknown as RawPostCommentRow[]).map(
      mapCommentRow
    );
    return { success: true, comments };
  },

  addComment: async (
    postId: string,
    personaId: string | null,
    content: string
  ): Promise<{ success: boolean; comment: PostComment }> => {
    const user = await requireAuthUser();
    const trimmed = content.trim();
    if (!trimmed) throw new Error('评论内容不能为空');

    const { data, error } = await supabase
      .from('post_comments')
      .insert({
        post_id: postId,
        user_id: user.id,
        persona_id: personaId || null,
        content: trimmed,
      })
      .select(COMMENT_SELECT)
      .single();
    if (error) throw error;

    return {
      success: true,
      comment: mapCommentRow(data as unknown as RawPostCommentRow),
    };
  },

  deleteComment: async (commentId: string) => {
    const user = await requireAuthUser();
    const { error } = await supabase
      .from('post_comments')
      .update({ is_deleted: true })
      .eq('id', commentId)
      .eq('user_id', user.id);
    if (error) throw error;
    return { success: true };
  },

  getPopularTags: async () => {
    const { data } = await supabase
      .from('posts')
      .select('content')
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(80);
    const tagCounts = new Map<string, number>();
    for (const p of (data || []) as Array<{ content?: string | null }>) {
      const matches = String(p.content || '').match(/#([^\s#]{1,24})/g) || [];
      for (const m of matches) {
        const tag = m.slice(1);
        tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }
    }
    const tags = Array.from(tagCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
    return { success: true, tags };
  },

  getPostsByTag: async (tagName: string, page = 1, limit = 20) => {
    const user = await requireAuthUser().catch(() => null);
    let query = supabase
      .from('posts')
      .select(POST_SELECT, { count: 'exact' })
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (tagName.trim()) {
      query = query.ilike('content', `%#${tagName.trim()}%`);
    }

    const { data, count, error } = await query;
    if (error) throw error;
    const posts = (data || []).map((row) => mapDbPost(row as Record<string, unknown>, user?.id));
    const total = count || posts.length;
    return {
      success: true,
      posts,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  },
};
