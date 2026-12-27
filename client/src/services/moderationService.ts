// client/src/services/moderationService.ts
// 统一图片分级审核类型、Sightengine 分数映射纯函数与 Edge Function 调用封装

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  uploadImageToCloudinary,
  type UploadFolderCategory,
} from './cloudinaryUpload';
import { compressImageForModerationAndStorage } from './mediaImageProcessor';
import {
  isSafeDisplayImageSrc,
  isSafeRasterDataUrl,
} from '../utils/imageCompressionHelpers';

export type MediaModerationStatus = 'safe' | 'pending' | 'warning' | 'blocked';

export interface ModeratedImageItem {
  url: string;
  publicId?: string;
  width?: number;
  height?: number;
  status: MediaModerationStatus;
  reason?: string;
  storageMode?: 'cloudinary' | 'base64' | 'rejected';
  highSensitiveAllowed?: boolean;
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

export type PrecheckStorageAction = 'cloudinary' | 'base64' | 'reject';

export interface PrecheckMediaItemResult {
  id?: string;
  url?: string;
  status: MediaModerationStatus;
  reason?: string;
  storageAction: PrecheckStorageAction;
  highSensitiveAllowed: boolean;
  shouldRecall: boolean;
  skipWarningNotice: boolean;
  degraded?: boolean;
}

export interface PrecheckMediaResponse {
  success: boolean;
  mode: 'precheck';
  overallStatus: MediaModerationStatus;
  roomAllowsSensitive: boolean;
  degraded: boolean;
  recalled: boolean;
  skipWarningNotice: boolean;
  provider: string;
  items: PrecheckMediaItemResult[];
  error?: string;
}

export interface PreparedModeratedImageResult {
  id: string;
  status: MediaModerationStatus;
  reason?: string;
  storageMode: 'cloudinary' | 'base64' | 'rejected';
  displayUrl: string;
  publicId?: string;
  width: number;
  height: number;
  byteSize: number;
  highSensitiveAllowed: boolean;
  shouldRecall: boolean;
  skipWarningNotice: boolean;
  fromCompressionCache: boolean;
  degraded: boolean;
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

  // 严重违规：自动销毁原图并撤回 + 警告发送者（若群聊允许高敏感则以 Base64 遮罩隔离）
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

  // 轻度敏感/可能引起不适：全局转存 ≤500KB Base64 + 毛玻璃遮罩，提供按钮点击查看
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
      const safeUrl = isSafeDisplayImageSrc(url) ? url : '';
      if (!safeUrl && status !== 'blocked') continue;
      const highSensitiveAllowed = Boolean(item.highSensitiveAllowed);
      const storageMode =
        item.storageMode === 'cloudinary' ||
        item.storageMode === 'base64' ||
        item.storageMode === 'rejected'
          ? item.storageMode
          : safeUrl.startsWith('data:')
          ? 'base64'
          : safeUrl
          ? 'cloudinary'
          : undefined;
      result.push({
        url: status === 'blocked' && !highSensitiveAllowed ? '' : safeUrl,
        publicId:
          typeof item.publicId === 'string'
            ? item.publicId
            : typeof item.public_id === 'string'
            ? item.public_id
            : undefined,
        width: Number.isFinite(Number(item.width)) ? Number(item.width) : undefined,
        height: Number.isFinite(Number(item.height)) ? Number(item.height) : undefined,
        status,
        reason: typeof item.reason === 'string' ? item.reason : undefined,
        storageMode,
        highSensitiveAllowed: highSensitiveAllowed || undefined,
      });
    }
    if (result.length > 0) return result;
  }

  if (Array.isArray(images)) {
    for (const url of images) {
      if (typeof url !== 'string' || !url.trim()) continue;
      const trimmed = url.trim();
      if (!isSafeDisplayImageSrc(trimmed)) continue;
      result.push({
        url: fallbackStatus === 'blocked' ? '' : trimmed,
        status: fallbackStatus,
        storageMode: trimmed.startsWith('data:') ? 'base64' : 'cloudinary',
      });
    }
  }

  return result;
}

/**
 * 校验显示图片来源（支持安全 HTTPS/HTTP 外链与合法光栅 Base64 DataURL，拦截 SVG/脚本协议）
 */
export function isSafeMediaUrl(url: string): boolean {
  return isSafeDisplayImageSrc(url);
}

export { isSafeDisplayImageSrc, isSafeRasterDataUrl };

export type ModerationTargetType = 'post' | 'message' | 'private_message' | 'ai_message';

/**
 * 上传图床前调用服务端 `moderate-media` (`mode: 'precheck'`) 进行二进制预检分流：
 * - safe: 允许上传 Cloudinary
 * - warning / 群允许的高敏感 blocked: 不触碰 Cloudinary，客户端保存 ≤500KB Base64
 * - 常规 blocked: 不触碰 Cloudinary，直接拦截撤回并发送警告
 */
export async function precheckMediaBeforeUpload(payload: {
  targetType: ModerationTargetType;
  roomId?: string;
  items: Array<{ id?: string; base64DataUrl: string }>;
}): Promise<PrecheckMediaResponse> {
  if (!isSupabaseConfigured || payload.items.length === 0) {
    return {
      success: true,
      mode: 'precheck',
      overallStatus: 'safe',
      roomAllowsSensitive: false,
      degraded: true,
      recalled: false,
      skipWarningNotice: false,
      provider: 'none',
      items: payload.items.map((item, idx) => ({
        id: item.id || `item-${idx}`,
        status: 'safe',
        storageAction: 'cloudinary',
        highSensitiveAllowed: false,
        shouldRecall: false,
        skipWarningNotice: false,
        degraded: true,
      })),
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke<PrecheckMediaResponse>('moderate-media', {
      body: {
        mode: 'precheck',
        targetType: payload.targetType,
        roomId: payload.roomId,
        items: payload.items,
      },
    });

    if (error || !data || !Array.isArray(data.items)) {
      console.warn('[moderationService] precheck unavailable, degrading to safe:', error?.message);
      return {
        success: false,
        mode: 'precheck',
        overallStatus: 'safe',
        roomAllowsSensitive: false,
        degraded: true,
        recalled: false,
        skipWarningNotice: false,
        provider: 'none',
        error: error?.message || '预审服务暂不可用',
        items: payload.items.map((item, idx) => ({
          id: item.id || `item-${idx}`,
          status: 'safe',
          storageAction: 'cloudinary',
          highSensitiveAllowed: false,
          shouldRecall: false,
          skipWarningNotice: false,
          degraded: true,
        })),
      };
    }

    return data;
  } catch (err) {
    console.warn('[moderationService] precheck invoke failed, degrading to safe:', err);
    return {
      success: false,
      mode: 'precheck',
      overallStatus: 'safe',
      roomAllowsSensitive: false,
      degraded: true,
      recalled: false,
      skipWarningNotice: false,
      provider: 'none',
      error: err instanceof Error ? err.message : '预审请求异常',
      items: payload.items.map((item, idx) => ({
        id: item.id || `item-${idx}`,
        status: 'safe',
        storageAction: 'cloudinary',
        highSensitiveAllowed: false,
        shouldRecall: false,
        skipWarningNotice: false,
        degraded: true,
      })),
    };
  }
}

/**
 * 端到端发送前图片分流处理（先压缩预检 -> 仅安全图传 Cloudinary；敏感图/群允许高敏图存 ≤500KB Base64）
 */
export async function prepareAndModerateImages(
  files: readonly (File | Blob)[],
  options: {
    targetType: ModerationTargetType;
    roomId?: string;
    folder?: UploadFolderCategory;
    tags?: string[];
    onProgress?: (percent: number) => void;
    onItemProgress?: (index: number, percent: number) => void;
  }
): Promise<{
  results: PreparedModeratedImageResult[];
  overallStatus: MediaModerationStatus;
  hasRejected: boolean;
  roomAllowsSensitive: boolean;
  skipWarningNotice: boolean;
}> {
  if (files.length === 0) {
    return {
      results: [],
      overallStatus: 'safe',
      hasRejected: false,
      roomAllowsSensitive: false,
      skipWarningNotice: false,
    };
  }

  // 1. 先压缩并命中本地压缩指纹缓存
  const processedList = await Promise.all(
    files.map((file, idx) =>
      compressImageForModerationAndStorage(file).then((res) => ({
        id: `img-${idx}`,
        ...res,
      }))
    )
  );

  // 2. 二进制送审（绝不提前接触 Cloudinary）
  const precheck = await precheckMediaBeforeUpload({
    targetType: options.targetType,
    roomId: options.roomId,
    items: processedList.map((item) => ({
      id: item.id,
      base64DataUrl: item.precheckDataUrl,
    })),
  });

  // 3. 依据预审结果分流：仅 safe 上传 Cloudinary；其余严禁触碰图床
  const folder = options.folder || (options.targetType === 'post' ? 'posts' : 'general');
  const results: PreparedModeratedImageResult[] = [];

  for (let i = 0; i < processedList.length; i += 1) {
    const processed = processedList[i];
    const verdict = precheck.items[i] || {
      id: processed.id,
      status: 'safe' as MediaModerationStatus,
      storageAction: 'cloudinary' as PrecheckStorageAction,
      highSensitiveAllowed: false,
      shouldRecall: false,
      skipWarningNotice: false,
      degraded: true,
    };

    if (verdict.storageAction === 'cloudinary' && verdict.status === 'safe') {
      const uploaded = await uploadImageToCloudinary(processed.originalBlob, {
        folder,
        tags: options.tags,
        onProgress: (p) => {
          options.onItemProgress?.(i, p);
          if (processedList.length === 1) {
            options.onProgress?.(p);
          }
        },
      });
      results.push({
        id: processed.id,
        status: 'safe',
        storageMode: 'cloudinary',
        displayUrl: uploaded.url,
        publicId: uploaded.publicId || undefined,
        width: uploaded.width || processed.width,
        height: uploaded.height || processed.height,
        byteSize: uploaded.bytes || processed.originalBlob.size,
        highSensitiveAllowed: false,
        shouldRecall: false,
        skipWarningNotice: false,
        fromCompressionCache: processed.fromCache,
        degraded: Boolean(verdict.degraded),
      });
      continue;
    }

    if (verdict.storageAction === 'base64') {
      options.onItemProgress?.(i, 100);
      if (processedList.length === 1) {
        options.onProgress?.(100);
      }
      results.push({
        id: processed.id,
        status: verdict.status,
        reason: verdict.reason,
        storageMode: 'base64',
        displayUrl: processed.storageDataUrl,
        width: processed.width,
        height: processed.height,
        byteSize: processed.byteSize,
        highSensitiveAllowed: Boolean(verdict.highSensitiveAllowed),
        shouldRecall: false,
        skipWarningNotice: Boolean(verdict.skipWarningNotice),
        fromCompressionCache: processed.fromCache,
        degraded: Boolean(verdict.degraded),
      });
      continue;
    }

    // storageAction === 'reject'：零图床接触、零像素落库
    results.push({
      id: processed.id,
      status: 'blocked',
      reason: verdict.reason || '检测到严重违规内容',
      storageMode: 'rejected',
      displayUrl: '',
      width: processed.width,
      height: processed.height,
      byteSize: 0,
      highSensitiveAllowed: false,
      shouldRecall: true,
      skipWarningNotice: false,
      fromCompressionCache: processed.fromCache,
      degraded: Boolean(verdict.degraded),
    });
  }

  return {
    results,
    overallStatus: aggregateModerationStatus(results.map((r) => r.status)),
    hasRejected: results.some((r) => r.storageMode === 'rejected'),
    roomAllowsSensitive: Boolean(precheck.roomAllowsSensitive),
    skipWarningNotice: Boolean(precheck.skipWarningNotice),
  };
}

export async function prepareAndModerateImage(
  file: File | Blob,
  options: {
    targetType: ModerationTargetType;
    roomId?: string;
    folder?: UploadFolderCategory;
    tags?: string[];
    onProgress?: (percent: number) => void;
  }
): Promise<PreparedModeratedImageResult> {
  const { results } = await prepareAndModerateImages([file], options);
  return results[0];
}

/**
 * 调用 Supabase Edge Function `moderate-media` 对已上传图片进行后置分级审核与处置（保留兼容旧链路）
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
      body: {
        mode: 'postcheck',
        ...payload,
      },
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
