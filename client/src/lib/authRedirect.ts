// client/src/lib/authRedirect.ts
// 纯函数鉴权跳转与深度链接解析工具（同时适配 Web 与 Capacitor 原生环境）

export const DEFAULT_CAPACITOR_SCHEME = 'com.omnige.app';
export const AUTH_CALLBACK_PATH = '/auth/callback';
export const RESET_PASSWORD_PATH = '/auth/reset-password';

export interface RedirectUrlOptions {
  origin?: string;
  isNative?: boolean;
  scheme?: string;
  callbackPath?: string;
}

export interface ParsedOAuthParams {
  code: string | null;
  tokenHash: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  error: string | null;
  errorDescription: string | null;
  type: string | null;
}

/**
 * 检测当前是否运行在内嵌 iframe 预览窗口中（如 AI Studio 预览框）
 * 若读取 window.top 抛出跨域 SecurityError，同样说明处于受限 iframe 中
 */
export function isEmbeddedIframe(win: unknown = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!win || typeof win !== 'object') return false;
  try {
    const candidate = win as { self?: unknown; top?: unknown };
    if (typeof candidate.self === 'undefined' || typeof candidate.top === 'undefined') {
      return false;
    }
    return candidate.self !== candidate.top;
  } catch {
    return true;
  }
}

/**
 * 判断当前是否运行在 Capacitor 原生壳环境中
 */
export function isCapacitorNative(win: unknown = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!win || typeof win !== 'object') return false;
  const candidate = win as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
    location?: { protocol?: string };
  };

  if (typeof candidate.Capacitor?.isNativePlatform === 'function') {
    try {
      if (candidate.Capacitor.isNativePlatform()) {
        return true;
      }
    } catch {
      // ignore runtime check failure
    }
  }

  const platform = typeof candidate.Capacitor?.getPlatform === 'function'
    ? candidate.Capacitor.getPlatform()
    : undefined;
  if (platform === 'ios' || platform === 'android') {
    return true;
  }

  const protocol = candidate.location?.protocol;
  return protocol === 'capacitor:' || protocol === 'ionic:';
}

/**
 * 动态计算 Supabase OAuth / 邮件验证回跳地址：
 * - Web 环境: `${window.location.origin}/auth/callback`
 * - Capacitor 原生环境: `${scheme}://auth/callback` (默认 `com.omnige.app://auth/callback`)
 */
export function getAuthRedirectUrl(options: RedirectUrlOptions = {}): string {
  const callbackPath = options.callbackPath || AUTH_CALLBACK_PATH;
  const normalizedPath = callbackPath.startsWith('/') ? callbackPath : `/${callbackPath}`;

  const envScheme =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_CAPACITOR_APP_SCHEME;

  const scheme = (options.scheme || envScheme || DEFAULT_CAPACITOR_SCHEME)
    .replace(/:\/\/.*$/, '')
    .trim();

  const native = options.isNative ?? isCapacitorNative();
  if (native) {
    return `${scheme}://${normalizedPath.replace(/^\/+/, '')}`;
  }

  const fallbackOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const origin = (options.origin ?? fallbackOrigin).replace(/\/+$/, '');

  return `${origin}${normalizedPath}`;
}

/**
 * 计算密码重置邮件的回跳地址
 */
export function getPasswordResetRedirectUrl(options: RedirectUrlOptions = {}): string {
  return getAuthRedirectUrl({
    ...options,
    callbackPath: options.callbackPath || RESET_PASSWORD_PATH,
  });
}

/**
 * 校验并净化站内重定向路径，防止开放重定向漏洞 (Open Redirect)
 */
export function sanitizeInternalRedirectPath(
  rawRedirect: string | null | undefined,
  fallback = '/chat'
): string {
  if (!rawRedirect || typeof rawRedirect !== 'string') {
    return fallback;
  }

  let candidate = rawRedirect.trim();
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return fallback;
  }

  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return fallback;
  }

  // 禁止控制字符或协议注入
  if (/[\r\n\0]/.test(candidate)) {
    return fallback;
  }

  return candidate;
}

/**
 * 从 URL（Web search + hash 或 Capacitor Deep Link URL）解析 OAuth / Recovery 回调参数
 */
export function parseOAuthCallbackParams(urlOrSearch: string, hash = ''): ParsedOAuthParams {
  let searchPart = '';
  let hashPart = hash || '';

  if (urlOrSearch.includes('://')) {
    const hashIdx = urlOrSearch.indexOf('#');
    const withoutHash = hashIdx >= 0 ? urlOrSearch.slice(0, hashIdx) : urlOrSearch;
    if (!hashPart && hashIdx >= 0) {
      hashPart = urlOrSearch.slice(hashIdx);
    }
    const queryIdx = withoutHash.indexOf('?');
    searchPart = queryIdx >= 0 ? withoutHash.slice(queryIdx) : '';
  } else {
    searchPart = urlOrSearch;
  }

  const searchParams = new URLSearchParams(searchPart.startsWith('?') ? searchPart.slice(1) : searchPart);
  const hashParams = new URLSearchParams(hashPart.startsWith('#') ? hashPart.slice(1) : hashPart);

  return {
    code: searchParams.get('code') || hashParams.get('code'),
    tokenHash: searchParams.get('token_hash') || hashParams.get('token_hash'),
    accessToken: hashParams.get('access_token') || searchParams.get('access_token'),
    refreshToken: hashParams.get('refresh_token') || searchParams.get('refresh_token'),
    error: searchParams.get('error') || hashParams.get('error'),
    errorDescription:
      searchParams.get('error_description') || hashParams.get('error_description'),
    type: searchParams.get('type') || hashParams.get('type'),
  };
}

export const POST_AUTH_REDIRECT_KEY = 'omnige_post_auth_redirect';

function isAuthOnlyPath(path: string): boolean {
  return (
    path === '/login' ||
    path.startsWith('/login?') ||
    path === '/register' ||
    path.startsWith('/register?') ||
    path.startsWith('/auth/callback') ||
    path.startsWith('/auth/reset-password')
  );
}

/**
 * 持久化登录后的安全站内回跳路径（供 ProtectedRoute、AuthPage、AuthCallback 统一衔接）
 */
export function savePostAuthRedirect(rawRedirect: string | null | undefined): string | null {
  const safePath = sanitizeInternalRedirectPath(rawRedirect, '');
  if (!safePath || isAuthOnlyPath(safePath)) {
    return null;
  }
  try {
    sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, safePath);
    localStorage.setItem(POST_AUTH_REDIRECT_KEY, safePath);
  } catch {
    // ignore storage errors
  }
  return safePath;
}

/**
 * 读取已暂存的登录后回跳路径（优先 sessionStorage，其次 localStorage）
 */
export function readPostAuthRedirect(): string | null {
  try {
    const raw =
      sessionStorage.getItem(POST_AUTH_REDIRECT_KEY) ||
      localStorage.getItem(POST_AUTH_REDIRECT_KEY);
    const safePath = sanitizeInternalRedirectPath(raw, '');
    return safePath && !isAuthOnlyPath(safePath) ? safePath : null;
  } catch {
    return null;
  }
}

/**
 * 清理已消费的登录后回跳路径
 */
export function clearPostAuthRedirect(): void {
  try {
    sessionStorage.removeItem(POST_AUTH_REDIRECT_KEY);
    localStorage.removeItem(POST_AUTH_REDIRECT_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * 统一解析登录完成后的最终目标路由（优先级：pendingAction > ?redirect= > storage > fallback）
 */
export function resolvePostAuthDestination(params: {
  pendingRedirect?: string | null;
  queryRedirect?: string | null;
  storedRedirect?: string | null;
  fallback?: string;
}): string {
  const fallback = params.fallback || '/chat';
  for (const candidate of [
    params.pendingRedirect,
    params.queryRedirect,
    params.storedRedirect,
  ]) {
    const safe = sanitizeInternalRedirectPath(candidate, '');
    if (safe && !isAuthOnlyPath(safe)) {
      return safe;
    }
  }
  return fallback;
}

