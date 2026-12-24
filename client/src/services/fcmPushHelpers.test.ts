// client/src/services/fcmPushHelpers.test.ts
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPushNavigationTarget,
  buildRoomPushRequestBody,
  chunkPushTargetUserIds,
  createNotificationDeduplicator,
  extractPushDedupeKey,
  extractPushFailureSummary,
  extractRoomPushTargetUserIds,
  isAndroidCapacitorPlatform,
  isRetryablePushTokenUploadError,
  isValidPushUuid,
  normalizeFcmToken,
  resolveFcmAppVersion,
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

describe('group chat FCM push helpers', () => {
  const senderId = '11111111-1111-4111-8111-111111111111';
  const targetA = '22222222-2222-4222-8222-222222222222';
  const targetB = '33333333-3333-4333-8333-333333333333';
  const roomId = '44444444-4444-4444-8444-444444444444';
  const personaId = '55555555-5555-4555-8555-555555555555';

  test('extractRoomPushTargetUserIds excludes sender, deduplicates personas, and filters non-active rows', () => {
    assert.equal(isValidPushUuid(senderId), true);
    assert.equal(isValidPushUuid('not-a-uuid'), false);

    const targets = extractRoomPushTargetUserIds(
      [
        { user_id: senderId.toUpperCase(), status: 'active' },
        { user_id: targetA, status: 'active' },
        { user_id: targetA, status: 'active' },
        { user_id: targetB },
        { user_id: '66666666-6666-4666-8666-666666666666', status: 'left' },
        { user_id: 'bad-id', status: 'active' },
      ],
      senderId
    );
    assert.deepEqual(targets, [targetA, targetB]);
  });

  test('chunkPushTargetUserIds splits targets into max-20 batches for Edge Function limits', () => {
    const ids = Array.from({ length: 45 }, (_, idx) => {
      const suffix = String(idx + 1).padStart(12, '0');
      return `aaaaaaaa-aaaa-4aaa-8aaa-${suffix}`;
    });
    const batches = chunkPushTargetUserIds(ids);
    assert.deepEqual(
      batches.map((b) => b.length),
      [20, 20, 5]
    );
    assert.deepEqual(chunkPushTargetUserIds([]), []);
  });

  test('buildRoomPushRequestBody formats text, audio, emoji, image, action, and truncates body cleanly', () => {
    const textPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      roomName: '星海酒馆',
      messageId: 'msg-1',
      senderPersonaId: personaId,
      senderName: '白术',
      content: '今晚一起看流星吗？',
    });
    assert.deepEqual(textPayload, {
      targetUserIds: [targetA],
      title: '星海酒馆',
      body: '白术: 今晚一起看流星吗？',
      roomId,
      senderName: '白术',
      messageId: 'msg-1',
      senderPersonaId: personaId,
      type: 'chat',
      url: `/chat/${roomId}`,
      tag: `room-${roomId}`,
      data: {
        messageType: 'text',
        senderName: '白术',
      },
    });

    const audioPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: '白术',
      isAudio: true,
      audioDuration: 12.6,
    });
    assert.equal(audioPayload.body, '白术: [语音消息 13″]');

    const emojiPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: '白术',
      isEmoji: true,
    });
    assert.equal(emojiPayload.body, '白术: [表情包]');

    const imgPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: '白术',
      messageType: 'image',
      content: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg',
    });
    assert.equal(imgPayload.body, '白术: [图片]');

    const missingSenderPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: 'null',
      content: '你好世界',
    });
    assert.equal(missingSenderPayload.senderName, '群成员');
    assert.equal(missingSenderPayload.data.senderName, '群成员');
    assert.equal(missingSenderPayload.body, '群成员: 你好世界');

    const undefinedSenderPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: undefined,
      content: '上线了吗',
    });
    assert.equal(undefinedSenderPayload.senderName, '群成员');
    assert.equal(undefinedSenderPayload.body, '群成员: 上线了吗');

    const longPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: '白术',
      content: '字'.repeat(500),
    });
    assert.equal(longPayload.body.length, 400);
  });

  test('resolveFcmAppVersion, isRetryablePushTokenUploadError, and extractPushFailureSummary behave accurately', () => {
    assert.equal(resolveFcmAppVersion('', 'v1.1.3'), '1.1.3');
    assert.equal(resolveFcmAppVersion('v2.0.1', '1.1.3'), '2.0.1');
    assert.equal(resolveFcmAppVersion('  ', '  '), '1.0.0');

    assert.equal(isRetryablePushTokenUploadError({ code: '42501', message: 'Authentication required' }), true);
    assert.equal(isRetryablePushTokenUploadError({ status: 503, message: 'Service Unavailable' }), true);
    assert.equal(isRetryablePushTokenUploadError({ message: 'Failed to fetch' }), true);
    assert.equal(isRetryablePushTokenUploadError({ code: '22023', message: 'Invalid push token' }), false);

    assert.equal(
      extractPushFailureSummary({
        sent: 0,
        failed: 2,
        errorSummary: {
          totalFailed: 2,
          countsByCode: { SENDER_ID_MISMATCH: 2 },
          sample: 'HTTP 403 [SENDER_ID_MISMATCH] SenderId mismatch',
        },
      }),
      'SENDER_ID_MISMATCH:2 | HTTP 403 [SENDER_ID_MISMATCH] SenderId mismatch'
    );
    assert.equal(extractPushFailureSummary({ sent: 1, failed: 0 }), null);
  });
});


