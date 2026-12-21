// client/src/lib/oauthFlowHelpers.ts
// 纯函数模块：OAuth 回调暂存/去重缓冲区、敏感 URL 脱敏、超时/取消恢复状态机判定与友好错误文案

import type { ParsedOAuthParams } from './authRedirect';

export const PENDING_OAUTH_FLOW_KEY = 'omnige_pending_oauth_flow_v1';
export const PENDING_OAUTH_CALLBACK_KEY = 'omnige_pending_oauth_callback_v1';
export const OAUTH_PENDING_TIMEOUT_MS = 120_000; // 等待外部浏览器回跳最大 2 分钟
export const OAUTH_START_TIMEOUT_MS = 15_000; // 发起 OAuth / 打开浏览器请求超时 15 秒
export const OAUTH_CALLBACK_EXCHANGE_TIMEOUT_MS = 15_000; // code 换取 session 超时 15 秒
export const OAUTH_RESUME_GRACE_MS = 1_800; // 回到前台后等待 appUrlOpen 回调的宽限期

export type OAuthFlowMode = 'native' | 'popup' | 'redirect';

export interface PendingOAuthFlowState {
  provider: 'github' | 'discord' | 'google';
  mode: OAuthFlowMode;
  startedAt: number;
  url?: string;
  popupBlocked?: boolean;
  browserReturnedAt?: number;
}

export interface StagedCallbackEntry {
  url: string;
  stagedAt: number;
  source?: string;
}

export type ResumeRecoveryAction =
  | 'none'
  | 'authenticated'
  | 'await-callback'
  | 'cancelled-or-returned'
  | 'timed-out';

const REDACTED_PARAM_NAMES = new Set([
  'code',
  'token_hash',
  'access_token',
  'refresh_token',
  'id_token',
  'provider_token',
  'provider_refresh_token',
  'state',
  'nonce',
  'token',
  'secret',
]);

/**
 * 将包含 OAuth 回调参数的 URL 脱敏后再写入客户端运行日志：
 * 保留 scheme / host / pathname、error / error_description 及参数名，
 * 但将 code / access_token / refresh_token / state 等敏感值替换为 [REDACTED]。
 */
export function sanitizeOAuthUrlForLog(rawUrl: string | null | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  const redactParams = (rawPart: string): string => {
    if (!rawPart) return '';
    const params = new URLSearchParams(rawPart);
    const next = new URLSearchParams();
    for (const [k, v] of params.entries()) {
      if (REDACTED_PARAM_NAMES.has(k.toLowerCase())) {
        next.set(k, v ? '[REDACTED]' : '');
      } else {
        next.set(k, v.length > 120 ? `${v.slice(0, 120)}...` : v);
      }
    }
    return next.toString();
  };

  try {
    const hashIdx = trimmed.indexOf('#');
    const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    const hashRaw = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : '';
    const queryIdx = withoutHash.indexOf('?');
    const base = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
    const queryRaw = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : '';

    const safeQuery = redactParams(queryRaw);
    const safeHash = redactParams(hashRaw);
    return `${base}${safeQuery ? `?${safeQuery}` : ''}${safeHash ? `#${safeHash}` : ''}`;
  } catch {
    return '[UNPARSEABLE_URL]';
  }
}

export function hasOAuthCallbackCredentials(params: ParsedOAuthParams): boolean {
  return Boolean(
    params.code ||
      params.tokenHash ||
      (params.accessToken && params.refreshToken) ||
      params.error
  );
}

export function isAuthCallbackUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const lower = rawUrl.trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('://auth/callback') ||
    lower.includes('://auth/reset-password') ||
    lower.includes('/auth/callback') ||
    lower.includes('/auth/reset-password')
  );
}

export function formatOAuthErrorMessage(
  error: string | null | undefined,
  description?: string | null
): string {
  const errCode = (error || '').trim().toLowerCase();
  const rawDesc = (description || '').trim();
  const descLower = rawDesc.toLowerCase();

  if (
    errCode === 'access_denied' ||
    descLower.includes('cancel') ||
    descLower.includes('denied')
  ) {
    return '未完成授权或已取消，可重新发起登录';
  }
  if (
    errCode === 'invalid_grant' ||
    descLower.includes('expired') ||
    descLower.includes('code verifier') ||
    descLower.includes('already used')
  ) {
    return '授权凭据已过期或已使用，请返回登录页重新发起登录';
  }
  if (descLower.includes('network') || descLower.includes('timeout')) {
    return '网络波动或授权校验超时，请检查网络后重试';
  }
  if (rawDesc) {
    try {
      return decodeURIComponent(rawDesc.replace(/\+/g, ' '));
    } catch {
      return rawDesc;
    }
  }
  if (error) return error;
  return '认证回调处理失败，请返回登录页重试';
}

export function isPendingOAuthFlowExpired(
  flow: PendingOAuthFlowState | null | undefined,
  now: number = Date.now(),
  timeoutMs: number = OAUTH_PENDING_TIMEOUT_MS
): boolean {
  if (!flow || !Number.isFinite(flow.startedAt)) return true;
  return now - flow.startedAt >= timeoutMs;
}

export function parsePendingOAuthFlow(
  raw: string | null | undefined,
  now: number = Date.now(),
  timeoutMs: number = OAUTH_PENDING_TIMEOUT_MS
): PendingOAuthFlowState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingOAuthFlowState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.provider !== 'github' && parsed.provider !== 'discord' && parsed.provider !== 'google') ||
      (parsed.mode !== 'native' && parsed.mode !== 'popup' && parsed.mode !== 'redirect') ||
      typeof parsed.startedAt !== 'number' ||
      !Number.isFinite(parsed.startedAt)
    ) {
      return null;
    }
    const flow: PendingOAuthFlowState = {
      provider: parsed.provider,
      mode: parsed.mode,
      startedAt: parsed.startedAt,
      url: typeof parsed.url === 'string' ? parsed.url : undefined,
      popupBlocked: Boolean(parsed.popupBlocked),
      browserReturnedAt:
        typeof parsed.browserReturnedAt === 'number' && Number.isFinite(parsed.browserReturnedAt)
          ? parsed.browserReturnedAt
          : undefined,
    };
    if (isPendingOAuthFlowExpired(flow, now, timeoutMs + 60_000)) {
      return null;
    }
    return flow;
  } catch {
    return null;
  }
}

export function decideResumeRecoveryAction(params: {
  flow: PendingOAuthFlowState | null;
  hasSession: boolean;
  hasPendingCallback: boolean;
  now?: number;
  timeoutMs?: number;
}): ResumeRecoveryAction {
  if (params.hasSession) {
    return 'authenticated';
  }
  if (!params.flow) {
    return 'none';
  }
  if (params.hasPendingCallback) {
    return 'await-callback';
  }
  const now = params.now ?? Date.now();
  const timeoutMs = params.timeoutMs ?? OAUTH_PENDING_TIMEOUT_MS;
  if (isPendingOAuthFlowExpired(params.flow, now, timeoutMs)) {
    return 'timed-out';
  }
  if (params.flow.mode === 'native') {
    return 'cancelled-or-returned';
  }
  return 'none';
}

/**
 * 纯内存回调暂存与已消费去重缓冲区：
 * - 防止冷启动 appUrlOpen 早于 React Router 挂载导致丢回调
 * - 防止冷启动 getLaunchUrl 与运行时 appUrlOpen 重复消费同一回调 URL
 */
export function createPendingCallbackBuffer(options?: {
  ttlMs?: number;
  consumedTtlMs?: number;
  maxConsumed?: number;
}) {
  const ttlMs = options?.ttlMs ?? 60_000;
  const consumedTtlMs = options?.consumedTtlMs ?? 5 * 60_000;
  const maxConsumed = options?.maxConsumed ?? 50;

  let pending: StagedCallbackEntry | null = null;
  const consumed = new Map<string, number>();

  const pruneConsumed = (now: number) => {
    for (const [key, at] of consumed.entries()) {
      if (now - at >= consumedTtlMs) {
        consumed.delete(key);
      }
    }
    while (consumed.size > maxConsumed) {
      const oldest = consumed.keys().next().value;
      if (oldest === undefined) break;
      consumed.delete(oldest);
    }
  };

  return {
    stage(rawUrl: string | null | undefined, source?: string, now: number = Date.now()): boolean {
      if (!rawUrl || typeof rawUrl !== 'string') return false;
      const trimmed = rawUrl.trim();
      if (!trimmed) return false;
      pruneConsumed(now);

      if (consumed.has(trimmed)) {
        return false;
      }
      if (pending && pending.url === trimmed && now - pending.stagedAt < ttlMs) {
        return false;
      }
      pending = { url: trimmed, stagedAt: now, source };
      return true;
    },

    peek(now: number = Date.now()): StagedCallbackEntry | null {
      if (!pending) return null;
      if (now - pending.stagedAt >= ttlMs) {
        pending = null;
        return null;
      }
      return { ...pending };
    },

    consume(rawUrl?: string | null, now: number = Date.now()): StagedCallbackEntry | null {
      pruneConsumed(now);
      const target = rawUrl?.trim();
      if (target) {
        consumed.set(target, now);
        if (pending && pending.url === target) {
          const entry = { ...pending };
          pending = null;
          return entry;
        }
        return { url: target, stagedAt: now };
      }
      if (!pending) return null;
      if (now - pending.stagedAt >= ttlMs) {
        pending = null;
        return null;
      }
      const entry = { ...pending };
      consumed.set(entry.url, now);
      pending = null;
      return entry;
    },

    isConsumed(rawUrl: string | null | undefined, now: number = Date.now()): boolean {
      if (!rawUrl || typeof rawUrl !== 'string') return false;
      pruneConsumed(now);
      return consumed.has(rawUrl.trim());
    },

    clear(): void {
      pending = null;
    },
  };
}

/**
 * 清理当前 URL 中的敏感 OAuth query/hash 残留，防止刷新或返回键重放旧授权码
 */
export function buildCleanedCallbackPath(
  pathname: string,
  search: string = '',
  hash: string = ''
): string {
  const safePathname = pathname || '/auth/callback';
  const stripParams = (rawPart: string): string => {
    if (!rawPart) return '';
    const params = new URLSearchParams(rawPart.startsWith('?') || rawPart.startsWith('#') ? rawPart.slice(1) : rawPart);
    for (const key of Array.from(params.keys())) {
      const lower = key.toLowerCase();
      if (
        REDACTED_PARAM_NAMES.has(lower) ||
        lower === 'error' ||
        lower === 'error_description' ||
        lower === 'error_code'
      ) {
        params.delete(key);
      }
    }
    return params.toString();
  };

  const nextSearch = stripParams(search);
  const nextHash = stripParams(hash);
  return `${safePathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash ? `#${nextHash}` : ''}`;
}
