// client/src/components/chat/chatHomeHelpers.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBubbleTime,
  formatDividerTime,
  getFrameNameFromUrl,
  getMessageTimestampMs,
  isGiftMessage,
  isMusicMessage,
  isRedPacketMessage,
  shouldShowTimeDivider,
} from './chatHomeHelpers.ts';

test('getFrameNameFromUrl normalizes strings, URLs, and frame objects', () => {
  assert.equal(getFrameNameFromUrl(null), null);
  assert.equal(getFrameNameFromUrl('Sakura'), 'sakura');
  assert.equal(
    getFrameNameFromUrl('https://res.cloudinary.com/demo/image/upload/frame.png'),
    'https://res.cloudinary.com/demo/image/upload/frame.png'
  );
  assert.equal(getFrameNameFromUrl({ image: '/frames/cat.png' }), '/frames/cat.png');
  assert.equal(getFrameNameFromUrl({ name: 'Demon' }), 'demon');
  assert.equal(getFrameNameFromUrl({}), null);
});

test('message type detectors identify music, gift, and red packet payloads safely', () => {
  assert.equal(isMusicMessage(JSON.stringify({ type: 'music', title: 'Song' })), true);
  assert.equal(isMusicMessage(`  ${JSON.stringify({ type: 'music', title: 'Song' })}`), true);
  assert.equal(isMusicMessage('plain text'), false);
  assert.equal(isMusicMessage('{not valid json "type":"music"}'), false);
  assert.equal(isGiftMessage(JSON.stringify({ type: 'gift' })), true);
  assert.equal(isGiftMessage(JSON.stringify({ type: 'music' })), false);
  assert.equal(isRedPacketMessage(JSON.stringify({ type: 'redpacket' })), true);
  assert.equal(isRedPacketMessage(JSON.stringify({ type: 'random' })), true);
  assert.equal(isRedPacketMessage(JSON.stringify({ type: 'fixed' })), true);
  assert.equal(isRedPacketMessage(JSON.stringify({ type: 'personal' })), true);
  assert.equal(isRedPacketMessage(''), false);
});

test('getMessageTimestampMs and formatBubbleTime handle valid and invalid dates safely', () => {
  const sample = new Date(2026, 11, 27, 8, 5, 0);
  assert.equal(getMessageTimestampMs(''), 0);
  assert.equal(getMessageTimestampMs('invalid-date'), 0);
  assert.equal(getMessageTimestampMs(sample.toISOString()), sample.getTime());
  assert.equal(formatBubbleTime(sample.toISOString()), '08:05');
  assert.equal(formatBubbleTime(''), '');
});

test('shouldShowTimeDivider triggers on first message or gap over 30 minutes', () => {
  assert.equal(shouldShowTimeDivider(null, { createdAt: '2026-12-23T08:00:00.000Z' }), true);
  assert.equal(
    shouldShowTimeDivider(
      { createdAt: '2026-12-23T08:00:00.000Z' },
      { createdAt: '2026-12-23T08:30:00.000Z' }
    ),
    false
  );
  assert.equal(
    shouldShowTimeDivider(
      { createdAt: '2026-12-23T08:00:00.000Z' },
      { createdAt: '2026-12-23T08:31:00.000Z' }
    ),
    true
  );
});

test('formatDividerTime formats today, yesterday, and older dates accurately', () => {
  const now = new Date(2026, 11, 23, 14, 5);
  assert.equal(formatDividerTime(new Date(2026, 11, 23, 9, 7), now), '今天 09:07');
  assert.equal(formatDividerTime(new Date(2026, 11, 22, 23, 59), now), '昨天 23:59');
  assert.equal(formatDividerTime(new Date(2026, 11, 20, 8, 3), now), '2026/12/20 08:03');
});
