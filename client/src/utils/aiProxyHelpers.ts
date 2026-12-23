// client/src/utils/aiProxyHelpers.ts
// 纯逻辑工具：AI 代理脱敏诊断、配额/速率限制解析、准确错误文案与串行限流队列

export type AiKeySource = 'byok' | 'system' | 'unknown';
export type AiKeyField = 'gemini_api_key' | 'gemini_api_keys' | 'env' | 'none';
export type AiQuotaKind = 'rpm' | 'rpd' | 'zero_limit' | 'unknown';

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
 * 区分临时每分钟限流（RPM）、每日配额耗尽（RPD）与限额为 0（不可重试）
 */
export function classifyQuotaError(message?: string | null): AiQuotaKind {
  const normalized = (message || '').toLowerCase();
  if (!normalized) return 'unknown';

  if (
    /limit\s*[:=]?\s*0\b/.test(normalized) ||
    normalized.includes('billing') && normalized.includes('disabled')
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
 * 从 Retry-After 响应头或上游错误文案中解析建议等待毫秒数
 */
export function parseRetryAfterMs(params: {
  retryAfterHeader?: string | null;
  message?: string | null;
  maxMs?: number;
}): number | null {
  const maxMs = params.maxMs ?? 60_000;
  const clamp = (ms: number): number => Math.max(0, Math.min(Math.round(ms), maxMs));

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
    actionHint = '该密钥所在项目对应模型免费额度为 0，请在 AI Studio 核查密钥所属项目或切换模型。';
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
 */
export function shouldRetryGroupAiRateLimit(params: {
  quotaKind?: AiQuotaKind;
  attempt: number;
  maxRetries?: number;
  retryAfterMs?: number | null;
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
  if (typeof params.retryAfterMs === 'number' && params.retryAfterMs > maxWaitMs) {
    return { retry: false, waitMs: 0 };
  }

  const waitMs =
    typeof params.retryAfterMs === 'number' && params.retryAfterMs > 0
      ? Math.min(Math.max(params.retryAfterMs, 1_500), maxWaitMs)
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
