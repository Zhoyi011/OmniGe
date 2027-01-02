// client/src/contexts/lyricsPipContextShared.ts
// 桌面端 Document PiP 歌词小窗上下文共享定义

import { createContext, useContext } from 'react';

export interface LyricsPipContextValue {
  canUseLyricsPip: boolean;
  isLyricsPipOpen: boolean;
  openLyricsPip: () => Promise<void>;
  closeLyricsPip: () => void;
  toggleLyricsPip: () => Promise<void>;
}

const DEFAULT_VALUE: LyricsPipContextValue = {
  canUseLyricsPip: false,
  isLyricsPipOpen: false,
  openLyricsPip: async () => {},
  closeLyricsPip: () => {},
  toggleLyricsPip: async () => {},
};

export const LyricsPipContext = createContext<LyricsPipContextValue>(DEFAULT_VALUE);

export function useLyricsPip(): LyricsPipContextValue {
  return useContext(LyricsPipContext);
}
