// client/src/contexts/afkContextShared.ts
import { createContext, useContext } from 'react';

// 配置
export const AFK_CONFIG = {
  TIMEOUT_MS: 5 * 60 * 1000, // 5 分钟无操作进入 AFK
  ...(import.meta.env.DEV && { TIMEOUT_MS: 3 * 60 * 1000 }), // 开发环境 3 分钟
};

// 全局禁用标志（用于特定沉浸式场景，可临时禁用 AFK）
let globalAFKDisabled = false;

export const setGlobalAFKDisabled = (disabled: boolean) => {
  globalAFKDisabled = disabled;
};

export const isGlobalAFKDisabled = () => globalAFKDisabled;

export interface AFKContextType {
  isAFK: boolean;
  isReady: boolean;
  afkEligible: boolean;
  setAFKEligible: (eligible: boolean) => void;
  lastActivityTime: Date | null;
  afkDuration: number;
  resetTimer: () => void;
  setCustomTimeout: (seconds: number) => void;
  afkPassword: string;
  setAFKPassword: (password: string) => void;
  afkPasswordEnabled: boolean;
  setAFKPasswordEnabled: (enabled: boolean) => void;
  unlockAFK: (password: string) => boolean;
  enterAFKManually: () => void;
  pipSuppressed: boolean;
  setPipSuppressed: (suppressed: boolean) => void;
  // 🆕 iOS 播放相关
  requestIOSPlayback: () => void;
  showIOSPlayButton: boolean;
  setShowIOSPlayButton: (show: boolean) => void;
}

export const AFKContext = createContext<AFKContextType | undefined>(undefined);

export const useAFK = () => {
  const context = useContext(AFKContext);
  if (!context) {
    throw new Error('useAFK must be used within AFKProvider');
  }
  return context;
};
