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
import { openExternalUrlSafely, triggerSafeAnchorOpen } from '../constants/externalLinks';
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
  void import('../services/clientLogService')
    .then(({ recordClientLog }) => {
      recordClientLog({
        level,
        module: 'authFlow',
        message,
        meta,
      });
    })
    .catch(() => {
      // ignore logger failure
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
  ? rawSupabaseUrl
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
});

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
  if (error) throw error;
  return data;
}

/**
 * 邮箱密码注册
 */
export async function signUpWithEmailPassword(
  email: string,
  password: string,
  username?: string
) {
  assertSupabaseConfigured();
  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = (username || normalizedEmail.split('@')[0] || '星海旅人').trim();

  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      emailRedirectTo: getAuthRedirectUrl(),
      data: {
        username: cleanName,
        display_name: cleanName,
      },
    },
  });
  if (error) throw error;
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

  const profileRole = profile?.role;
  const role: User['role'] =
    profileRole === 'owner' ||
    profileRole === 'super_admin' ||
    profileRole === 'admin' ||
    profileRole === 'user'
      ? profileRole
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
 * 快速获取当前已登录的 Supabase Auth User：
 * 优先读取本地会话（<1ms），仅当本地无会话或需刷新兜底时回退至远程 auth.getUser()，消除进群与高频查询的重复网络往返。
 */
export async function getFastAuthUser(): Promise<SupabaseUser | null> {
  if (!isSupabaseConfigured) return null;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user) {
      return session.user;
    }
  } catch {
    // fallback to remote auth.getUser() below
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}

