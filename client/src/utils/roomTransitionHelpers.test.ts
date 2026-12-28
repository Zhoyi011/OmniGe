import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMediaRoomRoute,
  resolveRouteInitialMotion,
  resolveRouteExitMotion,
  buildMinimizedCardMotion,
} from './roomTransitionHelpers.ts';

test('isMediaRoomRoute matches music pavilion and voice room detail paths only', () => {
  assert.equal(isMediaRoomRoute('/music-pavilion/room-1'), true);
  assert.equal(isMediaRoomRoute('/voice-room/abc-2?from=lobby'), true);
  assert.equal(isMediaRoomRoute('/music-pavilion'), false);
  assert.equal(isMediaRoomRoute('/music-pavilion/'), false);
  assert.equal(isMediaRoomRoute('/voice-rooms'), false);
  assert.equal(isMediaRoomRoute('/chat/room-1'), false);
});

test('resolveRouteInitialMotion distinguishes expand, enter, and standard routes', () => {
  const expand = resolveRouteInitialMotion('/music-pavilion/r1', 'expand');
  assert.equal(expand.initial.scale < 0.96, true);
  assert.equal(expand.initial.y > 16, true);
  assert.equal(expand.duration, 0.24);

  const enter = resolveRouteInitialMotion('/voice-room/v1', 'enter');
  assert.equal(enter.initial.scale > expand.initial.scale, true);
  assert.equal(enter.initial.scale < 1, true);
  assert.equal(enter.duration, 0.22);

  const regular = resolveRouteInitialMotion('/voice-rooms', 'idle');
  assert.equal(regular.initial.scale, 1);
  assert.equal(regular.initial.y, 8);
  assert.equal(regular.duration, 0.18);
});

test('resolveRouteExitMotion shrinks toward floating card on minimize and settles on leave', () => {
  const minimizeExit = resolveRouteExitMotion({ intent: 'minimize', exitingIsRoom: true });
  assert.equal(minimizeExit.exit.scale < 0.95, true);
  assert.equal((minimizeExit.exit.x || 0) > 0, true);
  assert.equal(minimizeExit.exit.y > 14, true);

  const leaveExit = resolveRouteExitMotion({ intent: 'leave', exitingIsRoom: true });
  assert.equal(leaveExit.exit.scale, 0.97);
  assert.equal(leaveExit.exit.x, 0);

  const lobbyExit = resolveRouteExitMotion({ intent: 'enter', exitingIsRoom: false });
  assert.equal(lobbyExit.exit.scale, 1);
  assert.equal(lobbyExit.exit.y, -5);
});

test('buildMinimizedCardMotion returns GPU-only transform and opacity values', () => {
  const resting = buildMinimizedCardMotion(false);
  assert.equal(resting.initial.opacity, 0);
  assert.equal(resting.animate.opacity, 1);
  assert.equal(resting.animate.scale, 1);
  assert.equal(resting.exit.opacity, 0);

  const dragging = buildMinimizedCardMotion(true);
  assert.equal(dragging.animate.scale, 1.02);
});
