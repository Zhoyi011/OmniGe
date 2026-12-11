import React, { createContext, useContext, useState, useCallback } from 'react';
import { QuickByokModal } from '../components/common/QuickByokModal';

interface PromptByokOptions {
  reason?: string;
  onSuccess?: () => void | Promise<void>;
}

interface ByokPromptContextValue {
  openQuickByok: (options?: PromptByokOptions) => void;
  closeQuickByok: () => void;
}

const ByokPromptContext = createContext<ByokPromptContextValue | null>(null);

export const ByokPromptProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState<string | undefined>(undefined);
  const [onSuccessCb, setOnSuccessCb] = useState<(() => void | Promise<void>) | undefined>(undefined);

  const openQuickByok = useCallback((options?: PromptByokOptions) => {
    setReason(options?.reason);
    setOnSuccessCb(() => options?.onSuccess);
    setIsOpen(true);
  }, []);

  const closeQuickByok = useCallback(() => {
    setIsOpen(false);
    setOnSuccessCb(undefined);
  }, []);

  return (
    <ByokPromptContext.Provider value={{ openQuickByok, closeQuickByok }}>
      {children}
      <QuickByokModal
        isOpen={isOpen}
        reason={reason}
        onClose={closeQuickByok}
        onSuccess={onSuccessCb}
      />
    </ByokPromptContext.Provider>
  );
};

export const useByokPrompt = (): ByokPromptContextValue => {
  const ctx = useContext(ByokPromptContext);
  if (!ctx) {
    throw new Error('useByokPrompt must be used within ByokPromptProvider');
  }
  return ctx;
};
