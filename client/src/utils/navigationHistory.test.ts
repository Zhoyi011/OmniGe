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
