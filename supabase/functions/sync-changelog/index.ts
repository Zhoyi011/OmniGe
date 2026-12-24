// supabase/functions/sync-changelog/index.ts
// Supabase Edge Function：接收更新摘要 → 严格脱敏与压缩 → AI 美化为中文（带超时保护与有限次退避重试）→ 写入 changelogs 表 + 推送 Discord Embed
// 部署命令：supabase functions deploy sync-changelog --no-verify-jwt
// 必需 Secrets：
//   CHANGELOG_SYNC_SECRET          （自定义调用密钥，与 GitHub Actions Secrets 保持一致）
//   DISCORD_CHANGELOG_WEBHOOK_URL  （Discord #・更新日志 频道 Webhook URL）
//   GEMINI_API_KEY 或 GEMINI_API_KEYS（用于 AI 美化中文说明；未配置或超时时自动走脱敏本地回退）
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY（Supabase 平台自动注入）
// 可选 Env：
//   GEMINI_CHANGELOG_MODEL         （默认 gemini-3.8-flash）
//   GEMINI_TIMEOUT_MS              （单次请求超时毫秒，默认 28000，范围 5000–45000）

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  AI_MAX_ATTEMPTS,
  AI_RETRY_BACKOFF_MS,
  AI_RETRY_MIN_REMAINING_MS,
  AI_TOTAL_BUDGET_MS,
  DISCORD_TIMEOUT_MS,
  GEMINI_MAX_OUTPUT_TOKENS,
  MAX_BULLET_COUNT,
  PRIMARY_COMPACTION,
  RETRY_COMPACTION,
  clampAiTimeoutMs,
  classifyGeminiError,
  compactChangelogLines,
  computeNextAttemptTimeoutMs,
  extractCommitMessages,
  isValidDiscordWebhookUrl,
  normalizeCategory,
  normalizeContentLines,
  parseGeminiJsonPayload,
  pickGeminiApiKeyOrder,
  redactForLog,
  sanitizeVersion,
  stripSensitiveRepoInfo,
  type ChangelogCategory,
  type GeminiErrorCode,
} from './helpers.ts';

interface PolishedEntry {
  title: string;
  category: ChangelogCategory;
  bullets: string[];
  content: string;
  aiPolished: boolean;
}

interface GeminiPolishOutcome {
  entry: PolishedEntry | null;
  aiStatus: 'ok' | 'skipped' | 'fallback';
  aiErrorCode?: GeminiErrorCode;
  aiAttempts: number;
  aiDurationMs: number;
}

interface IncomingRequestBody {
  commits?: unknown[];
  title?: string;
  content?: string;
  version?: string;
  category?: string;
  dedupKey?: string;
  source?: string;
  skipAi?: boolean;
  skipDiscord?: boolean;
}

const CATEGORY_META: Record<ChangelogCategory, { label: string; emoji: string; color: number }> = {
  feat: { label: '新功能', emoji: '✨', color: 0x10b981 },
  improve: { label: '优化', emoji: '🚀', color: 0x0ea5e9 },
  fix: { label: '修复', emoji: '🛠️', color: 0xf43f5e },
  perf: { label: '性能', emoji: '⚡', color: 0xf59e0b },
  style: { label: '界面', emoji: '🎨', color: 0x8b5cf6 },
  docs: { label: '说明', emoji: '📝', color: 0x3b82f6 },
  manual: { label: '公告', emoji: '📢', color: 0xec4899 },
};

const DISCORD_EMBED_FOOTER = '万物阁OmniGe · 官方更新动态';
const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'; //请勿更改模型

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://omnige.ai.studio',
  'https://moxiangge.ai.studio',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'tauri://localhost',
]);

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
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      (hostname === 'omnige.ai.studio' ||
        hostname.endsWith('.omnige.ai.studio') ||
        hostname === 'moxiangge.ai.studio' ||
        hostname.endsWith('.run.app'))
    ) {
      return true;
    }
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-changelog-secret, x-supabase-api-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonRes(req: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function sha256Opaque(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < 16; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `evt_${hex}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logStructured(level: 'info' | 'warn' | 'error', event: string, data: Record<string, unknown>): void {
  const line = JSON.stringify({ scope: 'sync-changelog', event, ...data });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function humanizeFallbackBullet(rawText: string, prefix?: string): string {
  let s = rawText.trim();
  if (!s) return '优化了整体使用体验与系统稳定性';

  const cjkCount = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const asciiLetters = (s.match(/[a-zA-Z]/g) || []).length;
  if (cjkCount >= 4 && cjkCount >= asciiLetters * 0.4) {
    return s.slice(0, 160);
  }

  s = s.replace(/\bintegrate\b/gi, '接入');
  s = s.replace(/\badd\b/gi, '新增');
  s = s.replace(/\bupdate\b/gi, '更新');
  s = s.replace(/\bimprove\b/gi, '优化');
  s = s.replace(/\bfix\b/gi, '修复');
  s = s.replace(/\bremove\b/gi, '移除');
  s = s.replace(/\bclean\s*up\b/gi, '清理');
  s = s.replace(/\bmusic playback provider\b/gi, '音乐播放支持');
  s = s.replace(/\bhistory sync\b/gi, '历史记录同步');
  s = s.replace(/\bpush notification\b/gi, '消息推送');
  s = s.replace(/\s{2,}/g, ' ').trim();

  const p = (prefix || '').toLowerCase();
  if (p === 'feat' && !/^新增|^接入|^上线/.test(s)) return `新增：${s}`.slice(0, 160);
  if (p === 'fix' && !/^修复/.test(s)) return `修复：${s}`.slice(0, 160);
  if ((p === 'perf' || p === 'style' || p === 'refactor') && !/^优化|^更新|^清理/.test(s)) {
    return `优化：${s}`.slice(0, 160);
  }
  return s.slice(0, 160);
}

function buildFallbackEntry(
  lines: string[],
  options?: { title?: string; category?: string; version?: string; isManual?: boolean }
): PolishedEntry {
  const seen = new Set<string>();
  const bullets: string[] = [];
  let inferredCategory: ChangelogCategory = options?.category
    ? normalizeCategory(options.category)
    : options?.isManual
    ? 'manual'
    : 'improve';

  const prefixes: string[] = [];
  for (const line of lines) {
    const clean = stripSensitiveRepoInfo(line);
    if (!clean) continue;
    const match = clean.match(
      /^(feat|fix|perf|style|refactor|docs|chore|ci|build|test)(?:\([^)]*\))?!?:\s*(.+)$/i
    );
    const rawBody = (match ? match[2] : clean).replace(/^[•\-*·\s]+/, '').trim();
    if (!rawBody) continue;
    const prefix = match ? match[1].toLowerCase() : undefined;
    if (prefix) prefixes.push(prefix);

    const bullet = humanizeFallbackBullet(rawBody, prefix);
    const key = bullet.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    bullets.push(bullet);
    if (bullets.length >= MAX_BULLET_COUNT) break;
  }

  if (!options?.category && !options?.isManual && prefixes.length > 0) {
    if (prefixes.includes('feat')) inferredCategory = 'feat';
    else if (prefixes.includes('fix')) inferredCategory = 'fix';
    else if (prefixes.includes('perf')) inferredCategory = 'perf';
    else if (prefixes.includes('style')) inferredCategory = 'style';
    else if (prefixes.includes('docs')) inferredCategory = 'docs';
  }

  const finalBullets = bullets.length > 0 ? bullets : ['优化了整体使用体验与系统稳定性'];
  const defaultTitleMap: Record<ChangelogCategory, string> = {
    feat: '新功能上线与体验升级',
    improve: '功能体验优化与常规更新',
    fix: '问题修复与稳定性优化',
    perf: '性能与响应速度优化',
    style: '界面视觉与交互优化',
    docs: '使用说明与内容更新',
    manual: '万物阁系统公告',
  };

  const cleanManualTitle = stripSensitiveRepoInfo(options?.title || '').slice(0, 60);
  const title = cleanManualTitle
    ? cleanManualTitle
    : finalBullets.length === 1 && /[\u4e00-\u9fa5]/.test(finalBullets[0]) && finalBullets[0].length <= 36
    ? finalBullets[0]
    : options?.version
    ? `版本 ${options.version} 更新`
    : defaultTitleMap[inferredCategory];

  return {
    title,
    category: inferredCategory,
    bullets: finalBullets,
    content: finalBullets.map((b) => `• ${b}`).join('\n'),
    aiPolished: false,
  };
}

function getGeminiApiKeys(): string[] {
  const rawPool = [
    ...(Deno.env.get('GEMINI_API_KEYS') || '').split(','),
    Deno.env.get('GEMINI_API_KEY') || '',
  ];
  return pickGeminiApiKeyOrder(rawPool, Math.floor(Math.random() * 1000));
}

async function polishWithGemini(
  sourceLines: string[],
  options: {
    requestId: string;
    title?: string;
    category?: string;
    version?: string;
    isManual: boolean;
  }
): Promise<GeminiPolishOutcome> {
  const startedAt = Date.now();
  const apiKeys = getGeminiApiKeys();
  if (apiKeys.length === 0) {
    logStructured('warn', 'gemini_skipped_missing_key', {
      requestId: options.requestId,
      code: 'MISSING_API_KEY',
    });
    return {
      entry: null,
      aiStatus: 'fallback',
      aiErrorCode: 'MISSING_API_KEY',
      aiAttempts: 0,
      aiDurationMs: Date.now() - startedAt,
    };
  }

  const model = (Deno.env.get('GEMINI_CHANGELOG_MODEL') || DEFAULT_GEMINI_MODEL).trim();
  const configuredAttemptTimeoutMs = clampAiTimeoutMs(Deno.env.get('GEMINI_TIMEOUT_MS'));
  const cleanTitleDraft = options.title ? stripSensitiveRepoInfo(options.title).slice(0, 80) : '';

  const systemText = [
    '你是「万物阁OmniGe」的中文更新日志编辑。',
    '请将输入的英文或技术化更新摘要润色为面向普通用户的清晰、简洁、自然的简体中文更新日志。',
    '严格要求：',
    '1. 只输出合法 JSON，格式严格为：{"title":"简短中文标题（不超过22字）","category":"feat|improve|fix|perf|style|docs|manual","bullets":["要点1","要点2"]}',
    '2. 绝对禁止出现任何链接、URL、仓库名、分支名、commit SHA、作者名、邮箱、代码文件路径或生硬的代码术语。',
    '3. bullets 数量控制在 1～6 条，每条简明扼要说明用户可感知的改进。',
    '4. 分类含义：feat=新功能，improve=优化，fix=修复，perf=性能，style=界面，docs=说明，manual=公告。',
  ].join('\n');

  let lastErrorCode: GeminiErrorCode = 'UNKNOWN_ERROR';
  let attemptsExecuted = 0;

  for (let attempt = 1; attempt <= AI_MAX_ATTEMPTS; attempt += 1) {
    const attemptTimeoutMs =
      attempt === 1
        ? configuredAttemptTimeoutMs
        : computeNextAttemptTimeoutMs({
            attemptTimeoutMs: configuredAttemptTimeoutMs,
            totalBudgetMs: AI_TOTAL_BUDGET_MS,
            elapsedMs: Date.now() - startedAt,
            backoffMs: AI_RETRY_BACKOFF_MS,
            minRemainingMs: AI_RETRY_MIN_REMAINING_MS,
            nextAttempt: attempt,
            maxAttempts: AI_MAX_ATTEMPTS,
          });

    if (attemptTimeoutMs <= 0) {
      logStructured('warn', 'gemini_retry_skipped_budget', {
        requestId: options.requestId,
        model,
        lastErrorCode,
        elapsedMs: Date.now() - startedAt,
        totalBudgetMs: AI_TOTAL_BUDGET_MS,
      });
      break;
    }

    if (attempt > 1) {
      await sleep(AI_RETRY_BACKOFF_MS);
    }

    attemptsExecuted = attempt;
    const compacted = compactChangelogLines(
      sourceLines,
      attempt === 1 ? PRIMARY_COMPACTION : RETRY_COMPACTION
    );
    const promptLines = compacted.lines.length > 0 ? compacted.lines : cleanTitleDraft ? [cleanTitleDraft] : [];
    const promptInput = cleanTitleDraft
      ? `标题草稿：${cleanTitleDraft}\n变更说明：\n${promptLines.map((l) => `- ${l}`).join('\n')}`
      : `本次变更摘要：\n${promptLines.map((l) => `- ${l}`).join('\n')}`;

    const apiKey = apiKeys[(attempt - 1) % apiKeys.length];
    const controller = new AbortController();
    let timedOut = false;
    const attemptStartedAt = Date.now();
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort(new DOMException(`AI_TIMEOUT after ${attemptTimeoutMs}ms`, 'TimeoutError'));
      } catch {
        controller.abort();
      }
    }, attemptTimeoutMs);

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemText }] },
            contents: [{ role: 'user', parts: [{ text: promptInput }] }],
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      const attemptDurationMs = Date.now() - attemptStartedAt;

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const classified = classifyGeminiError({ httpStatus: res.status });
        lastErrorCode = classified.code;
        logStructured('error', 'gemini_http_error', {
          requestId: options.requestId,
          model,
          attempt,
          maxAttempts: AI_MAX_ATTEMPTS,
          code: classified.code,
          retryable: classified.retryable,
          httpStatus: res.status,
          durationMs: attemptDurationMs,
          timeoutMs: attemptTimeoutMs,
          promptChars: promptInput.length,
          lineCount: promptLines.length,
          truncated: compacted.truncated,
          droppedCount: compacted.droppedCount,
          detail: redactForLog(errText, 240),
        });
        if (!classified.retryable) break;
        continue;
      }

      const data = await res.json();
      const candidate = data?.candidates?.[0];
      const finishReason = typeof candidate?.finishReason === 'string' ? candidate.finishReason : undefined;
      const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
      const rawText = parts
        .filter((p: { text?: unknown; thought?: unknown }) => !p?.thought && typeof p?.text === 'string')
        .map((p: { text: string }) => p.text)
        .join('')
        .trim();

      if (!rawText) {
        lastErrorCode = 'EMPTY_RESPONSE';
        logStructured('error', 'gemini_empty_response', {
          requestId: options.requestId,
          model,
          attempt,
          maxAttempts: AI_MAX_ATTEMPTS,
          code: lastErrorCode,
          durationMs: attemptDurationMs,
          finishReason,
          promptChars: promptInput.length,
          lineCount: promptLines.length,
        });
        continue;
      }

      const parsed = parseGeminiJsonPayload(rawText);
      if (!parsed) {
        lastErrorCode = 'INVALID_JSON';
        logStructured('error', 'gemini_invalid_json', {
          requestId: options.requestId,
          model,
          attempt,
          maxAttempts: AI_MAX_ATTEMPTS,
          code: lastErrorCode,
          durationMs: attemptDurationMs,
          finishReason,
          sample: redactForLog(rawText, 180),
        });
        continue;
      }

      const title = stripSensitiveRepoInfo(String(parsed.title || '')).slice(0, 60);
      const category = options.category
        ? normalizeCategory(options.category)
        : normalizeCategory(String(parsed.category || (options.isManual ? 'manual' : 'improve')));
      const rawBullets = Array.isArray(parsed.bullets) ? parsed.bullets : [];
      const bullets = rawBullets
        .map((item) => stripSensitiveRepoInfo(String(item || '')))
        .map((item) => item.replace(/^[•\-*·\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, MAX_BULLET_COUNT);

      if (!title || bullets.length === 0) {
        lastErrorCode = 'INVALID_SCHEMA';
        logStructured('error', 'gemini_invalid_schema', {
          requestId: options.requestId,
          model,
          attempt,
          code: lastErrorCode,
          durationMs: attemptDurationMs,
          finishReason,
          hasTitle: Boolean(title),
          bulletCount: bullets.length,
        });
        break;
      }

      logStructured('info', 'gemini_polish_ok', {
        requestId: options.requestId,
        model,
        attempt,
        durationMs: attemptDurationMs,
        totalDurationMs: Date.now() - startedAt,
        promptChars: promptInput.length,
        lineCount: promptLines.length,
        truncated: compacted.truncated,
        droppedCount: compacted.droppedCount,
        finishReason,
      });

      return {
        entry: {
          title,
          category,
          bullets,
          content: bullets.map((b) => `• ${b}`).join('\n'),
          aiPolished: true,
        },
        aiStatus: 'ok',
        aiAttempts: attempt,
        aiDurationMs: Date.now() - startedAt,
      };
    } catch (err) {
      const attemptDurationMs = Date.now() - attemptStartedAt;
      const classified = classifyGeminiError({ err, timedOut });
      lastErrorCode = classified.code;
      logStructured('error', 'gemini_request_exception', {
        requestId: options.requestId,
        model,
        attempt,
        maxAttempts: AI_MAX_ATTEMPTS,
        code: classified.code,
        retryable: classified.retryable,
        timedOut,
        durationMs: attemptDurationMs,
        timeoutMs: attemptTimeoutMs,
        promptChars: promptInput.length,
        lineCount: promptLines.length,
        truncated: compacted.truncated,
        droppedCount: compacted.droppedCount,
        summary: classified.summary,
      });
      if (!classified.retryable) break;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    entry: null,
    aiStatus: 'fallback',
    aiErrorCode: lastErrorCode,
    aiAttempts: attemptsExecuted,
    aiDurationMs: Date.now() - startedAt,
  };
}

async function sendDiscordEmbed(
  entry: PolishedEntry,
  version: string | undefined,
  requestId: string
): Promise<boolean> {
  const webhookUrl = (Deno.env.get('DISCORD_CHANGELOG_WEBHOOK_URL') || '').trim();
  if (!webhookUrl || !isValidDiscordWebhookUrl(webhookUrl)) {
    logStructured('warn', 'discord_skipped_invalid_webhook', { requestId });
    return false;
  }

  const meta = CATEGORY_META[entry.category] || CATEGORY_META.improve;
  const safeTitle = stripSensitiveRepoInfo(entry.title).slice(0, 200);
  const safeDesc = entry.bullets
    .map((b) => `• ${stripSensitiveRepoInfo(b)}`)
    .filter((b) => b.length > 2)
    .join('\n')
    .slice(0, 3800);

  const fields: Array<{ name: string; value: string; inline: boolean }> = [
    { name: '分类', value: `${meta.emoji} ${meta.label}`, inline: true },
  ];
  if (version) {
    fields.push({ name: '版本', value: `v${version.replace(/^v/i, '')}`, inline: true });
  }

  const payload = {
    username: '万物阁更新日志',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `${meta.emoji} ${safeTitle}`,
        description: safeDesc || '体验优化与常规更新。',
        color: meta.color,
        fields,
        footer: { text: DISCORD_EMBED_FOOTER },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort(new DOMException(`DISCORD_TIMEOUT after ${DISCORD_TIMEOUT_MS}ms`, 'TimeoutError'));
    } catch {
      controller.abort();
    }
  }, DISCORD_TIMEOUT_MS);

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      logStructured('error', 'discord_http_error', {
        requestId,
        httpStatus: res.status,
        detail: redactForLog(errText, 200),
      });
    }
    return res.ok;
  } catch (err) {
    logStructured('error', 'discord_request_exception', {
      requestId,
      timedOut,
      code: timedOut ? 'DISCORD_TIMEOUT' : 'DISCORD_NETWORK_ERROR',
      detail: redactForLog(err instanceof Error ? err.message : String(err), 160),
    });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonRes(req, { error: 'Method not allowed' }, 405);
  }

  const requestId =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonRes(req, { error: 'Server configuration missing' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 鉴权：允许自定义 Secret Header（GitHub Actions）或管理员 JWT（后台手动发布）
  const expectedSecret = (Deno.env.get('CHANGELOG_SYNC_SECRET') || '').trim();
  const headerSecret = (req.headers.get('x-changelog-secret') || '').trim();
  const authHeader = (req.headers.get('Authorization') || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  let authorized = false;
  let authSource: 'webhook' | 'admin' = 'webhook';

  if (expectedSecret && headerSecret && timingSafeEqualStr(headerSecret, expectedSecret)) {
    authorized = true;
    authSource = 'webhook';
  } else if (expectedSecret && bearerToken && timingSafeEqualStr(bearerToken, expectedSecret)) {
    authorized = true;
    authSource = 'webhook';
  } else if (bearerToken) {
    const { data: userData, error: userErr } = await adminClient.auth.getUser(bearerToken);
    if (!userErr && userData?.user?.id) {
      const uid = userData.user.id;
      const { data: isAdminRpc } = await adminClient.rpc('is_app_admin', { p_user_id: uid });
      if (isAdminRpc === true) {
        authorized = true;
        authSource = 'admin';
      } else {
        const { data: profile } = await adminClient
          .from('profiles')
          .select('role')
          .eq('id', uid)
          .maybeSingle();
        const role = String(profile?.role || '').toLowerCase();
        if (role === 'admin' || role === 'super_admin' || role === 'owner') {
          authorized = true;
          authSource = 'admin';
        }
      }
    }
  }

  if (!authorized) {
    return jsonRes(req, { error: 'Unauthorized' }, 401);
  }

  let body: IncomingRequestBody;
  try {
    body = (await req.json()) as IncomingRequestBody;
  } catch {
    return jsonRes(req, { error: 'Invalid JSON payload' }, 400);
  }

  const isManual =
    authSource === 'admin' && body.source !== 'auto' && !Array.isArray(body.commits);
  const version = sanitizeVersion(body.version);
  const rawLines = Array.isArray(body.commits)
    ? extractCommitMessages(body.commits)
    : normalizeContentLines(String(body.content || ''));

  const rawTitle = stripSensitiveRepoInfo(String(body.title || '')).slice(0, 80);

  if (rawLines.length === 0 && !rawTitle) {
    return jsonRes(req, { ok: true, skipped: true, reason: 'No public update notes found' });
  }

  // 计算不可反查的幂等去重键（防止重复推送到 changelogs 和 Discord）
  const rawDedupSeed =
    typeof body.dedupKey === 'string' && body.dedupKey.trim()
      ? body.dedupKey.trim()
      : `${isManual ? 'manual' : 'auto'}::${version || ''}::${rawTitle}::${rawLines.join('|')}`;
  const dedupKey = await sha256Opaque(rawDedupSeed);

  const { data: existingRow } = await adminClient
    .from('changelogs')
    .select('id, title, commit_type, discord_synced_at')
    .eq('dedup_key', dedupKey)
    .maybeSingle();

  if (existingRow) {
    return jsonRes(req, {
      ok: true,
      duplicate: true,
      id: existingRow.id,
      discordSynced: Boolean(existingRow.discord_synced_at),
    });
  }

  // AI 美化 + 严格二次脱敏（失败、超时或未配置时自动降级为安全的本地脱敏摘要）
  let polishOutcome: GeminiPolishOutcome = {
    entry: null,
    aiStatus: 'skipped',
    aiAttempts: 0,
    aiDurationMs: 0,
  };

  if (!body.skipAi) {
    polishOutcome = await polishWithGemini(rawLines.length > 0 ? rawLines : [rawTitle], {
      requestId,
      title: rawTitle || undefined,
      category: body.category,
      version,
      isManual,
    });
  }

  const entry =
    polishOutcome.entry ||
    buildFallbackEntry(rawLines.length > 0 ? rawLines : [rawTitle], {
      title: rawTitle || undefined,
      category: body.category,
      version,
      isManual,
    });

  const { data: inserted, error: insertError } = await adminClient
    .from('changelogs')
    .insert({
      type: isManual ? 'notice' : 'release',
      title: entry.title,
      content: entry.content,
      bullets: entry.bullets,
      commit_type: entry.category,
      version: version || null,
      source: isManual ? 'admin' : 'auto',
      ai_polished: entry.aiPolished,
      dedup_key: dedupKey,
      author: '万物阁团队',
    })
    .select('id, title, content, bullets, commit_type, version, ai_polished, created_at')
    .single();

  if (insertError) {
    logStructured('error', 'changelog_insert_failed', {
      requestId,
      detail: redactForLog(insertError.message || 'insert error', 200),
    });
    return jsonRes(req, { error: 'Failed to store changelog entry' }, 500);
  }

  let discordSynced = false;
  if (!body.skipDiscord) {
    discordSynced = await sendDiscordEmbed(entry, version, requestId);
    if (discordSynced && inserted?.id) {
      await adminClient
        .from('changelogs')
        .update({ discord_synced_at: new Date().toISOString() })
        .eq('id', inserted.id);
    }
  }

  return jsonRes(req, {
    ok: true,
    requestId,
    duplicate: false,
    discordSynced,
    aiPolished: entry.aiPolished,
    aiStatus: polishOutcome.aiStatus,
    aiErrorCode: polishOutcome.aiErrorCode,
    aiAttempts: polishOutcome.aiAttempts,
    aiDurationMs: polishOutcome.aiDurationMs,
    entry: inserted,
  });
});