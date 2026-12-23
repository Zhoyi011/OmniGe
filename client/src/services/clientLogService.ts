// client/src/services/clientLogService.ts
// 跨 Web / PWA / Capacitor Android 的统一客户端日志采集、脱敏缓存与云端上报服务

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { getCurrentAppVersion } from './appUpdateService';
import { getOS, getRuntimePlatform, isCapacitorApp, isTauriDesktop } from '../utils/platform';
import {
  appendRingBufferLog,
  isMissingClientLogSchemaError,
  MAX_CLIENT_LOG_ENTRIES,
  MAX_COMPONENT_STACK_LENGTH,
  MAX_CONTEXT_LOGS_FOR_UPLOAD,
  MAX_PERSIST_BYTES,
  MAX_SINGLE_MESSAGE_LENGTH,
  MAX_SINGLE_STACK_LENGTH,
  redactSensitiveText,
  sanitizeLogValue,
  sanitizeRouteSnapshot,
  summarizeLogsForUpload,
  trimLogsToByteBudget,
  truncateText,
  type ClientLogEntry,
  type ClientLogEnvSnapshot,
  type ClientLogLevel,
  type ClientLogRouteSnapshot,
  type ClientLogUploadPayload,
} from './clientLogHelpers';
import { registerClientLogSink } from './clientLogBridge';

const STORAGE_KEY = 'omnige_client_logs_v1';
const ANON_ID_KEY = 'omnige_client_anon_id_v1';

type LogSubscriber = (logs: ClientLogEntry[]) => void;

let logBuffer: ClientLogEntry[] = [];
let bufferLoaded = false;
let listenersInitialized = false;
let persistTimer: number | null = null;
const subscribers = new Set<LogSubscriber>();

function generateId(prefix = 'log'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getAnonymousClientId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.localStorage.getItem(ANON_ID_KEY);
    if (existing && existing.length <= 128) return existing;
    const created = generateId('anon');
    window.localStorage.setItem(ANON_ID_KEY, created);
    return created;
  } catch {
    return generateId('ephemeral');
  }
}

export function getCurrentRouteSnapshot(): ClientLogRouteSnapshot {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '', hash: '' };
  }
  return sanitizeRouteSnapshot({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  });
}

export function buildEnvSnapshot(): ClientLogEnvSnapshot {
  const isNative = isCapacitorApp();
  const isTauri = isTauriDesktop();
  const runtime = getRuntimePlatform();
  const os = getOS();
  const platform = isNative
    ? `capacitor-${os === 'unknown' ? 'android' : os}`
    : isTauri
    ? `tauri-${os}`
    : runtime;

  const viewport =
    typeof window !== 'undefined'
      ? `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio || 1}x`
      : 'unknown';

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

  return {
    platform,
    os,
    appVersion: getCurrentAppVersion(),
    viewport,
    userAgent: truncateText(redactSensitiveText(ua), 400),
    language: lang,
    online,
    isCapacitorNative: isNative,
    isTauriDesktop: isTauri,
    timestamp: new Date().toISOString(),
  };
}

function loadBuffer(): ClientLogEntry[] {
  if (bufferLoaded) return logBuffer;
  bufferLoaded = true;
  if (typeof window === 'undefined') return logBuffer;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return logBuffer;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      logBuffer = parsed
        .filter(
          (item): item is ClientLogEntry =>
            Boolean(item) &&
            typeof item.id === 'string' &&
            typeof item.message === 'string' &&
            (item.level === 'info' || item.level === 'warn' || item.level === 'error')
        )
        .slice(-MAX_CLIENT_LOG_ENTRIES);
    }
  } catch {
    logBuffer = [];
  }
  return logBuffer;
}

function flushPersist(): void {
  if (typeof window === 'undefined') return;
  const budgeted = trimLogsToByteBudget(logBuffer, MAX_PERSIST_BYTES);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(budgeted));
    logBuffer = budgeted;
  } catch {
    // 若仍触发配额限制，逐步缩小预算后重试，避免挤占登录态存储空间
    for (const fallbackBytes of [128 * 1024, 32 * 1024]) {
      try {
        const trimmed = trimLogsToByteBudget(logBuffer, fallbackBytes, 5);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
        logBuffer = trimmed;
        return;
      } catch {
        // continue shrinking
      }
    }
  }
}

function schedulePersist(immediate = false): void {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (immediate) {
    flushPersist();
    return;
  }
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    flushPersist();
  }, 250);
}

function notifySubscribers(): void {
  const snapshot = [...logBuffer];
  subscribers.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // avoid breaking logging pipeline from subscriber error
    }
  });
}

export function subscribeClientLogs(listener: LogSubscriber): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function getClientLogs(): ClientLogEntry[] {
  return [...loadBuffer()];
}

export function clearClientLogs(): void {
  bufferLoaded = true;
  logBuffer = [];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  notifySubscribers();
}

export interface RecordClientLogInput {
  level: ClientLogLevel;
  module: string;
  message: string;
  stack?: string;
  componentStack?: string;
  meta?: Record<string, unknown>;
  route?: Partial<ClientLogRouteSnapshot>;
  immediatePersist?: boolean;
}

export function recordClientLog(input: RecordClientLogInput): ClientLogEntry {
  const current = loadBuffer();
  const env = buildEnvSnapshot();
  const sanitizedMeta =
    input.meta && typeof input.meta === 'object'
      ? (sanitizeLogValue(input.meta) as Record<string, unknown>)
      : undefined;

  const entry: ClientLogEntry = {
    id: generateId('log'),
    timestamp: env.timestamp,
    level: input.level,
    module: truncateText(redactSensitiveText(input.module || 'app'), 64),
    message: truncateText(redactSensitiveText(input.message || ''), MAX_SINGLE_MESSAGE_LENGTH),
    stack: input.stack
      ? truncateText(redactSensitiveText(input.stack), MAX_SINGLE_STACK_LENGTH)
      : undefined,
    componentStack: input.componentStack
      ? truncateText(redactSensitiveText(input.componentStack), MAX_COMPONENT_STACK_LENGTH)
      : undefined,
    route: input.route ? sanitizeRouteSnapshot(input.route) : getCurrentRouteSnapshot(),
    platform: env.platform,
    appVersion: env.appVersion,
    meta: sanitizedMeta,
  };

  logBuffer = appendRingBufferLog(current, entry, MAX_CLIENT_LOG_ENTRIES);
  schedulePersist(Boolean(input.immediatePersist || input.level === 'error'));
  notifySubscribers();
  return entry;
}

function isBenignBrowserNoise(message: string): boolean {
  return /ResizeObserver loop (limit exceeded|completed with undelivered notifications)/i.test(
    message
  );
}

export function initGlobalClientLogListeners(): void {
  if (typeof window === 'undefined' || listenersInitialized) return;
  listenersInitialized = true;

  loadBuffer();

  window.addEventListener('error', (event: ErrorEvent) => {
    const errObj = event.error instanceof Error ? event.error : null;
    const target = event.target;
    let message = event.message || errObj?.message || '';
    let moduleName = 'window.onerror';
    let stack = errObj?.stack;

    if (!message && target && target instanceof HTMLElement) {
      const tag = target.tagName.toLowerCase();
      const src =
        (target as HTMLImageElement).currentSrc ||
        (target as HTMLScriptElement).src ||
        (target as HTMLLinkElement).href ||
        '';
      message = `资源加载失败: <${tag}> ${src || '(unknown)'}`;
      moduleName = 'resource.error';
      stack = undefined;
    }

    if (!message || isBenignBrowserNoise(message)) return;

    recordClientLog({
      level: moduleName === 'resource.error' ? 'warn' : 'error',
      module: moduleName,
      message,
      stack,
      meta: {
        filename: event.filename || undefined,
        lineno: event.lineno || undefined,
        colno: event.colno || undefined,
      },
      immediatePersist: moduleName !== 'resource.error',
    });
  }, true);

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    let message = '';
    let stack: string | undefined;
    if (reason instanceof Error) {
      message = `${reason.name}: ${reason.message}`;
      stack = reason.stack;
    } else if (typeof reason === 'string') {
      message = reason;
    } else {
      try {
        message = JSON.stringify(sanitizeLogValue(reason));
      } catch {
        message = String(reason);
      }
    }
    if (!message || isBenignBrowserNoise(message)) return;

    recordClientLog({
      level: 'error',
      module: 'unhandledrejection',
      message,
      stack,
      immediatePersist: true,
    });
  });

  // 记录应用启动基线（单条轻量 info）
  const env = buildEnvSnapshot();
  recordClientLog({
    level: 'info',
    module: 'bootstrap',
    message: `客户端已启动 (${env.platform}, v${env.appVersion}, ${env.viewport})`,
  });
}

export interface ClientLogUploadResult {
  id: string;
  createdAt: string;
  status: string;
  source: 'client_log';
}

export const CLIENT_LOG_UPLOAD_TIMEOUT_MS = 15000;

export async function uploadClientLogBundle(
  payload: ClientLogUploadPayload,
  timeoutMs = CLIENT_LOG_UPLOAD_TIMEOUT_MS
): Promise<ClientLogUploadResult> {
  if (!isSupabaseConfigured) {
    throw new Error('当前环境未配置 Supabase 云端服务，暂时无法上传日志（可先复制日志到本地）');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('当前处于离线状态，无法上传日志，请联网后重试或先复制日志到本地');
  }

  const env = buildEnvSnapshot();
  const route = getCurrentRouteSnapshot();
  const sourceEntries = payload.entries ?? getClientLogs();
  const contextLogs = sourceEntries.slice(-MAX_CONTEXT_LOGS_FOR_UPLOAD).map((entry) => ({
    ...entry,
    message: truncateText(redactSensitiveText(entry.message), MAX_SINGLE_MESSAGE_LENGTH),
    stack: entry.stack
      ? truncateText(redactSensitiveText(entry.stack), 6000)
      : undefined,
    componentStack: entry.componentStack
      ? truncateText(redactSensitiveText(entry.componentStack), 4000)
      : undefined,
    route: sanitizeRouteSnapshot(entry.route),
    meta: entry.meta ? (sanitizeLogValue(entry.meta) as Record<string, unknown>) : undefined,
  }));

  const { summary, triggerLevel } = summarizeLogsForUpload(sourceEntries, payload.summary);
  const level = payload.triggerLevel || triggerLevel;

  const rpcPromise = supabase.rpc('rpc_submit_client_log', {
    p_level: level,
    p_summary: summary,
    p_user_note: truncateText(redactSensitiveText(payload.userNote || ''), 1000),
    p_error_name: truncateText(redactSensitiveText(payload.errorName || ''), 200),
    p_error_stack: truncateText(redactSensitiveText(payload.errorStack || ''), 16000),
    p_component_stack: truncateText(redactSensitiveText(payload.componentStack || ''), 12000),
    p_route_pathname: route.pathname,
    p_route_search: route.search,
    p_route_hash: route.hash,
    p_app_version: env.appVersion,
    p_platform: env.platform,
    p_anonymous_id: getAnonymousClientId(),
    p_env_snapshot: env,
    p_context_logs: contextLogs,
  });

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error('上传超时，请检查网络连接后重试（也可先复制日志到本地）'));
    }, Math.max(3000, timeoutMs));
  });

  const { data, error } = await Promise.race([rpcPromise, timeoutPromise]).finally(() => {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  });

  if (error) {
    if (isMissingClientLogSchemaError(error)) {
      throw new Error(
        '云端尚未初始化日志接收表（请先在 Supabase 执行迁移 20261222_client_logs.sql）。您仍可复制日志内容提交给管理员。'
      );
    }
    throw new Error(error.message || '上传客户端日志失败，请检查网络后重试');
  }

  const row = (data || {}) as {
    id?: string;
    createdAt?: string;
    status?: string;
    source?: string;
  };
  if (!row.id) {
    throw new Error('云端未返回日志记录编号，请稍后重试');
  }

  recordClientLog({
    level: 'info',
    module: 'clientLogUpload',
    message: `已上传诊断日志包 #${row.id.slice(0, 8)} (${contextLogs.length} 条上下文)`,
  });

  return {
    id: row.id,
    createdAt: row.createdAt || new Date().toISOString(),
    status: row.status || 'pending',
    source: 'client_log',
  };
}

registerClientLogSink((input) => {
  recordClientLog(input);
});
