// client/src/services/personaApi.ts
// 角色卡 (Persona) 与角色动态 (Posts) 的 Supabase 真实云端接口

import type { Persona, Post } from './api';
import type { SpeechStyleConfig } from '../types/ai';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { getFastAuthUser, isSupabaseConfigured, supabase } from '../lib/supabase';
import { invokeAiProxy } from '../utils/aiProxyClient';
import { mapDbPersona, mapDbPost } from './mappers';
import {
  buildDetailedAdminError,
  extractSupabaseErrorInfo,
} from '../utils/adminErrorHelpers';
import { recordClientLog } from './clientLogService';
import { dispatchPersonaReviewFcmPush } from './fcmPushDispatch';
import { statsApi } from './statsApi';

export type { Persona };

export interface PersonaRequestPayload {
  name: string;
  description: string;
  tags?: string[];
  avatar?: string;
  roleMode?: 'normal' | 'oc';
  category?: 'public' | 'original' | 'ai';
  aiOrigin?: 'public' | 'original';
  baseCharacterKey?: string;
  personality?: string;
  occupation?: string;
  speakingTone?: string;
  pacing?: string;
  replyStyle?: 'short' | 'medium' | 'detailed';
  exampleDialogue?: string;
  speechStyleConfig?: SpeechStyleConfig;
  isPublic?: boolean;
}

export interface PersonaSearchResponse {
  personas: Persona[];
  total: number;
  page: number;
  totalPages: number;
}

export interface PersonaReviewPayload {
  status: 'approved' | 'rejected';
  comment?: string;
}

export interface PersonaUpdateSettingsPayload {
  avatar?: string;
  signature?: string;
  displayName?: string;
  description?: string;
  tags?: string[];
  homepage?: Persona['homepage'] | Record<string, unknown>;
  speechStyleConfig?: SpeechStyleConfig;
  isPublic?: boolean;
}

export interface AddRelationshipPayload {
  targetPersonaId: string;
  type: 'friend' | 'couple' | 'soulmate' | 'master' | 'apprentice';
  cardId?: string;
}

export interface PersonaPostsResponse {
  posts: Post[];
  total: number;
  page: number;
  totalPages: number;
}

export interface AiFieldDraftRequest {
  field: 'background' | 'personality' | 'speechStyle';
  name: string;
  category: 'public' | 'original' | 'ai';
  aiOrigin?: 'public' | 'original';
  occupation?: string;
  background?: string;
  personality?: string;
  speechStyle?: SpeechStyleConfig;
}

export interface DuplicatePersonaMatch {
  key: string;
  name: string;
  avatar: string;
  category: 'public' | 'original' | 'ai';
  aiOrigin?: 'public' | 'original' | null;
  description: string;
  exactMatch: boolean;
  totalCount: number;
  approvedCount: number;
  pendingCount: number;
}

export interface DuplicatePersonaCheckResult {
  exists: boolean;
  exactExists: boolean;
  matches: DuplicatePersonaMatch[];
}

export interface UniqueCharacterDirectoryItem {
  key: string;
  id: string;
  name: string;
  category: 'public' | 'original' | 'ai';
  aiOrigin?: 'public' | 'original' | null;
  avatar: string;
  description: string;
  tags: string[];
  createdAt: string;
}

export interface AiPersonaReviewResult {
  completenessScore: number;
  completenessSummary: string;
  canonChecked: boolean;
  canonMatchSummary: string;
  complianceIssues: string[];
  recommendation: 'approve' | 'reject' | 'needs_revision';
  suggestedComment: string;
}

const PERSONA_SELECT = '*';
const ADMIN_PERSONA_SELECT_BASE =
  '*, profiles!personas_user_id_fkey(id, username, display_name, avatar_url)';
const ADMIN_PERSONA_SELECT_WITH_REVIEWER =
  '*, profiles!personas_user_id_fkey(id, username, display_name, avatar_url), reviewer:profiles!personas_reviewed_by_fkey(id, username, display_name, avatar_url)';

async function hydratePersonaReviewers(
  rows: Record<string, unknown>[]
): Promise<Record<string, unknown>[]> {
  const missingReviewerIds = Array.from(
    new Set(
      rows
        .filter((row) => row.reviewed_by && (!row.reviewer || typeof row.reviewer !== 'object'))
        .map((row) => String(row.reviewed_by))
    )
  );
  if (missingReviewerIds.length === 0) return rows;

  const { data: profilesData, error } = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .in('id', missingReviewerIds);

  if (error || !Array.isArray(profilesData)) {
    return rows;
  }

  const profileMap = new Map<string, Record<string, unknown>>();
  for (const prof of profilesData) {
    profileMap.set(String(prof.id), prof as Record<string, unknown>);
  }

  return rows.map((row) => {
    if (row.reviewed_by && !row.reviewer) {
      const matched = profileMap.get(String(row.reviewed_by));
      if (matched) {
        return { ...row, reviewer: matched };
      }
    }
    return row;
  });
}

async function getCurrentUserId(): Promise<string> {
  if (!isSupabaseConfigured) throw new Error('Supabase 未配置');
  const user = await getFastAuthUser();
  if (!user) throw new Error('请先登录后再进行操作');
  return user.id;
}

export function normalizeCharacterKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

export const personaApi = {
  getMyPersonas: async (signal?: AbortSignal): Promise<Persona[]> => {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    const userId = await getCurrentUserId();
    const { data, error } = await supabase
      .from('personas')
      .select(PERSONA_SELECT)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []).map((row) => mapDbPersona(row as Record<string, unknown>));
  },

  checkDuplicatePersonas: async (
    name: string,
    excludePersonaId?: string
  ): Promise<DuplicatePersonaCheckResult> => {
    const cleanName = name.trim();
    if (!cleanName) {
      return { exists: false, exactExists: false, matches: [] };
    }
    const targetKey = normalizeCharacterKey(cleanName);
    const safeLike = cleanName.replace(/[%_,()"'\\.]/g, '').trim();
    const safeKey = targetKey.replace(/[,()"'\\]/g, '').trim();

    const orFilters: string[] = [];
    if (safeKey) {
      orFilters.push(`base_character_key.eq.${safeKey}`);
    }
    if (safeLike) {
      orFilters.push(`name.ilike.%${safeLike}%`, `display_name.ilike.%${safeLike}%`);
    }
    if (orFilters.length === 0) {
      return { exists: false, exactExists: false, matches: [] };
    }

    let builder = supabase
      .from('personas')
      .select('id, name, display_name, base_character_key, category, ai_origin, avatar_url, description, status')
      .in('status', ['approved', 'pending'])
      .or(orFilters.join(','))
      .order('created_at', { ascending: true })
      .limit(120);

    if (excludePersonaId) {
      builder = builder.neq('id', excludePersonaId);
    }

    const { data, error } = await builder;
    if (error) throw error;

    const grouped = new Map<string, DuplicatePersonaMatch>();
    for (const row of data || []) {
      const r = row as Record<string, unknown>;
      const rawName = String(r.display_name || r.name || '').trim();
      if (!rawName) continue;
      const key = normalizeCharacterKey(String(r.base_character_key || rawName));
      const exactMatch = key === targetKey || normalizeCharacterKey(rawName) === targetKey;
      const rowCategory: 'public' | 'original' | 'ai' =
        r.category === 'original' || r.category === 'ai' || r.category === 'public'
          ? r.category
          : 'public';
      const rowAiOrigin: 'public' | 'original' | null =
        rowCategory === 'ai' ? (r.ai_origin === 'public' ? 'public' : 'original') : null;
      const isApproved = r.status === 'approved';
      const existing = grouped.get(key);
      if (existing) {
        existing.totalCount += 1;
        if (isApproved) existing.approvedCount += 1;
        else existing.pendingCount += 1;
        if (exactMatch) existing.exactMatch = true;
      } else {
        grouped.set(key, {
          key,
          name: rawName,
          avatar: String(r.avatar_url || DEFAULT_AVATAR_URL),
          category: rowCategory,
          aiOrigin: rowAiOrigin,
          description: String(r.description || ''),
          exactMatch,
          totalCount: 1,
          approvedCount: isApproved ? 1 : 0,
          pendingCount: isApproved ? 0 : 1,
        });
      }
    }

    const matches = Array.from(grouped.values()).sort((a, b) => {
      if (a.exactMatch !== b.exactMatch) return a.exactMatch ? -1 : 1;
      return b.approvedCount - a.approvedCount;
    });

    return {
      exists: matches.length > 0,
      exactExists: matches.some((m) => m.exactMatch),
      matches,
    };
  },

  getUniqueExistingCharacters: async (search = ''): Promise<UniqueCharacterDirectoryItem[]> => {
    const query = search.trim();
    let builder = supabase
      .from('personas')
      .select('id, name, display_name, base_character_key, category, ai_origin, avatar_url, description, tags, created_at')
      .eq('status', 'approved')
      .order('created_at', { ascending: true })
      .limit(500);

    if (query) {
      const safeLike = query.replace(/[%_,()"'\\.]/g, '').trim();
      if (safeLike) {
        builder = builder.or(
          `name.ilike.%${safeLike}%,display_name.ilike.%${safeLike}%,description.ilike.%${safeLike}%`
        );
      }
    }

    const { data, error } = await builder;
    if (error) throw error;

    // 多编号同角色仅计入并展示一次，不展示任何 #编号
    const deduped = new Map<string, UniqueCharacterDirectoryItem>();
    for (const row of data || []) {
      const r = row as Record<string, unknown>;
      const cleanName = String(r.display_name || r.name || '').trim();
      if (!cleanName) continue;
      const key = normalizeCharacterKey(String(r.base_character_key || cleanName));
      if (deduped.has(key)) continue;

      const rowCategory: 'public' | 'original' | 'ai' =
        r.category === 'original' || r.category === 'ai' || r.category === 'public'
          ? r.category
          : 'public';
      const rowAiOrigin: 'public' | 'original' | null =
        rowCategory === 'ai' ? (r.ai_origin === 'public' ? 'public' : 'original') : null;

      deduped.set(key, {
        key,
        id: String(r.id),
        name: cleanName,
        category: rowCategory,
        aiOrigin: rowAiOrigin,
        avatar: String(r.avatar_url || DEFAULT_AVATAR_URL),
        description: String(r.description || ''),
        tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
        createdAt: String(r.created_at || new Date().toISOString()),
      });
    }

    return Array.from(deduped.values()).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  },

  aiAssistReviewPersona: async (persona: Persona): Promise<AiPersonaReviewResult> => {
    await getCurrentUserId();
    const isOriginalType =
      persona.category === 'original' ||
      persona.roleMode === 'oc' ||
      (persona.category === 'ai' && persona.aiOrigin !== 'public');

    const cfg = persona.speechStyleConfig || {};
    const personaSummary = [
      `角色名称：${persona.displayName || persona.name}`,
      `角色类型：${
        persona.category === 'ai'
          ? persona.aiOrigin === 'public'
            ? '公开衍生 AI 角色'
            : '原创 AI 角色'
          : persona.category === 'original'
          ? '原创角色'
          : '普通公开角色'
      }`,
      cfg.occupation ? `职业/身份：${cfg.occupation}` : '',
      `背景设定：${persona.description || '（未填写）'}`,
      cfg.personality ? `性格特征：${cfg.personality}` : '性格特征：（未填写）',
      cfg.speakingTone ? `说话语气：${cfg.speakingTone}` : '',
      cfg.pacing ? `句式节奏：${cfg.pacing}` : '',
      cfg.sampleLine ? `口吻参考台词：${cfg.sampleLine}` : '',
      persona.tags?.length ? `标签：${persona.tags.join('、')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const systemPrompt = isOriginalType
      ? [
          '你是角色社区管理员的 AI 审核助手。当前送审的是「原创角色 / 原创 AI 角色」。',
          '审核原则：',
          '1. 严禁审核或否定“是否符合原作定位”，因为这是用户自主原创设定；canonChecked 必须为 false，canonMatchSummary 固定输出“原创角色不审核原作定位”。',
          '2. 重点评估设定信息是否足够完整（背景、性格、语气等是否自洽可读）、以及是否存在违法违规、色情暴力、人身攻击、广告引流等不合规内容。',
          '请严格输出合法 JSON 对象，字段如下：',
          '{ "completenessScore": 0到100整数, "completenessSummary": "设定完整度与可读性简评", "canonChecked": false, "canonMatchSummary": "原创角色不审核原作定位", "complianceIssues": ["若无问题传空数组"], "recommendation": "approve | needs_revision | reject", "suggestedComment": "给申请人的审核意见（30-80字）" }',
        ].join('\n')
      : [
          '你是角色社区管理员的 AI 审核助手。当前送审的是「普通角色 / 公开衍生 AI 角色」。',
          '审核原则：',
          '1. 检查角色设定信息是否完整（背景设定、性格、表达语气是否充分、无敷衍乱填）及内容是否健康合规；',
          '2. 检查该角色的背景描述、性格与语气是否符合该角色名称在常见原作/公众认知中的原有核心定位（若信息明显串台、严重 OOC 或名称与人设完全不符，请明确指出）；若为冷门或无法确定的角色，请如实说明无法核验原作细节，切勿臆测伪造。',
          '请严格输出合法 JSON 对象，字段如下：',
          '{ "completenessScore": 0到100整数, "completenessSummary": "设定完整度简评", "canonChecked": true, "canonMatchSummary": "原有定位契合度评估", "complianceIssues": ["若无问题传空数组"], "recommendation": "approve | needs_revision | reject", "suggestedComment": "给申请人的审核意见（30-80字）" }',
        ].join('\n');

    const { reply } = await invokeAiProxy({
      byokOnly: false,
      responseMimeType: 'application/json',
      systemPrompt,
      messages: [
        {
          role: 'user',
          content: `请审核以下待审角色资料：\n\n${personaSummary}`,
        },
      ],
      temperature: 0.25,
    });

    let parsed: Record<string, unknown> = {};
    try {
      const cleaned = reply.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      parsed = {
        completenessScore: 70,
        completenessSummary: reply.trim(),
        canonChecked: !isOriginalType,
        canonMatchSummary: isOriginalType ? '原创角色不审核原作定位' : 'AI 输出非标准 JSON，请结合原文复核',
        complianceIssues: [],
        recommendation: 'needs_revision',
        suggestedComment: reply.trim().slice(0, 120),
      };
    }

    const rawRec = parsed.recommendation;
    const recommendation: 'approve' | 'reject' | 'needs_revision' =
      rawRec === 'approve' || rawRec === 'reject' || rawRec === 'needs_revision'
        ? rawRec
        : 'needs_revision';

    const rawScore = Number(parsed.completenessScore);
    const completenessScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 70;

    return {
      completenessScore,
      completenessSummary:
        typeof parsed.completenessSummary === 'string' && parsed.completenessSummary.trim()
          ? parsed.completenessSummary.trim()
          : '已评估设定完整度',
      canonChecked: !isOriginalType,
      canonMatchSummary: isOriginalType
        ? '原创角色不审核原作定位'
        : typeof parsed.canonMatchSummary === 'string' && parsed.canonMatchSummary.trim()
        ? parsed.canonMatchSummary.trim()
        : '已对照公开角色常见定位核验',
      complianceIssues: Array.isArray(parsed.complianceIssues)
        ? parsed.complianceIssues.map((x) => String(x)).filter(Boolean)
        : [],
      recommendation,
      suggestedComment:
        typeof parsed.suggestedComment === 'string' && parsed.suggestedComment.trim()
          ? parsed.suggestedComment.trim()
          : '请管理员结合设定细节复核决定。',
    };
  },

  requestPersona: async (data: PersonaRequestPayload) => {
    const userId = await getCurrentUserId();
    const cleanName = data.name.trim();
    if (!cleanName) throw new Error('角色名称不能为空');

    const category: 'public' | 'original' | 'ai' =
      data.category || (data.roleMode === 'oc' ? 'original' : 'public');
    const roleMode: 'normal' | 'oc' =
      category === 'original' || data.roleMode === 'oc' ? 'oc' : 'normal';
    const aiOrigin: 'public' | 'original' | null =
      category === 'ai' ? (data.aiOrigin === 'public' ? 'public' : 'original') : null;
    const baseCharacterKey = normalizeCharacterKey(data.baseCharacterKey || cleanName);

    const speechStyleConfig: SpeechStyleConfig = {
      ...(data.speechStyleConfig || {}),
      ...(data.personality !== undefined ? { personality: data.personality.trim() } : {}),
      ...(data.occupation !== undefined ? { occupation: data.occupation.trim() } : {}),
      ...(data.speakingTone !== undefined ? { speakingTone: data.speakingTone.trim() } : {}),
      ...(data.pacing !== undefined ? { pacing: data.pacing.trim() } : {}),
      ...(data.replyStyle !== undefined ? { replyLength: data.replyStyle } : {}),
      ...(data.exampleDialogue !== undefined ? { sampleLine: data.exampleDialogue.trim() } : {}),
    };

    const friendCode = `OG-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    // 普通角色、原创角色与 AI 角色全部进入待审核队列
    const initialStatus = 'pending' as const;

    // 由数据库 BEFORE INSERT 触发器 trg_personas_assign_seq 原子分配 instance_number，
    // 原创角色与原创AI角色自动保持 instance_number = NULL
    const { data: inserted, error } = await supabase
      .from('personas')
      .insert({
        user_id: userId,
        name: cleanName,
        display_name: cleanName,
        description: data.description.trim(),
        avatar_url: data.avatar || DEFAULT_AVATAR_URL,
        role_mode: roleMode,
        category,
        ai_origin: aiOrigin,
        base_character_key: baseCharacterKey,
        speech_style_config: speechStyleConfig,
        is_public: data.isPublic !== false,
        status: initialStatus,
        tags: data.tags && data.tags.length > 0 ? data.tags : ['星海旅人'],
        friend_code: friendCode,
      })
      .select(PERSONA_SELECT)
      .single();

    if (error) throw error;

    let finalRow = inserted as Record<string, unknown>;

    // 若为 AI 角色，同步建立关联 ai_personas 记录，显式传入已分配的 instance_number 避免重复消耗序列
    if (category === 'ai') {
      const { data: aiInserted, error: aiErr } = await supabase
        .from('ai_personas')
        .insert({
          user_id: userId,
          name: cleanName,
          avatar_url: data.avatar || DEFAULT_AVATAR_URL,
          description: data.description.trim(),
          personality: speechStyleConfig.personality || '',
          occupation: speechStyleConfig.occupation || '',
          speaking_tone: speechStyleConfig.speakingTone || '',
          reply_style: speechStyleConfig.replyLength || 'medium',
          example_dialogue: speechStyleConfig.sampleLine || '',
          ai_origin: aiOrigin || 'original',
          base_character_key: baseCharacterKey,
          instance_number: finalRow.instance_number ?? null,
          speech_style_config: speechStyleConfig,
          linked_persona_id: finalRow.id,
          is_default: false,
          is_public: data.isPublic !== false,
        })
        .select('id')
        .single();

      if (aiErr) {
        await supabase.from('personas').delete().eq('id', finalRow.id);
        throw aiErr;
      }

      const { data: updatedPersona } = await supabase
        .from('personas')
        .update({ linked_ai_persona_id: aiInserted.id })
        .eq('id', finalRow.id)
        .select(PERSONA_SELECT)
        .single();

      if (updatedPersona) {
        finalRow = updatedPersona as Record<string, unknown>;
      }
    }

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));

    return {
      message: '角色申请已提交，等待管理员审核',
      persona: mapDbPersona(finalRow),
    };
  },

  createRequest: async (data: PersonaRequestPayload) => personaApi.requestPersona(data),

  getPersonasForReview: async (
    statusFilter: 'pending' | 'approved' | 'rejected' | 'all' = 'pending'
  ): Promise<Persona[]> => {
    const buildQuery = (selectClause: string) => {
      let query = supabase
        .from('personas')
        .select(selectClause)
        .order(statusFilter === 'pending' ? 'created_at' : 'reviewed_at', {
          ascending: false,
          nullsFirst: false,
        })
        .order('created_at', { ascending: false })
        .limit(statusFilter === 'pending' ? 120 : 80);

      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      return query;
    };

    const { data, error } = await buildQuery(ADMIN_PERSONA_SELECT_WITH_REVIEWER);
    if (!error) {
      const hydrated = await hydratePersonaReviewers((data || []) as unknown as Record<string, unknown>[]);
      return hydrated.map((row) => mapDbPersona(row));
    }

    // 兼容尚未建立 personas_reviewed_by_fkey 外键约束的库：退回基础查询并批量补全审核人资料
    const fallback = await buildQuery(ADMIN_PERSONA_SELECT_BASE);
    if (fallback.error) {
      throw buildDetailedAdminError(fallback.error, '加载角色审核列表失败');
    }
    const hydrated = await hydratePersonaReviewers(
      (fallback.data || []) as unknown as Record<string, unknown>[]
    );
    return hydrated.map((row) => mapDbPersona(row));
  },

  getPending: async (signal?: AbortSignal): Promise<Persona[]> => {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    return personaApi.getPersonasForReview('pending');
  },

  reviewPersona: async (id: string, status: 'approved' | 'rejected', comment?: string) => {
    const reviewerId = await getCurrentUserId();
    const cleanComment = (comment || '').trim();
    let updatedData: Record<string, unknown> | null = null;

    // 1. 优先通过原子 RPC 写入 reviewed_by / reviewed_at / review_comment
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_review_persona_application', {
      p_persona_id: id,
      p_status: status,
      p_comment: cleanComment,
    });

    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const resObj = rpcRes as Record<string, unknown>;
      if (resObj.persona && typeof resObj.persona === 'object') {
        updatedData = {
          ...(resObj.persona as Record<string, unknown>),
          reviewer: resObj.reviewer && typeof resObj.reviewer === 'object' ? resObj.reviewer : null,
        };
      }
    } else {
      const rpcInfo = rpcErr ? extractSupabaseErrorInfo(rpcErr, '') : null;
      const rpcMissing =
        rpcInfo &&
        (rpcInfo.code === 'PGRST202' ||
          rpcInfo.code === '42883' ||
          rpcInfo.message.toLowerCase().includes('could not find the function') ||
          rpcInfo.message.toLowerCase().includes('does not exist'));

      if (rpcErr && !rpcMissing) {
        console.error('[personaApi.reviewPersona] rpc failed:', rpcInfo);
        recordClientLog({
          level: 'error',
          module: 'personaApi.reviewPersona',
          message: rpcInfo?.debugSummary || '审核角色申请失败',
          meta: { personaId: id, status, code: rpcInfo?.code },
        });
        throw buildDetailedAdminError(rpcErr, '审核提交失败');
      }

      // 2. 兼容尚未执行 20261234 迁移的库：直连 UPDATE（包含 reviewed_by & reviewed_at）
      const fullPayload = {
        status,
        review_comment: cleanComment,
        reviewed_by: reviewerId,
        reviewed_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('personas')
        .update(fullPayload)
        .eq('id', id)
        .select(ADMIN_PERSONA_SELECT_BASE)
        .single();

      if (error) {
        const updateInfo = extractSupabaseErrorInfo(error, '审核提交失败');
        console.warn('[personaApi.reviewPersona] full update failed, checking schema:', updateInfo);
        const msgLower = updateInfo.message.toLowerCase();
        const isMissingCol =
          updateInfo.code === 'PGRST204' ||
          updateInfo.code === '42703' ||
          msgLower.includes('reviewed_by') ||
          msgLower.includes('reviewed_at') ||
          msgLower.includes('review_comment');

        if (!isMissingCol) {
          throw buildDetailedAdminError(error, '审核提交失败');
        }

        const fallback = await supabase
          .from('personas')
          .update({ status })
          .eq('id', id)
          .select(ADMIN_PERSONA_SELECT_BASE)
          .single();
        if (fallback.error) {
          throw buildDetailedAdminError(fallback.error, '审核提交失败');
        }
        updatedData = fallback.data as unknown as Record<string, unknown>;
      } else {
        updatedData = data as unknown as Record<string, unknown>;
      }
    }

    if (!updatedData) {
      throw new Error('审核提交失败：未返回更新后的角色记录');
    }

    const [hydratedRow] = await hydratePersonaReviewers([updatedData]);
    const mapped = mapDbPersona(hydratedRow || updatedData);

    // 若拒绝 AI 角色，将其关联 ai_personas 设为不公开
    if (status === 'rejected' && mapped.linkedAiPersonaId) {
      try {
        await supabase
          .from('ai_personas')
          .update({ is_public: false })
          .eq('id', mapped.linkedAiPersonaId);
      } catch {
        // ignore secondary sync failure
      }
    }

    // 尝试发送审核结果通知与 FCM 推送给创建人
    if (mapped.userId) {
      try {
        const personaLabel = mapped.displayName || mapped.name || '角色';
        const noticeTitle = status === 'approved' ? '角色审核已通过' : '角色审核未通过';
        const noticeText =
          status === 'approved'
            ? `你提交的角色「${personaLabel}」已通过审核，现可切换出场。${cleanComment ? ` 审核备注：${cleanComment}` : ''}`
            : `你提交的角色「${personaLabel}」暂未通过审核。${cleanComment ? ` 原因：${cleanComment}` : ''}`;
        await supabase.from('notifications').insert({
          user_id: mapped.userId,
          type: status === 'approved' ? 'persona_approved' : 'persona_rejected',
          title: noticeTitle,
          message: noticeText,
          content: noticeText,
          metadata: {
            personaId: mapped._id,
            personaName: personaLabel,
            status,
            comment: cleanComment || undefined,
          },
        });
      } catch {
        // ignore notification failure
      }
      void dispatchPersonaReviewFcmPush({
        event: status === 'approved' ? 'persona_approved' : 'persona_rejected',
        targetUserId: mapped.userId,
        personaId: mapped._id,
        personaName: mapped.displayName || mapped.name,
        comment: cleanComment,
        referenceId: `${mapped._id}-${status}`,
      });
    }

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));

    return {
      message: status === 'approved' ? '角色已审核通过' : '已驳回角色申请',
      persona: mapped,
    };
  },

  searchPersonas: async (
    q: string,
    page = 1,
    limit = 20,
    _signal?: AbortSignal,
    options?: { category?: 'public' | 'original' | 'ai' | 'all' }
  ): Promise<PersonaSearchResponse> => {
    const queryText = (q || '').trim();
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const categoryFilter = options?.category ?? 'public';

    let builder = supabase
      .from('personas')
      .select(PERSONA_SELECT, { count: 'exact' })
      .eq('status', 'approved')
      .eq('is_public', true)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (categoryFilter !== 'all') {
      builder = builder.eq('category', categoryFilter);
    }

    if (queryText) {
      builder = builder.or(
        `name.ilike.%${queryText}%,display_name.ilike.%${queryText}%,description.ilike.%${queryText}%,friend_code.ilike.%${queryText}%`
      );
    }

    const { data, count, error } = await builder;
    if (error) throw error;

    const total = count || 0;
    return {
      personas: (data || []).map((row) => mapDbPersona(row as Record<string, unknown>)),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  },

  getPersonaDetail: async (personaId: string, signal?: AbortSignal): Promise<Persona> => {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    const { data, error } = await supabase
      .from('personas')
      .select(PERSONA_SELECT)
      .eq('id', personaId)
      .single();

    if (error) throw error;
    return mapDbPersona(data as Record<string, unknown>);
  },

  addGuardian: async (personaId: string, amount: number) => {
    if (amount <= 0) throw new Error('守护数值必须大于 0');
    const detail = await personaApi.getPersonaDetail(personaId);
    const nextAmount = (detail.totalGuardianAmount || 0) + amount;
    const { error } = await supabase
      .from('personas')
      .update({ guardian_value: nextAmount })
      .eq('id', personaId);
    if (error) throw error;
    return {
      message: '守护值已更新',
      totalGuardianAmount: nextAmount,
    };
  },

  addPost: async (personaId: string, content: string, images?: string[]) => {
    const userId = await getCurrentUserId();
    const { data: inserted, error } = await supabase
      .from('posts')
      .insert({
        user_id: userId,
        persona_id: personaId,
        content: content.trim(),
        images: images || [],
      })
      .select('id')
      .single();
    if (error) throw error;

    if (inserted?.id) {
      statsApi.settlePostExp({
        personaId,
        postId: String(inserted.id),
      });
    }

    const res = await personaApi.getPosts(personaId, 1);
    return {
      message: '动态发布成功 ✨',
      posts: res.posts,
    };
  },

  getPosts: async (
    personaId: string,
    page = 1,
    limit = 20
  ): Promise<PersonaPostsResponse> => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, count, error } = await supabase
      .from('posts')
      .select(
        '*, personas(id, name, display_name, avatar_url, equipped), post_likes(user_id)',
        { count: 'exact' }
      )
      .eq('persona_id', personaId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) throw error;
    const total = count || 0;
    return {
      posts: (data || []).map((row) => mapDbPost(row as Record<string, unknown>, user?.id)),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  },

  likePost: async (_personaId: string, postId?: string) => {
    const targetPostId = postId || _personaId;
    const { data, error } = await supabase.rpc('rpc_toggle_post_like', {
      p_post_id: targetPostId,
    });
    if (error) throw error;
    return {
      message: data?.isLiked ? '点赞成功' : '已取消点赞',
      isLiked: Boolean(data?.isLiked),
      likeCount: Number(data?.likesCount ?? 0),
    };
  },

  updateSettings: async (personaId: string, data: PersonaUpdateSettingsPayload) => {
    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (data.avatar !== undefined) updates.avatar_url = data.avatar;
    if (data.signature !== undefined) updates.signature = data.signature;
    if (data.displayName !== undefined) updates.display_name = data.displayName;
    if (data.description !== undefined) updates.description = data.description;
    if (data.tags !== undefined) updates.tags = data.tags;
    if (data.homepage !== undefined) updates.homepage = data.homepage;
    if (data.speechStyleConfig !== undefined) updates.speech_style_config = data.speechStyleConfig;
    if (data.isPublic !== undefined) updates.is_public = data.isPublic;

    const { data: updated, error } = await supabase
      .from('personas')
      .update(updates)
      .eq('id', personaId)
      .select(PERSONA_SELECT)
      .single();

    if (error) throw error;

    // 若绑定了 ai_personas 记录，同步更新其配置
    const updatedRow = updated as Record<string, unknown>;
    const linkedAiId =
      typeof updatedRow?.linked_ai_persona_id === 'string' && updatedRow.linked_ai_persona_id
        ? updatedRow.linked_ai_persona_id
        : null;
    if (linkedAiId) {
      const aiUpdates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (data.avatar !== undefined) aiUpdates.avatar_url = data.avatar;
      if (data.displayName !== undefined) aiUpdates.name = data.displayName;
      if (data.description !== undefined) aiUpdates.description = data.description;
      if (data.isPublic !== undefined) aiUpdates.is_public = data.isPublic;
      if (data.speechStyleConfig !== undefined) {
        aiUpdates.speech_style_config = data.speechStyleConfig;
        if (data.speechStyleConfig.personality !== undefined) {
          aiUpdates.personality = data.speechStyleConfig.personality;
        }
        if (data.speechStyleConfig.occupation !== undefined) {
          aiUpdates.occupation = data.speechStyleConfig.occupation;
        }
        if (data.speechStyleConfig.speakingTone !== undefined) {
          aiUpdates.speaking_tone = data.speechStyleConfig.speakingTone;
        }
        if (data.speechStyleConfig.replyLength !== undefined) {
          aiUpdates.reply_style = data.speechStyleConfig.replyLength;
        }
        if (data.speechStyleConfig.sampleLine !== undefined) {
          aiUpdates.example_dialogue = data.speechStyleConfig.sampleLine;
        }
      }
      await supabase.from('ai_personas').update(aiUpdates).eq('id', linkedAiId);
    }

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    return {
      success: true,
      message: '角色档案已保存至云端',
      persona: mapDbPersona(updatedRow),
    };
  },

  update: async (personaId: string, data: PersonaUpdateSettingsPayload) => {
    return personaApi.updateSettings(personaId, data);
  },

  generateAiFieldDraft: async (
    req: AiFieldDraftRequest
  ): Promise<{ text?: string; speechStyle?: SpeechStyleConfig }> => {
    await getCurrentUserId();

    const categoryDesc =
      req.category === 'ai'
        ? req.aiOrigin === 'public'
          ? '公开衍生 AI 角色'
          : '原创 AI 角色'
        : req.category === 'original'
        ? '原创角色'
        : '公开普通角色';

    const contextLines = [
      `角色名称：${req.name.trim() || '（待补充）'}`,
      `角色类型：${categoryDesc}`,
      req.occupation?.trim() ? `职业/身份：${req.occupation.trim()}` : '',
      req.background?.trim() ? `现有背景设定：${req.background.trim()}` : '',
      req.personality?.trim() ? `现有性格关键词：${req.personality.trim()}` : '',
      req.speechStyle?.speakingTone?.trim() ? `现有说话语气：${req.speechStyle.speakingTone.trim()}` : '',
      req.speechStyle?.pacing?.trim() ? `现有节奏习惯：${req.speechStyle.pacing.trim()}` : '',
      req.speechStyle?.sampleLine?.trim() ? `现有口吻参考：${req.speechStyle.sampleLine.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (req.field === 'background') {
      const systemPrompt =
        '你是角色设定文案编辑助手。请根据用户提供的当前角色名称、类型和已有片段，撰写出结构紧凑、富有画面感与可行剧情切入点的角色背景设定（120-260字）。若用户已有初稿，则在此基础上润色扩写；仅输出背景设定正文，禁止虚构或套用无关既有角色名或台词样例。';
      const { reply } = await invokeAiProxy({
        byokOnly: true,
        systemPrompt,
        messages: [
          {
            role: 'user',
            content: `${contextLines}\n\n请为该角色生成或润色「背景设定」正文：`,
          },
        ],
        temperature: 0.8,
      });
      return { text: reply.trim() };
    }

    if (req.field === 'personality') {
      const systemPrompt =
        '你是角色性格设计助手。请结合当前提供的角色名称、职业和背景信息，提炼出立体鲜明的性格特征描述（40-100字，可包含内在反差与处事原则）。若已有初稿则进一步精炼丰富；仅输出性格描述正文，不要输出解释前后缀或任何虚构示例名。';
      const { reply } = await invokeAiProxy({
        byokOnly: true,
        systemPrompt,
        messages: [
          {
            role: 'user',
            content: `${contextLines}\n\n请为该角色生成或润色「性格特征」描述：`,
          },
        ],
        temperature: 0.75,
      });
      return { text: reply.trim() };
    }

    // speechStyle: 返回 JSON 结构
    const systemPrompt = [
      '你是角色语言风格策划助手。请严格依据当前角色设定，为其梳理可落地的说话风格参数，并仅输出符合以下字段的 JSON 对象：',
      '{ "speakingTone": "语气风格与称呼习惯描述", "pacing": "断句节奏、用词与标点倾向描述", "replyLength": "short | medium | detailed", "sampleLine": "符合该角色本人性格的一句原创台词备注（不超过60字）" }',
      '要求：完全贴合用户提供的设定生成，不得输出 markdown 代码块之外的闲聊说明，也不得沿用无关模板角色。',
    ].join('\n');

    const { reply } = await invokeAiProxy({
      byokOnly: true,
      responseMimeType: 'application/json',
      systemPrompt,
      messages: [
        {
          role: 'user',
          content: `${contextLines}\n\n请输出该角色的说话风格 JSON 配置：`,
        },
      ],
      temperature: 0.75,
    });

    let parsed: Record<string, unknown> = {};
    try {
      const cleaned = reply.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      parsed = { speakingTone: reply.trim() };
    }

    const rawLength = parsed.replyLength;
    const replyLength: 'short' | 'medium' | 'detailed' =
      rawLength === 'short' || rawLength === 'detailed' || rawLength === 'medium'
        ? rawLength
        : req.speechStyle?.replyLength || 'medium';

    return {
      speechStyle: {
        ...req.speechStyle,
        speakingTone:
          typeof parsed.speakingTone === 'string' && parsed.speakingTone.trim()
            ? parsed.speakingTone.trim()
            : req.speechStyle?.speakingTone || '',
        pacing:
          typeof parsed.pacing === 'string' && parsed.pacing.trim()
            ? parsed.pacing.trim()
            : req.speechStyle?.pacing || '',
        replyLength,
        sampleLine:
          typeof parsed.sampleLine === 'string' && parsed.sampleLine.trim()
            ? parsed.sampleLine.trim()
            : req.speechStyle?.sampleLine || '',
      },
    };
  },

  addRelationship: async (personaId: string, payload: AddRelationshipPayload) => {
    const detail = await personaApi.getPersonaDetail(personaId);
    const target = await personaApi.getPersonaDetail(payload.targetPersonaId);
    const existing = Array.isArray(detail.relationships) ? detail.relationships : [];
    const nextRelationships = [
      ...existing.filter((r) => r.targetPersonaId?._id !== payload.targetPersonaId),
      {
        targetPersonaId: target,
        type: payload.type,
        cardId: payload.cardId,
        createdAt: new Date().toISOString(),
      },
    ];

    const { error } = await supabase
      .from('personas')
      .update({ relationships: nextRelationships })
      .eq('id', personaId);
    if (error) throw error;

    return {
      message: '羁绊关系已建立',
      relationships: nextRelationships,
    };
  },

  removeRelationship: async (personaId: string, targetPersonaId: string) => {
    const detail = await personaApi.getPersonaDetail(personaId);
    const existing = Array.isArray(detail.relationships) ? detail.relationships : [];
    const nextRelationships = existing.filter(
      (r) => r.targetPersonaId?._id !== targetPersonaId
    );
    const { error } = await supabase
      .from('personas')
      .update({ relationships: nextRelationships })
      .eq('id', personaId);
    if (error) throw error;

    return {
      message: '已解除羁绊关系',
      relationships: nextRelationships,
    };
  },

  adoptTemplate: async (templateId: string) => {
    const { data: rpcRow, error: rpcErr } = await supabase.rpc('rpc_adopt_public_persona', {
      p_template_id: templateId,
    });

    if (!rpcErr && rpcRow && typeof rpcRow === 'object') {
      const rowObj = rpcRow as Record<string, unknown>;
      let persona: Persona;
      try {
        persona = await personaApi.getPersonaDetail(String(rowObj.id));
      } catch {
        persona = mapDbPersona(rowObj);
      }
      window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
      return {
        message: '已领用公开角色模板 ✨',
        persona,
      };
    }

    if (rpcErr && !String(rpcErr.message || '').includes('does not exist')) {
      throw new Error(rpcErr.message || '领用公开角色模板失败');
    }

    const source = await personaApi.getPersonaDetail(templateId);
    if (source.category === 'original' || source.roleMode === 'oc') {
      throw new Error('原创角色不支持作为公开模板领用');
    }
    return personaApi.requestPersona({
      name: source.name,
      description: source.description,
      tags: source.tags,
      avatar: source.avatar,
      category: 'public',
      roleMode: 'normal',
      baseCharacterKey: source.baseCharacterKey || source.name,
      speechStyleConfig: source.speechStyleConfig,
      isPublic: true,
    });
  },

  onboardingAutoApprove: async (id: string) => {
    const userId = await getCurrentUserId();
    const { data, error } = await supabase
      .from('personas')
      .update({ status: 'approved' })
      .eq('id', id)
      .eq('user_id', userId)
      .neq('category', 'original')
      .select(PERSONA_SELECT)
      .single();
    if (error) throw error;
    await supabase.from('profiles').update({ onboarded: true, active_persona_id: id }).eq('id', userId);
    return {
      message: '初始角色已就绪',
      persona: mapDbPersona(data as Record<string, unknown>),
    };
  },
};
