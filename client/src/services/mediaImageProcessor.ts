// client/src/services/mediaImageProcessor.ts
// 客户端图片压缩与格式转换服务：预审缩略图生成、≤500KB WebP Base64 压缩与本地缓存去重

import { validateImageBlob, dataUrlToBlob } from './cloudinaryUpload';
import { mediaCacheService } from './mediaCacheService';
import {
  buildCompressionLadder,
  computeBlobFingerprint,
  computeScaledDimensions,
  estimateDataUrlBinaryBytes,
  isAllowedRasterMime,
  isSafeRasterDataUrl,
  MAX_MODERATION_BASE64_BYTES,
  normalizeRasterMime,
  PRECHECK_MAX_EDGE,
} from '../utils/imageCompressionHelpers';

export interface ProcessedModerationImage {
  fingerprint: string;
  originalBlob: Blob;
  precheckDataUrl: string;
  storageDataUrl: string;
  byteSize: number;
  width: number;
  height: number;
  mimeType: string;
  fromCache: boolean;
}

function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsArrayBuffer(blob);
  });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('图片编码失败'));
      }
    };
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

interface DecodedRasterImage {
  width: number;
  height: number;
  drawToCanvas: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}

async function decodeRasterImage(blob: Blob): Promise<DecodedRasterImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        width: bitmap.width || 1,
        height: bitmap.height || 1,
        drawToCanvas: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // fallback to HTMLImageElement
    }
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('当前环境不支持图片画布解码');
  }

  const objectUrl = URL.createObjectURL(blob);
  return new Promise<DecodedRasterImage>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width || 1,
        height: img.naturalHeight || img.height || 1,
        drawToCanvas: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('图片解码失败，请更换有效图片文件'));
    };
    img.src = objectUrl;
  });
}

function renderCanvasDataUrl(
  decoded: DecodedRasterImage,
  targetW: number,
  targetH: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 若转为 JPEG 则铺白底，防止透明像素变黑
  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  decoded.drawToCanvas(ctx, targetW, targetH);
  const out = canvas.toDataURL(mimeType, quality);
  if (mimeType === 'image/webp' && !out.startsWith('data:image/webp')) {
    return null;
  }
  return out;
}

/**
 * 在任何图床上传前完成光栅校验、指纹缓存命中检测与 ≤500KB WebP Base64 压缩
 */
export async function compressImageForModerationAndStorage(
  input: File | Blob | string,
  options: { maxBytes?: number; skipCache?: boolean } = {}
): Promise<ProcessedModerationImage> {
  const maxBytes = options.maxBytes ?? MAX_MODERATION_BASE64_BYTES;
  const originalBlob: Blob = typeof input === 'string' ? dataUrlToBlob(input) : input;

  const rawMime = normalizeRasterMime(originalBlob.type);
  if (!isAllowedRasterMime(rawMime)) {
    throw new Error('不支持的图片格式，仅支持 JPG、PNG、GIF、WebP');
  }
  validateImageBlob(originalBlob, 'posts');

  const arrayBuffer = await readBlobAsArrayBuffer(originalBlob);
  const fingerprint = await computeBlobFingerprint(arrayBuffer, rawMime, originalBlob.size);

  if (!options.skipCache) {
    const cached = await mediaCacheService.getCompressed(fingerprint);
    if (cached && cached.byteSize <= maxBytes) {
      return {
        fingerprint,
        originalBlob,
        precheckDataUrl: cached.precheckDataUrl,
        storageDataUrl: cached.storageDataUrl,
        byteSize: cached.byteSize,
        width: cached.width,
        height: cached.height,
        mimeType: cached.mimeType,
        fromCache: true,
      };
    }
  }

  const decoded = await decodeRasterImage(originalBlob);
  try {
    const preDims = computeScaledDimensions(decoded.width, decoded.height, PRECHECK_MAX_EDGE);
    const precheckDataUrl =
      renderCanvasDataUrl(decoded, preDims.width, preDims.height, 'image/webp', 0.78) ||
      renderCanvasDataUrl(decoded, preDims.width, preDims.height, 'image/jpeg', 0.75);

    if (!precheckDataUrl || !isSafeRasterDataUrl(precheckDataUrl)) {
      throw new Error('图片预处理编码失败');
    }

    let storageDataUrl = '';
    let storageMime = 'image/webp';
    let storageBytes = 0;

    // 轻量静态或动态 GIF 若本身 ≤ 500KB，直接保留原图编码以维持动效
    if (rawMime === 'image/gif' && originalBlob.size <= maxBytes) {
      const gifDataUrl = await readBlobAsDataUrl(originalBlob);
      if (isSafeRasterDataUrl(gifDataUrl)) {
        storageDataUrl = gifDataUrl;
        storageMime = 'image/gif';
        storageBytes = estimateDataUrlBinaryBytes(gifDataUrl);
      }
    }

    if (!storageDataUrl) {
      const steps = buildCompressionLadder(decoded.width, decoded.height);
      let smallestDataUrl = '';
      let smallestBytes = Number.MAX_SAFE_INTEGER;
      let smallestMime = 'image/webp';

      for (const step of steps) {
        const dims = computeScaledDimensions(decoded.width, decoded.height, step.maxEdge);
        const candidate = renderCanvasDataUrl(
          decoded,
          dims.width,
          dims.height,
          step.mimeType,
          step.quality
        );
        if (!candidate || !isSafeRasterDataUrl(candidate)) continue;
        const byteCount = estimateDataUrlBinaryBytes(candidate);
        if (byteCount < smallestBytes) {
          smallestBytes = byteCount;
          smallestDataUrl = candidate;
          smallestMime = step.mimeType;
        }
        if (byteCount > 0 && byteCount <= maxBytes) {
          storageDataUrl = candidate;
          storageMime = step.mimeType;
          storageBytes = byteCount;
          break;
        }
      }

      if (!storageDataUrl && smallestDataUrl && smallestBytes <= maxBytes * 1.1) {
        storageDataUrl = smallestDataUrl;
        storageMime = smallestMime;
        storageBytes = smallestBytes;
      }
    }

    if (!storageDataUrl || !isSafeRasterDataUrl(storageDataUrl)) {
      throw new Error('图片体积过大，压缩后仍超出安全限制，请裁剪或更换图片');
    }

    const result: ProcessedModerationImage = {
      fingerprint,
      originalBlob,
      precheckDataUrl,
      storageDataUrl,
      byteSize: storageBytes || estimateDataUrlBinaryBytes(storageDataUrl),
      width: decoded.width,
      height: decoded.height,
      mimeType: storageMime,
      fromCache: false,
    };

    if (!options.skipCache) {
      void mediaCacheService.setCompressed({
        fingerprint,
        precheckDataUrl: result.precheckDataUrl,
        storageDataUrl: result.storageDataUrl,
        mimeType: result.mimeType,
        byteSize: result.byteSize,
        width: result.width,
        height: result.height,
      });
    }

    return result;
  } finally {
    decoded.cleanup();
  }
}
