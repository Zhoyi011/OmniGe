// client/src/utils/optimisticMessageHelpers.ts
// 聊天消息乐观更新（Optimistic UI）与去重/原地替换纯函数工具

export const OPTIMISTIC_ID_PREFIX = 'temp:';

export function createClientMsgId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `cmsg_${Date.now()}_${rand}`;
}

export function createTempMessageId(clientMsgId: string): string {
  return `${OPTIMISTIC_ID_PREFIX}${clientMsgId}`;
}

export function isTempMessageId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith(OPTIMISTIC_ID_PREFIX);
}

export function getMessageClientMsgId(
  msg?: { metadata?: Record<string, unknown> | null } | null
): string | null {
  const raw = msg?.metadata?.clientMsgId;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

export function getStableMessageRenderKey(
  msg: { _id?: string; id?: string; metadata?: Record<string, unknown> | null }
): string {
  const clientId = getMessageClientMsgId(msg);
  if (clientId) return clientId;
  return String(msg._id || msg.id || '');
}

export function isMessageSending(
  msg?: { _id?: string; id?: string; metadata?: Record<string, unknown> | null } | null
): boolean {
  if (!msg) return false;
  if (msg.metadata?.sendStatus === 'sending') return true;
  return isTempMessageId(msg._id || msg.id || '');
}

export interface ReconcileOptions<T> {
  getId: (item: T) => string;
  getClientId: (item: T) => string | null;
  merge?: (existing: T, incoming: T) => T;
}

/**
 * 将后端返回的真实消息或 Realtime 推送的消息合入列表：
 * - 若已存在相同真实 ID 或相同 clientMsgId（乐观临时消息），原地替换，避免重复与闪烁
 * - 若两者都不存在，则追加到末尾
 */
export function reconcileIncomingMessage<T>(
  list: readonly T[],
  incoming: T,
  options: ReconcileOptions<T>
): T[] {
  const incomingId = options.getId(incoming);
  const incomingClientId = options.getClientId(incoming);

  const matchIdx = list.findIndex((item) => {
    const id = options.getId(item);
    if (incomingId && id === incomingId) return true;
    if (incomingClientId) {
      const itemClientId = options.getClientId(item);
      if (itemClientId && itemClientId === incomingClientId) return true;
    }
    return false;
  });

  if (matchIdx === -1) {
    return [...list, incoming];
  }

  const existing = list[matchIdx];
  const merged = options.merge ? options.merge(existing, incoming) : incoming;
  if (merged === existing) return list as T[];
  const next = [...list];
  next[matchIdx] = merged;
  return next;
}

/**
 * 发送失败时移除对应的乐观临时消息（按临时 ID 或 clientMsgId 匹配）
 */
export function removeOptimisticMessage<T>(
  list: readonly T[],
  targetTempId: string,
  targetClientMsgId: string,
  options: Pick<ReconcileOptions<T>, 'getId' | 'getClientId'>
): T[] {
  return list.filter((item) => {
    const id = options.getId(item);
    if (targetTempId && id === targetTempId) return false;
    if (targetClientMsgId) {
      const itemClientId = options.getClientId(item);
      if (itemClientId && itemClientId === targetClientMsgId) return false;
    }
    return true;
  });
}
