// client/src/services/authLifecycleService.ts
// 在应用启动最早期注册跨端深链与前后台生命周期监听（Capacitor Android / Tauri V2 / Web），
// 解决冷启动/Activity 重建错过首条 OAuth 回调 URL 及从外部浏览器返回时无法触发会话检查的问题。

import { isCapacitorNative } from '../lib/authRedirect';
import {
  PENDING_OAUTH_CALLBACK_KEY,
  PENDING_OAUTH_FLOW_KEY,
  createPendingCallbackBuffer,
  isAuthCallbackUrl,
  parsePendingOAuthFlow,
  sanitizeOAuthUrlForLog,
  type PendingOAuthFlowState,
  type StagedCallbackEntry,
} from '../lib/oauthFlowHelpers';
import { resolveCapacitorPlugin } from '../utils/capacitorBridge';
import { isTauriDesktop } from '../utils/platform';
import { recordClientLog } from './clientLogService';

export const APP_RESUME_EVENT = 'omnige:app-resume';
export const AUTH_CALLBACK_STAGED_EVENT = 'omnige:auth-callback';
export const DEEP_LINK_STAGED_EVENT = 'omnige:deep-link';

interface CapacitorAppBridge {
  addListener: (
    event: 'appUrlOpen' | 'appStateChange',
    cb: (data: { url?: string; isActive?: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
  getLaunchUrl?: () => Promise<{ url?: string } | null | undefined>;
}

interface TauriDeepLinkBridge {
  getCurrent?: () => Promise<string[] | null | undefined>;
  onOpenUrl?: (handler: (urls: string[]) => void) => Promise<() => void>;
}

const authCallbackBuffer = createPendingCallbackBuffer({ ttlMs: 90_000, consumedTtlMs: 5 * 60_000 });
const generalDeepLinkBuffer = createPendingCallbackBuffer({ ttlMs: 45_000, consumedTtlMs: 60_000 });

let initialized = false;
let lastResumeAt = 0;
let memoryPendingFlow: PendingOAuthFlowState | null = null;
let browserWasOpenedAt = 0;
const activeCleanups: Array<() => void> = [];

function emitResume(source: 'capacitor' | 'visibility' | 'focus', rawActive = true): void {
  if (!rawActive || typeof window === 'undefined') return;
  const now = Date.now();
  // 防止 appStateChange + visibilitychange + focus 在 400ms 内连续触发三次
  if (now - lastResumeAt < 400) return;
  lastResumeAt = now;

  recordClientLog({
    level: 'info',
    module: 'lifecycle',
    message: `应用回到前台 (${source})`,
    meta: {
      source,
      hasPendingOAuth: Boolean(readPendingOAuthFlow()),
      hasPendingCallback: Boolean(peekPendingAuthCallback()),
    },
  });

  window.dispatchEvent(
    new CustomEvent(APP_RESUME_EVENT, {
      detail: { source, timestamp: now },
    })
  );
}

function persistPendingCallback(entry: StagedCallbackEntry | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (entry) {
      sessionStorage.setItem(PENDING_OAUTH_CALLBACK_KEY, JSON.stringify(entry));
    } else {
      sessionStorage.removeItem(PENDING_OAUTH_CALLBACK_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function hydratePendingCallback(): StagedCallbackEntry | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(PENDING_OAUTH_CALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StagedCallbackEntry>;
    if (typeof parsed?.url !== 'string' || !parsed.url.trim()) return null;
    if (typeof parsed.stagedAt !== 'number' || Date.now() - parsed.stagedAt >= 90_000) {
      sessionStorage.removeItem(PENDING_OAUTH_CALLBACK_KEY);
      return null;
    }
    return {
      url: parsed.url.trim(),
      stagedAt: parsed.stagedAt,
      source: typeof parsed.source === 'string' ? parsed.source : 'storage',
    };
  } catch {
    return null;
  }
}

export function stageIncomingDeepLink(rawUrl: string | null | undefined, source = 'unknown'): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  const isAuth = isAuthCallbackUrl(trimmed);
  const buffer = isAuth ? authCallbackBuffer : generalDeepLinkBuffer;
  const staged = buffer.stage(trimmed, source);
  if (!staged) {
    return false;
  }

  recordClientLog({
    level: 'info',
    module: isAuth ? 'authFlow' : 'deepLink',
    message: isAuth ? `收到 OAuth 回调深链 (${source})` : `收到深度链接 (${source})`,
    meta: {
      url: sanitizeOAuthUrlForLog(trimmed),
      source,
    },
  });

  if (isAuth) {
    const entry = authCallbackBuffer.peek();
    if (entry) persistPendingCallback(entry);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(AUTH_CALLBACK_STAGED_EVENT, {
          detail: { url: trimmed, source },
        })
      );
    }
  } else if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(DEEP_LINK_STAGED_EVENT, {
        detail: { url: trimmed, source },
      })
    );
  }

  return true;
}

export function peekPendingAuthCallback(): StagedCallbackEntry | null {
  const mem = authCallbackBuffer.peek();
  if (mem) return mem;
  const stored = hydratePendingCallback();
  if (stored && !authCallbackBuffer.isConsumed(stored.url)) {
    authCallbackBuffer.stage(stored.url, stored.source, stored.stagedAt);
    return authCallbackBuffer.peek();
  }
  return null;
}

export function consumePendingAuthCallback(rawUrl?: string | null): StagedCallbackEntry | null {
  const entry = authCallbackBuffer.consume(rawUrl);
  persistPendingCallback(null);
  return entry;
}

export function clearPendingAuthCallback(): void {
  authCallbackBuffer.clear();
  persistPendingCallback(null);
}

export function peekPendingGeneralDeepLink(): StagedCallbackEntry | null {
  return generalDeepLinkBuffer.peek();
}

export function consumePendingGeneralDeepLink(rawUrl?: string | null): StagedCallbackEntry | null {
  return generalDeepLinkBuffer.consume(rawUrl);
}

export function savePendingOAuthFlow(flow: PendingOAuthFlowState): void {
  memoryPendingFlow = flow;
  if (flow.mode === 'native') {
    browserWasOpenedAt = flow.startedAt;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(PENDING_OAUTH_FLOW_KEY, JSON.stringify(flow));
    }
  } catch {
    // ignore storage errors
  }
}

export function readPendingOAuthFlow(): PendingOAuthFlowState | null {
  if (memoryPendingFlow) {
    const parsedMem = parsePendingOAuthFlow(JSON.stringify(memoryPendingFlow));
    if (parsedMem) return parsedMem;
    memoryPendingFlow = null;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const parsed = parsePendingOAuthFlow(sessionStorage.getItem(PENDING_OAUTH_FLOW_KEY));
      if (parsed) {
        memoryPendingFlow = parsed;
        return parsed;
      }
      sessionStorage.removeItem(PENDING_OAUTH_FLOW_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function clearPendingOAuthFlow(): void {
  memoryPendingFlow = null;
  browserWasOpenedAt = 0;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(PENDING_OAUTH_FLOW_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getLastBrowserOpenedAt(): number {
  return browserWasOpenedAt;
}

/**
 * 在 main.tsx 中尽早调用一次：
 * 1. 注册 Capacitor appUrlOpen + getLaunchUrl + appStateChange
 * 2. 注册 Tauri onOpenUrl + getCurrent
 * 3. 注册 Web visibilitychange + window.focus 前后台恢复事件
 */
export function initEarlyAuthAndDeepLinkLifecycle(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // 预检当前浏览器 URL 是否本身就是 /auth/callback（冷启动直接带参进入 Web/PWA）
  try {
    const href = window.location.href;
    if (isAuthCallbackUrl(href) && (window.location.search || window.location.hash)) {
      stageIncomingDeepLink(href, 'initial-location');
    }
  } catch {
    // ignore location inspection failure
  }

  // 1. Web / WebView 可见性与聚焦事件
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      emitResume('visibility', true);
    }
  };
  const handleFocus = () => {
    emitResume('focus', true);
  };
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('focus', handleFocus);
  activeCleanups.push(() => {
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('focus', handleFocus);
  });

  // 2. Capacitor Android / iOS 原生桥接：appUrlOpen + appStateChange + getLaunchUrl
  if (isCapacitorNative()) {
    void resolveCapacitorPlugin<CapacitorAppBridge>({
      pluginName: 'App',
      scope: '@capacitor',
      packageName: 'app',
      exportKey: 'App',
    })
      .then(async (CapacitorApp) => {
        if (!CapacitorApp) {
          recordClientLog({
            level: 'warn',
            module: 'lifecycle',
            message: 'Capacitor App 插件不可用，仅使用 Web 生命周期事件',
          });
          return;
        }

        try {
          const urlHandle = await CapacitorApp.addListener('appUrlOpen', (data) => {
            if (data?.url) {
              stageIncomingDeepLink(data.url, 'capacitor-appUrlOpen');
            }
          });
          activeCleanups.push(() => {
            void urlHandle.remove().catch(() => {});
          });
        } catch (err) {
          recordClientLog({
            level: 'warn',
            module: 'deepLink',
            message: `Capacitor appUrlOpen 注册失败: ${err instanceof Error ? err.message : String(err)}`,
          });
        }

        try {
          const stateHandle = await CapacitorApp.addListener('appStateChange', (state) => {
            const isActive = Boolean(state?.isActive);
            if (isActive) {
              emitResume('capacitor', true);
            } else if (readPendingOAuthFlow()) {
              recordClientLog({
                level: 'info',
                module: 'lifecycle',
                message: '应用进入后台（等待外部授权浏览器返回）',
              });
            }
          });
          activeCleanups.push(() => {
            void stateHandle.remove().catch(() => {});
          });
        } catch (err) {
          recordClientLog({
            level: 'warn',
            module: 'lifecycle',
            message: `Capacitor appStateChange 注册失败: ${err instanceof Error ? err.message : String(err)}`,
          });
        }

        if (typeof CapacitorApp.getLaunchUrl === 'function') {
          try {
            const launch = await CapacitorApp.getLaunchUrl();
            if (launch?.url) {
              stageIncomingDeepLink(launch.url, 'capacitor-launchUrl');
            }
          } catch (err) {
            recordClientLog({
              level: 'warn',
              module: 'deepLink',
              message: `Capacitor getLaunchUrl 读取失败: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }
      })
      .catch((err) => {
        recordClientLog({
          level: 'warn',
          module: 'lifecycle',
          message: `早期加载 Capacitor App 桥接失败: ${err instanceof Error ? err.message : String(err)}`,
        });
      });
  }

  // 3. Tauri V2 Desktop：onOpenUrl + getCurrent
  if (isTauriDesktop()) {
    void import('@tauri-apps/plugin-deep-link')
      .then(async (mod) => {
        if (!mod) return;
        const deepLink = mod as TauriDeepLinkBridge;

        if (typeof deepLink.onOpenUrl === 'function') {
          try {
            const unlisten = await deepLink.onOpenUrl((urls) => {
              if (Array.isArray(urls)) {
                for (const url of urls) {
                  stageIncomingDeepLink(url, 'tauri-onOpenUrl');
                }
              }
            });
            activeCleanups.push(unlisten);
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
                stageIncomingDeepLink(url, 'tauri-getCurrent');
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
}

export function isAuthLifecycleInitialized(): boolean {
  return initialized;
}
