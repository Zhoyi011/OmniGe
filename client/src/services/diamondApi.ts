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
  paidDiamonds?: number;
  freeDiamonds?: number;
  reason?: string;
  record?: Transaction;
}

export interface BalanceResult {
  diamonds: number;
  paidDiamonds: number;
  freeDiamonds: number;
  coins?: number;
}

export interface Transaction {
  _id: string;
  userId: string;
  type: string;
  amount: number;
  paidAmount?: number;
  freeAmount?: number;
  diamondType: 'paid' | 'free';
  description: string;
  relatedId?: string | null;
  relatedName?: string;
  balanceAfter: number;
  createdAt: string;
}

export interface TransactionStatItem {
  _id: string;
  totalAmount: number;
  count: number;
}

export interface TransactionHistoryResponse {
  transactions: Transaction[];
  stats: TransactionStatItem[];
  total: number;
  totalIncome: number;
  totalExpense: number;
  hasMore: boolean;
}

export interface RechargeResult {
  success: boolean;
  message: string;
  paidDiamonds: number;
  freeDiamonds: number;
  total: number;
  record?: Transaction;
}

/**
 * 钻石经济与签到流水 API 服务
 */
export const diamondApi = {
  /**
   * 获取余额
   */
  getBalance: (signal?: AbortSignal) =>
    request<BalanceResult>('/diamond/balance', { signal }),

  /**
   * 领取每日钻石 (签到)
   */
  claimDaily: () =>
    request<ClaimResult>('/diamond/daily', { method: 'POST' }),

  /**
   * 获取每日签到面板详情
   */
  getDailyInfo: (signal?: AbortSignal) =>
    request<DailyInfo>('/diamond/daily-info', { signal }),

  /**
   * 获取每日状态 (简单版)
   */
  getDailyStatus: (signal?: AbortSignal) =>
    request<{ canClaim: boolean; streak: number; diamonds: number }>('/diamond/daily-status', { signal }),

  /**
   * 获取交易流水历史记录 (支持分页)
   */
  getTransactions: (limit = 50, offset = 0, signal?: AbortSignal) =>
    request<TransactionHistoryResponse>(`/diamond/transactions?limit=${limit}&offset=${offset}`, { signal }),

  /**
   * 充值钻石
   */
  recharge: (amount: number) =>
    request<RechargeResult>('/diamond/recharge', {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),
};
