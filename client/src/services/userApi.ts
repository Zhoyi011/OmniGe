// client/src/services/userApi.ts
// Supabase 用户资料、偏好设置、余额同步与 BYOK Gemini API Key 管理

import type { User, UserSettings } from './api';
import {
  getFastAuthSession,
  getFastAuthUser,
  isSupabaseConfigured,
  mapSupabaseUserToAppUser,
  supabase,
} from '../lib/supabase';
import { isFriendshipPermissionDeniedError } from '../utils/friendRelationshipHelpers';
import { maskSecretKey } from '../utils/chatHelpers';
import { mapUsernameDbError, validateUsername } from '../utils/usernameHelpers';

export interface UpdateProfilePayload {
  username?: string;
  displayName?: string;
  birthday?: string | null;
  zodiac?: string;
  avatar?: string;
  onboarded?: boolean;
  onboardingStep?: number;
  isTourCompleted?: boolean;
  groupTourCompleted?: boolean;
}

export interface ByokConfigStatus {
  hasKey: boolean;
  maskedKey: string;
  provider: string;
  baseUrl: string;
  model: string;
}

export interface SaveByokConfigPayload {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  provider?: string;
}

const BYOK_STATUS_CACHE_KEY = 'omnige_byok_status_cache_v1';
const BYOK_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedByokEnvelope {
  userId?: string;
  status: ByokConfigStatus;
  cachedAt: number;
}

let inMemoryByokCache: CachedByokEnvelope | null = null;

function readStoredByokCache(expectedUserId?: string): ByokConfigStatus | null {
  const now = Date.now();
  if (inMemoryByokCache) {
    const expired = now - inMemoryByokCache.cachedAt > BYOK_CACHE_TTL_MS;
    const mismatch = expectedUserId && inMemoryByokCache.userId && inMemoryByokCache.userId !== expectedUserId;
    if (!expired && !mismatch) {
      return inMemoryByokCache.status;
    }
  }

  try {
    const raw = localStorage.getItem(BYOK_STATUS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedByokEnvelope;
    if (!parsed || typeof parsed.cachedAt !== 'number' || !parsed.status) return null;
    if (now - parsed.cachedAt > BYOK_CACHE_TTL_MS) return null;
    if (expectedUserId && parsed.userId && parsed.userId !== expectedUserId) return null;
    inMemoryByokCache = parsed;
    return parsed.status;
  } catch {
    return null;
  }
}

function writeStoredByokCache(userId: string, status: ByokConfigStatus): void {
  // 仅持久化非敏感脱敏状态，严禁在 localStorage 中写入明文 API Key
  const envelope: CachedByokEnvelope = {
    userId,
    status: {
      hasKey: Boolean(status.hasKey),
      maskedKey: status.maskedKey || '',
      provider: status.provider || 'gemini',
      baseUrl: status.baseUrl || '',
      model: status.model || '',
    },
    cachedAt: Date.now(),
  };
  inMemoryByokCache = envelope;
  try {
    localStorage.setItem(BYOK_STATUS_CACHE_KEY, JSON.stringify(envelope));
  } catch {
    // ignore storage quota errors
  }
}

function clearStoredByokCache(): void {
  inMemoryByokCache = null;
  try {
    localStorage.removeItem(BYOK_STATUS_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 未配置');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('登录状态已过期，请重新登录');
  }
  return user;
}

export const userApi = {
  async syncUser(): Promise<{
    success: boolean;
    diamonds: number;
    paidDiamonds: number;
    freeDiamonds: number;
    coins: number;
    unreadTotal: number;
    friendRequestsCount: number;
  }> {
    const authUser = await requireAuthUser();
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('paid_diamonds, free_diamonds, coins')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error) throw error;

    const { data: myPersonas } = await supabase
      .from('personas')
      .select('id')
      .eq('user_id', authUser.id);
    const myPersonaIds = (myPersonas || []).map((p: { id: string }) => p.id);

    let friendRequestsCount = 0;
    if (myPersonaIds.length > 0 && (await getFastAuthSession())) {
      const { count, error: reqCountErr } = await supabase
        .from('friendships')
        .select('id', { count: 'exact', head: true })
        .in('friend_persona_id', myPersonaIds)
        .eq('status', 'pending');
      if (!reqCountErr) {
        friendRequestsCount = count || 0;
      } else if (!isFriendshipPermissionDeniedError(reqCountErr)) {
        console.warn('[userApi] syncUser friendRequestsCount warning:', reqCountErr.message);
      }
    }

    const { count: unreadNotifs } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', authUser.id)
      .eq('is_read', false);

    const paidDiamonds = Number(profile?.paid_diamonds ?? 0);
    const freeDiamonds = Number(profile?.free_diamonds ?? 0);

    return {
      success: true,
      diamonds: paidDiamonds + freeDiamonds,
      paidDiamonds,
      freeDiamonds,
      coins: Number(profile?.coins ?? 0),
      unreadTotal: unreadNotifs || 0,
      friendRequestsCount,
    };
  },

  async getCurrentUser(): Promise<User> {
    const authUser = await requireAuthUser();
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error) throw error;

    if (
      profile?.status === 'muted' &&
      typeof profile?.frozen_until === 'string' &&
      profile.frozen_until
    ) {
      const expiresAt = new Date(profile.frozen_until).getTime();
      if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
        await supabase.rpc('rpc_sync_my_freeze_status');
      }
    }

    return mapSupabaseUserToAppUser(authUser, profile as Record<string, unknown> | null);
  },

  async updateProfile(payload: UpdateProfilePayload) {
    const authUser = await requireAuthUser();
    const updates: Record<string, unknown> = {};

    if (payload.username !== undefined) {
      const check = validateUsername(payload.username);
      if (!check.valid) {
        throw new Error(check.error || '用户名格式不正确');
      }
      updates.username = payload.username.trim();
    }
    if (payload.displayName !== undefined) updates.display_name = payload.displayName.trim();
    if (payload.birthday !== undefined) updates.birthday = payload.birthday || null;
    if (payload.zodiac !== undefined) updates.zodiac = payload.zodiac;
    if (payload.avatar !== undefined) updates.avatar_url = payload.avatar;
    if (payload.onboarded !== undefined) updates.onboarded = payload.onboarded;
    if (payload.onboardingStep !== undefined) updates.onboarding_step = payload.onboardingStep;
    if (payload.isTourCompleted !== undefined) updates.is_tour_completed = payload.isTourCompleted;
    if (payload.groupTourCompleted !== undefined) updates.group_tour_completed = payload.groupTourCompleted;

    let { data: updatedRow, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', authUser.id)
      .select('*')
      .single();

    if (
      error &&
      updates.onboarding_step !== undefined &&
      (error.code === 'PGRST204' ||
        error.code === '42703' ||
        String(error.message || '').toLowerCase().includes('onboarding_step'))
    ) {
      const fallbackUpdates = { ...updates };
      delete fallbackUpdates.onboarding_step;
      if (Object.keys(fallbackUpdates).length > 0) {
        const retryRes = await supabase
          .from('profiles')
          .update(fallbackUpdates)
          .eq('id', authUser.id)
          .select('*')
          .single();
        updatedRow = retryRes.data;
        error = retryRes.error;
      } else {
        const selectRes = await supabase
          .from('profiles')
          .select('*')
          .eq('id', authUser.id)
          .single();
        updatedRow = selectRes.data;
        error = selectRes.error;
      }
    }

    if (error) {
      const mapped = mapUsernameDbError(error);
      if (mapped) throw new Error(mapped);
      throw error;
    }
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'user' } }));

    return {
      success: true,
      message: '个人资料已保存至云端',
      user: mapSupabaseUserToAppUser(authUser, updatedRow as Record<string, unknown>),
    };
  },

  async getSettings(): Promise<UserSettings> {
    const authUser = await requireAuthUser();
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('theme, notifications, sound_enabled, default_translate')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error) throw error;
    return {
      theme: ((profile?.theme as UserSettings['theme']) || 'light'),
      notifications: profile?.notifications !== false,
      soundEnabled: profile?.sound_enabled !== false,
      defaultTranslate: ((profile?.default_translate as UserSettings['defaultTranslate']) || 'off'),
    };
  },

  async updateSettings(settings: Partial<UserSettings>) {
    const authUser = await requireAuthUser();
    const updates: Record<string, unknown> = {};
    if (settings.theme !== undefined) updates.theme = settings.theme;
    if (settings.notifications !== undefined) updates.notifications = settings.notifications;
    if (settings.soundEnabled !== undefined) updates.sound_enabled = settings.soundEnabled;
    if (settings.defaultTranslate !== undefined) updates.default_translate = settings.defaultTranslate;

    const { error } = await supabase.from('profiles').update(updates).eq('id', authUser.id);
    if (error) throw error;

    return {
      success: true,
      message: '偏好设置已同步至云端',
      settings,
    };
  },

  getCachedByokConfig(): ByokConfigStatus | null {
    return readStoredByokCache();
  },

  async getByokConfig(options?: { forceRefresh?: boolean }): Promise<ByokConfigStatus> {
    const authUser = await requireAuthUser();
    if (!options?.forceRefresh) {
      const cached = readStoredByokCache(authUser.id);
      if (cached) {
        return cached;
      }
    }

    let data: Record<string, unknown> | null = null;
    const fullRes = await supabase
      .from('user_secrets')
      .select('gemini_api_key, gemini_api_keys, ai_provider, ai_base_url, ai_model')
      .eq('user_id', authUser.id)
      .maybeSingle();

    if (!fullRes.error) {
      data = fullRes.data as Record<string, unknown> | null;
    } else {
      const minRes = await supabase
        .from('user_secrets')
        .select('gemini_api_key, gemini_api_keys')
        .eq('user_id', authUser.id)
        .maybeSingle();
      if (minRes.error) throw minRes.error;
      data = minRes.data as Record<string, unknown> | null;
    }

    const primaryKey = typeof data?.gemini_api_key === 'string' ? data.gemini_api_key.trim() : '';
    const arrayKey = Array.isArray(data?.gemini_api_keys)
      ? data.gemini_api_keys.find(
          (k: unknown): k is string => typeof k === 'string' && k.trim().length > 0
        )?.trim() || ''
      : '';
    const rawKey = primaryKey || arrayKey;
    const status: ByokConfigStatus = {
      hasKey: Boolean(rawKey),
      maskedKey: maskSecretKey(rawKey),
      provider: typeof data?.ai_provider === 'string' && data.ai_provider ? data.ai_provider : 'gemini',
      baseUrl: typeof data?.ai_base_url === 'string' ? data.ai_base_url : '',
      model: typeof data?.ai_model === 'string' ? data.ai_model : '',
    };
    writeStoredByokCache(authUser.id, status);
    return status;
  },

  async saveByokConfig(payload: SaveByokConfigPayload): Promise<ByokConfigStatus> {
    const authUser = await requireAuthUser();
    const existing = await supabase
      .from('user_secrets')
      .select('gemini_api_key, gemini_api_keys, ai_provider, ai_base_url, ai_model')
      .eq('user_id', authUser.id)
      .maybeSingle();

    const cleanKey = payload.apiKey !== undefined ? payload.apiKey.trim() : '';
    const existingPrimary =
      typeof existing.data?.gemini_api_key === 'string' ? existing.data.gemini_api_key.trim() : '';
    const existingArray = Array.isArray(existing.data?.gemini_api_keys)
      ? existing.data.gemini_api_keys.find(
          (k: unknown): k is string => typeof k === 'string' && k.trim().length > 0
        )?.trim() || ''
      : '';
    const existingKey = existingPrimary || existingArray;

    if (cleanKey && cleanKey.length < 10) {
      throw new Error('请输入有效的 AI API Key');
    }
    if (!cleanKey && !existingKey) {
      throw new Error('请先输入您的个人 AI API Key');
    }

    const finalBaseUrl =
      payload.baseUrl !== undefined ? payload.baseUrl.trim() : existing.data?.ai_base_url || '';
    const finalModel =
      payload.model !== undefined ? payload.model.trim() : existing.data?.ai_model || '';
    const inferredProvider =
      payload.provider ||
      (finalBaseUrl ? 'openai_compatible' : existing.data?.ai_provider || 'gemini');

    const finalKey = cleanKey || existingKey;
    const { error } = await supabase.from('user_secrets').upsert(
      {
        user_id: authUser.id,
        gemini_api_key: finalKey,
        gemini_api_keys: finalKey ? [finalKey] : [],
        ai_provider: inferredProvider,
        ai_base_url: finalBaseUrl || null,
        ai_model: finalModel || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) throw error;

    const status: ByokConfigStatus = {
      hasKey: Boolean(finalKey),
      maskedKey: maskSecretKey(finalKey),
      provider: inferredProvider,
      baseUrl: finalBaseUrl,
      model: finalModel,
    };
    writeStoredByokCache(authUser.id, status);
    return status;
  },

  async clearByokConfig(): Promise<{ success: boolean }> {
    const authUser = await requireAuthUser();
    const { error } = await supabase.from('user_secrets').upsert(
      {
        user_id: authUser.id,
        gemini_api_key: null,
        gemini_api_keys: [],
        ai_provider: 'gemini',
        ai_base_url: null,
        ai_model: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) throw error;
    clearStoredByokCache();
    return { success: true };
  },

  async getGeminiKeyStatus(): Promise<{ hasKey: boolean; maskedKey: string }> {
    const status = await this.getByokConfig();
    return {
      hasKey: status.hasKey,
      maskedKey: status.maskedKey,
    };
  },

  async saveGeminiApiKey(apiKey: string): Promise<{ success: boolean; maskedKey: string }> {
    const status = await this.saveByokConfig({ apiKey });
    return {
      success: true,
      maskedKey: status.maskedKey,
    };
  },

  async clearGeminiApiKey(): Promise<{ success: boolean }> {
    return this.clearByokConfig();
  },
};
