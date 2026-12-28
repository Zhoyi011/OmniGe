// client/src/utils/cosmeticHelpers.ts
// 装扮系统纯函数工具：校准归一化、固定 Cloudinary 尺寸档位、等比缩放计算、旧数据兼容与权限校验

import type {
  AvatarFrameSizeTier,
  CosmeticCalibration,
  CosmeticItem,
  CosmeticSlot,
} from '../types/cosmetics';
import { normalizeCloudinaryOriginalUrl } from './cloudinaryMedia';

export const DEFAULT_FRAME_CALIBRATION: CosmeticCalibration = {
  offsetX: 0,
  offsetY: 0,
  scale: 1.18,
  avatarScale: 0.68,
};

export const CALIBRATION_LIMITS = {
  offsetX: { min: -30, max: 30, step: 0.1 },
  offsetY: { min: -30, max: 30, step: 0.1 },
  scale: { min: 0.7, max: 2.0, step: 0.01 },
  avatarScale: { min: 0.4, max: 1.1, step: 0.01 },
} as const;

// 严格收敛 Cloudinary 固定输出档位，防止动态尺寸参数消耗转换额度
export const COSMETIC_TIER_TRANSFORMS: Record<AvatarFrameSizeTier, string | null> = {
  sm: 'w_128,h_128,c_limit,f_auto,q_auto',
  md: 'w_256,h_256,c_limit,f_auto,q_auto',
  lg: 'w_512,h_512,c_limit,f_auto,q_auto',
  original: null,
};

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, digits = 3): number {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

export function normalizeCalibration(raw?: Partial<CosmeticCalibration> | null): CosmeticCalibration {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FRAME_CALIBRATION };
  }
  return {
    offsetX: roundTo(
      clampNumber(
        Number(raw.offsetX),
        CALIBRATION_LIMITS.offsetX.min,
        CALIBRATION_LIMITS.offsetX.max,
        DEFAULT_FRAME_CALIBRATION.offsetX
      ),
      2
    ),
    offsetY: roundTo(
      clampNumber(
        Number(raw.offsetY),
        CALIBRATION_LIMITS.offsetY.min,
        CALIBRATION_LIMITS.offsetY.max,
        DEFAULT_FRAME_CALIBRATION.offsetY
      ),
      2
    ),
    scale: roundTo(
      clampNumber(
        Number(raw.scale),
        CALIBRATION_LIMITS.scale.min,
        CALIBRATION_LIMITS.scale.max,
        DEFAULT_FRAME_CALIBRATION.scale
      ),
      3
    ),
    avatarScale: roundTo(
      clampNumber(
        Number(raw.avatarScale),
        CALIBRATION_LIMITS.avatarScale.min,
        CALIBRATION_LIMITS.avatarScale.max,
        DEFAULT_FRAME_CALIBRATION.avatarScale
      ),
      3
    ),
  };
}

export function pickFrameTierForPixels(containerSize: number): AvatarFrameSizeTier {
  if (!Number.isFinite(containerSize) || containerSize <= 48) return 'sm';
  if (containerSize <= 84) return 'md';
  return 'lg';
}

export function isCloudinaryAssetUrl(url: string): boolean {
  const clean = (url || '').trim().toLowerCase();
  return clean.includes('res.cloudinary.com/') && clean.includes('/image/upload/');
}

/**
 * 为装扮素材生成固定档位 URL + 版本缓存号
 * - Cloudinary 仅拼接 sm/md/lg 三种固定档位或 original 原图
 * - 替换图片后通过 ?v=<assetVersion> 刷新浏览器与 CDN 缓存
 */
export function getCosmeticAssetUrl(
  rawUrl: string,
  tier: AvatarFrameSizeTier = 'md',
  assetVersion?: number | null
): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  let nextUrl = trimmed;
  if (isCloudinaryAssetUrl(trimmed)) {
    const cleaned = normalizeCloudinaryOriginalUrl(trimmed);
    const transform = COSMETIC_TIER_TRANSFORMS[tier];
    // 先移除已有固定档位，防止重复叠加变换段
    const stripped = cleaned.replace(
      /\/image\/upload\/(?:w_\d+,h_\d+,c_limit,f_auto,q_auto\/)+/i,
      '/image/upload/'
    );
    nextUrl = transform
      ? stripped.replace('/image/upload/', `/image/upload/${transform}/`)
      : stripped;
  }

  if (typeof assetVersion === 'number' && Number.isFinite(assetVersion) && assetVersion > 0) {
    try {
      const parsed = new URL(nextUrl, 'https://omnige.local');
      parsed.searchParams.set('v', String(Math.floor(assetVersion)));
      if (/^https?:\/\//i.test(nextUrl)) {
        return parsed.toString();
      }
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      const sep = nextUrl.includes('?') ? '&' : '?';
      return `${nextUrl}${sep}v=${Math.floor(assetVersion)}`;
    }
  }

  return nextUrl;
}

export interface FrameRenderMetrics {
  containerSize: number;
  frameSize: number;
  avatarSize: number;
  frameOffsetXPx: number;
  frameOffsetYPx: number;
}

/**
 * 根据容器尺寸与全局相对校准参数计算像素级渲染指标
 * 头像保持居中不动，装饰框按全局 X%/Y%/Scale 相对容器等比定位与缩放
 */
export function computeFrameRenderMetrics(
  containerSize: number,
  calibration?: Partial<CosmeticCalibration> | null
): FrameRenderMetrics {
  const safeSize = Math.max(16, Number.isFinite(containerSize) ? containerSize : 64);
  const cal = normalizeCalibration(calibration);
  return {
    containerSize: safeSize,
    frameSize: roundTo(safeSize * cal.scale, 2),
    avatarSize: roundTo(safeSize * cal.avatarScale, 2),
    frameOffsetXPx: roundTo(safeSize * (cal.offsetX / 100), 2),
    frameOffsetYPx: roundTo(safeSize * (cal.offsetY / 100), 2),
  };
}

export interface ParsedFrameRef {
  id: string | null;
  rawValue: string | null;
}

export function parseFrameInput(input: unknown): ParsedFrameRef {
  if (!input) return { id: null, rawValue: null };
  if (typeof input === 'string') {
    const clean = input.trim();
    return { id: null, rawValue: clean || null };
  }
  if (typeof input === 'object') {
    const obj = input as {
      id?: unknown;
      cosmeticId?: unknown;
      frameId?: unknown;
      image?: unknown;
      imageUrl?: unknown;
      name?: unknown;
    };
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : typeof obj.cosmeticId === 'string' && obj.cosmeticId.trim()
        ? obj.cosmeticId.trim()
        : typeof obj.frameId === 'string' && obj.frameId.trim()
        ? obj.frameId.trim()
        : null;
    const rawValue =
      typeof obj.imageUrl === 'string' && obj.imageUrl.trim()
        ? obj.imageUrl.trim()
        : typeof obj.image === 'string' && obj.image.trim()
        ? obj.image.trim()
        : typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : null;
    return { id, rawValue };
  }
  return { id: null, rawValue: null };
}

export function canonicalizeFrameUrlKey(url: string): string {
  const cleaned = normalizeCloudinaryOriginalUrl((url || '').trim());
  if (!cleaned) return '';
  const strippedTransform = cleaned.replace(
    /\/image\/upload\/(?:w_\d+,h_\d+,c_limit,f_auto,q_auto\/)+/i,
    '/image/upload/'
  );
  try {
    const parsed = new URL(strippedTransform, 'https://omnige.local');
    parsed.searchParams.delete('v');
    if (/^https?:\/\//i.test(strippedTransform)) {
      return `${parsed.origin}${parsed.pathname}`.toLowerCase();
    }
    return parsed.pathname.toLowerCase();
  } catch {
    return strippedTransform.split('?')[0].toLowerCase();
  }
}

export function canAccessCosmeticsAdmin(role?: string | null): boolean {
  return role === 'admin' || role === 'super_admin' || role === 'owner';
}

export function applyEquippedSlotToPersonaMap(
  prevEquipped: Record<string, string | undefined> | undefined,
  slot: CosmeticSlot,
  cosmetic: CosmeticItem | null
): Record<string, string | undefined> {
  const next: Record<string, string | undefined> = { ...(prevEquipped || {}) };
  if (slot === 'frame') {
    if (!cosmetic) {
      delete next.avatarFrame;
      delete next.avatarFrameId;
      delete next.avatarFrameUrl;
    } else {
      next.avatarFrame = cosmetic.imageUrl;
      next.avatarFrameId = cosmetic.id;
      next.avatarFrameUrl = cosmetic.imageUrl;
    }
    return next;
  }
  if (slot === 'ring') {
    if (!cosmetic) {
      delete next.ring;
    } else {
      next.ring = cosmetic.imageUrl;
    }
    return next;
  }
  if (!cosmetic) {
    delete next[slot];
  } else {
    next[slot] = cosmetic.id;
  }
  return next;
}

export function isValidUuid(value?: string | null): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

export function isManagedCosmeticAssetUrl(url?: string | null): boolean {
  const canonical = canonicalizeFrameUrlKey(url || '');
  return canonical.includes('/omnige/cosmetics/');
}

export function isManagedCosmeticReference(parsed: ParsedFrameRef): boolean {
  if (parsed.id && parsed.id.trim().length > 0) return true;
  if (isValidUuid(parsed.rawValue)) return true;
  if (isManagedCosmeticAssetUrl(parsed.rawValue)) return true;
  return false;
}

/**
 * 判断未命中当前生效装扮库时是否应静默回退为无框：
 * - 纯 UUID 引用：绝不向下回退生成 `/frames/<uuid>.png` 导致 404；
 * - 结构化 ID 或 `omnige/cosmetics` 托管资产在目录加载完成后仍未命中，说明已停用或已删除，静默回退无框。
 */
export function shouldSuppressUnmatchedFrameFallback(params: {
  parsed: ParsedFrameRef;
  hasLoaded: boolean;
}): boolean {
  const { parsed, hasLoaded } = params;
  if (!parsed.id && !parsed.rawValue) return true;
  if (isValidUuid(parsed.rawValue)) return true;
  if (hasLoaded && isManagedCosmeticReference(parsed)) return true;
  return false;
}

export interface AccountGrantCandidate {
  id: string;
  username?: string | null;
  nickname?: string | null;
  email?: string | null;
  avatar?: string | null;
}

export function filterGrantAccounts(
  accounts: ReadonlyArray<AccountGrantCandidate>,
  query: string,
  limit = 12
): AccountGrantCandidate[] {
  const q = query.trim().toLowerCase();
  const matched = q
    ? accounts.filter((acc) => {
        const haystack = [acc.id, acc.username || '', acc.nickname || '', acc.email || '']
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
    : [...accounts];
  return matched.slice(0, Math.max(1, limit));
}

export function formatGrantAccountLabel(account: AccountGrantCandidate): string {
  const display = (account.nickname || account.username || account.email || '').trim();
  const shortId = account.id.slice(0, 8);
  return display ? `${display} (${shortId}…)` : account.id;
}

export interface GrantAccountsPaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

/**
 * 清理并转义 PostgREST `.or(...ilike...)` 检索关键词，剥离保留语法字符（`,()*\\"'`）并转义通配符
 */
export function sanitizeGrantAccountSearchTerm(query: string): string {
  return query
    .trim()
    .slice(0, 80)
    .replace(/[,()*\\"':]/g, '')
    .replace(/([%_])/g, '\\$1')
    .trim();
}

export function buildGrantAccountsPaginationMeta(params: {
  page: number;
  pageSize: number;
  total: number;
}): GrantAccountsPaginationMeta {
  const pageSize = Math.max(1, Math.floor(params.pageSize) || 10);
  const total = Math.max(0, Math.floor(params.total) || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rawPage = Math.floor(params.page) || 1;
  const page = Math.min(Math.max(1, rawPage), totalPages);
  return {
    page,
    pageSize,
    total,
    totalPages,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}

const COSMETICS_TABLE_NAMES = [
  'cosmetics',
  'persona_cosmetic_unlocks',
  'persona_equipped_cosmetics',
  'user_cosmetic_items',
];

interface PostgrestLikeError {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
}

function extractPostgrestFields(error: unknown): {
  code: string;
  message: string;
  details: string;
  hint: string;
} {
  if (!error || typeof error !== 'object') {
    return { code: '', message: '', details: '', hint: '' };
  }
  const err = error as PostgrestLikeError;
  return {
    code: typeof err.code === 'string' ? err.code.trim() : '',
    message: typeof err.message === 'string' ? err.message.trim() : '',
    details: typeof err.details === 'string' ? err.details.trim() : '',
    hint: typeof err.hint === 'string' ? err.hint.trim() : '',
  };
}

function buildRawDiagnostic(fields: {
  code: string;
  message: string;
  details: string;
  hint: string;
}): string {
  const parts: string[] = [];
  if (fields.code || fields.message) {
    parts.push(
      fields.code && fields.message
        ? `[${fields.code}] ${fields.message}`
        : fields.code
          ? `[${fields.code}]`
          : fields.message
    );
  }
  if (fields.details) parts.push(`details: ${fields.details}`);
  if (fields.hint) parts.push(`hint: ${fields.hint}`);
  return parts.join(' | ');
}

function mentionsCosmeticsTable(message: string): boolean {
  const lower = message.toLowerCase();
  return COSMETICS_TABLE_NAMES.some(
    (tbl) => lower.includes(`"${tbl}"`) || lower.includes(`.${tbl}`) || lower.includes(`'${tbl}'`)
  );
}

/**
 * 严格判定是否为「表或函数确实不存在 / 未出现在 PostgREST Schema Cache」。
 * 故意不再使用宽泛的 `message.includes('does not exist')`，以免误吞缺列（42703）、
 * 缺类型（42704）、运算符不匹配（42883 operator）或业务异常（P0001）。
 */
export function isMissingCosmeticsTableOrRpcError(error: unknown): boolean {
  const { code, message } = extractPostgrestFields(error);
  const lower = message.toLowerCase();

  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST202') {
    return true;
  }
  if (code === '42883') {
    return !lower.includes('operator does not exist');
  }
  if (!code) {
    return (
      /relation\s+"[^"]+"\s+does not exist/i.test(message) ||
      /function\s+[^(\s]+\([^)]*\)\s+does not exist/i.test(message) ||
      lower.includes('could not find the table') ||
      lower.includes('could not find the function')
    );
  }
  return false;
}

/** 仅判定 RPC 函数自身缺失或未被 PostgREST Schema Cache 识别（供旧版回退判断） */
export function isMissingRpcFunctionError(error: unknown): boolean {
  const { code, message } = extractPostgrestFields(error);
  const lower = message.toLowerCase();
  if (code === 'PGRST202') return true;
  if (code === '42883') return !lower.includes('operator does not exist');
  if (!code) {
    return (
      /function\s+[^(\s]+\([^)]*\)\s+does not exist/i.test(message) ||
      lower.includes('could not find the function')
    );
  }
  return false;
}

/** 统一解析 Error / Supabase PostgrestError，保留真实 code / message / details / hint */
export function formatCosmeticsError(error: unknown, fallback: string): string {
  const fields = extractPostgrestFields(error);
  const { code, message } = fields;
  const lower = message.toLowerCase();
  const rawDiag = buildRawDiagnostic(fields);

  if (code === 'PGRST202' || (!code && lower.includes('could not find the function'))) {
    return `PostgREST 未识别目标 RPC 函数或参数签名不匹配（可能是执行迁移后尚未刷新 Schema Cache，或未执行 20261239）。请在 Supabase SQL Editor 执行 NOTIFY pgrst, 'reload schema';（或运行 20261240_cosmetics_rpc_schema_reload_fix.sql）。原始报错：${rawDiag}`;
  }

  if (code === 'PGRST205' || (!code && lower.includes('could not find the table'))) {
    return `PostgREST 未找到目标数据表（可能是 Schema Cache 未刷新或尚未执行迁移）。请在 Supabase SQL Editor 执行 NOTIFY pgrst, 'reload schema';。原始报错：${rawDiag}`;
  }

  if (code === '42P01' || (!code && /relation\s+"[^"]+"\s+does not exist/i.test(message))) {
    if (mentionsCosmeticsTable(message)) {
      return `数据库缺少装扮相关数据表，请确认已完整执行 20261238_cosmetics_avatar_frame_system.sql 与 20261239_cosmetics_account_inventory_and_mailbox.sql。原始报错：${rawDiag}`;
    }
    return `数据库缺少 RPC 依赖的数据表，请检查对应基础表迁移。原始报错：${rawDiag}`;
  }

  if (code === '42703') {
    return `数据库表结构缺少字段（请核对 notifications 或装扮表列结构，或运行 20261240_cosmetics_rpc_schema_reload_fix.sql 补齐）。原始报错：${rawDiag}`;
  }

  if (code === '42883') {
    return lower.includes('operator does not exist')
      ? `数据库 SQL 运算符/类型不匹配。原始报错：${rawDiag}`
      : `数据库缺少目标函数或参数类型不匹配。原始报错：${rawDiag}`;
  }

  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return `权限不足：当前账号角色不是 admin / super_admin / owner，或表/RPC 授权与 RLS 策略未放行。原始报错：${rawDiag || message}`;
  }

  if (code === '22P02') {
    return `参数格式无效（请检查目标账号 UUID 或参数值）。原始报错：${rawDiag}`;
  }

  if (code === '23505') {
    return lower.includes('slug')
      ? `装扮标识（slug）重复，请更换或留空。`
      : `存在重复数据冲突。原始报错：${rawDiag}`;
  }

  if (code === 'P0001' && message) {
    return message;
  }

  if (error instanceof Error && error.message && !code) {
    return error.message;
  }

  if (rawDiag) {
    return rawDiag;
  }

  return fallback;
}

