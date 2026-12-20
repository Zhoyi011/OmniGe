// client/src/services/clientLogApi.ts
// 管理员工作台「举报审核 → 客户端日志 / 错误日志」真实查询与状态处置接口

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  isMissingClientLogSchemaError,
  type ClientLogEntry,
  type ClientLogLevel,
  type ClientLogRecord,
  type ClientLogStatus,
} from './clientLogHelpers';

interface RawClientLogRow {
  id: string;
  source?: string;
  reporter_user_id?: string | null;
  anonymous_id?: string;
  level?: string;
  summary?: string;
  user_note?: string;
  error_name?: string;
  error_stack?: string;
  component_stack?: string;
  route_pathname?: string;
  route_search?: string;
  route_hash?: string;
  app_version?: string;
  platform?: string;
  env_snapshot?: Record<string, unknown>;
  context_logs?: unknown;
  status?: string;
  admin_note?: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at?: string;
}

function mapClientLogRow(
  row: RawClientLogRow,
  reporterMap: Record<string, string>
): ClientLogRecord {
  const uid = row.reporter_user_id || null;
  const level: ClientLogLevel =
    row.level === 'info' || row.level === 'warn' || row.level === 'error'
      ? row.level
      : 'error';
  const status: ClientLogStatus =
    row.status === 'reviewed' || row.status === 'resolved' || row.status === 'pending'
      ? row.status
      : 'pending';

  return {
    id: row.id,
    source: 'client_log',
    reporterUserId: uid,
    reporterName: uid
      ? reporterMap[uid] || uid
      : row.anonymous_id
      ? `未登录 (${row.anonymous_id.slice(0, 14)})`
      : '匿名设备',
    anonymousId: row.anonymous_id || '',
    level,
    summary: row.summary || '',
    userNote: row.user_note || '',
    errorName: row.error_name || '',
    errorStack: row.error_stack || '',
    componentStack: row.component_stack || '',
    routePathname: row.route_pathname || '/',
    routeSearch: row.route_search || '',
    routeHash: row.route_hash || '',
    appVersion: row.app_version || '',
    platform: row.platform || 'web',
    envSnapshot:
      row.env_snapshot && typeof row.env_snapshot === 'object' ? row.env_snapshot : {},
    contextLogs: Array.isArray(row.context_logs)
      ? (row.context_logs as ClientLogEntry[])
      : [],
    status,
    adminNote: row.admin_note || '',
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export interface ListClientLogsParams {
  status?: 'all' | ClientLogStatus;
  level?: 'all' | ClientLogLevel;
  limit?: number;
}

export const clientLogApi = {
  async listClientLogs(params: ListClientLogsParams = {}): Promise<ClientLogRecord[]> {
    if (!isSupabaseConfigured) {
      throw new Error('当前环境未配置 Supabase，无法查询云端客户端日志');
    }

    const status = params.status || 'all';
    const level = params.level || 'all';
    const limit = Math.min(200, Math.max(10, params.limit || 80));

    let query = supabase
      .from('client_logs')
      .select('*')
      .eq('source', 'client_log')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (status !== 'all') {
      query = query.eq('status', status);
    }
    if (level !== 'all') {
      query = query.eq('level', level);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingClientLogSchemaError(error)) {
        throw new Error(
          '云端尚未部署 client_logs 数据表，请先执行迁移 supabase/migrations/20261222_client_logs.sql'
        );
      }
      throw new Error(error.message || '加载客户端日志失败');
    }

    const rows = (data || []) as RawClientLogRow[];
    const userIds = Array.from(
      new Set(rows.map((r) => r.reporter_user_id).filter((id): id is string => Boolean(id)))
    );

    const reporterMap: Record<string, string> = {};
    if (userIds.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, display_name, username')
        .in('id', userIds);
      for (const p of (profiles || []) as Array<{
        id: string;
        display_name?: string;
        username?: string;
      }>) {
        reporterMap[p.id] = p.display_name || p.username || p.id;
      }
    }

    return rows.map((row) => mapClientLogRow(row, reporterMap));
  },

  async updateClientLogStatus(
    id: string,
    status: ClientLogStatus,
    adminNote?: string
  ): Promise<{ id: string; status: ClientLogStatus; adminNote: string; reviewedAt: string }> {
    if (!isSupabaseConfigured) {
      throw new Error('当前环境未配置 Supabase，无法更新日志状态');
    }
    const cleanNote = (adminNote || '').trim().slice(0, 1000);
    const nowIso = new Date().toISOString();

    const { data, error } = await supabase
      .from('client_logs')
      .update({
        status,
        admin_note: cleanNote,
        reviewed_at: nowIso,
      })
      .eq('id', id)
      .select('id, status, admin_note, reviewed_at')
      .single();

    if (error) {
      if (isMissingClientLogSchemaError(error)) {
        throw new Error(
          '云端尚未部署 client_logs 数据表，请先执行迁移 supabase/migrations/20261222_client_logs.sql'
        );
      }
      throw new Error(error.message || '更新日志状态失败');
    }

    return {
      id: data.id,
      status: data.status as ClientLogStatus,
      adminNote: data.admin_note || '',
      reviewedAt: data.reviewed_at || nowIso,
    };
  },
};
