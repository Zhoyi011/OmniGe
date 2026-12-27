// client/src/hooks/useUserStats.ts
import { useState, useCallback, useEffect } from 'react';
import { statsApi, type UserStats } from '../services/statsApi';

export function useUserStats(personaId?: string) {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = personaId
        ? await statsApi.getPersonaStats(personaId)
        : await statsApi.getMyStats();
      setStats(data);
      return data;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '获取角色统计失败';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, [personaId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void fetchStats();
      }
    });
    return () => {
      active = false;
    };
  }, [fetchStats]);

  return { stats, loading, error, refetch: fetchStats };
}