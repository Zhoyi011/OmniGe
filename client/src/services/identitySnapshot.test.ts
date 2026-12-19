import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDENTITY_SNAPSHOT_STORAGE_KEY,
  IDENTITY_SNAPSHOT_VERSION,
  SUPABASE_AUTH_STORAGE_KEY,
  clearIdentitySnapshot,
  getCachedRoomPersonas,
  getCachedRoomSpeakerId,
  getEffectiveIdentityFallback,
  hasLocalAuthSession,
  parseStoredSupabaseSession,
  readCachedRoomsSnapshot,
  readIdentitySnapshot,
  resetInMemoryIdentityCacheForTesting,
  setCachedRoomSpeakerId,
  updateIdentitySnapshot,
  writeCachedRoomsSnapshot,
  type StorageLike,
} from './identitySnapshot.ts';
import type { Persona, Room, User } from './api.ts';

const makeUser = (id: string, email: string): User => ({
  _id: id,
  email,
  onboarded: true,
});

const makePersona = (id: string, name: string): Persona => ({
  _id: id,
  name,
  category: 'public',
});

const makeRoom = (id: string, name: string): Room => ({
  _id: id,
  name,
  category: 'normal',
});

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('parseStoredSupabaseSession & hasLocalAuthSession detect Supabase sessions without legacy token', () => {
  const now = 1_700_000_000_000;
  const storage = createMemoryStorage({
    [SUPABASE_AUTH_STORAGE_KEY]: JSON.stringify({
      access_token: 'jwt-abc',
      refresh_token: 'ref-123',
      expires_at: Math.floor(now / 1000) + 3600,
      user: { id: 'user-1', email: 'a@test.com' },
    }),
  });

  const parsed = parseStoredSupabaseSession(storage, now);
  assert.equal(parsed?.userId, 'user-1');
  assert.equal(parsed?.accessToken, 'jwt-abc');
  assert.equal(hasLocalAuthSession(storage, now), true);

  // Without refresh_token and expired -> invalid
  const expiredNoRefresh = createMemoryStorage({
    [SUPABASE_AUTH_STORAGE_KEY]: JSON.stringify({
      access_token: 'jwt-old',
      expires_at: Math.floor(now / 1000) - 60,
      user: { id: 'user-1' },
    }),
  });
  assert.equal(parseStoredSupabaseSession(expiredNoRefresh, now), null);
  assert.equal(hasLocalAuthSession(expiredNoRefresh, now), false);
});

test('identity snapshot persists personas, room speakers, and enforces strict userId isolation', () => {
  resetInMemoryIdentityCacheForTesting();
  const storage = createMemoryStorage({
    [SUPABASE_AUTH_STORAGE_KEY]: JSON.stringify({
      access_token: 'jwt-user-a',
      refresh_token: 'ref-a',
      user: { id: 'user-a' },
    }),
  });

  updateIdentitySnapshot(
    'user-a',
    {
      userInfo: makeUser('user-a', 'a@test.com'),
      activePersonaId: 'p-1',
      personas: [makePersona('p-1', '温迪'), makePersona('p-2', '钟离')],
      roomId: 'room-101',
      roomJoinedPersonas: [makePersona('p-2', '钟离')],
      roomSpeakerPersonaId: 'p-2',
    },
    storage
  );

  const snapA = readIdentitySnapshot('user-a', storage);
  assert.equal(snapA?.version, IDENTITY_SNAPSHOT_VERSION);
  assert.equal(snapA?.activePersonaId, 'p-1');
  assert.deepEqual(snapA?.myPersonaIds.sort(), ['p-1', 'p-2']);
  assert.equal(getCachedRoomPersonas('room-101', 'user-a', storage).length, 1);
  assert.equal(getCachedRoomSpeakerId('room-101', 'user-a', storage), 'p-2');

  // Account B must NEVER read Account A's snapshot
  assert.equal(readIdentitySnapshot('user-b', storage), null);
  assert.deepEqual(getCachedRoomPersonas('room-101', 'user-b', storage), []);

  // Room speaker update persists cleanly
  setCachedRoomSpeakerId('room-101', 'p-1', 'user-a', storage);
  assert.equal(getCachedRoomSpeakerId('room-101', 'user-a', storage), 'p-1');

  // Rooms cache respects userId isolation too
  writeCachedRoomsSnapshot('user-a', [makeRoom('room-101', '酒馆')], [], storage);
  assert.equal(readCachedRoomsSnapshot('user-a', storage)?.rooms.length, 1);
  assert.equal(readCachedRoomsSnapshot('user-b', storage), null);

  clearIdentitySnapshot(storage);
  assert.equal(storage.getItem(IDENTITY_SNAPSHOT_STORAGE_KEY), null);
  assert.equal(readIdentitySnapshot('user-a', storage), null);
});

test('getEffectiveIdentityFallback fills missing runtime refs synchronously from snapshot', () => {
  resetInMemoryIdentityCacheForTesting();
  const storage = createMemoryStorage({
    [SUPABASE_AUTH_STORAGE_KEY]: JSON.stringify({
      access_token: 'jwt-user-a',
      refresh_token: 'ref-a',
      user: { id: 'user-a' },
    }),
  });

  updateIdentitySnapshot(
    'user-a',
    {
      activePersonaId: 'p-1',
      personas: [makePersona('p-1', '角色甲'), makePersona('p-3', '角色乙')],
    },
    storage
  );

  // Runtime refs empty (e.g. cold resume / background WebView reload window)
  const fallback = getEffectiveIdentityFallback(
    { currentUserId: null, activePersonaId: null, myPersonaIds: new Set() },
    storage
  );
  assert.equal(fallback.currentUserId, 'user-a');
  assert.equal(fallback.activePersonaId, 'p-1');
  assert.equal(fallback.myPersonaIds.has('p-1'), true);
  assert.equal(fallback.myPersonaIds.has('p-3'), true);
});
