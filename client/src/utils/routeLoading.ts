// client/src/utils/routeLoading.ts
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export type RouteSkeletonVariant =
  | 'chat'
  | 'feed'
  | 'home'
  | 'persona'
  | 'detail'
  | 'shop'
  | 'settings'
  | 'media-rooms'
  | 'admin'
  | 'auth'
  | 'landing'
  | 'default';

export interface LazyRetryOptions {
  retries?: number;
  baseDelayMs?: number;
  reloadOnChunkError?: boolean;
  reloadStorageKey?: string;
  reloadCooldownMs?: number;
  onRetry?: (attempt: number, error: unknown) => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface LazyModuleEntry<T extends ComponentType<any>> {
  Component: LazyExoticComponent<T>;
  preload: () => Promise<{ default: T }>;
  resetCache: () => void;
}

export interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

export interface RoutePrefetchRule {
  id: string;
  match: (pathname: string) => boolean;
  preload: () => Promise<unknown>;
}

const DEFAULT_RELOAD_STORAGE_KEY = 'omnige:chunk-reload-at';
const DEFAULT_RELOAD_COOLDOWN_MS = 30_000;

/**
 * 规范化路由路径：去除查询参数、哈希与多余尾斜杠
 */
export function normalizePathname(rawPath: string): string {
  const safe = String(rawPath || '/').trim();
  const noQuery = safe.split(/[?#]/)[0] || '/';
  const collapsed = noQuery.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
}

/**
 * 生成语义化路由过渡键：
 * 聊天工作区内部（大厅/群聊/私聊）共用同一键，避免切换会话时整个壳层卸载闪烁。
 */
export function getRouteTransitionKey(rawPath: string): string {
  const pathname = normalizePathname(rawPath);

  if (
    pathname === '/chat' ||
    pathname.startsWith('/chat/') ||
    pathname.startsWith('/private-chat/')
  ) {
    return 'chat-workspace';
  }

  return pathname;
}

/**
 * 根据路径映射对应的骨架屏版式，保证过渡前后结构连续、无跳动
 */
export function getRouteSkeletonVariant(rawPath: string): RouteSkeletonVariant {
  const pathname = normalizePathname(rawPath);

  if (pathname === '/') return 'landing';

  if (
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/auth/callback' ||
    pathname === '/auth/reset-password' ||
    pathname === '/invite' ||
    pathname === '/onboarding'
  ) {
    return 'auth';
  }

  if (
    pathname === '/chat' ||
    pathname.startsWith('/chat/') ||
    pathname.startsWith('/private-chat/')
  ) {
    return 'chat';
  }

  if (pathname === '/feed') return 'feed';
  if (pathname === '/home') return 'home';

  if (pathname === '/persona' || pathname === '/persona/create') {
    return 'persona';
  }
  if (pathname.startsWith('/persona/')) {
    return 'detail';
  }

  if (pathname === '/shop' || pathname === '/inventory' || pathname === '/emojis') {
    return 'shop';
  }

  if (
    pathname === '/voice-rooms' ||
    pathname.startsWith('/voice-room/') ||
    pathname === '/music-pavilion' ||
    pathname.startsWith('/music-pavilion/')
  ) {
    return 'media-rooms';
  }

  if (pathname === '/admin/dashboard') return 'admin';

  if (
    pathname === '/settings' ||
    pathname === '/search' ||
    pathname === '/changelog' ||
    pathname === '/feedback' ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname.startsWith('/group/') ||
    pathname.startsWith('/room/') ||
    pathname.startsWith('/join/') ||
    pathname === '/crop'
  ) {
    return 'settings';
  }

  return 'default';
}

/**
 * 判断异常是否属于动态分包加载失败（弱网波动或发版后旧哈希失效）
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const errObj = error as { name?: unknown; message?: unknown };
  const name = typeof errObj.name === 'string' ? errObj.name : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj.message === 'string'
        ? errObj.message
        : String(error);

  if (name === 'ChunkLoadError') return true;

  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|Unable to preload CSS|Failed to load module script/i.test(
    message
  );
}

/**
 * 带冷却窗口的一次性刷新守卫，防止 stale chunk 触发无限刷新循环
 */
export function shouldReloadForChunkError(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  storageKey: string = DEFAULT_RELOAD_STORAGE_KEY,
  now: number = Date.now(),
  cooldownMs: number = DEFAULT_RELOAD_COOLDOWN_MS
): boolean {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;

  if (!targetStorage) return false;

  try {
    const raw = targetStorage.getItem(storageKey);
    const lastReloadAt = raw ? Number(raw) : 0;
    if (Number.isFinite(lastReloadAt) && lastReloadAt > 0 && now - lastReloadAt < cooldownMs) {
      return false;
    }
    targetStorage.setItem(storageKey, String(now));
    return true;
  } catch {
    return false;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 创建带重试、并发去重、预加载缓存与发版分包失效恢复的懒加载组件封装
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createLazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  options: LazyRetryOptions = {}
): LazyModuleEntry<T> {
  const {
    retries = 2,
    baseDelayMs = 250,
    reloadOnChunkError = true,
    reloadStorageKey = DEFAULT_RELOAD_STORAGE_KEY,
    reloadCooldownMs = DEFAULT_RELOAD_COOLDOWN_MS,
    onRetry,
  } = options;

  let cachedPromise: Promise<{ default: T }> | null = null;

  const loadWithRetry = async (): Promise<{ default: T }> => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          onRetry?.(attempt + 1, err);
          if (baseDelayMs > 0) {
            await wait(baseDelayMs * Math.pow(2, attempt));
          }
          continue;
        }
      }
    }

    // 清理失败缓存，允许用户后续点击重试重新发起导入
    cachedPromise = null;

    if (
      reloadOnChunkError &&
      typeof window !== 'undefined' &&
      isChunkLoadError(lastError) &&
      shouldReloadForChunkError(undefined, reloadStorageKey, Date.now(), reloadCooldownMs)
    ) {
      window.location.reload();
      // 返回挂起 Promise，避免页面刷新前闪现错误页
      return new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  };

  const preload = (): Promise<{ default: T }> => {
    if (!cachedPromise) {
      cachedPromise = loadWithRetry();
    }
    return cachedPromise;
  };

  const Component = lazy(() => preload());

  return {
    Component,
    preload,
    resetCache: () => {
      cachedPromise = null;
    },
  };
}

/**
 * 检查当前网络条件是否适合空闲预加载
 */
export function shouldAllowIdlePrefetch(
  connection?: NetworkConnectionLike | null
): boolean {
  const conn =
    connection !== undefined
      ? connection
      : typeof navigator !== 'undefined'
        ? ((navigator as Navigator & { connection?: NetworkConnectionLike }).connection ?? null)
        : null;

  if (!conn) return true;
  if (conn.saveData) return false;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') {
    return false;
  }
  return true;
}

/**
 * 在浏览器空闲时段执行预加载任务，返回取消句柄
 */
export function scheduleIdlePrefetch(run: () => void, timeoutMs = 1500): () => void {
  if (typeof window === 'undefined') return () => {};
  if (!shouldAllowIdlePrefetch()) return () => {};

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };

  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(run, { timeout: timeoutMs });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }

  const timer = window.setTimeout(run, Math.min(timeoutMs, 450));
  return () => {
    window.clearTimeout(timer);
  };
}

/**
 * 创建带去重与容错的路由预加载调度器
 */
export function createRoutePrefetcher(rules: RoutePrefetchRule[]) {
  const prefetchedIds = new Set<string>();

  const prefetchRoute = (rawPath: string): Promise<void> => {
    if (!rawPath || /^https?:\/\//i.test(rawPath)) {
      return Promise.resolve();
    }
    const pathname = normalizePathname(rawPath);
    const rule = rules.find((entry) => entry.match(pathname));
    if (!rule || prefetchedIds.has(rule.id)) {
      return Promise.resolve();
    }

    prefetchedIds.add(rule.id);
    return Promise.resolve()
      .then(() => rule.preload())
      .then(() => undefined)
      .catch(() => {
        // 预加载失败不应干扰当前交互，并允许下次悬停重试
        prefetchedIds.delete(rule.id);
      });
  };

  const prefetchRoutes = (paths: string[]): void => {
    if (!shouldAllowIdlePrefetch()) return;
    for (const p of paths) {
      void prefetchRoute(p);
    }
  };

  const hasPrefetched = (rawPath: string): boolean => {
    const pathname = normalizePathname(rawPath);
    const rule = rules.find((entry) => entry.match(pathname));
    return rule ? prefetchedIds.has(rule.id) : false;
  };

  return {
    prefetchRoute,
    prefetchRoutes,
    hasPrefetched,
  };
}
