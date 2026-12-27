// client/src/services/fcmPushHelpers.test.ts
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDmPushRequestBody,
  buildFriendEventPushRequestBody,
  buildPersonaReviewPushRequestBody,
  buildPushNavigationTarget,
  buildRoomJoinPushRequestBody,
  buildRoomPushRequestBody,
  buildSystemNotificationPushRequestBody,
  chunkPushTargetUserIds,
  createNotificationDeduplicator,
  extractPushDedupeKey,
  extractPushFailureSummary,
  extractRoomPushTargetUserIds,
  isAndroidCapacitorPlatform,
  isEmailLikePushLabel,
  isRetryablePushTokenUploadError,
  isValidPushUuid,
  normalizeFcmToken,
  resolveFcmAppVersion,
  resolveSafeRoomPushSenderName,
  sanitizeDeviceId,
  sanitizePushSenderName,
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

  test('new FCM payload builders and navigation routes handle DM, friend, review, system, and group join flows', () => {
    const dm = buildDmPushRequestBody({
      targetUserId: targetA,
      senderPersonaId: personaId,
      senderName: '林晚',
      messageId: 'dm-1',
      content: '在吗？',
    });
    assert.equal(dm.type, 'dm');
    assert.equal(dm.url, `/private-chat/${personaId}`);
    assert.equal(dm.openMailbox, false);
    assert.equal(dm.body, '在吗？');

    const friendReq = buildFriendEventPushRequestBody({
      event: 'friend_request',
      targetUserId: targetA,
      senderPersonaId: personaId,
      targetPersonaId: targetB,
      senderName: '林晚',
      targetPersonaName: '白术',
      requestMessage: '交个朋友',
      friendshipId: 'fr-1',
    });
    assert.equal(friendReq.type, 'friend_request');
    assert.equal(friendReq.openMailbox, true);
    assert.equal(friendReq.url, '/chat?mailbox=1');
    assert.match(friendReq.body, /林晚.*白术.*交个朋友/);

    const review = buildPersonaReviewPushRequestBody({
      event: 'persona_appeal',
      targetUserId: targetA,
      personaId,
      personaName: '青梧',
      decision: 'approved',
      comment: '核验通过',
    });
    assert.equal(review.type, 'persona_appeal');
    assert.equal(review.title, '角色申诉已通过');
    assert.match(review.body, /青梧.*核验通过/);

    const sys = buildSystemNotificationPushRequestBody({
      targetUserIds: [targetA, targetB],
      title: '停机维护公告',
      content: '今晚 23:00 维护 10 分钟',
      tag: 'sys-maint',
    });
    assert.equal(sys.type, 'system');
    assert.equal(sys.openMailbox, true);
    assert.equal(sys.tag, 'sys-maint');

    const joinReq = buildRoomJoinPushRequestBody({
      event: 'room_join_request',
      targetUserIds: [targetA],
      roomId,
      roomName: '星海酒馆',
      applicantName: '小狐狸',
      isAi: true,
      applicationMessage: '想来共演',
    });
    assert.equal(joinReq.url, `/room/${roomId}/pending`);
    assert.match(joinReq.body, /AI 成员.*想来共演/);

    const joinRejected = buildRoomJoinPushRequestBody({
      event: 'room_join_rejected',
      targetUserIds: [targetA],
      roomId,
      roomName: '星海酒馆',
      applicantName: '小狐狸',
    });
    assert.equal(joinRejected.openMailbox, true);
    assert.equal(joinRejected.url, '/chat?mailbox=1');

    assert.deepEqual(
      buildPushNavigationTarget({ roomId, type: 'room_join_request' }),
      { url: `/room/${roomId}/pending`, openMailbox: false }
    );
    assert.deepEqual(
      buildPushNavigationTarget({ senderPersonaId: personaId, type: 'friend_accepted' }),
      { url: '/chat?mailbox=1', openMailbox: true }
    );
    assert.deepEqual(
      buildPushNavigationTarget({ roomId, type: 'room_join_rejected' }),
      { url: '/chat?mailbox=1', openMailbox: true }
    );
  });

  test('never leaks account username or email in room, pat, DM, friend, or room join push payloads', () => {
    assert.equal(isEmailLikePushLabel('member@example.com'), true);
    assert.equal(isEmailLikePushLabel('泉安'), false);

    assert.equal(
      sanitizePushSenderName('secret_account_name', '群成员', ['secret_account_name']),
      '群成员'
    );
    assert.equal(
      sanitizePushSenderName('SECRET_ACCOUNT_NAME', '群成员', ['secret_account_name']),
      '群成员'
    );
    assert.equal(sanitizePushSenderName('member@example.com', '群成员'), '群成员');
    assert.equal(
      sanitizePushSenderName('泉安', '群成员', ['secret_account_name']),
      '泉安'
    );

    assert.equal(
      resolveSafeRoomPushSenderName({
        personaDisplayName: '泉安',
        personaName: '泉安',
        blockedAccountNames: ['secret_account_name'],
      }),
      '泉安'
    );
    assert.equal(
      resolveSafeRoomPushSenderName({
        personaDisplayName: 'secret_account_name',
        personaName: 'member@example.com',
        blockedAccountNames: ['secret_account_name'],
      }),
      '群成员'
    );
    assert.equal(
      resolveSafeRoomPushSenderName({
        isAiReply: true,
        aiPersonaName: '小狐狸',
        blockedAccountNames: ['secret_account_name'],
      }),
      '小狐狸'
    );

    // 拍一拍完整句式不再前置 "senderName: "，避免重复或泄露账号名
    const patPayload = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      roomName: '测试群',
      senderName: 'secret_account_name',
      blockedAccountNames: ['secret_account_name'],
      content: '泉安 偷偷戳了戳 雨星 的脸颊',
      isPat: true,
    });
    assert.equal(patPayload.senderName, '群成员');
    assert.equal(patPayload.data.senderName, '群成员');
    assert.equal(patPayload.data.messageType, 'pat');
    assert.equal(patPayload.body, '泉安 偷偷戳了戳 雨星 的脸颊');
    assert.doesNotMatch(patPayload.body, /secret_account_name/);

    // 拍一拍内容为空回退 [拍了拍] 时使用安全发送者名称
    const fallbackPat = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: '泉安',
      content: '',
      isPat: true,
    });
    assert.equal(fallbackPat.body, '泉安 [拍了拍]');

    // 普通消息拦截匹配账号名的发送者
    const roomTextWithLeakedSender = buildRoomPushRequestBody({
      targetUserIds: [targetA],
      roomId,
      senderName: 'secret_account_name',
      blockedAccountNames: ['secret_account_name'],
      content: '大家晚上好',
    });
    assert.equal(roomTextWithLeakedSender.senderName, '群成员');
    assert.equal(roomTextWithLeakedSender.body, '群成员: 大家晚上好');

    // 私聊 / 好友 / 入群申请拒绝邮箱形式发送者
    const dmEmail = buildDmPushRequestBody({
      targetUserId: targetA,
      senderPersonaId: personaId,
      senderName: 'member@example.com',
      content: '你好',
    });
    assert.equal(dmEmail.senderName, '好友角色');
    assert.equal(dmEmail.title, '好友角色 发来私聊消息');

    const friendEmail = buildFriendEventPushRequestBody({
      event: 'friend_request',
      targetUserId: targetA,
      senderPersonaId: personaId,
      targetPersonaId: targetB,
      senderName: 'member@example.com',
      targetPersonaName: '白术',
    });
    assert.equal(friendEmail.senderName, '旅人');
    assert.match(friendEmail.body, /【旅人】申请添加【白术】为好友/);

    const joinEmail = buildRoomJoinPushRequestBody({
      event: 'room_join_request',
      targetUserIds: [targetA],
      roomId,
      roomName: '星海酒馆',
      applicantName: 'member@example.com',
    });
    assert.equal(joinEmail.senderName, '新角色');
    assert.match(joinEmail.body, /^新角色 申请加入群聊/);
  });
});
