// client/src/utils/messageVirtualizer.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ESTIMATED_ROW_HEIGHT,
  batchReconcileIncomingMessages,
  buildMessageHeightMetrics,
  computeCenteredScrollTop,
  computeHeightDeltaAboveIndex,
  computeVirtualWindow,
  estimateMessageRowHeight,
  findIndexAtOffset,
  setCachedHeight,
  trimMessagesForMemory,
  type VirtualizableMessageLike,
} from './messageVirtualizer.ts';

function makeMsg(id: string, overrides?: Partial<VirtualizableMessageLike>): VirtualizableMessageLike {
  return {
    _id: id,
    content: '你好，这是一条普通聊天消息',
    createdAt: '2026-12-27T08:00:00.000Z',
    ...overrides,
  };
}

test('estimateMessageRowHeight differentiates recalled, system, image, emoji, rich cards, and long text', () => {
  const recalled = estimateMessageRowHeight(makeMsg('1', { isRecalled: true }));
  const sys = estimateMessageRowHeight(makeMsg('2', { type: 'system' }));
  const image = estimateMessageRowHeight(makeMsg('3', { type: 'image' }));
  const emoji = estimateMessageRowHeight(makeMsg('4', { isEmoji: true, emojiUrl: 'https://a/b.gif' }));
  const gift = estimateMessageRowHeight(
    makeMsg('5', { content: JSON.stringify({ type: 'gift', itemName: 'star' }) })
  );
  const longText = estimateMessageRowHeight(
    makeMsg('6', { content: '第一行\n第二行\n第三行\n第四行\n第五行\n' + '字'.repeat(180) })
  );
  const withExtras = estimateMessageRowHeight(makeMsg('7', { replyTo: { _id: '0' } }), {
    hasTimeDivider: true,
    hasUnreadDivider: true,
  });

  assert.ok(recalled < 50);
  assert.ok(sys < 60);
  assert.ok(image > 200);
  assert.ok(emoji > 120);
  assert.ok(gift > 100);
  assert.ok(longText > DEFAULT_ESTIMATED_ROW_HEIGHT * 2);
  assert.ok(withExtras > estimateMessageRowHeight(makeMsg('7')) + 120);
});

test('setCachedHeight updates entries and evicts oldest entries when exceeding maxEntries', () => {
  const cache = new Map<string, number>();
  assert.equal(setCachedHeight(cache, 'm1', 100, 3), true);
  assert.equal(setCachedHeight(cache, 'm2', 120, 3), true);
  assert.equal(setCachedHeight(cache, 'm3', 140, 3), true);
  // Refresh m1 as most recently used before adding m4 -> m2 should be evicted
  assert.equal(setCachedHeight(cache, 'm1', 100.4, 3), false);
  assert.equal(setCachedHeight(cache, 'm4', 160, 3), true);
  assert.equal(cache.size, 3);
  assert.equal(cache.has('m2'), false);
  assert.equal(cache.has('m1'), true);
  assert.equal(cache.has('m4'), true);
});

test('buildMessageHeightMetrics and findIndexAtOffset map offsets accurately with cached heights', () => {
  const msgs = [makeMsg('a'), makeMsg('b'), makeMsg('c'), makeMsg('d')];
  const cache = new Map<string, number>([
    ['a', 50],
    ['b', 150],
    ['c', 100],
    ['d', 200],
  ]);
  const { heights, offsets, totalHeight } = buildMessageHeightMetrics(msgs, cache, { gapPx: 10 });
  assert.deepEqual(heights, [60, 160, 110, 200]);
  assert.deepEqual(offsets, [0, 60, 220, 330, 530]);
  assert.equal(totalHeight, 530);

  assert.equal(findIndexAtOffset(offsets, 0), 0);
  assert.equal(findIndexAtOffset(offsets, 59), 0);
  assert.equal(findIndexAtOffset(offsets, 60), 1);
  assert.equal(findIndexAtOffset(offsets, 219), 1);
  assert.equal(findIndexAtOffset(offsets, 220), 2);
  assert.equal(findIndexAtOffset(offsets, 999), 3);
});

test('computeVirtualWindow bypasses virtualization for small lists and windows large lists accurately', () => {
  const smallMsgs = Array.from({ length: 20 }, (_, i) => makeMsg(`s-${i}`));
  const smallMetrics = buildMessageHeightMetrics(smallMsgs, new Map());
  const smallWin = computeVirtualWindow({
    count: smallMsgs.length,
    offsets: smallMetrics.offsets,
    totalHeight: smallMetrics.totalHeight,
    scrollTop: 200,
    viewportHeight: 600,
    threshold: 45,
  });
  assert.equal(smallWin.isVirtualized, false);
  assert.equal(smallWin.startIndex, 0);
  assert.equal(smallWin.endIndex, 19);
  assert.equal(smallWin.topSpacerHeight, 0);
  assert.equal(smallWin.bottomSpacerHeight, 0);

  const largeMsgs = Array.from({ length: 1000 }, (_, i) => makeMsg(`l-${i}`));
  const cache = new Map<string, number>();
  largeMsgs.forEach((m) => cache.set(m._id, 100));
  const largeMetrics = buildMessageHeightMetrics(largeMsgs, cache);
  const win = computeVirtualWindow({
    count: largeMsgs.length,
    offsets: largeMetrics.offsets,
    totalHeight: largeMetrics.totalHeight,
    scrollTop: 50000,
    viewportHeight: 600,
    threshold: 45,
    overscanPx: 300,
  });
  assert.equal(win.isVirtualized, true);
  assert.equal(win.startIndex, 497);
  assert.equal(win.endIndex, 509);
  assert.equal(win.topSpacerHeight, 49700);
  assert.equal(win.bottomSpacerHeight, 100000 - 51000);
  assert.equal(
    win.topSpacerHeight + (largeMetrics.offsets[win.endIndex + 1] - largeMetrics.offsets[win.startIndex]) + win.bottomSpacerHeight,
    largeMetrics.totalHeight
  );
});

test('computeVirtualWindow expands to include forcedIncludeIndex and computes centered scrollTop', () => {
  const msgs = Array.from({ length: 200 }, (_, i) => makeMsg(`m-${i}`));
  const cache = new Map<string, number>();
  msgs.forEach((m) => cache.set(m._id, 100));
  const metrics = buildMessageHeightMetrics(msgs, cache);

  const win = computeVirtualWindow({
    count: msgs.length,
    offsets: metrics.offsets,
    totalHeight: metrics.totalHeight,
    scrollTop: 18000,
    viewportHeight: 600,
    overscanPx: 200,
    forcedIncludeIndex: 10,
  });
  assert.ok(win.startIndex <= 10);
  assert.ok(win.endIndex >= 188);

  const centered = computeCenteredScrollTop(metrics.offsets, metrics.heights, 50, 600);
  // row 50 top=5000, height=100 => centered = 5000 - (600-100)/2 = 4750
  assert.equal(centered, 4750);
  assert.equal(computeCenteredScrollTop(metrics.offsets, metrics.heights, 0, 600), 0);
  assert.equal(computeCenteredScrollTop(metrics.offsets, metrics.heights, 199, 600), 19400);
});

test('trimMessagesForMemory only trims when pinned at bottom and above maxMessages', () => {
  const msgs = Array.from({ length: 520 }, (_, i) => ({
    _id: `m-${i}`,
    createdAt: `2026-12-27T08:${String(i % 60).padStart(2, '0')}:00.000Z`,
  }));

  const readingHistory = trimMessagesForMemory(msgs, { isAtBottom: false, maxMessages: 500, targetCount: 400 });
  assert.equal(readingHistory.trimmed, false);
  assert.equal(readingHistory.messages.length, 520);

  const atBottom = trimMessagesForMemory(msgs, { isAtBottom: true, maxMessages: 500, targetCount: 400 });
  assert.equal(atBottom.trimmed, true);
  assert.equal(atBottom.droppedCount, 120);
  assert.equal(atBottom.messages.length, 400);
  assert.equal(atBottom.messages[0]._id, 'm-120');
  assert.equal(atBottom.newOldestDate, msgs[120].createdAt);

  const small = trimMessagesForMemory(msgs.slice(0, 100), { isAtBottom: true, maxMessages: 500, targetCount: 400 });
  assert.equal(small.trimmed, false);
});

test('batchReconcileIncomingMessages deduplicates and merges optimistic messages in one pass', () => {
  const prev = [
    { _id: '1', clientMsgId: 'c1', text: 'hi' },
    { _id: 'temp:2', clientMsgId: 'c2', text: 'optimistic' },
  ];
  const incoming = [
    { _id: '1', clientMsgId: 'c1', text: 'hi' },
    { _id: '2', clientMsgId: 'c2', text: 'confirmed' },
    { _id: '3', clientMsgId: 'c3', text: 'burst-1' },
    { _id: '3', clientMsgId: 'c3', text: 'burst-1-dup' },
    { _id: '4', clientMsgId: 'c4', text: 'burst-2' },
  ];
  const merged = batchReconcileIncomingMessages(prev, incoming, {
    getId: (m) => m._id,
    getClientId: (m) => m.clientMsgId,
    merge: (oldMsg, nextMsg) => (oldMsg._id.startsWith('temp:') ? nextMsg : oldMsg),
  });
  assert.equal(merged.length, 4);
  assert.equal(merged[1]._id, '2');
  assert.equal(merged[1].text, 'confirmed');
  assert.equal(merged[2]._id, '3');
  assert.equal(merged[3]._id, '4');
});

test('computeHeightDeltaAboveIndex sums deltas strictly above anchor index', () => {
  const delta = computeHeightDeltaAboveIndex(
    [
      { index: 2, prevHeight: 80, nextHeight: 120 },
      { index: 4, prevHeight: 100, nextHeight: 90 },
      { index: 5, prevHeight: 100, nextHeight: 200 },
      { index: 8, prevHeight: 60, nextHeight: 140 },
    ],
    5
  );
  assert.equal(delta, 30);
});
