// client/src/services/statsApi.ts
import { request } from './api';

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

export const statsApi = {
  // 获取当前角色的统计数据
  getMyStats: (): Promise<UserStats> => {
    return request<UserStats>('/stats/me');
  },

  // 获取指定角色的统计数据
  getPersonaStats: (personaId: string): Promise<UserStats & { personaId: string }> => {
    return request<UserStats & { personaId: string }>(`/stats/persona/${personaId}`);
  },

  // 获取排行榜
  getLeaderboard: (limit: number = 50): Promise<{ leaderboard: LeaderboardEntry[] }> => {
    return request<{ leaderboard: LeaderboardEntry[] }>(`/stats/leaderboard?limit=${limit}`);
  },
};
