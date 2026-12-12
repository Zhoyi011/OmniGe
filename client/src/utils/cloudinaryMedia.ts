// client/src/utils/cloudinaryMedia.ts
// 统一管理 Cloudinary 静态资源与本地缓存，避免动态拼接变换参数造成重复请求与额度浪费

export const BYOK_TUTORIAL_VIDEO_URL =
  'https://res.cloudinary.com/dz8luzlsg/video/upload/v1797087896/fgn6b7jpz8fcgw89subt.mp4';

const MAX_LOADED_MEDIA_CACHE = 500;
const loadedMediaUrlCache = new Set<string>();

const BYOK_TUTORIAL_CACHE_KEY = 'omnige_byok_tutorial_state_v1';

const REDUNDANT_TRANSFORM_QUERY_KEYS = new Set(['w', 'h', 'c', 'q', 'f', 'blur', 'dpr', 'fit']);

/**
 * 规范化 Cloudinary URL：
 * 移除历史代码中可能动态拼接的查询变换参数（如 ?w=128&c=limit&q=80&f=auto），
 * 确保不同尺寸或重复挂载的组件命中同一份 CDN / 浏览器 / Service Worker 缓存。
 */
export function normalizeCloudinaryOriginalUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed || !trimmed.includes('cloudinary.com')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    let mutated = false;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (REDUNDANT_TRANSFORM_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
        mutated = true;
      }
    }
    if (!mutated) return trimmed;
    const search = parsed.searchParams.toString();
    return `${parsed.origin}${parsed.pathname}${search ? `?${search}` : ''}${parsed.hash}`;
  } catch {
    return trimmed;
  }
}

export function hasLoadedMediaUrl(url: string): boolean {
  if (!url) return false;
  return loadedMediaUrlCache.has(url);
}

export function markMediaUrlLoaded(url: string): void {
  if (!url) return;
  if (loadedMediaUrlCache.has(url)) return;
  if (loadedMediaUrlCache.size >= MAX_LOADED_MEDIA_CACHE) {
    const oldest = loadedMediaUrlCache.values().next().value;
    if (oldest) {
      loadedMediaUrlCache.delete(oldest);
    }
  }
  loadedMediaUrlCache.add(url);
}

export interface ByokTutorialCacheState {
  metadataLoaded?: boolean;
  lastViewedAt?: number;
}

export function getByokTutorialCacheState(): ByokTutorialCacheState {
  try {
    const raw = localStorage.getItem(BYOK_TUTORIAL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ByokTutorialCacheState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function updateByokTutorialCacheState(patch: Partial<ByokTutorialCacheState>): void {
  try {
    const prev = getByokTutorialCacheState();
    const next: ByokTutorialCacheState = {
      ...prev,
      ...patch,
    };
    localStorage.setItem(BYOK_TUTORIAL_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}
