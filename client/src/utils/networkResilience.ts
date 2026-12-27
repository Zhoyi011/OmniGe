// client/src/utils/networkResilience.ts
// Capacitor / FydeOS 安卓子系统与模拟器网络容错：超时、幂等重试与中文错误分类

export type NetworkErrorKind =
  | 'offline'
  | 'timeout'
  | 'cors-or-network'
  | 'server-error'
  | 'unknown';

export interface FetchResilienceOptions {
  timeoutMs?: number;
  functionTimeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
}

const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);

export function resolveRequestTimeoutMs(
  input: RequestInfo | URL,
  defaultTimeoutMs: number,
  functionTimeoutMs?: number
): number {
  if (typeof functionTimeoutMs === 'number' && functionTimeoutMs > defaultTimeoutMs) {
    try {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      if (/\/functions\/v1\//i.test(rawUrl)) {
        return functionTimeoutMs;
      }
    } catch {
      // fall back to defaultTimeoutMs
    }
  }
  return defaultTimeoutMs;
}

export function stripTrailingSlashes(url: string): string {
  return (url || '').trim().replace(/\/+$/, '');
}

export function isRequestIdempotent(method?: string): boolean {
  return IDEMPOTENT_METHODS.has((method || 'GET').toUpperCase());
}

export function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: string; message?: string; code?: string };
  if (rec.code === 'REQUEST_TIMEOUT') return true;
  if (rec.name === 'TimeoutError') return true;
  const msg = String(rec.message || '').toLowerCase();
  return msg.includes('request timeout') || msg.includes('请求超时') || msg.includes('timed out');
}

export function classifyNetworkError(
  err: unknown,
  opts?: { online?: boolean; status?: number }
): { kind: NetworkErrorKind; message: string } {
  const online =
    opts?.online !== undefined
      ? opts.online
      : typeof navigator !== 'undefined'
      ? navigator.onLine !== false
      : true;

  if (!online) {
    return {
      kind: 'offline',
      message: '当前处于离线状态，请检查网络连接后重试',
    };
  }

  if (typeof opts?.status === 'number' && opts.status >= 500) {
    return {
      kind: 'server-error',
      message: `云端服务暂时异常（HTTP ${opts.status}），请稍后重试`,
    };
  }

  if (isTimeoutError(err)) {
    return {
      kind: 'timeout',
      message: '网络请求超时，请检查当前网络环境或稍后重试',
    };
  }

  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : String((err as { message?: unknown })?.message || '');
  const lower = rawMsg.toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('failed to send a request to the edge function') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('err_network') ||
    lower.includes('err_connection') ||
    lower.includes('err_name_not_resolved')
  ) {
    return {
      kind: 'cors-or-network',
      message: '网络连接失败（可能是网络波动、代理/DNS 异常或跨域拦截），请检查后重试',
    };
  }

  return {
    kind: 'unknown',
    message: rawMsg || '网络请求异常，请稍后重试',
  };
}

function createTimeoutError(timeoutMs: number): Error {
  const err = new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`) as Error & {
    code?: string;
  };
  err.name = 'TimeoutError';
  err.code = 'REQUEST_TIMEOUT';
  return err;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function combineSignals(
  externalSignal: AbortSignal | null | undefined,
  timeoutMs: number
): { signal: AbortSignal; didTimeout: () => boolean; cleanup: () => void } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(createTimeoutError(timeoutMs));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

/**
 * 带超时保护与有限幂等重试的 fetch 包装器：
 * - 所有请求都会绑定超时中止（默认 15s），避免模拟器/子系统休眠唤醒后请求无限挂起；
 * - 仅对 GET/HEAD/OPTIONS 幂等请求在瞬时网络错误或 502/503/504 时重试（默认 1 次）；
 * - POST/PUT/PATCH/DELETE 等变更请求绝不盲目自动重试，防止重复登录或重复发消息。
 */
export async function fetchWithTimeoutRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: FetchResilienceOptions
): Promise<Response> {
  const defaultTimeoutMs = Math.max(1000, options?.timeoutMs ?? 15_000);
  const timeoutMs = resolveRequestTimeoutMs(input, defaultTimeoutMs, options?.functionTimeoutMs);
  const fetchImpl = options?.fetchImpl ?? fetch;
  const method = extractRequestMethod(input, init);
  const canRetry = isRequestIdempotent(method);
  const maxRetries = canRetry ? Math.max(0, options?.retries ?? 1) : 0;
  const retryDelayMs = Math.max(50, options?.retryDelayMs ?? 350);
  const externalSignal = init?.signal;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const combined = combineSignals(externalSignal, timeoutMs);
    try {
      const response = await fetchImpl(input, {
        ...init,
        signal: combined.signal,
      });
      combined.cleanup();

      if (
        canRetry &&
        attempt < maxRetries &&
        RETRYABLE_STATUS_CODES.has(response.status)
      ) {
        await waitMs(retryDelayMs * (attempt + 1));
        continue;
      }
      return response;
    } catch (err) {
      combined.cleanup();
      if (externalSignal?.aborted) {
        throw err;
      }
      const normalizedErr = combined.didTimeout() ? createTimeoutError(timeoutMs) : err;
      lastError = normalizedErr;

      const online = options?.isOnline
        ? options.isOnline()
        : typeof navigator !== 'undefined'
        ? navigator.onLine !== false
        : true;

      if (!canRetry || !online || attempt >= maxRetries) {
        throw normalizedErr;
      }
      await waitMs(retryDelayMs * (attempt + 1));
    }
  }

  throw lastError ?? createTimeoutError(timeoutMs);
}

/**
 * 为 Supabase 客户端构造全局 resilient fetch，不影响外部显式 signal 取消语义。
 */
export function createSupabaseResilientFetch(
  options?: Pick<
    FetchResilienceOptions,
    'timeoutMs' | 'functionTimeoutMs' | 'retries' | 'retryDelayMs' | 'fetchImpl'
  >
): typeof fetch {
  return (input: RequestInfo | URL, init?: RequestInit) =>
    fetchWithTimeoutRetry(input, init, {
      timeoutMs: options?.timeoutMs ?? 15_000,
      functionTimeoutMs: options?.functionTimeoutMs,
      retries: options?.retries ?? 1,
      retryDelayMs: options?.retryDelayMs ?? 350,
      fetchImpl: options?.fetchImpl,
    });
}
