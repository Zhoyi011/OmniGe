// client/src/services/inviteApi.ts
// Supabase 邀请码与推荐返利云端接口

import { isSupabaseConfigured, supabase } from '../lib/supabase';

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
  async bindInviteCode(code: string, _signal?: AbortSignal) {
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

    const { data: referrals } = await supabase
      .from('profiles')
      .select('id, username, email, created_at')
      .eq('referred_by', user.id)
      .order('created_at', { ascending: false });

    const list: ReferralRecordItem[] = (referrals || []).map((r: any) => ({
      _id: String(r.id),
      username: String(r.username || '旅人'),
      email: r.email || undefined,
      createdAt: String(r.created_at),
    }));

    return {
      success: true,
      referralCode: String(profile?.my_referral_code || ''),
      inviteCount: list.length,
      referralEarnings: list.length * 50,
      referrals: list,
    };
  },

  async createAdminGrantCode(payload: AdminGrantCodePayload) {
    if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('请先登录');

    const code = (
      payload.customCode?.trim() ||
      `OMNIGE-${Math.random().toString(36).slice(2, 8)}`
    ).toUpperCase();

    const days = payload.expiresInDays || 30;
    const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
    const dbType =
      payload.type === 'admin' || payload.type === 'super_admin' || payload.type === 'admin_grant'
        ? 'admin'
        : 'beta';

    const { error } = await supabase.from('invite_codes').insert({
      code,
      type: dbType,
      created_by_user_id: user.id,
      max_uses: payload.maxUses || 1,
      expires_at: expiresAt,
      is_active: true,
    });
    if (error) throw error;

    return { success: true, code };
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
    return (data || []).map((row: any) => ({
      _id: String(row.id),
      code: String(row.code),
      type: (row.type === 'admin' ? 'admin_grant' : 'user') as AdminGrantCodeItem['type'],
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
