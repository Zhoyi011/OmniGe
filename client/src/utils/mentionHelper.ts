// client/src/utils/mentionHelper.ts
// 纯逻辑模块：回复自动带 @ 防重复、精准 @我 判定、mentions 载荷构造、消息 @提及 解析与 AI/OC 上标后缀判定

export interface MentionEntry {
  userId?: string;
  personaId?: string;
  linkedPersonaId?: string;
  name?: string;
  isAi?: boolean;
  category?: string;
  roleMode?: string;
  aiOrigin?: string | null;
  instanceNumber?: number | null;
}

export interface MentionPersonaCandidate {
  userId?: string | null;
  personaId?: string | null;
  linkedPersonaId?: string | null;
  name?: string | null;
  displayName?: string | null;
  isAi?: boolean | null;
  category?: string | null;
  roleMode?: string | null;
  aiOrigin?: string | null;
  instanceNumber?: number | null;
}

export type MentionSuperscriptBadge = 'AI' | 'OC' | null;

export type MentionSegmentStatus =
  | 'resolved'
  | 'ai_no_profile'
  | 'ambiguous'
  | 'broadcast'
  | 'unresolved';

export type MentionSegment =
  | {
      type: 'text';
      value: string;
    }
  | {
      type: 'mention';
      raw: string;
      /** 渲染在 @ 之后的角色名文本（不含上标） */
      name: string;
      /** 标准 ASCII 上标后缀：AI / OC / null（绝不使用易缺字的 Unicode 上标字符） */
      badge: MentionSuperscriptBadge;
      status: MentionSegmentStatus;
      targetPersonaId: string | null;
      isAi: boolean;
    };

export interface MentionIdentityContext {
  currentUserId?: string | null;
  activePersonaId?: string | null;
  myPersonaIds?: Iterable<string> | null;
  myPersonaNames?: Iterable<string> | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MENTION_BOUNDARY_AFTER_CLASS = '[\\s,，。.!！?？:：;；、~～()（）【】\\[\\]「」『』"\'“”‘’<>]';
const MENTION_INVALID_BEFORE_REGEX = /[A-Za-z0-9._%+\-/]/;
const BROADCAST_NAMES = new Set(['所有人', 'all']);

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * 校验角色 ID 是否为合法的数据库 UUID（过滤空值、system 或前端兜底的 `ai-...` 占位 ID）。
 */
export function isValidPersonaUuid(id?: string | null): boolean {
  if (!id || typeof id !== 'string') return false;
  return UUID_REGEX.test(id.trim());
}

/**
 * 根据角色属性返回 `@提及` 右上角应渲染的纯 ASCII 上标后缀：
 * - AI 角色（含原创来源 AI / 公开来源 AI） -> 'AI'
 * - 原创角色（OC） -> 'OC'
 * - 普通公开角色 -> null（保持既有 #N 编号展示逻辑）
 */
export function getMentionSuperscriptBadge(
  input?: {
    isAi?: boolean | null;
    category?: string | null;
    roleMode?: string | null;
  } | null
): MentionSuperscriptBadge {
  if (!input) return null;
  const category = String(input.category || '').trim().toLowerCase();
  const roleMode = String(input.roleMode || '').trim().toLowerCase();
  if (input.isAi || category === 'ai') return 'AI';
  if (category === 'original' || roleMode === 'oc') return 'OC';
  return null;
}

/**
 * 解析 `@提及` 目标实际可跳转的 Persona 主页 ID：
 * - AI 角色优先使用 `linkedPersonaId`；若无绑定主页则返回 null（安全降级，不跳转到 404）；
 * - 普通 / OC 角色校验 `personaId` 是否为合法 UUID。
 */
export function resolveMentionTargetPersonaId(input: {
  personaId?: string | null;
  linkedPersonaId?: string | null;
  isAi?: boolean | null;
  category?: string | null;
}): string | null {
  const isAi = Boolean(input.isAi || String(input.category || '').trim().toLowerCase() === 'ai');
  if (isAi) {
    return isValidPersonaUuid(input.linkedPersonaId) ? input.linkedPersonaId!.trim() : null;
  }
  return isValidPersonaUuid(input.personaId) ? input.personaId!.trim() : null;
}

/**
 * 判断文本中是否精确出现了 `@targetName`（避免 `@张三` 误匹配 `@张三丰` 或 `@白昼` 误把 `@白昼 #2` 混为一谈）。
 */
export function hasExactAtMention(text: string, targetName: string): boolean {
  const cleanName = (targetName || '').trim();
  if (!text || !cleanName) return false;
  const escaped = escapeRegExp(cleanName);
  const includesNumber = /\s*#\d+$/.test(cleanName);
  // 若目标名不带编号，排除后面紧跟 ` #数字` 的精确编号提及（仅匹配无编号同名提及）
  const negativeNumberLookahead = includesNumber ? '' : '(?!\\s*#\\d+)';
  const regex = new RegExp(
    `@${escaped}${negativeNumberLookahead}(?=$|${MENTION_BOUNDARY_AFTER_CLASS})`,
    'i'
  );
  return regex.test(text);
}

/**
 * 在输入框草稿前面自动填入 `@targetName `：
 * - 若草稿中已经包含精确的 `@targetName`，则不重复叠加，原样返回；
 * - 若是 `/me ` 动作命令开头，则保留 `/me ` 在最前；
 * - 否则在开头插入 `@targetName `，支持用户后续手动修改或删去。
 */
export function prependMentionWithoutDuplicate(
  draft: string,
  targetName: string
): { value: string; inserted: boolean } {
  const cleanName = (targetName || '').trim();
  if (!cleanName) {
    return { value: draft, inserted: false };
  }

  if (hasExactAtMention(draft, cleanName)) {
    return { value: draft, inserted: false };
  }

  const token = `@${cleanName} `;
  if (!draft) {
    return { value: token, inserted: true };
  }

  if (draft.startsWith('/me ')) {
    const rest = draft.slice(4);
    if (hasExactAtMention(rest, cleanName)) {
      return { value: draft, inserted: false };
    }
    return { value: `/me ${token}${rest.replace(/^\s+/, '')}`, inserted: true };
  }

  return { value: `${token}${draft.replace(/^\s+/, '')}`, inserted: true };
}

/**
 * 从消息文本与回复目标构造结构化 `mentions` 数组（存入 Supabase messages.mentions）。
 * 保留可选的 linkedPersonaId / category / roleMode / aiOrigin / instanceNumber，确保后续改名或离群仍可精准定位与渲染上标。
 */
export function buildMentionPayload(params: {
  text: string;
  replyTarget?: MentionPersonaCandidate | null;
  candidates?: MentionPersonaCandidate[];
}): MentionEntry[] {
  const results: MentionEntry[] = [];
  const seenKeys = new Set<string>();

  const pushEntry = (entry: MentionEntry) => {
    const key = [
      entry.personaId || '',
      entry.linkedPersonaId || '',
      entry.userId || '',
      (entry.name || '').trim().toLowerCase(),
    ].join('|');
    if (key === '|||' || seenKeys.has(key)) return;
    seenKeys.add(key);
    const cleanedName = entry.name?.trim();
    results.push({
      ...(entry.userId ? { userId: entry.userId } : {}),
      ...(entry.personaId ? { personaId: entry.personaId } : {}),
      ...(entry.linkedPersonaId ? { linkedPersonaId: entry.linkedPersonaId } : {}),
      ...(cleanedName ? { name: cleanedName } : {}),
      ...(entry.isAi ? { isAi: true } : {}),
      ...(entry.category ? { category: entry.category } : {}),
      ...(entry.roleMode ? { roleMode: entry.roleMode } : {}),
      ...(entry.aiOrigin ? { aiOrigin: entry.aiOrigin } : {}),
      ...(entry.instanceNumber != null && Number.isFinite(Number(entry.instanceNumber))
        ? { instanceNumber: Number(entry.instanceNumber) }
        : {}),
    });
  };

  if (
    params.replyTarget &&
    (params.replyTarget.personaId || params.replyTarget.userId || params.replyTarget.name)
  ) {
    pushEntry({
      userId: params.replyTarget.userId || undefined,
      personaId: params.replyTarget.personaId || undefined,
      linkedPersonaId: params.replyTarget.linkedPersonaId || undefined,
      name: params.replyTarget.name || params.replyTarget.displayName || undefined,
      isAi: Boolean(params.replyTarget.isAi || params.replyTarget.category === 'ai'),
      category: params.replyTarget.category || undefined,
      roleMode: params.replyTarget.roleMode || undefined,
      aiOrigin: params.replyTarget.aiOrigin ?? undefined,
      instanceNumber: params.replyTarget.instanceNumber ?? undefined,
    });
  }

  if (Array.isArray(params.candidates) && params.text) {
    for (const c of params.candidates) {
      const name = (c.name || c.displayName || '').trim();
      if (name && hasExactAtMention(params.text, name)) {
        pushEntry({
          userId: c.userId || undefined,
          personaId: c.personaId || undefined,
          linkedPersonaId: c.linkedPersonaId || undefined,
          name,
          isAi: Boolean(c.isAi || c.category === 'ai'),
          category: c.category || undefined,
          roleMode: c.roleMode || undefined,
          aiOrigin: c.aiOrigin ?? undefined,
          instanceNumber: c.instanceNumber ?? undefined,
        });
      }
    }
  }

  return results;
}

interface NormalizedCandidate {
  key: string;
  personaId: string | null;
  linkedPersonaId: string | null;
  name: string;
  lowerName: string;
  isAi: boolean;
  category: string | null;
  roleMode: string | null;
  badge: MentionSuperscriptBadge;
  fromMessageMentions: boolean;
}

function normalizeCandidateItem(
  item: unknown,
  fromMessageMentions: boolean
): NormalizedCandidate[] {
  const rec = asRecord(item);
  if (!rec) return [];

  const personaIdRaw = rec.personaId ?? rec.persona_id ?? rec.id ?? rec._id;
  const linkedRaw = rec.linkedPersonaId ?? rec.linked_persona_id;
  const personaId = typeof personaIdRaw === 'string' && personaIdRaw.trim() ? personaIdRaw.trim() : null;
  const linkedPersonaId = typeof linkedRaw === 'string' && linkedRaw.trim() ? linkedRaw.trim() : null;
  const category = typeof rec.category === 'string' && rec.category.trim() ? rec.category.trim() : null;
  const roleMode =
    typeof (rec.roleMode ?? rec.role_mode) === 'string' && String(rec.roleMode ?? rec.role_mode).trim()
      ? String(rec.roleMode ?? rec.role_mode).trim()
      : null;
  const isAi = Boolean(rec.isAi || rec.is_ai || String(category || '').toLowerCase() === 'ai');
  const badge = getMentionSuperscriptBadge({ isAi, category, roleMode });

  const nameCandidates = [rec.name, rec.displayName, rec.display_name]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  const uniqueNames = Array.from(new Set(nameCandidates));
  return uniqueNames.map((name) => {
    const lowerName = name.toLowerCase();
    return {
      key: `${personaId || ''}|${linkedPersonaId || ''}|${isAi ? 'ai' : 'p'}|${lowerName}`,
      personaId,
      linkedPersonaId,
      name,
      lowerName,
      isAi,
      category,
      roleMode,
      badge,
      fromMessageMentions,
    };
  });
}

function mergeCandidateMeta(
  target: NormalizedCandidate,
  fallback?: NormalizedCandidate
): NormalizedCandidate {
  if (!fallback) return target;
  const isAi = target.isAi || fallback.isAi;
  const category = target.category || fallback.category;
  const roleMode = target.roleMode || fallback.roleMode;
  return {
    ...target,
    personaId: target.personaId || fallback.personaId,
    linkedPersonaId: target.linkedPersonaId || fallback.linkedPersonaId,
    isAi,
    category,
    roleMode,
    badge: getMentionSuperscriptBadge({ isAi, category, roleMode }),
  };
}

/**
 * 将一段聊天文本安全解析为普通文本与 `@提及` 片段数组。
 * 解析优先级：
 * 1) 消息自身的结构化 `messageMentions`（含改名前旧名 + 精确 personaId/linkedPersonaId）；
 * 2) 传入的房间成员 / AI 成员 / 历史发言者候选目录（按名称长度倒序匹配，避免 `@白昼` 抢占 `@白昼 #2`）；
 * 3) 若多个不同角色同名且无结构化 `messageMentions` 消歧，则标记为 `ambiguous`（不乱跳）；
 * 4) 广播词 `@所有人` / `@all` 标记为 `broadcast`；
 * 5) 未命中的历史纯文本 `@名字` 标记为 `unresolved`（点击安全提示不报错）；
 * 6) 排除邮箱（`user@example.com`）与 URL 路径（`https://x.com/@user`）。
 */
export function parseMessageMentions(
  text: string,
  options?: {
    messageMentions?: unknown[];
    candidates?: MentionPersonaCandidate[];
  }
): MentionSegment[] {
  if (!text || !text.includes('@')) {
    return text ? [{ type: 'text', value: text }] : [];
  }

  // 构建按 personaId 反查的目录，用于给旧版只存了 { personaId, name } 的 messageMentions 补齐 AI/OC/linkedPersonaId
  const byId = new Map<string, NormalizedCandidate>();
  const directoryByName = new Map<string, NormalizedCandidate[]>();

  const addToDirectory = (nc: NormalizedCandidate) => {
    if (nc.personaId && !byId.has(nc.personaId)) {
      byId.set(nc.personaId, nc);
    } else if (nc.personaId && byId.has(nc.personaId)) {
      const existing = byId.get(nc.personaId)!;
      byId.set(nc.personaId, mergeCandidateMeta(existing, nc));
    }

    const list = directoryByName.get(nc.lowerName) || [];
    const sameIdentityIdx = list.findIndex(
      (x) =>
        (nc.personaId && x.personaId === nc.personaId) ||
        (!nc.personaId && !x.personaId && x.lowerName === nc.lowerName)
    );
    if (sameIdentityIdx >= 0) {
      list[sameIdentityIdx] = mergeCandidateMeta(list[sameIdentityIdx], nc);
    } else {
      list.push(nc);
    }
    directoryByName.set(nc.lowerName, list);
  };

  if (Array.isArray(options?.candidates)) {
    for (const c of options.candidates) {
      for (const nc of normalizeCandidateItem(c, false)) {
        addToDirectory(nc);
      }
    }
  }

  const messageByName = new Map<string, NormalizedCandidate[]>();
  if (Array.isArray(options?.messageMentions)) {
    for (const m of options.messageMentions) {
      for (const nc of normalizeCandidateItem(m, true)) {
        const enriched = nc.personaId ? mergeCandidateMeta(nc, byId.get(nc.personaId)) : nc;
        const list = messageByName.get(enriched.lowerName) || [];
        const existingIdx = list.findIndex(
          (x) =>
            (enriched.personaId && x.personaId === enriched.personaId) ||
            (!enriched.personaId && !x.personaId && x.lowerName === enriched.lowerName)
        );
        if (existingIdx >= 0) {
          list[existingIdx] = mergeCandidateMeta(list[existingIdx], enriched);
        } else {
          list.push(enriched);
        }
        messageByName.set(enriched.lowerName, list);
      }
    }
  }

  // 所有已知名称按长度倒序排列，确保 `@白昼 #2` 优先于 `@白昼` 匹配
  const knownLowerNames = Array.from(
    new Set([
      ...messageByName.keys(),
      ...directoryByName.keys(),
      ...BROADCAST_NAMES,
    ])
  ).sort((a, b) => b.length - a.length);

  const isBoundaryAfter = (idx: number, candidateName: string): boolean => {
    if (idx >= text.length) return true;
    const rest = text.slice(idx);
    // 若候选名自身不含 #N，排除紧跟 ` #数字` 的情况以免把 `@白昼 #2` 拆成 `@白昼` + ` #2`
    if (!/\s*#\d+$/.test(candidateName) && /^\s*#\d+/.test(rest)) {
      return false;
    }
    return new RegExp(`^${MENTION_BOUNDARY_AFTER_CLASS}`).test(rest);
  };

  const resolveByCandidateName = (
    lowerName: string,
    rawName: string
  ): Omit<Extract<MentionSegment, { type: 'mention' }>, 'type' | 'raw'> => {
    if (BROADCAST_NAMES.has(lowerName)) {
      return {
        name: rawName,
        badge: null,
        status: 'broadcast',
        targetPersonaId: null,
        isAi: false,
      };
    }

    const msgMatches = messageByName.get(lowerName);
    const dirMatches = directoryByName.get(lowerName);
    const pool = msgMatches && msgMatches.length > 0 ? msgMatches : dirMatches || [];

    if (pool.length === 0) {
      return {
        name: rawName,
        badge: null,
        status: 'unresolved',
        targetPersonaId: null,
        isAi: false,
      };
    }

    // 计算唯一角色身份数量，判定是否重名歧义
    const distinctIds = new Set(
      pool.map((c) => c.personaId || c.linkedPersonaId || c.key)
    );

    if (distinctIds.size > 1) {
      // 重名歧义：不乱跳；仅当全部候选的 badge 一致时保留上标
      const badges = new Set(pool.map((c) => c.badge));
      const unanimousBadge = badges.size === 1 ? pool[0].badge : null;
      return {
        name: rawName,
        badge: unanimousBadge,
        status: 'ambiguous',
        targetPersonaId: null,
        isAi: pool.every((c) => c.isAi),
      };
    }

    const winner = pool[0];
    const targetPersonaId = resolveMentionTargetPersonaId({
      personaId: winner.personaId,
      linkedPersonaId: winner.linkedPersonaId,
      isAi: winner.isAi,
      category: winner.category,
    });

    if (winner.isAi && !targetPersonaId) {
      return {
        name: rawName,
        badge: 'AI',
        status: 'ai_no_profile',
        targetPersonaId: null,
        isAi: true,
      };
    }

    if (!targetPersonaId) {
      return {
        name: rawName,
        badge: winner.badge,
        status: 'unresolved',
        targetPersonaId: null,
        isAi: winner.isAi,
      };
    }

    return {
      name: rawName,
      badge: winner.badge,
      status: 'resolved',
      targetPersonaId,
      isAi: winner.isAi,
    };
  };

  const segments: MentionSegment[] = [];
  let cursor = 0;
  let plainStart = 0;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      segments.push({ type: 'text', value: text.slice(plainStart, end) });
    }
  };

  while (cursor < text.length) {
    const atIdx = text.indexOf('@', cursor);
    if (atIdx === -1) break;

    // 排除邮箱 / URL 中的 @
    if (atIdx > 0 && MENTION_INVALID_BEFORE_REGEX.test(text[atIdx - 1])) {
      cursor = atIdx + 1;
      continue;
    }

    // 1) 优先匹配已知名称（含 messageMentions 旧名、目录名、@所有人/@all）
    let matchedLen = 0;
    let matchedLower = '';
    const sliceAfterAt = text.slice(atIdx + 1);
    const sliceLower = sliceAfterAt.toLowerCase();

    for (const lowerName of knownLowerNames) {
      if (sliceLower.startsWith(lowerName) && isBoundaryAfter(atIdx + 1 + lowerName.length, lowerName)) {
        matchedLen = lowerName.length;
        matchedLower = lowerName;
        break;
      }
    }

    if (matchedLen > 0) {
      const rawName = text.slice(atIdx + 1, atIdx + 1 + matchedLen);
      flushPlain(atIdx);
      const resolved = resolveByCandidateName(matchedLower, rawName);
      segments.push({
        type: 'mention',
        raw: text.slice(atIdx, atIdx + 1 + matchedLen),
        ...resolved,
      });
      cursor = atIdx + 1 + matchedLen;
      plainStart = cursor;
      continue;
    }

    // 2) 兜底识别历史纯文本 @未知角色名（要求至少含一个字母或汉字，避免误伤 @123 / @@）
    const fallbackMatch = sliceAfterAt.match(
      /^([^\s@.,，。!！?？:：;；、~～()（）【】[\]「」『』"'“”‘’<>]{1,24})/
    );
    if (fallbackMatch) {
      const candidateRaw = fallbackMatch[1];
      const hasWordChar = /[\p{L}\p{Script=Han}]/u.test(candidateRaw);
      const afterPos = atIdx + 1 + candidateRaw.length;
      if (hasWordChar && isBoundaryAfter(afterPos, candidateRaw)) {
        flushPlain(atIdx);
        segments.push({
          type: 'mention',
          raw: `@${candidateRaw}`,
          name: candidateRaw,
          badge: null,
          status: 'unresolved',
          targetPersonaId: null,
          isAi: false,
        });
        cursor = afterPos;
        plainStart = cursor;
        continue;
      }
    }

    cursor = atIdx + 1;
  }

  flushPlain(text.length);
  return segments;
}

/**
 * 精准判定某条群消息是否 `@` 到了“我”（含当前账号、当前激活角色、名下所有角色、以及回复我的消息）。
 * 兼容 CamelCase（前端消息对象）与 snake_case（Supabase 原始行）。
 */
export function isMessageMentioningMe(
  rawMsg: Record<string, unknown> | null | undefined,
  identity: MentionIdentityContext
): boolean {
  if (!rawMsg) return false;
  if (rawMsg.isRecalled || rawMsg.is_recalled || rawMsg.isDeleted || rawMsg.is_deleted) {
    return false;
  }

  const uid = (identity.currentUserId || '').trim();
  const personaIds = new Set<string>();
  if (identity.activePersonaId) personaIds.add(String(identity.activePersonaId).trim());
  if (identity.myPersonaIds) {
    for (const id of identity.myPersonaIds) {
      const s = String(id || '').trim();
      if (s) personaIds.add(s);
    }
  }
  const personaNames = new Set<string>();
  if (identity.myPersonaNames) {
    for (const n of identity.myPersonaNames) {
      const s = String(n || '').trim().toLowerCase();
      if (s && s.length >= 1) personaNames.add(s);
    }
  }

  const userObj = asRecord(rawMsg.userId);
  const personaObj = asRecord(rawMsg.personaId);
  const meta = asRecord(rawMsg.metadata) || {};

  // 如果自己发的消息，不算“有人 @ 我”
  const msgUserId = String(
    userObj?._id ||
      rawMsg.user_id ||
      rawMsg.sender_user_id ||
      ''
  ).trim();
  const msgPersonaId = String(
    (personaObj ? personaObj._id : rawMsg.personaId) ||
      rawMsg.persona_id ||
      ''
  ).trim();
  const isAiReply = Boolean(
    meta.isAiReply ||
      rawMsg.aiPersonaId ||
      rawMsg.ai_persona_id ||
      personaObj?.isAi
  );
  if (!isAiReply && ((uid && msgUserId && msgUserId === uid) || (msgPersonaId && personaIds.has(msgPersonaId)))) {
    return false;
  }

  // 1) 结构化 mentions 数组判定
  const mentionsList: unknown[] = Array.isArray(rawMsg.mentions)
    ? rawMsg.mentions
    : Array.isArray(meta.mentions)
    ? meta.mentions
    : [];

  for (const item of mentionsList) {
    if (!item) continue;
    if (typeof item === 'string') {
      const s = item.trim();
      if (!s) continue;
      if (uid && s === uid) return true;
      if (personaIds.has(s)) return true;
      if (personaNames.has(s.toLowerCase())) return true;
      continue;
    }
    if (typeof item === 'object') {
      const m = item as Record<string, unknown>;
      const mUid = String(m.userId || m.user_id || '').trim();
      const mPid = String(m.personaId || m.persona_id || m.id || m._id || '').trim();
      const mName = String(m.name || m.displayName || m.display_name || '').trim().toLowerCase();
      if (uid && mUid && mUid === uid) return true;
      if (mPid && personaIds.has(mPid)) return true;
      if (mName && personaNames.has(mName)) return true;
    }
  }

  // 2) 引用回复的目标是我 / 我名下角色（兼容自动带 @ 或用户删改文字后仍引用了我）
  const replyObj = asRecord(rawMsg.replyTo) || asRecord(rawMsg.reply_message);
  if (replyObj) {
    const replyUserObj = asRecord(replyObj.userId);
    const replyPersonaObj = asRecord(replyObj.personaId);
    const rUid = String(replyUserObj?._id || replyObj.user_id || replyObj.senderUserId || '').trim();
    const rPid = String(
      (replyPersonaObj ? replyPersonaObj._id : replyObj.personaId) ||
        replyObj.persona_id ||
        ''
    ).trim();
    if (uid && rUid && rUid === uid) return true;
    if (rPid && personaIds.has(rPid)) return true;
  }

  const replyTargetUserId = String(meta.replyToUserId || '').trim();
  const replyTargetPersonaId = String(meta.replyToPersonaId || '').trim();
  if (uid && replyTargetUserId && replyTargetUserId === uid) return true;
  if (replyTargetPersonaId && personaIds.has(replyTargetPersonaId)) return true;

  // 3) 文本 @名称 精准边界匹配（名下全部角色名）
  const content = String(rawMsg.content || '');
  if (content.includes('@')) {
    if (hasExactAtMention(content, '所有人') || hasExactAtMention(content, 'all')) {
      return true;
    }
    for (const name of personaNames) {
      if (hasExactAtMention(content, name)) return true;
    }
  }

  // 4) 拍一拍了我 / 我名下角色
  if (rawMsg.isPat || rawMsg.is_pat) {
    const patData = asRecord(rawMsg.patData) || asRecord(rawMsg.pat_data) || asRecord(meta.patData);
    if (patData) {
      const targetPid = String(patData.targetPersonaId || patData.targetId || '').trim();
      const targetUid = String(patData.targetUserId || '').trim();
      if (targetPid && personaIds.has(targetPid)) return true;
      if (uid && targetUid && targetUid === uid) return true;
    }
  }

  return false;
}

const UNREAD_MENTION_STORAGE_PREFIX = 'omnige_unread_mentions_v1:';

export function readUnreadMentionsMap(userId?: string | null): Record<string, number> {
  if (!userId || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${UNREAD_MENTION_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (k && Number.isFinite(n) && n > 0) clean[k] = Math.floor(n);
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeUnreadMentionsMap(
  userId: string | null | undefined,
  map: Record<string, number>
): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(map)) {
      const n = Number(v);
      if (k && Number.isFinite(n) && n > 0) clean[k] = Math.floor(n);
    }
    window.localStorage.setItem(
      `${UNREAD_MENTION_STORAGE_PREFIX}${userId}`,
      JSON.stringify(clean)
    );
  } catch {
    // ignore storage quota errors
  }
}
