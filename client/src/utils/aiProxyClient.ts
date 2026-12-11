// client/src/utils/aiProxyClient.ts
import { supabase } from '../lib/supabase';

export class ByokRequiredError extends Error {
  readonly code = 'BYOK_REQUIRED';
  constructor(message = '使用 AI 功能前请先配置您自己的 AI API Key（仅消耗个人额度）') {
    super(message);
    this.name = 'ByokRequiredError';
  }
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
    try {
      const ctx = (error as { context?: { json?: () => Promise<{ code?: string; error?: string }> } }).context;
      if (ctx && typeof ctx.json === 'function') {
        parsedBody = await ctx.json();
      }
    } catch {
      // ignore json parse failure
    }

    if (parsedBody?.code === 'BYOK_REQUIRED' || data?.code === 'BYOK_REQUIRED') {
      throw new ByokRequiredError(parsedBody?.error || data?.error);
    }

    const msg = parsedBody?.error || data?.error || error.message || 'AI 服务调用失败';
    if (msg.includes('BYOK') || msg.includes('428')) {
      throw new ByokRequiredError(msg);
    }
    throw new Error(msg);
  }

  if (data?.code === 'BYOK_REQUIRED') {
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
