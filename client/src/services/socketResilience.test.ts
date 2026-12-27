// client/src/services/socketResilience.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReconnectDelayMs,
  evaluateRoomChannelAction,
  isCooldownElapsed,
  setBoundedMapEntry,
  shouldReconnectChannel,
  shouldThrottleResync,
} from './socketResilience.ts';

test('computeReconnectDelayMs applies exponential backoff capped at maxDelayMs with jitter', () => {
  assert.equal(computeReconnectDelayMs(0, { jitterRatio: 0 }), 1000);
  assert.equal(computeReconnectDelayMs(1, { jitterRatio: 0 }), 2000);
  assert.equal(computeReconnectDelayMs(3, { jitterRatio: 0 }), 8000);
  assert.equal(computeReconnectDelayMs(10, { jitterRatio: 0, maxDelayMs: 30000 }), 30000);

  // Jitter boundaries (-20% .. +20%)
  assert.equal(computeReconnectDelayMs(1, { jitterRatio: 0.2, randomValue: 0 }), 1600);
  assert.equal(computeReconnectDelayMs(1, { jitterRatio: 0.2, randomValue: 1 }), 2400);
  assert.equal(computeReconnectDelayMs(-5, { jitterRatio: 0 }), 1000);
});

test('shouldReconnectChannel only flags error, timeout, and closed statuses', () => {
  assert.equal(shouldReconnectChannel('CHANNEL_ERROR'), true);
  assert.equal(shouldReconnectChannel('TIMED_OUT'), true);
  assert.equal(shouldReconnectChannel('CLOSED'), true);
  assert.equal(shouldReconnectChannel('SUBSCRIBED'), false);
  assert.equal(shouldReconnectChannel(null), false);
  assert.equal(shouldReconnectChannel(undefined), false);
});

test('evaluateRoomChannelAction distinguishes join, rejoin, retrack, and noop', () => {
  assert.equal(
    evaluateRoomChannelAction({ hasChannel: false, channelState: null, prevPersonaId: 'a', nextPersonaId: 'a' }),
    'join'
  );
  assert.equal(
    evaluateRoomChannelAction({ hasChannel: true, channelState: 'closed', prevPersonaId: 'a', nextPersonaId: 'a' }),
    'rejoin'
  );
  assert.equal(
    evaluateRoomChannelAction({ hasChannel: true, channelState: 'errored', prevPersonaId: 'a', nextPersonaId: 'a' }),
    'rejoin'
  );
  assert.equal(
    evaluateRoomChannelAction({ hasChannel: true, channelState: 'joined', prevPersonaId: 'a', nextPersonaId: 'b' }),
    'retrack'
  );
  assert.equal(
    evaluateRoomChannelAction({ hasChannel: true, channelState: 'joined', prevPersonaId: 'a', nextPersonaId: 'a' }),
    'noop'
  );
});

test('setBoundedMapEntry evicts oldest key and refreshes recency on update', () => {
  const map = new Map<string, number>();
  setBoundedMapEntry(map, 'a', 1, 2);
  setBoundedMapEntry(map, 'b', 2, 2);
  // Refresh 'a' so 'b' becomes oldest
  setBoundedMapEntry(map, 'a', 10, 2);
  setBoundedMapEntry(map, 'c', 3, 2);

  assert.equal(map.size, 2);
  assert.equal(map.has('b'), false);
  assert.equal(map.get('a'), 10);
  assert.equal(map.get('c'), 3);
});

test('isCooldownElapsed and shouldThrottleResync prevent recovery storms', () => {
  assert.equal(isCooldownElapsed(0, 1000, 3000), true);
  assert.equal(isCooldownElapsed(1000, 2500, 3000), false);
  assert.equal(isCooldownElapsed(1000, 4000, 3000), true);

  assert.equal(shouldThrottleResync(0, 500, 2500), false);
  assert.equal(shouldThrottleResync(1000, 2000, 2500), true);
  assert.equal(shouldThrottleResync(1000, 3500, 2500), false);
});
