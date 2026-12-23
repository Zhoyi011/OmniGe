// client/src/services/clientLogBridge.ts
// 零依赖日志桥接层：避免 supabase.ts / appUpdateService.ts 与 clientLogService.ts 形成循环依赖，
// 同时消除 Rollup / Vite 对动态与静态混用导入的 chunk 警告。

export type BridgedClientLogLevel = 'info' | 'warn' | 'error';

export interface BridgedClientLogInput {
  level: BridgedClientLogLevel;
  module: string;
  message: string;
  stack?: string;
  componentStack?: string;
  meta?: Record<string, unknown>;
  immediatePersist?: boolean;
}

type ClientLogSink = (input: BridgedClientLogInput) => void;

const MAX_PENDING_LOGS = 50;
let registeredSink: ClientLogSink | null = null;
const pendingLogs: BridgedClientLogInput[] = [];

export function registerClientLogSink(sink: ClientLogSink): void {
  registeredSink = sink;
  if (pendingLogs.length > 0) {
    const flushed = pendingLogs.splice(0, pendingLogs.length);
    for (const entry of flushed) {
      try {
        sink(entry);
      } catch {
        // ignore logger failure
      }
    }
  }
}

export function emitClientLog(input: BridgedClientLogInput): void {
  if (registeredSink) {
    try {
      registeredSink(input);
    } catch {
      // ignore logger failure
    }
    return;
  }
  if (pendingLogs.length >= MAX_PENDING_LOGS) {
    pendingLogs.shift();
  }
  pendingLogs.push(input);
}
