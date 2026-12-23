// client/src/services/identitySnapshot.ts
// 统一账号与角色身份持久化快照（纯函数 + 同步本地存储读写，可在 Node 与浏览器独立测试）

import type { Persona, Room, User } from './api';

export const SUPABASE_AUTH_STORAGE_KEY = 'omnige-supabase-auth';
export const IDENTITY_SNAPSHOT_STORAGE_KEY = 'omnige_identity_snapshot_v1';
export const ROOMS_SNAPSHOT_STORAGE_KEY = 'omnige_rooms_snapshot_v1';
export const IDENTITY_SNAPSHOT_VERSION = 1;

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface StoredSupabaseUserLike {
  id: string;
  email?: string;
  created_at?: string;
  last_sign_in_at?: string;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  aud?: string;
  role?: string;
}

export interface ParsedStoredSupabaseSession {
  userId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
  user: StoredSupabaseUserLike;
  rawSession: Record<string, unknown>;
}

export interface IdentitySnapshot {
  version: number;
  userId: string;
  updatedAt: number;
  userInfo: User | null;
  activePersonaId: string | null;
  personas: Persona[];
  myPersonaIds: string[];
  roomJoinedPersonas: Record<string, Persona[]>;
  roomSpeakerPersonaIds: Record<string, string>;
}

export interface EffectiveIdentityFallback {
  currentUserId: string | null;
  activePersonaId: string | null;
  myPersonaIds: Set<string>;
}

let inMemorySnapshot: IdentitySnapshot | null = null;
let inMemoryRoomsSnapshot: { userId: string; rooms: Room[]; pendingRooms: Room[]; updatedAt: number } | null =
  null;

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit) return explicit;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function collectPersonaIds(
  personas?: Array<{ _id?: string | null; id?: string | null }> | null,
  extraIds?: Iterable<string | null | undefined> | null
): string[] {
  const seen = new Set<string>();
  if (personas) {
    for (const p of personas) {
      const pid = String(p?._id || p?.id || '').trim();
      if (pid) seen.add(pid);
    }
  }
  if (extraIds) {
    for (const raw of extraIds) {
      const pid = raw ? String(raw).trim() : '';
      if (pid) seen.add(pid);
    }
  }
  return Array.from(seen);
}

function extractSessionCandidate(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (record.currentSession && typeof record.currentSession === 'object') {
    return record.currentSession as Record<string, unknown>;
  }
  if (record.session && typeof record.session === 'object') {
    return record.session as Record<string, unknown>;
  }
  return record;
}

/**
 * 同步解析 Supabase 保存在 localStorage 中的本地会话。
 * 只要存在 user.id 与 access_token，且（未过期或存在可自动续期的 refresh_token），即视为本地有效会话。
 */
export function parseStoredSupabaseSession(
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): ParsedStoredSupabaseSession | null {
  const store = resolveStorage(storage);
  if (!store) return null;

  try {
    const raw = store.getItem(SUPABASE_AUTH_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as unknown;
    const candidate = extractSessionCandidate(parsed);
    if (!candidate) return null;

    const userObj =
      candidate.user && typeof candidate.user === 'object'
        ? (candidate.user as Record<string, unknown>)
        : null;
    const userId = userObj && typeof userObj.id === 'string' ? userObj.id.trim() : '';
    const accessToken =
      typeof candidate.access_token === 'string' ? candidate.access_token.trim() : '';
    const refreshToken =
      typeof candidate.refresh_token === 'string' && candidate.refresh_token.trim()
        ? candidate.refresh_token.trim()
        : null;

    if (!userId || !accessToken) return null;

    const rawExpiresAt = candidate.expires_at;
    const expiresAt =
      typeof rawExpiresAt === 'number' && Number.isFinite(rawExpiresAt) ? rawExpiresAt : null;

    // 若既没有 refresh_token 又明确已过期，则不视作有效会话
    if (!refreshToken && expiresAt !== null && expiresAt * 1000 <= nowMs) {
      return null;
    }

    return {
      userId,
      accessToken,
      refreshToken,
      expiresAt,
      user: {
        ...(userObj as unknown as StoredSupabaseUserLike),
        id: userId,
      },
      rawSession: candidate,
    };
  } catch {
    return null;
  }
}

export function hasLocalAuthSession(
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): boolean {
  if (parseStoredSupabaseSession(storage, nowMs)) {
    return true;
  }
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    const legacyToken = store.getItem('token');
    return Boolean(legacyToken && legacyToken.trim());
  } catch {
    return false;
  }
}

function normalizeSnapshot(raw: unknown): IdentitySnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== IDENTITY_SNAPSHOT_VERSION) return null;
  const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
  if (!userId) return null;

  const personas = Array.isArray(record.personas) ? (record.personas as Persona[]) : [];
  const activePersonaId =
    typeof record.activePersonaId === 'string' && record.activePersonaId.trim()
      ? record.activePersonaId.trim()
      : null;

  const rawJoined =
    record.roomJoinedPersonas && typeof record.roomJoinedPersonas === 'object'
      ? (record.roomJoinedPersonas as Record<string, unknown>)
      : {};
  const roomJoinedPersonas: Record<string, Persona[]> = {};
  const joinedPersonaIds: string[] = [];
  for (const [rid, list] of Object.entries(rawJoined)) {
    if (rid && Array.isArray(list)) {
      const cleanList = list as Persona[];
      roomJoinedPersonas[rid] = cleanList;
      for (const p of cleanList) {
        if (p?._id) joinedPersonaIds.push(String(p._id));
      }
    }
  }

  const rawSpeakers =
    record.roomSpeakerPersonaIds && typeof record.roomSpeakerPersonaIds === 'object'
      ? (record.roomSpeakerPersonaIds as Record<string, unknown>)
      : {};
  const roomSpeakerPersonaIds: Record<string, string> = {};
  for (const [rid, pid] of Object.entries(rawSpeakers)) {
    if (rid && typeof pid === 'string' && pid.trim()) {
      roomSpeakerPersonaIds[rid] = pid.trim();
    }
  }

  const storedIds = Array.isArray(record.myPersonaIds)
    ? record.myPersonaIds.map((id) => String(id))
    : [];

  const myPersonaIds = collectPersonaIds(personas, [
    ...storedIds,
    activePersonaId,
    ...joinedPersonaIds,
  ]);

  const userInfo =
    record.userInfo && typeof record.userInfo === 'object' ? (record.userInfo as User) : null;

  return {
    version: IDENTITY_SNAPSHOT_VERSION,
    userId,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : Date.now(),
    userInfo: userInfo && String(userInfo._id || '') === userId ? userInfo : null,
    activePersonaId,
    personas,
    myPersonaIds,
    roomJoinedPersonas,
    roomSpeakerPersonaIds,
  };
}

export function readIdentitySnapshot(
  expectedUserId?: string | null,
  storage?: StorageLike | null
): IdentitySnapshot | null {
  const sessionUserId = expectedUserId?.trim() || parseStoredSupabaseSession(storage)?.userId || '';

  if (!storage && inMemorySnapshot) {
    if (!sessionUserId || inMemorySnapshot.userId === sessionUserId) {
      return inMemorySnapshot;
    }
  }

  const store = resolveStorage(storage);
  if (!store) return null;

  try {
    const raw = store.getItem(IDENTITY_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const normalized = normalizeSnapshot(JSON.parse(raw));
    if (!normalized) return null;
    if (sessionUserId && normalized.userId !== sessionUserId) {
      return null;
    }
    if (!storage) {
      inMemorySnapshot = normalized;
    }
    return normalized;
  } catch {
    return null;
  }
}

export function writeIdentitySnapshot(
  snapshot: IdentitySnapshot,
  storage?: StorageLike | null
): IdentitySnapshot {
  const normalized = normalizeSnapshot(snapshot) || {
    version: IDENTITY_SNAPSHOT_VERSION,
    userId: snapshot.userId,
    updatedAt: Date.now(),
    userInfo: snapshot.userInfo || null,
    activePersonaId: snapshot.activePersonaId || null,
    personas: snapshot.personas || [],
    myPersonaIds: collectPersonaIds(snapshot.personas, snapshot.myPersonaIds),
    roomJoinedPersonas: snapshot.roomJoinedPersonas || {},
    roomSpeakerPersonaIds: snapshot.roomSpeakerPersonaIds || {},
  };

  if (!storage) {
    inMemorySnapshot = normalized;
  }

  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(IDENTITY_SNAPSHOT_STORAGE_KEY, JSON.stringify(normalized));
      if (normalized.userId) {
        store.setItem('userId', normalized.userId);
      }
      if (normalized.activePersonaId) {
        store.setItem('lastUsedPersonaId', normalized.activePersonaId);
      }
    } catch {
      // ignore quota/storage failures
    }
  }

  return normalized;
}

export function updateIdentitySnapshot(
  userId: string,
  patch: {
    userInfo?: User | null;
    personas?: Persona[];
    activePersonaId?: string | null;
    roomId?: string;
    roomJoinedPersonas?: Persona[];
    roomSpeakerPersonaId?: string | null;
  },
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): IdentitySnapshot | null {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return null;

  const existing = readIdentitySnapshot(cleanUserId, storage);
  const nextPersonas = patch.personas !== undefined ? patch.personas : existing?.personas || [];
  const nextActiveId =
    patch.activePersonaId !== undefined
      ? patch.activePersonaId
      : existing?.activePersonaId || null;

  const nextRoomJoined = { ...(existing?.roomJoinedPersonas || {}) };
  if (patch.roomId && patch.roomJoinedPersonas !== undefined) {
    nextRoomJoined[patch.roomId] = patch.roomJoinedPersonas;
  }

  const nextRoomSpeakers = { ...(existing?.roomSpeakerPersonaIds || {}) };
  if (patch.roomId && patch.roomSpeakerPersonaId !== undefined) {
    if (patch.roomSpeakerPersonaId) {
      nextRoomSpeakers[patch.roomId] = patch.roomSpeakerPersonaId;
    } else {
      delete nextRoomSpeakers[patch.roomId];
    }
  }

  const joinedIds: string[] = [];
  for (const list of Object.values(nextRoomJoined)) {
    for (const p of list) {
      if (p?._id) joinedIds.push(String(p._id));
    }
  }

  const nextSnapshot: IdentitySnapshot = {
    version: IDENTITY_SNAPSHOT_VERSION,
    userId: cleanUserId,
    updatedAt: nowMs,
    userInfo: patch.userInfo !== undefined ? patch.userInfo : existing?.userInfo || null,
    activePersonaId: nextActiveId,
    personas: nextPersonas,
    myPersonaIds: collectPersonaIds(nextPersonas, [
      ...(patch.personas === undefined ? existing?.myPersonaIds || [] : []),
      nextActiveId,
      ...joinedIds,
    ]),
    roomJoinedPersonas: nextRoomJoined,
    roomSpeakerPersonaIds: nextRoomSpeakers,
  };

  return writeIdentitySnapshot(nextSnapshot, storage);
}

export function clearIdentitySnapshot(storage?: StorageLike | null): void {
  if (!storage) {
    inMemorySnapshot = null;
    inMemoryRoomsSnapshot = null;
  }
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(IDENTITY_SNAPSHOT_STORAGE_KEY);
    store.removeItem(ROOMS_SNAPSHOT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getCachedRoomPersonas(
  roomId: string,
  expectedUserId?: string | null,
  storage?: StorageLike | null
): Persona[] {
  const cleanRoomId = String(roomId || '').trim();
  if (!cleanRoomId) return [];
  const snapshot = readIdentitySnapshot(expectedUserId, storage);
  return snapshot?.roomJoinedPersonas[cleanRoomId] || [];
}

export function getCachedRoomSpeakerId(
  roomId: string,
  expectedUserId?: string | null,
  storage?: StorageLike | null
): string | null {
  const cleanRoomId = String(roomId || '').trim();
  if (!cleanRoomId) return null;
  const snapshot = readIdentitySnapshot(expectedUserId, storage);
  const fromSnapshot = snapshot?.roomSpeakerPersonaIds[cleanRoomId];
  if (fromSnapshot) return fromSnapshot;

  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const legacy = store.getItem(`omnige_room_speaker_${cleanRoomId}`);
    return legacy && legacy.trim() ? legacy.trim() : null;
  } catch {
    return null;
  }
}

export function setCachedRoomSpeakerId(
  roomId: string,
  personaId: string | null,
  userId?: string | null,
  storage?: StorageLike | null
): void {
  const cleanRoomId = String(roomId || '').trim();
  if (!cleanRoomId) return;

  const store = resolveStorage(storage);
  if (store) {
    try {
      if (personaId) {
        store.setItem(`omnige_room_speaker_${cleanRoomId}`, personaId);
      } else {
        store.removeItem(`omnige_room_speaker_${cleanRoomId}`);
      }
    } catch {
      // ignore
    }
  }

  const uid = userId?.trim() || parseStoredSupabaseSession(storage)?.userId || '';
  if (uid) {
    updateIdentitySnapshot(
      uid,
      { roomId: cleanRoomId, roomSpeakerPersonaId: personaId },
      storage
    );
  }
}

export function getEffectiveIdentityFallback(
  live?: {
    currentUserId?: string | null;
    activePersonaId?: string | null;
    myPersonaIds?: Iterable<string> | null;
  },
  storage?: StorageLike | null
): EffectiveIdentityFallback {
  const parsedSession = parseStoredSupabaseSession(storage);
  const liveUid = live?.currentUserId ? String(live.currentUserId).trim() : '';
  const effectiveUid = liveUid || parsedSession?.userId || null;

  const snapshot = readIdentitySnapshot(effectiveUid, storage);

  const liveActivePid = live?.activePersonaId ? String(live.activePersonaId).trim() : '';
  const snapshotActivePid = snapshot?.activePersonaId || null;

  const mergedIds = new Set<string>(
    collectPersonaIds(snapshot?.personas, [
      ...(live?.myPersonaIds || []),
      ...(snapshot?.myPersonaIds || []),
      liveActivePid,
      snapshotActivePid,
    ])
  );

  return {
    currentUserId: effectiveUid || snapshot?.userId || null,
    activePersonaId: liveActivePid || snapshotActivePid,
    myPersonaIds: mergedIds,
  };
}

export function readCachedRoomsSnapshot(
  expectedUserId?: string | null,
  storage?: StorageLike | null
): { rooms: Room[]; pendingRooms: Room[] } | null {
  const cleanUid = expectedUserId?.trim() || parseStoredSupabaseSession(storage)?.userId || '';
  if (!cleanUid) return null;

  if (!storage && inMemoryRoomsSnapshot && inMemoryRoomsSnapshot.userId === cleanUid) {
    return {
      rooms: inMemoryRoomsSnapshot.rooms,
      pendingRooms: inMemoryRoomsSnapshot.pendingRooms,
    };
  }

  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(ROOMS_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      userId?: string;
      rooms?: Room[];
      pendingRooms?: Room[];
      updatedAt?: number;
    };
    if (!parsed || parsed.userId !== cleanUid) return null;
    const result = {
      rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
      pendingRooms: Array.isArray(parsed.pendingRooms) ? parsed.pendingRooms : [],
    };
    if (!storage) {
      inMemoryRoomsSnapshot = {
        userId: cleanUid,
        ...result,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
    return result;
  } catch {
    return null;
  }
}

export function writeCachedRoomsSnapshot(
  userId: string,
  rooms: Room[],
  pendingRooms: Room[],
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): void {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) return;

  const payload = {
    userId: cleanUid,
    rooms,
    pendingRooms,
    updatedAt: nowMs,
  };

  if (!storage) {
    inMemoryRoomsSnapshot = payload;
  }

  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(ROOMS_SNAPSHOT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function resetInMemoryIdentityCacheForTesting(): void {
  inMemorySnapshot = null;
  inMemoryRoomsSnapshot = null;
}
