// client/src/lib/supabase.ts
// 万物阁 Supabase BaaS 单例客户端与统一 Auth 适配器（完整无错增强版）

import {
  createClient,
  type AuthChangeEvent,
  type Provider,
  type Session,
  type SupabaseClient,
  type User as SupabaseUser,
  type UserIdentity,
} from '@supabase/supabase-js';
import type { User } from '../services/api';
import { DEFAULT_AVATAR_URL, DEFAULT_USER_EQUIPPED_ITEMS } from '../constants/assets';
import { resolveSupabaseClientKey } from './supabaseKey';
import { resolveCapacitorPlugin } from '../utils/capacitorBridge';
import { emitClientLog } from '../services/clientLogBridge';
import { openExternalUrlSafely, triggerSafeAnchorOpen } from '../constants/externalLinks';
import {
  classifyLoginIdentifier,
  deriveFallbackUsernameFromEmail,
  mapUsernameDbError,
  validateUsername,
} from '../utils/usernameHelpers';
import {
  EmailNotConfirmedAuthError,
  isEmailNotConfirmedError,
  validateEmailOtpInput,
} from '../utils/emailVerificationHelpers';
import {
  classifyNetworkError,
  createSupabaseResilientFetch,
  fetchWithTimeoutRetry,
  stripTrailingSlashes,
} from '../utils/networkResilience';
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  computeSupabaseReconnectAfterMs,
} from '../services/socketResilience';
import {
  AUTH_CALLBACK_PATH,
  DEFAULT_CAPACITOR_SCHEME,
  POST_AUTH_REDIRECT_KEY,
  RESET_PASSWORD_PATH,
  clearPostAuthRedirect,
  getAuthRedirectUrl,
  getPasswordResetRedirectUrl,
  isCapacitorNative,
  isEmbeddedIframe,
  parseOAuthCallbackParams,
  readPostAuthRedirect,
  resolvePostAuthDestination,
  sanitizeInternalRedirectPath,
  savePostAuthRedirect,
} from './authRedirect';

export {
  AUTH_CALLBACK_PATH,
  DEFAULT_CAPACITOR_SCHEME,
  POST_AUTH_REDIRECT_KEY,
  RESET_PASSWORD_PATH,
  clearPostAuthRedirect,
  getAuthRedirectUrl,
  getPasswordResetRedirectUrl,
  isCapacitorNative,
  isEmbeddedIframe,
  parseOAuthCallbackParams,
  readPostAuthRedirect,
  resolvePostAuthDestination,
  sanitizeInternalRedirectPath,
  savePostAuthRedirect,
};

export type SupportedOAuthProvider = 'github' | 'discord' | 'google';
export type { UserIdentity };

export interface OAuthStartResult {
  mode: 'redirect' | 'popup' | 'native' | 'native-token';
  url?: string;
  popupBlocked?: boolean;
  browserFallback?: boolean;
  cancelled?: boolean;
}

function logAuthEvent(
  level: 'info' | 'warn' | 'error',
  message: string,
  meta?: Record<string, unknown>
): void {
  emitClientLog({
    level,
    module: 'authFlow',
    message,
    meta,
  });
}

export const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '40732289282-aun1bipor3mpmgl7s5kaki6080q2id59.apps.googleusercontent.com';

export const SUPABASE_AUTH_STORAGE_KEY = 'omnige-supabase-auth';

const env =
  typeof import.meta !== 'undefined' &&
  (import.meta as { env?: Record<string, string | undefined> }).env
    ? (import.meta as { env: Record<string, string | undefined> }).env
    : {};

const { url: rawSupabaseUrl, key: rawSupabaseClientKey } = resolveSupabaseClientKey(env);

export const isValidSupabaseUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const isSupabaseConfigured = Boolean(
  rawSupabaseUrl &&
    isValidSupabaseUrl(rawSupabaseUrl) &&
    rawSupabaseClientKey &&
    rawSupabaseClientKey.length > 10
);

if (!isSupabaseConfigured && typeof console !== 'undefined') {
  console.warn(
    '[Supabase] VITE_SUPABASE_URL 或 VITE_SUPABASE_PUBLISHABLE_KEY 未配置，云端服务将无法访问。'
  );
}

const CLIENT_URL = isValidSupabaseUrl(rawSupabaseUrl)
  ? stripTrailingSlashes(rawSupabaseUrl)
  : 'https://placeholder.supabase.co';
const CLIENT_KEY = rawSupabaseClientKey || 'placeholder-publishable-key';

export const supabase: SupabaseClient = createClient(CLIENT_URL, CLIENT_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
    storageKey: SUPABASE_AUTH_STORAGE_KEY,
  },
  realtime: {
    heartbeatIntervalMs: DEFAULT_HEARTBEAT_INTERVAL_MS,
    timeout: 15_000,
    reconnectAfterMs: computeSupabaseReconnectAfterMs,
  },
  global: {
    fetch: createSupabaseResilientFetch({
      timeoutMs: 15_000,
      functionTimeoutMs: 55_000,
      retries: 1,
    }),
  },
});

export function getSupabasePublicConfig(): {
  configured: boolean;
  url: string;
  key: string;
} {
  return {
    configured: isSupabaseConfigured,
    url: CLIENT_URL,
    key: CLIENT_KEY,
  };
}

export function getSupabaseKeepaliveCredentials(): {
  configured: boolean;
  url: string;
  key: string;
  accessToken: string | null;
} {
  let accessToken: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPABASE_AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          access_token?: unknown;
          currentSession?: { access_token?: unknown };
          session?: { access_token?: unknown };
        };
        const candidate =
          parsed?.access_token ??
          parsed?.currentSession?.access_token ??
          parsed?.session?.access_token;
        if (typeof candidate === 'string' && candidate.trim()) {
          accessToken = candidate;
        }
      }
    } catch {
      accessToken = null;
    }
  }
  return {
    configured: isSupabaseConfigured,
    url: CLIENT_URL,
    key: CLIENT_KEY,
    accessToken,
  };
}

function assertSupabaseConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase 尚未配置，请检查 VITE_SUPABASE_URL 与 VITE_SUPABASE_PUBLISHABLE_KEY'
    );
  }
}

async function dispatchOAuthUrl(url: string | undefined, native: boolean, inIframe: boolean): Promise<OAuthStartResult> {
  if (!url || !isValidSupabaseUrl(url)) {
    logAuthEvent('warn', 'OAuth 授权地址缺失或无效', { native, inIframe });
    return { mode: 'redirect' };
  }

  const safeOrigin = (() => {
    try {
      const parsed = new URL(url);
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      return '[invalid-url]';
    }
  })();

  if (native) {
    try {
      const Browser = await resolveCapacitorPlugin<{
        open: (options: { url: string }) => Promise<void>;
      }>({
        pluginName: 'Browser',
        scope: '@capacitor',
        packageName: 'browser',
        exportKey: 'Browser',
      });
      if (Browser) {
        await Browser.open({ url });
        logAuthEvent('info', '已通过 Capacitor Browser 拉起外部授权页', { target: safeOrigin });
        return { mode: 'native', url };
      }
      logAuthEvent('warn', 'Capacitor Browser 插件不可用，回退系统跳转', { target: safeOrigin });
    } catch (err) {
      logAuthEvent('warn', 'Capacitor Browser 拉起失败，回退安全外链/系统跳转', {
        target: safeOrigin,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    const openResult = openExternalUrlSafely(url, undefined, triggerSafeAnchorOpen);
    if (!openResult.opened) {
      try {
        window.location.href = url;
        return { mode: 'redirect', url, browserFallback: true };
      } catch (navErr) {
        logAuthEvent('error', '外部授权页跳转失败', {
          target: safeOrigin,
          error: navErr instanceof Error ? navErr.message : String(navErr),
        });
        return { mode: 'native', url, popupBlocked: true, browserFallback: true };
      }
    }
    return { mode: 'native', url, browserFallback: true };
  }

  if (inIframe) {
    const win =
      typeof window !== 'undefined'
        ? (window as Window & { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown })
        : null;
    if (win && (win.__TAURI_INTERNALS__ || win.__TAURI__)) {
      try {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(url);
        logAuthEvent('info', '已通过 Tauri opener 打开外部授权页', { target: safeOrigin });
        return { mode: 'popup', url };
      } catch (err) {
        logAuthEvent('warn', 'Tauri opener 打开授权页失败，回退浏览器弹窗', {
          target: safeOrigin,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    const openResult = openExternalUrlSafely(url, undefined, triggerSafeAnchorOpen);
    logAuthEvent(
      openResult.blocked ? 'warn' : 'info',
      openResult.blocked ? '外部授权弹窗被浏览器拦截' : '已在新窗口打开外部授权页',
      { target: safeOrigin, blocked: openResult.blocked, usedFallback: openResult.usedFallback }
    );
    if (openResult.blocked && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent('showToast', {
          detail: { message: '浏览器拦截了授权弹窗，请允许弹窗或点击“打开授权页”按钮手动继续' },
        })
      );
    }
    return {
      mode: 'popup',
      url,
      popupBlocked: openResult.blocked,
    };
  }

  logAuthEvent('info', '发起 Web OAuth 重定向跳转', { target: safeOrigin });
  return { mode: 'redirect', url };
}

let googleAuthInitialized = false;

export function getGoogleWebClientId(): string {
  const configured = env.VITE_GOOGLE_WEB_CLIENT_ID?.trim();
  return configured || DEFAULT_GOOGLE_WEB_CLIENT_ID;
}

function isNativeGoogleCancelError(err: unknown): boolean {
  if (typeof err === 'string') {
    const lower = err.toLowerCase();
    return lower.includes('cancel') || lower.includes('12501');
  }
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: string | number; message?: string; errorMessage?: string };
  const code = String(candidate.code ?? '').trim().toLowerCase();
  const msg = String(candidate.message ?? candidate.errorMessage ?? '').toLowerCase();

  // GoogleSignInStatusCodes.SIGN_IN_CANCELLED (12501) / CommonStatusCodes.CANCELED (16)
  if (code === '12501' || code === '16') return true;
  if (code.includes('cancel')) return true;
  return (
    msg.includes('user canceled') ||
    msg.includes('user cancelled') ||
    msg.includes('sign-in was cancelled') ||
    msg.includes('sign in was cancelled')
  );
}

async function signInWithNativeGoogle(): Promise<{ idToken?: string; cancelled?: boolean }> {
  const GoogleAuth = await resolveCapacitorPlugin<{
    initialize: (opts: {
      clientId: string;
      scopes: string[];
      grantOfflineAccess: boolean;
    }) => Promise<void>;
    signIn: () => Promise<{ authentication?: { idToken?: string }; idToken?: string }>;
  }>({
    pluginName: 'GoogleAuth',
    scope: '@codetrix-studio',
    packageName: 'capacitor-google-auth',
    exportKey: 'GoogleAuth',
  });
  if (!GoogleAuth) {
    throw new Error('Native GoogleAuth plugin unavailable');
  }
  if (!googleAuthInitialized) {
    await GoogleAuth.initialize({
      clientId: getGoogleWebClientId(),
      scopes: ['profile', 'email'],
      grantOfflineAccess: false,
    });
    googleAuthInitialized = true;
  }

  const googleUser = await GoogleAuth.signIn();
  const idToken =
    googleUser?.authentication?.idToken ||
    googleUser?.idToken;
  return { idToken };
}

/**
 * 发起第三方 OAuth 登录 (GitHub / Discord / Google)
 * - Capacitor 原生端 + Google：优先使用原生 Google 账号选择获取 idToken 并调用 signInWithIdToken
 * - 用户主动取消弹窗：返回 { mode: 'native-token', cancelled: true }
 * - 原生插件不可用或 GMS 缺失（如 FydeOS / 部分模拟器）：平滑回退至现有浏览器 OAuth 流程
 */
export async function signInWithOAuthProvider(
  provider: SupportedOAuthProvider
): Promise<OAuthStartResult> {
  assertSupabaseConfigured();

  const native = isCapacitorNative();

  if (native && provider === 'google') {
    let nativeResult: { idToken?: string; cancelled?: boolean } | null = null;
    try {
      nativeResult = await signInWithNativeGoogle();
    } catch (err: unknown) {
      if (isNativeGoogleCancelError(err)) {
        return { mode: 'native-token', cancelled: true };
      }
      console.warn('[Auth] 原生 Google 登录不可用，回退至浏览器 OAuth 流程:', err);
    }

    if (nativeResult?.cancelled) {
      return { mode: 'native-token', cancelled: true };
    }

    if (nativeResult?.idToken) {
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: nativeResult.idToken,
      });
      if (error) {
        throw error;
      }
      return { mode: 'native-token' };
    }
  }

  const inIframe = !native && isEmbeddedIframe();
  const redirectTo = getAuthRedirectUrl({ isNative: native });
  const skipBrowserRedirect = native || inIframe;

  logAuthEvent('info', `发起第三方 OAuth 登录: ${provider}`, {
    provider,
    native,
    inIframe,
    redirectTo,
  });

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: provider as Provider,
    options: {
      redirectTo,
      skipBrowserRedirect,
    },
  });

  if (error) {
    logAuthEvent('error', `OAuth 发起失败 (${provider}): ${error.message}`, { provider });
    throw error;
  }

  if (skipBrowserRedirect) {
    return dispatchOAuthUrl(data?.url, native, inIframe);
  }

  return { mode: 'redirect', url: data?.url };
}

const UNIFIED_LOGIN_ERROR = '账号或密码错误';

export interface UsernameAvailabilityResult {
  valid: boolean;
  available: boolean;
  error?: string;
  checkSkipped?: boolean;
}

async function extractEdgeFunctionError(
  error: unknown,
  fallback: string
): Promise<{ status?: number; code?: string; message: string }> {
  const rec = error && typeof error === 'object' ? (error as { context?: unknown; message?: string }) : {};
  const ctx = rec.context;
  if (ctx instanceof Response) {
    const status = ctx.status;
    try {
      const payload = (await ctx.clone().json()) as {
        code?: string | number;
        error?: string;
        message?: string;
        msg?: string;
      };
      const code = payload?.code !== undefined ? String(payload.code) : undefined;
      const message =
        (typeof payload?.error === 'string' && payload.error.trim()) ||
        (typeof payload?.message === 'string' && payload.message.trim()) ||
        (typeof payload?.msg === 'string' && payload.msg.trim()) ||
        fallback;
      return { status, code, message };
    } catch {
      return { status, message: fallback };
    }
  }
  return { message: rec.message?.trim() || fallback };
}

/**
 * 校验用户名格式与唯一性（忽略大小写；登录用户会自动排除自己）
 */
export async function checkUsernameAvailability(
  username: string
): Promise<UsernameAvailabilityResult> {
  const formatCheck = validateUsername(username);
  if (!formatCheck.valid) {
    return { valid: false, available: false, error: formatCheck.error };
  }
  if (!isSupabaseConfigured) {
    return { valid: true, available: true, checkSkipped: true };
  }

  const trimmed = username.trim();

  // 优先走 Edge Function（支持未登录注册页查重 + 登录态自动排除本人 + IP 限流）
  const fnRes = await supabase.functions.invoke('auth-username', {
    headers: { apikey: CLIENT_KEY },
    body: { action: 'check-availability', username: trimmed },
  });

  if (!fnRes.error && fnRes.data && typeof fnRes.data === 'object') {
    const rec = fnRes.data as { valid?: boolean; available?: boolean; error?: string };
    return {
      valid: rec.valid !== false,
      available: Boolean(rec.available),
      ...(rec.error ? { error: rec.error } : {}),
    };
  }

  // 若 Edge Function 返回 429 或明确格式/冲突结果，直接透出
  if (fnRes.error) {
    const extracted = await extractEdgeFunctionError(fnRes.error, '');
    if (extracted.status === 429) {
      return {
        valid: true,
        available: false,
        error: extracted.message || '请求过于频繁，请稍后重试',
      };
    }
  }

  // 兜底：已登录用户直接调用受限安全 RPC（仅返回 valid/available，不暴露他人资料）
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session) {
    const rpcRes = await supabase.rpc('rpc_check_username_available', {
      p_username: trimmed,
    });
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
      const rec = rpcRes.data as { valid?: boolean; available?: boolean; error?: string };
      return {
        valid: rec.valid !== false,
        available: Boolean(rec.available),
        ...(rec.error ? { error: rec.error } : {}),
      };
    }
  }

  // 网络或 Edge Function 暂不可用时不阻断前端表单，由数据库唯一索引兜底拦截
  return { valid: true, available: true, checkSkipped: true };
}

/**
 * 邮箱密码登录
 */
export async function signInWithEmailPassword(email: string, password: string) {
  assertSupabaseConfigured();
  const normalizedEmail = email.trim().toLowerCase();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });
  if (error) {
    if (isEmailNotConfirmedError(error)) {
      throw new EmailNotConfirmedAuthError('账号邮箱尚未完成验证，请使用邮箱验证码完成激活', {
        email: normalizedEmail,
        identifierKind: 'email',
        cause: error,
      });
    }
    const msg = String(error.message || '').toLowerCase();
    if (msg.includes('invalid login credentials') || msg.includes('invalid_credentials')) {
      throw new Error(UNIFIED_LOGIN_ERROR);
    }
    throw error;
  }
  return data;
}

/**
 * 统一「邮箱或用户名」+ 密码登录
 * - 邮箱格式：直接走现有 Supabase 邮箱密码登录流程
 * - 用户名格式：直接 POST /functions/v1/auth-username 并显式携带 apikey（避免残留过期 JWT 触发网关 401），
 *   仅在服务端明确返回 code === 'INVALID_CREDENTIALS' 时提示「账号或密码错误」，
 *   避免把网关 verify_jwt / 密钥配置 / 网络异常误吞为密码错误。
 */
export async function signInWithIdentifierPassword(identifier: string, password: string) {
  assertSupabaseConfigured();
  const parsed = classifyLoginIdentifier(identifier);
  if (parsed.kind === 'empty' || parsed.kind === 'invalid') {
    throw new Error(parsed.error);
  }
  if (parsed.kind === 'email') {
    return signInWithEmailPassword(parsed.value, password);
  }

  const endpoint = `${stripTrailingSlashes(CLIENT_URL)}/functions/v1/auth-username`;
  let response: Response;
  try {
    response = await fetchWithTimeoutRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: CLIENT_KEY,
        },
        body: JSON.stringify({
          action: 'login',
          username: parsed.value,
          password,
        }),
      },
      { timeoutMs: 15_000, retries: 0 }
    );
  } catch (netErr) {
    const classified = classifyNetworkError(netErr);
    logAuthEvent('warn', '用户名登录请求网络失败', {
      kind: classified.kind,
      error: netErr instanceof Error ? netErr.message : String(netErr),
    });
    throw new Error(
      classified.kind === 'offline'
        ? '当前处于离线状态，请检查网络连接后重试'
        : classified.kind === 'timeout'
        ? '用户名登录请求超时，请检查网络或改用邮箱登录'
        : '网络连接异常（可能受代理、DNS 或跨域限制影响），请检查网络或改用邮箱登录'
    );
  }

  const payload = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    code?: string | number;
    error?: string;
    message?: string;
    msg?: string;
    session?: { access_token?: string; refresh_token?: string };
  };

  if (!response.ok) {
    const code = payload?.code !== undefined ? String(payload.code) : '';
    const serverMsg =
      (typeof payload?.error === 'string' && payload.error.trim()) ||
      (typeof payload?.message === 'string' && payload.message.trim()) ||
      (typeof payload?.msg === 'string' && payload.msg.trim()) ||
      '';

    if (response.status === 429) {
      throw new Error(serverMsg || '尝试次数过多，请稍后重试');
    }

    if (response.status === 401 && code === 'INVALID_CREDENTIALS') {
      throw new Error(UNIFIED_LOGIN_ERROR);
    }

    if (response.status === 403 && code === 'EMAIL_NOT_CONFIRMED') {
      throw new EmailNotConfirmedAuthError(
        serverMsg || '账号邮箱尚未完成验证，请使用邮箱验证码完成激活',
        { identifierKind: 'username' }
      );
    }

    logAuthEvent('warn', '用户名登录 Edge Function 返回非凭证异常', {
      status: response.status,
      code,
      detail: serverMsg.slice(0, 120),
    });

    if (response.status === 401) {
      throw new Error(
        '用户名登录服务鉴权异常（请确认 auth-username 已关闭 verify_jwt 且 apikey 有效），请先使用邮箱登录'
      );
    }

    if (response.status >= 500) {
      throw new Error(serverMsg || '用户名登录服务暂时不可用，请先使用邮箱登录或稍后重试');
    }

    throw new Error(serverMsg || '用户名登录请求异常，请先使用邮箱登录或稍后重试');
  }

  const accessToken = payload.session?.access_token;
  const refreshToken = payload.session?.refresh_token;
  if (!payload.success || !accessToken || !refreshToken) {
    throw new Error(payload.error || '登录会话创建失败，请稍后重试');
  }

  const { data: sessionData, error: sessionErr } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (sessionErr) throw sessionErr;
  return sessionData;
}

/**
 * 邮箱密码注册（区分规范用户名 username 与可自由填写的昵称 displayName）
 */
export async function signUpWithEmailPassword(
  email: string,
  password: string,
  username?: string,
  displayName?: string
) {
  assertSupabaseConfigured();
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedUsername = (username || '').trim();

  let finalUsername: string;
  if (trimmedUsername) {
    const check = validateUsername(trimmedUsername);
    if (!check.valid) {
      throw new Error(check.error || '用户名格式不正确');
    }
    const availability = await checkUsernameAvailability(trimmedUsername);
    if (!availability.valid) {
      throw new Error(availability.error || '用户名格式不正确');
    }
    if (!availability.available) {
      throw new Error(availability.error || '该用户名已被占用，请更换其他用户名');
    }
    finalUsername = trimmedUsername;
  } else {
    finalUsername = deriveFallbackUsernameFromEmail(normalizedEmail);
  }

  const cleanDisplayName = (displayName || '').trim() || finalUsername;

  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      emailRedirectTo: getAuthRedirectUrl(),
      data: {
        username: finalUsername,
        display_name: cleanDisplayName,
      },
    },
  });
  if (error) {
    const mapped = mapUsernameDbError(error);
    if (mapped) throw new Error(mapped);
    throw error;
  }
  return data;
}

/**
 * 重新发送注册邮箱激活验证码（OTP）
 */
export async function resendSignupVerificationOtp(email: string): Promise<void> {
  assertSupabaseConfigured();
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('请输入有效的注册邮箱地址');
  }
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: normalizedEmail,
    options: {
      emailRedirectTo: getAuthRedirectUrl(),
    },
  });
  if (error) {
    logAuthEvent('warn', '重发邮箱激活验证码失败', {
      status: (error as { status?: number }).status,
      code: (error as { code?: string }).code,
    });
    throw error;
  }
  logAuthEvent('info', '已触发重发邮箱激活验证码');
}

/**
 * 使用邮箱验证码（OTP）完成注册邮箱确认并直接建立登录态
 */
export async function verifySignupEmailOtp(email: string, token: string) {
  assertSupabaseConfigured();
  const check = validateEmailOtpInput({ email, token });
  if (!check.valid) {
    if (check.reason === 'empty_email' || check.reason === 'invalid_email') {
      throw new Error('请输入有效的注册邮箱地址');
    }
    if (check.reason === 'empty_token') {
      throw new Error('请输入邮箱验证码');
    }
    throw new Error('请输入 6-12 位有效的邮箱验证码');
  }

  const { data, error } = await supabase.auth.verifyOtp({
    email: check.normalizedEmail,
    token: check.normalizedToken,
    type: 'signup',
  });
  if (error) {
    logAuthEvent('warn', '邮箱 OTP 确认失败', {
      status: (error as { status?: number }).status,
      code: (error as { code?: string }).code,
    });
    throw error;
  }
  if (!data?.session) {
    throw new Error('邮箱验证已完成，但未获取到登录会话，请使用账号密码登录');
  }
  logAuthEvent('info', '邮箱 OTP 确认并登录成功');
  return data;
}

/**
 * 发送忘记密码重置邮件
 */
export async function requestPasswordResetEmail(email: string): Promise<void> {
  assertSupabaseConfigured();
  const normalizedEmail = email.trim().toLowerCase();
  const redirectTo = getPasswordResetRedirectUrl();
  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo,
  });
  if (error) throw error;
}

/**
 * 更新当前用户密码
 */
export async function updateAccountCredentials(payload: {
  password: string;
  email?: string;
}) {
  assertSupabaseConfigured();
  const updateBody: { password: string; email?: string } = {
    password: payload.password,
  };
  if (payload.email && payload.email.trim()) {
    updateBody.email = payload.email.trim().toLowerCase();
  }
  const { data, error } = await supabase.auth.updateUser(updateBody);
  if (error) throw error;
  return data;
}

/**
 * 获取当前账号已绑定的所有登录身份
 */
export async function getUserAuthIdentities(): Promise<UserIdentity[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.auth.getUserIdentities();
  if (error) throw error;
  return data?.identities || [];
}

/**
 * 为已登录账号绑定新的第三方身份
 */
export async function linkOAuthIdentity(
  provider: SupportedOAuthProvider
): Promise<OAuthStartResult> {
  assertSupabaseConfigured();

  const native = isCapacitorNative();
  const inIframe = !native && isEmbeddedIframe();
  const redirectTo = getAuthRedirectUrl({ isNative: native });
  const skipBrowserRedirect = native || inIframe;

  const { data, error } = await supabase.auth.linkIdentity({
    provider: provider as Provider,
    options: {
      redirectTo,
      skipBrowserRedirect,
    },
  });

  if (error) throw error;

  if (skipBrowserRedirect) {
    return dispatchOAuthUrl(data?.url, native, inIframe);
  }

  return { mode: 'redirect', url: data?.url };
}

/**
 * 解绑已关联的第三方身份
 */
export async function unlinkOAuthIdentity(identity: UserIdentity): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.auth.unlinkIdentity(identity);
  if (error) throw error;
}

/**
 * 退出 Supabase 登录态
 */
export async function signOutSupabase(): Promise<void> {
  if (isCapacitorNative() && googleAuthInitialized) {
    try {
      const GoogleAuth = await resolveCapacitorPlugin<{ signOut: () => Promise<void> }>({
        pluginName: 'GoogleAuth',
        scope: '@codetrix-studio',
        packageName: 'capacitor-google-auth',
        exportKey: 'GoogleAuth',
      });
      await GoogleAuth?.signOut();
    } catch {
      // ignore native Google signOut errors when GMS is unavailable
    }
  }
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * 将 Supabase Auth User + profiles 记录映射为前端通用 User 类型（增强防御与容错）
 */
export function mapSupabaseUserToAppUser(
  authUser: SupabaseUser,
  profile?: Record<string, unknown> | null
): User {
  const metadata = (authUser.user_metadata || {}) as Record<string, unknown>;
  const metaName =
    (typeof metadata.display_name === 'string' && metadata.display_name) ||
    (typeof metadata.full_name === 'string' && metadata.full_name) ||
    (typeof metadata.user_name === 'string' && metadata.user_name) ||
    (typeof metadata.preferred_username === 'string' && metadata.preferred_username) ||
    (typeof metadata.username === 'string' && metadata.username) ||
    (authUser.email ? authUser.email.split('@')[0] : '星海旅人');

  const metaAvatar =
    (typeof metadata.avatar_url === 'string' && metadata.avatar_url) ||
    (typeof metadata.picture === 'string' && metadata.picture) ||
    DEFAULT_AVATAR_URL;

  const rawProfileRole =
    typeof profile?.role === 'string' ? profile.role.trim().toLowerCase() : '';
  const role: User['role'] =
    rawProfileRole === 'owner'
      ? 'owner'
      : rawProfileRole === 'super_admin' ||
          rawProfileRole === 'superadmin' ||
          rawProfileRole === 'super-admin'
        ? 'super_admin'
        : rawProfileRole === 'admin'
          ? 'admin'
          : 'user';

  const rawFrozenUntil =
    typeof profile?.frozen_until === 'string' && profile.frozen_until
      ? profile.frozen_until
      : null;
  const rawFreezeReason =
    typeof profile?.freeze_reason === 'string' ? profile.freeze_reason : null;

  const profileStatus = profile?.status;
  let status: User['status'] =
    profileStatus === 'active' ||
    profileStatus === 'banned' ||
    profileStatus === 'muted' ||
    profileStatus === 'online' ||
    profileStatus === 'away'
      ? profileStatus
      : 'online';

  if (status === 'muted' && rawFrozenUntil) {
    const expiresAt = new Date(rawFrozenUntil).getTime();
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      status = 'online';
    }
  }

  const paidDiamonds = Number(profile?.paid_diamonds ?? 0);
  const freeDiamonds = Number(profile?.free_diamonds ?? 0);

  return {
    _id: authUser.id,
    email: authUser.email || (typeof profile?.email === 'string' ? profile.email : ''),
    username: (typeof profile?.username === 'string' && profile.username) || metaName,
    displayName: (typeof profile?.display_name === 'string' && profile.display_name) || metaName,
    avatar: (typeof profile?.avatar_url === 'string' && profile.avatar_url) || metaAvatar,
    role,
    status,
    frozenUntil: status === 'muted' ? rawFrozenUntil : null,
    freezeReason: status === 'muted' || status === 'banned' ? rawFreezeReason : null,
    hasAccess: profile ? Boolean(profile.has_access ?? true) : true,
    coins: Number(profile?.coins ?? 0),
    paidDiamonds,
    freeDiamonds,
    diamonds: paidDiamonds + freeDiamonds,
    theme: (typeof profile?.theme === 'string' && profile.theme) || 'light',
    notifications: profile ? Boolean(profile.notifications ?? true) : true,
    soundEnabled: profile ? Boolean(profile.sound_enabled ?? true) : true,
    defaultTranslate:
      (typeof profile?.default_translate === 'string' && profile.default_translate) || 'off',
    createdAt:
      (typeof profile?.created_at === 'string' && profile.created_at) ||
      authUser.created_at ||
      new Date().toISOString(),
    lastLogin: authUser.last_sign_in_at || new Date().toISOString(),
    loginStreak: Number(profile?.login_streak ?? profile?.daily_diamond_streak ?? 0),
    dailyDiamondStreak: Number(profile?.daily_diamond_streak ?? 0),
    birthday: typeof profile?.birthday === 'string' ? profile.birthday : undefined,
    zodiac: typeof profile?.zodiac === 'string' ? profile.zodiac : undefined,
    onboarded: profile ? Boolean(profile.onboarded ?? false) : false,
    onboardingStep:
      typeof profile?.onboarding_step === 'number'
        ? Math.max(1, Math.min(3, Math.trunc(profile.onboarding_step)))
        : undefined,
    isTourCompleted: profile ? Boolean(profile.is_tour_completed ?? false) : false,
    groupTourCompleted: profile ? Boolean(profile.group_tour_completed ?? false) : false,
    activePersonaId:
      typeof profile?.active_persona_id === 'string' ? profile.active_persona_id : undefined,
    myReferralCode:
      typeof profile?.my_referral_code === 'string' ? profile.my_referral_code : undefined,
    equippedItems:
      profile?.equipped_items && typeof profile.equipped_items === 'object'
        ? (profile.equipped_items as User['equippedItems'])
        : { ...DEFAULT_USER_EQUIPPED_ITEMS },
  };
}

/**
 * 订阅 Auth 状态变更
 */
export function onSupabaseAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void
) {
  return supabase.auth.onAuthStateChange(callback);
}

/**
 * 快速获取当前有效的 Supabase Session：
 * 严格要求同时存在 user.id 与非空 access_token，避免刷新失败或已退出时以 anon 身份查询受保护表。
 */
export async function getFastAuthSession(): Promise<Session | null> {
  if (!isSupabaseConfigured) return null;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (
      session?.user?.id &&
      typeof session.access_token === 'string' &&
      session.access_token.trim().length > 0
    ) {
      return session;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 快速获取当前已登录的 Supabase Auth User：
 * 仅在存在有效本地会话（含非空 access_token）时返回 user，避免后续 PostgREST 查询回退至 anon 角色。
 */
export async function getFastAuthUser(): Promise<SupabaseUser | null> {
  const session = await getFastAuthSession();
  if (session?.user) {
    return session.user;
  }
  return null;
}

