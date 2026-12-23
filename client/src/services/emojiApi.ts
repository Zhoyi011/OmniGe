// client/src/services/emojiApi.ts
// 表情包与分组云端持久化接口（Supabase + Cloudinary 无签名直传）

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { uploadEmojiToCloudinary } from './cloudinaryUpload';

export interface EmojiType {
  _id: string;
  userId: string;
  url: string;
  publicId: string;
  keywords: string[];
  categoryId: string | null;
  fileSize: number;
  width: number;
  height: number;
  mimeType: string;
  isGif: boolean;
  useCount: number;
  isFavorite: boolean;
  isBanned: boolean;
  createdAt: string;
}

export interface EmojiCategoryType {
  _id: string;
  userId: string;
  name: string;
  order: number;
  createdAt: string;
}

export interface GetCategoriesResponse {
  categories: EmojiCategoryType[];
  uncategorizedCount: number;
}

export interface GetMyEmojisResponse {
  emojis: EmojiType[];
  total: number;
  page: number;
  totalPages: number;
}

export interface UploadEmojiResponse {
  id: string;
  url: string;
  publicId: string;
  isGif: boolean;
  keywords: string[];
  fileSize?: number;
  width?: number;
  height?: number;
}

export type Emoji = EmojiType;
export type EmojiCategory = EmojiCategoryType;

const EMOJI_SELECT_COLS =
  'id,user_id,url,public_id,keywords,category_id,file_size,width,height,mime_type,is_gif,use_count,is_favorite,is_banned,created_at';
const EMOJI_CATEGORY_SELECT_COLS = 'id,user_id,name,sort_order,created_at';

function mapDbEmoji(row: Record<string, unknown>): EmojiType {
  return {
    _id: String(row.id),
    userId: String(row.user_id),
    url: String(row.url),
    publicId: String(row.public_id || ''),
    keywords: Array.isArray(row.keywords) ? (row.keywords as string[]) : [],
    categoryId: row.category_id ? String(row.category_id) : null,
    fileSize: Number(row.file_size ?? 0),
    width: Number(row.width ?? 128),
    height: Number(row.height ?? 128),
    mimeType: String(row.mime_type || 'image/png'),
    isGif: Boolean(row.is_gif),
    useCount: Number(row.use_count ?? 0),
    isFavorite: Boolean(row.is_favorite),
    isBanned: Boolean(row.is_banned),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapDbCategory(row: Record<string, unknown>): EmojiCategoryType {
  return {
    _id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    order: Number(row.sort_order ?? 0),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

async function requireUserId(): Promise<string> {
  if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('请先登录');
  return user.id;
}

export const getCategories = async (): Promise<GetCategoriesResponse> => {
  const userId = await requireUserId();
  const [{ data: cats, error }, { count: uncatCount }] = await Promise.all([
    supabase
      .from('emoji_categories')
      .select(EMOJI_CATEGORY_SELECT_COLS)
      .eq('user_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('emojis')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('category_id', null)
      .eq('is_banned', false),
  ]);

  if (error) throw error;
  return {
    categories: (cats || []).map((c) => mapDbCategory(c as unknown as Record<string, unknown>)),
    uncategorizedCount: uncatCount || 0,
  };
};

export const createCategory = async (name: string): Promise<EmojiCategoryType> => {
  const userId = await requireUserId();
  const { count } = await supabase
    .from('emoji_categories')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  const { data, error } = await supabase
    .from('emoji_categories')
    .insert({
      user_id: userId,
      name: name.trim(),
      sort_order: (count || 0) + 1,
    })
    .select(EMOJI_CATEGORY_SELECT_COLS)
    .single();

  if (error) throw error;
  return mapDbCategory(data as unknown as Record<string, unknown>);
};

export const updateCategory = async (
  categoryId: string,
  name: string
): Promise<EmojiCategoryType> => {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('emoji_categories')
    .update({ name: name.trim() })
    .eq('id', categoryId)
    .eq('user_id', userId)
    .select(EMOJI_CATEGORY_SELECT_COLS)
    .single();

  if (error) throw error;
  return mapDbCategory(data as unknown as Record<string, unknown>);
};

export const deleteCategory = async (categoryId?: string): Promise<{ message: string }> => {
  if (!categoryId) return { message: '已取消' };
  const userId = await requireUserId();
  const { error } = await supabase
    .from('emoji_categories')
    .delete()
    .eq('id', categoryId)
    .eq('user_id', userId);
  if (error) throw error;
  return { message: '分组已删除' };
};

export const uploadEmoji = async (
  file: File,
  categoryId?: string | null
): Promise<UploadEmojiResponse> => {
  const userId = await requireUserId();
  const uploaded = await uploadEmojiToCloudinary(file);
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const keywords = baseName ? [baseName] : [];

  const { data, error } = await supabase
    .from('emojis')
    .insert({
      user_id: userId,
      category_id: categoryId || null,
      url: uploaded.url,
      public_id: uploaded.publicId || '',
      keywords,
      mime_type: file.type || 'image/png',
      file_size: uploaded.bytes || file.size,
      width: uploaded.width || 128,
      height: uploaded.height || 128,
      is_gif: uploaded.isGif || file.type.includes('gif'),
    })
    .select(EMOJI_SELECT_COLS)
    .single();

  if (error) throw error;
  const mapped = mapDbEmoji(data as unknown as Record<string, unknown>);
  return {
    id: mapped._id,
    url: mapped.url,
    publicId: mapped.publicId,
    isGif: mapped.isGif,
    keywords: mapped.keywords,
    fileSize: mapped.fileSize,
    width: mapped.width,
    height: mapped.height,
  };
};

export const batchUploadEmojis = async (
  files: File[],
  categoryId?: string | null
): Promise<{ emojis: UploadEmojiResponse[] }> => {
  const emojis = await Promise.all(
    files.slice(0, 10).map((f) => uploadEmoji(f, categoryId))
  );
  return { emojis };
};

export const getMyEmojis = async (params: {
  page?: number;
  limit?: number;
  categoryId?: string | null;
  sortBy?: 'recent' | 'favorite' | 'most-used';
}): Promise<GetMyEmojisResponse> => {
  const userId = await requireUserId();
  const page = params.page || 1;
  const limit = params.limit || 40;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let query = supabase
    .from('emojis')
    .select(EMOJI_SELECT_COLS, { count: 'exact' })
    .eq('user_id', userId)
    .eq('is_banned', false);

  if (params.categoryId === 'uncategorized') {
    query = query.is('category_id', null);
  } else if (params.categoryId) {
    query = query.eq('category_id', params.categoryId);
  }

  if (params.sortBy === 'favorite') {
    query = query.eq('is_favorite', true).order('created_at', { ascending: false });
  } else if (params.sortBy === 'most-used') {
    query = query.order('use_count', { ascending: false });
  } else {
    query = query.order('created_at', { ascending: false });
  }

  const { data, count, error } = await query.range(from, to);
  if (error) throw error;

  const total = count || 0;
  return {
    emojis: (data || []).map((row) => mapDbEmoji(row as unknown as Record<string, unknown>)),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
};

export const getFrequentEmojis = async (): Promise<{ emojis: EmojiType[] }> => {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('emojis')
    .select(EMOJI_SELECT_COLS)
    .eq('user_id', userId)
    .eq('is_banned', false)
    .order('use_count', { ascending: false })
    .limit(24);
  if (error) throw error;
  return { emojis: (data || []).map((r) => mapDbEmoji(r as unknown as Record<string, unknown>)) };
};

export const getFavoriteEmojis = async (): Promise<{ emojis: EmojiType[] }> => {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('emojis')
    .select(EMOJI_SELECT_COLS)
    .eq('user_id', userId)
    .eq('is_favorite', true)
    .eq('is_banned', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return { emojis: (data || []).map((r) => mapDbEmoji(r as unknown as Record<string, unknown>)) };
};

export const updateEmoji = async (
  emojiId: string,
  updates: { categoryId?: string | null; keywords?: string[]; isFavorite?: boolean }
): Promise<EmojiType> => {
  const userId = await requireUserId();
  const payload: Record<string, unknown> = {};
  if (updates.categoryId !== undefined) payload.category_id = updates.categoryId;
  if (updates.keywords !== undefined) payload.keywords = updates.keywords;
  if (updates.isFavorite !== undefined) payload.is_favorite = updates.isFavorite;

  const { data, error } = await supabase
    .from('emojis')
    .update(payload)
    .eq('id', emojiId)
    .eq('user_id', userId)
    .select(EMOJI_SELECT_COLS)
    .single();
  if (error) throw error;
  return mapDbEmoji(data as unknown as Record<string, unknown>);
};

export const deleteEmoji = async (emojiId?: string): Promise<{ message: string }> => {
  if (!emojiId) return { message: '已删除' };
  const userId = await requireUserId();
  const { error } = await supabase
    .from('emojis')
    .delete()
    .eq('id', emojiId)
    .eq('user_id', userId);
  if (error) throw error;
  return { message: '表情已删除' };
};

export const batchDeleteEmojis = async (emojiIds?: string[]): Promise<{ message: string }> => {
  if (!emojiIds || emojiIds.length === 0) return { message: '未选择表情' };
  const userId = await requireUserId();
  const { error } = await supabase
    .from('emojis')
    .delete()
    .in('id', emojiIds)
    .eq('user_id', userId);
  if (error) throw error;
  return { message: `已删除 ${emojiIds.length} 个表情` };
};

export const searchEmojis = async (q: string): Promise<{ emojis: EmojiType[] }> => {
  const userId = await requireUserId();
  const queryText = q.trim().toLowerCase();
  const { data, error } = await supabase
    .from('emojis')
    .select(EMOJI_SELECT_COLS)
    .eq('user_id', userId)
    .eq('is_banned', false)
    .order('use_count', { ascending: false });
  if (error) throw error;

  const list = (data || []).map((r) => mapDbEmoji(r as unknown as Record<string, unknown>));
  return {
    emojis: queryText
      ? list.filter((e) => e.keywords.some((k) => k.toLowerCase().includes(queryText)))
      : list,
  };
};

export const reportEmoji = async (emojiId?: string, reason?: string): Promise<{ message: string }> => {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('请先登录后再提交举报');
  }
  const { error } = await supabase.from('feedbacks').insert({
    user_id: user.id,
    type: 'complaint',
    title: `表情举报 ${emojiId || ''}`,
    content: reason || '用户提交表情举报',
    severity: 'low',
  });
  if (error) throw error;
  return { message: '举报已记录，感谢反馈' };
};

export const incrementEmojiUse = async (emojiId?: string): Promise<{ success: boolean }> => {
  if (!emojiId) return { success: true };
  const { data: current } = await supabase
    .from('emojis')
    .select('use_count')
    .eq('id', emojiId)
    .maybeSingle();
  if (current) {
    await supabase
      .from('emojis')
      .update({ use_count: Number(current.use_count ?? 0) + 1 })
      .eq('id', emojiId);
  }
  return { success: true };
};
