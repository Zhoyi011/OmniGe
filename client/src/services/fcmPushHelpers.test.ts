// client/src/services/fcmPushHelpers.test.ts
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPushNavigationTarget,
  createNotificationDeduplicator,
  extractPushDedupeKey,
  isAndroidCapacitorPlatform,
  normalizeFcmToken,
  sanitizeDeviceId,
  shouldSuppressForegroundSystemNotification,
} from './fcmPushHelpers.ts';

describe('isAndroidCapacitorPlatform', () => {
  test('returns true only on Capacitor native Android', () => {
    assert.equal(
      isAndroidCapacitorPlatform({ isNativePlatform: () => true, getPlatform: () => 'android' }),
      true
    );
    assert.equal(
      isAndroidCapacitorPlatform({ isNativePlatform: () => true, getPlatform: () => 'ios' }),
      false
    );
    assert.equal(
      isAndroidCapacitorPlatform({ isNativePlatform: () => false, getPlatform: () => 'web' }),
      false
    );
    assert.equal(isAndroidCapacitorPlatform(null, 'Mozilla/5.0 Android'), false);
    assert.equal(
      isAndroidCapacitorPlatform({ isNativePlatform: () => true }, 'Mozilla/5.0 Linux; Android 14'),
      true
    );
  });
});

describe('buildPushNavigationTarget', () => {
  test('maps group chat, DM, voice room, music pavilion, and mailbox targets safely', () => {
    assert.deepEqual(buildPushNavigationTarget({ roomId: 'r-123' }), {
      url: '/chat/r-123',
      openMailbox: false,
    });
    assert.deepEqual(
      buildPushNavigationTarget({ senderPersonaId: 'p-456', type: 'dm' }),
      {
        url: '/private-chat/p-456',
        openMailbox: false,
      }
    );
    assert.deepEqual(buildPushNavigationTarget({ voiceRoomId: 'vr-1' }), {
      url: '/voice-room/vr-1',
      openMailbox: false,
    });
    assert.deepEqual(buildPushNavigationTarget({ musicPavilionRoomId: 'mp-9' }), {
      url: '/music-pavilion/mp-9',
      openMailbox: false,
    });
    assert.deepEqual(
      buildPushNavigationTarget({ url: '/persona/p-1', openMailbox: '1' }),
      {
        url: '/persona/p-1?mailbox=1',
        openMailbox: true,
      }
    );
  });

  test('blocks unsafe external redirect urls', () => {
    assert.equal(buildPushNavigationTarget({ url: 'https://evil.example/phish' }).url, '/chat');
    assert.equal(buildPushNavigationTarget({ url: '//evil.example/x' }).url, '/chat');
    assert.equal(buildPushNavigationTarget({ url: 'javascript:alert(1)' }).url, '/chat');
  });
});

describe('deduplication and token hygiene', () => {
  test('extracts stable dedupe keys and suppresses duplicate pushes within TTL', () => {
    const key = extractPushDedupeKey({ data: { messageId: 'msg-99', tag: 'room-1' } });
    assert.equal(key, 'msg-99');

    const deduper = createNotificationDeduplicator(1000, 3);
    assert.equal(deduper.shouldProcess('msg-99', 100), true);
    assert.equal(deduper.shouldProcess('msg-99', 500), false);
    assert.equal(deduper.shouldProcess('msg-99', 1200), true);
  });

  test('normalizes tokens, device IDs, and foreground suppression accurately', () => {
    assert.equal(normalizeFcmToken('  abc123_token  '), 'abc123_token');
    assert.equal(normalizeFcmToken('bad token with spaces'), null);
    assert.equal(normalizeFcmToken(''), null);
    assert.equal(sanitizeDeviceId('and-123/abc!'), 'and-123abc');
    assert.equal(
      shouldSuppressForegroundSystemNotification({ visibilityState: 'visible', hidden: false }),
      true
    );
    assert.equal(
      shouldSuppressForegroundSystemNotification({ visibilityState: 'hidden', hidden: true }),
      false
    );
  });
});
