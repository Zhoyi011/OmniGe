// client/src/utils/musicPavilionHelpers.ts
// 乐音阁纯听歌房与多角色共在纯逻辑（权限、统一/自调音量、循环队列、单账号单房/4角色上限、星海一账号一麦与房主换角不下座）

export const MAX_ROOM_PERSONAS_PER_ACCOUNT = 4;
export const DEFAULT_UNIFIED_VOLUME = 0.45;

export type PavilionRoomType = 'music_pavilion' | 'voice_room';
export type RoomPermissionMode = 'host_only' | 'host_and_admin' | 'everyone';
export type PavilionLoopMode = 'list' | 'single';

export function getRoomRoute(type: PavilionRoomType, roomId: string): string {
  const safeId = encodeURIComponent(String(roomId || '').trim());
  return type === 'music_pavilion'
    ? `/music-pavilion/${safeId}`
    : `/voice-room/${safeId}`;
}

export function getRoomLobbyRoute(type: PavilionRoomType): string {
  return type === 'music_pavilion' ? '/music-pavilion' : '/voice-rooms';
}

export interface ActivePersonaEntry {
  personaId: string;
  userId: string;
  name: string;
  displayName: string;
  avatar: string;
  avatarFrame?: string;
  title?: string;
  sameNameNumber?: number;
  joinedAt?: string;
}

export interface PavilionTrack {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: string;
  duration?: string;
  durationSeconds?: number;
}

export interface SanitizedPrivatePlaylist {
  id: string;
  title: string;
  tracks: PavilionTrack[];
  updatedAt: string;
}

export interface ActiveRoomSummary {
  type: PavilionRoomType;
  roomId: string;
  roomName: string;
}

export function clampUnitVolume(value: number, fallback = DEFAULT_UNIFIED_VOLUME): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

export function normalizePermissionMode(
  raw: unknown,
  fallback: RoomPermissionMode = 'host_and_admin'
): RoomPermissionMode {
  if (raw === 'host_only' || raw === 'host_and_admin' || raw === 'everyone') {
    return raw;
  }
  return fallback;
}

export function normalizeLoopMode(raw: unknown): PavilionLoopMode {
  return raw === 'single' ? 'single' : 'list';
}

export function getPermissionModeLabel(mode: RoomPermissionMode): string {
  switch (mode) {
    case 'host_only':
      return '仅房主';
    case 'host_and_admin':
      return '房主与房管';
    case 'everyone':
      return '房间内所有人';
  }
}

export function canPerformRoomAction(params: {
  isCreator: boolean;
  isAdmin: boolean;
  mode: RoomPermissionMode;
}): boolean {
  if (params.isCreator) return true;
  if (params.mode === 'everyone') return true;
  if (params.mode === 'host_and_admin') return params.isAdmin;
  return false;
}

export interface VolumePreferenceState {
  personalVolume: number;
  isPersonalOverride: boolean;
}

export function resolveEffectiveVolume(params: {
  unifiedVolume: number;
  personalVolume: number;
  isPersonalOverride: boolean;
  isMuted?: boolean;
}): number {
  if (params.isMuted) return 0;
  const base = params.isPersonalOverride ? params.personalVolume : params.unifiedVolume;
  return clampUnitVolume(base, DEFAULT_UNIFIED_VOLUME);
}

export function applyPersonalVolumeChange(nextVolume: number): VolumePreferenceState {
  return {
    personalVolume: clampUnitVolume(nextVolume, DEFAULT_UNIFIED_VOLUME),
    isPersonalOverride: true,
  };
}

export function resetToUnifiedVolume(unifiedVolume: number): VolumePreferenceState {
  return {
    personalVolume: clampUnitVolume(unifiedVolume, DEFAULT_UNIFIED_VOLUME),
    isPersonalOverride: false,
  };
}

export function getNextQueueTrackIndex(params: {
  currentIndex: number;
  queueLength: number;
  loopMode: PavilionLoopMode;
  direction?: 'next' | 'prev' | 'auto';
}): number {
  const { currentIndex, queueLength, loopMode, direction = 'auto' } = params;
  if (queueLength <= 0) return -1;
  const safeIdx = currentIndex >= 0 && currentIndex < queueLength ? currentIndex : 0;
  if (direction === 'auto' && loopMode === 'single') {
    return safeIdx;
  }
  if (direction === 'prev') {
    return (safeIdx - 1 + queueLength) % queueLength;
  }
  return (safeIdx + 1) % queueLength;
}

export function reorderQueueItems<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items.slice();
  }
  const next = items.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function checkSingleRoomConflict(
  currentRoom: ActiveRoomSummary | null,
  targetRoom: ActiveRoomSummary
): { hasConflict: boolean; currentRoom: ActiveRoomSummary | null } {
  if (!currentRoom) {
    return { hasConflict: false, currentRoom: null };
  }
  if (currentRoom.type === targetRoom.type && currentRoom.roomId === targetRoom.roomId) {
    return { hasConflict: false, currentRoom: null };
  }
  return { hasConflict: true, currentRoom };
}

export function getAccountPersonasInRoom(
  activePersonas: ActivePersonaEntry[],
  userId: string
): ActivePersonaEntry[] {
  if (!userId) return [];
  return activePersonas.filter((p) => p.userId === userId);
}

export function canAddPersonaToRoom(
  activePersonas: ActivePersonaEntry[],
  userId: string,
  personaId: string,
  maxPerAccount = MAX_ROOM_PERSONAS_PER_ACCOUNT
): { allowed: boolean; alreadyInRoom: boolean; currentCount: number; reason?: string } {
  if (!userId || !personaId) {
    return { allowed: false, alreadyInRoom: false, currentCount: 0, reason: '角色信息不完整' };
  }
  const mine = getAccountPersonasInRoom(activePersonas, userId);
  const alreadyInRoom = mine.some((p) => p.personaId === personaId);
  if (alreadyInRoom) {
    return { allowed: true, alreadyInRoom: true, currentCount: mine.length };
  }
  if (mine.length >= maxPerAccount) {
    return {
      allowed: false,
      alreadyInRoom: false,
      currentCount: mine.length,
      reason: `单间房间同一账号最多同时存在 ${maxPerAccount} 个角色，请先长按退出一个角色`,
    };
  }
  return { allowed: true, alreadyInRoom: false, currentCount: mine.length };
}

export function addOrKeepPersonaInRoom(
  activePersonas: ActivePersonaEntry[],
  entry: ActivePersonaEntry,
  maxPerAccount = MAX_ROOM_PERSONAS_PER_ACCOUNT
): { ok: true; next: ActivePersonaEntry[] } | { ok: false; reason: string; next: ActivePersonaEntry[] } {
  const check = canAddPersonaToRoom(activePersonas, entry.userId, entry.personaId, maxPerAccount);
  if (!check.allowed) {
    return { ok: false, reason: check.reason || '无法加入角色', next: activePersonas };
  }
  if (check.alreadyInRoom) {
    const next = activePersonas.map((p) =>
      p.userId === entry.userId && p.personaId === entry.personaId
        ? { ...p, ...entry, joinedAt: p.joinedAt || entry.joinedAt }
        : p
    );
    return { ok: true, next };
  }
  return {
    ok: true,
    next: [
      ...activePersonas,
      { ...entry, joinedAt: entry.joinedAt || new Date().toISOString() },
    ],
  };
}

export function removeSinglePersonaFromRoom(
  activePersonas: ActivePersonaEntry[],
  userId: string,
  personaId: string
): ActivePersonaEntry[] {
  return activePersonas.filter(
    (p) => !(p.userId === userId && p.personaId === personaId)
  );
}

export interface SeatPersonaSnapshot {
  personaId: string;
  userId: string;
  muted: boolean;
}

export interface VoiceSeatLayoutSnapshot {
  hostSeat: SeatPersonaSnapshot | null;
  intimacySeat: SeatPersonaSnapshot | null;
  seats: Array<{ index: number; personaId: string | null; userId: string | null; muted: boolean }>;
}

/**
 * 星海语音房：多角色进房/切换规则判定
 * - 单账号最多占 1 个麦位，添加角色或切换当前发言角色时，绝不顶掉或静音已有麦位
 * - 房主切换角色时不允许下座，直接原地替换主麦角色信息并保持原静音状态
 */
export function resolveVoicePersonaSwitch(params: {
  layout: VoiceSeatLayoutSnapshot;
  userId: string;
  isCreator: boolean;
  nextPersonaId: string;
}): {
  action: 'swap_host_seat' | 'keep_existing_seat' | 'no_seat';
  shouldMuteExistingSeat: false;
  shouldLeaveHostSeat: false;
  occupiedSeatIndex: number | string | null;
} {
  const { layout, userId, isCreator } = params;

  if (isCreator && layout.hostSeat && layout.hostSeat.userId === userId) {
    return {
      action: 'swap_host_seat',
      shouldMuteExistingSeat: false,
      shouldLeaveHostSeat: false,
      occupiedSeatIndex: -1,
    };
  }

  if (layout.intimacySeat && layout.intimacySeat.userId === userId) {
    return {
      action: 'keep_existing_seat',
      shouldMuteExistingSeat: false,
      shouldLeaveHostSeat: false,
      occupiedSeatIndex: 'intimacy',
    };
  }

  const regularSeat = layout.seats.find((s) => s.userId === userId && s.personaId);
  if (regularSeat) {
    return {
      action: 'keep_existing_seat',
      shouldMuteExistingSeat: false,
      shouldLeaveHostSeat: false,
      occupiedSeatIndex: regularSeat.index,
    };
  }

  return {
    action: 'no_seat',
    shouldMuteExistingSeat: false,
    shouldLeaveHostSeat: false,
    occupiedSeatIndex: null,
  };
}

export function canExitSingleVoicePersona(params: {
  layout: VoiceSeatLayoutSnapshot;
  userId: string;
  personaId: string;
  isCreator: boolean;
}): { allowed: boolean; releaseSeatIndex: number | string | null; reason?: string } {
  const { layout, userId, personaId, isCreator } = params;

  if (layout.hostSeat && layout.hostSeat.userId === userId && layout.hostSeat.personaId === personaId) {
    if (isCreator) {
      return {
        allowed: false,
        releaseSeatIndex: null,
        reason: '房主角色正在主麦上，请先切换为其他角色替换主麦后再退出该角色',
      };
    }
    return { allowed: true, releaseSeatIndex: -1 };
  }

  if (
    layout.intimacySeat &&
    layout.intimacySeat.userId === userId &&
    layout.intimacySeat.personaId === personaId
  ) {
    return { allowed: true, releaseSeatIndex: 'intimacy' };
  }

  const regularSeat = layout.seats.find(
    (s) => s.userId === userId && s.personaId === personaId
  );
  if (regularSeat) {
    return { allowed: true, releaseSeatIndex: regularSeat.index };
  }

  return { allowed: true, releaseSeatIndex: null };
}

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function sanitizeMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || hasControlChars(trimmed)) return '';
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

export function normalizePavilionTrack(raw: unknown): PavilionTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoUrl = sanitizeMediaUrl(obj.videoUrl);
  const coverUrl = sanitizeMediaUrl(obj.coverUrl);
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!videoUrl && !title) return null;
  return {
    id: String(obj.id || `${obj.platform || 'track'}-${videoUrl || title}`),
    title: title || '未命名曲目',
    artist: typeof obj.artist === 'string' && obj.artist.trim() ? obj.artist.trim() : '未知艺人',
    coverUrl,
    videoUrl,
    platform: typeof obj.platform === 'string' && obj.platform ? obj.platform : 'youtube',
    duration: typeof obj.duration === 'string' ? obj.duration : undefined,
    durationSeconds:
      typeof obj.durationSeconds === 'number' && Number.isFinite(obj.durationSeconds)
        ? obj.durationSeconds
        : undefined,
  };
}

/**
 * 私有待播列表去标识化投影：严禁透出 user_id / username / displayName / email 等任何个人标识
 */
export function sanitizePlaylistForUi(raw: Record<string, unknown>): SanitizedPrivatePlaylist {
  const rawTracks = Array.isArray(raw.tracks) ? raw.tracks : [];
  const tracks = rawTracks
    .map((item) => normalizePavilionTrack(item))
    .filter((t): t is PavilionTrack => t !== null);
  return {
    id: String(raw.id || ''),
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : '未命名待播列表',
    tracks,
    updatedAt: String(raw.updated_at || raw.updatedAt || new Date().toISOString()),
  };
}

export function buildMusicCardMetadata(track: PavilionTrack): { track: PavilionTrack } {
  return {
    track: {
      id: track.id,
      title: track.title,
      artist: track.artist,
      coverUrl: track.coverUrl,
      videoUrl: track.videoUrl,
      platform: track.platform,
      ...(track.duration ? { duration: track.duration } : {}),
      ...(track.durationSeconds !== undefined ? { durationSeconds: track.durationSeconds } : {}),
    },
  };
}
