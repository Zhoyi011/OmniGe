// client/src/services/inviteApi.ts
import { fetchWithAuth } from './api';

export interface AdminGrantCodePayload {
  type?: 'admin_grant' | 'admin' | 'super_admin';
  maxUses?: number;
  expiresInDays?: number;
  customCode?: string;
}

export interface ReferralRecordItem {
  _id: string;
  username: string;
  email?: string;
  createdAt: string;
}

export interface ReferralStatsResponse {
  success: boolean;
  referralCode: string;
  inviteCount: number;
  referralEarnings: number;
  referrals: ReferralRecordItem[];
}

export interface AdminGrantCodeItem {
  _id: string;
  code: string;
  type: 'admin_grant' | 'admin' | 'super_admin' | 'user_referral' | 'user';
  createdBy: { username: string; role: string };
  usedBy?: { username: string; email: string };
  usedAt?: string;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  maxUses: number;
  usesCount: number;
}

export const inviteApi = {
  /**
   * 绑定邀请码/推荐码 (自动格式化为大写)
   */
  async bindInviteCode(code: string, signal?: AbortSignal) {
    const formattedCode = code.trim().toUpperCase();
    const res = await fetchWithAuth('/api/invite/bind', {
      method: 'POST',
      body: JSON.stringify({ inviteCode: formattedCode, code: formattedCode }),
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '绑定失败');
    }
    return data;
  },

  /**
   * 获取个人推荐统计与成功邀请列表
   */
  async getReferralStats(signal?: AbortSignal): Promise<ReferralStatsResponse> {
    const res = await fetchWithAuth('/api/invite/my-stats', {
      method: 'GET',
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '获取推荐数据失败');
    }
    return data;
  },

  /**
   * Owner/管理员 生成 Admin Grant 特权邀请码
   */
  async createAdminGrantCode(payload: AdminGrantCodePayload, signal?: AbortSignal) {
    const res = await fetchWithAuth('/api/invite/admin-grant', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '创建特权码失败');
    }
    return data;
  },

  /**
   * Owner/管理员 获取特权码列表
   */
  async getAdminGrantCodes(signal?: AbortSignal): Promise<AdminGrantCodeItem[]> {
    const res = await fetchWithAuth('/api/invite/admin-codes', {
      method: 'GET',
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '获取特权码列表失败');
    }
    return data;
  },

  /**
   * Owner/管理员 删除特权邀请码
   */
  async deleteAdminGrantCode(codeId: string, signal?: AbortSignal) {
    const res = await fetchWithAuth(`/api/invite/admin-codes/${codeId}`, {
      method: 'DELETE',
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '删除特权码失败');
    }
    return data;
  }
};
