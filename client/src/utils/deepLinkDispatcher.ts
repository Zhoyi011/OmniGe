// client/src/utils/deepLinkDispatcher.ts
// 跨平台深度链接统一解析、去重与路由分发器（Web / Capacitor Android / Tauri V2 Windows & Linux）

import { parseQRCode, type QRParseResult } from './qrProtocol';
import { sanitizeInternalRedirectPath, isCapacitorNative } from '../lib/authRedirect';
import { sanitizeOAuthUrlForLog } from '../lib/oauthFlowHelpers';
import { resolveCapacitorPlugin } from './capacitorBridge';
import { isTauriDesktop } from './platform';
import { recordClientLog } from '../services/clientLogService';
import {
  AUTH_CALLBACK_STAGED_EVENT,
  DEEP_LINK_STAGED_EVENT,
  consumePendingGeneralDeepLink,
  isAuthLifecycleInitialized,
  peekPendingAuthCallback,
  peekPendingGeneralDeepLink,
  stageIncomingDeepLink,
} from '../services/authLifecycleService';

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
  const seen = new Map<string, number>();

  return (rawUrl: string): boolean => {
    const normalized = rawUrl.trim();
    if (!normalized) return false;
    const now = Date.now();
    for (const [key, at] of seen.entries()) {
      if (now - at >= windowMs) {
        seen.delete(key);
      }
    }
    const prev = seen.get(normalized);
    if (prev !== undefined && now - prev < windowMs) {
      return false;
    }
    seen.set(normalized, now);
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
  try {
    const Browser = await resolveCapacitorPlugin<{ close: () => Promise<void> }>({
      pluginName: 'Browser',
      scope: '@capacitor',
      packageName: 'browser',
      exportKey: 'Browser',
    });
    await Browser?.close();
  } catch (err) {
    recordClientLog({
      level: 'warn',
      module: 'authFlow',
      message: `关闭原生授权浏览器失败: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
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
 * 统一挂载跨端深链监听与冷启动缓冲消费（Capacitor Android + Tauri V2 Windows/Linux）。
 * 若 main.tsx 已提前注册早期监听，则直接订阅 staged 事件并消费启动缓冲，避免重复绑定原生监听器。
 */
export function attachCrossPlatformDeepLinkListeners(
  navigate: (to: string, options?: { replace?: boolean }) => void
): () => void {
  let disposed = false;
  const cleanups: Array<() => void> = [];
  const shouldAccept = createDeepLinkDeduplicator(2500);

  const handleIncoming = (url?: string | null, isGeneral = false) => {
    if (disposed || !url) return;
    if (isGeneral) {
      consumePendingGeneralDeepLink(url);
    }
    void dispatchDeepLinkUrl(url, {
      navigate,
      closeNativeBrowser: closeCapacitorInAppBrowser,
      shouldAccept,
      onHandled: (action) => {
        recordClientLog({
          level: 'info',
          module: action.type === 'AUTH_CALLBACK' || action.type === 'RESET_PASSWORD' ? 'authFlow' : 'deepLink',
          message: `已完成深链路由分发: ${action.type}`,
          meta: {
            target: sanitizeOAuthUrlForLog(action.internalPath),
            scheme: action.scheme,
          },
        });
      },
    });
  };

  // 1. 订阅早期生命周期服务派发的实时深链事件
  if (typeof window !== 'undefined') {
    const onAuthCallback = (event: Event) => {
      const detail = (event as CustomEvent<{ url?: string }>).detail;
      if (detail?.url) {
        handleIncoming(detail.url, false);
      }
    };
    const onGeneralLink = (event: Event) => {
      const detail = (event as CustomEvent<{ url?: string }>).detail;
      if (detail?.url) {
        handleIncoming(detail.url, true);
      }
    };
    window.addEventListener(AUTH_CALLBACK_STAGED_EVENT, onAuthCallback);
    window.addEventListener(DEEP_LINK_STAGED_EVENT, onGeneralLink);
    cleanups.push(() => {
      window.removeEventListener(AUTH_CALLBACK_STAGED_EVENT, onAuthCallback);
      window.removeEventListener(DEEP_LINK_STAGED_EVENT, onGeneralLink);
    });

    // 2. 立即冲刷挂载前暂存的冷启动回调与普通深链
    const pendingAuth = peekPendingAuthCallback();
    if (pendingAuth?.url) {
      handleIncoming(pendingAuth.url, false);
    }
    const pendingGeneral = peekPendingGeneralDeepLink();
    if (pendingGeneral?.url) {
      handleIncoming(pendingGeneral.url, true);
    }
  }

  // 若 main.tsx 已提前注册原生监听器，不再重复绑定
  if (isAuthLifecycleInitialized()) {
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

  // 3. 兼容直接调用未执行 main.tsx 早期初始化的场景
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
          if (data?.url) {
            stageIncomingDeepLink(data.url, 'dispatcher-appUrlOpen');
          }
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
            stageIncomingDeepLink(launch.url, 'dispatcher-launchUrl');
          }
        } catch {
          // ignore launch URL probe errors
        }
      }
    });
  }

  if (isTauriDesktop()) {
    void import('@tauri-apps/plugin-deep-link')
      .then(async (mod) => {
        if (disposed || !mod) return;
        const deepLink = mod as TauriDeepLinkModuleBridge;

        if (typeof deepLink.onOpenUrl === 'function') {
          try {
            const unlisten = await deepLink.onOpenUrl((urls) => {
              if (Array.isArray(urls)) {
                for (const url of urls) {
                  stageIncomingDeepLink(url, 'dispatcher-tauri-onOpenUrl');
                }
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
              for (const url of currentUrls) {
                stageIncomingDeepLink(url, 'dispatcher-tauri-getCurrent');
              }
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
