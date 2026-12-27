// client/src/utils/aiProxyHelpers.ts
// 纯逻辑工具：AI 代理脱敏诊断、结构化配额/速率限制解析、单模型回落判定与串行限流队列

export type AiKeySource = 'byok' | 'system' | 'unknown';
export type AiKeyField = 'gemini_api_key' | 'gemini_api_keys' | 'env' | 'none';
export type AiQuotaKind = 'rpm' | 'rpd' | 'zero_limit' | 'unknown';

export interface AiQuotaDetailInfo {
  upstreamStatus?: string | null;
  upstreamCode?: number | null;
  quotaId?: string | null;
  quotaMetric?: string | null;
  quotaValue?: string | null;
  quotaDimensions?: Record<string, string> | null;
  retryDelayMs?: number | null;
  projectNumber?: string | null;
  isBillingDisabled?: boolean;
  isModelScoped?: boolean;
  isProjectWideLimit?: boolean;
}

export interface AiFallbackAttemptSummary {
  model: string;
  status: number;
  quotaKind?: AiQuotaKind;
  quotaId?: string | null;
  retryAfterMs?: number | null;
}

export interface AiDiagnosticMeta {
  code?: string;
  keySource?: AiKeySource;
  keyField?: AiKeyField;
  keyHint?: string;
  usedByok?: boolean;
  byokOnly?: boolean;
  model?: string;
  projectNumber?: string | null;
  retryAfterMs?: number | null;
  quotaKind?: AiQuotaKind;
  quotaId?: string | null;
  quotaMetric?: string | null;
  quotaValue?: string | null;
  upstreamStatus?: string | null;
  fallbackAttempts?: AiFallbackAttemptSummary[];
  status?: number;
}

/**
 * 仅保留密钥末尾 4 位作为脱敏排查标识，严禁输出完整密钥或长前缀
 */
export function maskKeyHint(rawKey?: string | null): string {
  const clean = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!clean) return '';
  if (clean.length <= 6) return '****';
  return `...${clean.slice(-4)}`;
}

/**
 * 对错误详情进行脱敏与长度截断，确保不回显任何 API Key
 */
export function sanitizeDiagnosticText(
  text?: string | null,
  secretToRedact?: string | null,
  maxLen = 320
): string {
  let clean = typeof text === 'string' ? text.trim() : '';
  if (!clean) return '';
  if (secretToRedact && secretToRedact.trim().length >= 8) {
    clean = clean.split(secretToRedact.trim()).join('[REDACTED_KEY]');
  }
  clean = clean
    .replace(/AIza[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED_KEY]');
  if (clean.length > maxLen) {
    return `${clean.slice(0, maxLen)}…`;
  }
  return clean;
}

/**
 * 从 Google Gemini 429 错误信息中提取实际被计费/限流的 Cloud project_number
 */
export function extractConsumerProjectNumber(message?: string | null): string | null {
  if (!message || typeof message !== 'string') return null;
  const match = message.match(/project_number\s*:\s*(\d+)/i);
  if (match?.[1]) return match[1];
  const altMatch = message.match(/projects\/(\d+)/i);
  return altMatch?.[1] || null;
}

/**
 * 解析 google.rpc.RetryInfo.retryDelay 格式（如 "12s" / "7.5s" / "800ms"）
 */
export function parseRetryDelayStringMs(raw?: string | null, maxMs = 60_000): number | null {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return null;
  const match = text.match(/^([\d.]+)\s*(ms|s|sec|seconds?)$/i);
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) return null;
  const unit = match[2].toLowerCase();
  const ms = unit === 'ms' ? value : value * 1000;
  return Math.max(0, Math.min(Math.round(ms), maxMs));
}

/**
 * 从上游 Gemini JSON 错误体中提取结构化配额字段（error.details[]）
 */
export function extractUpstreamQuotaDetails(
  errorPayload: unknown,
  maxRetryMs = 60_000
): AiQuotaDetailInfo {
  if (!errorPayload || typeof errorPayload !== 'object') {
    return {};
  }
  const root = errorPayload as Record<string, unknown>;
  const errObj =
    root.error && typeof root.error === 'object'
      ? (root.error as Record<string, unknown>)
      : root;

  const upstreamStatus =
    typeof errObj.status === 'string' && errObj.status.trim() ? errObj.status.trim() : null;
  const upstreamCode =
    typeof errObj.code === 'number' && Number.isFinite(errObj.code) ? errObj.code : null;
  const message = typeof errObj.message === 'string' ? errObj.message : '';

  let quotaId: string | null = null;
  let quotaMetric: string | null = null;
  let quotaValue: string | null = null;
  let quotaDimensions: Record<string, string> | null = null;
  let retryDelayMs: number | null = null;
  let projectNumber = extractConsumerProjectNumber(message);
  let isBillingDisabled = /billing.*disabled|disabled.*billing/i.test(message);

  const details = Array.isArray(errObj.details) ? errObj.details : [];
  for (const rawDetail of details) {
    if (!rawDetail || typeof rawDetail !== 'object') continue;
    const d = rawDetail as Record<string, unknown>;

    if (typeof d.retryDelay === 'string' && retryDelayMs === null) {
      retryDelayMs = parseRetryDelayStringMs(d.retryDelay, maxRetryMs);
    }

    if (typeof d.reason === 'string' && /billing.*disabled/i.test(d.reason)) {
      isBillingDisabled = true;
    }

    if (d.metadata && typeof d.metadata === 'object') {
      const meta = d.metadata as Record<string, unknown>;
      if (!projectNumber) {
        const consumer =
          (typeof meta.consumer === 'string' && meta.consumer) ||
          (typeof meta.project_number === 'string' && meta.project_number) ||
          '';
        if (consumer) {
          projectNumber = extractConsumerProjectNumber(consumer) || (/^\d+$/.test(consumer) ? consumer : null);
        }
      }
      if (!quotaMetric && typeof meta.quota_metric === 'string' && meta.quota_metric.trim()) {
        quotaMetric = meta.quota_metric.trim();
      }
      if (!quotaId && typeof meta.quota_limit === 'string' && meta.quota_limit.trim()) {
        quotaId = meta.quota_limit.trim();
      }
      if (!quotaValue && typeof meta.quota_limit_value === 'string' && meta.quota_limit_value.trim()) {
        quotaValue = meta.quota_limit_value.trim();
      }
    }

    const violations = Array.isArray(d.violations) ? d.violations : [];
    for (const rawV of violations) {
      if (!rawV || typeof rawV !== 'object') continue;
      const v = rawV as Record<string, unknown>;
      if (!quotaId && typeof v.quotaId === 'string' && v.quotaId.trim()) {
        quotaId = v.quotaId.trim();
      }
      if (!quotaMetric && typeof v.quotaMetric === 'string' && v.quotaMetric.trim()) {
        quotaMetric = v.quotaMetric.trim();
      }
      if (!quotaValue && (typeof v.quotaValue === 'string' || typeof v.quotaValue === 'number')) {
        const val = String(v.quotaValue).trim();
        if (val) quotaValue = val;
      }
      if (!projectNumber && typeof v.subject === 'string') {
        projectNumber = extractConsumerProjectNumber(v.subject);
      }
      if (!quotaDimensions && v.quotaDimensions && typeof v.quotaDimensions === 'object') {
        const dims: Record<string, string> = {};
        for (const [k, val] of Object.entries(v.quotaDimensions as Record<string, unknown>)) {
          if (typeof val === 'string' && val.trim()) {
            dims[k] = val.trim();
          }
        }
        if (Object.keys(dims).length > 0) {
          quotaDimensions = dims;
        }
      }
    }
  }

  const combinedQuotaRef = `${quotaId || ''} ${quotaMetric || ''}`.toLowerCase();
  const hasModelDim = Boolean(quotaDimensions && quotaDimensions.model);
  const mentionsPerModel =
    combinedQuotaRef.includes('permodel') ||
    combinedQuotaRef.includes('per_model') ||
    combinedQuotaRef.includes('model');
  const mentionsPerProject =
    combinedQuotaRef.includes('perproject') || combinedQuotaRef.includes('per_project');

  const isModelScoped = hasModelDim || mentionsPerModel;
  const isProjectWideLimit =
    isBillingDisabled || (!isModelScoped && mentionsPerProject && quotaValue !== '0');

  return {
    upstreamStatus,
    upstreamCode,
    quotaId,
    quotaMetric,
    quotaValue,
    quotaDimensions,
    retryDelayMs,
    projectNumber,
    isBillingDisabled,
    isModelScoped,
    isProjectWideLimit,
  };
}

/**
 * 区分临时每分钟限流（RPM）、每日配额耗尽（RPD）与限额为 0（不可重试）
 * 优先基于上游 error.details 结构化字段判定，避免把所有 RESOURCE_EXHAUSTED 笼统归为 rpm
 */
export function classifyQuotaError(
  message?: string | null,
  details?: AiQuotaDetailInfo | null
): AiQuotaKind {
  if (details?.isBillingDisabled) {
    return 'zero_limit';
  }
  if (details?.quotaValue != null && Number(details.quotaValue) === 0) {
    return 'zero_limit';
  }

  const structuredRef = `${details?.quotaId || ''} ${details?.quotaMetric || ''}`.toLowerCase();
  if (structuredRef.trim()) {
    if (
      structuredRef.includes('perday') ||
      structuredRef.includes('per_day') ||
      structuredRef.includes('daily') ||
      /\brpd\b/.test(structuredRef)
    ) {
      return 'rpd';
    }
    if (
      structuredRef.includes('perminute') ||
      structuredRef.includes('per_minute') ||
      /\brpm\b/.test(structuredRef)
    ) {
      return 'rpm';
    }
  }

  const normalized = (message || '').toLowerCase();
  if (!normalized) return 'unknown';

  if (
    /limit\s*[:=]?\s*0\b/.test(normalized) ||
    (normalized.includes('billing') && normalized.includes('disabled'))
  ) {
    return 'zero_limit';
  }
  if (
    normalized.includes('per day') ||
    normalized.includes('daily') ||
    normalized.includes('perday') ||
    normalized.includes('rpd')
  ) {
    return 'rpd';
  }
  if (
    normalized.includes('per minute') ||
    normalized.includes('perminute') ||
    normalized.includes('rpm') ||
    normalized.includes('rate limit') ||
    normalized.includes('too many requests') ||
    normalized.includes('resource_exhausted')
  ) {
    return 'rpm';
  }
  return 'unknown';
}

/**
 * 判定遇到 429 时是否允许回落至 MODEL_FALLBACK_CHAIN 中的下一个备用模型
 * - 鉴权失败 (401/403) 或计费停用 / 明确无模型维度的项目级限流：立即终止
 * - 单模型限额为 0、按模型计算的 RPM/RPD、或其他未标明项目级封锁的 429：允许继续尝试备用模型
 */
export function shouldFallbackToNextModelOnRateLimit(params: {
  status: number;
  quotaKind: AiQuotaKind;
  details?: AiQuotaDetailInfo | null;
}): boolean {
  if (params.status !== 429) return false;
  if (params.details?.isBillingDisabled) return false;
  if (params.details?.isProjectWideLimit) return false;
  if (params.quotaKind === 'zero_limit') return true;
  if (params.details?.isModelScoped) return true;
  return true;
}

/**
 * 从 Retry-After 响应头、error.details.retryDelay 或上游错误文案中解析建议等待毫秒数
 */
export function parseRetryAfterMs(params: {
  retryAfterHeader?: string | null;
  message?: string | null;
  retryDelayMs?: number | null;
  maxMs?: number;
}): number | null {
  const maxMs = params.maxMs ?? 60_000;
  const clamp = (ms: number): number => Math.max(0, Math.min(Math.round(ms), maxMs));

  if (typeof params.retryDelayMs === 'number' && Number.isFinite(params.retryDelayMs) && params.retryDelayMs >= 0) {
    return clamp(params.retryDelayMs);
  }

  const header = (params.retryAfterHeader || '').trim();
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return clamp(seconds * 1000);
    }
    const targetTs = Date.parse(header);
    if (!Number.isNaN(targetTs)) {
      return clamp(targetTs - Date.now());
    }
  }

  const msg = params.message || '';
  if (msg) {
    const retryInMatch = msg.match(/(?:retry in|please retry in|try again in)\s+([\d.]+)\s*(ms|s|sec|seconds?)?/i);
    if (retryInMatch?.[1]) {
      const value = Number(retryInMatch[1]);
      if (Number.isFinite(value) && value >= 0) {
        const unit = (retryInMatch[2] || 's').toLowerCase();
        return clamp(unit === 'ms' ? value : value * 1000);
      }
    }
  }

  return null;
}

export interface FormatAiRateLimitInput {
  keySource?: AiKeySource;
  keyHint?: string;
  keyField?: AiKeyField;
  model?: string;
  projectNumber?: string | null;
  quotaKind?: AiQuotaKind;
  quotaId?: string | null;
  quotaMetric?: string | null;
  quotaValue?: string | null;
  retryAfterMs?: number | null;
  rawMessage?: string;
  byokOnly?: boolean;
}

/**
 * 构造准确区分 BYOK / 系统默认密钥来源的限流提示文案
 */
export function formatAiRateLimitMessage(input: FormatAiRateLimitInput): string {
  const resolvedSource: AiKeySource =
    input.keySource === 'byok' || input.keySource === 'system'
      ? input.keySource
      : input.byokOnly
      ? 'byok'
      : 'unknown';

  const sourceLabel =
    resolvedSource === 'byok'
      ? `个人 API 密钥${input.keyHint ? `（尾号 ${input.keyHint}）` : ''}`
      : resolvedSource === 'system'
      ? `系统默认密钥${input.keyHint ? `（尾号 ${input.keyHint}）` : ''}`
      : `当前 AI 密钥${input.keyHint ? `（尾号 ${input.keyHint}）` : ''}`;

  const metaParts: string[] = [];
  if (input.model) {
    metaParts.push(`模型：${input.model}`);
  }
  if (input.projectNumber) {
    metaParts.push(`项目编号：${input.projectNumber}`);
  }
  if (input.quotaId) {
    metaParts.push(`配额项：${input.quotaId}`);
  } else if (input.quotaMetric) {
    metaParts.push(`配额指标：${input.quotaMetric}`);
  }
  if (input.quotaValue != null && input.quotaValue !== '') {
    metaParts.push(`限额：${input.quotaValue}`);
  }
  const metaText = metaParts.length > 0 ? `（${metaParts.join('，')}）` : '';

  const quotaKind = input.quotaKind ?? classifyQuotaError(input.rawMessage);
  const waitSec =
    typeof input.retryAfterMs === 'number' && input.retryAfterMs > 0
      ? Math.max(1, Math.ceil(input.retryAfterMs / 1000))
      : null;

  let actionHint = waitSec ? `建议约 ${waitSec} 秒后重试。` : '请稍后重试。';
  if (quotaKind === 'rpd') {
    actionHint = '今日配额已用尽，请等待次日重置或更换密钥。';
  } else if (quotaKind === 'zero_limit') {
    actionHint = '该密钥所在项目对应模型免费额度为 0（或计费未启用），请在 AI Studio 核查密钥所属项目或切换模型。';
  } else if (quotaKind === 'rpm') {
    actionHint = `${waitSec ? `建议约 ${waitSec} 秒后重试` : '请稍后重试'}；若使用免费层级，可在 BYOK 设置中改用配额更高的 Flash Lite 模型（如 gemini-3.5-flash-lite / gemini-3.1-flash-lite）。`;
  }

  const mismatchHint =
    resolvedSource === 'byok' && input.projectNumber
      ? '请核对“设置 → 个人 API Key”中保存的密钥是否与上述项目编号一致。'
      : '';

  const detail = (input.rawMessage || '').trim();
  const detailSuffix = detail ? `\n详情：${detail}` : '';

  return `${sourceLabel}${metaText}触发速率或配额限制。${actionHint}${mismatchHint}${detailSuffix}`;
}

/**
 * 判定群聊 AI 429 是否允许执行有限次退避重试
 * - 超过重试上限、RPD / zero_limit / 无明确等待时间的未知 429 一律放弃重试
 * - 若服务端已经完成 ≥ 2 个模型的 429 回落尝试，不再叠加客户端重试以免放大请求数
 */
export function shouldRetryGroupAiRateLimit(params: {
  quotaKind?: AiQuotaKind;
  attempt: number;
  maxRetries?: number;
  retryAfterMs?: number | null;
  fallbackAttemptsCount?: number;
  requireRetryAfter?: boolean;
  defaultWaitMs?: number;
  maxWaitMs?: number;
}): { retry: boolean; waitMs: number } {
  const maxRetries = params.maxRetries ?? 1;
  const maxWaitMs = params.maxWaitMs ?? 15_000;
  const defaultWaitMs = params.defaultWaitMs ?? 6_000;

  if (params.attempt >= maxRetries) {
    return { retry: false, waitMs: 0 };
  }
  if (params.quotaKind === 'rpd' || params.quotaKind === 'zero_limit') {
    return { retry: false, waitMs: 0 };
  }
  if ((params.fallbackAttemptsCount ?? 0) >= 2) {
    return { retry: false, waitMs: 0 };
  }
  const hasValidRetryAfter = typeof params.retryAfterMs === 'number' && params.retryAfterMs > 0;
  if (params.requireRetryAfter && !hasValidRetryAfter) {
    return { retry: false, waitMs: 0 };
  }
  if (params.quotaKind === 'unknown' && !hasValidRetryAfter) {
    return { retry: false, waitMs: 0 };
  }
  if (typeof params.retryAfterMs === 'number' && params.retryAfterMs > maxWaitMs) {
    return { retry: false, waitMs: 0 };
  }

  const waitMs = hasValidRetryAfter
    ? Math.min(Math.max(params.retryAfterMs as number, 1_500), maxWaitMs)
    : Math.min(defaultWaitMs, maxWaitMs);

  return { retry: true, waitMs };
}

/**
 * 创建带最小间隔的串行异步执行队列：
 * - 空闲时首个请求零延迟立即执行
 * - 连续/并发触发时自动排队，确保两次请求开始时间至少间隔 minIntervalMs
 */
export function createSerializedRateLimitedRunner(options?: {
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}) {
  const minIntervalMs = Math.max(0, options?.minIntervalMs ?? 4_500);
  const now = options?.now ?? (() => Date.now());
  const sleep =
    options?.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }));

  let tail: Promise<unknown> = Promise.resolve();
  let lastStartedAt = 0;

  return function run<T>(task: () => Promise<T>): Promise<T> {
    const next = tail
      .catch(() => undefined)
      .then(async () => {
        if (lastStartedAt > 0 && minIntervalMs > 0) {
          const elapsed = now() - lastStartedAt;
          if (elapsed < minIntervalMs) {
            await sleep(minIntervalMs - elapsed);
          }
        }
        lastStartedAt = now();
        return task();
      });
    tail = next.catch(() => undefined);
    return next;
  };
}

export const AI_PROXY_SAME_ORIGIN_PATH = '/api/supabase-functions/ai-proxy';

/**
 * 判断当前运行环境是否需要通过同源服务端代理转发 ai-proxy 请求。
 * 仅在 AI Studio Preview / Cloud Run (*.run.app) 的 HTTPS 浏览器环境启用，
 * 避免上游已部署 Edge Function 尚未放行 *.run.app CORS Origin 时出现 preflight 拦截。
 */
export function shouldUseSameOriginEdgeProxy(
  hostname?: string,
  protocol?: string
): boolean {
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();
  const proto = (
    protocol ?? (typeof window !== 'undefined' ? window.location.protocol : '')
  )
    .trim()
    .toLowerCase();
  if (!host || proto !== 'https:') return false;
  return host.endsWith('.run.app');
}

/**
 * 解包 @supabase/supabase-js 的 FunctionsFetchError：
 * 其 error.message 固定为 "Failed to send a request to the Edge Function"，
 * 真正的底层异常（如 TimeoutError / TypeError: Failed to fetch）存储在 error.context 中。
 */
export function unwrapEdgeFunctionFetchError(error: unknown): {
  isFetchError: boolean;
  underlyingError: unknown;
  message: string;
} {
  if (!error || typeof error !== 'object') {
    return {
      isFetchError: false,
      underlyingError: error,
      message: typeof error === 'string' ? error : '',
    };
  }
  const rec = error as { name?: unknown; message?: unknown; context?: unknown };
  const name = typeof rec.name === 'string' ? rec.name : '';
  const message = typeof rec.message === 'string' ? rec.message : '';
  const isFetchError =
    name === 'FunctionsFetchError' ||
    message.toLowerCase().includes('failed to send a request to the edge function');

  if (!isFetchError) {
    return { isFetchError: false, underlyingError: error, message };
  }

  const ctx = rec.context;
  const hasErrorLikeContext =
    ctx instanceof Error ||
    (Boolean(ctx) &&
      typeof ctx === 'object' &&
      !('json' in (ctx as Record<string, unknown>)) &&
      ('message' in (ctx as Record<string, unknown>) ||
        'code' in (ctx as Record<string, unknown>) ||
        'name' in (ctx as Record<string, unknown>)));

  if (hasErrorLikeContext) {
    const ctxMsg =
      ctx instanceof Error
        ? ctx.message
        : typeof (ctx as { message?: unknown }).message === 'string'
        ? String((ctx as { message?: unknown }).message)
        : '';
    return {
      isFetchError: true,
      underlyingError: ctx,
      message: ctxMsg || message,
    };
  }

  return {
    isFetchError: true,
    underlyingError: error,
    message,
  };
}

