// supabase/functions/ai-proxy/index.ts
// Supabase Edge Function：高可用 AI 代理（严格支持调用者个人 BYOK + 可选 Base URL / 自定义模型 + 系统容灾池）
// 部署命令：supabase functions deploy ai-proxy --no-verify-jwt=false

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  const allowlistRaw = (Deno.env.get('ALLOWED_ORIGINS') ?? '').trim();
  if (allowlistRaw) {
    const allowed = allowlistRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return allowed.includes(origin);
  }
  return (
    origin.startsWith('https://') ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    origin === 'capacitor://localhost' ||
    origin === 'ionic://localhost' ||
    origin === 'tauri://localhost'
  );
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}
//请勿更改以下模型
const MODEL_FALLBACK_CHAIN = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
] as const;

function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

type AiKeySource = 'byok' | 'system';
type AiKeyField = 'gemini_api_key' | 'gemini_api_keys' | 'env' | 'none';
type AiQuotaKind = 'rpm' | 'rpd' | 'zero_limit' | 'unknown';

function maskKeyHint(rawKey?: string | null): string {
  const clean = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!clean) return '';
  if (clean.length <= 6) return '****';
  return `...${clean.slice(-4)}`;
}

function extractConsumerProjectNumber(message?: string | null): string | null {
  if (!message || typeof message !== 'string') return null;
  const match = message.match(/project_number\s*:\s*(\d+)/i);
  if (match?.[1]) return match[1];
  const altMatch = message.match(/projects\/(\d+)/i);
  return altMatch?.[1] || null;
}

function classifyQuotaError(message?: string | null): AiQuotaKind {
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

function parseRetryAfterMs(retryAfterHeader?: string | null, message?: string | null): number | null {
  const maxMs = 60_000;
  const clamp = (ms: number): number => Math.max(0, Math.min(Math.round(ms), maxMs));
  const header = (retryAfterHeader || '').trim();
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
  const msg = message || '';
  const match = msg.match(/(?:retry in|please retry in|try again in)\s+([\d.]+)\s*(ms|s|sec|seconds?)?/i);
  if (match?.[1]) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val >= 0) {
      const unit = (match[2] || 's').toLowerCase();
      return clamp(unit === 'ms' ? val : val * 1000);
    }
  }
  return null;
}

function buildRateLimitErrorMessage(params: {
  keySource: AiKeySource;
  keyHint: string;
  model: string;
  projectNumber: string | null;
  quotaKind: AiQuotaKind;
  retryAfterMs: number | null;
  rawMessage: string;
}): string {
  const sourceLabel =
    params.keySource === 'byok'
      ? `个人 API 密钥${params.keyHint ? `（尾号 ${params.keyHint}）` : ''}`
      : `系统默认密钥${params.keyHint ? `（尾号 ${params.keyHint}）` : ''}`;
  const metaParts: string[] = [];
  if (params.model) metaParts.push(`模型：${params.model}`);
  if (params.projectNumber) metaParts.push(`项目编号：${params.projectNumber}`);
  const metaText = metaParts.length > 0 ? `（${metaParts.join('，')}）` : '';
  const waitSec =
    typeof params.retryAfterMs === 'number' && params.retryAfterMs > 0
      ? Math.max(1, Math.ceil(params.retryAfterMs / 1000))
      : null;

  let actionHint = waitSec ? `建议约 ${waitSec} 秒后重试。` : '请稍后重试。';
  if (params.quotaKind === 'rpd') {
    actionHint = '今日配额已用尽，请等待次日重置或更换密钥。';
  } else if (params.quotaKind === 'zero_limit') {
    actionHint = '该密钥所在项目对应模型免费额度为 0，请在 AI Studio 核查密钥所属项目或切换模型。';
  } else if (params.quotaKind === 'rpm') {
    actionHint = `${waitSec ? `建议约 ${waitSec} 秒后重试` : '请稍后重试'}；若使用免费层级，可在 BYOK 设置中改用配额更高的 Flash Lite 模型（如 gemini-3.5-flash-lite / gemini-3.1-flash-lite）。`;
  }
  const mismatchHint =
    params.keySource === 'byok' && params.projectNumber
      ? '请核对“设置 → 个人 API Key”中保存的密钥是否与上述项目编号一致。'
      : '';
  return `${sourceLabel}${metaText}触发速率或配额限制。${actionHint}${mismatchHint}\n详情：${params.rawMessage}`;
}

interface ImageAttachment {
  url: string;
  mimeType?: string;
  label?: string;
}

interface ResolvedInlineImage {
  mimeType: string;
  data: string;
  label?: string;
}

interface NormalizedTurn {
  role: 'user' | 'assistant';
  content: string;
  images?: ImageAttachment[];
}

const MAX_TOTAL_CHARS = 24000;
const MAX_IMAGES_PER_REQUEST = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function isPrivateOrUnsafeHost(hostname: string): boolean {
  const host = hostname.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((n) => parseInt(n, 10));
    if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  if (!host.includes('.')) return true;
  return false;
}

function validateSafeExternalUrl(rawUrl: string, requireHttps = true): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (requireHttps) {
      if (parsed.protocol !== 'https:') return null;
    } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443' && parsed.port !== '80') return null;
    if (isPrivateOrUnsafeHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function readResponseBytesLimited(
  resp: Response,
  maxBytes: number
): Promise<ArrayBuffer | null> {
  const reader = resp.body?.getReader();
  if (!reader) {
    const buf = await resp.arrayBuffer();
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : null;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

function sanitizeImageAttachments(raw: unknown): ImageAttachment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ImageAttachment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const urlStr = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!urlStr || seen.has(urlStr)) continue;
    const safeUrl = validateSafeExternalUrl(urlStr, true);
    if (!safeUrl) continue;
    seen.add(urlStr);
    out.push({
      url: safeUrl.toString(),
      mimeType: typeof obj.mimeType === 'string' ? obj.mimeType.trim() : undefined,
      label: typeof obj.label === 'string' ? obj.label.trim().slice(0, 80) : undefined,
    });
    if (out.length >= MAX_IMAGES_PER_REQUEST) break;
  }
  return out.length > 0 ? out : undefined;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function fetchInlineImage(
  attachment: ImageAttachment,
  cache: Map<string, ResolvedInlineImage | null>
): Promise<ResolvedInlineImage | null> {
  if (cache.has(attachment.url)) {
    const cached = cache.get(attachment.url) ?? null;
    return cached ? { ...cached, label: attachment.label } : null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    let currentUrl = attachment.url;
    let resp: Response | null = null;
    for (let hop = 0; hop <= 3; hop += 1) {
      const validated = validateSafeExternalUrl(currentUrl, true);
      if (!validated) {
        cache.set(attachment.url, null);
        return null;
      }
      resp = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location || hop === 3) {
          cache.set(attachment.url, null);
          return null;
        }
        try {
          currentUrl = new URL(location, validated.toString()).toString();
        } catch {
          cache.set(attachment.url, null);
          return null;
        }
        continue;
      }
      break;
    }
    if (!resp || !resp.ok) {
      cache.set(attachment.url, null);
      return null;
    }

    const contentLength = Number(resp.headers.get('content-length') || 0);
    if (contentLength > MAX_IMAGE_BYTES) {
      cache.set(attachment.url, null);
      return null;
    }

    const rawMime = (resp.headers.get('content-type') || attachment.mimeType || 'image/jpeg')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const mimeType = ALLOWED_IMAGE_MIME_TYPES.has(rawMime)
      ? rawMime
      : attachment.mimeType && ALLOWED_IMAGE_MIME_TYPES.has(attachment.mimeType.toLowerCase())
      ? attachment.mimeType.toLowerCase()
      : 'image/jpeg';

    const buf = await readResponseBytesLimited(resp, MAX_IMAGE_BYTES);
    if (!buf) {
      cache.set(attachment.url, null);
      return null;
    }

    const resolved: ResolvedInlineImage = {
      mimeType,
      data: arrayBufferToBase64(buf),
      label: attachment.label,
    };
    cache.set(attachment.url, resolved);
    return resolved;
  } catch {
    cache.set(attachment.url, null);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function resolveTurnsImagesForGemini(
  turns: NormalizedTurn[]
): Promise<Map<string, ResolvedInlineImage>> {
  const cache = new Map<string, ResolvedInlineImage | null>();
  const resolvedMap = new Map<string, ResolvedInlineImage>();
  const uniqueAttachments: ImageAttachment[] = [];
  const seen = new Set<string>();

  for (const turn of turns) {
    for (const img of turn.images || []) {
      if (seen.has(img.url)) continue;
      seen.add(img.url);
      uniqueAttachments.push(img);
      if (uniqueAttachments.length >= MAX_IMAGES_PER_REQUEST) break;
    }
    if (uniqueAttachments.length >= MAX_IMAGES_PER_REQUEST) break;
  }

  if (uniqueAttachments.length === 0) return resolvedMap;

  const results = await Promise.all(
    uniqueAttachments.map(async (att) => ({
      url: att.url,
      resolved: await fetchInlineImage(att, cache),
    }))
  );
  for (const item of results) {
    if (item.resolved) {
      resolvedMap.set(item.url, item.resolved);
    }
  }
  return resolvedMap;
}

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

function toGeminiContents(
  turns: NormalizedTurn[],
  resolvedImageMap: Map<string, ResolvedInlineImage>
) {
  const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];

  for (const turn of turns) {
    const mappedRole: 'user' | 'model' = turn.role === 'assistant' ? 'model' : 'user';
    const turnParts: GeminiPart[] = [];
    if (turn.content) {
      turnParts.push({ text: turn.content });
    }
    for (const img of turn.images || []) {
      const resolved = resolvedImageMap.get(img.url);
      if (resolved) {
        if (img.label) {
          turnParts.push({ text: `[附图说明：${img.label}]` });
        }
        turnParts.push({
          inlineData: {
            mimeType: resolved.mimeType,
            data: resolved.data,
          },
        });
      } else {
        turnParts.push({
          text: `[附图${img.label ? `（${img.label}）` : ''}暂时无法拉取像素内容]`,
        });
      }
    }
    if (turnParts.length === 0) continue;

    const prev = contents[contents.length - 1];
    if (prev && prev.role === mappedRole) {
      prev.parts.push(...turnParts);
    } else {
      contents.push({ role: mappedRole, parts: turnParts });
    }
  }

  if (contents.length > 0 && contents[0].role === 'model') {
    contents.unshift({ role: 'user', parts: [{ text: '（继续当前对话）' }] });
  }
  return contents;
}

function compactTurns(turns: NormalizedTurn[], maxChars = MAX_TOTAL_CHARS): NormalizedTurn[] {
  const cleaned = turns
    .map((t) => ({
      role: t.role,
      content: t.content.trim(),
      ...(t.images && t.images.length > 0 ? { images: t.images } : {}),
    }))
    .filter((t) => t.content.length > 0 || (t.images && t.images.length > 0));

  if (cleaned.length === 0) return [];

  let total = cleaned.reduce((acc, t) => acc + t.content.length, 0);
  while (cleaned.length > 1 && total > maxChars) {
    const removed = cleaned.shift();
    total -= removed ? removed.content.length : 0;
  }

  if (cleaned.length === 1 && cleaned[0].content.length > maxChars) {
    cleaned[0] = {
      role: cleaned[0].role,
      content: cleaned[0].content.slice(cleaned[0].content.length - maxChars),
      ...(cleaned[0].images ? { images: cleaned[0].images } : {}),
    };
  }

  // 全局限制图片总数，优先保留近期 turn 的附图
  let remainingImages = MAX_IMAGES_PER_REQUEST;
  for (let i = cleaned.length - 1; i >= 0; i--) {
    const imgs = cleaned[i].images;
    if (!imgs || imgs.length === 0) continue;
    if (remainingImages <= 0) {
      delete cleaned[i].images;
    } else if (imgs.length > remainingImages) {
      cleaned[i].images = imgs.slice(imgs.length - remainingImages);
      remainingImages = 0;
    } else {
      remainingImages -= imgs.length;
    }
  }

  return cleaned;
}

async function callGeminiSingleAttempt(
  apiKey: string,
  model: string,
  turns: NormalizedTurn[],
  resolvedImageMap: Map<string, ResolvedInlineImage>,
  systemInstruction?: string,
  responseMimeType?: string,
  temperature?: number
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 28000);

  try {
    const generationConfig: Record<string, unknown> = {};
    if (responseMimeType) {
      generationConfig.responseMimeType = responseMimeType;
    }
    if (typeof temperature === 'number' && !Number.isNaN(temperature)) {
      generationConfig.temperature = temperature;
    }

    const payload: Record<string, unknown> = {
      contents: toGeminiContents(turns, resolvedImageMap),
      ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }],
      };
    }

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }
    );

    const data = await resp.json().catch(() => ({}));
    return {
      ok: resp.ok,
      status: resp.status,
      data,
      retryAfterHeader: resp.headers.get('retry-after'),
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isTimeout ? 504 : 502,
      data: { error: { message: isTimeout ? 'Upstream request timeout' : 'Network error' } },
      retryAfterHeader: null,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

async function callOpenAiCompatibleEndpoint(
  apiKey: string,
  baseUrl: string,
  model: string,
  turns: NormalizedTurn[],
  systemInstruction?: string,
  responseMimeType?: string,
  temperature?: number
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 28000);

  const normalizedBase = baseUrl.trim().replace(/\/+$/, '');
  const endpoint = normalizedBase.endsWith('/chat/completions')
    ? normalizedBase
    : `${normalizedBase}/chat/completions`;

  const hasAnyImages = turns.some((t) => Array.isArray(t.images) && t.images.length > 0);

  const buildMessages = (withImages: boolean) => {
    const messages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string | OpenAiContentPart[];
    }> = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }
    for (const turn of turns) {
      if (withImages && turn.images && turn.images.length > 0) {
        const parts: OpenAiContentPart[] = [];
        const labelHints = turn.images
          .map((img) => img.label)
          .filter(Boolean)
          .join('；');
        const textContent = [
          turn.content,
          labelHints ? `[附图说明：${labelHints}]` : '',
        ]
          .filter(Boolean)
          .join('\n');
        parts.push({ type: 'text', text: textContent || '请结合图片内容回应' });
        for (const img of turn.images) {
          parts.push({ type: 'image_url', image_url: { url: img.url } });
        }
        messages.push({ role: turn.role, content: parts });
      } else {
        const fallbackNote =
          !withImages && turn.images && turn.images.length > 0
            ? '\n[提示：当前模型端点暂不支持直接看图，请基于上下文自然回应并温和告知图片无法直接解析]'
            : '';
        messages.push({
          role: turn.role,
          content: `${turn.content || '（用户发送了图片）'}${fallbackNote}`.trim(),
        });
      }
    }
    return messages;
  };

  const sendAttempt = async (withJsonFormat: boolean, withImages: boolean) => {
    const bodyPayload: Record<string, unknown> = {
      model: model || 'gpt-4o-mini',
      messages: buildMessages(withImages),
      ...(typeof temperature === 'number' && !Number.isNaN(temperature) ? { temperature } : {}),
      ...(withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    };

    const resp = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });
    const data = await resp.json().catch(() => ({}));
    return {
      ok: resp.ok,
      status: resp.status,
      data,
      retryAfterHeader: resp.headers.get('retry-after'),
    };
  };

  try {
    const wantsJson = responseMimeType === 'application/json';
    let result = await sendAttempt(wantsJson, hasAnyImages);
    if (!result.ok && wantsJson && result.status === 400) {
      result = await sendAttempt(false, hasAnyImages);
    }
    // 若自定义端点模型不支持多模态 image_url，自动回退纯文本请求避免整轮对话报错
    if (!result.ok && hasAnyImages && (result.status === 400 || result.status === 422)) {
      result = await sendAttempt(wantsJson, false);
      if (!result.ok && wantsJson && result.status === 400) {
        result = await sendAttempt(false, false);
      }
    }
    return result;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isTimeout ? 504 : 502,
      data: { error: { message: isTimeout ? 'Upstream request timeout' : 'Network error' } },
      retryAfterHeader: null,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const parsePublishableKey = (raw: string): string => {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('{')) {
        try {
          const dict = JSON.parse(trimmed) as Record<string, unknown>;
          if (typeof dict.default === 'string' && dict.default.trim()) return dict.default.trim();
          for (const v of Object.values(dict)) {
            if (typeof v === 'string' && v.trim()) return v.trim();
            if (v && typeof v === 'object') {
              const obj = v as Record<string, unknown>;
              if (typeof obj.key === 'string' && obj.key.trim()) return obj.key.trim();
            }
          }
        } catch {
          // ignore
        }
      }
      if (trimmed.startsWith('[')) {
        try {
          const list = JSON.parse(trimmed) as unknown[];
          const firstStr = list.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
          if (firstStr) return firstStr.trim();
        } catch {
          // ignore
        }
      }
      return trimmed.split(',').map((s) => s.trim()).find(Boolean) || '';
    };

    const supabaseClientKey =
      parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '') ||
      (Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim() ||
      (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();

    const supabaseClient = createClient(supabaseUrl, supabaseClientKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const rawSystemParts: string[] = [];
    if (typeof body?.systemPrompt === 'string' && body.systemPrompt.trim()) {
      rawSystemParts.push(body.systemPrompt.trim());
    } else if (typeof body?.systemInstruction === 'string' && body.systemInstruction.trim()) {
      rawSystemParts.push(body.systemInstruction.trim());
    }

    const rawTurns: NormalizedTurn[] = [];
    if (Array.isArray(body?.messages)) {
      for (const item of body.messages) {
        if (!item || typeof item !== 'object') continue;
        const itemObj = item as Record<string, unknown>;
        const roleRaw = String(itemObj.role || '').toLowerCase();
        const contentRaw =
          typeof itemObj.content === 'string' ? itemObj.content.trim() : '';
        const images = sanitizeImageAttachments(itemObj.images);
        if (!contentRaw && (!images || images.length === 0)) continue;
        if (roleRaw === 'system') {
          if (contentRaw) rawSystemParts.push(contentRaw);
        } else if (roleRaw === 'assistant' || roleRaw === 'ai' || roleRaw === 'model') {
          rawTurns.push({ role: 'assistant', content: contentRaw, images });
        } else {
          rawTurns.push({ role: 'user', content: contentRaw, images });
        }
      }
    }

    if (rawTurns.length === 0 && typeof body?.prompt === 'string' && body.prompt.trim()) {
      rawTurns.push({ role: 'user', content: body.prompt.trim() });
    }

    const systemInstruction = rawSystemParts.length > 0 ? rawSystemParts.join('\n\n') : undefined;
    const turns = compactTurns(rawTurns, MAX_TOTAL_CHARS);

    const preferredModel =
      typeof body?.model === 'string' ? body.model.trim() : undefined;
    const responseMimeType =
      typeof body?.responseMimeType === 'string' ? body.responseMimeType.trim() : undefined;
    const temperature =
      typeof body?.temperature === 'number' ? body.temperature : undefined;
    const byokOnly = Boolean(body?.byokOnly);

    if (turns.length === 0) {
      return new Response(JSON.stringify({ error: 'Invalid prompt length (1 - 24000 chars)' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 严格读取【当前触发请求用户本人】的 BYOK 密钥与自定义端点（兼容旧版 gemini_api_keys 与缺列兜底）
    let secretRow: Record<string, unknown> | null = null;
    let secretLookupError: { message?: string } | null = null;

    const fullRes = await supabaseClient
      .from('user_secrets')
      .select('gemini_api_key, gemini_api_keys, ai_provider, ai_base_url, ai_model')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!fullRes.error) {
      secretRow = fullRes.data as Record<string, unknown> | null;
    } else {
      const legacyRes = await supabaseClient
        .from('user_secrets')
        .select('gemini_api_key, gemini_api_keys')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!legacyRes.error) {
        secretRow = legacyRes.data as Record<string, unknown> | null;
      } else {
        const minRes = await supabaseClient
          .from('user_secrets')
          .select('gemini_api_key')
          .eq('user_id', user.id)
          .maybeSingle();
        if (!minRes.error) {
          secretRow = minRes.data as Record<string, unknown> | null;
        } else {
          secretLookupError = minRes.error;
        }
      }
    }

    if (secretLookupError) {
      console.error('[ai-proxy] user_secrets lookup failed:', secretLookupError);
      return new Response(
        JSON.stringify({
          code: 'SECRET_LOOKUP_FAILED',
          error: '读取个人密钥配置失败，请稍后重试',
          detail: secretLookupError.message || 'Database query error',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const primaryKey =
      typeof secretRow?.gemini_api_key === 'string' ? secretRow.gemini_api_key.trim() : '';
    const arrayKey = Array.isArray(secretRow?.gemini_api_keys)
      ? secretRow.gemini_api_keys.find(
          (k): k is string => typeof k === 'string' && k.trim().length > 0
        )?.trim() || ''
      : '';
    const byokKey = primaryKey || arrayKey;
    const byokKeyField: AiKeyField = primaryKey
      ? 'gemini_api_key'
      : arrayKey
      ? 'gemini_api_keys'
      : 'none';
    const byokKeyHint = maskKeyHint(byokKey);
    const byokBaseUrl = typeof secretRow?.ai_base_url === 'string' ? secretRow.ai_base_url.trim() : '';
    const byokModel = typeof secretRow?.ai_model === 'string' ? secretRow.ai_model.trim() : '';
    const byokProvider =
      (typeof secretRow?.ai_provider === 'string' && secretRow.ai_provider.trim()) ||
      (byokBaseUrl ? 'openai_compatible' : 'gemini');

    if (byokOnly && !byokKey) {
      return new Response(
        JSON.stringify({
          code: 'BYOK_REQUIRED',
          error: '未配置个人 API Key，请先填写您自己的密钥后继续使用 AI 功能',
        }),
        {
          status: 428,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // 若用户配置了自定义 OpenAI-Compatible Base URL（走触发者本人端点与计费）
    const parsedByokBaseUrl = byokBaseUrl ? validateSafeExternalUrl(byokBaseUrl, true) : null;
    const isGoogleGeminiHost = parsedByokBaseUrl?.hostname === 'generativelanguage.googleapis.com';
    if (byokKey && byokBaseUrl && !isGoogleGeminiHost) {
      if (!parsedByokBaseUrl) {
        return new Response(
          JSON.stringify({
            code: 'BYOK_INVALID_URL',
            error: '自定义模型 Base URL 必须为合法的公网 HTTPS 地址（不支持内网或非安全协议）',
          }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
      const sanitizedByokBaseUrl = `${parsedByokBaseUrl.origin}${parsedByokBaseUrl.pathname}`;
      const targetModel = preferredModel || byokModel || 'gpt-4o-mini';
      const customRes = await callOpenAiCompatibleEndpoint(
        byokKey,
        sanitizedByokBaseUrl,
        targetModel,
        turns,
        systemInstruction,
        responseMimeType,
        temperature
      );

      if (customRes.ok) {
        const text =
          customRes.data?.choices?.[0]?.message?.content ??
          customRes.data?.output_text ??
          '';
        return new Response(
          JSON.stringify({
            success: true,
            reply: text,
            text,
            model: targetModel,
            provider: byokProvider,
            usedByok: true,
            meta: {
              modelUsed: targetModel,
              keySource: 'byok',
              keyField: byokKeyField,
              keyHint: byokKeyHint,
              provider: byokProvider,
            },
          }),
          {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      const customErrMsg =
        customRes.data?.error?.message || customRes.data?.message || `HTTP ${customRes.status}`;
      const isCustomAuthErr = customRes.status === 401 || customRes.status === 403;
      const customCode = isCustomAuthErr
        ? 'BYOK_INVALID'
        : customRes.status === 429
        ? 'AI_RATE_LIMITED'
        : 'AI_UPSTREAM_ERROR';
      const customRetryAfterMs = parseRetryAfterMs(customRes.retryAfterHeader, customErrMsg);
      const customProjectNumber = extractConsumerProjectNumber(customErrMsg);
      const customQuotaKind = classifyQuotaError(customErrMsg);
      console.warn(
        `[ai-proxy] Custom endpoint failed | source=byok | keyField=${byokKeyField} | keyHint=${byokKeyHint} | byokOnly=${byokOnly} | model=${targetModel} | status=${customRes.status} | project=${customProjectNumber || '-'} | quota=${customQuotaKind} | retryAfterMs=${customRetryAfterMs ?? '-'}`
      );
      return new Response(
        JSON.stringify({
          code: customCode,
          error: isCustomAuthErr
            ? `您的个人密钥鉴权失败（尾号 ${byokKeyHint}，${customRes.status}）：${customErrMsg}`
            : customRes.status === 429
            ? buildRateLimitErrorMessage({
                keySource: 'byok',
                keyHint: byokKeyHint,
                model: targetModel,
                projectNumber: customProjectNumber,
                quotaKind: customQuotaKind,
                retryAfterMs: customRetryAfterMs,
                rawMessage: customErrMsg,
              })
            : `自定义模型接口调用失败（尾号 ${byokKeyHint}，${customRes.status}）：${customErrMsg}`,
          detail: customErrMsg,
          keySource: 'byok',
          keyField: byokKeyField,
          keyHint: byokKeyHint,
          usedByok: true,
          byokOnly,
          model: targetModel,
          projectNumber: customProjectNumber,
          retryAfterMs: customRetryAfterMs,
          quotaKind: customQuotaKind,
        }),
        {
          status: customRes.status >= 400 ? customRes.status : 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Gemini 模式（byokOnly 时严禁放入系统 Key）
    const keyQueue: Array<{ key: string; source: AiKeySource; field: AiKeyField; hint: string }> = [];
    if (byokKey) {
      keyQueue.push({
        key: byokKey,
        source: 'byok',
        field: byokKeyField,
        hint: byokKeyHint,
      });
    }

    if (!byokOnly) {
      const rawSystemKeys = [
        ...(Deno.env.get('GEMINI_API_KEYS') || '').split(','),
        Deno.env.get('GEMINI_API_KEY') || '',
      ]
        .map((k) => k.trim())
        .filter((k) => k.length > 10 && k !== byokKey);

      for (const sysKey of shuffleArray(Array.from(new Set(rawSystemKeys)))) {
        keyQueue.push({
          key: sysKey,
          source: 'system',
          field: 'env',
          hint: maskKeyHint(sysKey),
        });
      }
    }

    if (keyQueue.length === 0) {
      return new Response(
        JSON.stringify({
          code: byokOnly ? 'BYOK_REQUIRED' : 'NO_KEYS',
          error: byokOnly ? '请先配置个人 API Key' : 'No Gemini API keys configured',
        }),
        {
          status: byokOnly ? 428 : 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const customPreferredModel = preferredModel || byokModel || '';
    const modelChain: string[] = [...MODEL_FALLBACK_CHAIN];
    if (customPreferredModel) {
      const filtered = modelChain.filter((m) => m !== customPreferredModel);
      modelChain.length = 0;
      modelChain.push(customPreferredModel, ...filtered);
    }

    const resolvedImageMap = await resolveTurnsImagesForGemini(turns);
    let lastErrorMessage = 'All Gemini models and keys exhausted';
    let lastStatus = 503;
    let lastKeySource: AiKeySource = byokOnly ? 'byok' : 'system';
    let lastKeyField: AiKeyField = byokOnly ? byokKeyField : 'none';
    let lastKeyHint = byokOnly ? byokKeyHint : '';
    let lastModel = modelChain[0] || '';
    let lastRetryAfterMs: number | null = null;

    for (const keyItem of keyQueue) {
      for (const model of modelChain) {
        let result = await callGeminiSingleAttempt(
          keyItem.key,
          model,
          turns,
          resolvedImageMap,
          systemInstruction,
          responseMimeType,
          temperature
        );

        // 若模型对附图返回 400，降级纯文本再试一次
        if (!result.ok && result.status === 400 && resolvedImageMap.size > 0) {
          result = await callGeminiSingleAttempt(
            keyItem.key,
            model,
            turns,
            new Map<string, ResolvedInlineImage>(),
            systemInstruction,
            responseMimeType,
            temperature
          );
        }

        if (result.ok) {
          const parts = result.data?.candidates?.[0]?.content?.parts;
          const text = Array.isArray(parts)
            ? parts
                .map((p: { text?: unknown }) => (typeof p?.text === 'string' ? p.text : ''))
                .filter(Boolean)
                .join('')
            : '';
          return new Response(
            JSON.stringify({
              success: true,
              reply: text,
              text,
              model,
              provider: 'gemini',
              usedByok: keyItem.source === 'byok',
              meta: {
                modelUsed: model,
                keySource: keyItem.source,
                keyField: keyItem.field,
                keyHint: keyItem.hint,
                provider: 'gemini',
              },
            }),
            {
              status: 200,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
          );
        }

        lastStatus = result.status;
        lastErrorMessage = result.data?.error?.message || `HTTP ${result.status}`;
        lastKeySource = keyItem.source;
        lastKeyField = keyItem.field;
        lastKeyHint = keyItem.hint;
        lastModel = model;
        lastRetryAfterMs = parseRetryAfterMs(result.retryAfterHeader, lastErrorMessage);
        const attemptProjectNumber = extractConsumerProjectNumber(lastErrorMessage);
        const attemptQuotaKind = classifyQuotaError(lastErrorMessage);

        console.warn(
          `[ai-proxy] Attempt failed | source=${keyItem.source} | keyField=${keyItem.field} | keyHint=${keyItem.hint} | byokOnly=${byokOnly} | model=${model} | status=${result.status} | project=${attemptProjectNumber || '-'} | quota=${attemptQuotaKind} | retryAfterMs=${lastRetryAfterMs ?? '-'} | msg=${lastErrorMessage}`
        );

        if (result.status === 400) {
          return new Response(
            JSON.stringify({
              code: 'AI_BAD_REQUEST',
              error: lastErrorMessage,
              detail: lastErrorMessage,
              keySource: lastKeySource,
              keyField: lastKeyField,
              keyHint: lastKeyHint,
              usedByok: lastKeySource === 'byok',
              byokOnly,
              model: lastModel,
            }),
            {
              status: 400,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
          );
        }

        if (result.status === 429 || result.status === 401 || result.status === 403) {
          break;
        }
      }
    }

    const isGeminiAuthErr = lastStatus === 401 || lastStatus === 403;
    const isGeminiRateLimit = lastStatus === 429;
    const lastProjectNumber = extractConsumerProjectNumber(lastErrorMessage);
    const lastQuotaKind = isGeminiRateLimit ? classifyQuotaError(lastErrorMessage) : 'unknown';

    return new Response(
      JSON.stringify({
        code:
          lastKeySource === 'byok' && isGeminiAuthErr
            ? 'BYOK_INVALID'
            : isGeminiRateLimit
            ? 'AI_RATE_LIMITED'
            : 'AI_UNAVAILABLE',
        error: isGeminiRateLimit
          ? buildRateLimitErrorMessage({
              keySource: lastKeySource,
              keyHint: lastKeyHint,
              model: lastModel,
              projectNumber: lastProjectNumber,
              quotaKind: lastQuotaKind,
              retryAfterMs: lastRetryAfterMs,
              rawMessage: lastErrorMessage,
            })
          : byokOnly
          ? isGeminiAuthErr
            ? `个人 API 密钥${lastKeyHint ? `（尾号 ${lastKeyHint}）` : ''}无效或无权限：${lastErrorMessage}`
            : `模型服务暂不可用（模型：${lastModel || '默认'}${lastKeyHint ? `，密钥尾号 ${lastKeyHint}` : ''}），请稍后重试或检查模型配置：${lastErrorMessage}`
          : 'AI 服务当前繁忙，已尝试所有备用线路仍未响应，请稍后再试',
        detail: lastErrorMessage,
        keySource: lastKeySource,
        keyField: lastKeyField,
        keyHint: lastKeyHint,
        usedByok: lastKeySource === 'byok',
        byokOnly,
        model: lastModel,
        projectNumber: lastProjectNumber,
        retryAfterMs: lastRetryAfterMs,
        quotaKind: lastQuotaKind,
      }),
      {
        status: isGeminiRateLimit ? 429 : isGeminiAuthErr ? lastStatus : 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
