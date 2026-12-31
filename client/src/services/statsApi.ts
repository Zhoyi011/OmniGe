// client/src/services/statsApi.ts
// 角色等级经验、每日各渠道计数、近期流水、每日签到与排行榜 Supabase 查询接口（单一真源：utils/expHelpers.ts）

import toast from 'react-hot-toast';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  DAILY_CHAT_EXP_LIMIT,
  DAILY_GIFT_EXP_LIMIT,
  DAILY_POST_EXP_LIMIT,
  DAILY_TOTAL_EXP_LIMIT,
  buildChatMessageEventKey,
  buildGiftEventKey,
  buildPostEventKey,
  createEmptyDailyExpState,
  expNeededForLevel,
  formatExpErrorMessage,
  getExpDateKey,
  isEligibleChatMessageForExp,
  isEligibleGiftForExp,
  normalizeLevelAndExp,
  type ExpSource,
  type PersonaDailyExpState,
  type PersonaExpLogItem,
  type PersonaExpSettlementResult,
} from '../utils/expHelpers';

export const PERSONA_EXP_UPDATED_EVENT = 'omnige:persona-exp-updated';

export interface UserStats extends PersonaDailyExpState {
  level: number;
  exp: number;
  totalExp: number;
  expNeeded: number;
  title: string;
  unlockedTitles: string[];
  dailyLimit: number;
  hasPersona: boolean;
  personaName?: string;
  avatar?: string;
  schemaMissing?: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  personaId: string;
  personaName: string;
  avatar: string;
  level: number;
  exp: number;
  totalExp: number;
  title: string;
}

function isMissingExpSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; message?: unknown };
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42P01' ||
    msg.includes('rpc_get_persona_exp_state') ||
    msg.includes('rpc_settle_persona_exp') ||
    msg.includes('rpc_claim_persona_checkin') ||
    msg.includes('rpc_get_persona_exp_logs') ||
    msg.includes('persona_daily_exp') ||
    msg.includes('persona_exp_logs')
  );
}

function emitPersonaExpUpdated(detail: Partial<PersonaExpSettlementResult> & { personaId: string }) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PERSONA_EXP_UPDATED_EVENT, { detail }));
}

function parseDailyExpFromRpc(
  raw: Record<string, unknown>,
  fallbackPersonaId: string
): PersonaDailyExpState {
  const personaId = String(raw.personaId || fallbackPersonaId);
  const statDate = typeof raw.statDate === 'string' && raw.statDate ? raw.statDate : getExpDateKey();
  const chatMessageCount = Math.max(0, Number(raw.chatMessageCount ?? 0));
  const chatExpGained = Math.max(0, Number(raw.chatExpGained ?? 0));
  const checkinExpGained = Math.max(0, Number(raw.checkinExpGained ?? 0));
  const postCount = Math.max(0, Number(raw.postCount ?? 0));
  const postExpGained = Math.max(0, Number(raw.postExpGained ?? 0));
  const giftCount = Math.max(0, Number(raw.giftCount ?? 0));
  const giftExpGained = Math.max(0, Number(raw.giftExpGained ?? 0));
  const otherExpGained = Math.max(
    0,
    Number(raw.otherExpGained ?? postExpGained + giftExpGained)
  );
  const chatMessagesUntilNextExp = Math.max(0, Number(raw.chatMessagesUntilNextExp ?? 5));
  return {
    personaId,
    statDate,
    chatMessageCount,
    chatMessagesUntilNextExp,
    chatExpGained,
    chatDailyLimit: Math.max(1, Number(raw.chatDailyLimit ?? DAILY_CHAT_EXP_LIMIT)),
    checkedIn: Boolean(raw.checkedIn),
    checkedInAt: typeof raw.checkedInAt === 'string' ? raw.checkedInAt : null,
    checkinExpGained,
    postCount,
    postExpGained,
    postDailyLimit: Math.max(1, Number(raw.postDailyLimit ?? DAILY_POST_EXP_LIMIT)),
    giftCount,
    giftExpGained,
    giftDailyLimit: Math.max(1, Number(raw.giftDailyLimit ?? DAILY_GIFT_EXP_LIMIT)),
    otherExpGained,
    dailyExpGained: Math.max(
      0,
      Number(raw.dailyExpGained ?? chatExpGained + checkinExpGained + otherExpGained)
    ),
    dailyTotalLimit: Math.max(1, Number(raw.dailyTotalLimit ?? DAILY_TOTAL_EXP_LIMIT)),
  };
}

function parseSettlementFromRpc(
  raw: Record<string, unknown>,
  fallbackPersonaId: string,
  fallbackSource: ExpSource
): PersonaExpSettlementResult {
  const daily = parseDailyExpFromRpc(raw, fallbackPersonaId);
  const progress = normalizeLevelAndExp(
    Number(raw.level ?? 1),
    Number(raw.exp ?? 0),
    typeof raw.title === 'string' ? raw.title : undefined
  );
  return {
    ...daily,
    level: progress.level,
    exp: progress.exp,
    expNeeded: Number(raw.expNeeded ?? progress.expNeeded),
    totalExp: Number(raw.totalExp ?? progress.totalExp),
    title: typeof raw.title === 'string' && raw.title ? raw.title : progress.title,
    expDelta: Math.max(0, Number(raw.expDelta ?? 0)),
    levelBefore: Math.max(1, Number(raw.levelBefore ?? progress.level)),
    leveledUp: Boolean(raw.leveledUp),
    duplicate: Boolean(raw.duplicate),
    alreadyCheckedIn: Boolean(raw.alreadyCheckedIn),
    capReached: Boolean(raw.capReached),
    source: (typeof raw.source === 'string' ? raw.source : fallbackSource) as ExpSource,
    reason: typeof raw.reason === 'string'
      ? (raw.reason as PersonaExpSettlementResult['reason'])
      : undefined,
  };
}

function parseExpLogRow(raw: Record<string, unknown>): PersonaExpLogItem {
  return {
    id: String(raw.id || ''),
    personaId: String(raw.personaId ?? raw.persona_id ?? ''),
    statDate: String(raw.statDate ?? raw.stat_date ?? ''),
    source: String(raw.source || 'chat_group') as ExpSource,
    eventKey: String(raw.eventKey ?? raw.event_key ?? ''),
    expDelta: Math.max(0, Number(raw.expDelta ?? raw.exp_delta ?? 0)),
    levelBefore: Math.max(1, Number(raw.levelBefore ?? raw.level_before ?? 1)),
    levelAfter: Math.max(1, Number(raw.levelAfter ?? raw.level_after ?? 1)),
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    meta:
      raw.meta && typeof raw.meta === 'object'
        ? (raw.meta as Record<string, unknown>)
        : undefined,
  };
}

function buildStatsFromPersonaRow(
  row?: Record<string, unknown> | null,
  dailyOverride?: Partial<PersonaDailyExpState>,
  schemaMissing = false
): UserStats {
  if (!row) {
    const emptyDaily = createEmptyDailyExpState('');
    return {
      ...emptyDaily,
      level: 1,
      exp: 0,
      totalExp: 0,
      expNeeded: expNeededForLevel(1),
      title: '初入星海',
      unlockedTitles: ['初入星海'],
      dailyLimit: DAILY_TOTAL_EXP_LIMIT,
      hasPersona: false,
      schemaMissing,
    };
  }
  const personaId = String(row.id);
  const progress = normalizeLevelAndExp(
    Number(row.level ?? 1),
    Number(row.exp ?? 0),
    typeof row.title === 'string' ? row.title : undefined
  );
  const daily = {
    ...createEmptyDailyExpState(personaId),
    ...(dailyOverride || {}),
    personaId,
  };
  return {
    ...daily,
    level: progress.level,
    exp: progress.exp,
    totalExp: progress.totalExp,
    expNeeded: progress.expNeeded,
    title: progress.title,
    unlockedTitles: [progress.title],
    dailyLimit: daily.dailyTotalLimit || DAILY_TOTAL_EXP_LIMIT,
    hasPersona: true,
    personaId,
    personaName: String(row.display_name || row.name),
    avatar:
      typeof row.avatar_url === 'string' && row.avatar_url ? row.avatar_url : DEFAULT_AVATAR_URL,
    schemaMissing,
  };
}

const inFlightExpEventKeys = new Set<string>();
let warnedMissingSchema = false;

export const statsApi = {
  getMyStats: async (): Promise<UserStats> => {
    if (!isSupabaseConfigured) return buildStatsFromPersonaRow(null);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return buildStatsFromPersonaRow(null);

    const { data: profile } = await supabase
      .from('profiles')
      .select('active_persona_id')
      .eq('id', user.id)
      .maybeSingle();

    if (profile?.active_persona_id) {
      return statsApi.getPersonaStats(String(profile.active_persona_id));
    }

    const { data: firstRow } = await supabase
      .from('personas')
      .select('id, name, display_name, avatar_url, level, exp, title')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!firstRow) return buildStatsFromPersonaRow(null);
    return statsApi.getPersonaStats(String(firstRow.id));
  },

  getPersonaStats: async (personaId: string): Promise<UserStats & { personaId: string }> => {
    if (!isSupabaseConfigured || !personaId) {
      return { ...buildStatsFromPersonaRow(null), personaId };
    }

    const [{ data: personaRow }, rpcRes] = await Promise.all([
      supabase
        .from('personas')
        .select('id, name, display_name, avatar_url, level, exp, title')
        .eq('id', personaId)
        .maybeSingle(),
      supabase.rpc('rpc_get_persona_exp_state', { p_persona_id: personaId }),
    ]);

    if (rpcRes.error) {
      const missing = isMissingExpSchemaError(rpcRes.error);
      return {
        ...buildStatsFromPersonaRow(personaRow as Record<string, unknown> | null, undefined, missing),
        personaId,
      };
    }

    const raw = (rpcRes.data || {}) as Record<string, unknown>;
    const daily = parseDailyExpFromRpc(raw, personaId);
    const mergedRow = personaRow
      ? {
          ...(personaRow as Record<string, unknown>),
          level: raw.level ?? (personaRow as Record<string, unknown>).level,
          exp: raw.exp ?? (personaRow as Record<string, unknown>).exp,
          title: raw.title ?? (personaRow as Record<string, unknown>).title,
        }
      : null;

    return {
      ...buildStatsFromPersonaRow(mergedRow, daily, false),
      personaId,
    };
  },

  /**
   * 拉取指定角色的近期有效经验流水（仅限角色归属账号本人查询）
   */
  getPersonaExpLogs: async (
    personaId: string,
    limit = 15
  ): Promise<{ logs: PersonaExpLogItem[]; schemaMissing: boolean }> => {
    if (!isSupabaseConfigured || !personaId) {
      return { logs: [], schemaMissing: false };
    }
    const safeLimit = Math.max(1, Math.min(20, Math.floor(limit)));
    const { data, error } = await supabase.rpc('rpc_get_persona_exp_logs', {
      p_persona_id: personaId,
      p_limit: safeLimit,
    });

    if (!error) {
      const rawLogs = Array.isArray((data as { logs?: unknown } | null)?.logs)
        ? ((data as { logs: Record<string, unknown>[] }).logs)
        : [];
      return {
        logs: rawLogs.map(parseExpLogRow),
        schemaMissing: false,
      };
    }

    // 兼容已执行 20261241 尚未执行 20261242 的情况：直接受 RLS 保护读取 persona_exp_logs
    if (isMissingExpSchemaError(error)) {
      const tableRes = await supabase
        .from('persona_exp_logs')
        .select('id, persona_id, stat_date, source, event_key, exp_delta, level_before, level_after, meta, created_at')
        .eq('persona_id', personaId)
        .gt('exp_delta', 0)
        .order('created_at', { ascending: false })
        .limit(safeLimit);

      if (!tableRes.error) {
        return {
          logs: ((tableRes.data || []) as Record<string, unknown>[]).map(parseExpLogRow),
          schemaMissing: false,
        };
      }
      if (isMissingExpSchemaError(tableRes.error)) {
        return { logs: [], schemaMissing: true };
      }
      throw new Error(formatExpErrorMessage(tableRes.error, '获取经验记录失败'));
    }

    throw new Error(formatExpErrorMessage(error, '获取经验记录失败'));
  },

  /**
   * 统一经验结算入口（当前已启用：chat_group / chat_dm / daily_checkin / post / gift；
   * voice_room / music_pavilion 暂保持预留关闭）
   */
  settlePersonaExp: async (params: {
    personaId: string;
    source: ExpSource;
    eventKey: string;
    meta?: Record<string, unknown>;
    silentToast?: boolean;
  }): Promise<PersonaExpSettlementResult | null> => {
    if (!isSupabaseConfigured || !params.personaId || !params.eventKey) return null;

    const localKey = `${params.personaId}:${params.source}:${params.eventKey}`;
    if (inFlightExpEventKeys.has(localKey)) return null;
    inFlightExpEventKeys.add(localKey);

    try {
      const { data, error } = await supabase.rpc('rpc_settle_persona_exp', {
        p_persona_id: params.personaId,
        p_source: params.source,
        p_event_key: params.eventKey,
        p_meta: params.meta || {},
      });

      if (error) {
        if (isMissingExpSchemaError(error)) {
          if (!warnedMissingSchema) {
            warnedMissingSchema = true;
            console.warn(
              '[statsApi] 经验系统数据库迁移尚未完整执行，暂跳过经验结算'
            );
          }
          return null;
        }
        throw error;
      }

      const result = parseSettlementFromRpc(
        (data || {}) as Record<string, unknown>,
        params.personaId,
        params.source
      );

      if (!result.duplicate) {
        emitPersonaExpUpdated(result);
        if (!params.silentToast && result.expDelta > 0) {
          if (result.leveledUp) {
            toast.success(
              `🎉 角色升至 Lv.${result.level} · 解锁「${result.title}」（+${result.expDelta} XP）`,
              { duration: 3600 }
            );
          } else if (params.source === 'chat_group' || params.source === 'chat_dm') {
            toast(
              `✨ 聊天经验 +${result.expDelta} XP（今日 ${result.chatExpGained}/${result.chatDailyLimit}）`,
              { duration: 2200 }
            );
          } else if (params.source === 'post') {
            toast.success(
              `✨ 发布动态经验 +${result.expDelta} XP（今日 ${result.postExpGained}/${result.postDailyLimit}）`,
              { duration: 2400 }
            );
          } else if (params.source === 'gift') {
            toast.success(
              `🎁 送礼互动经验 +${result.expDelta} XP（今日 ${result.giftExpGained}/${result.giftDailyLimit}）`,
              { duration: 2400 }
            );
          }
        }
      }

      return result;
    } finally {
      inFlightExpEventKeys.delete(localKey);
    }
  },

  /**
   * 聊天消息发送成功后异步触发（非阻塞，失败不影响消息主流程）
   */
  settleChatMessageExp: (params: {
    personaId?: string | null;
    messageId?: string | null;
    source: 'chat_group' | 'chat_dm';
    roomId?: string | null;
  }): void => {
    if (
      !isEligibleChatMessageForExp({
        personaId: params.personaId,
        messageId: params.messageId,
      })
    ) {
      return;
    }
    const personaId = String(params.personaId).trim();
    const messageId = String(params.messageId).trim();
    void statsApi
      .settlePersonaExp({
        personaId,
        source: params.source,
        eventKey: buildChatMessageEventKey(messageId),
        meta: params.roomId ? { roomId: params.roomId } : {},
      })
      .catch((err) => {
        console.warn('[statsApi.settleChatMessageExp] 经验结算失败（不阻断聊天）:', err);
      });
  },

  /**
   * 动态发布成功后异步触发（非阻塞，按 postId 幂等，每日上限 6 XP）
   */
  settlePostExp: (params: {
    personaId?: string | null;
    postId?: string | null;
  }): void => {
    const personaId = typeof params.personaId === 'string' ? params.personaId.trim() : '';
    const postId = typeof params.postId === 'string' ? params.postId.trim() : '';
    if (!personaId || !postId) return;
    void statsApi
      .settlePersonaExp({
        personaId,
        source: 'post',
        eventKey: buildPostEventKey(postId),
        meta: { postId },
      })
      .catch((err) => {
        console.warn('[statsApi.settlePostExp] 经验结算失败（不阻断动态发布）:', err);
      });
  },

  /**
   * 礼物送出成功后异步触发（非阻塞，排除 0 星钻及自赠当前角色，每日上限 4 XP）
   */
  settleGiftExp: (params: {
    senderPersonaId?: string | null;
    targetPersonaId?: string | null;
    giftRecordId?: string | null;
    diamondCost?: number;
  }): void => {
    if (!isEligibleGiftForExp(params)) {
      return;
    }
    const personaId = String(params.senderPersonaId).trim();
    const giftRecordId = String(params.giftRecordId).trim();
    void statsApi
      .settlePersonaExp({
        personaId,
        source: 'gift',
        eventKey: buildGiftEventKey(giftRecordId),
        meta: {
          giftRecordId,
          targetPersonaId: params.targetPersonaId || null,
          diamondCost: params.diamondCost ?? null,
        },
      })
      .catch((err) => {
        console.warn('[statsApi.settleGiftExp] 经验结算失败（不阻断送礼流程）:', err);
      });
  },

  /**
   * 角色每日签到（按角色独立领取，每日 +5 XP）
   */
  claimPersonaDailyCheckin: async (personaId: string): Promise<PersonaExpSettlementResult> => {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase 服务未配置，暂时无法签到');
    }
    if (!personaId) {
      throw new Error('请选择要签到的角色');
    }

    const { data, error } = await supabase.rpc('rpc_claim_persona_checkin', {
      p_persona_id: personaId,
    });

    if (error) {
      if (isMissingExpSchemaError(error)) {
        throw new Error('请先在 Supabase SQL Editor 执行数据库迁移脚本 20261241_persona_exp_level_system.sql 与 20261242_persona_exp_channels_and_logs.sql');
      }
      throw new Error(formatExpErrorMessage(error, '角色签到失败，请稍后重试'));
    }

    const result = parseSettlementFromRpc(
      (data || {}) as Record<string, unknown>,
      personaId,
      'daily_checkin'
    );
    emitPersonaExpUpdated(result);
    return result;
  },

  getLeaderboard: async (): Promise<{ leaderboard: LeaderboardEntry[] }> => {
    if (!isSupabaseConfigured) return { leaderboard: [] };
    const { data, error } = await supabase
      .from('personas')
      .select('id, name, display_name, avatar_url, level, exp, title')
      .eq('status', 'approved')
      .order('level', { ascending: false })
      .order('exp', { ascending: false })
      .limit(30);

    if (error) throw error;
    const leaderboard: LeaderboardEntry[] = (data || []).map((row, idx: number) => {
      const r = row as Record<string, unknown>;
      const progress = normalizeLevelAndExp(
        Number(r.level ?? 1),
        Number(r.exp ?? 0),
        typeof r.title === 'string' ? r.title : undefined
      );
      return {
        rank: idx + 1,
        personaId: String(r.id),
        personaName: String(r.display_name || r.name),
        avatar:
          typeof r.avatar_url === 'string' && r.avatar_url ? r.avatar_url : DEFAULT_AVATAR_URL,
        level: progress.level,
        exp: progress.exp,
        totalExp: progress.totalExp,
        title: progress.title,
      };
    });

    return { leaderboard };
  },
};
