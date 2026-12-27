// client/src/utils/friendRelationshipHelpers.ts
// 角色对角色（persona_id）好友关系判定、同账号多角色视角展开与主页按钮状态机纯函数

export interface FriendshipRowLike {
  id: string;
  persona_id: string;
  friend_persona_id: string;
  status: string;
  created_at?: string;
}

export interface PersonaPairRelationship {
  status: 'self' | 'friend' | 'sent' | 'received' | 'none';
  matchedMyPersonaId?: string;
  friendshipId?: string;
  incomingRequestId?: string;
  outgoingRequestId?: string;
  isAiAuto?: boolean;
}

export interface FriendRequestLike {
  id?: string;
  _id?: string;
  toPersonaId?: string | null;
  fromPersona?: {
    id?: string | null;
    _id?: string | null;
  } | null;
}

export interface FriendPairValidationResult {
  ok: boolean;
  code?: 'unauthenticated' | 'missing_active_persona' | 'missing_target_persona' | 'self_persona';
  message?: string;
}

export interface PersonaProfileFriendAction {
  visible: boolean;
  mode:
    | 'hidden'
    | 'login_required'
    | 'need_persona'
    | 'ai_auto'
    | 'send'
    | 'sent'
    | 'received'
    | 'friend';
  label: string;
  disabled: boolean;
  action?: 'send' | 'cancel' | 'accept' | 'remove';
}

export interface PersonaCardIdentityButton {
  visible: boolean;
  mode: 'hidden' | 'mine_active' | 'switch_to_this';
  label: string;
}

function normalizeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value != null ? String(value).trim() : '';
}

/**
 * 校验好友申请双方角色 ID。
 * 严格按角色维度判定：允许同一账号下的不同角色互加好友，仅拦截同一角色添加自己。
 */
export function validateFriendRequestPair(params: {
  isAuthenticated: boolean;
  fromPersonaId?: string | null;
  toPersonaId?: string | null;
  targetExists?: boolean;
}): FriendPairValidationResult {
  if (!params.isAuthenticated) {
    return { ok: false, code: 'unauthenticated', message: '请先登录后再进行好友操作' };
  }
  const fromId = normalizeId(params.fromPersonaId);
  if (!fromId) {
    return {
      ok: false,
      code: 'missing_active_persona',
      message: '请先创建或选择一个当前使用角色后再添加好友',
    };
  }
  const toId = normalizeId(params.toPersonaId);
  if (!toId || params.targetExists === false) {
    return {
      ok: false,
      code: 'missing_target_persona',
      message: '目标角色不存在或已被移除',
    };
  }
  if (fromId === toId) {
    return {
      ok: false,
      code: 'self_persona',
      message: '不能添加当前同一个角色自己为好友',
    };
  }
  return { ok: true };
}

/**
 * 严格基于 (activePersonaId, targetPersonaId) 二元组计算好友关系状态。
 * 仅当 activePersonaId === targetPersonaId 时返回 'self'，不再按整个账号角色集合短路。
 */
export function resolvePersonaPairRelationship(params: {
  activePersonaId?: string | null;
  targetPersonaId?: string | null;
  targetIsAiAuto?: boolean;
  rows: readonly FriendshipRowLike[];
}): PersonaPairRelationship {
  const activeId = normalizeId(params.activePersonaId);
  const targetId = normalizeId(params.targetPersonaId);
  const isAiAuto = Boolean(params.targetIsAiAuto);

  if (!targetId) {
    return { status: 'none', isAiAuto: false };
  }

  if (activeId && activeId === targetId) {
    return { status: 'self', isAiAuto };
  }

  if (isAiAuto) {
    return {
      status: 'friend',
      matchedMyPersonaId: activeId || undefined,
      isAiAuto: true,
    };
  }

  if (!activeId) {
    return { status: 'none', isAiAuto: false };
  }

  const pairRows = (params.rows || []).filter((r) => {
    const p1 = normalizeId(r.persona_id);
    const p2 = normalizeId(r.friend_persona_id);
    return (p1 === activeId && p2 === targetId) || (p1 === targetId && p2 === activeId);
  });

  const accepted = pairRows.find((r) => r.status === 'accepted');
  if (accepted) {
    return {
      status: 'friend',
      matchedMyPersonaId: activeId,
      friendshipId: normalizeId(accepted.id),
      isAiAuto: false,
    };
  }

  const incoming = pairRows.find(
    (r) =>
      r.status === 'pending' &&
      normalizeId(r.friend_persona_id) === activeId &&
      normalizeId(r.persona_id) === targetId
  );
  if (incoming) {
    return {
      status: 'received',
      matchedMyPersonaId: activeId,
      incomingRequestId: normalizeId(incoming.id),
      isAiAuto: false,
    };
  }

  const outgoing = pairRows.find(
    (r) =>
      r.status === 'pending' &&
      normalizeId(r.persona_id) === activeId &&
      normalizeId(r.friend_persona_id) === targetId
  );
  if (outgoing) {
    return {
      status: 'sent',
      matchedMyPersonaId: activeId,
      outgoingRequestId: normalizeId(outgoing.id),
      isAiAuto: false,
    };
  }

  return { status: 'none', isAiAuto: false };
}

export interface ExpandedFriendshipEntry<TPersona> {
  entryId: string;
  friendshipId: string;
  myPersonaId: string;
  otherPersona: TPersona;
  otherPersonaId: string;
  createdAt: string;
}

/**
 * 展开双向好友列表视角，解决同账号下角色 A 与 B 互为好友时单侧被去重吞掉的问题。
 * - 单侧归属本账号：按 (myPersonaId, otherPersonaId) 去重产出。
 * - 两侧均归属本账号：若 activePersonaId 为其中一方，产出 (activePersonaId, 对方) 视角；
 *   若当前使用第三方角色 C 或无激活角色，则对称产出 (A, B) 与 (B, A) 两条视角。
 */
export function expandFriendshipPerspectives<TPersona>(params: {
  rows: readonly {
    id: string;
    persona_id: string;
    friend_persona_id: string;
    created_at?: string;
    requester: TPersona | TPersona[] | null | undefined;
    recipient: TPersona | TPersona[] | null | undefined;
  }[];
  myPersonaIds: readonly string[];
  activePersonaId?: string | null;
}): ExpandedFriendshipEntry<TPersona>[] {
  const mySet = new Set(params.myPersonaIds.map(normalizeId).filter(Boolean));
  const activeId = normalizeId(params.activePersonaId);
  const seenPairs = new Set<string>();
  const result: ExpandedFriendshipEntry<TPersona>[] = [];

  const unwrap = (val: TPersona | TPersona[] | null | undefined): TPersona | null => {
    if (!val) return null;
    return Array.isArray(val) ? val[0] ?? null : val;
  };

  for (const row of params.rows || []) {
    const reqId = normalizeId(row.persona_id);
    const recId = normalizeId(row.friend_persona_id);
    const reqObj = unwrap(row.requester);
    const recObj = unwrap(row.recipient);
    if (!reqId || !recId || reqId === recId) continue;

    const isReqMine = mySet.has(reqId);
    const isRecMine = mySet.has(recId);
    if (!isReqMine && !isRecMine) continue;

    const pushPerspective = (myId: string, otherId: string, otherObj: TPersona | null, compositeSuffix: string) => {
      if (!otherObj) return;
      const pairKey = `${myId}->${otherId}`;
      if (seenPairs.has(pairKey)) return;
      seenPairs.add(pairKey);
      result.push({
        entryId: compositeSuffix ? `${row.id}:${compositeSuffix}` : String(row.id),
        friendshipId: String(row.id),
        myPersonaId: myId,
        otherPersona: otherObj,
        otherPersonaId: otherId,
        createdAt: String(row.created_at || ''),
      });
    };

    if (isReqMine && isRecMine) {
      if (activeId === reqId) {
        pushPerspective(reqId, recId, recObj, `${reqId}:${recId}`);
      } else if (activeId === recId) {
        pushPerspective(recId, reqId, reqObj, `${recId}:${reqId}`);
      } else {
        pushPerspective(reqId, recId, recObj, `${reqId}:${recId}`);
        pushPerspective(recId, reqId, reqObj, `${recId}:${reqId}`);
      }
    } else if (isReqMine) {
      pushPerspective(reqId, recId, recObj, '');
    } else {
      pushPerspective(recId, reqId, reqObj, '');
    }
  }

  return result;
}

/**
 * 过滤收到的好友申请列表：
 * 保留同账号不同角色互相发起的申请，仅排除数据异常或同角色自发自收的无效记录。
 */
export function filterIncomingFriendRequests<T extends FriendRequestLike>(
  requests: readonly T[] | null | undefined
): T[] {
  return (requests || []).filter((req) => {
    if (!req || !req.fromPersona) return false;
    const fromId = normalizeId(req.fromPersona.id || req.fromPersona._id);
    if (!fromId) return false;
    const toId = normalizeId(req.toPersonaId);
    if (toId && fromId === toId) return false;
    return true;
  });
}

/**
 * 角色主页操作区好友按钮状态机。
 */
export function resolvePersonaProfileFriendAction(params: {
  isAuthenticated: boolean;
  activePersonaId?: string | null;
  targetPersonaId?: string | null;
  relationship: PersonaPairRelationship;
}): PersonaProfileFriendAction {
  const activeId = normalizeId(params.activePersonaId);
  const targetId = normalizeId(params.targetPersonaId);

  if (!targetId) {
    return { visible: false, mode: 'hidden', label: '', disabled: true };
  }

  if (activeId && activeId === targetId) {
    return { visible: false, mode: 'hidden', label: '', disabled: true };
  }

  if (!params.isAuthenticated) {
    return {
      visible: true,
      mode: 'login_required',
      label: '登录后可添加好友',
      disabled: false,
    };
  }

  if (!activeId) {
    return {
      visible: true,
      mode: 'need_persona',
      label: '请先选择或创建当前角色以添加好友',
      disabled: false,
    };
  }

  if (params.relationship.status === 'self') {
    return { visible: false, mode: 'hidden', label: '', disabled: true };
  }

  if (params.relationship.status === 'friend' && params.relationship.isAiAuto) {
    return {
      visible: true,
      mode: 'ai_auto',
      label: 'AI 伙伴（已自动关联）',
      disabled: true,
    };
  }

  if (params.relationship.status === 'friend') {
    return {
      visible: true,
      mode: 'friend',
      label: '已是好友 · 解除好友',
      disabled: false,
      action: 'remove',
    };
  }

  if (params.relationship.status === 'received') {
    return {
      visible: true,
      mode: 'received',
      label: '待处理 · 同意好友申请',
      disabled: false,
      action: 'accept',
    };
  }

  if (params.relationship.status === 'sent') {
    return {
      visible: true,
      mode: 'sent',
      label: '已发送 · 点击撤回申请',
      disabled: false,
      action: 'cancel',
    };
  }

  return {
    visible: true,
    mode: 'send',
    label: '加为好友',
    disabled: false,
    action: 'send',
  };
}

/**
 * 角色主页名片旁身份按钮文案与显隐规则，与顶部“当前使用角色”切换器职责分离。
 */
export function resolvePersonaCardIdentityButton(params: {
  isOwnerPersona: boolean;
  isActivePersona: boolean;
}): PersonaCardIdentityButton {
  if (!params.isOwnerPersona) {
    return { visible: false, mode: 'hidden', label: '' };
  }
  if (params.isActivePersona) {
    return { visible: true, mode: 'mine_active', label: '我的角色' };
  }
  return { visible: true, mode: 'switch_to_this', label: '切换为TA' };
}

export interface AuthSessionTokenLike {
  user?: { id?: string | null } | null;
  access_token?: string | null;
}

/**
 * 严格校验当前会话同时具备已登录 user.id 与非空 access_token，
 * 防止在仅本地快照水合、会话已过期或正在退出时以 anon 身份直查受保护表。
 */
export function hasValidSessionAccessToken(session?: AuthSessionTokenLike | null): boolean {
  const uid = normalizeId(session?.user?.id);
  const token = normalizeId(session?.access_token);
  return Boolean(uid && token);
}

/**
 * 判断异常是否为 friendships 表或 PostgREST 权限拒绝（42501 / permission denied）。
 */
export function isFriendshipPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'string') {
    return (
      /permission denied for table\s+(public\.)?friendships/i.test(err) ||
      /GRANT\s+SELECT\s+ON\s+(public\.)?friendships\s+TO\s+anon/i.test(err) ||
      /"code"\s*:\s*"42501"/.test(err)
    );
  }
  if (typeof err === 'object') {
    const rec = err as { code?: unknown; message?: unknown; hint?: unknown };
    const code = String(rec.code || '').trim();
    const message = String(rec.message || '');
    const hint = String(rec.hint || '');
    if (code === '42501') return true;
    if (/permission denied for table\s+(public\.)?friendships/i.test(message)) return true;
    if (/GRANT\s+.*\s+ON\s+(public\.)?friendships\s+TO\s+anon/i.test(hint)) return true;
  }
  return false;
}

/**
 * 统一将好友系统异常转换为简洁可读的中文提示，不暴露内部堆栈或数据库权限提示。
 */
export function classifyFriendErrorMessage(err: unknown, fallback = '好友操作失败，请稍后重试'): string {
  if (isFriendshipPermissionDeniedError(err)) {
    return '登录状态已失效或权限不足，请重新登录后再试';
  }
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
      ? String((err as { message: string }).message)
      : '';
  const msg = raw.trim();
  if (!msg) return fallback;
  if (/permission denied/i.test(msg)) {
    return '登录状态已失效或权限不足，请重新登录后再试';
  }
  if (/23505|duplicate key/i.test(msg)) {
    return '已存在相同的角色好友记录或待处理申请';
  }
  if (/network|fetch|failed to fetch|timeout/i.test(msg)) {
    return '网络连接不稳定，请稍后重试';
  }
  return msg;
}
