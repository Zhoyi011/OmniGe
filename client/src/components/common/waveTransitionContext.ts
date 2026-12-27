// client/src/components/common/waveTransitionContext.ts
import { createContext, useContext } from 'react';

export interface WaveTransitionContextType {
  triggerWave: (onPeak?: () => void | Promise<void>, message?: string, subtext?: string) => void;
  isWaveActive: boolean;
}

export const WaveTransitionContext = createContext<WaveTransitionContextType | undefined>(undefined);

export const useWaveTransition = () => {
  const context = useContext(WaveTransitionContext);
  if (!context) {
    throw new Error('useWaveTransition must be used within a WaveTransitionProvider');
  }
  return context;
};
