// client/src/services/reportApi.ts
// 举报提交与管理员举报审核真实 Supabase 服务

import { isSupabaseConfigured, supabase } from '../lib/supabase';

export type ReportTargetType = 'room' | 'persona' | 'post' | 'comment' | 'user';
export type ReportStatus = 'pending' | 'resolved' | 'dismissed';

export interface ReportItem {
  _id: string;
  reporterUserId: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  targetName: string;
  reason: string;
  description: string;
  status: ReportStatus;
  resolutionNote: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

function mapDbReport(row: Record<string, unknown>): ReportItem {
  const reporter =
    row.reporter && typeof row.reporter === 'object'
      ? (row.reporter as Record<string, unknown>)
      : null;
  return {
    _id: String(row.id),
    reporterUserId: String(row.reporter_user_id || ''),
    reporterName: String(reporter?.display_name || reporter?.username || '社区成员'),
    targetType: (row.target_type as ReportTargetType) || 'persona',
    targetId: String(row.target_id || ''),
    targetName: String(row.target_name || ''),
    reason: String(row.reason || ''),
    description: String(row.description || ''),
    status: (row.status as ReportStatus) || 'pending',
    resolutionNote: String(row.resolution_note || ''),
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export const reportApi = {
  createReport: async (payload: {
    targetType: ReportTargetType;
    targetId: string;
    targetName: string;
    reason: string;
    description: string;
  }): Promise<ReportItem> => {
    if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) throw new Error('请先登录后再提交举报');

    const { data, error } = await supabase
      .from('reports')
      .insert({
        reporter_user_id: user.id,
        target_type: payload.targetType,
        target_id: payload.targetId,
        target_name: payload.targetName.trim(),
        reason: payload.reason.trim(),
        description: payload.description.trim(),
        status: 'pending',
      })
      .select('*, reporter:profiles!reports_reporter_user_id_fkey(id, username, display_name)')
      .single();

    if (error) throw error;
    return mapDbReport(data as Record<string, unknown>);
  },

  listReports: async (status?: ReportStatus | 'all'): Promise<ReportItem[]> => {
    if (!isSupabaseConfigured) return [];
    let query = supabase
      .from('reports')
      .select('*, reporter:profiles!reports_reporter_user_id_fkey(id, username, display_name)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (status && status !== 'all') {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map((row) => mapDbReport(row as Record<string, unknown>));
  },

  reviewReport: async (
    reportId: string,
    status: 'resolved' | 'dismissed',
    resolutionNote = ''
  ): Promise<ReportItem> => {
    if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) throw new Error('请先登录');

    const { data, error } = await supabase
      .from('reports')
      .update({
        status,
        resolution_note: resolutionNote.trim(),
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', reportId)
      .select('*, reporter:profiles!reports_reporter_user_id_fkey(id, username, display_name)')
      .single();

    if (error) throw error;
    return mapDbReport(data as Record<string, unknown>);
  },
};
