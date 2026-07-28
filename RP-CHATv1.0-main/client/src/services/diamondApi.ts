// client/src/services/diamondApi.ts
import { request } from './api';

// 类型定义
export interface DailyInfo {
  hasClaimed: boolean;
  currentStreak: number;
  nextReward: number;
  rewards: number[];  // [5, 5, 8, 8, 10, 15, 20]
}

export interface ClaimResult {
  claimed: boolean;
  reward?: number;
  streak?: number;
  diamonds?: number;
  reason?: string;
}

export interface BalanceResult {
  diamonds: number;
  coins: number;
}

export const diamondApi = {
  // 获取余额
  getBalance: () => request<BalanceResult>('/diamond/balance'),
  
  // 领取每日钻石
  claimDaily: () => request<ClaimResult>('/diamond/daily', { method: 'POST' }),
  
  // 获取每日信息（用于显示签到面板）
  getDailyInfo: () => request<DailyInfo>('/diamond/daily-info'),
  
  // 获取每日状态（简单版）
  getDailyStatus: () => request<{ canClaim: boolean; streak: number; diamonds: number }>('/diamond/daily-status'),
};
