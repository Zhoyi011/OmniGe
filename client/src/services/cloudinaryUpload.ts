// client/src/services/cloudinaryUpload.ts
// Cloudinary Unsigned 直传图床服务（用于头像、表情包、动态配图与小说封面前端直传）

export type UploadFolderCategory =
  | 'avatars'
  | 'personas'
  | 'emojis'
  | 'posts'
  | 'covers'
  | 'cosmetics'
  | 'general';

export interface CloudinaryConfig {
  cloudName: string;
  uploadPreset: string;
}

export interface CloudinaryUploadOptions {
  folder?: UploadFolderCategory;
  tags?: string[];
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
  format: string;
  isGif: boolean;
}

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

export const MAX_SIZE_BYTES_BY_CATEGORY: Record<
  UploadFolderCategory,
  { defaultMax: number; gifMax: number }
> = {
  avatars: { defaultMax: 10 * 1024 * 1024, gifMax: 10 * 1024 * 1024 },
  personas: { defaultMax: 10 * 1024 * 1024, gifMax: 10 * 1024 * 1024 },
  emojis: { defaultMax: 2 * 1024 * 1024, gifMax: 5 * 1024 * 1024 },
  posts: { defaultMax: 10 * 1024 * 1024, gifMax: 10 * 1024 * 1024 },
  covers: { defaultMax: 10 * 1024 * 1024, gifMax: 10 * 1024 * 1024 },
  cosmetics: { defaultMax: 12 * 1024 * 1024, gifMax: 12 * 1024 * 1024 },
  general: { defaultMax: 10 * 1024 * 1024, gifMax: 10 * 1024 * 1024 },
};

const DEFAULT_CLOUDINARY_CLOUD_NAME = 'dz8luzlsg';
const DEFAULT_CLOUDINARY_UPLOAD_PRESET = 'omnige';

export function getCloudinaryConfig(): CloudinaryConfig {
  const env =
    typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env
      ? (import.meta as { env: Record<string, string | undefined> }).env
      : {};

  const cloudName = (env.VITE_CLOUDINARY_CLOUD_NAME || DEFAULT_CLOUDINARY_CLOUD_NAME).trim();
  const uploadPreset = (env.VITE_CLOUDINARY_UPLOAD_PRESET || DEFAULT_CLOUDINARY_UPLOAD_PRESET).trim();

  if (!cloudName || !uploadPreset) {
    throw new Error('Cloudinary 上传配置不完整，请检查 VITE_CLOUDINARY_CLOUD_NAME 与 VITE_CLOUDINARY_UPLOAD_PRESET');
  }

  return { cloudName, uploadPreset };
}

export function buildCloudinaryUploadUrl(cloudName: string): string {
  const cleanName = cloudName.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanName)) {
    throw new Error('非法的 Cloudinary Cloud Name');
  }
  return `https://api.cloudinary.com/v1_1/${cleanName}/image/upload`;
}

export function validateImageBlob(
  blob: { type?: string; size: number },
  category: UploadFolderCategory = 'general'
): void {
  const mime = (blob.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    throw new Error('不支持的图片格式，仅支持 JPG、PNG、GIF、WebP');
  }

  const limits = MAX_SIZE_BYTES_BY_CATEGORY[category] || MAX_SIZE_BYTES_BY_CATEGORY.general;
  const isGif = mime === 'image/gif';
  const maxBytes = isGif ? limits.gifMax : limits.defaultMax;
  if (blob.size <= 0) {
    throw new Error('图片文件为空');
  }
  if (blob.size > maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`图片大小不能超过 ${mb}MB`);
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!match) {
    throw new Error('无效的 Base64 图片格式');
  }
  const mime = match[1].toLowerCase();
  const base64 = match[2];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function buildCloudinaryFormData(
  file: Blob,
  uploadPreset: string,
  options: { folder?: UploadFolderCategory; tags?: string[]; fileName?: string } = {}
): FormData {
  const formData = new FormData();
  const ext = (file.type || 'image/jpeg').split('/')[1] || 'jpg';
  const fileName = options.fileName || `omnige-${Date.now()}.${ext === 'jpeg' ? 'jpg' : ext}`;

  formData.append('file', file, fileName);
  formData.append('upload_preset', uploadPreset);
  if (options.folder) {
    formData.append('folder', `omnige/${options.folder}`);
  }
  if (options.tags && options.tags.length > 0) {
    formData.append('tags', options.tags.join(','));
  }

  return formData;
}

interface RawCloudinaryResponse {
  secure_url?: string;
  url?: string;
  public_id?: string;
  width?: number;
  height?: number;
  bytes?: number;
  format?: string;
  error?: { message?: string };
}

function parseCloudinaryResponse(payload: RawCloudinaryResponse): CloudinaryUploadResult {
  const rawUrl = payload.secure_url || payload.url || '';
  if (!rawUrl || !rawUrl.startsWith('https://')) {
    throw new Error(payload.error?.message || 'Cloudinary 返回了无效的图片链接');
  }

  const format = (payload.format || '').toLowerCase();
  return {
    url: rawUrl,
    publicId: payload.public_id || '',
    width: Number(payload.width || 0),
    height: Number(payload.height || 0),
    bytes: Number(payload.bytes || 0),
    format,
    isGif: format === 'gif',
  };
}

function uploadViaXhr(
  uploadUrl: string,
  formData: FormData,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<CloudinaryUploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl, true);

    const onAbort = () => {
      xhr.abort();
      reject(new Error('上传已取消'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as RawCloudinaryResponse;
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parseCloudinaryResponse(parsed));
        } else {
          reject(new Error(parsed.error?.message || `图片上传失败 (${xhr.status})`));
        }
      } catch {
        reject(new Error('解析 Cloudinary 响应失败'));
      }
    };

    xhr.onerror = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(new Error('网络异常，图片上传失败'));
    };

    xhr.send(formData);
  });
}

/**
 * 通用图片无签名直传 Cloudinary
 * 支持 File、Blob 或裁剪后的 Base64 DataURL
 */
export async function uploadImageToCloudinary(
  input: File | Blob | string,
  options: CloudinaryUploadOptions = {}
): Promise<CloudinaryUploadResult> {
  const folder = options.folder || 'general';
  const blob: Blob = typeof input === 'string' ? dataUrlToBlob(input) : input;

  validateImageBlob(blob, folder);

  const { cloudName, uploadPreset } = getCloudinaryConfig();
  const uploadUrl = buildCloudinaryUploadUrl(cloudName);
  const fileName = input instanceof File ? input.name : undefined;
  const formData = buildCloudinaryFormData(blob, uploadPreset, {
    folder,
    tags: options.tags,
    fileName,
  });

  if (options.onProgress && typeof XMLHttpRequest !== 'undefined') {
    return uploadViaXhr(uploadUrl, formData, options.onProgress, options.signal);
  }

  const response = await fetch(uploadUrl, {
    method: 'POST',
    body: formData,
    signal: options.signal,
  });

  const data = (await response.json().catch(() => ({}))) as RawCloudinaryResponse;
  if (!response.ok) {
    throw new Error(data.error?.message || `图片上传失败 (${response.status})`);
  }

  return parseCloudinaryResponse(data);
}

export const uploadAvatarToCloudinary = (
  input: File | Blob | string,
  kind: 'user' | 'persona' = 'user',
  options: Omit<CloudinaryUploadOptions, 'folder'> = {}
) =>
  uploadImageToCloudinary(input, {
    ...options,
    folder: kind === 'persona' ? 'personas' : 'avatars',
    tags: ['omnige', kind === 'persona' ? 'persona-avatar' : 'user-avatar', ...(options.tags || [])],
  });

export const uploadEmojiToCloudinary = (
  file: File | Blob,
  options: Omit<CloudinaryUploadOptions, 'folder'> = {}
) =>
  uploadImageToCloudinary(file, {
    ...options,
    folder: 'emojis',
    tags: ['omnige', 'emoji', ...(options.tags || [])],
  });

export const uploadPostImageToCloudinary = (
  input: File | Blob | string,
  options: Omit<CloudinaryUploadOptions, 'folder'> = {}
) =>
  uploadImageToCloudinary(input, {
    ...options,
    folder: 'posts',
    tags: ['omnige', 'post', ...(options.tags || [])],
  });

/**
 * 装扮/头像框素材直传 Cloudinary（跳过图片敏感检测 Edge Function，保留完整透明通道）
 */
export const uploadCosmeticAssetToCloudinary = (
  input: File | Blob | string,
  options: Omit<CloudinaryUploadOptions, 'folder'> = {}
) =>
  uploadImageToCloudinary(input, {
    ...options,
    folder: 'cosmetics',
    tags: ['omnige', 'cosmetic', ...(options.tags || [])],
  });
