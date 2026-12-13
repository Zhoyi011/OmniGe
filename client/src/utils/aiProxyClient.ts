// client/src/utils/aiProxyClient.ts
import { supabase } from '../lib/supabase';

export class ByokRequiredError extends Error {
  readonly code = 'BYOK_REQUIRED';
  constructor(message = '使用 AI 功能前请先配置您自己的 AI API Key（仅消耗个人额度）') {
    super(message);
    this.name = 'ByokRequiredError';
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

export interface AiProxyMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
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
}

const MAX_CLIENT_PROMPT_CHARS = 23500;

function compactProxyMessages(messages: AiProxyMessage[], maxChars = MAX_CLIENT_PROMPT_CHARS): AiProxyMessage[] {
  const normalized = (messages || [])
    .map((m) => ({ role: m.role, content: (m.content || '').trim() }))
    .filter((m) => m.content.length > 0);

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
    };
  }

  return normalized;
}

function serializePromptFallback(messages: AiProxyMessage[], maxChars = MAX_CLIENT_PROMPT_CHARS): string {
  if (messages.length === 0) return '';
  if (messages.length === 1) {
    return messages[0].content.slice(-maxChars);
  }
  const serialized = messages
    .map((m) => `${m.role === 'assistant' ? '[AI]' : m.role === 'system' ? '[System]' : '[User]'}: ${m.content}`)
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

  const { data, error } = await supabase.functions.invoke('ai-proxy', {
    body: {
      messages: compactedMessages,
      systemPrompt: cleanSystem,
      prompt: promptFallback,
      ...(cleanSystem ? { systemInstruction: cleanSystem } : {}),
      byokOnly: options.byokOnly ?? true,
      responseMimeType: options.responseMimeType,
      temperature: options.temperature,
    },
  });

  if (error) {
    let parsedBody: { code?: string; error?: string } | null = null;
    let httpStatus: number | undefined;
    try {
      const ctx = (
        error as {
          context?: {
            status?: number;
            json?: () => Promise<{ code?: string; error?: string }>;
          };
        }
      ).context;
      if (typeof ctx?.status === 'number') {
        httpStatus = ctx.status;
      }
      if (ctx && typeof ctx.json === 'function') {
        parsedBody = await ctx.json();
      }
    } catch {
      // ignore json parse failure
    }

    const resolvedCode = parsedBody?.code || data?.code;
    const msg = parsedBody?.error || data?.error || error.message || 'AI 服务调用失败';

    if (isByokConfigurationError(msg, resolvedCode, httpStatus)) {
      throw new ByokRequiredError(msg);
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

  return {
    reply: replyText,
    provider: data?.provider || data?.meta?.provider || 'gemini',
    model: data?.model || data?.meta?.modelUsed || '',
    usedByok: typeof data?.usedByok === 'boolean' ? data.usedByok : data?.meta?.keySource === 'byok',
  };
}
