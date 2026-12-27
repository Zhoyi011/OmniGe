// client/src/utils/imageCompressionHelpers.ts
// 图片格式安全校验、WebP ≤500KB 阶梯压缩参数计算与内容指纹纯函数

export const MAX_MODERATION_BASE64_BYTES = 500 * 1024; // 500KB 二进制上限
export const MAX_MODERATION_BASE64_DATA_URL_CHARS = 700_000; // Base64 编码含头部约 685K 字符
export const MAX_SAFE_DISPLAY_DATA_URL_CHARS = 1_200_000;
export const PRECHECK_MAX_EDGE = 960;

export const ALLOWED_RASTER_MIME_TYPES = new Set([
  'image/webp',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
]);

export const COMPRESSION_MAX_EDGES = [1280, 960, 720, 560] as const;
export const COMPRESSION_QUALITIES = [0.82, 0.72, 0.6, 0.48, 0.36] as const;

const SAFE_RASTER_DATA_URL_RE =
  /^data:image\/(webp|jpeg|jpg|png|gif);base64,([A-Za-z0-9+/=]+)$/i;

export function normalizeRasterMime(mime: unknown): string {
  if (typeof mime !== 'string') return '';
  const cleaned = mime.trim().toLowerCase().split(';')[0].trim();
  if (cleaned === 'image/jpg') return 'image/jpeg';
  return cleaned;
}

export function isAllowedRasterMime(mime: unknown): boolean {
  const normalized = normalizeRasterMime(mime);
  return ALLOWED_RASTER_MIME_TYPES.has(normalized);
}

export function isSafeRasterDataUrl(
  value: unknown,
  maxChars = MAX_SAFE_DISPLAY_DATA_URL_CHARS
): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxChars) return false;
  const lowerPrefix = trimmed.slice(0, 32).toLowerCase();
  if (lowerPrefix.startsWith('data:image/svg')) return false;
  const match = trimmed.match(SAFE_RASTER_DATA_URL_RE);
  if (!match) return false;
  return match[2].length > 0;
}

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafeDisplayImageSrc(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || hasControlChars(trimmed)) return false;

  if (trimmed.startsWith('data:')) {
    return isSafeRasterDataUrl(trimmed, MAX_SAFE_DISPLAY_DATA_URL_CHARS);
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function estimateDataUrlBinaryBytes(dataUrl: string): number {
  if (!isSafeRasterDataUrl(dataUrl, Number.MAX_SAFE_INTEGER)) return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const b64 = dataUrl.slice(commaIdx + 1).trim();
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
  const limit = Math.max(64, Math.round(maxEdge));
  const longest = Math.max(safeW, safeH);
  if (longest <= limit) {
    return { width: safeW, height: safeH };
  }
  const scale = limit / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export interface CompressionStep {
  maxEdge: number;
  quality: number;
  mimeType: 'image/webp' | 'image/jpeg';
}

export function buildCompressionLadder(
  sourceWidth: number,
  sourceHeight: number
): CompressionStep[] {
  const longest = Math.max(sourceWidth, sourceHeight);
  const edges = COMPRESSION_MAX_EDGES.filter((edge, idx) => {
    if (idx === 0) return true;
    return edge <= longest || idx === COMPRESSION_MAX_EDGES.length - 1;
  });

  const steps: CompressionStep[] = [];
  for (const maxEdge of edges) {
    for (const quality of COMPRESSION_QUALITIES) {
      steps.push({ maxEdge, quality, mimeType: 'image/webp' });
    }
  }
  // 兜底 JPEG（兼容部分不支持 WebP Canvas 导出的老旧 WebView）
  steps.push(
    { maxEdge: 960, quality: 0.72, mimeType: 'image/jpeg' },
    { maxEdge: 720, quality: 0.56, mimeType: 'image/jpeg' },
    { maxEdge: 560, quality: 0.42, mimeType: 'image/jpeg' }
  );
  return steps;
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function fnvFallbackHex(bytes: Uint8Array, extra: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  const step = Math.max(1, Math.floor(bytes.length / 4096));
  for (let i = 0; i < bytes.length; i += step) {
    const b = bytes[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  for (let i = 0; i < extra.length; i += 1) {
    h1 ^= extra.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export async function computeBlobFingerprint(
  buffer: ArrayBuffer | Uint8Array,
  mimeType: string,
  byteLength: number
): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const normMime = normalizeRasterMime(mimeType) || 'image/unknown';
  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof globalThis.crypto.subtle.digest === 'function'
  ) {
    try {
      const digestBuf = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice());
      const digestHex = toHex(new Uint8Array(digestBuf));
      return `${normMime}:${byteLength}:${digestHex.slice(0, 32)}`;
    } catch {
      // fall through
    }
  }
  return `${normMime}:${byteLength}:${fnvFallbackHex(bytes, normMime)}`;
}
