import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_IMPORTANCE_HIGH,
  CHAT_CHANNEL_ID,
  buildDirectMessageNotificationPayload,
  buildRoomNotificationPayload,
  computeSafeNotificationId,
  extractNormalizedAppPath,
  extractSenderIdentifiers,
  getDefaultNotificationBadgeUrl,
  getDefaultNotificationIconUrl,
  isGroupChatMessageSelf,
  isPageVisiblyBackground,
  isSelfAuthoredMessage,
  isViewingDirectConversation,
  isViewingRoomConversation,
  mapCapacitorPermissionDisplay,
  parseNotificationNavigation,
  resolveAppAssetUrl,
  sanitizeNotificationPath,
  shouldTriggerIncomingMessageAlert,
} from './notificationHelpers.ts';

test('mapCapacitorPermissionDisplay normalizes Capacitor permission strings', () => {
  assert.equal(mapCapacitorPermissionDisplay('granted'), 'granted');
  assert.equal(mapCapacitorPermissionDisplay('denied'), 'denied');
  assert.equal(mapCapacitorPermissionDisplay('prompt'), 'default');
  assert.equal(mapCapacitorPermissionDisplay('prompt-with-rationale'), 'default');
  assert.equal(mapCapacitorPermissionDisplay(undefined), 'default');
});

test('extractSenderIdentifiers handles nested, snake_case, and DM sender fields', () => {
  assert.deepEqual(
    extractSenderIdentifiers({
      _id: 'm-1',
      user_id: 'u-1',
      persona_id: 'p-1',
    }),
    {
      msgId: 'm-1',
      senderUserId: 'u-1',
      senderPersonaId: 'p-1',
      isAiReply: false,
    }
  );

  assert.deepEqual(
    extractSenderIdentifiers({
      id: 'dm-1',
      senderUserId: 'u-2',
      senderPersonaId: 'p-2',
      metadata: { isAiReply: true },
    }),
    {
      msgId: 'dm-1',
      senderUserId: 'u-2',
      senderPersonaId: 'p-2',
      isAiReply: true,
    }
  );
});

test('isSelfAuthoredMessage prevents self-sent false positives across self-mode, switched personas, and realtime races', () => {
  // 本人说模式：personaId 为空但 userId 匹配当前账号
  assert.equal(
    isSelfAuthoredMessage({
      rawMsg: { _id: 'm1', userId: { _id: 'user-a' }, personaId: { _id: '' } },
      currentUserId: 'user-a',
      activePersonaId: 'persona-1',
      myPersonaIds: ['persona-1', 'persona-2'],
    }),
    true
  );

  // 群内临时切换了名下另一张角色皮（与全局 currentPersona 不同）
  assert.equal(
    isSelfAuthoredMessage({
      rawMsg: { _id: 'm2', user_id: '', persona_id: 'persona-2' },
      currentUserId: 'user-a',
      activePersonaId: 'persona-1',
      myPersonaIds: ['persona-1', 'persona-2'],
    }),
    true
  );

  // 实时消息抢在身份完整水合前到达，但本地已登记 selfSentMessageIds
  assert.equal(
    isSelfAuthoredMessage({
      rawMsg: { _id: 'm3' },
      currentUserId: null,
      activePersonaId: null,
      selfSentMessageIds: new Set(['m3']),
    }),
    true
  );

  // 他人真实发来的新消息：不应判为 self
  assert.equal(
    isSelfAuthoredMessage({
      rawMsg: { _id: 'm4', userId: { _id: 'user-b' }, personaId: { _id: 'persona-99' } },
      currentUserId: 'user-a',
      activePersonaId: 'persona-1',
      myPersonaIds: ['persona-1', 'persona-2'],
    }),
    false
  );

  // 其他房间/他人在后台触发的 AI 回复不因 user_id 字段被误判为人类自发（除非来自本端刚刚触发的 fromSelfEvent）
  assert.equal(
    isSelfAuthoredMessage({
      rawMsg: { _id: 'm5', user_id: 'user-a', metadata: { isAiReply: true } },
      currentUserId: 'user-a',
      fromSelfEvent: false,
    }),
    false
  );
  assert.equal(
    isSelfAuthoredMessage({
      rawMsg: { _id: 'm5', user_id: 'user-a', metadata: { isAiReply: true } },
      currentUserId: 'user-a',
      fromSelfEvent: true,
    }),
    true
  );
});

test('isPageVisiblyBackground ignores input blur / focus loss when document is still visible', () => {
  assert.equal(isPageVisiblyBackground({ hidden: false, visibilityState: 'visible' }), false);
  assert.equal(isPageVisiblyBackground({ hidden: true, visibilityState: 'hidden' }), true);
  assert.equal(isPageVisiblyBackground({ hidden: false, visibilityState: 'hidden' }), true);
  assert.equal(isPageVisiblyBackground(undefined), false);
});

test('shouldTriggerIncomingMessageAlert only fires for unseen non-self messages when backgrounded or in another chat', () => {
  // 自己发的消息：无论前后台都绝不响
  assert.equal(
    shouldTriggerIncomingMessageAlert({
      isNewMessageId: true,
      isSelf: true,
      isViewingConversation: false,
      isPageBackground: true,
    }),
    false
  );
  // 正在当前会话且前台可见：不弹通知/不响
  assert.equal(
    shouldTriggerIncomingMessageAlert({
      isNewMessageId: true,
      isSelf: false,
      isViewingConversation: true,
      isPageBackground: false,
    }),
    false
  );
  // 后台收到他人消息：触发
  assert.equal(
    shouldTriggerIncomingMessageAlert({
      isNewMessageId: true,
      isSelf: false,
      isViewingConversation: true,
      isPageBackground: true,
    }),
    true
  );
  // 在别的房间时收到他人新消息：触发
  assert.equal(
    shouldTriggerIncomingMessageAlert({
      isNewMessageId: true,
      isSelf: false,
      isViewingConversation: false,
      isPageBackground: false,
    }),
    true
  );
  // 重复消息 ID：不触发
  assert.equal(
    shouldTriggerIncomingMessageAlert({
      isNewMessageId: false,
      isSelf: false,
      isViewingConversation: false,
      isPageBackground: true,
    }),
    false
  );
});

test('buildRoomNotificationPayload & buildDirectMessageNotificationPayload format payloads safely', () => {
  const payload = buildRoomNotificationPayload({
    roomId: 'room-101',
    roomName: '我們的休息室',
    senderName: '溫迪',
    content: '太盡責了',
    messageId: 'msg-9',
  });
  assert.equal(payload.title, '我們的休息室');
  assert.equal(payload.body, '溫迪: 太盡責了');
  assert.equal(payload.url, '/chat/room-101');
  assert.equal(payload.group, 'room-room-101');
  assert.ok(payload.id >= 1 && payload.id <= 0x7fffffff);

  const fallback = buildRoomNotificationPayload({ roomId: 'r2' });
  assert.equal(fallback.title, '万物阁群聊');
  assert.equal(fallback.body, '旅人: 发来了一条新消息');

  const literalNull = buildRoomNotificationPayload({
    roomId: 'r3',
    roomName: 'null',
    senderName: 'undefined',
    content: 'null',
    avatar: 'null',
  });
  assert.equal(literalNull.title, '万物阁群聊');
  assert.equal(literalNull.body, '旅人: 发来了一条新消息');
  assert.equal(literalNull.icon, '/icons/icon-192.png');

  const dmPayload = buildDirectMessageNotificationPayload({
    senderPersonaId: 'p-88',
    senderName: '钟离',
    content: '今晚喝茶吗',
    messageId: 'dm-1',
  });
  assert.equal(dmPayload.title, '钟离（私聊）');
  assert.equal(dmPayload.body, '今晚喝茶吗');
  assert.equal(dmPayload.url, '/private-chat/p-88');
  assert.equal(dmPayload.group, 'dm-p-88');
  assert.equal(payload.icon, '/icons/icon-192.png');
  assert.equal(dmPayload.icon, '/icons/icon-192.png');
  assert.equal(payload.badge, '/icons/badge-96x96.png');
  assert.equal(dmPayload.badge, '/icons/badge-96x96.png');
  assert.ok(dmPayload.id >= 1 && dmPayload.id <= 0x7fffffff);
});

test('getDefaultNotificationIconUrl & getDefaultNotificationBadgeUrl respect Vite BASE_URL for root and subpath deployments', () => {
  assert.equal(getDefaultNotificationIconUrl('/'), '/icons/icon-192.png');
  assert.equal(getDefaultNotificationIconUrl('/omnige'), '/omnige/icons/icon-192.png');
  assert.equal(getDefaultNotificationIconUrl('/omnige/'), '/omnige/icons/icon-192.png');
  assert.equal(getDefaultNotificationIconUrl('./'), './icons/icon-192.png');
  assert.equal(getDefaultNotificationBadgeUrl('/'), '/icons/badge-96x96.png');
  assert.equal(getDefaultNotificationBadgeUrl('/omnige'), '/omnige/icons/badge-96x96.png');
  assert.equal(getDefaultNotificationBadgeUrl('/omnige/'), '/omnige/icons/badge-96x96.png');
  assert.equal(getDefaultNotificationBadgeUrl('./'), './icons/badge-96x96.png');
  assert.equal(resolveAppAssetUrl('/icons/icon-192.png', '/app/'), '/app/icons/icon-192.png');
});

test('computeSafeNotificationId always yields positive 31-bit Android notification IDs', () => {
  for (const seed of ['a', 'msg-12345', 'notif-999999999999', '']) {
    const id = computeSafeNotificationId(seed);
    assert.ok(Number.isInteger(id) && id >= 1 && id <= 0x7fffffff);
  }
});

test('parseNotificationNavigation extracts safe internal route and mailbox flag', () => {
  assert.deepEqual(
    parseNotificationNavigation({ url: '/chat/abc', openMailbox: false }),
    { url: '/chat/abc', openMailbox: false }
  );
  assert.deepEqual(
    parseNotificationNavigation({ roomId: 'room-9', openMailbox: true }),
    { url: '/chat/room-9?mailbox=1', openMailbox: true }
  );
  assert.deepEqual(
    parseNotificationNavigation({ url: 'https://evil.example', openMailbox: false }),
    { url: '/chat', openMailbox: false }
  );
  assert.equal(sanitizeNotificationPath('//evil.com'), '/chat');
});

test('Android notification channel uses v2 ID and valid IMPORTANCE_HIGH (4)', () => {
  assert.equal(CHAT_CHANNEL_ID, 'omnige_chat_channel_v2');
  assert.equal(ANDROID_IMPORTANCE_HIGH, 4);
});

test('extractNormalizedAppPath & conversation matchers allow foreground alerts on other pages', () => {
  // 账号 B 停留在首页、动态、设置或大厅列表，收到群聊 A 或私聊消息时必须判为未在当前会话
  for (const loc of [
    { pathname: '/home' },
    { pathname: '/feed' },
    { pathname: '/settings/' },
    { pathname: '/chat/' },
    { pathname: '/chat/room-other' },
    { hash: '#/settings?tab=preferences' },
  ]) {
    assert.equal(isViewingRoomConversation(loc, 'room-target'), false);
    assert.equal(isViewingDirectConversation(loc, 'persona-A'), false);
  }

  // 停留在当前房间或私聊页（含末尾斜杠或 Hash 路由）时识别为正在查看
  assert.equal(isViewingRoomConversation({ pathname: '/chat/room-target/' }, 'room-target'), true);
  assert.equal(isViewingRoomConversation({ hash: '#/chat/room-target?from=notif' }, 'room-target'), true);
  assert.equal(isViewingDirectConversation({ pathname: '/private-chat/persona-A' }, 'persona-A'), true);
  assert.equal(extractNormalizedAppPath({ pathname: '/' }), '/');
});

test('isGroupChatMessageSelf resolves account-wide owned personas and self-mode immediately without waiting for selectedPersona', () => {
  // 进群首帧 selectedPersona 尚未选出时，只要命中名下角色集合即可秒判为己方消息
  assert.equal(
    isGroupChatMessageSelf({
      rawMsg: { _id: 'm1', personaId: { _id: 'persona-2' }, userId: { _id: 'user-other-cached-empty' } },
      currentUserId: 'user-a',
      selectedPersonaId: null,
      myPersonaIds: ['persona-1', 'persona-2'],
    }),
    true
  );

  // 同账号曾切换多角色发言时，名下所有角色依然判定靠右
  assert.equal(
    isGroupChatMessageSelf({
      rawMsg: { _id: 'm2', personaId: { _id: 'persona-1' }, userId: { _id: 'user-a' } },
      currentUserId: 'user-a',
      selectedPersonaId: 'persona-2',
      myPersonaIds: ['persona-1', 'persona-2'],
    }),
    true
  );

  // 本人模式发言（无角色）通过 currentUserId 秒判靠右
  assert.equal(
    isGroupChatMessageSelf({
      rawMsg: { _id: 'm3', personaId: { _id: '' }, userId: { _id: 'user-a' }, speakMode: 'self' },
      currentUserId: 'user-a',
      selectedPersonaId: 'persona-2',
      myPersonaIds: ['persona-1', 'persona-2'],
    }),
    true
  );

  // AI 回复即使带 user_id 也不判为己方气泡
  assert.equal(
    isGroupChatMessageSelf({
      rawMsg: { _id: 'm4', userId: { _id: 'user-a' }, personaId: { _id: 'ai-1' }, metadata: { isAiReply: true } },
      currentUserId: 'user-a',
      selectedPersonaId: 'persona-1',
      myPersonaIds: ['persona-1'],
    }),
    false
  );

  // 他人消息
  assert.equal(
    isGroupChatMessageSelf({
      rawMsg: { _id: 'm5', userId: { _id: 'user-b' }, personaId: { _id: 'persona-9' } },
      currentUserId: 'user-a',
      selectedPersonaId: 'persona-1',
      myPersonaIds: ['persona-1'],
    }),
    false
  );
});

test('buildRoomNotificationPayload avoids duplicate sender prefix for pat messages and rejects email-like senders', () => {
  const patPayload = buildRoomNotificationPayload({
    roomId: 'room-pat',
    roomName: '测试群',
    senderName: '泉安',
    content: '泉安 偷偷戳了戳 雨星 的脸颊',
    isPat: true,
    messageId: 'pat-1',
  });
  assert.equal(patPayload.body, '泉安 偷偷戳了戳 雨星 的脸颊');

  const patPlaceholder = buildRoomNotificationPayload({
    roomId: 'room-pat',
    roomName: '测试群',
    senderName: '泉安',
    content: '[拍了拍]',
    isPat: true,
    messageId: 'pat-2',
  });
  assert.equal(patPlaceholder.body, '泉安 [拍了拍]');

  const roomEmail = buildRoomNotificationPayload({
    roomId: 'room-email',
    roomName: '测试群',
    senderName: 'member@example.com',
    content: '晚上好',
  });
  assert.equal(roomEmail.body, '旅人: 晚上好');

  const dmEmail = buildDirectMessageNotificationPayload({
    senderPersonaId: 'p-1',
    senderName: 'member@example.com',
    content: '在吗',
  });
  assert.equal(dmEmail.title, '好友（私聊）');
});
