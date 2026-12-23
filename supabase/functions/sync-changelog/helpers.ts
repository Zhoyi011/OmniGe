// supabase/functions/sync-changelog/helpers.ts
// 纯函数辅助模块：变更摘要脱敏/去重/截断、超时预算与重试策略、错误分类与日志脱敏。
// 零 Deno 全局与远程导入依赖，供 Edge Function 与 Node 单元测试共用。

export type ChangelogCategory = 'feat' | 'improve' | 'fix' | 'perf' | 'style' | 'docs' | 'manual';

export type GeminiErrorCode =
  | 'MISSING_API_KEY'
  | 'AI_TIMEOUT'
  | 'ABORT_EXTERNAL'
  | 'UPSTREAM_RATE_LIMIT'
  | 'UPSTREAM_SERVER_ERROR'
  | 'UPSTREAM_AUTH_ERROR'
  | 'UPSTREAM_CLIENT_ERROR'
  | 'NETWORK_ERROR'
  | 'EMPTY_RESPONSE'
  | 'INVALID_JSON'
  | 'INVALID_SCHEMA'
  | 'UNKNOWN_ERROR';

export interface CompactionOptions {
  maxLines?: number;
  maxLineChars?: number;
  maxTotalChars?: number;
}

export interface CompactionResult {
  lines: string[];
  truncated: boolean;
  droppedCount: number;
  totalChars: number;
}

export interface ClassifiedGeminiError {
  code: GeminiErrorCode;
  retryable: boolean;
  summary: string;
}

export const AI_ATTEMPT_TIMEOUT_MS = 28_000;
export const AI_MIN_TIMEOUT_MS = 5_000;
export const AI_MAX_TIMEOUT_MS = 45_000;
export const AI_TOTAL_BUDGET_MS = 50_000;
export const AI_MAX_ATTEMPTS = 2;
export const AI_RETRY_BACKOFF_MS = 800;
export const AI_RETRY_MIN_REMAINING_MS = 12_000;
export const DISCORD_TIMEOUT_MS = 8_000;

export const MAX_COMMIT_INPUT_COUNT = 25;
export const MAX_BULLET_COUNT = 10;

export const PRIMARY_COMPACTION: Required<CompactionOptions> = {
  maxLines: 18,
  maxLineChars: 220,
  maxTotalChars: 2_800,
};

export const RETRY_COMPACTION: Required<CompactionOptions> = {
  maxLines: 10,
  maxLineChars: 160,
  maxTotalChars: 1_500,
};

// 给 Gemini 3.x 预留充足的 thinking + 简短 JSON 输出预算，避免截断同时防止失控慢响应
export const GEMINI_MAX_OUTPUT_TOKENS = 2_048;

export function normalizeCategory(raw?: string | null): ChangelogCategory {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'feat' || val === 'feature' || val === '新功能') return 'feat';
  if (val === 'fix' || val === 'bugfix' || val === 'hotfix' || val === '修复') return 'fix';
  if (val === 'perf' || val === 'performance' || val === '性能') return 'perf';
  if (val === 'style' || val === 'ui' || val === '界面') return 'style';
  if (val === 'docs' || val === 'doc' || val === '说明' || val === '文档') return 'docs';
  if (val === 'manual' || val === 'notice' || val === 'announcement' || val === '公告') {
    return 'manual';
  }
  return 'improve';
}

export function stripSensitiveRepoInfo(input: string): string {
  if (!input) return '';
  let text = String(input);
  text = text.replace(
    /\[([^\]]*)\]\((https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|gist\.github\.com)[^)]*)\)/gi,
    '$1'
  );
  text = text.replace(
    /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|gist\.github\.com|api\.github\.com)\/[^\s"'<>）)]*/gi,
    ''
  );
  text = text.replace(/\bgit@[a-z0-9.-]+:[^\s"'<>]+/gi, '');
  text = text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '');
  text = text.replace(/\b(?:commit|sha)\s*[:=#]?\s*[a-f0-9]{7,40}\b/gi, '');
  text = text.replace(/\b[a-f0-9]{40}\b/gi, '');
  text = text.replace(/\b(?:co-authored-by|signed-off-by)\s*:[^\n]*/gi, '');
  text = text.replace(/(?:仓库|repo|repository)\s*[:：]\s*[a-z0-9_.-]+\/[a-z0-9_.-]+/gi, '');
  // 额外清理推送文本中的任意外链 URL，避免自动生成预览卡片或暴露外部地址
  text = text.replace(/https?:\/\/[^\s"'<>）)]+/gi, '');
  text = text.replace(/\(\s*\)|\[\s*\]|（\s*）/g, '');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

export function redactForLog(input: string, maxLen = 240): string {
  if (!input) return '';
  let text = stripSensitiveRepoInfo(String(input));
  text = text.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]');
  text = text.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
  text = text.replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  text = text.replace(/\s+/g, ' ').trim();
  return text.slice(0, maxLen);
}

export function sanitizeVersion(raw?: string | null): string | undefined {
  const cleaned = stripSensitiveRepoInfo(String(raw || ''))
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 32);
  if (!cleaned || /^[a-f0-9]{7,40}$/i.test(cleaned)) return undefined;
  return cleaned;
}

export function isNoiseChangelogLine(line: string): boolean {
  const s = line.trim();
  if (!s) return true;
  if (/^merge\b/i.test(s)) return true;
  if (/^\[(?:skip ci|ci skip)\]/i.test(s)) return true;
  if (/^chore\(release\)\s*:/i.test(s)) return true;
  if (/^diff --git\b/i.test(s)) return true;
  if (/^index [a-f0-9]{7,}\.\.[a-f0-9]{7,}/i.test(s)) return true;
  if (/^@@\s*-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s*@@/.test(s)) return true;
  if (/^(?:---|\+\+\+)\s+[ab]\//.test(s)) return true;
  if (/^[-=*_#·•\s]+$/.test(s)) return true;
  return false;
}

/**
 * 清洗、去噪、去重并按行数/单行长度/总字符数裁剪变更摘要，防止超长上下文拖慢 Gemini 响应。
 */
export function compactChangelogLines(
  rawLines: readonly string[],
  options?: CompactionOptions
): CompactionResult {
  const maxLines = Math.max(1, options?.maxLines ?? PRIMARY_COMPACTION.maxLines);
  const maxLineChars = Math.max(20, options?.maxLineChars ?? PRIMARY_COMPACTION.maxLineChars);
  const maxTotalChars = Math.max(100, options?.maxTotalChars ?? PRIMARY_COMPACTION.maxTotalChars);

  const seen = new Set<string>();
  const lines: string[] = [];
  let totalChars = 0;
  let droppedCount = 0;
  let truncated = false;

  for (const raw of rawLines) {
    const clean = stripSensitiveRepoInfo(String(raw || ''));
    if (!clean || isNoiseChangelogLine(clean)) {
      continue;
    }

    const dedupKey = clean.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!dedupKey || seen.has(dedupKey)) {
      continue;
    }
    seen.add(dedupKey);

    if (lines.length >= maxLines) {
      truncated = true;
      droppedCount += 1;
      continue;
    }

    let candidate = clean.replace(/\s+/g, ' ').trim();
    if (candidate.length > maxLineChars) {
      candidate = `${candidate.slice(0, maxLineChars - 1)}…`;
      truncated = true;
    }

    const remaining = maxTotalChars - totalChars;
    if (remaining <= 0) {
      truncated = true;
      droppedCount += 1;
      continue;
    }

    if (candidate.length > remaining) {
      if (remaining < 24 && lines.length > 0) {
        truncated = true;
        droppedCount += 1;
        continue;
      }
      candidate = `${candidate.slice(0, Math.max(1, remaining - 1))}…`;
      truncated = true;
    }

    lines.push(candidate);
    totalChars += candidate.length;
  }

  return { lines, truncated, droppedCount, totalChars };
}

export function extractCommitMessages(rawCommits: unknown[]): string[] {
  const candidates: string[] = [];
  for (const item of rawCommits.slice(0, MAX_COMMIT_INPUT_COUNT * 2)) {
    let msg = '';
    if (typeof item === 'string') {
      msg = item;
    } else if (item && typeof item === 'object' && 'message' in item) {
      // 显式仅读取 message 字段，丢弃 url / html_url / sha / author / repository 等全部敏感字段
      msg = String((item as { message?: unknown }).message || '');
    }
    const clean = stripSensitiveRepoInfo(msg);
    if (!clean) continue;
    const firstLine = clean.split(/\r?\n/)[0]?.trim() || '';
    if (!firstLine || isNoiseChangelogLine(firstLine)) continue;
    candidates.push(firstLine);
  }
  return compactChangelogLines(candidates, {
    maxLines: MAX_COMMIT_INPUT_COUNT,
    maxLineChars: 220,
    maxTotalChars: 4_000,
  }).lines;
}

export function normalizeContentLines(rawContent: string): string[] {
  const split = stripSensitiveRepoInfo(String(rawContent || ''))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return compactChangelogLines(split, {
    maxLines: MAX_COMMIT_INPUT_COUNT,
    maxLineChars: 220,
    maxTotalChars: 4_000,
  }).lines;
}

export function clampAiTimeoutMs(raw?: string | null): number {
  const parsed = Number.parseInt(String(raw || '').trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return AI_ATTEMPT_TIMEOUT_MS;
  return Math.min(AI_MAX_TIMEOUT_MS, Math.max(AI_MIN_TIMEOUT_MS, parsed));
}

export function pickGeminiApiKeyOrder(pool: readonly string[], startSeed = 0): string[] {
  const clean = pool.map((k) => k.trim()).filter((k) => k.length > 10);
  if (clean.length <= 1) return clean;
  const offset = Math.abs(Math.floor(startSeed)) % clean.length;
  return [...clean.slice(offset), ...clean.slice(0, offset)];
}

export function computeNextAttemptTimeoutMs(params: {
  attemptTimeoutMs: number;
  totalBudgetMs: number;
  elapsedMs: number;
  backoffMs?: number;
  minRemainingMs?: number;
  nextAttempt: number;
  maxAttempts: number;
}): number {
  if (params.nextAttempt > params.maxAttempts) return 0;
  const backoff = Math.max(0, params.backoffMs ?? AI_RETRY_BACKOFF_MS);
  const minRemaining = Math.max(1_000, params.minRemainingMs ?? AI_RETRY_MIN_REMAINING_MS);
  const remainingAfterBackoff = params.totalBudgetMs - params.elapsedMs - backoff;
  if (remainingAfterBackoff < minRemaining) return 0;
  return Math.min(params.attemptTimeoutMs, remainingAfterBackoff);
}

export function classifyGeminiError(params: {
  err?: unknown;
  timedOut?: boolean;
  httpStatus?: number;
}): ClassifiedGeminiError {
  if (params.timedOut) {
    return {
      code: 'AI_TIMEOUT',
      retryable: true,
      summary: 'Gemini 请求超时被主动中止',
    };
  }

  if (typeof params.httpStatus === 'number') {
    const status = params.httpStatus;
    if (status === 429) {
      return {
        code: 'UPSTREAM_RATE_LIMIT',
        retryable: true,
        summary: 'Gemini 触发频率限制 (HTTP 429)',
      };
    }
    if (status === 401 || status === 403) {
      return {
        code: 'UPSTREAM_AUTH_ERROR',
        retryable: false,
        summary: `Gemini 鉴权失败 (HTTP ${status})`,
      };
    }
    if (status >= 500) {
      return {
        code: 'UPSTREAM_SERVER_ERROR',
        retryable: true,
        summary: `Gemini 服务端临时异常 (HTTP ${status})`,
      };
    }
    if (status >= 400) {
      return {
        code: 'UPSTREAM_CLIENT_ERROR',
        retryable: false,
        summary: `Gemini 请求参数被拒绝 (HTTP ${status})`,
      };
    }
  }

  const errObj = params.err as { name?: unknown; message?: unknown; cause?: unknown } | undefined;
  const errName = typeof errObj?.name === 'string' ? errObj.name : '';
  const errMsg =
    errObj instanceof Error
      ? errObj.message
      : typeof errObj?.message === 'string'
      ? errObj.message
      : String(params.err ?? '');

  if (errName === 'TimeoutError' || /AI_TIMEOUT|timed?\s*out/i.test(errMsg)) {
    return {
      code: 'AI_TIMEOUT',
      retryable: true,
      summary: 'Gemini 请求超时',
    };
  }

  if (errName === 'AbortError' || /aborted/i.test(errMsg)) {
    return {
      code: 'ABORT_EXTERNAL',
      retryable: false,
      summary: 'Gemini 请求被外部信号中止',
    };
  }

  if (errName === 'TypeError' || /fetch failed|network|dns|econnreset|socket/i.test(errMsg)) {
    return {
      code: 'NETWORK_ERROR',
      retryable: true,
      summary: '连接 Gemini 网络异常',
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    retryable: false,
    summary: redactForLog(errMsg, 120) || '未知异常',
  };
}

export function parseGeminiJsonPayload(rawText: string): {
  title?: unknown;
  category?: unknown;
  bullets?: unknown;
} | null {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return null;

  const tryParse = (candidate: string) => {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as { title?: unknown; category?: unknown; bullets?: unknown };
    }
    return null;
  };

  try {
    return tryParse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return tryParse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function isValidDiscordWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const hostOk =
      parsed.hostname === 'discord.com' ||
      parsed.hostname === 'discordapp.com' ||
      parsed.hostname === 'ptb.discord.com' ||
      parsed.hostname === 'canary.discord.com';
    return hostOk && parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}
