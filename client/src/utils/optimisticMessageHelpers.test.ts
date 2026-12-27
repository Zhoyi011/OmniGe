import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createClientMsgId,
  createTempMessageId,
  getMessageClientMsgId,
  getStableMessageRenderKey,
  isMessageSending,
  reconcileIncomingMessage,
  removeOptimisticMessage,
} from './optimisticMessageHelpers';

interface TestMsg {
  _id: string;
  content: string;
  metadata?: Record<string, unknown>;
}

const opts = {
  getId: (m: TestMsg) => m._id,
  getClientId: (m: TestMsg) => getMessageClientMsgId(m),
};

test('createClientMsgId and temp IDs identify optimistic sending state', () => {
  const c1 = createClientMsgId();
  const c2 = createClientMsgId();
  assert.notEqual(c1, c2);
  const tempId = createTempMessageId(c1);
  assert.equal(isMessageSending({ _id: tempId }), true);
  assert.equal(isMessageSending({ _id: 'real-uuid', metadata: { sendStatus: 'sending' } }), true);
  assert.equal(isMessageSending({ _id: 'real-uuid', metadata: { clientMsgId: c1 } }), false);
  assert.equal(getStableMessageRenderKey({ _id: tempId, metadata: { clientMsgId: c1 } }), c1);
  assert.equal(getStableMessageRenderKey({ _id: 'real-uuid', metadata: { clientMsgId: c1 } }), c1);
});

test('reconcileIncomingMessage replaces temp optimistic message in-place by clientMsgId with no duplicate', () => {
  const cid = 'cmsg_abc';
  const tempMsg: TestMsg = {
    _id: createTempMessageId(cid),
    content: '你好',
    metadata: { clientMsgId: cid, sendStatus: 'sending' },
  };
  const realMsg: TestMsg = {
    _id: 'uuid-123',
    content: '你好',
    metadata: { clientMsgId: cid },
  };

  const afterRealtime = reconcileIncomingMessage([tempMsg], realMsg, opts);
  assert.equal(afterRealtime.length, 1);
  assert.equal(afterRealtime[0]._id, 'uuid-123');
  assert.equal(isMessageSending(afterRealtime[0]), false);

  // If HTTP resolve arrives after Realtime already replaced it, no duplicate is added
  const afterHttp = reconcileIncomingMessage(afterRealtime, realMsg, opts);
  assert.equal(afterHttp.length, 1);
  assert.equal(afterHttp[0]._id, 'uuid-123');
});

test('removeOptimisticMessage removes failed temp message without affecting other messages', () => {
  const cid = 'cmsg_fail';
  const list: TestMsg[] = [
    { _id: 'uuid-1', content: '已有消息' },
    { _id: createTempMessageId(cid), content: '失败消息', metadata: { clientMsgId: cid, sendStatus: 'sending' } },
  ];
  const next = removeOptimisticMessage(list, createTempMessageId(cid), cid, opts);
  assert.equal(next.length, 1);
  assert.equal(next[0]._id, 'uuid-1');
});
