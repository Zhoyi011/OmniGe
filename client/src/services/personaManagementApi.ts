// client/src/services/personaManagementApi.ts
// 角色管理（super_admin / owner 编辑与删除联动）及角色申诉审核 API（Supabase RPC，零 any）

import { getFastAuthUser, isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapDbPersona } from './mappers';
import type { Persona } from './api';
import type { SpeechStyleConfig } from '../types/ai';
import {
  stripSignatureFromAppealChanges,
  type PersonaAiOrigin,
  type PersonaCategory,
} from '../utils/personaManagementHelpers';
import { dispatchPersonaReviewFcmPush } from './fcmPushDispatch';

export interface ManagedPersonaUpdatePayload {
  name?: string;
  displayName?: string;
  description?: string;
  bio?: string;
  signature?: string;
  title?: string;
  avatar?: string;
  category?: PersonaCategory;
  aiOrigin?: PersonaAiOrigin;
  tags?: string[];
  isPublic?: boolean;
  speechStyleConfig?: SpeechStyleConfig;
  homepage?: Record<string, unknown>;
}

export interface PersonaDeleteCascadeResult {
  deletedPersonaId: string;
  deletedName: string;
  deletedLabel: string;
  instanceNumber: number | null;
  isNumbered: boolean;
  notifiedUsersCount: number;
  cleanedRoomCount: number;
  deletedMessagesCount: number;
  deletedMembersCount: number;
}

export interface PersonaAppealSnapshot {
  id?: string;
  user_id?: string | null;
  name?: string;
  display_name?: string;
  description?: string;
  bio?: string;
  signature?: string;
  title?: string;
  avatar_url?: string;
  category?: PersonaCategory;
  role_mode?: 'normal' | 'oc';
  ai_origin?: PersonaAiOrigin;
  instance_number?: number | null;
  same_name_number?: number | null;
  tags?: string[];
  speech_style_config?: SpeechStyleConfig;
  is_public?: boolean;
  status?: string;
}

export interface PersonaAppealRecord {
  id: string;
  personaId: string | null;
  personaSnapshot: PersonaAppealSnapshot;
  submitterUserId: string;
  reason: string;
  proposedChanges: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  reviewerUserId: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  createdAt: string;
  updatedAt: string;
  currentPersona?: Persona | null;
}

interface RawAppealRow {
  id: string;
  persona_id: string | null;
  persona_snapshot?: PersonaAppealSnapshot | null;
  submitter_user_id: string;
  reason: string;
  proposed_changes?: Record<string, unknown> | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewer_user_id: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
  personas?: Record<string, unknown> | null;
}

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

function mapAppealRow(row: RawAppealRow): PersonaAppealRecord {
  return {
    id: String(row.id),
    personaId: row.persona_id ? String(row.persona_id) : null,
    personaSnapshot: row.persona_snapshot || {},
    submitterUserId: String(row.submitter_user_id),
    reason: String(row.reason || ''),
    proposedChanges: row.proposed_changes || {},
    status: row.status,
    reviewerUserId: row.reviewer_user_id ? String(row.reviewer_user_id) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewNote: String(row.review_note || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    currentPersona:
      row.personas && typeof row.personas === 'object' ? mapDbPersona(row.personas) : null,
  };
}

export const personaManagementApi = {
  /** super_admin / owner 或角色拥有者全字段编辑（严格经服务端 RPC 校验权限） */
  updatePersonaManaged: async (
    personaId: string,
    payload: ManagedPersonaUpdatePayload
  ): Promise<Persona> => {
    await requireAuthUser();
    const rpcUpdates: Record<string, unknown> = {};
    if (payload.name !== undefined) rpcUpdates.name = payload.name;
    if (payload.displayName !== undefined) rpcUpdates.display_name = payload.displayName;
    if (payload.description !== undefined) rpcUpdates.description = payload.description;
    if (payload.bio !== undefined) rpcUpdates.bio = payload.bio;
    if (payload.signature !== undefined) rpcUpdates.signature = payload.signature;
    if (payload.title !== undefined) rpcUpdates.title = payload.title;
    if (payload.avatar !== undefined) rpcUpdates.avatar_url = payload.avatar;
    if (payload.category !== undefined) rpcUpdates.category = payload.category;
    if (payload.aiOrigin !== undefined) rpcUpdates.ai_origin = payload.aiOrigin;
    if (payload.tags !== undefined) rpcUpdates.tags = payload.tags;
    if (payload.isPublic !== undefined) rpcUpdates.is_public = payload.isPublic;
    if (payload.speechStyleConfig !== undefined) {
      rpcUpdates.speech_style_config = payload.speechStyleConfig;
    }
    if (payload.homepage !== undefined) rpcUpdates.homepage = payload.homepage;

    const { data, error } = await supabase.rpc('rpc_update_persona_managed', {
      p_persona_id: personaId,
      p_updates: rpcUpdates,
    });
    if (error) throw new Error(error.message || '保存角色信息失败');

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    return mapDbPersona(data as Record<string, unknown>);
  },

  /** 删除角色：触发编号制邮箱通知 + 群聊安全提示与痕迹彻底清理 */
  deletePersonaCascade: async (
    personaId: string,
    reason = ''
  ): Promise<PersonaDeleteCascadeResult> => {
    await requireAuthUser();
    const { data, error } = await supabase.rpc('rpc_delete_persona_cascade', {
      p_persona_id: personaId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(error.message || '删除角色失败');

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'notifications' } }));

    return data as PersonaDeleteCascadeResult;
  },

  /** 用户提交角色申诉（客户端 + 服务端双重剥离 signature 字段） */
  submitPersonaAppeal: async (
    personaId: string,
    reason: string,
    proposedChanges: Record<string, unknown>
  ): Promise<PersonaAppealRecord> => {
    await requireAuthUser();
    const cleanReason = reason.trim();
    if (!cleanReason) throw new Error('请填写申诉原因或描述错误说明');
    const safeChanges = stripSignatureFromAppealChanges(proposedChanges);

    const { data, error } = await supabase.rpc('rpc_submit_persona_appeal', {
      p_persona_id: personaId,
      p_reason: cleanReason,
      p_proposed_changes: safeChanges,
    });
    if (error) throw new Error(error.message || '提交角色申诉失败');

    return mapAppealRow(data as unknown as RawAppealRow);
  },

  /** 查询角色申诉单列表（供 super_admin / owner 审核台与提交人查看） */
  getPersonaAppeals: async (
    statusFilter: 'all' | 'pending' | 'approved' | 'rejected' = 'pending'
  ): Promise<PersonaAppealRecord[]> => {
    await requireAuthUser();
    let query = supabase
      .from('persona_appeals')
      .select(
        'id, persona_id, persona_snapshot, submitter_user_id, reason, proposed_changes, status, reviewer_user_id, reviewed_at, review_note, created_at, updated_at, personas:persona_id(*)'
      )
      .order('created_at', { ascending: false })
      .limit(120);

    if (statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message || '加载角色申诉列表失败');

    return ((data || []) as unknown as RawAppealRow[]).map(mapAppealRow);
  },

  /** 审核角色申诉（仅 super_admin / owner；同意时除个性签名外全部同步） */
  reviewPersonaAppeal: async (
    appealId: string,
    decision: 'approved' | 'rejected',
    reviewNote = ''
  ): Promise<{ appeal: PersonaAppealRecord; persona: Persona | null }> => {
    await requireAuthUser();
    const { data, error } = await supabase.rpc('rpc_review_persona_appeal', {
      p_appeal_id: appealId,
      p_decision: decision,
      p_review_note: reviewNote.trim(),
    });
    if (error) throw new Error(error.message || '审核角色申诉失败');

    const resObj = data as {
      appeal: RawAppealRow;
      persona: Record<string, unknown> | null;
    };

    const mappedAppeal = mapAppealRow(resObj.appeal);
    const mappedPersona = resObj.persona ? mapDbPersona(resObj.persona) : null;

    if (mappedAppeal.submitterUserId) {
      void dispatchPersonaReviewFcmPush({
        event: 'persona_appeal',
        targetUserId: mappedAppeal.submitterUserId,
        personaId: mappedPersona?._id || mappedAppeal.personaId,
        personaName:
          mappedPersona?.displayName ||
          mappedPersona?.name ||
          mappedAppeal.personaSnapshot?.display_name ||
          mappedAppeal.personaSnapshot?.name ||
          '角色',
        decision,
        comment: reviewNote.trim(),
        referenceId: mappedAppeal.id,
      });
    }

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'notifications' } }));

    return {
      appeal: mappedAppeal,
      persona: mappedPersona,
    };
  },
};
