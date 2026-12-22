// client/src/services/api.ts
// 万物阁 (OmniGe) — 纯前端 Serverless 生产 API 层（Supabase + Cloudinary + Edge Functions）

import { DEFAULT_AVATAR_URL } from '../constants/assets';
import {
  getFastAuthUser,
  getSupabaseKeepaliveCredentials,
  isSupabaseConfigured,
  mapSupabaseUserToAppUser,
  supabase,
} from '../lib/supabase';
import {
  getCloudinaryConfig,
  uploadAvatarToCloudinary,
  uploadPostImageToCloudinary,
} from './cloudinaryUpload';
import {
  mapDbFeedback,
  mapDbMessage,
  mapDbPersona,
  mapDbPost,
  mapDbRoom,
  mapDbVoiceRoom,
} from './mappers';
import { personaApi } from './personaApi';
import { translateApi } from './translateApi';
import { userApi } from './userApi';
import { inviteApi } from './inviteApi';
import { socketService } from './socket';
import { normalizeBannedWords } from '../utils/bannedWordFilter';
import {
  formatMessageSenderWithNumber,
  formatPersonaNameWithNumber,
  resolvePersonaNumber,
} from '../utils/personaNumber';
import type { MediaModerationStatus, ModeratedImageItem } from './moderationService';
import type { SpeechStyleConfig } from '../types/ai';
import { recordClientLog } from './clientLogService';
import {
  buildRoomPushRequestBody,
  chunkPushTargetUserIds,
  extractRoomPushTargetUserIds,
  isValidPushUuid,
} from './fcmPushHelpers';

export type { SpeechStyleConfig };

export const API_BASE = '';
export const SERVER_URL = '';

export const buildFullUrl = (url: string): string => url || '';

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

// 仅保留类型/签名兼容导出，避免任何孤立模块编译报错
export const fetchWithAuth = async (_url: string, _options: RequestInit = {}) => {
  return new Response(JSON.stringify({ success: false, message: '请使用 Supabase 客户端接口' }), {
    status: 410,
    headers: { 'Content-Type': 'application/json' },
  });
};

export async function request<T>(
  _endpoint: string,
  _options: RequestInit & { silent?: boolean; timeout?: number } = {}
): Promise<T> {
  throw new Error('传统服务端 REST 接口已下线，请改用 Supabase 服务方法');
}

// ========== Cloudinary 无签名直传 API ==========
export const uploadApi = {
  uploadUserAvatar: async (
    file: File | Blob | string
  ): Promise<{ success: boolean; avatar: string; publicId?: string; message: string }> => {
    const result = await uploadAvatarToCloudinary(file, 'user');
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('profiles').update({ avatar_url: result.url }).eq('id', user.id);
      }
    } catch {
      // 允许单独预览上传
    }
    return {
      success: true,
      avatar: result.url,
      publicId: result.publicId,
      message: '头像已上传至云端',
    };
  },

  deleteUserAvatar: async (): Promise<{ success: boolean; message: string }> => {
    const user = await requireAuthUser();
    const { error } = await supabase.from('profiles').update({ avatar_url: '' }).eq('id', user.id);
    if (error) throw error;
    return { success: true, message: '已恢复默认头像' };
  },

  uploadPersonaAvatar: async (
    personaId: string,
    file: File | Blob | string
  ): Promise<{ success: boolean; avatar: string; publicId?: string; message: string }> => {
    const result = await uploadAvatarToCloudinary(file, 'persona');
    if (
      personaId &&
      personaId !== 'temp' &&
      personaId !== 'room' &&
      /^[0-9a-f-]{36}$/i.test(personaId)
    ) {
      await supabase.from('personas').update({ avatar_url: result.url }).eq('id', personaId);
    }
    return {
      success: true,
      avatar: result.url,
      publicId: result.publicId,
      message: '角色头像已上传至云端',
    };
  },

  deletePersonaAvatar: async (personaId: string): Promise<{ success: boolean; message: string }> => {
    if (/^[0-9a-f-]{36}$/i.test(personaId)) {
      const { error } = await supabase
        .from('personas')
        .update({ avatar_url: '' })
        .eq('id', personaId);
      if (error) throw error;
    }
    return { success: true, message: '已重置角色头像' };
  },

  uploadPostImage: async (
    file: File | Blob | string
  ): Promise<{ success: boolean; url: string; publicId?: string; message: string }> => {
    const result = await uploadPostImageToCloudinary(file);
    return {
      success: true,
      url: result.url,
      publicId: result.publicId,
      message: '配图已上传至云端',
    };
  },

  uploadAudio: async (
    audioBlob: Blob
  ): Promise<{ success: boolean; url: string; message: string }> => {
    const { cloudName, uploadPreset } = getCloudinaryConfig();
    const formData = new FormData();
    formData.append('file', audioBlob, `voice-${Date.now()}.webm`);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', 'omnige/audio');

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
      method: 'POST',
      body: formData,
    });
    const payload = (await response.json().catch(() => ({}))) as {
      secure_url?: string;
      url?: string;
      error?: { message?: string };
    };
    const url = payload.secure_url || payload.url || '';
    if (!response.ok || !url) {
      throw new Error(payload.error?.message || '语音消息上传失败');
    }
    return {
      success: true,
      url,
      message: '语音已上传至云端',
    };
  },

  deleteAudio: async (_audioUrl: string): Promise<{ success: boolean; message: string }> => ({
    success: true,
    message: '已移除语音消息',
  }),
};

// ========== 类型定义 ==========
export interface ReferralRecord {
  _id: string;
  username: string;
  email: string;
  createdAt: string;
}

export interface LoginResponse {
  message: string;
  token: string;
  user: User;
  needsInvite?: boolean;
}

export interface User {
  _id: string;
  username: string;
  email: string;
  displayName?: string;
  avatar?: string;
  role: 'owner' | 'super_admin' | 'admin' | 'user';
  status: 'active' | 'banned' | 'muted' | 'online' | 'away';
  frozenUntil?: string | null;
  freezeReason?: string | null;
  hasAccess: boolean;
  coins: number;
  diamonds: number;
  paidDiamonds?: number;
  freeDiamonds?: number;
  rechargeDiamonds?: number;
  theme: string;
  notifications: boolean;
  soundEnabled: boolean;
  defaultTranslate: string;
  createdAt: string;
  lastLogin?: string;
  loginStreak?: number;
  dailyDiamondStreak?: number;
  birthday?: string | null;
  zodiac?: string;
  onboarded?: boolean;
  onboardingStep?: number;
  isTourCompleted?: boolean;
  groupTourCompleted?: boolean;
  activePersonaId?: string;
  myReferralCode?: string;
  referredBy?: string;
  referralCount?: number;
  referralEarnings?: number;
  equippedItems?: {
    avatarFrame?: string;
    ring?: string;
    relationshipCard?: string;
  };
  stats?: {
    totalMessages: number;
    totalRooms: number;
    totalPersonas: number;
  };
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'auto';
  notifications: boolean;
  soundEnabled: boolean;
  defaultTranslate: 'off' | 'simplified' | 'traditional';
}

export interface Room {
  _id: string;
  name: string;
  description?: string;
  avatar?: string;
  announcement?: string;
  createdBy?: string;
  creatorUserId?: string;
  creatorPersonaId?: string;
  creatorName?: string;
  creatorAvatar?: string;
  createdAt: string;
  updatedAt?: string;
  isPublic?: boolean;
  requireApproval?: boolean;
  isActive?: boolean;
  messageCount?: number;
  unreadCount?: number;
  hasUnreadMention?: boolean;
  unreadMentionCount?: number;
  memberCount?: number;
  onlineCount?: number;
  inviteCode?: string;
  pinnedMessages?: any[];
  headerBg?: string;
  accentColor?: string;
  bannedWords?: string[];
  lastMessage?: {
    _id?: string;
    content: string;
    senderName: string;
    createdAt: string;
    isAction?: boolean;
    isRecalled?: boolean;
  };
}

export function formatRoomLastMessagePreview(raw: {
  content?: string | null;
  is_action?: boolean;
  is_recalled?: boolean;
  is_emoji?: boolean;
  is_audio?: boolean;
  isAction?: boolean;
  isRecalled?: boolean;
  isEmoji?: boolean;
  isAudio?: boolean;
}): string {
  const isRecalled = Boolean(raw.is_recalled ?? raw.isRecalled);
  if (isRecalled) return '撤回了一条消息';
  const isEmoji = Boolean(raw.is_emoji ?? raw.isEmoji);
  if (isEmoji) return '[表情]';
  const isAudio = Boolean(raw.is_audio ?? raw.isAudio);
  if (isAudio) return '[语音消息]';

  const text = String(raw.content || '').trim();
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        if (parsed.type === 'music') {
          return `🎵 ${parsed.title || '分享音乐'}`;
        }
        if (parsed.type === 'gift') {
          const giftTitle = parsed.itemName || parsed.giftName;
          return `🎁 ${giftTitle ? `送出了 ${giftTitle}` : '送出一份礼物'}`;
        }
        if (
          parsed.type === 'redpacket' ||
          parsed.type === 'random' ||
          parsed.type === 'fixed' ||
          parsed.type === 'personal'
        ) {
          return `🧧 ${parsed.message || '发了一个红包'}`;
        }
      }
    } catch {
      // keep raw text fallback
    }
  }
  return text;
}

export interface ReplyToInfo {
  _id: string;
  content: string;
  isRecalled: boolean;
  isDeleted: boolean;
  isAudio?: boolean;
  isEmoji?: boolean;
  emojiUrl?: string;
  userId?: string;
  personaId?: string;
  aiPersonaId?: string | null;
  senderName?: string;
  senderCategory?: 'public' | 'original' | 'ai';
  senderRoleMode?: 'normal' | 'oc';
  senderAiOrigin?: 'public' | 'original' | null;
  senderInstanceNumber?: number | null;
  senderSameNameNumber?: number;
  isAi?: boolean;
}

export interface Message {
  _id: string;
  content: string;
  isAction: boolean;
  isPat?: boolean;
  patData?: Record<string, any> | null;
  mentions?: any[];
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
  isEmoji?: boolean;
  emojiId?: string;
  emojiUrl?: string;
  speakMode?: 'character' | 'self';
  aiPersonaId?: string | null;
  createdAt: string;
  roomId: string | { _id: string; name: string };
  personaId: {
    _id: string;
    name: string;
    displayName: string;
    avatar?: string;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number;
    isAi?: boolean;
    avatarFrame?: string | null;
    equipped?: {
      avatarFrame?: string | null;
    };
    level?: number;
    title?: string;
  };
  userId: {
    _id: string;
    firebaseUid?: string;
  };
  isRecalled?: boolean;
  isDeleted?: boolean;
  type?: string;
  moderationStatus?: MediaModerationStatus;
  mediaPublicIds?: string[];
  moderationMeta?: Record<string, unknown>;
  replyTo?: ReplyToInfo | null;
  metadata?: {
    speakerMode?: 'character' | 'self';
    isAiReply?: boolean;
    aiPersonaId?: string;
    aiPersonaName?: string;
    aiPersonaAvatar?: string;
    imageUrl?: string;
    imagePublicId?: string;
    imageReason?: string;
    imageItems?: ModeratedImageItem[];
    [key: string]: unknown;
  };
}

export interface Persona {
  _id: string;
  name: string;
  displayName?: string;
  description: string;
  avatar?: string;
  tags: string[];
  status: 'pending' | 'approved' | 'rejected';
  roleMode?: 'normal' | 'oc';
  category?: 'public' | 'original' | 'ai';
  aiOrigin?: 'public' | 'original' | null;
  baseCharacterKey?: string;
  instanceNumber?: number | null;
  globalNumber?: number;
  sameNameNumber?: number;
  speechStyleConfig?: SpeechStyleConfig;
  linkedAiPersonaId?: string | null;
  isPublic?: boolean;
  userId?: string;
  usageCount?: number;
  viewCount?: number;
  likeCount?: number;
  postsCount?: number;
  signature?: string;
  friendCode?: string;
  lastUsedAt?: string;
  createdBy: {
    _id: string;
    username: string;
  };
  createdAt: string;
  reviewComment?: string;
  homepage?: {
    background?: string;
    intro?: string;
    social?: {
      wechat?: string;
      discord?: string;
    };
  };
  guardians?: Array<{
    userId: { _id: string; username: string; avatar?: string };
    amount: number;
    createdAt: string;
  }>;
  totalGuardianAmount?: number;
  relationships?: Array<{
    targetPersonaId: Persona;
    type: 'friend' | 'couple' | 'soulmate' | 'master' | 'apprentice';
    cardId?: string;
    createdAt: string;
  }>;
  equipped?: {
    avatarFrame?: string;
    ring?: string;
    relationshipCard?: string;
    avatarFrameUrl?: string;
    avatarFrameId?: string;
  };
  avatarFrame?: string | null;
  level?: number;
  exp?: number;
  title?: string;
}

export interface ActivePersonaResponse {
  activePersona: {
    _id: string;
    userId: string;
    personaId: Persona;
  } | null;
}

export interface InviteCode {
  _id: string;
  code: string;
  type: 'user' | 'admin' | 'super_admin' | 'owner';
  createdBy: { username: string; role: string };
  usedBy?: { username: string; email: string };
  usedAt?: string;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  maxUses: number;
  usesCount: number;
}

export interface CreateInviteResponse {
  message: string;
  code: string;
  type: 'user' | 'admin' | 'super_admin' | 'owner';
  expiresAt: string;
  maxUses?: number;
}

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

// ========== Supabase 认证与资料 API ==========
export const authApi = {
  register: async (email: string, password: string, inviteCode?: string): Promise<LoginResponse> => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    if (inviteCode?.trim()) {
      await inviteApi.bindInviteCode(inviteCode.trim()).catch(() => {});
    }
    const user = await userApi.getCurrentUser();
    return {
      message: '注册成功',
      token: data.session?.access_token || '',
      user,
    };
  },

  login: async (email: string, password: string): Promise<LoginResponse> => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const user = await userApi.getCurrentUser();
    return {
      message: '登录成功',
      token: data.session?.access_token || '',
      user,
    };
  },

  verifyInvite: async (inviteCode: string): Promise<LoginResponse> => {
    const res = await inviteApi.bindInviteCode(inviteCode);
    const user = await userApi.getCurrentUser();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return {
      message: res.message,
      token: session?.access_token || '',
      user,
    };
  },

  getCurrentUser: async (): Promise<User> => userApi.getCurrentUser(),
  getMe: async (): Promise<User> => userApi.getCurrentUser(),
  getSettings: async (): Promise<UserSettings> => userApi.getSettings(),
  updateSettings: async (settings: Partial<UserSettings>) => {
    const res = await userApi.updateSettings(settings);
    const user = await userApi.getCurrentUser();
    return {
      message: res.message,
      user,
    };
  },
  refreshToken: async () => {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) throw error;
    const user = await userApi.getCurrentUser();
    return {
      success: true,
      token: data.session?.access_token || '',
      user,
    };
  },
  getReferrals: async () => {
    const stats = await inviteApi.getReferralStats();
    return {
      success: true,
      referrals: stats.referrals.map((r) => ({
        _id: r._id,
        username: r.username,
        email: r.email || '',
        createdAt: r.createdAt,
      })),
    };
  },
};

export { personaApi, translateApi };

// ========== 动态 / 广场帖子 API ==========
export const postApi = {
  createPost: async (personaId: string, content: string, images?: string[]) => {
    const res = await personaApi.addPost(personaId, content, images);
    return { success: true, post: res.posts?.[0] || null, posts: res.posts };
  },

  getSquarePosts: async (limit = 40, offset = 0) => {
    const user = await getFastAuthUser();
    const { data, error } = await supabase
      .from('posts')
      .select(
        '*, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped), post_likes(user_id)'
      )
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const posts = (data || []).map((row: any) => {
      if (row.personas && typeof row.personas === 'object') {
        socketService.cachePersonaSummary(row.personas as Record<string, any>);
      }
      return mapDbPost(row as Record<string, any>, user?.id || null);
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
    const initialStatus: MediaModerationStatus = imageItems.length > 0 ? 'pending' : 'safe';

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
      .select(
        '*, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped), post_likes(user_id)'
      )
      .single();

    if (error) throw error;
    return {
      success: true,
      post: mapDbPost(data as Record<string, any>, user.id),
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
      .select('id, post_id, user_id, content, created_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped)')
      .eq('post_id', postId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(100);
    if (error) throw error;

    const mapCommentPersona = (p: any) => {
      if (!p) return undefined;
      const frame = p?.equipped?.avatarFrame;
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
        avatarFrame: typeof frame === 'string' ? frame : frame?.image || frame?.name || null,
        category: pCategory,
        roleMode: (p.role_mode === 'oc' ? 'oc' : 'normal') as 'normal' | 'oc',
        aiOrigin: pAiOrigin,
        instanceNumber: resolvedNum,
        sameNameNumber: resolvedNum ?? undefined,
      };
    };

    const comments: PostComment[] = (data || []).map((row: any) => ({
      _id: String(row.id),
      postId: String(row.post_id),
      userId: String(row.user_id),
      content: String(row.content || ''),
      createdAt: String(row.created_at),
      personaId: mapCommentPersona(row.personas),
    }));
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
      .select('id, post_id, user_id, content, created_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped)')
      .single();
    if (error) throw error;

    const row = data as any;
    const p = row.personas;
    const frame = p?.equipped?.avatarFrame;
    const pCategory: 'public' | 'original' | 'ai' =
      p?.category === 'ai' || p?.category === 'original' || p?.category === 'public'
        ? p.category
        : p?.role_mode === 'oc'
        ? 'original'
        : 'public';
    const pAiOrigin: 'public' | 'original' | null =
      pCategory === 'ai' ? (p?.ai_origin === 'public' ? 'public' : 'original') : null;
    const resolvedNum = p
      ? resolvePersonaNumber({
          category: pCategory,
          roleMode: p.role_mode,
          aiOrigin: pAiOrigin,
          instanceNumber: p.instance_number,
          sameNameNumber: p.same_name_number,
        })
      : null;
    return {
      success: true,
      comment: {
        _id: String(row.id),
        postId: String(row.post_id),
        userId: String(row.user_id),
        content: String(row.content || ''),
        createdAt: String(row.created_at),
        personaId: p
          ? {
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
            }
          : undefined,
      },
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
    for (const p of data || []) {
      const matches = (String((p as any).content || '')).match(/#([^\s#]{1,24})/g) || [];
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
      .select(
        '*, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped), post_likes(user_id)',
        { count: 'exact' }
      )
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (tagName.trim()) {
      query = query.ilike('content', `%#${tagName.trim()}%`);
    }

    const { data, count, error } = await query;
    if (error) throw error;
    const posts = (data || []).map((row) => mapDbPost(row as Record<string, any>, user?.id));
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

// ========== 聊天室 & 消息 API ==========
const MESSAGE_SELECT =
  '*, personas:persona_id(id, name, display_name, avatar_url, role_mode, category, ai_origin, instance_number, same_name_number, equipped, level, title)';

async function dispatchGroupMessageFcmPush(params: {
  roomId: string;
  senderUserId: string;
  senderPersonaId?: string | null;
  senderName?: string | null;
  messageId?: string | null;
  content: string;
  messageType?: string;
  isAction?: boolean;
  isAudio?: boolean;
  audioDuration?: number;
  isEmoji?: boolean;
  isPat?: boolean;
}): Promise<void> {
  if (!isValidPushUuid(params.roomId) || !isValidPushUuid(params.senderUserId)) {
    return;
  }

  try {
    const [membersRes, roomRes] = await Promise.all([
      supabase
        .from('room_members')
        .select('user_id, status')
        .eq('room_id', params.roomId)
        .eq('status', 'active'),
      supabase
        .from('rooms')
        .select('name, title')
        .eq('id', params.roomId)
        .maybeSingle(),
    ]);

    if (membersRes.error) {
      const msg = membersRes.error.message || '读取群成员失败';
      console.warn('[FCM] 群聊推送读取活跃成员失败（不阻断消息发送）', {
        roomId: params.roomId,
        error: msg,
      });
      recordClientLog({
        level: 'warn',
        module: 'fcmPush',
        message: `群聊推送读取活跃成员失败：${msg}`,
        meta: { roomId: params.roomId, messageId: params.messageId },
      });
      return;
    }

    const targetUserIds = extractRoomPushTargetUserIds(
      (membersRes.data as Array<{ user_id?: unknown; status?: unknown }> | null) || [],
      params.senderUserId
    );

    if (targetUserIds.length === 0) {
      console.info('[FCM] 群聊消息无其他活跃成员，跳过 send-fcm-push', {
        roomId: params.roomId,
        messageId: params.messageId,
      });
      return;
    }

    const roomRow = roomRes.data as { name?: string | null; title?: string | null } | null;
    const roomName = (roomRow?.title || roomRow?.name || '').trim() || '万物阁群聊';
    const batches = chunkPushTargetUserIds(targetUserIds);

    const results = await Promise.allSettled(
      batches.map((batchIds) =>
        supabase.functions.invoke('send-fcm-push', {
          body: buildRoomPushRequestBody({
            ...params,
            targetUserIds: batchIds,
            roomName,
          }),
        })
      )
    );

    const errors: string[] = [];
    let totalSent = 0;
    let totalFailed = 0;

    for (const outcome of results) {
      if (outcome.status === 'rejected') {
        errors.push(
          outcome.reason instanceof Error
            ? outcome.reason.message
            : String(outcome.reason || 'invoke rejected')
        );
        continue;
      }
      const { data, error } = outcome.value;
      if (error) {
        errors.push(error.message || 'send-fcm-push returned error');
        continue;
      }
      const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      if (rec) {
        totalSent += Number(rec.sent ?? 0) || 0;
        totalFailed += Number(rec.failed ?? 0) || 0;
      }
    }

    if (errors.length > 0) {
      console.warn('[FCM] send-fcm-push 调用异常（不阻断消息发送）', {
        roomId: params.roomId,
        messageId: params.messageId,
        targetCount: targetUserIds.length,
        errors,
      });
      recordClientLog({
        level: 'warn',
        module: 'fcmPush',
        message: '群聊消息触发 send-fcm-push 失败',
        meta: {
          roomId: params.roomId,
          messageId: params.messageId,
          targetCount: targetUserIds.length,
          errors,
        },
      });
      return;
    }

    console.info('[FCM] send-fcm-push 已触发', {
      roomId: params.roomId,
      messageId: params.messageId,
      targetCount: targetUserIds.length,
      batchCount: batches.length,
      sent: totalSent,
      failed: totalFailed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[FCM] 群聊触发推送流程异常（已降级忽略）', {
      roomId: params.roomId,
      messageId: params.messageId,
      error: message,
    });
    recordClientLog({
      level: 'warn',
      module: 'fcmPush',
      message: `群聊触发推送异常：${message}`,
      meta: { roomId: params.roomId, messageId: params.messageId },
    });
  }
}

export const roomApi = {
  getRooms: async (_signal?: AbortSignal) => {
    const user = await requireAuthUser();
    const { data: myMemberships, error: memErr } = await supabase
      .from('room_members')
      .select('room_id')
      .eq('user_id', user.id)
      .eq('status', 'active');

    if (memErr) throw memErr;
    const activeIds = Array.from(
      new Set((myMemberships || []).map((m: any) => String(m.room_id)).filter(Boolean))
    );

    let rawRooms: any[] = [];
    if (activeIds.length > 0) {
      const { data: roomRows, error } = await supabase
        .from('rooms')
        .select('*, room_members(id, user_id, role, status, last_read_at, persona_id, personas:persona_id(id, name, display_name, avatar_url))')
        .in('id', activeIds)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });
      if (error) throw error;
      rawRooms = roomRows || [];
    }

    const rooms = rawRooms.map((row) => mapDbRoom(row as Record<string, any>));

    // 对历史遗留房间（owner member 缺少 persona_id），仅尝试从 settings.creatorPersonaId 补全角色信息，绝不读取账号 profiles 显示名/用户名
    const missingPersonaIds = Array.from(
      new Set(
        rooms
          .filter((r) => !r.creatorName && r.creatorPersonaId)
          .map((r) => r.creatorPersonaId!)
          .filter(Boolean)
      )
    );

    const personaInfoMap = new Map<string, { name: string; avatar?: string }>();
    if (missingPersonaIds.length > 0) {
      const { data: ownerPersonas } = await supabase
        .from('personas')
        .select('id, name, display_name, avatar_url')
        .in('id', missingPersonaIds);

      for (const p of ownerPersonas || []) {
        const display = String(p.display_name || p.name || '').trim();
        if (display) {
          personaInfoMap.set(String(p.id), {
            name: display,
            avatar: p.avatar_url ? String(p.avatar_url) : undefined,
          });
        }
      }
    }

    for (let i = 0; i < rooms.length; i++) {
      const room = rooms[i];
      if (!room.creatorName) {
        const fromPersonaMap = room.creatorPersonaId
          ? personaInfoMap.get(room.creatorPersonaId)
          : undefined;
        room.creatorName = fromPersonaMap?.name || '星海群主';
        if (!room.creatorAvatar && fromPersonaMap?.avatar) {
          room.creatorAvatar = fromPersonaMap.avatar;
        }
      }
    }

    // 获取最新激活角色
    const { activePersona } = await roomApi.getActivePersona();
    const myPersonas = await personaApi.getMyPersonas().catch(() => []);
    const currentPersona =
      activePersona?.personaId ||
      myPersonas.find((p) => p.status === 'approved') ||
      myPersonas[0] ||
      null;

    // 填充每个房间最后一条消息与消息总数（并发轻查询，避免单次 limit 漏掉低频群）
    if (rooms.length > 0) {
      await Promise.all(
        rooms.map(async (room, idx) => {
          const raw = rawRooms[idx] as any;
          const myMember = raw?.room_members?.find((m: any) => m.user_id === user.id);

          const [latestRes, countRes] = await Promise.all([
            supabase
              .from('messages')
              .select('id, room_id, content, is_action, is_pat, is_recalled, is_emoji, is_audio, ai_persona_id, metadata, created_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number)')
              .eq('room_id', room._id)
              .eq('is_deleted', false)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
            supabase
              .from('messages')
              .select('id', { count: 'exact', head: true })
              .eq('room_id', room._id)
              .eq('is_deleted', false),
          ]);

          room.messageCount = typeof countRes.count === 'number' ? countRes.count : 0;

          const last = latestRes.data as any;
          if (last) {
            const meta = last.metadata && typeof last.metadata === 'object' ? last.metadata : {};
            const formattedSender = formatMessageSenderWithNumber({
              persona: last.personas,
              metadata: meta,
              isAiReply: Boolean(last.ai_persona_id || meta.isAiReply),
              fallbackName: '旅人',
            });
            room.lastMessage = {
              _id: String(last.id),
              content: formatRoomLastMessagePreview(last),
              senderName: formattedSender,
              createdAt: String(last.created_at),
              isAction: Boolean(last.is_action),
              isRecalled: Boolean(last.is_recalled),
            };
          }

          if (!myMember) {
            room.unreadCount = 0;
          }
        })
      );
    }

    return { rooms, currentPersona };
  },

  createRoom: async (
    name: string,
    description?: string,
    avatar?: string,
    options?: { isPublic?: boolean; requireApproval?: boolean; ownerPersonaId?: string }
  ) => {
    const user = await requireAuthUser();
    const inviteCode = `RM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    // 必须绑定一个已通过审核的非 AI 角色作为群主（严禁将账号显示名或 AI 角色写入群主身份）
    let ownerPersona: Persona | null = null;
    const requestedOwnerPersonaId = options?.ownerPersonaId?.trim();
    if (requestedOwnerPersonaId) {
      const candidate = await personaApi.getPersonaDetail(requestedOwnerPersonaId).catch(() => null);
      if (
        candidate &&
        candidate.userId === user.id &&
        candidate.status === 'approved' &&
        candidate.category !== 'ai'
      ) {
        ownerPersona = candidate;
      } else {
        throw new Error('所选群主角色无效（需为本人名下已通过审核的非 AI 角色）');
      }
    } else {
      const [{ activePersona }, myPersonas] = await Promise.all([
        roomApi.getActivePersona().catch(() => ({ activePersona: null })),
        personaApi.getMyPersonas().catch(() => [] as Persona[]),
      ]);
      const activeP = activePersona?.personaId;
      if (activeP && activeP.status === 'approved' && activeP.category !== 'ai') {
        ownerPersona = activeP;
      } else {
        ownerPersona =
          myPersonas.find((p) => p.status === 'approved' && p.category !== 'ai') || null;
      }
    }

    if (!ownerPersona) {
      throw new Error('请先创建并审核通过至少一个扮演角色后再创建聊天室');
    }

    const ownerPersonaDisplayName = ownerPersona.displayName || ownerPersona.name;
    const cleanName = name.trim();
    const { data: roomRow, error } = await supabase
      .from('rooms')
      .insert({
        name: cleanName,
        title: cleanName,
        description: (description || '').trim(),
        avatar_url: avatar || '',
        creator_user_id: user.id,
        is_public: options?.isPublic ?? true,
        require_approval: options?.requireApproval ?? false,
        is_active: true,
        invite_code: inviteCode,
        settings: {
          creatorPersonaId: ownerPersona._id,
          creatorPersonaName: ownerPersonaDisplayName,
          creatorPersonaAvatar: ownerPersona.avatar || '',
        },
      })
      .select('*')
      .single();

    if (error) throw error;

    const { error: ownerJoinErr } = await supabase.from('room_members').insert({
      room_id: roomRow.id,
      user_id: user.id,
      persona_id: ownerPersona._id,
      role: 'owner',
      status: 'active',
    });
    if (ownerJoinErr) throw ownerJoinErr;

    const mapped = mapDbRoom(roomRow as Record<string, any>);
    mapped.memberCount = 1;
    mapped.creatorPersonaId = ownerPersona._id;
    mapped.creatorName = ownerPersonaDisplayName;
    mapped.creatorAvatar = ownerPersona.avatar;
    return {
      message: '聊天室创建成功',
      room: mapped,
    };
  },

  getMessages: async (roomId: string): Promise<Message[]> => {
    const { messages } = await roomApi.getMessagesWithLimit(roomId, 50);
    return messages;
  },

  getMessagesWithLimit: async (
    roomId: string,
    limit = 30,
    beforeIso?: string
  ): Promise<{ messages: Message[]; hasMore: boolean }> => {
    await requireAuthUser();
    let query = supabase
      .from('messages')
      .select(MESSAGE_SELECT)
      .eq('room_id', roomId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit + 1);

    if (beforeIso) {
      query = query.lt('created_at', beforeIso);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = (data || []) as Record<string, any>[];
    const hasMore = rows.length > limit;
    const trimmed = rows.slice(0, limit).reverse();

    // 补充引用消息内容
    const replyIds = Array.from(
      new Set(trimmed.map((r) => r.reply_to).filter(Boolean).map(String))
    );
    const replyMap = new Map<string, ReplyToInfo>();
    if (replyIds.length > 0) {
      const { data: replyRows } = await supabase
        .from('messages')
        .select('id, content, is_recalled, is_deleted, is_audio, is_emoji, emoji_url, user_id, persona_id, ai_persona_id, metadata, personas:persona_id(id, name, display_name, category, role_mode, ai_origin, instance_number, same_name_number)')
        .in('id', replyIds);
      for (const rr of replyRows || []) {
        const meta = rr.metadata && typeof rr.metadata === 'object' ? (rr.metadata as Record<string, any>) : {};
        const rp = (rr as any).personas && typeof (rr as any).personas === 'object' ? (rr as any).personas : null;
        const rIsAi = Boolean(meta.isAiReply || rr.ai_persona_id || meta.aiPersonaId || rp?.category === 'ai');
        const rCategory: 'public' | 'original' | 'ai' = rIsAi
          ? 'ai'
          : rp?.category === 'original' || meta.personaCategory === 'original' || rp?.role_mode === 'oc'
          ? 'original'
          : 'public';
        const rAiOrigin: 'public' | 'original' | null = rIsAi
          ? ((rp?.ai_origin ?? meta.personaAiOrigin) === 'public' ? 'public' : 'original')
          : null;
        const rNumber = resolvePersonaNumber({
          category: rCategory,
          roleMode: rp?.role_mode ?? meta.personaRoleMode,
          aiOrigin: rAiOrigin,
          isAi: rIsAi,
          instanceNumber: rp?.instance_number ?? meta.personaInstanceNumber,
          sameNameNumber: rp?.same_name_number,
        });
        const formattedSender = formatPersonaNameWithNumber({
          name: rp?.name || (rIsAi ? meta.aiPersonaName : meta.personaName),
          displayName: rp?.display_name || rp?.name || (rIsAi ? meta.aiPersonaName : meta.personaDisplayName || meta.personaName),
          category: rCategory,
          roleMode: rp?.role_mode ?? meta.personaRoleMode,
          aiOrigin: rAiOrigin,
          isAi: rIsAi,
          instanceNumber: rNumber,
        }, '');
        replyMap.set(String(rr.id), {
          _id: String(rr.id),
          content: String(rr.content || ''),
          isRecalled: Boolean(rr.is_recalled),
          isDeleted: Boolean(rr.is_deleted),
          isAudio: Boolean(rr.is_audio),
          isEmoji: Boolean(rr.is_emoji),
          emojiUrl: rr.emoji_url ? String(rr.emoji_url) : undefined,
          userId: rr.user_id ? String(rr.user_id) : undefined,
          personaId: rr.persona_id ? String(rr.persona_id) : undefined,
          aiPersonaId: rr.ai_persona_id ? String(rr.ai_persona_id) : meta.aiPersonaId ? String(meta.aiPersonaId) : null,
          senderName: formattedSender || undefined,
          senderCategory: rCategory,
          senderRoleMode: (rp?.role_mode === 'oc' ? 'oc' : 'normal'),
          senderAiOrigin: rAiOrigin,
          senderInstanceNumber: rNumber,
          senderSameNameNumber: rNumber ?? undefined,
          isAi: rIsAi,
        });
      }
    }

    const personaRowsToCache = trimmed
      .map((row) => (row.personas && typeof row.personas === 'object' ? row.personas : null))
      .filter(Boolean) as Record<string, any>[];
    if (personaRowsToCache.length > 0) {
      socketService.cachePersonaSummaries(personaRowsToCache);
    }

    const messages = trimmed.map((row) => {
      const mapped = mapDbMessage(row);
      if (row.reply_to && replyMap.has(String(row.reply_to))) {
        mapped.replyTo = replyMap.get(String(row.reply_to)) || null;
      }
      return mapped;
    });

    return { messages, hasMore };
  },

  sendMessageWithReply: async (
    roomId: string,
    content: string,
    personaId: string | null,
    options?: {
      isAction?: boolean;
      replyToId?: string;
      isEmoji?: boolean;
      emojiUrl?: string;
      isAudio?: boolean;
      audioUrl?: string;
      audioDuration?: number;
      isPat?: boolean;
      patData?: Record<string, any>;
      mentions?: any[];
      speakMode?: 'character' | 'self';
      aiPersonaId?: string | null;
      metadata?: Record<string, any>;
      type?: string;
      moderationStatus?: MediaModerationStatus;
      mediaPublicIds?: string[];
    }
  ): Promise<{ success: boolean; message: Message }> => {
    const user = await requireAuthUser();
    const resolvedSpeakMode: 'character' | 'self' =
      options?.speakMode === 'self' || options?.metadata?.speakerMode === 'self'
        ? 'self'
        : 'character';
    const resolvedAiPersonaId =
      options?.aiPersonaId ||
      (typeof options?.metadata?.aiPersonaId === 'string' ? options.metadata.aiPersonaId : null) ||
      null;

    if (!roomId || !user?.id) {
      throw new Error('会话身份或聊天室无效，请重新登录后重试');
    }

    try {
      const { data: profStatus } = await supabase
        .from('profiles')
        .select('status, frozen_until, freeze_reason')
        .eq('id', user.id)
        .maybeSingle();
      if (profStatus?.status === 'banned') {
        throw new Error('当前账号已被封禁，无法发送消息');
      }
      if (profStatus?.status === 'muted') {
        const untilMs = profStatus.frozen_until ? new Date(profStatus.frozen_until).getTime() : null;
        if (untilMs && Number.isFinite(untilMs) && untilMs <= Date.now()) {
          await supabase.rpc('rpc_sync_my_freeze_status');
        } else {
          const untilText = untilMs
            ? `至 ${new Date(untilMs).toLocaleString()}`
            : '';
          throw new Error(
            `当前账号处于冻结状态${untilText}${profStatus.freeze_reason ? `（${profStatus.freeze_reason}）` : ''}，暂无法发言`
          );
        }
      }
    } catch (statusErr: unknown) {
      if (
        statusErr instanceof Error &&
        (statusErr.message.includes('封禁') || statusErr.message.includes('冻结'))
      ) {
        throw statusErr;
      }
    }

    const cleanContent = typeof content === 'string' ? content : String(content ?? '');
    if (!cleanContent.trim() && !options?.isEmoji && !options?.isAudio && !options?.isPat) {
      throw new Error('消息内容不能为空');
    }

    // 严格校验群内发言角色：非 AI 共演消息，角色模式必须使用当前群已正式加入的角色
    let validatedPersonaId: string | null = personaId || null;
    if (!resolvedAiPersonaId && /^[0-9a-f-]{36}$/i.test(roomId)) {
      if (resolvedSpeakMode === 'character') {
        if (!validatedPersonaId) {
          throw new Error('请先选择已正式加入当前群聊的角色再发言');
        }
        const { data: activeMembership, error: memberCheckErr } = await supabase
          .from('room_members')
          .select('id')
          .eq('room_id', roomId)
          .eq('user_id', user.id)
          .eq('persona_id', validatedPersonaId)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle();
        if (memberCheckErr) throw memberCheckErr;
        if (!activeMembership) {
          throw new Error('该角色尚未加入当前群聊，请先申请入群后再发言');
        }
      } else if (validatedPersonaId) {
        const { data: activeMembership } = await supabase
          .from('room_members')
          .select('id')
          .eq('room_id', roomId)
          .eq('user_id', user.id)
          .eq('persona_id', validatedPersonaId)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle();
        if (!activeMembership) {
          validatedPersonaId = null;
        }
      }
    }

    let personaName = options?.metadata?.personaName;
    let personaDisplayName = options?.metadata?.personaDisplayName;
    let personaAvatar = options?.metadata?.personaAvatar;
    let personaCategory = options?.metadata?.personaCategory;
    let personaRoleMode = options?.metadata?.personaRoleMode;
    let personaAiOrigin = options?.metadata?.personaAiOrigin;
    let personaInstanceNumber = options?.metadata?.personaInstanceNumber;
    let personaAvatarFrame = options?.metadata?.personaAvatarFrame;

    if (personaId && (!personaName || !personaDisplayName || !personaCategory)) {
      try {
        const { data: pData } = await supabase
          .from('personas')
          .select('id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped')
          .eq('id', personaId)
          .maybeSingle();
        if (pData) {
          socketService.cachePersonaSummary(pData as Record<string, any>);
          personaName = personaName || pData.name;
          personaDisplayName = personaDisplayName || pData.display_name || pData.name;
          personaAvatar = personaAvatar || pData.avatar_url;
          personaCategory = personaCategory || pData.category;
          personaRoleMode = personaRoleMode || pData.role_mode;
          personaAiOrigin = personaAiOrigin ?? pData.ai_origin ?? null;
          personaInstanceNumber = personaInstanceNumber ?? pData.instance_number ?? pData.same_name_number ?? null;
          personaAvatarFrame = personaAvatarFrame ?? (pData.equipped as any)?.avatarFrame ?? null;
        }
      } catch {
        // ignore
      }
    }

    const basePayload = {
      room_id: roomId,
      user_id: user.id,
      sender_user_id: user.id,
      persona_id: validatedPersonaId,
      ai_persona_id: resolvedAiPersonaId,
      speak_mode: resolvedSpeakMode,
      content: cleanContent,
      is_action: Boolean(options?.isAction),
      is_audio: Boolean(options?.isAudio),
      audio_url: options?.audioUrl || null,
      audio_duration: options?.audioDuration ?? null,
      is_pat: Boolean(options?.isPat),
      pat_data: options?.patData || null,
      is_emoji: Boolean(options?.isEmoji),
      emoji_url: options?.emojiUrl || null,
      reply_to: options?.replyToId || null,
      mentions: options?.mentions || [],
      type: options?.type || 'text',
      moderation_status: options?.moderationStatus || 'safe',
      media_public_ids: options?.mediaPublicIds || [],
      metadata: {
        ...(options?.metadata || {}),
        speakerMode: resolvedSpeakMode,
        ...(resolvedAiPersonaId ? { aiPersonaId: resolvedAiPersonaId } : {}),
        ...(personaName ? { personaName } : {}),
        ...(personaDisplayName ? { personaDisplayName } : {}),
        ...(personaAvatar ? { personaAvatar } : {}),
        ...(personaCategory ? { personaCategory } : {}),
        ...(personaRoleMode ? { personaRoleMode } : {}),
        ...(personaAiOrigin !== undefined ? { personaAiOrigin } : {}),
        ...(personaInstanceNumber !== undefined ? { personaInstanceNumber } : {}),
        ...(personaAvatarFrame ? { personaAvatarFrame } : {}),
      },
    };

    let { data, error } = await supabase
      .from('messages')
      .insert(basePayload)
      .select(MESSAGE_SELECT)
      .single();

    // 兼容尚未新增 sender_user_id / type / moderation_status / media_public_ids 列的早期库结构
    if (error) {
      const msgLower = String(error.message || '').toLowerCase();
      if (
        (error.code === 'PGRST204' || error.code === '42703') &&
        (msgLower.includes('sender_user_id') ||
          msgLower.includes('moderation_status') ||
          msgLower.includes('media_public_ids') ||
          msgLower.includes('column messages.type') ||
          msgLower.includes("'type' column"))
      ) {
        const {
          sender_user_id: _omitted,
          type: _typeOmitted,
          moderation_status: _modOmitted,
          media_public_ids: _pubOmitted,
          ...legacyPayload
        } = basePayload;
        const retry = await supabase
          .from('messages')
          .insert(legacyPayload)
          .select(MESSAGE_SELECT)
          .single();
        data = retry.data;
        error = retry.error;
      }
    }

    if (error) throw error;

    // 刷新房间活跃时间（仅 UUID 群聊）
    if (/^[0-9a-f-]{36}$/i.test(roomId)) {
      supabase
        .from('rooms')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', roomId)
        .then(() => {});
    }

    const msg = mapDbMessage(data as Record<string, any>);
    if (options?.replyToId) {
      const { data: replyRow } = await supabase
        .from('messages')
        .select('id, content, is_recalled, is_deleted, is_audio, is_emoji, emoji_url')
        .eq('id', options.replyToId)
        .maybeSingle();
      if (replyRow) {
        msg.replyTo = {
          _id: String(replyRow.id),
          content: String(replyRow.content || ''),
          isRecalled: Boolean(replyRow.is_recalled),
          isDeleted: Boolean(replyRow.is_deleted),
          isAudio: Boolean(replyRow.is_audio),
          isEmoji: Boolean(replyRow.is_emoji),
          emojiUrl: replyRow.emoji_url ? String(replyRow.emoji_url) : undefined,
        };
      }
    }
    if (typeof window !== 'undefined' && /^[0-9a-f-]{36}$/i.test(roomId)) {
      window.dispatchEvent(new CustomEvent('omnige:room-message-sent', { detail: msg }));
    }

    if (isValidPushUuid(roomId)) {
      const sanitizePushName = (raw: unknown): string => {
        if (typeof raw !== 'string') return '';
        const cleaned = raw.trim();
        if (!cleaned) return '';
        const lower = cleaned.toLowerCase();
        return lower === 'null' || lower === 'undefined' ? '' : cleaned;
      };

      void (async () => {
        const metaAiName = sanitizePushName(options?.metadata?.aiPersonaName);
        let resolvedSenderName = '';

        if (resolvedAiPersonaId) {
          resolvedSenderName =
            metaAiName ||
            sanitizePushName(msg.personaId?.displayName) ||
            sanitizePushName(msg.personaId?.name) ||
            'AI 伙伴';
        } else if (resolvedSpeakMode === 'self') {
          const metaObj = user.user_metadata as Record<string, unknown> | undefined;
          resolvedSenderName =
            sanitizePushName(metaObj?.display_name) ||
            sanitizePushName(metaObj?.username) ||
            sanitizePushName(metaObj?.name) ||
            '';
          if (!resolvedSenderName) {
            try {
              const { data: prof } = await supabase
                .from('profiles')
                .select('display_name, username')
                .eq('id', user.id)
                .maybeSingle();
              resolvedSenderName =
                sanitizePushName(prof?.display_name) ||
                sanitizePushName(prof?.username) ||
                '';
            } catch {
              // ignore profile lookup failure
            }
          }
          resolvedSenderName = resolvedSenderName || '群成员';
        } else {
          const cleanName = sanitizePushName(personaName) || sanitizePushName(msg.personaId?.name);
          const cleanDisplayName =
            sanitizePushName(personaDisplayName) || sanitizePushName(msg.personaId?.displayName);
          if (cleanDisplayName || cleanName) {
            resolvedSenderName = formatPersonaNameWithNumber(
              {
                name: cleanName || undefined,
                displayName: cleanDisplayName || undefined,
                category: typeof personaCategory === 'string' ? personaCategory : msg.personaId?.category,
                roleMode: typeof personaRoleMode === 'string' ? personaRoleMode : msg.personaId?.roleMode,
                aiOrigin:
                  typeof personaAiOrigin === 'string' || personaAiOrigin === null
                    ? personaAiOrigin
                    : msg.personaId?.aiOrigin,
                instanceNumber:
                  typeof personaInstanceNumber === 'number' || typeof personaInstanceNumber === 'string'
                    ? personaInstanceNumber
                    : msg.personaId?.instanceNumber ?? null,
              },
              '群成员'
            );
          } else {
            resolvedSenderName = '群成员';
          }
        }

        await dispatchGroupMessageFcmPush({
          roomId,
          senderUserId: user.id,
          senderPersonaId: validatedPersonaId || resolvedAiPersonaId,
          senderName: resolvedSenderName,
          messageId: msg._id,
          content: cleanContent,
          messageType: options?.type || 'text',
          isAction: Boolean(options?.isAction),
          isAudio: Boolean(options?.isAudio),
          audioDuration: options?.audioDuration,
          isEmoji: Boolean(options?.isEmoji),
          isPat: Boolean(options?.isPat),
        });
      })();
    }

    return { success: true, message: msg };
  },

  setActivePersona: async (personaId: string) => {
    const user = await requireAuthUser();
    const { error: profileErr } = await supabase
      .from('profiles')
      .update({ active_persona_id: personaId })
      .eq('id', user.id);
    if (profileErr) throw profileErr;

    await supabase
      .from('personas')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', personaId)
      .eq('user_id', user.id);

    const persona = await personaApi.getPersonaDetail(personaId);
    localStorage.setItem('lastUsedPersonaId', personaId);
    return {
      message: `已切换至 ${persona.displayName || persona.name}`,
      activePersona: {
        _id: persona._id,
        userId: user.id,
        personaId: persona,
      },
    };
  },

  getMyRoomJoinedPersonas: async (roomId: string): Promise<Persona[]> => {
    if (!roomId || !/^[0-9a-f-]{36}$/i.test(roomId)) return [];
    const user = await requireAuthUser();
    const { data, error } = await supabase
      .from('room_members')
      .select(
        'id, role, joined_at, personas:persona_id(*)'
      )
      .eq('room_id', roomId)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .order('joined_at', { ascending: true });

    if (error) throw error;

    const seen = new Set<string>();
    const result: Persona[] = [];
    for (const row of data || []) {
      const pRow = (row as any)?.personas;
      if (!pRow || !pRow.id) continue;
      if (pRow.status && pRow.status !== 'approved') continue;
      const pid = String(pRow.id);
      if (seen.has(pid)) continue;
      seen.add(pid);
      socketService.cachePersonaSummary(pRow as Record<string, any>);
      result.push(mapDbPersona(pRow as Record<string, any>));
    }
    return result;
  },

  getActivePersona: async (): Promise<ActivePersonaResponse> => {
    const user = await requireAuthUser();
    const { data: profile } = await supabase
      .from('profiles')
      .select('active_persona_id')
      .eq('id', user.id)
      .maybeSingle();

    const activeId = profile?.active_persona_id || localStorage.getItem('lastUsedPersonaId');
    if (activeId) {
      const { data: pRow } = await supabase
        .from('personas')
        .select('*')
        .eq('id', activeId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (pRow) {
        return {
          activePersona: {
            _id: String(pRow.id),
            userId: user.id,
            personaId: mapDbPersona(pRow as Record<string, any>),
          },
        };
      }
    }

    const { data: firstPersona } = await supabase
      .from('personas')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!firstPersona) {
      return { activePersona: null };
    }

    return {
      activePersona: {
        _id: String(firstPersona.id),
        userId: user.id,
        personaId: mapDbPersona(firstPersona as Record<string, any>),
      },
    };
  },

  getUnreadCount: async (roomId: string) => {
    const user = await requireAuthUser();
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) {
      return { unreadCount: 0 };
    }
    const { data: member } = await supabase
      .from('room_members')
      .select('last_read_at')
      .eq('room_id', roomId)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .order('last_read_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!member?.last_read_at) return { unreadCount: 0 };

    const { count } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('room_id', roomId)
      .eq('is_deleted', false)
      .gt('created_at', member.last_read_at)
      .neq('user_id', user.id);

    return { unreadCount: count || 0 };
  },

  markRead: async (roomId: string) => {
    const user = await requireAuthUser().catch(() => null);
    if (!user || !/^[0-9a-f-]{36}$/i.test(roomId)) {
      return { message: '已标记为已读' };
    }
    await supabase
      .from('room_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('room_id', roomId)
      .eq('user_id', user.id);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('omnige:room-marked-read', { detail: { roomId } }));
    }
    return { message: '已标记为已读' };
  },

  recallMessage: async (messageId: string) => {
    await requireAuthUser();
    const { error } = await supabase
      .from('messages')
      .update({ is_recalled: true, content: '撤回了一条消息' })
      .eq('id', messageId);
    if (error) throw error;
    return { success: true };
  },

  deleteMessage: async (messageId: string) => {
    await requireAuthUser();
    const { error } = await supabase
      .from('messages')
      .update({ is_deleted: true })
      .eq('id', messageId);
    if (error) throw error;
    return { success: true };
  },

  updateSettings: async (roomId: string, settings: Record<string, any>) => {
    await requireAuthUser();
    const updates: Record<string, unknown> = {};
    if (settings.name !== undefined) {
      updates.name = settings.name;
      updates.title = settings.name;
    }
    if (settings.description !== undefined) updates.description = settings.description;
    if (settings.announcement !== undefined) updates.announcement = settings.announcement;
    if (settings.avatar !== undefined) updates.avatar_url = settings.avatar;
    if (settings.isPublic !== undefined) updates.is_public = settings.isPublic;
    if (settings.requireApproval !== undefined) updates.require_approval = settings.requireApproval;
    if (settings.headerBg !== undefined) updates.header_bg = settings.headerBg;
    if (settings.accentColor !== undefined) updates.accent_color = settings.accentColor;
    if (settings.bannedWords !== undefined) {
      updates.banned_words = normalizeBannedWords(settings.bannedWords);
    }

    const { data, error } = await supabase
      .from('rooms')
      .update(updates)
      .eq('id', roomId)
      .select('*')
      .single();
    if (error) throw error;
    return {
      message: '房间设置已保存',
      room: mapDbRoom(data as Record<string, any>),
    };
  },

  pinMessage: async (roomId: string, messageId: string) => {
    const user = await requireAuthUser();
    const { data: msgRow, error: msgErr } = await supabase
      .from('messages')
      .select('id, content, created_at, personas:persona_id(name, display_name)')
      .eq('id', messageId)
      .single();
    if (msgErr) throw msgErr;

    const { data: roomRow, error: roomErr } = await supabase
      .from('rooms')
      .select('pinned_messages')
      .eq('id', roomId)
      .single();
    if (roomErr) throw roomErr;

    const existing = Array.isArray(roomRow?.pinned_messages) ? roomRow.pinned_messages : [];
    const alreadyPinned = existing.some((p: any) => String(p.messageId || p._id) === messageId);
    const nextPinned = alreadyPinned
      ? existing
      : [
          ...existing,
          {
            messageId,
            content: String(msgRow.content || ''),
            senderName: String(
              (msgRow as any).personas?.display_name || (msgRow as any).personas?.name || '旅人'
            ),
            pinnedBy: user.id,
            pinnedAt: new Date().toISOString(),
          },
        ];

    const { error: updateErr } = await supabase
      .from('rooms')
      .update({ pinned_messages: nextPinned })
      .eq('id', roomId);
    if (updateErr) throw updateErr;

    return {
      success: true,
      message: '消息已置顶',
      pinnedMessages: nextPinned,
    };
  },

  unpinMessage: async (roomId: string, messageId: string) => {
    await requireAuthUser();
    const { data: roomRow, error: roomErr } = await supabase
      .from('rooms')
      .select('pinned_messages')
      .eq('id', roomId)
      .single();
    if (roomErr) throw roomErr;

    const existing = Array.isArray(roomRow?.pinned_messages) ? roomRow.pinned_messages : [];
    const nextPinned = existing.filter((p: any) => String(p.messageId || p._id) !== messageId);

    const { error: updateErr } = await supabase
      .from('rooms')
      .update({ pinned_messages: nextPinned })
      .eq('id', roomId);
    if (updateErr) throw updateErr;

    return {
      success: true,
      message: '已取消置顶',
      pinnedMessages: nextPinned,
    };
  },
};

// ========== 管理员 API ==========
export const adminApi = {
  getUsers: async (): Promise<User[]> => {
    await requireAuthUser();
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) =>
      mapSupabaseUserToAppUser({ id: row.id, email: row.email } as any, row as Record<string, unknown>)
    );
  },

  updateUserStatus: async (
    userId: string,
    status: 'active' | 'banned' | 'muted',
    options?: { freezeMinutes?: number | null; reason?: string }
  ) => {
    await requireAuthUser();
    const { error } = await supabase.rpc('rpc_admin_update_user', {
      p_target_user_id: userId,
      p_status: status,
      p_freeze_minutes: options?.freezeMinutes ?? null,
      p_reason: options?.reason ?? null,
    });
    if (error) {
      const msg = String(error.message || '').toLowerCase();
      const missingNewArgs =
        error.code === 'PGRST202' ||
        error.code === '42883' ||
        msg.includes('could not find the function');
      if (missingNewArgs) {
        const fallback = await supabase.rpc('rpc_admin_update_user', {
          p_target_user_id: userId,
          p_status: status,
        });
        if (fallback.error) throw fallback.error;
      } else {
        throw error;
      }
    }
    const { data: row } = await supabase.from('profiles').select('*').eq('id', userId).single();
    return {
      message: '用户状态已更新',
      user: mapSupabaseUserToAppUser({ id: userId, email: row?.email } as any, row || null),
    };
  },

  updateUserRole: async (
    userId: string,
    role: 'user' | 'admin' | 'super_admin' | 'owner'
  ) => {
    await requireAuthUser();
    const { error } = await supabase.rpc('rpc_admin_update_user', {
      p_target_user_id: userId,
      p_role: role,
    });
    if (error) throw error;
    const { data: row } = await supabase.from('profiles').select('*').eq('id', userId).single();
    return {
      message: '用户权限已更新',
      user: mapSupabaseUserToAppUser({ id: userId, email: row?.email } as any, row || null),
    };
  },

  getInviteCodes: async (): Promise<InviteCode[]> => {
    const items = await inviteApi.getAdminGrantCodes();
    return items.map((c) => ({
      _id: c._id,
      code: c.code,
      type: c.type as InviteCode['type'],
      createdBy: c.createdBy,
      usedBy: c.usedBy,
      usedAt: c.usedAt,
      isActive: c.isActive,
      expiresAt: c.expiresAt,
      createdAt: c.createdAt,
      maxUses: c.maxUses,
      usesCount: c.usesCount,
    }));
  },

  getInviteQuota: async () => {
    return inviteApi.getQuota();
  },

  generateInviteCode: async (
    customCode?: string,
    type: 'user' | 'admin' | 'super_admin' | 'owner' = 'user',
    expiresInDays = 30,
    maxUses = 1
  ): Promise<CreateInviteResponse> => {
    const res = await inviteApi.createAdminGrantCode({
      customCode,
      type,
      expiresInDays,
      maxUses,
    });
    return {
      message: '邀请码已生成并写入云端',
      code: res.code,
      type: res.type || type,
      expiresAt: new Date(Date.now() + expiresInDays * 86400000).toISOString(),
      maxUses,
    };
  },

  deleteInviteCode: async (codeId: string) => {
    await inviteApi.deleteAdminGrantCode(codeId);
    return { message: '邀请码已删除' };
  },
};

// ========== 兼容类型声明（无充值 UI） ==========
export interface RedeemCode {
  _id: string;
  code: string;
  diamondAmount: number;
  createdBy: { _id: string; username: string; email: string; role: string };
  usedBy?: { _id: string; username: string; email: string };
  isUsed: boolean;
  usedAt?: string;
  expiresAt: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  isExpired?: boolean;
  isAvailable?: boolean;
}
export interface RedeemCodeListResponse {
  success: boolean;
  data: { codes: RedeemCode[]; pagination: { page: number; limit: number; total: number; pages: number } };
}
export interface CreateRedeemCodeRequest {
  diamondAmount: number;
  customCode?: string;
  note?: string;
  presetAmount?: number;
}
export interface CreateRedeemCodeResponse {
  success: boolean;
  message: string;
  data: { code: string; diamondAmount: number; expiresAt: string; note: string; createdAt: string };
}
export interface BatchCreateRedeemCodeRequest {
  diamondAmount: number;
  count: number;
  note?: string;
}
export interface BatchCreateRedeemCodeResponse {
  success: boolean;
  message: string;
  data: { created: number; failed: number; codes: Array<{ code: string; diamondAmount: number; expiresAt: string }> };
}
export interface UseRedeemCodeResponse {
  success: boolean;
  message: string;
  data: { diamondAmount: number; newBalance: number };
}
export interface RedemptionRecord {
  _id: string;
  userId: string;
  redeemCodeId: { _id: string; code: string; diamondAmount: number; createdBy: string; note: string };
  code: string;
  diamondAmount: number;
  previousBalance: number;
  newBalance: number;
  usedAt: string;
  createdAt: string;
  updatedAt: string;
}
export interface RedemptionHistoryResponse {
  success: boolean;
  data: { records: RedemptionRecord[]; totalDiamondsReceived: number };
}
export interface RedeemStatsResponse {
  success: boolean;
  data: {
    totalCodes: number;
    usedCodes: number;
    unusedCodes: number;
    expiredCodes: number;
    totalDiamondsGiven: number;
    usedDiamondsGiven: number;
  };
}
export interface CheckRedeemCodeResponse {
  valid: boolean;
  error?: string;
  data?: { diamondAmount: number; expiresAt: string };
}

// ========== AI 对话与对戏灵感 API（Supabase Edge Function: ai-proxy） ==========
export interface AISuggestRequest {
  roomId?: string;
  messages?: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }>;
  context?: Record<string, any>;
}
export interface AISuggestResponse {
  success: boolean;
  suggestion: string;
  messageCount: number;
  model?: string;
  usedBYOK?: boolean;
}
export interface AIStatusResponse {
  provider: string;
  models: { primary: string; fallbacks: string[] };
  limits: Record<string, { rpm: number; tpm: number }>;
  status: 'ready' | 'missing_api_key';
  message: string;
}

export const aiApi = {
  getSuggest: async (
    _roomId?: string,
    recentMessages?: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }>,
    styleProfile?: import('../utils/replySuggestHelpers').SpeakerStyleProfile
  ): Promise<AISuggestResponse> => {
    await requireAuthUser();
    const {
      buildInspirationReplyPrompts,
      sanitizeSuggestedReply,
    } = await import('../utils/replySuggestHelpers');

    let systemPrompt =
      '你是万物阁（OmniGe）的群聊「灵感回复」助手，请根据上下文给出简短、自然、像真人聊天的中文回复建议。';
    let prompt = '';
    const speakerMode = styleProfile?.speakerMode || 'character';

    if (styleProfile) {
      const built = buildInspirationReplyPrompts(styleProfile);
      systemPrompt = built.systemPrompt;
      prompt = built.userPrompt;
    } else {
      const transcript = (recentMessages || [])
        .slice(-12)
        .map((m) => `${m.personaName || m.role}: ${m.content}`)
        .join('\n');
      prompt = transcript
        ? `以下是当前群聊的最近对话：\n${transcript}\n\n请紧接上下文给出一条简短、自然、像真人聊天的中文回复建议（25字以内，不要硬塞动作描写），只输出正文。`
        : '请生成一条简短、自然、像真人刚进群打招呼或接话的中文开场回复（20字以内），只输出正文。';
    }

    const { invokeAiProxy } = await import('../utils/aiProxyClient');
    const res = await invokeAiProxy({
      byokOnly: true,
      temperature: 0.7,
      systemPrompt,
      messages: [{ role: 'user', content: prompt }],
    });

    const cleanReply = sanitizeSuggestedReply(
      res.reply,
      speakerMode,
      styleProfile?.speakerName
    );

    return {
      success: true,
      suggestion: cleanReply,
      messageCount: styleProfile?.transcript.length || recentMessages?.length || 0,
      model: res.model,
      usedBYOK: res.usedByok,
    };
  },

  getAIStatus: async (): Promise<AIStatusResponse> => {
    const keyStatus = await userApi.getGeminiKeyStatus().catch(() => ({ hasKey: false, maskedKey: '' }));
    return {
      provider: 'Gemini Edge High-Availability Proxy',
      models: {
        primary: 'gemini-4-hydrogen',
        fallbacks: [
          'gemini-3.8-flash',
          'gemini-3.5-flash-lite',
          'gemini-3.6-flash',
          'gemini-3.1-flash-lite',
          'gemini-3.1-pro',
          'gemini-3-flash',
        ],
      },
      limits: {},
      status: 'ready',
      message: keyStatus.hasKey
        ? `优先使用个人 BYOK Gemini 密钥 (${keyStatus.maskedKey}) + 多模型高可用容灾`
        : '已启用云端系统池 + 7 级模型容灾降级（可在设置中绑定个人 BYOK 密钥）',
    };
  },
};

// ========== 语音房 API（Supabase + Edge Function voice-token） ==========
export interface VoiceRoom {
  _id: string;
  name: string;
  description: string;
  category: 'chat' | 'music' | 'game' | 'study' | 'rp';
  creatorId: string;
  creatorPersonaId?: string;
  creatorName: string;
  creatorAvatar: string;
  creatorAvatarFrame?: string;
  isPublic: boolean;
  isActive: boolean;
  memberCount: number;
  state?: Record<string, any>;
  createdAt: string;
}

export const voiceApi = {
  getRooms: async (): Promise<VoiceRoom[]> => {
    await requireAuthUser();
    const { data, error } = await supabase
      .from('voice_rooms')
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .eq('is_active', true)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => mapDbVoiceRoom(row as Record<string, any>));
  },

  createRoom: async (data: {
    name: string;
    description?: string;
    category?: string;
    isPublic?: boolean;
    personaId?: string;
    watchControlMode?: 'host_only' | 'host_and_admin' | 'host_admin_speaker';
  }): Promise<VoiceRoom> => {
    const user = await requireAuthUser();
    let creatorPersonaId = data.personaId || null;
    if (!creatorPersonaId) {
      const { activePersona } = await roomApi.getActivePersona().catch(() => ({ activePersona: null }));
      creatorPersonaId = activePersona?.personaId?._id || null;
    }

    const { data: row, error } = await supabase
      .from('voice_rooms')
      .insert({
        name: data.name.trim(),
        description: (data.description || '').trim(),
        category: data.category || 'chat',
        creator_user_id: user.id,
        creator_persona_id: creatorPersonaId,
        is_public: data.isPublic ?? true,
        is_active: true,
      })
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .single();
    if (error) throw error;

    const mapped = mapDbVoiceRoom(row as Record<string, any>);
    try {
      await supabase.rpc('rpc_voice_room_action', {
        p_room_id: mapped._id,
        p_action: 'init_state',
        p_payload: {},
      });
    } catch {
      // ignore optional init_state failure
    }

    if (data.watchControlMode && data.watchControlMode !== 'host_only') {
      try {
        await supabase.rpc('rpc_voice_room_action', {
          p_room_id: mapped._id,
          p_action: 'set_watch_control_mode',
          p_payload: { controlMode: data.watchControlMode },
        });
      } catch {
        // ignore optional watch_control_mode failure
      }
    }

    return mapped;
  },

  getRoomDetails: async (roomId: string): Promise<VoiceRoom> => {
    await requireAuthUser();
    const { data, error } = await supabase
      .from('voice_rooms')
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .eq('id', roomId)
      .single();
    if (error) throw error;
    return mapDbVoiceRoom(data as Record<string, any>);
  },

  closeRoom: async (roomId: string) => {
    const user = await requireAuthUser();
    const { error } = await supabase.rpc('rpc_voice_room_action', {
      p_room_id: roomId,
      p_action: 'close_room',
      p_payload: {},
    });
    if (error) {
      const msg = String(error.message || '');
      const alreadyGone =
        msg.includes('不存在') || msg.includes('已关闭') || error.code === 'PGRST116';
      if (!alreadyGone) {
        throw error;
      }
    }
    // 兼容未执行新 SQL 迁移的旧库：额外按 creator_user_id 兜底直接删除该房间记录（如已由 RPC 删除则 0 行命中，幂等安全）
    await supabase
      .from('voice_rooms')
      .delete()
      .eq('id', roomId)
      .eq('creator_user_id', user.id)
      .then(() => undefined, () => undefined);
    return { message: '语音房已销毁' };
  },

  closeRoomKeepalive: (roomId: string, creatorUserId?: string) => {
    if (!roomId || typeof fetch !== 'function') return;
    const creds = getSupabaseKeepaliveCredentials();
    if (!creds.configured || !creds.accessToken) return;

    const headers: Record<string, string> = {
      apikey: creds.key,
      Authorization: `Bearer ${creds.accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    };

    try {
      void fetch(`${creds.url}/rest/v1/rpc/rpc_voice_room_action`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_room_id: roomId,
          p_action: 'close_room',
          p_payload: {},
        }),
        keepalive: true,
      }).catch(() => {});

      const creatorFilter = creatorUserId
        ? `&creator_user_id=eq.${encodeURIComponent(creatorUserId)}`
        : '';
      void fetch(
        `${creds.url}/rest/v1/voice_rooms?id=eq.${encodeURIComponent(roomId)}${creatorFilter}`,
        {
          method: 'DELETE',
          headers,
          keepalive: true,
        }
      ).catch(() => {});
    } catch {
      // ignore unload fetch failures
    }
  },

  getConfig: async (roomId?: string, uid?: number) => {
    await requireAuthUser();
    const { data, error } = await supabase.functions.invoke('voice-token', {
      body: { roomId, uid },
    });
    if (error) {
      return {
        configured: false,
        appId: '',
        token: null as string | null,
        tokenMode: 'error',
        message: error.message || '获取语音配置失败',
      };
    }
    return {
      configured: Boolean(data?.configured && data?.appId),
      appId: String(data?.appId || ''),
      token: (data?.token as string | null) ?? null,
      tokenMode: String(data?.tokenMode || 'unconfigured'),
      message: typeof data?.message === 'string' ? data.message : undefined,
    };
  },
};

// ========== 反馈 & Bug 接口（Supabase） ==========
export interface Feedback {
  _id: string;
  userId?: string | null;
  username: string;
  type: 'bug' | 'suggestion' | 'complaint' | 'other';
  title?: string;
  content: string;
  severity: 'low' | 'medium' | 'high';
  contact?: string;
  status: 'pending' | 'processing' | 'resolved' | 'rejected';
  adminNotes?: string;
  createdAt: string;
}

export const feedbackApi = {
  submitFeedback: async (data: {
    type: 'bug' | 'suggestion' | 'complaint' | 'other';
    title?: string;
    content: string;
    severity?: 'low' | 'medium' | 'high';
    contact?: string;
  }) => {
    const user = await requireAuthUser();
    const { data: row, error } = await supabase
      .from('feedbacks')
      .insert({
        user_id: user.id,
        type: data.type,
        title: data.title?.trim() || '',
        content: data.content.trim(),
        severity: data.severity || 'low',
        contact: data.contact?.trim() || '',
        status: 'pending',
      })
      .select('*, profiles:user_id(username, display_name)')
      .single();
    if (error) throw error;

    return {
      success: true,
      message: '感谢你的宝贵反馈，已成功提交！',
      feedback: mapDbFeedback(row as Record<string, any>),
    };
  },

  getMyFeedbacks: async () => {
    const user = await requireAuthUser();
    const { data, error } = await supabase
      .from('feedbacks')
      .select('*, profiles:user_id(username, display_name)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return {
      success: true,
      feedbacks: (data || []).map((r) => mapDbFeedback(r as Record<string, any>)),
    };
  },

  adminGetFeedbacks: async (params?: {
    status?: string;
    type?: string;
    page?: number;
    limit?: number;
  }) => {
    await requireAuthUser();
    const page = Math.max(1, params?.page || 1);
    const limit = Math.max(1, params?.limit || 15);
    let query = supabase
      .from('feedbacks')
      .select('*, profiles:user_id(username, display_name)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (params?.status) query = query.eq('status', params.status);
    if (params?.type) query = query.eq('type', params.type);

    const { data, count, error } = await query;
    if (error) throw error;

    const total = count || 0;
    return {
      success: true,
      feedbacks: (data || []).map((r) => mapDbFeedback(r as Record<string, any>)),
      pagination: {
        total,
        page,
        limit,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  adminUpdateFeedback: async (id: string, data: Partial<Feedback>) => {
    await requireAuthUser();
    const updates: Record<string, unknown> = {};
    if (data.status !== undefined) updates.status = data.status;
    if (data.adminNotes !== undefined) updates.admin_notes = data.adminNotes;

    const { data: row, error } = await supabase
      .from('feedbacks')
      .update(updates)
      .eq('id', id)
      .select('*, profiles:user_id(username, display_name)')
      .single();
    if (error) throw error;

    return {
      success: true,
      message: '反馈记录已更新',
      feedback: mapDbFeedback(row as Record<string, any>),
    };
  },

  adminDeleteFeedback: async (id: string) => {
    await requireAuthUser();
    const { error } = await supabase.from('feedbacks').delete().eq('id', id);
    if (error) throw error;
    return { success: true, message: '反馈已删除' };
  },
};

export { shopApi } from './shopApi';
export type {
  ShopItem,
  InventoryItem,
  GiftRecord,
  BuyResult,
  EquipResult,
  UnequipResult,
  GiftResult,
  PaginatedGifts,
} from './shopApi';
