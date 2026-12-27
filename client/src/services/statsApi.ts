// client/src/services/statsApi.ts
// 角色等级经验与排行榜 Supabase 查询接口

import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface UserStats {
  level: number;
  exp: number;
  totalExp: number;
  expNeeded: number;
  title: string;
  unlockedTitles: string[];
  dailyExpGained: number;
  dailyLimit: number;
  hasPersona: boolean;
  personaId?: string;
  personaName?: string;
  avatar?: string;
}

export interface LeaderboardEntry {
  rank: number;
  personaId: string;
  personaName: string;
  avatar: string;
  level: number;
  exp: number;
  totalExp: number;
  title: string;
}

function expForLevel(level: number): number {
  return Math.max(100, level * 150);
}

function buildStatsFromPersonaRow(row?: Record<string, unknown> | null): UserStats {
  if (!row) {
    return {
      level: 1,
      exp: 0,
      totalExp: 0,
      expNeeded: 150,
      title: '初入星海',
      unlockedTitles: ['初入星海'],
      dailyExpGained: 0,
      dailyLimit: 500,
      hasPersona: false,
    };
  }
  const level = Number(row.level ?? 1);
  const totalExp = Number(row.exp ?? 0);
  const title = String(row.title || '初入星海');
  return {
    level,
    exp: totalExp % expForLevel(level),
    totalExp,
    expNeeded: expForLevel(level),
    title,
    unlockedTitles: [title],
    dailyExpGained: 0,
    dailyLimit: 500,
    hasPersona: true,
    personaId: String(row.id),
    personaName: String(row.display_name || row.name),
    avatar: typeof row.avatar_url === 'string' && row.avatar_url ? row.avatar_url : DEFAULT_AVATAR_URL,
  };
}

export const statsApi = {
  getMyStats: async (): Promise<UserStats> => {
    if (!isSupabaseConfigured) return buildStatsFromPersonaRow(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return buildStatsFromPersonaRow(null);

    const { data: profile } = await supabase
      .from('profiles')
      .select('active_persona_id')
      .eq('id', user.id)
      .maybeSingle();

    if (profile?.active_persona_id) {
      const { data: activeRow } = await supabase
        .from('personas')
        .select('id, name, display_name, avatar_url, level, exp, title')
        .eq('id', profile.active_persona_id)
        .maybeSingle();
      if (activeRow) {
        return buildStatsFromPersonaRow(activeRow as Record<string, unknown>);
      }
    }

    const { data: firstRow } = await supabase
      .from('personas')
      .select('id, name, display_name, avatar_url, level, exp, title')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    return buildStatsFromPersonaRow(firstRow as Record<string, unknown> | null);
  },

  getPersonaStats: async (personaId: string): Promise<UserStats & { personaId: string }> => {
    if (!isSupabaseConfigured) {
      return { ...buildStatsFromPersonaRow(null), personaId };
    }
    const { data } = await supabase
      .from('personas')
      .select('id, name, display_name, avatar_url, level, exp, title')
      .eq('id', personaId)
      .maybeSingle();

    return {
      ...buildStatsFromPersonaRow(data as Record<string, unknown> | null),
      personaId,
    };
  },

  getLeaderboard: async (): Promise<{ leaderboard: LeaderboardEntry[] }> => {
    if (!isSupabaseConfigured) return { leaderboard: [] };
    const { data, error } = await supabase
      .from('personas')
      .select('id, name, display_name, avatar_url, level, exp, title')
      .eq('status', 'approved')
      .order('level', { ascending: false })
      .order('exp', { ascending: false })
      .limit(30);

    if (error) throw error;
    const leaderboard: LeaderboardEntry[] = (data || []).map((row, idx: number) => {
      const r = row as Record<string, unknown>;
      return {
        rank: idx + 1,
        personaId: String(r.id),
        personaName: String(r.display_name || r.name),
        avatar: typeof r.avatar_url === 'string' && r.avatar_url ? r.avatar_url : DEFAULT_AVATAR_URL,
        level: Number(r.level ?? 1),
        exp: Number(r.exp ?? 0),
        totalExp: Number(r.exp ?? 0),
        title: String(r.title || '初入星海'),
      };
    });

    return { leaderboard };
  },
};
