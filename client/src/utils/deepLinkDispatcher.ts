// client/src/utils/deepLinkDispatcher.ts
// 跨平台深度链接统一解析、去重与路由分发器（Web / Capacitor Android / Tauri V2 Windows & Linux）

import { parseQRCode, type QRParseResult } from './qrProtocol';
import { sanitizeInternalRedirectPath, isCapacitorNative } from '../lib/authRedirect';
import { resolveCapacitorPlugin } from './capacitorBridge';
import { isTauriDesktop } from './platform';
import { recordClientLog } from '../services/clientLogService';

export interface DeepLinkAction extends QRParseResult {
  internalPath: string;
}

export interface DeepLinkDispatchDeps {
  navigate: (to: string, options?: { replace?: boolean }) => void;
  closeNativeBrowser?: () => Promise<void>;
  onHandled?: (action: DeepLinkAction) => void;
  shouldAccept?: (rawUrl: string) => boolean;
}

/**
 * 将系统唤起的 URL（如 omnige://、wanwuge://、com.omnige.app:// 或站内 https://）
 * 解析为经安全净化的站内路由动作；非法、外部或无法识别的链接返回 null。
 */
export function parseDeepLink(rawUrl: string | null | undefined): DeepLinkAction | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const parsed = parseQRCode(trimmed);
  if (parsed.type === 'PLAIN_TEXT' || parsed.type === 'EXTERNAL_URL') {
    return null;
  }
  if (!parsed.redirectUrl) {
    return null;
  }

  // 安全净化站内路径，防止开放重定向与控制字符注入
  const safePath = sanitizeInternalRedirectPath(parsed.redirectUrl, '');
  if (!safePath) {
    return null;
  }

  return {
    ...parsed,
    internalPath: safePath,
  };
}

/**
 * 防止冷启动 getLaunchUrl/getCurrent 与运行时 appUrlOpen/onOpenUrl 在短时间内重复分发同一条深链
 */
export function createDeepLinkDeduplicator(windowMs = 1500): (rawUrl: string) => boolean {
  let lastUrl = '';
  let lastAt = 0;

  return (rawUrl: string): boolean => {
    const normalized = rawUrl.trim();
    if (!normalized) return false;
    const now = Date.now();
    if (normalized === lastUrl && now - lastAt < windowMs) {
      return false;
    }
    lastUrl = normalized;
    lastAt = now;
    return true;
  };
}

/**
 * 统一执行一次深链 URL 路由分发
 */
export async function dispatchDeepLinkUrl(
  rawUrl: string | null | undefined,
  deps: DeepLinkDispatchDeps
): Promise<boolean> {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (deps.shouldAccept && !deps.shouldAccept(trimmed)) {
    return false;
  }

  const action = parseDeepLink(trimmed);
  if (!action) {
    return false;
  }

  // 登录/重置密码回调优先关闭原生内嵌浏览器浮层
  if (action.type === 'AUTH_CALLBACK' || action.type === 'RESET_PASSWORD') {
    try {
      await deps.closeNativeBrowser?.();
    } catch {
      // ignore browser close failure
    }
  }

  deps.navigate(action.internalPath, {
    replace: Boolean(action.replaceHistory),
  });
  deps.onHandled?.(action);
  return true;
}

async function closeCapacitorInAppBrowser(): Promise<void> {
  if (!isCapacitorNative()) return;
  const Browser = await resolveCapacitorPlugin<{ close: () => Promise<void> }>({
    pluginName: 'Browser',
    scope: '@capacitor',
    packageName: 'browser',
    exportKey: 'Browser',
  });
  await Browser?.close();
}

interface CapacitorAppDeepLinkBridge {
  addListener: (
    event: 'appUrlOpen',
    cb: (data: { url?: string }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
  getLaunchUrl?: () => Promise<{ url?: string } | null | undefined>;
}

interface TauriDeepLinkModuleBridge {
  getCurrent?: () => Promise<string[] | null | undefined>;
  onOpenUrl?: (handler: (urls: string[]) => void) => Promise<() => void>;
}

/**
 * 统一挂载跨端深链监听（Capacitor Android + Tauri V2 Windows/Linux），
 * 返回异步清理函数；Web/PWA 环境自动空操作安全返回。
 */
export function attachCrossPlatformDeepLinkListeners(
  navigate: (to: string, options?: { replace?: boolean }) => void
): () => void {
  let disposed = false;
  const cleanups: Array<() => void> = [];
  const shouldAccept = createDeepLinkDeduplicator(1500);

  const handleIncoming = (url?: string | null) => {
    if (disposed || !url) return;
    void dispatchDeepLinkUrl(url, {
      navigate,
      closeNativeBrowser: closeCapacitorInAppBrowser,
      shouldAccept,
    });
  };

  // 1. Capacitor Android / iOS：监听热启动 appUrlOpen + 冷启动 getLaunchUrl
  if (isCapacitorNative()) {
    void resolveCapacitorPlugin<CapacitorAppDeepLinkBridge>({
      pluginName: 'App',
      scope: '@capacitor',
      packageName: 'app',
      exportKey: 'App',
    }).then(async (CapacitorApp) => {
      if (!CapacitorApp || disposed) return;

      try {
        const handle = await CapacitorApp.addListener('appUrlOpen', (data) => {
          handleIncoming(data?.url);
        });
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          cleanups.push(() => {
            void handle.remove().catch(() => {});
          });
        }
      } catch {
        // ignore listener failure in non-native contexts
      }

      if (typeof CapacitorApp.getLaunchUrl === 'function') {
        try {
          const launch = await CapacitorApp.getLaunchUrl();
          if (launch?.url) {
            handleIncoming(launch.url);
          }
        } catch {
          // ignore launch URL probe errors
        }
      }
    });
  }

  // 2. Tauri V2 Desktop（Windows / Linux / macOS）：监听运行时 onOpenUrl + 冷启动 getCurrent
  if (isTauriDesktop()) {
    void import('@tauri-apps/plugin-deep-link')
      .then(async (mod) => {
        if (disposed || !mod) return;
        const deepLink = mod as TauriDeepLinkModuleBridge;

        if (typeof deepLink.onOpenUrl === 'function') {
          try {
            const unlisten = await deepLink.onOpenUrl((urls) => {
              if (Array.isArray(urls)) {
                for (const url of urls) handleIncoming(url);
              }
            });
            if (disposed) {
              unlisten();
            } else {
              cleanups.push(unlisten);
            }
          } catch (err) {
            recordClientLog({
              level: 'warn',
              module: 'deepLink',
              message: `Tauri onOpenUrl 注册失败: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }

        if (typeof deepLink.getCurrent === 'function') {
          try {
            const currentUrls = await deepLink.getCurrent();
            if (Array.isArray(currentUrls)) {
              for (const url of currentUrls) handleIncoming(url);
            }
          } catch (err) {
            recordClientLog({
              level: 'warn',
              module: 'deepLink',
              message: `Tauri getCurrent 读取失败: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }
      })
      .catch((err) => {
        recordClientLog({
          level: 'warn',
          module: 'deepLink',
          message: `Tauri deep-link 插件加载失败: ${err instanceof Error ? err.message : String(err)}`,
        });
      });
  }

  return () => {
    disposed = true;
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // ignore cleanup error
      }
    }
  };
}
