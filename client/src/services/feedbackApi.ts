// client/src/services/feedbackApi.ts
// 反馈 & Bug 接口（Supabase，显式列名查询、零 any）

import { getFastAuthUser, isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapDbFeedback } from './mappers';

export interface Feedback {
  _id: string;
  userId?: string | null;
  username: string;
  type: 'bug' | 'suggestion' | 'complaint' | 'other';
  title?: string;
  content: string;
  severity: 'low' | 'medium' | 'high';
  contact?: string;
  status: 'pending' | 'processing' | 'resolved' | 'rejected';
  adminNotes?: string;
  ip?: string;
  userAgent?: string;
  createdAt: string;
}

const FEEDBACK_SELECT_COLS =
  'id,user_id,type,title,content,severity,contact,status,admin_notes,created_at,profiles:user_id(username,display_name)';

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

export const feedbackApi = {
  submitFeedback: async (data: {
    type: 'bug' | 'suggestion' | 'complaint' | 'other';
    title?: string;
    content: string;
    severity?: 'low' | 'medium' | 'high';
    contact?: string;
  }) => {
    const user = await requireAuthUser();
    const { data: row, error } = await supabase
      .from('feedbacks')
      .insert({
        user_id: user.id,
        type: data.type,
        title: data.title?.trim() || '',
        content: data.content.trim(),
        severity: data.severity || 'low',
        contact: data.contact?.trim() || '',
        status: 'pending',
      })
      .select(FEEDBACK_SELECT_COLS)
      .single();
    if (error) throw error;

    return {
      success: true,
      message: '感谢你的宝贵反馈，已成功提交！',
      feedback: mapDbFeedback(row as unknown as Record<string, unknown>),
    };
  },

  getMyFeedbacks: async () => {
    const user = await requireAuthUser();
    const { data, error } = await supabase
      .from('feedbacks')
      .select(FEEDBACK_SELECT_COLS)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return {
      success: true,
      feedbacks: (data || []).map((r) => mapDbFeedback(r as unknown as Record<string, unknown>)),
    };
  },

  adminGetFeedbacks: async (params?: {
    status?: string;
    type?: string;
    page?: number;
    limit?: number;
  }) => {
    await requireAuthUser();
    const page = Math.max(1, params?.page || 1);
    const limit = Math.max(1, params?.limit || 15);
    let query = supabase
      .from('feedbacks')
      .select(FEEDBACK_SELECT_COLS, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (params?.status) query = query.eq('status', params.status);
    if (params?.type) query = query.eq('type', params.type);

    const { data, count, error } = await query;
    if (error) throw error;

    const total = count || 0;
    return {
      success: true,
      feedbacks: (data || []).map((r) => mapDbFeedback(r as unknown as Record<string, unknown>)),
      pagination: {
        total,
        page,
        limit,
        pages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  adminUpdateFeedback: async (id: string, data: Partial<Feedback>) => {
    await requireAuthUser();
    const updates: Record<string, unknown> = {};
    if (data.status !== undefined) updates.status = data.status;
    if (data.adminNotes !== undefined) updates.admin_notes = data.adminNotes;

    const { data: row, error } = await supabase
      .from('feedbacks')
      .update(updates)
      .eq('id', id)
      .select(FEEDBACK_SELECT_COLS)
      .single();
    if (error) throw error;

    return {
      success: true,
      message: '反馈记录已更新',
      feedback: mapDbFeedback(row as unknown as Record<string, unknown>),
    };
  },

  adminDeleteFeedback: async (id: string) => {
    await requireAuthUser();
    const { error } = await supabase.from('feedbacks').delete().eq('id', id);
    if (error) throw error;
    return { success: true, message: '反馈已删除' };
  },
};
