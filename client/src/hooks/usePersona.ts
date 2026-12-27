// client/src/hooks/usePersona.ts
import { useCallback } from 'react';
import { useAppData } from '../contexts/appDataContextShared';

interface UsePersonaOptions {
  enabled?: boolean;
}

export const usePersona = (_options: UsePersonaOptions = {}) => {
  void _options;
  const { currentPersona, personas, isLoading, isAuthenticated, refreshPersonas } = useAppData();

  const refresh = useCallback(async () => {
    await refreshPersonas();
  }, [refreshPersonas]);

  return {
    currentPersona,
    myPersonas: personas,
    loading: isLoading,
    refresh,
    isLoggedIn: isAuthenticated,
  };
};