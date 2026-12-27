// client/src/services/inviteApi.ts
// Supabase 邀请码云端接口（4 级角色配额隔离，无钻石奖励）

import { isSupabaseConfigured, supabase } from '../lib/supabase';

export type InviteCodeType = 'user' | 'admin' | 'super_admin' | 'owner';

export interface AdminGrantCodePayload {
  type?: InviteCodeType | 'admin_grant';
  maxUses?: number;
  expiresInDays?: number;
  customCode?: string;
}

export interface InviteQuotaInfo {
  role: 'owner' | 'super_admin' | 'admin' | 'user';
  adminInviteMonthlyLimit: number | null;
  adminInviteUsedThisMonth: number;
  adminInviteRemaining: number | null;
  monthStart?: string;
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
  type: InviteCodeType;
  createdBy: { username: string; role: string };
  usedBy?: { username: string; email: string };
  usedAt?: string;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  maxUses: number;
  usesCount: number;
}

function normalizeInviteType(raw?: string | null): InviteCodeType {
  const val = String(raw || '').toLowerCase().trim();
  if (val === 'owner') return 'owner';
  if (val === 'super_admin') return 'super_admin';
  if (val === 'admin' || val === 'admin_grant') return 'admin';
  return 'user';
}

export const inviteApi = {
  async bindInviteCode(code: string, signal?: AbortSignal) {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
    const clean = code.trim().toUpperCase();
    if (!clean) throw new Error('请输入邀请码');

    const { data, error } = await supabase.rpc('rpc_redeem_invite_code', {
      p_code: clean,
    });
    if (error) throw error;
    return {
      success: Boolean(data?.success ?? true),
      message: String(data?.message || `已激活邀请码 ${clean}`),
      token: undefined as string | undefined,
    };
  },

  async getReferralStats(): Promise<ReferralStatsResponse> {
    if (!isSupabaseConfigured) {
      return {
        success: true,
        referralCode: '',
        inviteCount: 0,
        referralEarnings: 0,
        referrals: [],
      };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return {
        success: true,
        referralCode: '',
        inviteCount: 0,
        referralEarnings: 0,
        referrals: [],
      };
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('my_referral_code')
      .eq('id', user.id)
      .maybeSingle();

    const { data: referrals, error: refErr } = await supabase.rpc('rpc_get_my_referrals');

    const list: ReferralRecordItem[] =
      !refErr && Array.isArray(referrals)
        ? referrals.map((r: { id?: unknown; username?: unknown; created_at?: unknown }) => ({
            _id: String(r.id),
            username: String(r.username || '旅人'),
            createdAt: String(r.created_at),
          }))
        : [];

    return {
      success: true,
      referralCode: String(profile?.my_referral_code || ''),
      inviteCount: list.length,
      referralEarnings: 0,
      referrals: list,
    };
  },

  async getQuota(): Promise<InviteQuotaInfo> {
    if (!isSupabaseConfigured) {
      return {
        role: 'user',
        adminInviteMonthlyLimit: 0,
        adminInviteUsedThisMonth: 0,
        adminInviteRemaining: 0,
      };
    }

    const { data, error } = await supabase.rpc('rpc_get_invite_quota');
    if (!error && data) {
      return {
        role: (data.role || 'user') as InviteQuotaInfo['role'],
        adminInviteMonthlyLimit:
          data.adminInviteMonthlyLimit === null || data.adminInviteMonthlyLimit === undefined
            ? null
            : Number(data.adminInviteMonthlyLimit),
        adminInviteUsedThisMonth: Number(data.adminInviteUsedThisMonth ?? 0),
        adminInviteRemaining:
          data.adminInviteRemaining === null || data.adminInviteRemaining === undefined
            ? null
            : Number(data.adminInviteRemaining),
        monthStart: data.monthStart ? String(data.monthStart) : undefined,
      };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return {
        role: 'user',
        adminInviteMonthlyLimit: 0,
        adminInviteUsedThisMonth: 0,
        adminInviteRemaining: 0,
      };
    }

    const { data: prof } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();
    const role = (prof?.role || 'user') as InviteQuotaInfo['role'];

    if (role === 'owner') {
      return {
        role,
        adminInviteMonthlyLimit: null,
        adminInviteUsedThisMonth: 0,
        adminInviteRemaining: null,
      };
    }

    if (role === 'admin' || role === 'user') {
      return {
        role,
        adminInviteMonthlyLimit: 0,
        adminInviteUsedThisMonth: 0,
        adminInviteRemaining: 0,
      };
    }

    // super_admin: 每月最多 1 个 admin 邀请码
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const { count } = await supabase
      .from('invite_codes')
      .select('id', { count: 'exact', head: true })
      .eq('created_by_user_id', user.id)
      .eq('type', 'admin')
      .gte('created_at', monthStart.toISOString());

    const used = Number(count ?? 0);
    return {
      role,
      adminInviteMonthlyLimit: 1,
      adminInviteUsedThisMonth: used,
      adminInviteRemaining: Math.max(0, 1 - used),
      monthStart: monthStart.toISOString(),
    };
  },

  async createAdminGrantCode(payload: AdminGrantCodePayload) {
    if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('请先登录');

    const normalizedType = normalizeInviteType(payload.type);
    const custom = payload.customCode?.trim().toUpperCase() || null;
    const maxUses = Math.max(1, Math.min(1000, Number(payload.maxUses || 1)));
    const expiresInDays = Math.max(1, Math.min(365, Number(payload.expiresInDays || 30)));

    const { data, error } = await supabase.rpc('rpc_create_invite_code', {
      p_type: normalizedType,
      p_custom_code: custom,
      p_max_uses: maxUses,
      p_expires_in_days: expiresInDays,
    });

    if (!error && data) {
      return {
        success: true,
        code: String(data.code),
        type: normalizeInviteType(data.type),
      };
    }

    const errMsg = String(error?.message || '').toLowerCase();
    const missingRpc =
      error?.code === 'PGRST202' ||
      error?.code === '42883' ||
      errMsg.includes('could not find the function') ||
      errMsg.includes('does not exist');

    if (!missingRpc) {
      throw error;
    }

    // 若 RPC 尚未执行迁移，前端执行同级校验后写入
    const quota = await inviteApi.getQuota();
    if (quota.role === 'admin') {
      if (normalizedType !== 'user') {
        throw new Error('普通管理员仅允许创建普通用户邀请码');
      }
    } else if (quota.role === 'super_admin') {
      if (normalizedType === 'super_admin' || normalizedType === 'owner') {
        throw new Error('仅站长可创建超级管理员或站长邀请码');
      }
      if (normalizedType === 'admin' && (quota.adminInviteRemaining ?? 0) <= 0) {
        throw new Error('超级管理员每月最多创建 1 个管理员邀请码，本月配额已用完');
      }
    } else if (quota.role !== 'owner') {
      throw new Error('仅管理员可创建邀请码');
    }

    const code = (
      custom || `OMNI-${Math.random().toString(36).slice(2, 10)}`
    ).toUpperCase();
    const expiresAt = new Date(Date.now() + expiresInDays * 86400000).toISOString();

    const { error: insertErr } = await supabase.from('invite_codes').insert({
      code,
      type: normalizedType,
      created_by_user_id: user.id,
      max_uses: maxUses,
      expires_at: expiresAt,
      is_active: true,
    });
    if (insertErr) throw insertErr;

    return { success: true, code, type: normalizedType };
  },

  async getAdminGrantCodes(): Promise<AdminGrantCodeItem[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase
      .from('invite_codes')
      .select(
        '*, creator:profiles!invite_codes_created_by_user_id_fkey(username, role), consumer:profiles!invite_codes_used_by_user_id_fkey(username, email)'
      )
      .order('created_at', { ascending: false });

    if (error) throw error;
    type InviteCodeRow = {
      id?: unknown;
      code?: unknown;
      type?: string | null;
      creator?: { username?: unknown; role?: unknown } | null;
      consumer?: { username?: unknown; email?: unknown } | null;
      used_at?: string | null;
      is_active?: unknown;
      expires_at?: unknown;
      created_at?: unknown;
      max_uses?: unknown;
      uses_count?: unknown;
    };
    return ((data || []) as InviteCodeRow[]).map((row) => ({
      _id: String(row.id),
      code: String(row.code),
      type: normalizeInviteType(row.type),
      createdBy: {
        username: String(row.creator?.username || 'Admin'),
        role: String(row.creator?.role || 'admin'),
      },
      usedBy: row.consumer
        ? {
            username: String(row.consumer.username || ''),
            email: String(row.consumer.email || ''),
          }
        : undefined,
      usedAt: row.used_at || undefined,
      isActive: Boolean(row.is_active),
      expiresAt: String(row.expires_at || ''),
      createdAt: String(row.created_at),
      maxUses: Number(row.max_uses ?? 1),
      usesCount: Number(row.uses_count ?? 0),
    }));
  },

  async deleteAdminGrantCode(id: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
    const { error } = await supabase.from('invite_codes').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};
