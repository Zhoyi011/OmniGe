// client/src/utils/expHelpers.ts
// 角色经验值、等级、每日各渠道上限、签到结算与日志格式化单一真源（纯函数，与 SQL RPC 严格对齐）

export const DAILY_CHAT_EXP_LIMIT = 10;
export const CHAT_MESSAGES_PER_EXP = 5;
export const DAILY_CHECKIN_EXP = 5;
export const DAILY_POST_EXP = 2;
export const DAILY_POST_EXP_LIMIT = 6;
export const DAILY_GIFT_EXP = 2;
export const DAILY_GIFT_EXP_LIMIT = 4;
export const DAILY_TOTAL_EXP_LIMIT =
  DAILY_CHAT_EXP_LIMIT + DAILY_CHECKIN_EXP + DAILY_POST_EXP_LIMIT + DAILY_GIFT_EXP_LIMIT;
export const MAX_PERSONA_LEVEL = 100;
export const EXP_DAILY_TIMEZONE = 'Asia/Shanghai';

export type ExpSource =
  | 'chat_group'
  | 'chat_dm'
  | 'daily_checkin'
  | 'post'
  | 'voice_room'
  | 'music_pavilion'
  | 'gift';

export interface ExpSourceRule {
  source: ExpSource;
  labelKey: string;
  bucket: 'chat' | 'checkin' | 'post' | 'gift' | 'other';
  enabled: boolean;
  messagesPerExp: number;
  expPerGrant: number;
  dailyExpCap: number;
}

/**
 * 统一经验渠道配置表：
 * - chat_group / chat_dm：共享角色每日「聊天池」（每满 5 条有效消息 +1 XP，每日上限 10 XP）
 * - daily_checkin：角色每日签到（+5 XP，每日限领 1 次）
 * - post：角色发布动态（每条 +2 XP，每日上限 6 XP）
 * - gift：礼物互动（每次有效非己方送礼 +2 XP，每日上限 4 XP）
 * - voice_room / music_pavilion：暂缺乏低频防刷的完成态结算事件，继续保持预留关闭（0 XP）
 */
export const EXP_SOURCE_RULES: Record<ExpSource, ExpSourceRule> = {
  chat_group: {
    source: 'chat_group',
    labelKey: 'exp.sourceChatGroup',
    bucket: 'chat',
    enabled: true,
    messagesPerExp: CHAT_MESSAGES_PER_EXP,
    expPerGrant: 1,
    dailyExpCap: DAILY_CHAT_EXP_LIMIT,
  },
  chat_dm: {
    source: 'chat_dm',
    labelKey: 'exp.sourceChatDm',
    bucket: 'chat',
    enabled: true,
    messagesPerExp: CHAT_MESSAGES_PER_EXP,
    expPerGrant: 1,
    dailyExpCap: DAILY_CHAT_EXP_LIMIT,
  },
  daily_checkin: {
    source: 'daily_checkin',
    labelKey: 'exp.sourceCheckin',
    bucket: 'checkin',
    enabled: true,
    messagesPerExp: 1,
    expPerGrant: DAILY_CHECKIN_EXP,
    dailyExpCap: DAILY_CHECKIN_EXP,
  },
  post: {
    source: 'post',
    labelKey: 'exp.sourcePost',
    bucket: 'post',
    enabled: true,
    messagesPerExp: 1,
    expPerGrant: DAILY_POST_EXP,
    dailyExpCap: DAILY_POST_EXP_LIMIT,
  },
  gift: {
    source: 'gift',
    labelKey: 'exp.sourceGift',
    bucket: 'gift',
    enabled: true,
    messagesPerExp: 1,
    expPerGrant: DAILY_GIFT_EXP,
    dailyExpCap: DAILY_GIFT_EXP_LIMIT,
  },
  voice_room: {
    source: 'voice_room',
    labelKey: 'exp.sourceVoiceRoom',
    bucket: 'other',
    enabled: false,
    messagesPerExp: 1,
    expPerGrant: 0,
    dailyExpCap: 0,
  },
  music_pavilion: {
    source: 'music_pavilion',
    labelKey: 'exp.sourceMusicPavilion',
    bucket: 'other',
    enabled: false,
    messagesPerExp: 1,
    expPerGrant: 0,
    dailyExpCap: 0,
  },
};

export interface PersonaExpProgress {
  level: number;
  /** 当前等级内已积累的经验值 */
  exp: number;
  /** 当前等级升至下一级所需经验值 */
  expNeeded: number;
  /** 从 Lv.1 起的累计总经验值 */
  totalExp: number;
  /** 0 ~ 100 的百分比 */
  progressPercent: number;
  /** 格式化文本，例如 "25 / 50" */
  progressText: string;
  /** 根据等级匹配的默认称号 */
  title: string;
  isMaxLevel: boolean;
}

export interface PersonaDailyExpState {
  personaId: string;
  statDate: string;
  chatMessageCount: number;
  chatMessagesUntilNextExp: number;
  chatExpGained: number;
  chatDailyLimit: number;
  checkedIn: boolean;
  checkedInAt: string | null;
  checkinExpGained: number;
  postCount: number;
  postExpGained: number;
  postDailyLimit: number;
  giftCount: number;
  giftExpGained: number;
  giftDailyLimit: number;
  otherExpGained: number;
  dailyExpGained: number;
  dailyTotalLimit: number;
}

export interface PersonaExpSettlementResult extends PersonaDailyExpState {
  level: number;
  exp: number;
  expNeeded: number;
  totalExp: number;
  title: string;
  expDelta: number;
  levelBefore: number;
  leveledUp: boolean;
  duplicate: boolean;
  alreadyCheckedIn: boolean;
  capReached: boolean;
  source: ExpSource;
  reason?: 'ok' | 'duplicate' | 'already_checked_in' | 'daily_cap_reached' | 'counting' | 'source_disabled' | 'invalid_input';
}

export interface PersonaExpLogItem {
  id: string;
  personaId: string;
  statDate: string;
  source: ExpSource;
  eventKey: string;
  expDelta: number;
  levelBefore: number;
  levelAfter: number;
  createdAt: string;
  meta?: Record<string, unknown>;
}

const DEFAULT_TITLE_TIERS: ReadonlyArray<{ minLevel: number; title: string }> = [
  { minLevel: 50, title: '万物领航' },
  { minLevel: 40, title: '星海引路' },
  { minLevel: 30, title: '灯塔守望' },
  { minLevel: 20, title: '万象拾光' },
  { minLevel: 10, title: '星潮行者' },
  { minLevel: 5, title: '海风旅人' },
  { minLevel: 1, title: '初入星海' },
];

const DEFAULT_TITLE_SET = new Set<string>([
  ...DEFAULT_TITLE_TIERS.map((t) => t.title),
  '🌱 初入万物',
  '初入万物',
  '',
]);

/**
 * 统一等级升级所需经验公式（与 Desktop/Tablet/Mobile 既有进度条及 SQL fn_exp_needed_for_level 完全一致）：
 * Lv.1 -> 50, Lv.2 -> 75, Lv.3 -> 100, Lv.4 -> 125 ...
 */
export function expNeededForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.min(MAX_PERSONA_LEVEL, Math.floor(Number(level) || 1)));
  return 50 + (safeLevel - 1) * 25;
}

/**
 * 计算指定等级从 Lv.1 累计至该等级 0 经验的总经验值
 */
export function cumulativeExpBeforeLevel(level: number): number {
  const safeLevel = Math.max(1, Math.min(MAX_PERSONA_LEVEL, Math.floor(Number(level) || 1)));
  let total = 0;
  for (let lv = 1; lv < safeLevel; lv += 1) {
    total += expNeededForLevel(lv);
  }
  return total;
}

/**
 * 解析等级对应的称号；若角色已拥有自定义非系统默认称号，则予以保留
 */
export function resolvePersonaLevelTitle(level: number, currentTitle?: string | null): string {
  const trimmed = typeof currentTitle === 'string' ? currentTitle.trim() : '';
  if (trimmed && !DEFAULT_TITLE_SET.has(trimmed)) {
    return trimmed;
  }
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  for (const tier of DEFAULT_TITLE_TIERS) {
    if (safeLevel >= tier.minLevel) {
      return tier.title;
    }
  }
  return '初入星海';
}

/**
 * 归一化角色等级与当前级经验（自动处理溢出升级、负数、NaN 与满级封顶）
 */
export function normalizeLevelAndExp(
  rawLevel?: number | null,
  rawExp?: number | null,
  rawTitle?: string | null
): PersonaExpProgress {
  let level = Math.max(1, Math.min(MAX_PERSONA_LEVEL, Math.floor(Number(rawLevel) || 1)));
  let exp = Math.max(0, Math.floor(Number(rawExp) || 0));

  while (level < MAX_PERSONA_LEVEL) {
    const needed = expNeededForLevel(level);
    if (exp < needed) break;
    exp -= needed;
    level += 1;
  }

  const isMaxLevel = level >= MAX_PERSONA_LEVEL;
  const expNeeded = expNeededForLevel(level);
  if (isMaxLevel) {
    exp = Math.min(exp, expNeeded);
  }

  const totalExp = cumulativeExpBeforeLevel(level) + exp;
  const progressPercent = isMaxLevel
    ? 100
    : Math.max(0, Math.min(100, expNeeded > 0 ? (exp / expNeeded) * 100 : 0));

  return {
    level,
    exp,
    expNeeded,
    totalExp,
    progressPercent,
    progressText: isMaxLevel ? 'MAX' : `${exp} / ${expNeeded}`,
    title: resolvePersonaLevelTitle(level, rawTitle),
    isMaxLevel,
  };
}

/**
 * 从任意角色对象提取统一的经验进度数据（供侧边栏、主页、角色卡与详情页复用）
 */
export function getPersonaExpProgress(
  persona?: { level?: number | null; exp?: number | null; title?: string | null } | null
): PersonaExpProgress {
  return normalizeLevelAndExp(persona?.level ?? 1, persona?.exp ?? 0, persona?.title);
}

/**
 * 计算按 Asia/Shanghai 自然日的日期键 YYYY-MM-DD（与服务端 SQL 严格对齐）
 */
export function getExpDateKey(dateInput: Date | number | string = new Date()): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return getExpDateKey(new Date());
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: EXP_DAILY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * 计算距离下次获得 1 点聊天经验还需发送的消息数
 */
export function computeChatMessagesUntilNextExp(
  chatMessageCount: number,
  chatExpGained: number
): number {
  if (chatExpGained >= DAILY_CHAT_EXP_LIMIT) return 0;
  const remainder = Math.max(0, Math.floor(chatMessageCount)) % CHAT_MESSAGES_PER_EXP;
  return remainder === 0 ? CHAT_MESSAGES_PER_EXP : CHAT_MESSAGES_PER_EXP - remainder;
}

/**
 * 构建角色某日的空经验状态
 */
export function createEmptyDailyExpState(
  personaId: string,
  statDate: string = getExpDateKey()
): PersonaDailyExpState {
  return {
    personaId,
    statDate,
    chatMessageCount: 0,
    chatMessagesUntilNextExp: CHAT_MESSAGES_PER_EXP,
    chatExpGained: 0,
    chatDailyLimit: DAILY_CHAT_EXP_LIMIT,
    checkedIn: false,
    checkedInAt: null,
    checkinExpGained: 0,
    postCount: 0,
    postExpGained: 0,
    postDailyLimit: DAILY_POST_EXP_LIMIT,
    giftCount: 0,
    giftExpGained: 0,
    giftDailyLimit: DAILY_GIFT_EXP_LIMIT,
    otherExpGained: 0,
    dailyExpGained: 0,
    dailyTotalLimit: DAILY_TOTAL_EXP_LIMIT,
  };
}

/**
 * 若存储的每日状态已跨自然日，则自动重置为今日空状态
 */
export function ensureDailyExpDate(
  state: PersonaDailyExpState | null | undefined,
  personaId: string,
  todayKey: string = getExpDateKey()
): PersonaDailyExpState {
  if (!state || state.personaId !== personaId || state.statDate !== todayKey) {
    return createEmptyDailyExpState(personaId, todayKey);
  }
  const otherExpGained = Math.max(
    state.otherExpGained,
    state.postExpGained + state.giftExpGained
  );
  return {
    ...state,
    chatMessagesUntilNextExp: computeChatMessagesUntilNextExp(
      state.chatMessageCount,
      state.chatExpGained
    ),
    chatDailyLimit: DAILY_CHAT_EXP_LIMIT,
    postDailyLimit: DAILY_POST_EXP_LIMIT,
    giftDailyLimit: DAILY_GIFT_EXP_LIMIT,
    otherExpGained,
    dailyTotalLimit: DAILY_TOTAL_EXP_LIMIT,
    dailyExpGained:
      state.chatExpGained +
      state.checkinExpGained +
      state.postExpGained +
      state.giftExpGained,
  };
}

/**
 * 判断某条聊天消息是否允许计入角色经验（过滤失败/临时/撤回/无角色消息）
 */
export function isEligibleChatMessageForExp(params: {
  personaId?: string | null;
  messageId?: string | null;
  isTemporary?: boolean;
  failed?: boolean;
  isRecalled?: boolean;
}): boolean {
  const pid = typeof params.personaId === 'string' ? params.personaId.trim() : '';
  const mid = typeof params.messageId === 'string' ? params.messageId.trim() : '';
  if (!pid || !mid) return false;
  if (mid.startsWith('temp:') || mid.startsWith('temp_') || mid.startsWith('optimistic:')) {
    return false;
  }
  if (params.isTemporary || params.failed || params.isRecalled) return false;
  return true;
}

/**
 * 判断礼物互动是否允许结算经验（排除无 ID、0 星钻免费礼物及自己送给自己当前角色）
 */
export function isEligibleGiftForExp(params: {
  senderPersonaId?: string | null;
  targetPersonaId?: string | null;
  giftRecordId?: string | null;
  diamondCost?: number;
}): boolean {
  const senderId = typeof params.senderPersonaId === 'string' ? params.senderPersonaId.trim() : '';
  const targetId = typeof params.targetPersonaId === 'string' ? params.targetPersonaId.trim() : '';
  const giftId = typeof params.giftRecordId === 'string' ? params.giftRecordId.trim() : '';
  if (!senderId || !giftId) return false;
  if (targetId && senderId === targetId) return false;
  if (params.diamondCost !== undefined && Number(params.diamondCost) <= 0) return false;
  return true;
}

export interface PureExpSettlementInput {
  personaId: string;
  level: number;
  exp: number;
  title?: string | null;
  daily: PersonaDailyExpState | null;
  processedEventKeys: Set<string>;
  source: ExpSource;
  eventKey: string;
  now?: Date;
}

/**
 * 纯函数版经验结算引擎（与数据库 RPC `rpc_settle_persona_exp` 逻辑 1:1 镜像，用于单测与本地降级兜底）
 */
export function settlePersonaExpPure(
  input: PureExpSettlementInput
): PersonaExpSettlementResult {
  const todayKey = getExpDateKey(input.now || new Date());
  const rule = EXP_SOURCE_RULES[input.source];
  const baseProgress = normalizeLevelAndExp(input.level, input.exp, input.title);
  const daily = ensureDailyExpDate(input.daily, input.personaId, todayKey);
  const cleanKey = (input.eventKey || '').trim();

  if (!input.personaId || !cleanKey || !rule) {
    return {
      ...daily,
      level: baseProgress.level,
      exp: baseProgress.exp,
      expNeeded: baseProgress.expNeeded,
      totalExp: baseProgress.totalExp,
      title: baseProgress.title,
      expDelta: 0,
      levelBefore: baseProgress.level,
      leveledUp: false,
      duplicate: false,
      alreadyCheckedIn: daily.checkedIn,
      capReached: false,
      source: input.source,
      reason: 'invalid_input',
    };
  }

  const dedupeToken = `${input.personaId}:${input.source}:${cleanKey}`;
  if (input.processedEventKeys.has(dedupeToken)) {
    const capReachedOnDup =
      (rule.bucket === 'chat' && daily.chatExpGained >= DAILY_CHAT_EXP_LIMIT) ||
      (rule.bucket === 'post' && daily.postExpGained >= DAILY_POST_EXP_LIMIT) ||
      (rule.bucket === 'gift' && daily.giftExpGained >= DAILY_GIFT_EXP_LIMIT);
    return {
      ...daily,
      level: baseProgress.level,
      exp: baseProgress.exp,
      expNeeded: baseProgress.expNeeded,
      totalExp: baseProgress.totalExp,
      title: baseProgress.title,
      expDelta: 0,
      levelBefore: baseProgress.level,
      leveledUp: false,
      duplicate: true,
      alreadyCheckedIn: daily.checkedIn,
      capReached: capReachedOnDup,
      source: input.source,
      reason: 'duplicate',
    };
  }

  if (!rule.enabled || rule.expPerGrant <= 0) {
    return {
      ...daily,
      level: baseProgress.level,
      exp: baseProgress.exp,
      expNeeded: baseProgress.expNeeded,
      totalExp: baseProgress.totalExp,
      title: baseProgress.title,
      expDelta: 0,
      levelBefore: baseProgress.level,
      leveledUp: false,
      duplicate: false,
      alreadyCheckedIn: daily.checkedIn,
      capReached: false,
      source: input.source,
      reason: 'source_disabled',
    };
  }

  let expDelta = 0;
  let nextDaily: PersonaDailyExpState = { ...daily };
  let reason: PersonaExpSettlementResult['reason'] = 'ok';
  let capReached = false;
  let alreadyCheckedIn = daily.checkedIn;

  if (rule.bucket === 'chat') {
    input.processedEventKeys.add(dedupeToken);
    nextDaily.chatMessageCount += 1;
    if (nextDaily.chatExpGained >= DAILY_CHAT_EXP_LIMIT) {
      capReached = true;
      reason = 'daily_cap_reached';
    } else if (nextDaily.chatMessageCount % rule.messagesPerExp === 0) {
      expDelta = Math.min(rule.expPerGrant, DAILY_CHAT_EXP_LIMIT - nextDaily.chatExpGained);
      nextDaily.chatExpGained += expDelta;
      capReached = nextDaily.chatExpGained >= DAILY_CHAT_EXP_LIMIT;
      reason = 'ok';
    } else {
      reason = 'counting';
    }
    nextDaily.chatMessagesUntilNextExp = computeChatMessagesUntilNextExp(
      nextDaily.chatMessageCount,
      nextDaily.chatExpGained
    );
  } else if (rule.bucket === 'checkin') {
    if (daily.checkedIn) {
      alreadyCheckedIn = true;
      reason = 'already_checked_in';
    } else {
      input.processedEventKeys.add(dedupeToken);
      expDelta = DAILY_CHECKIN_EXP;
      alreadyCheckedIn = true;
      nextDaily = {
        ...nextDaily,
        checkedIn: true,
        checkedInAt: (input.now || new Date()).toISOString(),
        checkinExpGained: DAILY_CHECKIN_EXP,
      };
      reason = 'ok';
    }
  } else if (rule.bucket === 'post') {
    input.processedEventKeys.add(dedupeToken);
    nextDaily.postCount += 1;
    if (nextDaily.postExpGained >= DAILY_POST_EXP_LIMIT) {
      capReached = true;
      reason = 'daily_cap_reached';
    } else {
      expDelta = Math.min(rule.expPerGrant, DAILY_POST_EXP_LIMIT - nextDaily.postExpGained);
      nextDaily.postExpGained += expDelta;
      capReached = nextDaily.postExpGained >= DAILY_POST_EXP_LIMIT;
      reason = 'ok';
    }
  } else if (rule.bucket === 'gift') {
    input.processedEventKeys.add(dedupeToken);
    nextDaily.giftCount += 1;
    if (nextDaily.giftExpGained >= DAILY_GIFT_EXP_LIMIT) {
      capReached = true;
      reason = 'daily_cap_reached';
    } else {
      expDelta = Math.min(rule.expPerGrant, DAILY_GIFT_EXP_LIMIT - nextDaily.giftExpGained);
      nextDaily.giftExpGained += expDelta;
      capReached = nextDaily.giftExpGained >= DAILY_GIFT_EXP_LIMIT;
      reason = 'ok';
    }
  }

  nextDaily.otherExpGained = nextDaily.postExpGained + nextDaily.giftExpGained;
  nextDaily.dailyExpGained =
    nextDaily.chatExpGained +
    nextDaily.checkinExpGained +
    nextDaily.postExpGained +
    nextDaily.giftExpGained;

  const afterProgress = normalizeLevelAndExp(
    baseProgress.level,
    baseProgress.exp + expDelta,
    baseProgress.title
  );

  return {
    ...nextDaily,
    level: afterProgress.level,
    exp: afterProgress.exp,
    expNeeded: afterProgress.expNeeded,
    totalExp: afterProgress.totalExp,
    title: afterProgress.title,
    expDelta,
    levelBefore: baseProgress.level,
    leveledUp: afterProgress.level > baseProgress.level,
    duplicate: false,
    alreadyCheckedIn,
    capReached,
    source: input.source,
    reason,
  };
}

export interface DailyChannelSummary {
  key: 'chat' | 'daily_checkin' | 'post' | 'gift';
  gained: number;
  limit: number;
  percent: number;
  completed: boolean;
}

/**
 * 汇总当前角色今日各已启用渠道的进度，供详情页今日进度面板渲染
 */
export function buildDailyChannelSummaries(state: PersonaDailyExpState): DailyChannelSummary[] {
  const clampPercent = (gained: number, limit: number) =>
    limit > 0 ? Math.max(0, Math.min(100, (gained / limit) * 100)) : 0;

  return [
    {
      key: 'chat',
      gained: state.chatExpGained,
      limit: state.chatDailyLimit || DAILY_CHAT_EXP_LIMIT,
      percent: clampPercent(state.chatExpGained, state.chatDailyLimit || DAILY_CHAT_EXP_LIMIT),
      completed: state.chatExpGained >= (state.chatDailyLimit || DAILY_CHAT_EXP_LIMIT),
    },
    {
      key: 'daily_checkin',
      gained: state.checkinExpGained,
      limit: DAILY_CHECKIN_EXP,
      percent: clampPercent(state.checkinExpGained, DAILY_CHECKIN_EXP),
      completed: state.checkedIn || state.checkinExpGained >= DAILY_CHECKIN_EXP,
    },
    {
      key: 'post',
      gained: state.postExpGained,
      limit: state.postDailyLimit || DAILY_POST_EXP_LIMIT,
      percent: clampPercent(state.postExpGained, state.postDailyLimit || DAILY_POST_EXP_LIMIT),
      completed: state.postExpGained >= (state.postDailyLimit || DAILY_POST_EXP_LIMIT),
    },
    {
      key: 'gift',
      gained: state.giftExpGained,
      limit: state.giftDailyLimit || DAILY_GIFT_EXP_LIMIT,
      percent: clampPercent(state.giftExpGained, state.giftDailyLimit || DAILY_GIFT_EXP_LIMIT),
      completed: state.giftExpGained >= (state.giftDailyLimit || DAILY_GIFT_EXP_LIMIT),
    },
  ];
}

export function isDailyAllChannelsCompleted(state: PersonaDailyExpState): boolean {
  const totalLimit = state.dailyTotalLimit || DAILY_TOTAL_EXP_LIMIT;
  return state.dailyExpGained >= totalLimit;
}

/**
 * 判断两个经验状态更新事件是否应同步到当前角色
 */
export function buildCheckinEventKey(dateKey: string = getExpDateKey()): string {
  return `checkin:${dateKey}`;
}

export function buildChatMessageEventKey(messageId: string): string {
  return `msg:${messageId.trim()}`;
}

export function buildPostEventKey(postId: string): string {
  return `post:${postId.trim()}`;
}

export function buildGiftEventKey(giftRecordId: string): string {
  return `gift:${giftRecordId.trim()}`;
}

/**
 * 格式化近期经验流水时间（按 Asia/Shanghai 自然日对比显示 今天/昨天 或 月/日 HH:mm）
 */
export function formatExpLogTime(
  isoDate: string,
  options?: {
    now?: Date;
    todayLabel?: string;
    yesterdayLabel?: string;
  }
): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '--';
  const now = options?.now || new Date();
  const todayKey = getExpDateKey(now);
  const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayKey = getExpDateKey(yesterdayDate);
  const targetKey = getExpDateKey(parsed);

  const timeFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: EXP_DAILY_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const hm = timeFormatter.format(parsed);

  if (targetKey === todayKey) {
    return `${options?.todayLabel || '今天'} ${hm}`;
  }
  if (targetKey === yesterdayKey) {
    return `${options?.yesterdayLabel || '昨天'} ${hm}`;
  }
  const monthDay = targetKey.slice(5).replace('-', '/');
  return `${monthDay} ${hm}`;
}

/**
 * 生成安全的 RPC 错误提示
 */
export function formatExpErrorMessage(error: unknown, fallback = '经验操作失败，请稍后重试'): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = String((error as { message?: unknown }).message || '').trim();
    if (msg) return msg;
  }
  return fallback;
}
