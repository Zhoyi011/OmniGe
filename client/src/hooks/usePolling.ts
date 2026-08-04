// client/src/hooks/usePolling.ts

import { useEffect, useRef, useCallback, useState } from 'react';
import { pollingService } from '../services/pollingService';

type PollingOptions = {
  id: string;                    // 唯一标识
  interval?: number;             // 自定义间隔
  enabled?: boolean;             // 是否启用
  onError?: (error: Error) => void;
};

export function usePolling<T>(
  fn: () => Promise<T>,
  onSuccess: (data: T) => void,
  options: PollingOptions
): { refresh: () => void; isRunning: boolean } {
  const { id, interval, enabled = true, onError } = options;
  const [isRunning, setIsRunning] = useState(false);
  const isMounted = useRef(true);

  const fnRef = useRef(fn);
  fnRef.current = fn;

  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      pollingService.unregister(id);
      return;
    }

    const wrappedOnSuccess = (data: T) => {
      if (isMounted.current) {
        setIsRunning(false);
        onSuccessRef.current(data);
      }
    };

    const wrappedOnError = (error: Error) => {
      if (isMounted.current) {
        setIsRunning(false);
        if (onErrorRef.current) onErrorRef.current(error);
      }
    };

    const wrappedFn = async () => {
      if (isMounted.current) {
        setIsRunning(true);
      }
      return fnRef.current();
    };

    pollingService.register(
      id,
      wrappedFn,
      wrappedOnSuccess,
      wrappedOnError,
      interval
    );

    return () => {
      pollingService.unregister(id);
    };
  }, [id, interval, enabled]);

  const refresh = useCallback(() => {
    pollingService.refresh(id);
  }, [id]);

  return { refresh, isRunning };
}