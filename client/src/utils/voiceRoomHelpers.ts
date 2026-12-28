// client/src/utils/voiceRoomHelpers.ts
// 语音房与全局播放器共享的纯函数工具：点歌权限、观影/点歌互斥、统一音量、PiP 防误触、回房跳转与麦位静音判定

export type MusicControlMode = 'host_only' | 'host_and_admin' | 'everyone';

export const DEFAULT_MUSIC_CONTROL_MODE: MusicControlMode = 'host_and_admin';

export const MUSIC_CONTROL_MODE_LABELS: Record<MusicControlMode, string> = {
  host_only: '仅房主',
  host_and_admin: '房主与房管',
  everyone: '房间内所有人',
};

export const MUSIC_CONTROL_MODE_DESCRIPTIONS: Record<MusicControlMode, string> = {
  host_only: '当前仅房主可点歌与控播',
  host_and_admin: '当前仅房主与房管可点歌与控播',
  everyone: '房间内所有成员均可点歌与控播',
};

export const UNIFIED_VOLUME_STORAGE_KEY = 'omnige_unified_media_volume_v1';
export const UNIFIED_VOLUME_EVENT = 'omnige:unified-volume-change';
export const DEFAULT_UNIFIED_VOLUME = 0.45;
export const VOICE_DUCKING_FACTOR = 0.35;

export function normalizeMusicControlMode(raw: unknown): MusicControlMode {
  if (raw === 'host_only' || raw === 'host_and_admin' || raw === 'everyone') {
    return raw;
  }
  return DEFAULT_MUSIC_CONTROL_MODE;
}

export function canUserRequestSong(params: {
  isCreator: boolean;
  isAdmin: boolean;
  mode?: MusicControlMode | string | null;
}): boolean {
  if (params.isCreator) return true;
  const mode = normalizeMusicControlMode(params.mode);
  if (mode === 'everyone') return true;
  if (mode === 'host_and_admin') return params.isAdmin;
  return false;
}

export function isWatchPartyActive(
  watchParty: { enabled?: boolean; isPlaying?: boolean } | null | undefined
): boolean {
  return Boolean(watchParty?.enabled);
}

export function isSharedMusicActive<T extends { videoUrl?: string; isPlaying?: boolean }>(
  sharedMusic: T | null | undefined
): boolean {
  return Boolean(sharedMusic && sharedMusic.videoUrl && sharedMusic.isPlaying);
}

export function buildPausedSharedMusic<
  T extends { isPlaying: boolean; updatedAt?: number }
>(sharedMusic: T | null | undefined, nowMs = Date.now()): T | null {
  if (!sharedMusic) return null;
  if (!sharedMusic.isPlaying) return sharedMusic;
  return {
    ...sharedMusic,
    isPlaying: false,
    updatedAt: nowMs,
  };
}

export function buildCloseWatchPartyPatch(nowMs = Date.now()): {
  enabled: false;
  isPlaying: false;
  updatedAt: number;
} {
  return {
    enabled: false,
    isPlaying: false,
    updatedAt: nowMs,
  };
}

export function clampVolume(value: unknown, fallback = DEFAULT_UNIFIED_VOLUME): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value) : NaN;
  if (!Number.isFinite(num)) {
    return fallback;
  }
  const clamped = Math.min(1, Math.max(0, num));
  return Math.round(clamped * 100) / 100;
}

export function readUnifiedVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_UNIFIED_VOLUME;
  try {
    const raw = window.localStorage.getItem(UNIFIED_VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_UNIFIED_VOLUME;
    return clampVolume(raw, DEFAULT_UNIFIED_VOLUME);
  } catch {
    return DEFAULT_UNIFIED_VOLUME;
  }
}

export function writeUnifiedVolume(volume: number): number {
  const next = clampVolume(volume, DEFAULT_UNIFIED_VOLUME);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(UNIFIED_VOLUME_STORAGE_KEY, String(next));
    } catch {
      // ignore storage quota/privacy mode errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent<{ volume: number }>(UNIFIED_VOLUME_EVENT, {
          detail: { volume: next },
        })
      );
    } catch {
      // ignore CustomEvent dispatch errors
    }
  }
  return next;
}

export function subscribeUnifiedVolume(listener: (volume: number) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleCustom = (event: Event) => {
    const detail = (event as CustomEvent<{ volume?: number }>).detail;
    if (typeof detail?.volume === 'number') {
      listener(clampVolume(detail.volume, DEFAULT_UNIFIED_VOLUME));
    }
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === UNIFIED_VOLUME_STORAGE_KEY) {
      listener(clampVolume(event.newValue, DEFAULT_UNIFIED_VOLUME));
    }
  };
  window.addEventListener(UNIFIED_VOLUME_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(UNIFIED_VOLUME_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

export function computeDuckedVolume(
  baseVolume: number,
  isAnyoneSpeaking: boolean,
  isMuted = false
): number {
  if (isMuted) return 0;
  const safeBase = clampVolume(baseVolume, DEFAULT_UNIFIED_VOLUME);
  if (safeBase <= 0) return 0;
  if (!isAnyoneSpeaking) return safeBase;
  return Math.round(Math.min(safeBase, safeBase * VOICE_DUCKING_FACTOR) * 100) / 100;
}

export function isEditableInputTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const inputType = (el.type || el.getAttribute?.('type') || 'text').toLowerCase();
    const nonTextTypes = new Set([
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ]);
    return !nonTextTypes.has(inputType);
  }
  if (typeof el.closest === 'function') {
    try {
      if (el.closest('[contenteditable="true"]')) return true;
    } catch {
      // ignore selector error
    }
  }
  return false;
}

export function shouldSuppressAutoPip(params: {
  isInputFocused: boolean;
  isKeyboardOpen: boolean;
}): boolean {
  return Boolean(params.isInputFocused || params.isKeyboardOpen);
}

export function extractVoiceRoomIdFromRoute(route?: string | null): string | null {
  if (!route) return null;
  const pathOnly = route.split('?')[0].split('#')[0];
  const match = pathOnly.match(/^\/voice-room\/([^/]+)\/?$/);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function shouldCleanupGlobalMusicForRoom(
  originRoute: string | null | undefined,
  roomId: string | null | undefined
): boolean {
  if (!originRoute || !roomId) return false;
  const originRoomId = extractVoiceRoomIdFromRoute(originRoute);
  return Boolean(originRoomId && originRoomId === roomId);
}

export function getOriginBackLabel(
  origin?: { route?: string | null; type?: string | null } | null
): string {
  if (extractVoiceRoomIdFromRoute(origin?.route)) {
    return '回房';
  }
  if (origin?.route?.startsWith('/private-chat/')) {
    return '回私聊';
  }
  if (origin?.type === 'ai') {
    return '回对话';
  }
  return '回群';
}

export function resolveEffectiveMicMuted(params: {
  isOnSeat: boolean;
  seatMuted?: boolean;
  isMutedByHost?: boolean;
}): boolean {
  if (!params.isOnSeat) return true;
  if (params.isMutedByHost) return true;
  return Boolean(params.seatMuted);
}

export interface VoiceMusicCardTrack {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: string;
  duration?: string;
  durationSeconds?: number;
}

function sanitizeCardUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\') ? trimmed : '';
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function normalizeVoiceMusicCardTrack(raw: unknown): VoiceMusicCardTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoUrl = sanitizeCardUrl(obj.videoUrl);
  const coverUrl = sanitizeCardUrl(obj.coverUrl);
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!videoUrl && !title) return null;
  return {
    id: String(obj.id || `${obj.platform || 'track'}-${videoUrl || title}`),
    title: title || '未命名曲目',
    artist: typeof obj.artist === 'string' && obj.artist.trim() ? obj.artist.trim() : '未知艺人',
    coverUrl,
    videoUrl,
    platform: typeof obj.platform === 'string' && obj.platform ? obj.platform : 'youtube',
    ...(typeof obj.duration === 'string' && obj.duration ? { duration: obj.duration } : {}),
    ...(typeof obj.durationSeconds === 'number' && Number.isFinite(obj.durationSeconds)
      ? { durationSeconds: obj.durationSeconds }
      : {}),
  };
}

export function buildVoiceMusicCardMetadata(track: VoiceMusicCardTrack): { track: VoiceMusicCardTrack } {
  const safe = normalizeVoiceMusicCardTrack(track);
  return {
    track: safe || {
      id: track.id || 'track',
      title: track.title || '未命名曲目',
      artist: track.artist || '未知艺人',
      coverUrl: '',
      videoUrl: '',
      platform: track.platform || 'youtube',
    },
  };
}

export function extractVoiceMusicCardTrack(metadata: unknown): VoiceMusicCardTrack | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const rawTrack = (metadata as Record<string, unknown>).track;
  return normalizeVoiceMusicCardTrack(rawTrack);
}

export function isAutoplayNotAllowedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return (
    name === 'NotAllowedError' ||
    /notallowederror|user didn't interact|play\(\) failed|autoplay|gesture/i.test(message)
  );
}

export function getVoiceSharedMusicAnchorKey(
  sharedMusic: {
    track?: { videoUrl?: string | null } | null;
    isPlaying?: boolean;
    baseTime?: number;
    updatedAt?: number;
  } | null | undefined
): string {
  if (!sharedMusic?.track?.videoUrl) return '';
  const baseCenti = Number.isFinite(sharedMusic.baseTime)
    ? Math.round(Math.max(0, Number(sharedMusic.baseTime)) * 100)
    : 0;
  const updatedAt =
    typeof sharedMusic.updatedAt === 'number' && Number.isFinite(sharedMusic.updatedAt)
      ? sharedMusic.updatedAt
      : 0;
  return `${sharedMusic.track.videoUrl}:${sharedMusic.isPlaying ? 1 : 0}:${baseCenti}:${updatedAt}`;
}

export function hasVolumeDelta(prev: number | null | undefined, next: number, epsilon = 0.005): boolean {
  if (typeof prev !== 'number' || !Number.isFinite(prev)) return true;
  if (!Number.isFinite(next)) return false;
  return Math.abs(prev - next) >= epsilon;
}


