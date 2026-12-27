// client/src/services/patActionService.ts
// 真实持久化服务：读写用户自订拍一拍动作（上限 50 条）
// 优先同步 Supabase profiles.custom_pat_actions，并以 localStorage 做秒开快照与未执行迁移时的安全降级

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  MAX_CUSTOM_PAT_ACTIONS,
  sanitizeCustomPatActions,
  type PatActionItem,
} from '../utils/patActions';

const STORAGE_PREFIX = 'omnige_custom_pat_actions_v1:';
const STORAGE_UPDATED_EVENT = 'omnige:custom-pat-actions-updated';

function getStorageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}${userId || 'anon'}`;
}

export function readCachedCustomPatActions(userId?: string | null): PatActionItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    return sanitizeCustomPatActions(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeCachedCustomPatActions(
  userId: string | null | undefined,
  items: readonly PatActionItem[]
): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = sanitizeCustomPatActions(items).slice(0, MAX_CUSTOM_PAT_ACTIONS);
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(sanitized));
    window.dispatchEvent(
      new CustomEvent(STORAGE_UPDATED_EVENT, {
        detail: { userId: userId || 'anon', items: sanitized },
      })
    );
  } catch {
    // ignore quota errors
  }
}

export function subscribeCustomPatActions(
  userId: string | null | undefined,
  handler: (items: PatActionItem[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const targetKey = userId || 'anon';
  const onEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ userId?: string; items?: PatActionItem[] }>).detail;
    if (detail && detail.userId === targetKey && Array.isArray(detail.items)) {
      handler(detail.items);
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === getStorageKey(userId)) {
      handler(readCachedCustomPatActions(userId));
    }
  };
  window.addEventListener(STORAGE_UPDATED_EVENT, onEvent);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(STORAGE_UPDATED_EVENT, onEvent);
    window.removeEventListener('storage', onStorage);
  };
}

function isMissingCustomPatColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; message?: unknown };
  const code = String(errObj.code ?? '');
  const msg = String(errObj.message ?? '').toLowerCase();
  return (
    (code === 'PGRST204' || code === '42703') && msg.includes('custom_pat_actions')
  );
}

export const patActionService = {
  async loadCustomActions(userId?: string | null): Promise<{
    items: PatActionItem[];
    syncedToCloud: boolean;
  }> {
    const cached = readCachedCustomPatActions(userId);
    if (!isSupabaseConfigured || !userId) {
      return { items: cached, syncedToCloud: false };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('custom_pat_actions')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        if (isMissingCustomPatColumnError(error)) {
          return { items: cached, syncedToCloud: false };
        }
        throw error;
      }

      const remoteRaw = (data as Record<string, unknown> | null)?.custom_pat_actions;
      if (Array.isArray(remoteRaw)) {
        const sanitized = sanitizeCustomPatActions(remoteRaw);
        writeCachedCustomPatActions(userId, sanitized);
        return { items: sanitized, syncedToCloud: true };
      }

      return { items: cached, syncedToCloud: true };
    } catch (err) {
      console.warn('[patActionService] 读取云端自订拍一拍动作失败，使用本地快照:', err);
      return { items: cached, syncedToCloud: false };
    }
  },

  async saveCustomActions(
    userId: string | null | undefined,
    items: readonly PatActionItem[]
  ): Promise<{ items: PatActionItem[]; syncedToCloud: boolean }> {
    const sanitized = sanitizeCustomPatActions(items).slice(0, MAX_CUSTOM_PAT_ACTIONS);
    writeCachedCustomPatActions(userId, sanitized);

    if (!isSupabaseConfigured || !userId) {
      return { items: sanitized, syncedToCloud: false };
    }

    try {
      const { error } = await supabase
        .from('profiles')
        .update({ custom_pat_actions: sanitized })
        .eq('id', userId);

      if (error) {
        if (isMissingCustomPatColumnError(error)) {
          return { items: sanitized, syncedToCloud: false };
        }
        throw error;
      }
      return { items: sanitized, syncedToCloud: true };
    } catch (err) {
      console.warn('[patActionService] 同步自订拍一拍动作到云端失败，已保存在本地:', err);
      return { items: sanitized, syncedToCloud: false };
    }
  },
};
