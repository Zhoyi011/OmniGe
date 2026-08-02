// client/src/services/transactionApi.ts
import { diamondApi, type Transaction, type TransactionHistoryResponse } from './diamondApi';

export type { Transaction, TransactionHistoryResponse };

/**
 * 获取交易记录历史
 */
export const getTransactionHistory = (limit = 50, offset = 0, signal?: AbortSignal): Promise<TransactionHistoryResponse> => {
  return diamondApi.getTransactions(limit, offset, signal);
};
