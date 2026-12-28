// client/src/contexts/cosmeticsContextShared.ts
import { createContext, useContext } from 'react';
import type { CosmeticItem } from '../types/cosmetics';

export interface CosmeticsContextValue {
  items: CosmeticItem[];
  loading: boolean;
  hasLoaded: boolean;
  refresh: () => Promise<void>;
  findById: (id?: string | null) => CosmeticItem | undefined;
  findBySlug: (slug?: string | null) => CosmeticItem | undefined;
  findByUrl: (url?: string | null) => CosmeticItem | undefined;
}

export const CosmeticsContext = createContext<CosmeticsContextValue>({
  items: [],
  loading: false,
  hasLoaded: false,
  refresh: async () => {},
  findById: () => undefined,
  findBySlug: () => undefined,
  findByUrl: () => undefined,
});

export function useCosmetics(): CosmeticsContextValue {
  return useContext(CosmeticsContext);
}
