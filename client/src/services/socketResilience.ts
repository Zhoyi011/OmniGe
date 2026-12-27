// client/src/services/socketResilience.ts
// Pure resilience helpers for Supabase Realtime long-connection recovery,
// exponential backoff, bounded LRU caching, and resync throttling.

export const DEFAULT_MAX_PERSONA_CACHE_ENTRIES = 500;
export const DEFAULT_RECOVERY_COOLDOWN_MS = 3_000;
export const DEFAULT_RESYNC_THROTTLE_MS = 2_500;

export interface ReconnectDelayOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  randomValue?: number;
}

/**
 * Compute bounded exponential backoff delay with optional symmetric jitter.
 */
export function computeReconnectDelayMs(
  attempt: number,
  options?: ReconnectDelayOptions
): number {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  const baseDelayMs = Math.max(100, options?.baseDelayMs ?? 1_000);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 30_000);
  const expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, safeAttempt));

  const jitterRatio = Math.max(0, Math.min(0.5, options?.jitterRatio ?? 0.2));
  if (jitterRatio === 0) {
    return Math.round(expDelay);
  }

  const rand =
    typeof options?.randomValue === 'number' && Number.isFinite(options.randomValue)
      ? Math.max(0, Math.min(1, options.randomValue))
      : Math.random();
  const multiplier = 1 + (rand * 2 - 1) * jitterRatio;
  return Math.max(100, Math.min(maxDelayMs, Math.round(expDelay * multiplier)));
}

/**
 * Determine whether a Supabase Realtime subscribe status warrants scheduling a reconnect.
 */
export function shouldReconnectChannel(status: string | null | undefined): boolean {
  return status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED';
}

/**
 * Determine whether an existing room channel is healthy or needs a full rejoin / presence refresh.
 */
export function evaluateRoomChannelAction(params: {
  hasChannel: boolean;
  channelState?: string | null;
  prevPersonaId?: string | null;
  nextPersonaId?: string | null;
}): 'join' | 'rejoin' | 'retrack' | 'noop' {
  if (!params.hasChannel) return 'join';
  if (params.channelState === 'closed' || params.channelState === 'errored') {
    return 'rejoin';
  }
  const prev = String(params.prevPersonaId ?? '').trim();
  const next = String(params.nextPersonaId ?? '').trim();
  if (prev !== next) {
    return 'retrack';
  }
  return 'noop';
}

/**
 * Insert or refresh an entry in a Map with LRU eviction once maxEntries is exceeded.
 */
export function setBoundedMapEntry<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number = DEFAULT_MAX_PERSONA_CACHE_ENTRIES
): void {
  const safeMax = Math.max(1, Math.floor(maxEntries));
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > safeMax) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

/**
 * Check whether enough time has elapsed since the previous recovery attempt or resync call.
 */
export function isCooldownElapsed(
  lastAtMs: number,
  nowMs: number,
  cooldownMs: number = DEFAULT_RECOVERY_COOLDOWN_MS
): boolean {
  if (!Number.isFinite(lastAtMs) || lastAtMs <= 0) return true;
  if (!Number.isFinite(nowMs)) return false;
  return nowMs - lastAtMs >= Math.max(0, cooldownMs);
}

/**
 * Check whether a reconnect resync trigger should be suppressed due to recent execution.
 */
export function shouldThrottleResync(
  lastResyncAtMs: number,
  nowMs: number,
  minIntervalMs: number = DEFAULT_RESYNC_THROTTLE_MS
): boolean {
  return !isCooldownElapsed(lastResyncAtMs, nowMs, minIntervalMs);
}
