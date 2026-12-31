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
 * - 单账号最多占 1 个麦位，添加角色或切换当前发言角色时，绝不顶掉、改写或静音已有麦位
 * - 房主切换当前发言角色时同样保留原主麦角色在麦上，绝不自动顶替或改写房主主麦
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
      action: 'keep_existing_seat',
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
        reason: '该角色正在房主主麦上，请先下麦后再退出该角色',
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

export function clampSeekTime(sec: number, maxDuration = 0): number {
  if (!Number.isFinite(sec)) return 0;
  const nonNegative = Math.max(0, sec);
  const clamped =
    Number.isFinite(maxDuration) && maxDuration > 0
      ? Math.min(maxDuration, nonNegative)
      : nonNegative;
  return Math.round(clamped * 100) / 100;
}

/**
 * 通过 RPC 往返中点时间估算客户端与 Postgres 服务端之间的时钟偏差（clientMs - serverMs），
 * 消除跨设备系统时间偏差导致的周期性漂移校准卡顿。
 */
export function estimateClockOffsetFromRtt(params: {
  serverTsMs: number;
  sentAtMs: number;
  receivedAtMs: number;
  previousOffsetMs?: number | null;
}): number | null {
  const { serverTsMs, sentAtMs, receivedAtMs, previousOffsetMs } = params;
  if (!Number.isFinite(serverTsMs) || serverTsMs <= 0) return previousOffsetMs ?? null;
  if (!Number.isFinite(sentAtMs) || !Number.isFinite(receivedAtMs) || receivedAtMs < sentAtMs) {
    return previousOffsetMs ?? null;
  }
  const rtt = receivedAtMs - sentAtMs;
  if (rtt > 5000) {
    return previousOffsetMs ?? null;
  }
  const clientMidpoint = Math.round((sentAtMs + receivedAtMs) / 2);
  const sample = clientMidpoint - serverTsMs;
  if (previousOffsetMs === null || previousOffsetMs === undefined || !Number.isFinite(previousOffsetMs)) {
    return sample;
  }
  if (Math.abs(sample - previousOffsetMs) > 4000) {
    return sample;
  }
  return Math.round(previousOffsetMs * 0.5 + sample * 0.5);
}

/**
 * 基于房间权威时间戳推导当前应该处于的播放秒数（支持时钟偏差补偿）
 */
export function computeAuthoritativePlaybackTime(params: {
  baseTime: number;
  updatedAt: number;
  isPlaying: boolean;
  nowMs?: number;
  maxDuration?: number;
  clockOffsetMs?: number;
}): number {
  const base = Number.isFinite(params.baseTime) ? Math.max(0, params.baseTime) : 0;
  if (!params.isPlaying) {
    return clampSeekTime(base, params.maxDuration ?? 0);
  }
  const now = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const offset =
    typeof params.clockOffsetMs === 'number' && Number.isFinite(params.clockOffsetMs)
      ? params.clockOffsetMs
      : 0;
  const adjustedNow = now - offset;
  const updated = Number.isFinite(params.updatedAt) && params.updatedAt > 0 ? params.updatedAt : adjustedNow;
  const elapsed = Math.max(0, (adjustedNow - updated) / 1000);
  return clampSeekTime(base + elapsed, params.maxDuration ?? 0);
}

/**
 * 构造仅反映曲目、播放状态、基准秒数与播控时间戳的锚点签名，
 * 确保进房/退房/调音量/改权限/改循环模式等非播控状态变更绝不会触发重播或回退 seek。
 */
export function getPavilionPlaybackAnchorKey(params: {
  currentIndex?: number;
  trackVideoUrl?: string;
  isPlaying?: boolean;
  baseTime?: number;
  playbackUpdatedAt?: number;
  updatedAt?: number;
}): string {
  const idx = Number.isFinite(params.currentIndex) ? Number(params.currentIndex) : -1;
  const url = String(params.trackVideoUrl || '');
  const playing = params.isPlaying ? '1' : '0';
  const baseCenti = Number.isFinite(params.baseTime) ? Math.round(Math.max(0, Number(params.baseTime)) * 100) : 0;
  const ts =
    typeof params.playbackUpdatedAt === 'number' && Number.isFinite(params.playbackUpdatedAt) && params.playbackUpdatedAt > 0
      ? params.playbackUpdatedAt
      : typeof params.updatedAt === 'number' && Number.isFinite(params.updatedAt) && params.updatedAt > 0
        ? params.updatedAt
        : 0;
  return `${idx}|${url}|${playing}|${baseCenti}|${ts}`;
}

/**
 * 当媒体元素尚处于缓冲阶段或正在执行 seek 时，跳过后台周期性漂移校准以避免播放卡顿
 */
export function shouldSkipAutoDriftSeek(params: {
  force?: boolean;
  readyState?: number;
  seeking?: boolean;
}): boolean {
  if (params.force) return false;
  if (params.seeking) return true;
  if (typeof params.readyState === 'number' && params.readyState < 3) return true;
  return false;
}

/**
 * 判定本地播放器与权威房间时间轴是否发生明显偏差，需平滑校准（拖动中或刚完成本地 seek 锁定期内不纠正）
 */
export function shouldCorrectPlaybackDrift(params: {
  localTime: number;
  targetTime: number;
  isPlaying: boolean;
  isScrubbing?: boolean;
  seekLocked?: boolean;
  playingThresholdSec?: number;
  pausedThresholdSec?: number;
}): { shouldSeek: boolean; driftSec: number } {
  const local = Number.isFinite(params.localTime) ? Math.max(0, params.localTime) : 0;
  const target = Number.isFinite(params.targetTime) ? Math.max(0, params.targetTime) : 0;
  const driftSec = Math.abs(target - local);
  if (params.isScrubbing || params.seekLocked) {
    return { shouldSeek: false, driftSec };
  }
  const threshold = params.isPlaying
    ? Math.max(0.5, params.playingThresholdSec ?? 3.2)
    : Math.max(0.2, params.pausedThresholdSec ?? 0.6);
  return { shouldSeek: driftSec > threshold, driftSec };
}

/**
 * 拒绝乱序/过期的 Realtime 状态回推，防止进度条与权限档位被旧快照回弹
 */
export function shouldAcceptIncomingPavilionState(params: {
  currentUpdatedAt: number;
  incomingUpdatedAt: number;
  currentVersion?: number;
  incomingVersion?: number;
  sameRoom?: boolean;
}): boolean {
  if (params.sameRoom === false) return true;
  const curVer = params.currentVersion ?? 0;
  const incVer = params.incomingVersion ?? 0;
  if (curVer > 0 && incVer > 0) {
    if (incVer !== curVer) return incVer > curVer;
    if (Number.isFinite(params.currentUpdatedAt) && Number.isFinite(params.incomingUpdatedAt)) {
      return params.incomingUpdatedAt >= params.currentUpdatedAt;
    }
    return true;
  }
  if (!Number.isFinite(params.currentUpdatedAt) || params.currentUpdatedAt <= 0) return true;
  if (!Number.isFinite(params.incomingUpdatedAt) || params.incomingUpdatedAt <= 0) return false;
  return params.incomingUpdatedAt >= params.currentUpdatedAt;
}

/**
 * 统一解析 YouTube IFrame API 错误码为中文友好提示
 */
export function classifyYouTubePlayerError(code: unknown): {
  message: string;
  unplayable: boolean;
} {
  const num = typeof code === 'number' ? code : Number(code);
  switch (num) {
    case 2:
      return { message: '视频链接参数异常，无法播放该曲目', unplayable: true };
    case 5:
      return { message: '当前浏览器/WebView 解码器不支持播放此视频', unplayable: true };
    case 100:
      return { message: '该视频已被删除或设为私密，无法播放', unplayable: true };
    case 101:
    case 150:
      return { message: '视频作者已禁止站外嵌入播放，请切换其他音源或下一首', unplayable: true };
    default:
      return { message: '视频播放出错，请重试或切换下一首', unplayable: false };
  }
}

export const FLOATING_ROOM_CARD_MAX_WIDTH = 324;
export const FLOATING_ROOM_CARD_DEFAULT_HEIGHT = 76;
export const FLOATING_ROOM_CARD_EDGE_MARGIN = 12;

export function normalizeRoomPathname(pathname: string): string {
  const raw = String(pathname || '').split('?')[0].split('#')[0].trim();
  if (!raw) return '/';
  const withoutTrailing = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
  try {
    return decodeURIComponent(withoutTrailing);
  } catch {
    return withoutTrailing;
  }
}

export function shouldShowMinimizedRoomCard(params: {
  hasRoom: boolean;
  isMinimized: boolean;
  isPipMode: boolean;
  currentPathname: string;
  roomRoute: string;
}): boolean {
  if (!params.hasRoom || !params.isMinimized || params.isPipMode) {
    return false;
  }
  return normalizeRoomPathname(params.currentPathname) !== normalizeRoomPathname(params.roomRoute);
}

export interface FloatingCardViewport {
  width: number;
  height: number;
  safeTop?: number;
  safeRight?: number;
  safeBottom?: number;
  safeLeft?: number;
  cardHeight?: number;
  margin?: number;
}

export interface FloatingCardPos {
  right: number;
  bottom: number;
}

export function getFloatingCardWidth(viewportWidth: number, safeHorizontal = 0, margin = FLOATING_ROOM_CARD_EDGE_MARGIN): number {
  const usable = Math.max(180, viewportWidth - safeHorizontal - margin * 2);
  return Math.min(FLOATING_ROOM_CARD_MAX_WIDTH, usable);
}

export function clampFloatingRoomPos(
  pos: FloatingCardPos,
  viewport: FloatingCardViewport
): FloatingCardPos {
  const margin = viewport.margin ?? FLOATING_ROOM_CARD_EDGE_MARGIN;
  const safeTop = Math.max(0, viewport.safeTop ?? 0);
  const safeRight = Math.max(0, viewport.safeRight ?? 0);
  const safeBottom = Math.max(0, viewport.safeBottom ?? 0);
  const safeLeft = Math.max(0, viewport.safeLeft ?? 0);
  const cardHeight = Math.max(56, viewport.cardHeight ?? FLOATING_ROOM_CARD_DEFAULT_HEIGHT);
  const cardWidth = getFloatingCardWidth(viewport.width, safeLeft + safeRight, margin);

  const minRight = margin + safeRight;
  const maxRight = Math.max(minRight, viewport.width - cardWidth - margin - safeLeft);
  const minBottom = margin + safeBottom;
  const maxBottom = Math.max(minBottom, viewport.height - cardHeight - margin - safeTop);

  const rawRight = Number.isFinite(pos.right) ? pos.right : minRight;
  const rawBottom = Number.isFinite(pos.bottom) ? pos.bottom : minBottom;

  return {
    right: Math.round(Math.max(minRight, Math.min(maxRight, rawRight))),
    bottom: Math.round(Math.max(minBottom, Math.min(maxBottom, rawBottom))),
  };
}

export function snapFloatingRoomPosToEdge(
  pos: FloatingCardPos,
  viewport: FloatingCardViewport
): FloatingCardPos & { snappedEdge: 'left' | 'right' } {
  const margin = viewport.margin ?? FLOATING_ROOM_CARD_EDGE_MARGIN;
  const safeRight = Math.max(0, viewport.safeRight ?? 0);
  const safeLeft = Math.max(0, viewport.safeLeft ?? 0);
  const cardWidth = getFloatingCardWidth(viewport.width, safeLeft + safeRight, margin);
  const minRight = margin + safeRight;
  const maxRight = Math.max(minRight, viewport.width - cardWidth - margin - safeLeft);

  const clamped = clampFloatingRoomPos(pos, viewport);
  const midRight = (minRight + maxRight) / 2;
  const snappedEdge: 'left' | 'right' = clamped.right > midRight ? 'left' : 'right';

  return {
    right: snappedEdge === 'left' ? Math.round(maxRight) : Math.round(minRight),
    bottom: clamped.bottom,
    snappedEdge,
  };
}

export function isAccountPresentInRoom(
  activePersonas: ActivePersonaEntry[],
  userId: string
): boolean {
  if (!userId) return false;
  return activePersonas.some((p) => p.userId === userId);
}

export function stripAccountFromActivePersonas(
  activePersonas: ActivePersonaEntry[],
  userId: string
): ActivePersonaEntry[] {
  if (!userId) return activePersonas.slice();
  return activePersonas.filter((p) => p.userId !== userId);
}

export function filterRoomsExcludingIds<T extends { _id: string }>(
  rooms: T[],
  excludedIds: Iterable<string>
): T[] {
  const blocked = new Set(excludedIds);
  if (blocked.size === 0) return rooms;
  return rooms.filter((r) => !blocked.has(r._id));
}

export function isRoomNotFoundOrClosedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /已关闭|不存在|destroyed|not found/i.test(msg);
}

/**
 * 进度条单调平滑保护：稳态播放期间忽略小于 maxBackwardJitterSec 的微小倒退抖动，
 * 同时放行真实拖动 seek、曲目切换归零与明显校准跳变。
 */
export function smoothPlaybackTimeTick(params: {
  previousTime: number;
  incomingTime: number;
  isPlaying: boolean;
  duration?: number;
  maxBackwardJitterSec?: number;
}): number {
  const prev = Number.isFinite(params.previousTime) ? Math.max(0, params.previousTime) : 0;
  const rawIncoming = Number.isFinite(params.incomingTime) ? Math.max(0, params.incomingTime) : 0;
  const maxDur =
    typeof params.duration === 'number' && Number.isFinite(params.duration) && params.duration > 0
      ? params.duration
      : 0;
  const incoming = maxDur > 0 ? Math.min(maxDur, rawIncoming) : rawIncoming;
  if (!params.isPlaying) return incoming;
  if (incoming >= prev) return incoming;
  const backwardDelta = prev - incoming;
  const maxJitter = Math.max(0.2, params.maxBackwardJitterSec ?? 1.8);
  // 若回到起点或大幅后退，视为真实切歌/重播/seek，立即放行
  if (incoming < 0.6 || backwardDelta > maxJitter) {
    return incoming;
  }
  return prev;
}

/**
 * 后台切歌兜底判定：用于无原生 ended 事件的 iframe（如 B站）或被浏览器节流的后台标签页。
 */
export function shouldTriggerFallbackAutoAdvance(params: {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  currentToken: string;
  lastAdvanceToken: string;
  graceSec?: number;
}): boolean {
  if (!params.isPlaying) return false;
  if (!Number.isFinite(params.duration) || params.duration <= 5) return false;
  if (!Number.isFinite(params.currentTime) || params.currentTime <= 0) return false;
  if (!params.currentToken || params.currentToken === params.lastAdvanceToken) return false;
  const grace = Math.max(0.1, params.graceSec ?? 0.6);
  return params.currentTime >= params.duration - grace;
}

const CLOCK_CALIBRATION_MUTATING_ACTIONS = new Set([
  'update_playback',
  'seek_playback',
  'set_unified_volume',
  'set_loop_mode',
  'queue_add',
  'queue_remove',
  'queue_reorder',
  'queue_play_index',
  'load_playlist',
  'set_music_control_mode',
  'set_volume_control_mode',
  'set_progress_control_mode',
  'leave_persona',
  'leave_account',
  'toggle_admin',
]);

/**
 * 判定本次 RPC 返回的 updatedAt 是否确实由 Postgres 刚盖章生成，可用于安全校准时钟偏差。
 * 防止 join_persona（角色已在房内无变更）或无变更 no-op 操作返回旧时间戳污染 serverClockOffsetMs。
 */
export function shouldCalibrateClockFromAction(params: {
  action: string;
  previousUpdatedAt: number;
  nextUpdatedAt: number;
  previousVersion: number;
  nextVersion: number;
  sentAtMs: number;
  receivedAtMs: number;
  maxAbsOffsetMs?: number;
}): boolean {
  const {
    action,
    previousUpdatedAt,
    nextUpdatedAt,
    previousVersion,
    nextVersion,
    sentAtMs,
    receivedAtMs,
    maxAbsOffsetMs = 15 * 60 * 1000,
  } = params;
  if (!Number.isFinite(nextUpdatedAt) || nextUpdatedAt <= 0) return false;
  if (!Number.isFinite(sentAtMs) || !Number.isFinite(receivedAtMs) || receivedAtMs < sentAtMs) {
    return false;
  }
  if (receivedAtMs - sentAtMs > 5000) return false;

  const versionAdvanced = previousVersion > 0 ? nextVersion > previousVersion : nextVersion > 0;
  const timestampAdvanced = previousUpdatedAt > 0 ? nextUpdatedAt > previousUpdatedAt : true;

  if (action === 'join_persona') {
    // 只有新角色真正入房导致版本与时间戳同时递增时，updatedAt 才是本次 Postgres NOW()
    if (!versionAdvanced || !timestampAdvanced) return false;
  } else if (CLOCK_CALIBRATION_MUTATING_ACTIONS.has(action)) {
    // 对于变更类 RPC，若我们已有历史版本/时间戳且未递增，说明本次是 no-op，绝不校准
    if (previousVersion > 0 && nextVersion <= previousVersion) return false;
    if (previousUpdatedAt > 0 && nextUpdatedAt <= previousUpdatedAt) return false;
  } else {
    return false;
  }

  const midpoint = Math.round((sentAtMs + receivedAtMs) / 2);
  if (Math.abs(midpoint - nextUpdatedAt) > maxAbsOffsetMs) {
    return false;
  }
  return true;
}

export interface PlaybackSyncBeacon {
  roomId: string;
  senderId: string;
  isFromHost: boolean;
  currentIndex: number;
  trackId: string;
  isPlaying: boolean;
  positionSec: number;
  playbackUpdatedAt: number;
  stateVersion: number;
  receivedAtMs: number;
}

/**
 * 判定收到的实时播控信标是否可作为权威参考（同房、同曲、版本匹配、房主优先且未过期）
 */
export function shouldAcceptPlaybackBeacon(params: {
  beacon: PlaybackSyncBeacon;
  roomId: string;
  currentIndex: number;
  trackId: string;
  isPlaying: boolean;
  playbackUpdatedAt: number;
  stateVersion: number;
  existingBeacon: PlaybackSyncBeacon | null;
  nowMs: number;
  hostPriorityWindowMs?: number;
}): boolean {
  const {
    beacon,
    roomId,
    currentIndex,
    trackId,
    isPlaying,
    playbackUpdatedAt,
    stateVersion,
    existingBeacon,
    nowMs,
    hostPriorityWindowMs = 12_000,
  } = params;

  if (!beacon || beacon.roomId !== roomId) return false;
  if (!Number.isFinite(beacon.positionSec) || beacon.positionSec < 0) return false;
  if (!Number.isFinite(beacon.receivedAtMs) || beacon.receivedAtMs <= 0) return false;
  if (beacon.currentIndex !== currentIndex) return false;
  if (trackId && beacon.trackId && beacon.trackId !== trackId) return false;
  if (beacon.isPlaying !== isPlaying) return false;

  // 若服务端版本或播控时间戳明显落后，丢弃过期信标
  if (stateVersion > 0 && beacon.stateVersion > 0 && beacon.stateVersion < stateVersion) {
    return false;
  }
  if (
    playbackUpdatedAt > 0 &&
    beacon.playbackUpdatedAt > 0 &&
    Math.abs(beacon.playbackUpdatedAt - playbackUpdatedAt) > 2000
  ) {
    return false;
  }

  // 若最近刚收到房主信标，不让普通成员信标覆盖
  if (
    existingBeacon &&
    existingBeacon.roomId === roomId &&
    existingBeacon.isFromHost &&
    !beacon.isFromHost &&
    existingBeacon.currentIndex === currentIndex &&
    existingBeacon.isPlaying === isPlaying &&
    nowMs - existingBeacon.receivedAtMs < hostPriorityWindowMs
  ) {
    return false;
  }

  return true;
}

/**
 * 基于接收方本地单调时间外推信标当前位置，彻底规避跨设备系统时钟偏差
 */
export function computeBeaconTargetTime(params: {
  beacon: PlaybackSyncBeacon;
  nowMs: number;
  maxDuration?: number;
  maxAgeMs?: number;
}): number | null {
  const { beacon, nowMs, maxDuration = 0, maxAgeMs = 15_000 } = params;
  if (!beacon || !Number.isFinite(beacon.positionSec) || beacon.positionSec < 0) return null;
  const ageMs = nowMs - beacon.receivedAtMs;
  if (!Number.isFinite(ageMs) || ageMs < -1000 || ageMs > maxAgeMs) return null;
  if (!beacon.isPlaying) {
    return clampSeekTime(beacon.positionSec, maxDuration);
  }
  const elapsedSec = Math.max(0, ageMs / 1000);
  return clampSeekTime(beacon.positionSec + elapsedSec, maxDuration);
}

/**
 * 综合数据库权威时间与实时房主信标，优先使用与当前状态匹配的新鲜信标以消除跨端时钟漂移
 */
export function resolvePreferredSyncTarget(params: {
  roomId: string;
  currentIndex: number;
  trackId: string;
  baseTime: number;
  playbackUpdatedAt: number;
  stateVersion: number;
  isPlaying: boolean;
  nowMs: number;
  maxDuration: number;
  clockOffsetMs: number;
  beacon: PlaybackSyncBeacon | null;
}): { targetTime: number; source: 'beacon' | 'server_state' } {
  const {
    roomId,
    currentIndex,
    trackId,
    baseTime,
    playbackUpdatedAt,
    stateVersion,
    isPlaying,
    nowMs,
    maxDuration,
    clockOffsetMs,
    beacon,
  } = params;

  if (
    beacon &&
    beacon.roomId === roomId &&
    beacon.currentIndex === currentIndex &&
    (!trackId || !beacon.trackId || beacon.trackId === trackId) &&
    beacon.isPlaying === isPlaying &&
    (playbackUpdatedAt <= 0 ||
      beacon.playbackUpdatedAt <= 0 ||
      Math.abs(beacon.playbackUpdatedAt - playbackUpdatedAt) <= 2000) &&
    (stateVersion <= 0 || beacon.stateVersion <= 0 || beacon.stateVersion >= stateVersion)
  ) {
    const beaconTarget = computeBeaconTargetTime({ beacon, nowMs, maxDuration });
    if (beaconTarget !== null) {
      return { targetTime: beaconTarget, source: 'beacon' };
    }
  }

  return {
    targetTime: computeAuthoritativePlaybackTime({
      baseTime,
      updatedAt: playbackUpdatedAt,
      isPlaying,
      nowMs,
      maxDuration,
      clockOffsetMs,
    }),
    source: 'server_state',
  };
}

/**
 * 将秒数格式化为 mm:ss（超过 1 小时为 h:mm:ss）用于同步提示文案
 */
export function formatSyncTimeLabel(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

