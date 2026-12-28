// client/src/services/adminApi.ts
// 管理员 API（Supabase RPC + 邀请码管理，零 any）

import {
  getFastAuthUser,
  isSupabaseConfigured,
  mapSupabaseUserToAppUser,
  supabase,
} from '../lib/supabase';
import { inviteApi } from './inviteApi';
import type { CreateInviteResponse, InviteCode, User } from './api';
import {
  buildDetailedAdminError,
  extractSupabaseErrorInfo,
} from '../utils/adminErrorHelpers';
import {
  buildGrantAccountsPaginationMeta,
  isValidUuid,
  sanitizeGrantAccountSearchTerm,
  type AccountGrantCandidate,
  type GrantAccountsPaginationMeta,
} from '../utils/cosmeticHelpers';
import { recordClientLog } from './clientLogService';

export const GRANT_ACCOUNT_PAGE_SIZE = 10;

export interface SearchGrantAccountsResult extends GrantAccountsPaginationMeta {
  items: AccountGrantCandidate[];
}

type SupabaseUserParam = Parameters<typeof mapSupabaseUserToAppUser>[0];

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 服务未配置，请检查环境变量');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('请先登录后再继续操作');
  }
  return user;
}

function isRpcMissingSignature(err: unknown): boolean {
  const info = extractSupabaseErrorInfo(err, '');
  const msg = info.message.toLowerCase();
  return (
    info.code === 'PGRST202' ||
    info.code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export const adminApi = {
  getUsers: async (): Promise<User[]> => {
    await requireAuthUser();
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      const info = extractSupabaseErrorInfo(error, '加载用户列表失败');
      console.error('[adminApi.getUsers] failed:', info);
      throw buildDetailedAdminError(error, '加载用户列表失败');
    }
    return (data || []).map((row) =>
      mapSupabaseUserToAppUser(
        { id: row.id, email: row.email } as unknown as SupabaseUserParam,
        row as Record<string, unknown>
      )
    );
  },

  searchGrantAccounts: async (params?: {
    query?: string;
    page?: number;
    pageSize?: number;
  }): Promise<SearchGrantAccountsResult> => {
    await requireAuthUser();
    const pageSize = Math.max(
      1,
      Math.min(50, Math.floor(params?.pageSize ?? GRANT_ACCOUNT_PAGE_SIZE))
    );
    const requestedPage = Math.max(1, Math.floor(params?.page ?? 1));
    const from = (requestedPage - 1) * pageSize;
    const to = from + pageSize - 1;
    const rawQuery = (params?.query ?? '').trim();

    let qb = supabase
      .from('profiles')
      .select('id, username, display_name, email, avatar_url', { count: 'exact' });

    if (isValidUuid(rawQuery)) {
      qb = qb.eq('id', rawQuery);
    } else {
      const safe = sanitizeGrantAccountSearchTerm(rawQuery);
      if (safe) {
        qb = qb.or(
          `username.ilike.%${safe}%,display_name.ilike.%${safe}%,email.ilike.%${safe}%`
        );
      }
    }

    const { data, error, count } = await qb
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      const info = extractSupabaseErrorInfo(error, '检索账号列表失败');
      console.error('[adminApi.searchGrantAccounts] failed:', info);
      throw buildDetailedAdminError(error, '检索账号列表失败');
    }

    const items: AccountGrantCandidate[] = (data || []).map((row) => ({
      id: String(row.id),
      username: typeof row.username === 'string' ? row.username : null,
      nickname:
        typeof row.display_name === 'string' && row.display_name.trim()
          ? row.display_name
          : typeof row.username === 'string'
            ? row.username
            : null,
      email: typeof row.email === 'string' ? row.email : null,
      avatar: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    }));

    const meta = buildGrantAccountsPaginationMeta({
      page: requestedPage,
      pageSize,
      total: typeof count === 'number' ? count : items.length,
    });

    return {
      items,
      ...meta,
    };
  },

  updateUserStatus: async (
    userId: string,
    status: 'active' | 'banned' | 'muted',
    options?: { freezeMinutes?: number | null; reason?: string }
  ) => {
    await requireAuthUser();
    const { data: rpcData, error } = await supabase.rpc('rpc_admin_update_user', {
      p_target_user_id: userId,
      p_status: status,
      p_role: null,
      p_freeze_minutes: options?.freezeMinutes ?? null,
      p_reason: options?.reason ?? null,
    });
    let resolvedRpcData = rpcData as Record<string, unknown> | null;
    if (error) {
      if (isRpcMissingSignature(error)) {
        const fallback = await supabase.rpc('rpc_admin_update_user', {
          p_target_user_id: userId,
          p_status: status,
        });
        if (fallback.error) {
          const info = extractSupabaseErrorInfo(fallback.error, '更新账号状态失败');
          console.error('[adminApi.updateUserStatus] fallback failed:', info);
          recordClientLog({
            level: 'error',
            module: 'adminApi.updateUserStatus',
            message: info.debugSummary,
            meta: { userId, status, code: info.code, details: info.details },
          });
          throw buildDetailedAdminError(fallback.error, '更新账号状态失败');
        }
        resolvedRpcData = (fallback.data as Record<string, unknown> | null) || null;
      } else {
        const info = extractSupabaseErrorInfo(error, '更新账号状态失败');
        console.error('[adminApi.updateUserStatus] failed:', info);
        recordClientLog({
          level: 'error',
          module: 'adminApi.updateUserStatus',
          message: info.debugSummary,
          meta: { userId, status, code: info.code, details: info.details },
        });
        throw buildDetailedAdminError(error, '更新账号状态失败');
      }
    }

    const rpcUserRow =
      resolvedRpcData && typeof resolvedRpcData.user === 'object' && resolvedRpcData.user
        ? (resolvedRpcData.user as Record<string, unknown>)
        : null;
    let row = rpcUserRow;
    if (!row) {
      const { data: fetched } = await supabase.from('profiles').select('*').eq('id', userId).single();
      row = (fetched as Record<string, unknown> | null) || null;
    }

    return {
      message: '用户状态已更新',
      user: mapSupabaseUserToAppUser(
        { id: userId, email: typeof row?.email === 'string' ? row.email : undefined } as unknown as SupabaseUserParam,
        row
      ),
    };
  },

  updateUserRole: async (
    userId: string,
    role: 'user' | 'admin' | 'super_admin' | 'owner'
  ) => {
    await requireAuthUser();
    const { data: rpcData, error } = await supabase.rpc('rpc_admin_update_user', {
      p_target_user_id: userId,
      p_status: null,
      p_role: role,
      p_freeze_minutes: null,
      p_reason: null,
    });
    let resolvedRpcData = rpcData as Record<string, unknown> | null;

    if (error) {
      if (isRpcMissingSignature(error)) {
        // 兼容尚未执行 5 参迁移的旧 3 参函数签名
        const fallback = await supabase.rpc('rpc_admin_update_user', {
          p_target_user_id: userId,
          p_status: null,
          p_role: role,
        });
        if (fallback.error) {
          const info = extractSupabaseErrorInfo(fallback.error, '更新角色等级失败');
          console.error('[adminApi.updateUserRole] fallback failed:', info);
          recordClientLog({
            level: 'error',
            module: 'adminApi.updateUserRole',
            message: info.debugSummary,
            meta: { userId, role, code: info.code, details: info.details, hint: info.hint },
          });
          throw buildDetailedAdminError(fallback.error, '更新角色等级失败');
        }
        resolvedRpcData = (fallback.data as Record<string, unknown> | null) || null;
      } else {
        const info = extractSupabaseErrorInfo(error, '更新角色等级失败');
        console.error('[adminApi.updateUserRole] failed:', info);
        recordClientLog({
          level: 'error',
          module: 'adminApi.updateUserRole',
          message: info.debugSummary,
          meta: { userId, role, code: info.code, details: info.details, hint: info.hint },
        });
        throw buildDetailedAdminError(error, '更新角色等级失败');
      }
    }

    const rpcUserRow =
      resolvedRpcData && typeof resolvedRpcData.user === 'object' && resolvedRpcData.user
        ? (resolvedRpcData.user as Record<string, unknown>)
        : null;
    let row = rpcUserRow;
    if (!row) {
      const { data: fetched, error: fetchErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
      if (fetchErr) {
        const info = extractSupabaseErrorInfo(fetchErr, '回读用户信息失败');
        console.warn('[adminApi.updateUserRole] fetch after rpc failed:', info);
      }
      row = (fetched as Record<string, unknown> | null) || null;
    }

    return {
      message: '用户权限已更新',
      user: mapSupabaseUserToAppUser(
        { id: userId, email: typeof row?.email === 'string' ? row.email : undefined } as unknown as SupabaseUserParam,
        row
      ),
    };
  },

  getInviteCodes: async (): Promise<InviteCode[]> => {
    const items = await inviteApi.getAdminGrantCodes();
    return items.map((c) => ({
      _id: c._id,
      code: c.code,
      type: c.type as InviteCode['type'],
      createdBy: c.createdBy,
      usedBy: c.usedBy,
      usedAt: c.usedAt,
      isActive: c.isActive,
      expiresAt: c.expiresAt,
      createdAt: c.createdAt,
      maxUses: c.maxUses,
      usesCount: c.usesCount,
    }));
  },

  getInviteQuota: async () => {
    return inviteApi.getQuota();
  },

  generateInviteCode: async (
    customCode?: string,
    type: 'user' | 'admin' | 'super_admin' | 'owner' = 'user',
    expiresInDays = 30,
    maxUses = 1
  ): Promise<CreateInviteResponse> => {
    const res = await inviteApi.createAdminGrantCode({
      customCode,
      type,
      expiresInDays,
      maxUses,
    });
    return {
      message: '邀请码已生成并写入云端',
      code: res.code,
      type: res.type || type,
      expiresAt: new Date(Date.now() + expiresInDays * 86400000).toISOString(),
      maxUses,
    };
  },

  deleteInviteCode: async (codeId: string) => {
    await inviteApi.deleteAdminGrantCode(codeId);
    return { message: '邀请码已删除' };
  },
};
