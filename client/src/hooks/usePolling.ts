// client/src/hooks/usePolling.ts
import { useCallback } from 'react';

type PollingOptions = {
  id: string;
  interval?: number;
  enabled?: boolean;
  onError?: (error: Error) => void;
};

export function usePolling<T>(
  _fn: () => Promise<T>,
  _onSuccess: (data: T) => void,
  _options: PollingOptions
): { refresh: () => void; isRunning: boolean } {
  void _fn;
  void _onSuccess;
  void _options;
  const refresh = useCallback(() => {}, []);
  return { refresh, isRunning: false };
}