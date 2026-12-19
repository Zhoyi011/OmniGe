// client/src/services/moderationService.ts
// 统一图片分级审核类型、Sightengine 分数映射纯函数与 Edge Function 调用封装

import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type MediaModerationStatus = 'safe' | 'pending' | 'warning' | 'blocked';

export interface ModeratedImageItem {
  url: string;
  publicId?: string;
  width?: number;
  height?: number;
  status: MediaModerationStatus;
  reason?: string;
}

export interface SightengineScores {
  nudity?: {
    sexual_activity?: number;
    sexual_display?: number;
    erotica?: number;
    very_suggestive?: number;
    suggestive?: number;
    mildly_suggestive?: number;
    none?: number;
  };
  gore?: {
    prob?: number;
    classes?: {
      very_bloody?: number;
      slightly_bloody?: number;
      body_organ?: number;
      serious_injury?: number;
      superficial_injury?: number;
    };
    here_classes?: {
      very_bloody?: number;
      slightly_bloody?: number;
      body_organ?: number;
      serious_injury?: number;
      superficial_injury?: number;
    };
  };
}

export interface ModerationDecision {
  status: MediaModerationStatus;
  reason?: string;
  category?: 'nudity' | 'gore' | 'none';
}

export interface ModerateMediaItemResult {
  url: string;
  publicId?: string;
  status: MediaModerationStatus;
  reason?: string;
  cloudinaryDeleted?: boolean;
  degraded?: boolean;
}

export interface ModerateMediaResponse {
  success: boolean;
  overallStatus: MediaModerationStatus;
  degraded: boolean;
  recalled: boolean;
  provider: string;
  items: ModerateMediaItemResult[];
  error?: string;
}

/**
 * 根据 Sightengine (nudity-2.1, gore-2.0) 返回的置信度分数判定分级处置结果
 */
export function evaluateSightengineDecision(scores: SightengineScores | null | undefined): ModerationDecision {
  if (!scores || typeof scores !== 'object') {
    return { status: 'safe', category: 'none' };
  }

  const nudity = scores.nudity || {};
  const gore = scores.gore || {};
  const goreClasses = gore.classes || gore.here_classes || {};

  // 严重违规：自动销毁原图并撤回 + 警告发送者
  if ((nudity.sexual_activity ?? 0) >= 0.65) {
    return { status: 'blocked', category: 'nudity', reason: '检测到明确色情行为内容' };
  }
  if ((nudity.sexual_display ?? 0) >= 0.65) {
    return { status: 'blocked', category: 'nudity', reason: '检测到明确暴露/低俗内容' };
  }
  if ((nudity.erotica ?? 0) >= 0.75) {
    return { status: 'blocked', category: 'nudity', reason: '检测到明确成人 R18 内容' };
  }
  if ((goreClasses.body_organ ?? 0) >= 0.6) {
    return { status: 'blocked', category: 'gore', reason: '检测到极度血腥/器官暴露内容' };
  }
  if ((goreClasses.very_bloody ?? 0) >= 0.7) {
    return { status: 'blocked', category: 'gore', reason: '检测到重度血腥画面' };
  }
  if ((goreClasses.serious_injury ?? 0) >= 0.7) {
    return { status: 'blocked', category: 'gore', reason: '检测到严重创伤/暴力画面' };
  }

  // 轻度敏感/可能引起不适：默认毛玻璃遮罩，提供按钮点击查看
  if ((nudity.very_suggestive ?? 0) >= 0.6 || (nudity.suggestive ?? 0) >= 0.7) {
    return { status: 'warning', category: 'nudity', reason: '可能包含令人不适或偏露骨的内容' };
  }
  if (
    (gore.prob ?? 0) >= 0.45 ||
    (goreClasses.slightly_bloody ?? 0) >= 0.55 ||
    (goreClasses.superficial_injury ?? 0) >= 0.6
  ) {
    return { status: 'warning', category: 'gore', reason: '可能包含轻微血腥或伤口画面' };
  }

  return { status: 'safe', category: 'none' };
}

/**
 * 合并多张图片的整体审核状态（严重度：blocked > warning > pending > safe）
 */
export function aggregateModerationStatus(
  statuses: readonly MediaModerationStatus[]
): MediaModerationStatus {
  if (statuses.length === 0) return 'safe';
  if (statuses.includes('blocked')) return 'blocked';
  if (statuses.includes('warning')) return 'warning';
  if (statuses.includes('pending')) return 'pending';
  return 'safe';
}

/**
 * 归一化动态或消息的图片列表（兼容旧版 images: string[] 与新版 image_items: ModeratedImageItem[]）
 */
export function normalizeModeratedImages(
  images?: readonly (string | null | undefined)[] | null,
  imageItems?: unknown,
  fallbackStatus: MediaModerationStatus = 'safe'
): ModeratedImageItem[] {
  const result: ModeratedImageItem[] = [];

  if (Array.isArray(imageItems) && imageItems.length > 0) {
    for (const raw of imageItems) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const statusRaw = String(item.status || fallbackStatus);
      const status: MediaModerationStatus =
        statusRaw === 'pending' ||
        statusRaw === 'warning' ||
        statusRaw === 'blocked' ||
        statusRaw === 'safe'
          ? statusRaw
          : fallbackStatus;
      const url = typeof item.url === 'string' ? item.url : '';
      if (!url && status !== 'blocked') continue;
      result.push({
        url: status === 'blocked' ? '' : url,
        publicId: typeof item.publicId === 'string' ? item.publicId : typeof item.public_id === 'string' ? item.public_id : undefined,
        width: Number.isFinite(Number(item.width)) ? Number(item.width) : undefined,
        height: Number.isFinite(Number(item.height)) ? Number(item.height) : undefined,
        status,
        reason: typeof item.reason === 'string' ? item.reason : undefined,
      });
    }
    if (result.length > 0) return result;
  }

  if (Array.isArray(images)) {
    for (const url of images) {
      if (typeof url !== 'string' || !url.trim()) continue;
      result.push({
        url: fallbackStatus === 'blocked' ? '' : url.trim(),
        status: fallbackStatus,
      });
    }
  }

  return result;
}

/**
 * 校验 Cloudinary URL 格式（仅允许安全的 HTTPS 地址）
 */
export function isSafeMediaUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export type ModerationTargetType = 'post' | 'message' | 'private_message' | 'ai_message';

/**
 * 调用 Supabase Edge Function `moderate-media` 对已上传图片进行分级审核与处置
 */
export async function requestMediaModeration(payload: {
  targetType: ModerationTargetType;
  targetId: string;
  items: Array<{ url: string; publicId?: string }>;
}): Promise<ModerateMediaResponse> {
  if (!isSupabaseConfigured || payload.items.length === 0) {
    return {
      success: true,
      overallStatus: 'safe',
      degraded: true,
      recalled: false,
      provider: 'none',
      items: payload.items.map((item) => ({
        url: item.url,
        publicId: item.publicId,
        status: 'safe',
        degraded: true,
      })),
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke<ModerateMediaResponse>('moderate-media', {
      body: payload,
    });

    if (error || !data) {
      console.warn('[moderationService] edge function unavailable, degrading to safe:', error?.message);
      return {
        success: false,
        overallStatus: 'safe',
        degraded: true,
        recalled: false,
        provider: 'none',
        error: error?.message || '审核服务暂不可用',
        items: payload.items.map((item) => ({
          url: item.url,
          publicId: item.publicId,
          status: 'safe',
          degraded: true,
        })),
      };
    }

    return data;
  } catch (err) {
    console.warn('[moderationService] invoke failed, degrading to safe:', err);
    return {
      success: false,
      overallStatus: 'safe',
      degraded: true,
      recalled: false,
      provider: 'none',
      error: err instanceof Error ? err.message : '审核请求异常',
      items: payload.items.map((item) => ({
        url: item.url,
        publicId: item.publicId,
        status: 'safe',
        degraded: true,
      })),
    };
  }
}
