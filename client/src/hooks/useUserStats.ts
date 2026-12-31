// client/src/hooks/useUserStats.ts
import { useState, useCallback, useEffect } from 'react';
import { PERSONA_EXP_UPDATED_EVENT, statsApi, type UserStats } from '../services/statsApi';
import type { PersonaExpSettlementResult } from '../utils/expHelpers';

export function useUserStats(personaId?: string, options?: { enabled?: boolean }) {
  const enabled = options?.enabled !== false;
  const [stats, setStats] = useState<UserStats | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return null;
    }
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
  }, [enabled, personaId]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void fetchStats();
      }
    });
    return () => {
      active = false;
    };
  }, [enabled, fetchStats]);

  useEffect(() => {
    if (!enabled) return undefined;
    const handleExpUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<Partial<PersonaExpSettlementResult> & { personaId?: string }>
      ).detail;
      if (!detail?.personaId) return;
      if (personaId && detail.personaId !== personaId) return;
      setStats((prev) => {
        if (!prev) return prev;
        if (personaId && prev.personaId !== personaId) return prev;
        if (!personaId && prev.personaId && prev.personaId !== detail.personaId) return prev;
        return {
          ...prev,
          level: detail.level ?? prev.level,
          exp: detail.exp ?? prev.exp,
          expNeeded: detail.expNeeded ?? prev.expNeeded,
          totalExp: detail.totalExp ?? prev.totalExp,
          title: detail.title ?? prev.title,
          statDate: detail.statDate ?? prev.statDate,
          chatMessageCount: detail.chatMessageCount ?? prev.chatMessageCount,
          chatMessagesUntilNextExp:
            detail.chatMessagesUntilNextExp ?? prev.chatMessagesUntilNextExp,
          chatExpGained: detail.chatExpGained ?? prev.chatExpGained,
          chatDailyLimit: detail.chatDailyLimit ?? prev.chatDailyLimit,
          checkedIn: detail.checkedIn ?? prev.checkedIn,
          checkedInAt: detail.checkedInAt !== undefined ? detail.checkedInAt : prev.checkedInAt,
          checkinExpGained: detail.checkinExpGained ?? prev.checkinExpGained,
          postCount: detail.postCount ?? prev.postCount,
          postExpGained: detail.postExpGained ?? prev.postExpGained,
          postDailyLimit: detail.postDailyLimit ?? prev.postDailyLimit,
          giftCount: detail.giftCount ?? prev.giftCount,
          giftExpGained: detail.giftExpGained ?? prev.giftExpGained,
          giftDailyLimit: detail.giftDailyLimit ?? prev.giftDailyLimit,
          otherExpGained: detail.otherExpGained ?? prev.otherExpGained,
          dailyExpGained: detail.dailyExpGained ?? prev.dailyExpGained,
          dailyTotalLimit: detail.dailyTotalLimit ?? prev.dailyTotalLimit,
        };
      });
    };
    window.addEventListener(PERSONA_EXP_UPDATED_EVENT, handleExpUpdated);
    return () => {
      window.removeEventListener(PERSONA_EXP_UPDATED_EVENT, handleExpUpdated);
    };
  }, [enabled, personaId]);

  return {
    stats: enabled ? stats : null,
    loading: enabled ? loading : false,
    error: enabled ? error : null,
    refetch: fetchStats,
  };
}