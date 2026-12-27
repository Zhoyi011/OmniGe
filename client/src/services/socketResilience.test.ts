// client/src/services/socketResilience.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReconnectDelayMs,
  computeSupabaseReconnectAfterMs,
  evaluateRoomChannelAction,
  evaluateVoiceMicRecoveryAction,
  isCooldownElapsed,
  mergeMessagesChronologically,
  setBoundedMapEntry,
  shouldReconnectChannel,
  shouldRecoverRealtimeTransport,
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

test('computeSupabaseReconnectAfterMs returns stepped delays capped at 30s', () => {
  assert.equal(computeSupabaseReconnectAfterMs(0), 1000);
  assert.equal(computeSupabaseReconnectAfterMs(1), 1000);
  assert.equal(computeSupabaseReconnectAfterMs(2), 2000);
  assert.equal(computeSupabaseReconnectAfterMs(3), 4000);
  assert.equal(computeSupabaseReconnectAfterMs(4), 8000);
  assert.equal(computeSupabaseReconnectAfterMs(5), 15000);
  assert.equal(computeSupabaseReconnectAfterMs(6), 30000);
  assert.equal(computeSupabaseReconnectAfterMs(99), 30000);
});

test('shouldRecoverRealtimeTransport checks connectivity, online state, and active channels', () => {
  assert.equal(
    shouldRecoverRealtimeTransport({ isSocketConnected: false, hasActiveSubscriptions: true, isOnline: true }),
    true
  );
  assert.equal(
    shouldRecoverRealtimeTransport({ isSocketConnected: true, hasActiveSubscriptions: true, isOnline: true }),
    false
  );
  assert.equal(
    shouldRecoverRealtimeTransport({ isSocketConnected: false, hasActiveSubscriptions: false, isOnline: true }),
    false
  );
  assert.equal(
    shouldRecoverRealtimeTransport({ isSocketConnected: false, hasActiveSubscriptions: true, isOnline: false }),
    false
  );
});

test('evaluateVoiceMicRecoveryAction resolves Agora rejoin, publish, mute sync, and unpublish', () => {
  assert.equal(
    evaluateVoiceMicRecoveryAction({
      isOnSeat: true,
      seatMuted: false,
      voiceConfigured: false,
      isJoinedToChannel: false,
      isPublishingAudio: false,
    }),
    'noop'
  );
  assert.equal(
    evaluateVoiceMicRecoveryAction({
      isOnSeat: true,
      seatMuted: false,
      voiceConfigured: true,
      isJoinedToChannel: false,
      isPublishingAudio: false,
    }),
    'rejoin_and_sync'
  );
  assert.equal(
    evaluateVoiceMicRecoveryAction({
      isOnSeat: false,
      seatMuted: true,
      voiceConfigured: true,
      isJoinedToChannel: true,
      isPublishingAudio: true,
    }),
    'unpublish_and_mute'
  );
  assert.equal(
    evaluateVoiceMicRecoveryAction({
      isOnSeat: true,
      seatMuted: false,
      voiceConfigured: true,
      isJoinedToChannel: true,
      isPublishingAudio: false,
    }),
    'publish_and_sync_mute'
  );
  assert.equal(
    evaluateVoiceMicRecoveryAction({
      isOnSeat: true,
      seatMuted: true,
      voiceConfigured: true,
      isJoinedToChannel: true,
      isPublishingAudio: true,
    }),
    'sync_mute_only'
  );
});

test('mergeMessagesChronologically deduplicates, preserves order, and enforces maxLimit', () => {
  const prev = [
    { id: '1', createdAt: '2026-01-01T00:00:01.000Z', content: 'a' },
    { id: '2', createdAt: '2026-01-01T00:00:02.000Z', content: 'b' },
  ];
  const incoming = [
    { id: '2', createdAt: '2026-01-01T00:00:02.000Z', content: 'b-updated' },
    { id: '3', createdAt: '2026-01-01T00:00:03.000Z', content: 'c' },
    { id: '4', createdAt: '2026-01-01T00:00:04.000Z', content: 'd' },
  ];
  const merged = mergeMessagesChronologically(prev, incoming, 3);
  assert.deepEqual(
    merged.map((m) => [m.id, m.content]),
    [
      ['2', 'b-updated'],
      ['3', 'c'],
      ['4', 'd'],
    ]
  );
});
