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
import {
  AUTH_CALLBACK_PATH,
  DEFAULT_CAPACITOR_SCHEME,
  RESET_PASSWORD_PATH,
  getAuthRedirectUrl,
  getPasswordResetRedirectUrl,
  isCapacitorNative,
  isEmbeddedIframe,
  parseOAuthCallbackParams,
  sanitizeInternalRedirectPath,
} from './authRedirect';

export {
  AUTH_CALLBACK_PATH,
  DEFAULT_CAPACITOR_SCHEME,
  RESET_PASSWORD_PATH,
  getAuthRedirectUrl,
  getPasswordResetRedirectUrl,
  isCapacitorNative,
  isEmbeddedIframe,
  parseOAuthCallbackParams,
  sanitizeInternalRedirectPath,
};

export type SupportedOAuthProvider = 'github' | 'discord' | 'google';
export type { UserIdentity };

export interface OAuthStartResult {
  mode: 'redirect' | 'popup' | 'native';
  url?: string;
  popupBlocked?: boolean;
}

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

function assertSupabaseConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase 尚未配置，请检查 VITE_SUPABASE_URL 与 VITE_SUPABASE_PUBLISHABLE_KEY'
    );
  }
}

async function dispatchOAuthUrl(url: string | undefined, native: boolean, inIframe: boolean): Promise<OAuthStartResult> {
  if (!url || !isValidSupabaseUrl(url)) {
    return { mode: 'redirect' };
  }

  if (native) {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
      return { mode: 'native', url };
    } catch {
      window.location.href = url;
      return { mode: 'redirect', url };
    }
  }

  if (inIframe) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return {
      mode: 'popup',
      url,
    };
  }

  return { mode: 'redirect', url };
}

/**
 * 发起第三方 OAuth 登录 (GitHub / Discord / Google)
 */
export async function signInWithOAuthProvider(
  provider: SupportedOAuthProvider
): Promise<OAuthStartResult> {
  assertSupabaseConfigured();

  const native = isCapacitorNative();
  const inIframe = !native && isEmbeddedIframe();
  const redirectTo = getAuthRedirectUrl({ isNative: native });
  const skipBrowserRedirect = native || inIframe;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: provider as Provider,
    options: {
      redirectTo,
      skipBrowserRedirect,
    },
  });

  if (error) {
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

  const profileStatus = profile?.status;
  const status: User['status'] =
    profileStatus === 'active' ||
    profileStatus === 'banned' ||
    profileStatus === 'muted' ||
    profileStatus === 'online' ||
    profileStatus === 'away'
      ? profileStatus
      : 'online';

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
