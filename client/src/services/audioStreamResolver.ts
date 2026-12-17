// client/src/services/audioStreamResolver.ts
// 同一首歌纯音频流优先解析器：优先命中直链/缓存/可选 HTTPS 解析接口，失败或超时自动回退网页嵌页

import type { MusicPlatform } from './musicApi';

export interface AudioStreamCandidate {
  url?: string;
  audioUrl?: string;
  streamUrl?: string;
  mimeType?: string;
  ext?: string;
  codec?: string;
  bitrate?: number;
  duration?: number;
  durationSeconds?: number;
  headers?: Record<string, string>;
  expiresAt?: number;
}

export interface AudioStreamResolverInput {
  id?: string;
  title?: string;
  artist?: string;
  platform: MusicPlatform;
  videoUrl: string;
  audioUrl?: string;
  mimeType?: string;
  audioHeaders?: Record<string, string>;
  durationSeconds?: number;
}

export type AudioStreamResolveResult =
  | {
      mode: 'native_audio';
      audioUrl: string;
      mimeType?: string;
      durationSeconds?: number;
      headers?: Record<string, string>;
      source: 'direct' | 'cache' | 'resolver';
      expiresAt?: number;
    }
  | {
      mode: 'embed';
      reason: string;
    };

export type MediaProxyInvokeFn = (
  body: Record<string, unknown>,
  signal?: AbortSignal
) => Promise<unknown>;

export interface AudioStreamResolverOptions {
  isNative?: boolean;
  endpoints?: string[];
  timeoutMs?: number;
  bypassCache?: boolean;
  useMediaProxy?: boolean;
  fetchImpl?: typeof fetch;
  mediaProxyInvoke?: MediaProxyInvokeFn;
  nowMs?: () => number;
}

interface CacheEntry {
  result: AudioStreamResolveResult;
  expiresAtMs: number;
}

const DEFAULT_RESOLVER_TIMEOUT_MS = 4000;
const POSITIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 90 * 1000;
const MAX_CACHE_ENTRIES = 120;

const AUDIO_EXTENSION_REGEX = /\.(mp3|m4a|aac|ogg|flac|wav|opus)(\?|#|$)/i;
const WEB_PAGE_URL_REGEX =
  /^https?:\/\/(?:(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)|(?:www\.|m\.|player\.)?bilibili\.com|music\.163\.com|open\.spotify\.com|(?:www\.|m\.|on\.)?soundcloud\.com|y\.qq\.com)\//i;

const streamResolveCache = new Map<string, CacheEntry>();

function readEnvVar(name: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    const val = metaEnv?.[name];
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export function getConfiguredAudioResolverEndpoints(): string[] {
  const rawPrimary = readEnvVar('VITE_AUDIO_RESOLVER_ENDPOINT');
  const rawFallback = readEnvVar('VITE_AUDIO_RESOLVER_FALLBACK_ENDPOINTS');
  const combined = [rawPrimary, rawFallback].filter(Boolean).join(',');
  if (!combined) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of combined.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const sanitized = sanitizeResolverEndpointUrl(trimmed);
    if (sanitized && !seen.has(sanitized)) {
      seen.add(sanitized);
      out.push(sanitized);
    }
  }
  return out;
}

export function getConfiguredAudioResolverTimeoutMs(): number {
  const raw = readEnvVar('VITE_AUDIO_RESOLVER_TIMEOUT_MS');
  if (!raw) return DEFAULT_RESOLVER_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1000) return DEFAULT_RESOLVER_TIMEOUT_MS;
  return Math.min(10000, Math.round(parsed));
}

export function shouldUseMediaProxyAudioResolver(): boolean {
  return readEnvVar('VITE_AUDIO_RESOLVER_USE_MEDIA_PROXY').toLowerCase() === 'true';
}

function sanitizeResolverEndpointUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support template placeholders for GET endpoints (validated before request)
  const probe = trimmed
    .replace(/\{url\}/g, 'https%3A%2F%2Fexample.com')
    .replace(/\{platform\}/g, 'youtube')
    .replace(/\{id\}/g, 'abc')
    .replace(/\{title\}/g, 'song')
    .replace(/\{artist\}/g, 'artist');
  try {
    const parsed = new URL(probe);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (
      parsed.protocol === 'http:' &&
      parsed.hostname !== 'localhost' &&
      parsed.hostname !== '127.0.0.1'
    ) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function sanitizeHttpsAudioUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const upgraded = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!/^https:\/\//i.test(upgraded)) {
    return null;
  }
  try {
    const parsed = new URL(upgraded);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isDirectAudioStreamUrl(rawUrl?: string | null, mimeType?: string): boolean {
  const safe = sanitizeHttpsAudioUrl(rawUrl);
  if (!safe) return false;
  if (mimeType && /^audio\//i.test(mimeType.trim())) {
    return true;
  }
  if (WEB_PAGE_URL_REGEX.test(safe) && !AUDIO_EXTENSION_REGEX.test(safe)) {
    return false;
  }
  return AUDIO_EXTENSION_REGEX.test(safe);
}

export function sanitizeAudioHeaders(
  headers?: Record<string, string> | null
): Record<string, string> | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const clean: Record<string, string> = {};
  let count = 0;
  for (const [key, val] of Object.entries(headers)) {
    if (count >= 8) break;
    const k = String(key || '').trim();
    const v = typeof val === 'string' ? val.trim() : '';
    if (!k || !v || k.length > 64 || v.length > 1024) continue;
    clean[k] = v;
    count += 1;
  }
  return count > 0 ? clean : undefined;
}

export function buildAudioResolveCacheKey(
  track: Pick<AudioStreamResolverInput, 'id' | 'platform' | 'videoUrl' | 'audioUrl'>
): string {
  const url = (track.videoUrl || '').trim();
  const audio = (track.audioUrl || '').trim();
  const id = (track.id || '').trim();
  return `${track.platform}::${url || id}::${audio}`;
}

export function invalidateResolvedAudioStream(
  track?: Pick<AudioStreamResolverInput, 'id' | 'platform' | 'videoUrl' | 'audioUrl'> | null
): void {
  if (!track) return;
  const exactKey = buildAudioResolveCacheKey(track);
  streamResolveCache.delete(exactKey);
  // Also invalidate canonical prefix matching track platform + videoUrl when audioUrl wasn't included
  const basePrefix = `${track.platform}::${(track.videoUrl || '').trim() || (track.id || '').trim()}::`;
  for (const key of streamResolveCache.keys()) {
    if (key.startsWith(basePrefix)) {
      streamResolveCache.delete(key);
    }
  }
}

export function clearResolvedAudioStreamCache(): void {
  streamResolveCache.clear();
}

function setCacheEntry(key: string, result: AudioStreamResolveResult, ttlMs: number, now: number): void {
  if (streamResolveCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = streamResolveCache.keys().next().value;
    if (oldestKey) {
      streamResolveCache.delete(oldestKey);
    }
  }
  streamResolveCache.set(key, {
    result,
    expiresAtMs: now + ttlMs,
  });
}

function scoreAndroidAudioCandidate(candidate: AudioStreamCandidate, safeUrl: string): number {
  const ext = (candidate.ext || '').toLowerCase();
  const mime = (candidate.mimeType || '').toLowerCase();
  const codec = (candidate.codec || '').toLowerCase();
  const urlLower = safeUrl.toLowerCase();

  // Reject video-only or explicit HLS video manifests when progressive audio is preferred
  if (mime.startsWith('video/') && !mime.includes('mp4')) return -100;
  if (urlLower.includes('.mpd')) return -50;

  let score = 0;
  if (ext === 'm4a' || mime.includes('audio/mp4') || codec.includes('mp4a') || urlLower.includes('.m4a')) {
    score += 100;
  } else if (ext === 'mp3' || mime.includes('audio/mpeg') || urlLower.includes('.mp3')) {
    score += 95;
  } else if (ext === 'aac' || mime.includes('audio/aac') || urlLower.includes('.aac')) {
    score += 90;
  } else if (ext === 'ogg' || mime.includes('audio/ogg') || urlLower.includes('.ogg')) {
    score += 80;
  } else if (ext === 'opus' || mime.includes('audio/opus') || codec.includes('opus') || urlLower.includes('.opus')) {
    score += 75;
  } else if (ext === 'flac' || mime.includes('audio/flac') || urlLower.includes('.flac')) {
    score += 70;
  } else if (ext === 'wav' || mime.includes('audio/wav') || urlLower.includes('.wav')) {
    score += 65;
  } else if (mime.startsWith('audio/')) {
    score += 55;
  } else if (urlLower.includes('mime=audio') || !WEB_PAGE_URL_REGEX.test(safeUrl)) {
    score += 40;
  } else {
    return -10;
  }

  if (urlLower.includes('.m3u8')) {
    score -= 25;
  }

  if (typeof candidate.bitrate === 'number' && Number.isFinite(candidate.bitrate) && candidate.bitrate > 0) {
    // Prefer 96kbps-320kbps sweet spot for mobile streaming
    if (candidate.bitrate >= 96 && candidate.bitrate <= 320) {
      score += 15;
    } else if (candidate.bitrate > 0) {
      score += 5;
    }
  }

  return score;
}

function unwrapPayloadObject(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  if (obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result)) {
    return obj.result as Record<string, unknown>;
  }
  return obj;
}

export function extractBestAudioStreamFromResponse(
  rawPayload: unknown,
  fallbackDurationSeconds?: number
): Omit<Extract<AudioStreamResolveResult, { mode: 'native_audio' }>, 'source'> | null {
  const payload = unwrapPayloadObject(rawPayload);
  if (!payload) return null;

  const topHeaders = sanitizeAudioHeaders(
    payload.headers && typeof payload.headers === 'object'
      ? (payload.headers as Record<string, string>)
      : undefined
  );
  const topDuration =
    typeof payload.durationSeconds === 'number' && payload.durationSeconds > 0
      ? payload.durationSeconds
      : typeof payload.duration === 'number' && payload.duration > 0
      ? payload.duration
      : fallbackDurationSeconds;

  const candidates: AudioStreamCandidate[] = [];

  if (Array.isArray(payload.candidates)) {
    for (const item of payload.candidates) {
      if (item && typeof item === 'object') {
        candidates.push(item as AudioStreamCandidate);
      }
    }
  }

  const directUrlField =
    (typeof payload.audioUrl === 'string' && payload.audioUrl) ||
    (typeof payload.streamUrl === 'string' && payload.streamUrl) ||
    (typeof payload.url === 'string' && payload.url) ||
    '';

  if (directUrlField) {
    candidates.unshift({
      audioUrl: directUrlField,
      mimeType: typeof payload.mimeType === 'string' ? payload.mimeType : undefined,
      ext: typeof payload.ext === 'string' ? payload.ext : undefined,
      codec: typeof payload.codec === 'string' ? payload.codec : undefined,
      durationSeconds: topDuration,
      headers: topHeaders,
      expiresAt: typeof payload.expiresAt === 'number' ? payload.expiresAt : undefined,
    });
  }

  let best: {
    score: number;
    audioUrl: string;
    mimeType?: string;
    durationSeconds?: number;
    headers?: Record<string, string>;
    expiresAt?: number;
  } | null = null;

  for (const candidate of candidates) {
    const rawCandidateUrl = candidate.audioUrl || candidate.streamUrl || candidate.url;
    const safeUrl = sanitizeHttpsAudioUrl(rawCandidateUrl);
    if (!safeUrl) continue;
    // Never treat an HTML watch page returned by mistake as an audio stream
    if (WEB_PAGE_URL_REGEX.test(safeUrl) && !AUDIO_EXTENSION_REGEX.test(safeUrl)) {
      continue;
    }

    const score = scoreAndroidAudioCandidate(candidate, safeUrl);
    if (score < 0) continue;

    if (!best || score > best.score) {
      const candidateDur =
        typeof candidate.durationSeconds === 'number' && candidate.durationSeconds > 0
          ? candidate.durationSeconds
          : typeof candidate.duration === 'number' && candidate.duration > 0
          ? candidate.duration
          : topDuration;
      best = {
        score,
        audioUrl: safeUrl,
        mimeType: candidate.mimeType,
        durationSeconds: candidateDur,
        headers: sanitizeAudioHeaders(candidate.headers) || topHeaders,
        expiresAt:
          typeof candidate.expiresAt === 'number' && Number.isFinite(candidate.expiresAt)
            ? candidate.expiresAt
            : typeof payload.expiresAt === 'number' && Number.isFinite(payload.expiresAt)
            ? payload.expiresAt
            : undefined,
      };
    }
  }

  if (!best) return null;

  return {
    mode: 'native_audio',
    audioUrl: best.audioUrl,
    mimeType: best.mimeType,
    durationSeconds: best.durationSeconds,
    headers: best.headers,
    expiresAt: best.expiresAt,
  };
}

async function requestResolverEndpoint(
  endpoint: string,
  track: AudioStreamResolverInput,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<Omit<Extract<AudioStreamResolveResult, { mode: 'native_audio' }>, 'source'> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const isTemplateGet = /\{(?:url|platform|id|title|artist)\}/.test(endpoint);
    let response: Response;

    if (isTemplateGet) {
      const targetUrl = endpoint
        .replace(/\{url\}/g, encodeURIComponent(track.videoUrl || ''))
        .replace(/\{platform\}/g, encodeURIComponent(track.platform || ''))
        .replace(/\{id\}/g, encodeURIComponent(track.id || ''))
        .replace(/\{title\}/g, encodeURIComponent(track.title || ''))
        .replace(/\{artist\}/g, encodeURIComponent(track.artist || ''));
      response = await fetchImpl(targetUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } else {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          url: track.videoUrl,
          platform: track.platform,
          id: track.id || '',
          title: track.title || '',
          artist: track.artist || '',
          preferFormats: ['m4a', 'mp3', 'aac', 'ogg', 'opus'],
        }),
        signal: controller.signal,
      });
    }

    if (!response.ok) {
      return null;
    }

    const json: unknown = await response.json();
    return extractBestAudioStreamFromResponse(json, track.durationSeconds);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolvePlayableAudioStream(
  track: AudioStreamResolverInput,
  options: AudioStreamResolverOptions = {}
): Promise<AudioStreamResolveResult> {
  const now = (options.nowMs ?? Date.now)();
  const cacheKey = buildAudioResolveCacheKey(track);

  // 1. 曲目本身已携带可用 HTTPS 纯音频直链，或本身即直链音频 URL：直接返回
  const explicitAudioUrl = sanitizeHttpsAudioUrl(track.audioUrl);
  if (
    explicitAudioUrl &&
    (!WEB_PAGE_URL_REGEX.test(explicitAudioUrl) || AUDIO_EXTENSION_REGEX.test(explicitAudioUrl))
  ) {
    return {
      mode: 'native_audio',
      audioUrl: explicitAudioUrl,
      mimeType: track.mimeType,
      durationSeconds: track.durationSeconds,
      headers: sanitizeAudioHeaders(track.audioHeaders),
      source: 'direct',
    };
  }

  if (track.platform === 'audio' || isDirectAudioStreamUrl(track.videoUrl, track.mimeType)) {
    const safeDirect = sanitizeHttpsAudioUrl(track.videoUrl);
    if (safeDirect) {
      return {
        mode: 'native_audio',
        audioUrl: safeDirect,
        mimeType: track.mimeType,
        durationSeconds: track.durationSeconds,
        headers: sanitizeAudioHeaders(track.audioHeaders),
        source: 'direct',
      };
    }
    return { mode: 'embed', reason: 'invalid_direct_audio_url' };
  }

  // 2. 非原生 Capacitor 环境（Web / PWA / Desktop）保持原有网页嵌页播放器策略，不改变原有播放体验
  if (!options.isNative) {
    return { mode: 'embed', reason: 'non_native_environment' };
  }

  // 3. 命中本地 TTL 缓存（避免同首切歌/重试重复解析；播放报错时会通过 invalidateResolvedAudioStream 清除）
  if (!options.bypassCache) {
    const cached = streamResolveCache.get(cacheKey);
    if (cached) {
      if (cached.expiresAtMs > now) {
        if (cached.result.mode === 'native_audio') {
          return {
            ...cached.result,
            source: 'cache',
          };
        }
        return cached.result;
      }
      streamResolveCache.delete(cacheKey);
    }
  }

  const endpoints = options.endpoints ?? getConfiguredAudioResolverEndpoints();
  const useMediaProxy = options.useMediaProxy ?? shouldUseMediaProxyAudioResolver();
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.round(options.timeoutMs)
      : getConfiguredAudioResolverTimeoutMs();
  const fetchImpl = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  if (endpoints.length === 0 && !useMediaProxy) {
    return { mode: 'embed', reason: 'resolver_not_configured' };
  }

  // 4. 按优先级顺序尝试外部无广告音频解析服务（带超时熔断）
  if (fetchImpl) {
    for (const endpoint of endpoints) {
      const resolved = await requestResolverEndpoint(endpoint, track, timeoutMs, fetchImpl);
      if (resolved) {
        const result: AudioStreamResolveResult = {
          ...resolved,
          source: 'resolver',
        };
        const expiryTtl =
          typeof resolved.expiresAt === 'number' && resolved.expiresAt > now + 15000
            ? Math.min(POSITIVE_CACHE_TTL_MS, resolved.expiresAt - now - 15000)
            : POSITIVE_CACHE_TTL_MS;
        setCacheEntry(cacheKey, result, expiryTtl, now);
        return result;
      }
    }
  }

  // 5. 可选兜底：显式启用 VITE_AUDIO_RESOLVER_USE_MEDIA_PROXY=true 时尝试调用 Edge Function
  if (useMediaProxy && options.mediaProxyInvoke) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const proxyRes = await options.mediaProxyInvoke(
        {
          action: 'resolve_audio',
          url: track.videoUrl,
          platform: track.platform,
          id: track.id || '',
          title: track.title || '',
          artist: track.artist || '',
        },
        controller.signal
      );
      const resolved = extractBestAudioStreamFromResponse(proxyRes, track.durationSeconds);
      if (resolved) {
        const result: AudioStreamResolveResult = {
          ...resolved,
          source: 'resolver',
        };
        setCacheEntry(cacheKey, result, POSITIVE_CACHE_TTL_MS, now);
        return result;
      }
    } catch {
      // ignore proxy error and fall back seamlessly
    } finally {
      clearTimeout(timer);
    }
  }

  const fallbackResult: AudioStreamResolveResult = {
    mode: 'embed',
    reason: 'resolver_unavailable_or_timeout',
  };
  setCacheEntry(cacheKey, fallbackResult, NEGATIVE_CACHE_TTL_MS, now);
  return fallbackResult;
}
