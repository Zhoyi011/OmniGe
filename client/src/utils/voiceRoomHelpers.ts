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

export interface AccountMicTarget {
  isOnSeat: boolean;
  targetMuted: boolean;
  isMutedByHost: boolean;
}

export function resolveAccountMicTarget(params: {
  userId?: string | null;
  hostSeat?: { userId?: string | null; persona?: unknown; muted?: boolean } | null;
  intimacySeat?: {
    userId?: string | null;
    persona?: unknown;
    muted?: boolean;
    isMutedByHost?: boolean;
  } | null;
  seats?: Array<{
    userId?: string | null;
    persona?: unknown;
    muted?: boolean;
    isMutedByHost?: boolean;
  }>;
}): AccountMicTarget {
  const uid = params.userId ? String(params.userId) : '';
  if (!uid) {
    return { isOnSeat: false, targetMuted: true, isMutedByHost: false };
  }

  const mySeats: Array<{ muted: boolean; isMutedByHost: boolean }> = [];
  if (params.hostSeat?.persona && params.hostSeat.userId === uid) {
    mySeats.push({
      muted: Boolean(params.hostSeat.muted),
      isMutedByHost: false,
    });
  }
  if (params.intimacySeat?.persona && params.intimacySeat.userId === uid) {
    mySeats.push({
      muted: Boolean(params.intimacySeat.muted),
      isMutedByHost: Boolean(params.intimacySeat.isMutedByHost),
    });
  }
  (params.seats || []).forEach((seat) => {
    if (seat?.persona && seat.userId === uid) {
      mySeats.push({
        muted: Boolean(seat.muted),
        isMutedByHost: Boolean(seat.isMutedByHost),
      });
    }
  });

  if (mySeats.length === 0) {
    return { isOnSeat: false, targetMuted: true, isMutedByHost: false };
  }

  const hasAnyUnmuted = mySeats.some(
    (seat) =>
      !resolveEffectiveMicMuted({
        isOnSeat: true,
        seatMuted: seat.muted,
        isMutedByHost: seat.isMutedByHost,
      })
  );
  const allHostMuted = mySeats.every((seat) => seat.isMutedByHost);

  return {
    isOnSeat: true,
    targetMuted: !hasAnyUnmuted,
    isMutedByHost: !hasAnyUnmuted && allHostMuted,
  };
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

export const WATCH_PARTY_DRIFT_THRESHOLD_SECONDS = 2.5;
export const WATCH_PARTY_AUTO_SEEK_COOLDOWN_MS = 4000;

export interface VoiceSeatExclusivityInput {
  userId: string;
  isCreator: boolean;
  hostSeatUserId?: string | null;
  intimacySeatEnabled: boolean;
  intimacySeatUserId?: string | null;
  seats: Array<{ userId?: string | null; persona?: unknown }>;
  applicants?: Array<{ userId?: string | null; personaId?: string | null }>;
  currentPersonaId?: string | null;
}

export function canApplyIntimacySeat(
  input: VoiceSeatExclusivityInput
): { allowed: boolean; reason?: string } {
  if (!input.intimacySeatEnabled) {
    return { allowed: false, reason: '房间暂未开启亲密座位' };
  }
  if (input.isCreator || (input.hostSeatUserId && input.hostSeatUserId === input.userId)) {
    return { allowed: false, reason: '房主已在主麦位，无需申请自己的亲密座位' };
  }
  if (input.intimacySeatUserId) {
    if (input.intimacySeatUserId === input.userId) {
      return { allowed: false, reason: '您当前已在亲密座位上' };
    }
    return { allowed: false, reason: '亲密座位当前已有嘉宾在座' };
  }
  const onRegularSeat = input.seats.some(
    (s) => Boolean(s?.persona) && s?.userId === input.userId
  );
  if (onRegularSeat) {
    return { allowed: false, reason: '您当前已在普通麦位上，请先下麦后再申请亲密座位' };
  }
  const alreadyApplying = (input.applicants || []).some(
    (a) =>
      a?.userId === input.userId ||
      (input.currentPersonaId && a?.personaId === input.currentPersonaId)
  );
  if (alreadyApplying) {
    return { allowed: false, reason: '您已提交亲密座申请，请等待房主审批' };
  }
  return { allowed: true };
}

export function canSitRegularSeat(
  input: Omit<VoiceSeatExclusivityInput, 'intimacySeatEnabled' | 'applicants' | 'currentPersonaId'> & {
    hostSeatPersonaName?: string | null;
    intimacySeatPersonaName?: string | null;
  }
): { allowed: boolean; reason?: string } {
  if (input.hostSeatUserId && input.hostSeatUserId === input.userId) {
    const label = input.hostSeatPersonaName ? `「${input.hostSeatPersonaName}」` : '';
    return {
      allowed: false,
      reason: `同账号最多同时 1 个角色上麦，主麦角色${label}仍在麦上，请先下麦后再上其他麦位`,
    };
  }
  if (input.isCreator) {
    return { allowed: false, reason: '房主拥有专属主麦位，请点击房主主麦上麦' };
  }
  if (input.intimacySeatUserId && input.intimacySeatUserId === input.userId) {
    const label = input.intimacySeatPersonaName ? `「${input.intimacySeatPersonaName}」` : '';
    return {
      allowed: false,
      reason: `同账号最多同时 1 个角色上麦，亲密座位角色${label}仍在座，请先下座后再上普通麦位`,
    };
  }
  const existingRegular = input.seats.find(
    (s) => Boolean(s?.persona) && s?.userId === input.userId
  );
  if (existingRegular) {
    const p = existingRegular.persona as { displayName?: string; name?: string } | null | undefined;
    const pName = p?.displayName || p?.name || '';
    const label = pName ? `「${pName}」` : '';
    return {
      allowed: false,
      reason: `同账号最多同时 1 个角色上麦，请先让${label}下麦后再由其他角色上麦`,
    };
  }
  return { allowed: true };
}

export function canSitHostSeat(params: {
  userId: string;
  isCreator: boolean;
  hostSeatUserId?: string | null;
  hostSeatPersonaId?: string | null;
  hostSeatPersonaName?: string | null;
  intimacySeatUserId?: string | null;
  seats: Array<{ userId?: string | null; persona?: unknown }>;
  currentPersonaId?: string | null;
}): { allowed: boolean; reason?: string; code?: 'not_creator' | 'host_occupied_other' | 'other_seat_occupied' } {
  if (!params.isCreator) {
    return {
      allowed: false,
      code: 'not_creator',
      reason: '房主主麦为房主专属席位，其他成员不可占用',
    };
  }
  if (params.hostSeatUserId && params.hostSeatUserId === params.userId) {
    if (params.currentPersonaId && params.hostSeatPersonaId === params.currentPersonaId) {
      return { allowed: true };
    }
    const label = params.hostSeatPersonaName ? `「${params.hostSeatPersonaName}」` : '';
    return {
      allowed: false,
      code: 'host_occupied_other',
      reason: `同账号最多同时 1 个角色上麦，当前主麦角色${label}仍在麦上，请先下麦后再换其他角色上主麦`,
    };
  }
  if (
    (params.intimacySeatUserId && params.intimacySeatUserId === params.userId) ||
    params.seats.some((s) => Boolean(s?.persona) && s?.userId === params.userId)
  ) {
    return {
      allowed: false,
      code: 'other_seat_occupied',
      reason: '同账号最多同时 1 个角色上麦，请先下麦后再登上房主主麦',
    };
  }
  return { allowed: true };
}

export function canControlSeatMute(params: {
  userId: string;
  seatOwnerUserId?: string | null;
  targetMuted: boolean;
  isMutedByHost?: boolean;
}): { allowed: boolean; reason?: string } {
  if (!params.userId || !params.seatOwnerUserId || params.userId !== params.seatOwnerUserId) {
    return { allowed: false, reason: '仅麦位本人可切换自己的麦克风' };
  }
  if (!params.targetMuted && params.isMutedByHost) {
    return { allowed: false, reason: '您已被管理员静音，请联系房主或房管解除' };
  }
  return { allowed: true };
}

export function evaluateWatchPartySync(params: {
  localTime: number;
  targetTime: number;
  nowMs: number;
  lastAutoSeekAtMs: number;
  driftThresholdSec?: number;
  cooldownMs?: number;
}): { driftSec: number; shouldSeek: boolean } {
  const threshold = params.driftThresholdSec ?? WATCH_PARTY_DRIFT_THRESHOLD_SECONDS;
  const cooldown = params.cooldownMs ?? WATCH_PARTY_AUTO_SEEK_COOLDOWN_MS;
  const driftSec = Math.abs(params.localTime - params.targetTime);
  const cooledDown = params.nowMs - params.lastAutoSeekAtMs >= cooldown;
  return {
    driftSec,
    shouldSeek: driftSec > threshold && cooledDown,
  };
}

export function canAttachRealtimeCallbacks(state?: string | null): boolean {
  if (!state) return true;
  return state === 'closed';
}

export function shouldReuseVoiceRoomSubscription(params: {
  existingRoomId?: string | null;
  incomingRoomId?: string | null;
  existingCreatorId?: string | null;
  incomingCreatorId?: string | null;
  channelState?: string | null;
  isExited?: boolean;
}): boolean {
  if (params.isExited) return false;
  if (!params.existingRoomId || !params.incomingRoomId) return false;
  if (params.existingRoomId !== params.incomingRoomId) return false;
  if (
    params.existingCreatorId &&
    params.incomingCreatorId &&
    params.existingCreatorId !== params.incomingCreatorId
  ) {
    return false;
  }
  return params.channelState !== 'closed' && params.channelState !== 'errored';
}

export interface MinimizedVoiceCardControls {
  statusLabel: string;
  micLabel: string;
  micTitle: string;
  micDisabled: boolean;
  micTone: 'muted_host' | 'muted' | 'live' | 'off_seat';
  speakerLabel: string;
  speakerTitle: string;
  isRemoteMuted: boolean;
}

export function getMinimizedVoiceCardControls(session?: {
  isOnSeat?: boolean;
  isMuted?: boolean;
  isMutedByHost?: boolean;
  isRemoteMuted?: boolean;
  isWatchPartyActive?: boolean;
} | null): MinimizedVoiceCardControls {
  const isOnSeat = Boolean(session?.isOnSeat);
  const isMutedByHost = Boolean(session?.isMutedByHost);
  const isMuted = Boolean(session?.isMuted);
  const isRemoteMuted = Boolean(session?.isRemoteMuted);
  const isWatchPartyActive = Boolean(session?.isWatchPartyActive);

  const statusLabel = isRemoteMuted
    ? '已静音收听'
    : isWatchPartyActive
      ? '同步观影中'
      : isOnSeat
        ? isMutedByHost
          ? '已被禁言'
          : isMuted
            ? '麦上静音'
            : '连麦发言中'
        : '后台收听中';

  const micTone: MinimizedVoiceCardControls['micTone'] = !isOnSeat
    ? 'off_seat'
    : isMutedByHost
      ? 'muted_host'
      : isMuted
        ? 'muted'
        : 'live';

  const micLabel =
    micTone === 'off_seat'
      ? '未上麦'
      : micTone === 'muted_host'
        ? '禁言中'
        : micTone === 'muted'
          ? '开麦'
          : '关麦';

  const micTitle =
    micTone === 'off_seat'
      ? '当前未上麦，回房上麦后可开麦'
      : micTone === 'muted_host'
        ? '已被管理员禁言，请联系房主或房管解除'
        : micTone === 'muted'
          ? '点击开启麦克风'
          : '点击关闭麦克风';

  return {
    statusLabel,
    micLabel,
    micTitle,
    micDisabled: !isOnSeat,
    micTone,
    speakerLabel: isRemoteMuted ? '恢复声音' : '静音',
    speakerTitle: isRemoteMuted ? '恢复房间声音' : '静音收听房间语音',
    isRemoteMuted,
  };
}

export interface VoiceRosterPersona {
  personaId: string;
  userId: string;
  displayName: string;
  name: string;
  avatar: string;
  avatarFrame?: string;
  title?: string;
  isCreator: boolean;
  isAdmin: boolean;
  seatLabel: string | null;
  seatIndex: number | string | null;
}

export interface VoiceRoomRosterSummary {
  /** 按去重账号 userId 统计的真实在房人数 */
  uniqueAccountCount: number;
  /** 按去重 (userId, personaId) 统计的在房角色总数 */
  totalPersonaCount: number;
  /** 当前登录账号在房内的去重角色数 */
  myAccountPersonaCount: number;
  /** 合并去重后的全部在房角色列表（房主 -> 房管 -> 麦上 -> 听众） */
  rosterPersonas: VoiceRosterPersona[];
  /** 当前账号下正在麦位上的角色（同一账号最多 1 个） */
  myActiveSeat: { index: number | string; personaId: string; personaName: string; muted: boolean } | null;
}

export function computeVoiceRoomRoster(params: {
  creatorId: string;
  currentUserId?: string | null;
  admins?: string[];
  members?: Array<{
    _id?: string;
    userId?: string;
    name?: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string;
    title?: string;
  }>;
  activePersonas?: Array<{
    personaId?: string;
    userId?: string;
    name?: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string;
    title?: string;
  }>;
  hostSeat?: {
    userId?: string | null;
    muted?: boolean;
    persona?: { _id?: string; name?: string; displayName?: string; avatar?: string; avatarFrame?: string; title?: string } | null;
  } | null;
  intimacySeat?: {
    userId?: string | null;
    muted?: boolean;
    persona?: { _id?: string; name?: string; displayName?: string; avatar?: string; avatarFrame?: string; title?: string } | null;
  } | null;
  seats?: Array<{
    index?: number;
    userId?: string | null;
    muted?: boolean;
    persona?: { _id?: string; name?: string; displayName?: string; avatar?: string; avatarFrame?: string; title?: string } | null;
  }>;
}): VoiceRoomRosterSummary {
  const adminSet = new Set(params.admins || []);
  const byKey = new Map<string, VoiceRosterPersona>();
  const seatByPersonaKey = new Map<string, { seatLabel: string; seatIndex: number | string }>();

  let myActiveSeat: VoiceRoomRosterSummary['myActiveSeat'] = null;
  const uidMe = params.currentUserId ? String(params.currentUserId) : '';

  const upsert = (entry: {
    userId?: string | null;
    personaId?: string | null;
    name?: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string;
    title?: string;
  }) => {
    const userId = entry.userId ? String(entry.userId) : '';
    const personaId = entry.personaId ? String(entry.personaId) : '';
    if (!userId || !personaId) return;
    const key = `${userId}:${personaId}`;
    const existing = byKey.get(key);
    const displayName = entry.displayName || entry.name || existing?.displayName || '旅人';
    const name = entry.name || entry.displayName || existing?.name || displayName;
    const seatMeta = seatByPersonaKey.get(key) || null;
    byKey.set(key, {
      personaId,
      userId,
      displayName,
      name,
      avatar: entry.avatar || existing?.avatar || '',
      avatarFrame: entry.avatarFrame || existing?.avatarFrame,
      title: entry.title || existing?.title,
      isCreator: userId === params.creatorId,
      isAdmin: adminSet.has(personaId),
      seatLabel: seatMeta?.seatLabel ?? existing?.seatLabel ?? null,
      seatIndex: seatMeta?.seatIndex ?? existing?.seatIndex ?? null,
    });
  };

  if (params.hostSeat?.persona?._id && params.hostSeat.userId) {
    const u = String(params.hostSeat.userId);
    const p = String(params.hostSeat.persona._id);
    seatByPersonaKey.set(`${u}:${p}`, { seatLabel: '房主主麦', seatIndex: -1 });
    upsert({
      userId: u,
      personaId: p,
      name: params.hostSeat.persona.name,
      displayName: params.hostSeat.persona.displayName,
      avatar: params.hostSeat.persona.avatar,
      avatarFrame: params.hostSeat.persona.avatarFrame,
      title: params.hostSeat.persona.title,
    });
    if (uidMe && u === uidMe) {
      myActiveSeat = {
        index: -1,
        personaId: p,
        personaName: params.hostSeat.persona.displayName || params.hostSeat.persona.name || '房主',
        muted: Boolean(params.hostSeat.muted),
      };
    }
  }

  if (params.intimacySeat?.persona?._id && params.intimacySeat.userId) {
    const u = String(params.intimacySeat.userId);
    const p = String(params.intimacySeat.persona._id);
    seatByPersonaKey.set(`${u}:${p}`, { seatLabel: '亲密座位', seatIndex: 'intimacy' });
    upsert({
      userId: u,
      personaId: p,
      name: params.intimacySeat.persona.name,
      displayName: params.intimacySeat.persona.displayName,
      avatar: params.intimacySeat.persona.avatar,
      avatarFrame: params.intimacySeat.persona.avatarFrame,
      title: params.intimacySeat.persona.title,
    });
    if (!myActiveSeat && uidMe && u === uidMe) {
      myActiveSeat = {
        index: 'intimacy',
        personaId: p,
        personaName: params.intimacySeat.persona.displayName || params.intimacySeat.persona.name || '嘉宾',
        muted: Boolean(params.intimacySeat.muted),
      };
    }
  }

  (params.seats || []).forEach((seat, fallbackIdx) => {
    if (!seat?.persona?._id || !seat.userId) return;
    const u = String(seat.userId);
    const p = String(seat.persona._id);
    const idx = typeof seat.index === 'number' ? seat.index : fallbackIdx;
    seatByPersonaKey.set(`${u}:${p}`, { seatLabel: `${idx + 1}号麦`, seatIndex: idx });
    upsert({
      userId: u,
      personaId: p,
      name: seat.persona.name,
      displayName: seat.persona.displayName,
      avatar: seat.persona.avatar,
      avatarFrame: seat.persona.avatarFrame,
      title: seat.persona.title,
    });
    if (!myActiveSeat && uidMe && u === uidMe) {
      myActiveSeat = {
        index: idx,
        personaId: p,
        personaName: seat.persona.displayName || seat.persona.name || `${idx + 1}号麦`,
        muted: Boolean(seat.muted),
      };
    }
  });

  (params.activePersonas || []).forEach((ap) => {
    upsert({
      userId: ap.userId,
      personaId: ap.personaId,
      name: ap.name,
      displayName: ap.displayName,
      avatar: ap.avatar,
      avatarFrame: ap.avatarFrame,
      title: ap.title,
    });
  });

  (params.members || []).forEach((m) => {
    upsert({
      userId: m.userId,
      personaId: m._id,
      name: m.name,
      displayName: m.displayName,
      avatar: m.avatar,
      avatarFrame: m.avatarFrame,
      title: m.title,
    });
  });

  const rosterPersonas = Array.from(byKey.values()).sort((a, b) => {
    const rank = (r: VoiceRosterPersona) => {
      if (r.seatIndex === -1) return 0;
      if (r.isCreator) return 1;
      if (r.seatIndex === 'intimacy') return 2;
      if (typeof r.seatIndex === 'number') return 3;
      if (r.isAdmin) return 4;
      return 5;
    };
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.displayName.localeCompare(b.displayName, 'zh-CN');
  });

  const uniqueAccounts = new Set<string>();
  let myAccountPersonaCount = 0;
  rosterPersonas.forEach((p) => {
    uniqueAccounts.add(p.userId);
    if (uidMe && p.userId === uidMe) {
      myAccountPersonaCount += 1;
    }
  });

  return {
    uniqueAccountCount: uniqueAccounts.size,
    totalPersonaCount: rosterPersonas.length,
    myAccountPersonaCount,
    rosterPersonas,
    myActiveSeat,
  };
}


