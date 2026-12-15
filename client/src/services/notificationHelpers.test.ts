import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoomNotificationPayload,
  computeSafeNotificationId,
  mapCapacitorPermissionDisplay,
  parseNotificationNavigation,
  sanitizeNotificationPath,
} from './notificationHelpers.ts';

test('mapCapacitorPermissionDisplay normalizes Capacitor permission strings', () => {
  assert.equal(mapCapacitorPermissionDisplay('granted'), 'granted');
  assert.equal(mapCapacitorPermissionDisplay('denied'), 'denied');
  assert.equal(mapCapacitorPermissionDisplay('prompt'), 'default');
  assert.equal(mapCapacitorPermissionDisplay('prompt-with-rationale'), 'default');
  assert.equal(mapCapacitorPermissionDisplay(undefined), 'default');
});

test('buildRoomNotificationPayload formats group title and sender: content body', () => {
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
    { url: '/chat/room-9', openMailbox: true }
  );
  assert.deepEqual(
    parseNotificationNavigation({ url: 'https://evil.example', openMailbox: false }),
    { url: '/chat', openMailbox: false }
  );
  assert.equal(sanitizeNotificationPath('//evil.com'), '/chat');
});
