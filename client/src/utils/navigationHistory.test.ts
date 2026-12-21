import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isErrorIsolationPath,
  resolveCrashRecoveryTarget,
  type NavEntry,
} from './navigationHistory.ts';

function nav(pathname: string, search = ''): NavEntry {
  return {
    pathname,
    search,
    fullPath: `${pathname}${search}`,
    timestamp: Date.now(),
  };
}

test('isErrorIsolationPath identifies crash and error routes', () => {
  assert.equal(isErrorIsolationPath('/error'), true);
  assert.equal(isErrorIsolationPath('/crash'), true);
  assert.equal(isErrorIsolationPath('/404'), true);
  assert.equal(isErrorIsolationPath('/chat/room-1'), false);
});

test('resolveCrashRecoveryTarget returns latest valid internal predecessor route', () => {
  const stack: NavEntry[] = [
    nav('/home'),
    nav('/persona/p1'),
    nav('/chat/room-1', '?tab=msg'),
  ];
  const res = resolveCrashRecoveryTarget('/chat/room-1', '?tab=msg', true, stack);
  assert.equal(res.isPredecessor, true);
  assert.equal(res.strategy, 'predecessor');
  assert.equal(res.target, '/persona/p1');
});

test('resolveCrashRecoveryTarget skips error pages, auth/callback loop pages, and current route', () => {
  const stack: NavEntry[] = [
    nav('/feed'),
    nav('/login'),
    nav('/auth/callback', '?code=abc'),
    nav('/error'),
    nav('/crash'),
    nav('/settings'),
  ];
  const res = resolveCrashRecoveryTarget('/settings', '', true, stack);
  assert.equal(res.isPredecessor, true);
  assert.equal(res.target, '/feed');
});

test('resolveCrashRecoveryTarget falls back to safe home when no valid predecessor exists', () => {
  const authOnlyStack: NavEntry[] = [nav('/login'), nav('/auth/callback')];
  const authed = resolveCrashRecoveryTarget('/settings', '', true, authOnlyStack);
  assert.equal(authed.isPredecessor, false);
  assert.equal(authed.strategy, 'home');
  assert.equal(authed.target, '/chat');

  const unauthedProtected = resolveCrashRecoveryTarget('/settings', '', false, [
    nav('/chat/room-1'),
    nav('/persona'),
  ]);
  assert.equal(unauthedProtected.isPredecessor, false);
  assert.equal(unauthedProtected.target, '/');
});

test('room history helpers skip minimized and closed rooms and resolve music pavilion fallback', async () => {
  const {
    clearRoomClosedPath,
    getMinimizedRoomPath,
    getRoomLobbyFallbackFromPath,
    isRoomClosedPath,
    markRoomClosedPath,
    recordNavigation,
    removePathsFromHistory,
    resolveFallbackRoute,
    resolveSmartBackTarget,
    setMinimizedRoomPath,
  } = await import('./navigationHistory.ts');
  const { NavigationType } = await import('react-router-dom');

  assert.equal(resolveFallbackRoute('/music-pavilion/room-1', true), '/music-pavilion');
  assert.equal(getRoomLobbyFallbackFromPath('/music-pavilion/room-1'), '/music-pavilion');
  assert.equal(getRoomLobbyFallbackFromPath('/voice-room/vr-9'), '/voice-rooms');
  assert.equal(getRoomLobbyFallbackFromPath('/chat'), null);

  recordNavigation('/music-pavilion', '', NavigationType.Push);
  recordNavigation('/music-pavilion/room-1', '', NavigationType.Push);
  recordNavigation('/chat', '', NavigationType.Push);

  // Minimize room-1: should skip /music-pavilion/room-1 when going back from /chat
  setMinimizedRoomPath('/music-pavilion/room-1');
  assert.equal(getMinimizedRoomPath(), '/music-pavilion/room-1');
  const backWhileMinimized = resolveSmartBackTarget('/chat', '', true, '/home');
  assert.equal(backWhileMinimized.target, '/music-pavilion');

  // Remove path and collapse adjacent duplicates
  removePathsFromHistory((p) => p === '/music-pavilion/room-1');
  const backAfterRemoval = resolveSmartBackTarget('/chat', '', true, '/home');
  assert.equal(backAfterRemoval.target, '/music-pavilion');

  // Close room-1: clears minimized mark and flags closed path
  markRoomClosedPath('/music-pavilion/room-1');
  assert.equal(getMinimizedRoomPath(), null);
  assert.equal(isRoomClosedPath('/music-pavilion/room-1'), true);
  clearRoomClosedPath('/music-pavilion/room-1');
  assert.equal(isRoomClosedPath('/music-pavilion/room-1'), false);
});
