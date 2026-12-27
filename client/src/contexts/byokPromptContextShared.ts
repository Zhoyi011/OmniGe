// client/src/contexts/byokPromptContextShared.ts
import { createContext, useContext } from 'react';

export interface PromptByokOptions {
  reason?: string;
  onSuccess?: () => void | Promise<void>;
}

export interface ByokPromptContextValue {
  openQuickByok: (options?: PromptByokOptions) => void;
  closeQuickByok: () => void;
}

export const ByokPromptContext = createContext<ByokPromptContextValue | null>(null);

export const useByokPrompt = (): ByokPromptContextValue => {
  const ctx = useContext(ByokPromptContext);
  if (!ctx) {
    throw new Error('useByokPrompt must be used within ByokPromptProvider');
  }
  return ctx;
};
