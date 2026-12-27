// client/src/utils/aiProxyClient.ts
import { getSupabasePublicConfig, supabase } from '../lib/supabase';
import {
  AI_PROXY_SAME_ORIGIN_PATH,
  type AiDiagnosticMeta,
  type AiKeyField,
  type AiKeySource,
  type AiQuotaKind,
  classifyQuotaError,
  extractConsumerProjectNumber,
  formatAiRateLimitMessage,
  parseRetryAfterMs,
  shouldUseSameOriginEdgeProxy,
  unwrapEdgeFunctionFetchError,
} from './aiProxyHelpers';
import { classifyNetworkError, fetchWithTimeoutRetry } from './networkResilience';

export class ByokRequiredError extends Error {
  readonly code = 'BYOK_REQUIRED';
  constructor(message = '使用 AI 功能前请先配置您自己的 AI API Key（仅消耗个人额度）') {
    super(message);
    this.name = 'ByokRequiredError';
  }
}

export class AiRateLimitError extends Error {
  readonly code = 'AI_RATE_LIMITED';
  readonly keySource: AiKeySource;
  readonly keyHint: string;
  readonly keyField: AiKeyField;
  readonly model: string;
  readonly projectNumber: string | null;
  readonly retryAfterMs: number | null;
  readonly quotaKind: AiQuotaKind;
  readonly quotaId: string | null;
  readonly quotaMetric: string | null;
  readonly quotaValue: string | null;
  readonly upstreamStatus: string | null;
  readonly fallbackAttempts: AiDiagnosticMeta['fallbackAttempts'];
  readonly rawMessage: string;

  constructor(message: string, meta: AiDiagnosticMeta & { rawMessage?: string } = {}) {
    super(message);
    this.name = 'AiRateLimitError';
    this.keySource = meta.keySource || 'unknown';
    this.keyHint = meta.keyHint || '';
    this.keyField = meta.keyField || 'none';
    this.model = meta.model || '';
    this.projectNumber = meta.projectNumber ?? null;
    this.retryAfterMs = meta.retryAfterMs ?? null;
    this.quotaKind = meta.quotaKind || 'unknown';
    this.quotaId = meta.quotaId ?? null;
    this.quotaMetric = meta.quotaMetric ?? null;
    this.quotaValue = meta.quotaValue ?? null;
    this.upstreamStatus = meta.upstreamStatus ?? null;
    this.fallbackAttempts = meta.fallbackAttempts;
    this.rawMessage = meta.rawMessage || '';
  }
}

export function isByokConfigurationError(message: string, code?: string, status?: number): boolean {
  if (
    code === 'AI_RATE_LIMITED' ||
    code === 'AI_UNAVAILABLE' ||
    code === 'AI_UPSTREAM_ERROR' ||
    code === 'BYOK_UPSTREAM_ERROR' ||
    code === 'SECRET_LOOKUP_FAILED' ||
    code === 'NO_KEYS'
  ) {
    return false;
  }
  if (code === 'BYOK_REQUIRED' || code === 'INVALID_API_KEY' || code === 'BYOK_INVALID') {
    return true;
  }
  if (status === 428) {
    return true;
  }
  const normalized = (message || '').toLowerCase();
  if (!normalized) return false;
  return (
    normalized.includes('api_key_invalid') ||
    normalized.includes('api key not valid') ||
    normalized.includes('invalid api key') ||
    normalized.includes('invalid_api_key') ||
    normalized.includes('incorrect api key') ||
    ((normalized.includes('未配置') || normalized.includes('请先配置') || normalized.includes('missing')) &&
      (normalized.includes('key') || normalized.includes('密钥'))) ||
    normalized.includes('密钥无效') ||
    normalized.includes('密钥已过期') ||
    normalized.includes('密钥鉴权失败')
  );
}

export interface AiProxyImageInput {
  url: string;
  mimeType?: string;
  label?: string;
}

export interface AiProxyMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  images?: AiProxyImageInput[];
}

export interface InvokeAiProxyOptions {
  messages: AiProxyMessage[];
  systemPrompt: string;
  byokOnly?: boolean;
  responseMimeType?: 'application/json' | 'text/plain';
  temperature?: number;
}

export interface InvokeAiProxyResponse {
  reply: string;
  provider: string;
  model: string;
  usedByok: boolean;
  keySource?: AiKeySource;
  keyHint?: string;
}

const MAX_CLIENT_PROMPT_CHARS = 23500;
const MAX_CLIENT_IMAGES = 4;

function sanitizeImages(images?: AiProxyImageInput[]): AiProxyImageInput[] | undefined {
  if (!Array.isArray(images) || images.length === 0) return undefined;
  const cleaned: AiProxyImageInput[] = [];
  const seen = new Set<string>();
  for (const img of images) {
    if (!img || typeof img.url !== 'string') continue;
    const url = img.url.trim();
    if (!/^https:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    cleaned.push({
      url,
      ...(typeof img.mimeType === 'string' && img.mimeType.trim()
        ? { mimeType: img.mimeType.trim() }
        : {}),
      ...(typeof img.label === 'string' && img.label.trim()
        ? { label: img.label.trim().slice(0, 80) }
        : {}),
    });
    if (cleaned.length >= MAX_CLIENT_IMAGES) break;
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function compactProxyMessages(messages: AiProxyMessage[], maxChars = MAX_CLIENT_PROMPT_CHARS): AiProxyMessage[] {
  const normalized = (messages || [])
    .map((m) => {
      const cleanImages = sanitizeImages(m.images);
      return {
        role: m.role,
        content: (m.content || '').trim(),
        ...(cleanImages ? { images: cleanImages } : {}),
      };
    })
    .filter((m) => m.content.length > 0 || (m.images && m.images.length > 0));

  if (normalized.length === 0) return [];

  let total = normalized.reduce((sum, m) => sum + m.content.length, 0);
  while (normalized.length > 1 && total > maxChars) {
    const removed = normalized.shift();
    total -= removed ? removed.content.length : 0;
  }

  if (normalized.length === 1 && normalized[0].content.length > maxChars) {
    normalized[0] = {
      role: normalized[0].role,
      content: normalized[0].content.slice(normalized[0].content.length - maxChars),
      ...(normalized[0].images ? { images: normalized[0].images } : {}),
    };
  }

  // 全局控制图片总数量上限，保留最近消息中的图片
  let remainingImages = MAX_CLIENT_IMAGES;
  for (let i = normalized.length - 1; i >= 0; i--) {
    const imgs = normalized[i].images;
    if (!imgs || imgs.length === 0) continue;
    if (remainingImages <= 0) {
      delete normalized[i].images;
    } else if (imgs.length > remainingImages) {
      normalized[i].images = imgs.slice(imgs.length - remainingImages);
      remainingImages = 0;
    } else {
      remainingImages -= imgs.length;
    }
  }

  return normalized;
}

function serializePromptFallback(messages: AiProxyMessage[], maxChars = MAX_CLIENT_PROMPT_CHARS): string {
  if (messages.length === 0) return '';
  if (messages.length === 1) {
    const m = messages[0];
    const base = m.content || (m.images?.length ? '请结合图片内容回复' : '');
    return base.slice(-maxChars);
  }
  const serialized = messages
    .map((m) => {
      const imgSuffix = m.images?.length ? ` [附带 ${m.images.length} 张安全图片]` : '';
      return `${m.role === 'assistant' ? '[AI]' : m.role === 'system' ? '[System]' : '[User]'}: ${m.content}${imgSuffix}`;
    })
    .join('\n\n');
  if (serialized.length <= maxChars) return serialized;
  return serialized.slice(serialized.length - maxChars);
}

export async function invokeAiProxy(options: InvokeAiProxyOptions): Promise<InvokeAiProxyResponse> {
  const compactedMessages = compactProxyMessages(options.messages);
  const cleanSystem = (options.systemPrompt || '').trim();
  const promptFallback = serializePromptFallback(compactedMessages);

  if (!promptFallback) {
    throw new Error('提示词不能为空');
  }

  const AI_PROXY_TIMEOUT_MS = 50_000;
  const requestBody = {
    messages: compactedMessages,
    systemPrompt: cleanSystem,
    prompt: promptFallback,
    ...(cleanSystem ? { systemInstruction: cleanSystem } : {}),
    byokOnly: options.byokOnly ?? true,
    responseMimeType: options.responseMimeType,
    temperature: options.temperature,
  };
  const useSameOriginProxy = shouldUseSameOriginEdgeProxy();
  const transportLabel = useSameOriginProxy ? 'same-origin-proxy' : 'direct';

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let data: {
    code?: string;
    error?: string;
    detail?: string;
    reply?: string;
    text?: string;
    provider?: string;
    model?: string;
    usedByok?: boolean;
    keySource?: AiKeySource;
    keyField?: AiKeyField;
    keyHint?: string;
    meta?: {
      provider?: string;
      modelUsed?: string;
      keySource?: AiKeySource;
      keyHint?: string;
    };
  } | null = null;
  let error: unknown = null;

  try {
    if (useSameOriginProxy) {
      const { key: supabaseKey } = getSupabasePublicConfig();
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const resp = await fetchWithTimeoutRetry(
        AI_PROXY_SAME_ORIGIN_PATH,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
        },
        { timeoutMs: AI_PROXY_TIMEOUT_MS, retries: 0 }
      );
      if (resp.ok) {
        data = await resp.json().catch(() => ({}));
      } else {
        error = {
          name: 'FunctionsHttpError',
          message: `Edge Function returned HTTP ${resp.status}`,
          context: resp,
        };
      }
    } else {
      const invokePromise = supabase.functions.invoke('ai-proxy', {
        body: requestBody,
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          const timeoutErr = new Error('AI 请求超时，请检查网络环境或稍后重试') as Error & {
            code?: string;
          };
          timeoutErr.name = 'TimeoutError';
          timeoutErr.code = 'REQUEST_TIMEOUT';
          reject(timeoutErr);
        }, AI_PROXY_TIMEOUT_MS);
      });
      const invokeResult = await Promise.race([invokePromise, timeoutPromise]);
      data = invokeResult.data;
      error = invokeResult.error;
    }
  } catch (err) {
    const classified = classifyNetworkError(err);
    console.warn('[ai-proxy] transport failed', {
      transport: transportLabel,
      kind: classified.kind,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw new Error(classified.message);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }

  if (error) {
    let parsedBody: {
      code?: string;
      error?: string;
      detail?: string;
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
      fallbackAttempts?: AiDiagnosticMeta['fallbackAttempts'];
    } | null = null;
    let httpStatus: number | undefined;
    let retryAfterHeader: string | null = null;
    try {
      const ctx = (
        error as {
          context?: {
            status?: number;
            headers?: { get?: (name: string) => string | null };
            json?: () => Promise<Record<string, unknown>>;
          };
        }
      ).context;
      if (typeof ctx?.status === 'number') {
        httpStatus = ctx.status;
      }
      if (ctx?.headers && typeof ctx.headers.get === 'function') {
        retryAfterHeader = ctx.headers.get('retry-after');
      }
      if (ctx && typeof ctx.json === 'function') {
        parsedBody = (await ctx.json()) as typeof parsedBody;
      }
    } catch {
      // ignore json parse failure
    }

    const byokOnly = options.byokOnly ?? true;
    const resolvedCode = parsedBody?.code || data?.code;
    const rawDetail =
      (typeof parsedBody?.detail === 'string' && parsedBody.detail) ||
      (typeof data?.detail === 'string' && data.detail) ||
      '';
    const unwrappedFetchErr = unwrapEdgeFunctionFetchError(error);
    const errorObj = error && typeof error === 'object' ? (error as { message?: unknown }) : null;
    const rawErrorMessage =
      typeof errorObj?.message === 'string' ? errorObj.message : 'AI 服务调用失败';
    const msg = parsedBody?.error || data?.error || rawErrorMessage;
    const resolvedKeySource: AiKeySource =
      parsedBody?.keySource === 'byok' || parsedBody?.keySource === 'system'
        ? parsedBody.keySource
        : parsedBody?.usedByok === true
        ? 'byok'
        : parsedBody?.usedByok === false
        ? 'system'
        : data?.keySource === 'byok' || data?.keySource === 'system'
        ? data.keySource
        : byokOnly
        ? 'byok'
        : 'unknown';
    const resolvedKeyHint =
      (typeof parsedBody?.keyHint === 'string' && parsedBody.keyHint) ||
      (typeof data?.keyHint === 'string' && data.keyHint) ||
      '';
    const resolvedKeyField: AiKeyField = parsedBody?.keyField || data?.keyField || 'none';
    const resolvedModel =
      (typeof parsedBody?.model === 'string' && parsedBody.model) ||
      (typeof data?.model === 'string' && data.model) ||
      '';
    const resolvedProjectNumber =
      parsedBody?.projectNumber ??
      extractConsumerProjectNumber(rawDetail || msg);
    const resolvedQuotaId =
      typeof parsedBody?.quotaId === 'string' ? parsedBody.quotaId : null;
    const resolvedQuotaMetric =
      typeof parsedBody?.quotaMetric === 'string' ? parsedBody.quotaMetric : null;
    const resolvedQuotaValue =
      typeof parsedBody?.quotaValue === 'string' ? parsedBody.quotaValue : null;
    const resolvedUpstreamStatus =
      typeof parsedBody?.upstreamStatus === 'string' ? parsedBody.upstreamStatus : null;
    const resolvedFallbackAttempts = Array.isArray(parsedBody?.fallbackAttempts)
      ? parsedBody.fallbackAttempts
      : undefined;
    const resolvedQuotaKind: AiQuotaKind =
      parsedBody?.quotaKind && parsedBody.quotaKind !== 'unknown'
        ? parsedBody.quotaKind
        : classifyQuotaError(rawDetail || msg, {
            quotaId: resolvedQuotaId,
            quotaMetric: resolvedQuotaMetric,
            quotaValue: resolvedQuotaValue,
          });
    const resolvedRetryAfterMs =
      typeof parsedBody?.retryAfterMs === 'number'
        ? parsedBody.retryAfterMs
        : parseRetryAfterMs({ retryAfterHeader, message: rawDetail || msg });

    // 脱敏诊断日志：仅输出密钥来源、末尾 4 位标识、模型、配额项与 project_number，严禁输出完整 Key
    console.warn('[ai-proxy] invoke failed', {
      status: httpStatus ?? null,
      code: resolvedCode || null,
      upstreamStatus: resolvedUpstreamStatus,
      byokOnly,
      keySource: resolvedKeySource,
      keyField: resolvedKeyField,
      keyHint: resolvedKeyHint || null,
      model: resolvedModel || null,
      projectNumber: resolvedProjectNumber,
      quotaKind: resolvedQuotaKind,
      quotaId: resolvedQuotaId,
      quotaMetric: resolvedQuotaMetric,
      quotaValue: resolvedQuotaValue,
      retryAfterMs: resolvedRetryAfterMs,
      ...(resolvedFallbackAttempts ? { fallbackAttempts: resolvedFallbackAttempts } : {}),
    });

    if (isByokConfigurationError(msg, resolvedCode, httpStatus)) {
      throw new ByokRequiredError(msg);
    }

    const isRateLimit =
      httpStatus === 429 ||
      resolvedCode === 'AI_RATE_LIMITED' ||
      /quota exceeded|rate limit|too many requests|resource_exhausted/i.test(rawDetail || msg);

    if (isRateLimit) {
      const formattedMessage =
        parsedBody?.error && parsedBody?.keySource
          ? parsedBody.error
          : formatAiRateLimitMessage({
              keySource: resolvedKeySource,
              keyField: resolvedKeyField,
              keyHint: resolvedKeyHint,
              model: resolvedModel,
              projectNumber: resolvedProjectNumber,
              quotaKind: resolvedQuotaKind,
              quotaId: resolvedQuotaId,
              quotaMetric: resolvedQuotaMetric,
              quotaValue: resolvedQuotaValue,
              retryAfterMs: resolvedRetryAfterMs,
              rawMessage: rawDetail || msg,
              byokOnly,
            });
      throw new AiRateLimitError(formattedMessage, {
        code: 'AI_RATE_LIMITED',
        status: httpStatus ?? 429,
        keySource: resolvedKeySource,
        keyField: resolvedKeyField,
        keyHint: resolvedKeyHint,
        model: resolvedModel,
        projectNumber: resolvedProjectNumber,
        retryAfterMs: resolvedRetryAfterMs,
        quotaKind: resolvedQuotaKind,
        quotaId: resolvedQuotaId,
        quotaMetric: resolvedQuotaMetric,
        quotaValue: resolvedQuotaValue,
        upstreamStatus: resolvedUpstreamStatus,
        fallbackAttempts: resolvedFallbackAttempts,
        rawMessage: rawDetail || msg,
        byokOnly,
      });
    }

    const classified = classifyNetworkError(unwrappedFetchErr.underlyingError, {
      status: httpStatus,
    });
    if (classified.kind !== 'unknown' && !parsedBody?.error) {
      throw new Error(classified.message);
    }

    throw new Error(msg);
  }

  if (isByokConfigurationError(data?.error || '', data?.code)) {
    throw new ByokRequiredError(data?.error);
  }

  const replyText =
    typeof data?.reply === 'string' && data.reply.length > 0
      ? data.reply
      : typeof data?.text === 'string'
      ? data.text
      : '';

  if (!replyText) {
    throw new Error(data?.error || 'AI 未返回有效内容');
  }

  const resolvedKeySource: AiKeySource | undefined =
    data?.meta?.keySource === 'byok' || data?.meta?.keySource === 'system'
      ? data.meta.keySource
      : typeof data?.usedByok === 'boolean'
      ? data.usedByok
        ? 'byok'
        : 'system'
      : undefined;

  return {
    reply: replyText,
    provider: data?.provider || data?.meta?.provider || 'gemini',
    model: data?.model || data?.meta?.modelUsed || '',
    usedByok: typeof data?.usedByok === 'boolean' ? data.usedByok : data?.meta?.keySource === 'byok',
    ...(resolvedKeySource ? { keySource: resolvedKeySource } : {}),
    ...(typeof data?.meta?.keyHint === 'string' && data.meta.keyHint
      ? { keyHint: data.meta.keyHint }
      : {}),
  };
}
