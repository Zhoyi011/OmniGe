// client/src/utils/mentionHelper.ts
// 纯逻辑模块：回复自动带 @ 防重复、精准 @我 判定（含名下全部角色与回复目标）、mentions 载荷构造

export interface MentionEntry {
  userId?: string;
  personaId?: string;
  name?: string;
  isAi?: boolean;
}

export interface MentionIdentityContext {
  currentUserId?: string | null;
  activePersonaId?: string | null;
  myPersonaIds?: Iterable<string> | null;
  myPersonaNames?: Iterable<string> | null;
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
    `@${escaped}${negativeNumberLookahead}(?=$|[\\s,，。.!！?？:：;；、~～()（）【】\\]])`,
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
 */
export function buildMentionPayload(params: {
  text: string;
  replyTarget?: {
    userId?: string | null;
    personaId?: string | null;
    name?: string | null;
    isAi?: boolean;
  } | null;
  candidates?: Array<{
    userId?: string | null;
    personaId?: string | null;
    name?: string | null;
    isAi?: boolean;
  }>;
}): MentionEntry[] {
  const results: MentionEntry[] = [];
  const seenKeys = new Set<string>();

  const pushEntry = (entry: MentionEntry) => {
    const key = [
      entry.personaId || '',
      entry.userId || '',
      (entry.name || '').trim().toLowerCase(),
    ].join('|');
    if (key === '||' || seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push({
      ...(entry.userId ? { userId: entry.userId } : {}),
      ...(entry.personaId ? { personaId: entry.personaId } : {}),
      ...(entry.name ? { name: entry.name.trim() } : {}),
      ...(entry.isAi ? { isAi: true } : {}),
    });
  };

  if (params.replyTarget && (params.replyTarget.personaId || params.replyTarget.userId || params.replyTarget.name)) {
    pushEntry({
      userId: params.replyTarget.userId || undefined,
      personaId: params.replyTarget.personaId || undefined,
      name: params.replyTarget.name || undefined,
      isAi: Boolean(params.replyTarget.isAi),
    });
  }

  if (Array.isArray(params.candidates) && params.text) {
    for (const c of params.candidates) {
      const name = (c.name || '').trim();
      if (name && hasExactAtMention(params.text, name)) {
        pushEntry({
          userId: c.userId || undefined,
          personaId: c.personaId || undefined,
          name,
          isAi: Boolean(c.isAi),
        });
      }
    }
  }

  return results;
}

/**
 * 精准判定某条群消息是否 `@` 到了“我”（含当前账号、当前激活角色、名下所有角色、以及回复我的消息）。
 * 兼容 CamelCase（前端消息对象）与 snake_case（Supabase 原始行）。
 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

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
