// client/src/services/clientLogHelpers.ts
// 纯函数模块：敏感信息脱敏、环形缓冲区裁剪、过滤检索、复制格式化与错误识别（便于单元测试）

export type ClientLogLevel = 'info' | 'warn' | 'error';
export type ClientLogStatus = 'pending' | 'reviewed' | 'resolved';

export interface ClientLogRouteSnapshot {
  pathname: string;
  search: string;
  hash: string;
}

export interface ClientLogEnvSnapshot {
  platform: string;
  os: string;
  appVersion: string;
  viewport: string;
  userAgent: string;
  language: string;
  online: boolean;
  isCapacitorNative: boolean;
  isTauriDesktop: boolean;
  timestamp: string;
}

export interface ClientLogEntry {
  id: string;
  timestamp: string;
  level: ClientLogLevel;
  module: string;
  message: string;
  stack?: string;
  componentStack?: string;
  route: ClientLogRouteSnapshot;
  platform: string;
  appVersion: string;
  meta?: Record<string, unknown>;
}

export interface ClientLogFilterOptions {
  level?: 'all' | ClientLogLevel;
  query?: string;
}

export interface ClientLogUploadPayload {
  summary: string;
  userNote?: string;
  triggerLevel?: ClientLogLevel;
  errorName?: string;
  errorStack?: string;
  componentStack?: string;
  entries?: ClientLogEntry[];
}

export interface ClientLogRecord {
  id: string;
  source: 'client_log';
  reporterUserId: string | null;
  reporterName: string;
  anonymousId: string;
  level: ClientLogLevel;
  summary: string;
  userNote: string;
  errorName: string;
  errorStack: string;
  componentStack: string;
  routePathname: string;
  routeSearch: string;
  routeHash: string;
  appVersion: string;
  platform: string;
  envSnapshot: Partial<ClientLogEnvSnapshot> & Record<string, unknown>;
  contextLogs: ClientLogEntry[];
  status: ClientLogStatus;
  adminNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export const MAX_CLIENT_LOG_ENTRIES = 400;
export const MAX_SINGLE_MESSAGE_LENGTH = 2000;
export const MAX_SINGLE_STACK_LENGTH = 12000;
export const MAX_COMPONENT_STACK_LENGTH = 10000;
export const MAX_CONTEXT_LOGS_FOR_UPLOAD = 120;
export const MAX_PERSIST_BYTES = 512 * 1024;
export const MAX_FULL_STACK_PERSIST_ENTRIES = 25;

const SENSITIVE_KEY_PATTERN =
  /(?:^|[_.-])(token|access_?token|refresh_?token|id_?token|auth|authorization|password|passwd|pwd|secret|api_?key|apikey|client_?secret|cookie|set-?cookie|session_?id|private_?key|service_?role|supabase_?key|anon_?key|x-?api-?key|x-?auth-?token)(?:$|[_.-])/i;

const KEY_VALUE_QUERY_OR_HEADER_RE =
  /\b(authorization|access_token|refresh_token|id_token|x-auth-token|x-api-key|token|password|passwd|secret|api_key|apikey|client_secret|cookie|set-cookie|session_id|private_key|service_role|supabase_key|anon_key|sb_secret)\s*([=:])\s*(?!Bearer\b)("[^"]*"|'[^']*'|[^\s&,;}\]]+)/gi;

const JSON_SENSITIVE_FIELD_RE =
  /"(authorization|access_?token|refresh_?token|id_?token|x-?auth-?token|x-?api-?key|token|password|passwd|secret|api_?key|apikey|client_?secret|cookie|set-?cookie|session_?id|private_?key|service_?role|supabase_?key|anon_?key)"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/gi;

const BEARER_RE = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const KNOWN_API_KEY_RE =
  /\b(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|gho_[0-9A-Za-z]{20,}|sb_secret_[0-9A-Za-z_-]{12,}|sb_publishable_[0-9A-Za-z_-]{12,})\b/g;
const EMAIL_RE = /\b([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const CN_PHONE_RE = /(?<!\d)(?:\+?86[- ]?)?(1[3-9]\d)\d{4}(\d{4})(?!\d)/g;

export function truncateText(input: string, maxLength: number): string {
  if (input.length <= maxLength) return input;
  return `${input.slice(0, Math.max(0, maxLength - 18))}...[truncated:${input.length}]`;
}

export function redactSensitiveText(input: string): string {
  if (!input) return '';
  let out = input;

  // 1. Authorization Bearer 令牌
  out = out.replace(BEARER_RE, '$1 [REDACTED]');

  // 2. JSON 字符串字段脱敏（先处理 JSON，避免引号被后续正则截断）
  out = out.replace(JSON_SENSITIVE_FIELD_RE, (_m, key: string) => {
    return `"${key}":"[REDACTED]"`;
  });

  // 3. 查询参数 / Header / key=value 脱敏
  out = out.replace(KEY_VALUE_QUERY_OR_HEADER_RE, (_m, key: string, sep: string) => {
    return `${key}${sep}[REDACTED]`;
  });

  // 4. JWT 令牌
  out = out.replace(JWT_RE, '[REDACTED_JWT]');

  // 5. 常见 API 密钥前缀
  out = out.replace(KNOWN_API_KEY_RE, (match) => {
    const prefix = match.slice(0, 6);
    return `${prefix}[REDACTED]`;
  });

  // 6. 完整邮箱脱敏（保留首字符与域名，便于排查同域问题）
  out = out.replace(EMAIL_RE, (_m, local: string, domain: string) => {
    const visible = local.length > 0 ? local[0] : '*';
    return `${visible}***@${domain}`;
  });

  // 7. 中国大陆手机号脱敏
  out = out.replace(CN_PHONE_RE, '$1****$2');

  return out;
}

export function sanitizeLogValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return truncateText(redactSensitiveText(value), MAX_SINGLE_MESSAGE_LENGTH);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'function') {
    return `[Function ${value.name || 'anonymous'}]`;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: truncateText(redactSensitiveText(value.message || ''), MAX_SINGLE_MESSAGE_LENGTH),
      stack: value.stack
        ? truncateText(redactSensitiveText(value.stack), MAX_SINGLE_STACK_LENGTH)
        : undefined,
    };
  }
  if (typeof value !== 'object') {
    return String(value);
  }

  if (seen.has(value)) return '[Circular]';
  if (depth >= 4) return '[MaxDepth]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => sanitizeLogValue(item, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 30);
  for (const [key, val] of entries) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = sanitizeLogValue(val, depth + 1, seen);
    }
  }
  return out;
}

export function sanitizeRouteSnapshot(
  route?: Partial<ClientLogRouteSnapshot>
): ClientLogRouteSnapshot {
  const pathname = typeof route?.pathname === 'string' && route.pathname ? route.pathname : '/';
  const rawSearch = typeof route?.search === 'string' ? route.search : '';
  const rawHash = typeof route?.hash === 'string' ? route.hash : '';
  return {
    pathname: truncateText(redactSensitiveText(pathname), 300),
    search: truncateText(redactSensitiveText(rawSearch), 500),
    hash: truncateText(redactSensitiveText(rawHash), 300),
  };
}

export function appendRingBufferLog(
  buffer: readonly ClientLogEntry[],
  entry: ClientLogEntry,
  maxEntries = MAX_CLIENT_LOG_ENTRIES
): ClientLogEntry[] {
  const safeMax = Math.max(1, Math.floor(maxEntries));
  const next = [...buffer, entry];
  if (next.length <= safeMax) return next;
  return next.slice(next.length - safeMax);
}

function estimateJsonByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

/**
 * 按字节预算裁剪本地持久化日志：
 * 1. 先限制仅保留最近 N 条日志的完整长堆栈（更早日志截断堆栈，保留排查摘要）
 * 2. 若仍超过字节上限，循环丢弃最旧记录，防止挤占同域 localStorage 登录态配额
 */
export function trimLogsToByteBudget(
  entries: readonly ClientLogEntry[],
  maxBytes = MAX_PERSIST_BYTES,
  keepFullStackCount = MAX_FULL_STACK_PERSIST_ENTRIES
): ClientLogEntry[] {
  if (entries.length === 0) return [];
  const safeMaxBytes = Math.max(4096, Math.floor(maxBytes));
  const safeFullStack = Math.max(1, Math.floor(keepFullStackCount));

  const trimmedStacks = entries.map((entry, idx) => {
    const isRecent = idx >= entries.length - safeFullStack;
    if (isRecent) return entry;
    const nextStack = entry.stack && entry.stack.length > 400 ? truncateText(entry.stack, 400) : entry.stack;
    const nextComp =
      entry.componentStack && entry.componentStack.length > 300
        ? truncateText(entry.componentStack, 300)
        : entry.componentStack;
    if (nextStack === entry.stack && nextComp === entry.componentStack) {
      return entry;
    }
    return {
      ...entry,
      stack: nextStack,
      componentStack: nextComp,
    };
  });

  let start = 0;
  let candidate = trimmedStacks;
  while (start < trimmedStacks.length - 1) {
    candidate = trimmedStacks.slice(start);
    const bytes = estimateJsonByteLength(JSON.stringify(candidate));
    if (bytes <= safeMaxBytes) {
      return candidate;
    }
    const dropStep = Math.max(1, Math.floor((trimmedStacks.length - start) * 0.25));
    start += dropStep;
  }

  const last = trimmedStacks[trimmedStacks.length - 1];
  const singleBytes = estimateJsonByteLength(JSON.stringify([last]));
  if (singleBytes <= safeMaxBytes) {
    return [last];
  }
  return [
    {
      ...last,
      message: truncateText(last.message, 500),
      stack: last.stack ? truncateText(last.stack, 1000) : undefined,
      componentStack: last.componentStack ? truncateText(last.componentStack, 600) : undefined,
      meta: undefined,
    },
  ];
}

export function filterClientLogs(
  entries: readonly ClientLogEntry[],
  options: ClientLogFilterOptions
): ClientLogEntry[] {
  const level = options.level || 'all';
  const query = (options.query || '').trim().toLowerCase();

  return entries.filter((entry) => {
    if (level !== 'all' && entry.level !== level) {
      return false;
    }
    if (!query) return true;
    const haystack = [
      entry.module,
      entry.message,
      entry.stack || '',
      entry.componentStack || '',
      entry.route?.pathname || '',
      entry.route?.search || '',
      entry.platform || '',
    ]
      .join('\n')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function formatRouteDisplay(route?: Partial<ClientLogRouteSnapshot>): string {
  const p = route?.pathname || '/';
  const s = route?.search || '';
  const h = route?.hash || '';
  return `${p}${s}${h}`;
}

export function formatLogEntryForCopy(entry: ClientLogEntry): string {
  const lines = [
    `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.module}]`,
    `路由: ${formatRouteDisplay(entry.route)}`,
    `环境: ${entry.platform} · v${entry.appVersion || 'unknown'}`,
    `摘要: ${entry.message}`,
  ];
  if (entry.stack) {
    lines.push('堆栈:', entry.stack);
  }
  if (entry.componentStack) {
    lines.push('组件栈:', entry.componentStack);
  }
  if (entry.meta && Object.keys(entry.meta).length > 0) {
    try {
      lines.push('附加信息:', JSON.stringify(entry.meta, null, 2));
    } catch {
      // ignore serialization failure
    }
  }
  return lines.join('\n');
}

export function formatLogsBundleForCopy(
  entries: readonly ClientLogEntry[],
  env?: Partial<ClientLogEnvSnapshot>
): string {
  const header: string[] = ['=== 万物阁 OmniGe 客户端运行日志 ==='];
  if (env) {
    header.push(
      `时间: ${env.timestamp || new Date().toISOString()}`,
      `平台: ${env.platform || 'web'} (${env.os || 'unknown'}) · v${env.appVersion || 'unknown'}`,
      `视口: ${env.viewport || 'unknown'} · 在线: ${env.online === false ? '否' : '是'}`,
      `UA: ${env.userAgent || 'unknown'}`
    );
  }
  header.push(`条数: ${entries.length}`, '');

  const body = entries.map((e, idx) => `--- #${idx + 1} ---\n${formatLogEntryForCopy(e)}`);
  return [...header, ...body].join('\n');
}

export function summarizeLogsForUpload(
  entries: readonly ClientLogEntry[],
  fallbackSummary?: string
): { summary: string; triggerLevel: ClientLogLevel } {
  const explicit = (fallbackSummary || '').trim();
  if (explicit) {
    return {
      summary: truncateText(redactSensitiveText(explicit), 500),
      triggerLevel: entries.some((e) => e.level === 'error')
        ? 'error'
        : entries.some((e) => e.level === 'warn')
        ? 'warn'
        : 'info',
    };
  }
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].level === 'error') {
      return {
        summary: truncateText(`[${entries[i].module}] ${entries[i].message}`, 500),
        triggerLevel: 'error',
      };
    }
  }
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].level === 'warn') {
      return {
        summary: truncateText(`[${entries[i].module}] ${entries[i].message}`, 500),
        triggerLevel: 'warn',
      };
    }
  }
  const latest = entries[entries.length - 1];
  return {
    summary: latest
      ? truncateText(`[${latest.module}] ${latest.message}`, 500)
      : '用户主动上传客户端诊断日志',
    triggerLevel: latest?.level || 'info',
  };
}

export function isMissingClientLogSchemaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : String(err || '');
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  return (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42883' ||
    /rpc_submit_client_log|client_logs/i.test(msg) &&
      /(not found|does not exist|schema cache|could not find)/i.test(msg)
  );
}
