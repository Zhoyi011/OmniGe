// client/src/contexts/CosmeticsContext.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { COSMETICS_UPDATED_EVENT, cosmeticsApi } from '../services/cosmeticsApi';
import type { CosmeticItem } from '../types/cosmetics';
import { canonicalizeFrameUrlKey } from '../utils/cosmeticHelpers';
import { CosmeticsContext } from './cosmeticsContextShared';

const FOCUS_REFRESH_THROTTLE_MS = 15_000;

export const CosmeticsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CosmeticItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const lastRefreshAtRef = useRef(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await cosmeticsApi.listCatalog(false);
      setItems(list);
      setHasLoaded(true);
      lastRefreshAtRef.current = Date.now();
    } catch {
      // 静默回退，避免装扮表未就绪或弱网阻断主应用渲染
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refresh();
    });

    const handleUpdated = () => {
      if (active) void refresh();
    };
    const handleVisibilityOrFocus = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - lastRefreshAtRef.current < FOCUS_REFRESH_THROTTLE_MS) return;
      void refresh();
    };

    window.addEventListener(COSMETICS_UPDATED_EVENT, handleUpdated);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    if (isSupabaseConfigured) {
      channel = supabase
        .channel('omnige-cosmetics-catalog-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'cosmetics' },
          () => {
            if (active) void refresh();
          }
        )
        .subscribe();
    }

    return () => {
      active = false;
      window.removeEventListener(COSMETICS_UPDATED_EVENT, handleUpdated);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [refresh]);

  const maps = useMemo(() => {
    const byId = new Map<string, CosmeticItem>();
    const bySlug = new Map<string, CosmeticItem>();
    const byUrl = new Map<string, CosmeticItem>();
    for (const item of items) {
      byId.set(item.id, item);
      if (item.slug) {
        bySlug.set(item.slug.toLowerCase(), item);
      }
      if (item.imageUrl) {
        byUrl.set(canonicalizeFrameUrlKey(item.imageUrl), item);
      }
    }
    return { byId, bySlug, byUrl };
  }, [items]);

  const findById = useCallback(
    (id?: string | null) => {
      if (!id) return undefined;
      return maps.byId.get(id.trim());
    },
    [maps]
  );

  const findBySlug = useCallback(
    (slug?: string | null) => {
      if (!slug) return undefined;
      return maps.bySlug.get(slug.trim().toLowerCase());
    },
    [maps]
  );

  const findByUrl = useCallback(
    (url?: string | null) => {
      if (!url) return undefined;
      return maps.byUrl.get(canonicalizeFrameUrlKey(url));
    },
    [maps]
  );

  const value = useMemo(
    () => ({
      items,
      loading,
      hasLoaded,
      refresh,
      findById,
      findBySlug,
      findByUrl,
    }),
    [findById, findBySlug, findByUrl, hasLoaded, items, loading, refresh]
  );

  return <CosmeticsContext.Provider value={value}>{children}</CosmeticsContext.Provider>;
};
