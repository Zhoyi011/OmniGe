// client/src/services/api.ts
// 万物阁 (OmniGe) — 纯前端 Serverless 生产 API 层（Supabase + Cloudinary + Edge Functions）

import type { SpeechStyleConfig } from '../types/ai';

export type { SpeechStyleConfig };

export const API_BASE = '';
export const SERVER_URL = '';

export const buildFullUrl = (url: string): string => url || '';

// 仅保留类型/签名兼容导出，避免任何孤立模块编译报错
export const fetchWithAuth = async (_url: string, _options: RequestInit = {}) => {
  void _url;
  void _options;
  return new Response(JSON.stringify({ success: false, message: '请使用 Supabase 客户端接口' }), {
    status: 410,
    headers: { 'Content-Type': 'application/json' },
  });
};

export async function request<T>(
  _endpoint: string,
  _options: RequestInit & { silent?: boolean; timeout?: number } = {}
): Promise<T> {
  void _endpoint;
  void _options;
  throw new Error('传统服务端 REST 接口已下线，请改用 Supabase 服务方法');
}

// ========== Cloudinary 无签名直传 API（已拆分至 ./uploadApi） ==========
export { uploadApi } from './uploadApi';

// ========== 类型定义 ==========
export type {
  ReferralRecord,
  LoginResponse,
  User,
  UserSettings,
} from './authApi';

export type {
  PinnedMessageItem,
  Room,
  ReplyToInfo,
  Message,
  ActivePersonaResponse,
  RoomSettingsUpdate,
  SendMessageWithReplyOptions,
} from './roomApi';
export { formatRoomLastMessagePreview } from './roomApi';

export interface Persona {
  _id: string;
  name: string;
  displayName?: string;
  description: string;
  bio?: string;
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
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewer?: {
    _id: string;
    username: string;
    displayName?: string;
    avatar?: string;
  } | null;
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

export type { PostComment, Post } from './postApi';

// ========== Supabase 认证与资料 API（已拆分至 ./authApi） ==========
export { authApi } from './authApi';

export { personaApi } from './personaApi';
export { translateApi } from './translateApi';

// ========== 动态 / 广场帖子 API（已拆分至 ./postApi） ==========
export { postApi } from './postApi';

// ========== 聊天室 & 消息 API（已拆分至 ./roomApi） ==========
export { roomApi, dispatchGroupMessageFcmPush } from './roomApi';

// ========== 管理员 API（已拆分至 ./adminApi） ==========
export { adminApi } from './adminApi';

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

// ========== AI 对话与对戏灵感 API（已拆分至 ./aiApi） ==========
export { aiApi } from './aiApi';
export type {
  AISuggestRequest,
  AISuggestResponse,
  AIStatusResponse,
} from './aiApi';

// ========== 语音房 API（已拆分至 ./voiceApi） ==========
export { voiceApi } from './voiceApi';
export type { VoiceRoom, VoiceRoomStatePreview } from './voiceApi';

// ========== 反馈 & Bug 接口（已拆分至 ./feedbackApi） ==========
export { feedbackApi } from './feedbackApi';
export type { Feedback } from './feedbackApi';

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
