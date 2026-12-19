// client/src/utils/mentionHelper.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasExactAtMention,
  prependMentionWithoutDuplicate,
  isMessageMentioningMe,
  buildMentionPayload,
} from './mentionHelper';

describe('mentionHelper', () => {
  it('matches exact @name boundaries without prefix false positives', () => {
    assert.equal(hasExactAtMention('@未明 你好', '未明'), true);
    assert.equal(hasExactAtMention('快看 @未明！', '未明'), true);
    assert.equal(hasExactAtMention('@未明', '未明'), true);
    assert.equal(hasExactAtMention('@未明同学 你好', '未明'), false);
    assert.equal(hasExactAtMention('@张三丰 在吗', '张三'), false);
    // 非原创编号精确区分
    assert.equal(hasExactAtMention('@白昼 #2 你好', '白昼 #2'), true);
    assert.equal(hasExactAtMention('@白昼 #2 你好', '白昼 #1'), false);
    assert.equal(hasExactAtMention('@白昼 #2 你好', '白昼'), false);
  });

  it('prepends @name on reply without stacking duplicates', () => {
    const first = prependMentionWithoutDuplicate('', '未明');
    assert.deepEqual(first, { value: '@未明 ', inserted: true });

    const second = prependMentionWithoutDuplicate(first.value, '未明');
    assert.deepEqual(second, { value: '@未明 ', inserted: false });

    const withDraft = prependMentionWithoutDuplicate('晚上见', '未明');
    assert.deepEqual(withDraft, { value: '@未明 晚上见', inserted: true });

    const withDifferentMention = prependMentionWithoutDuplicate('@阿星 来看看', '未明');
    assert.deepEqual(withDifferentMention, { value: '@未明 @阿星 来看看', inserted: true });

    const withMeCommand = prependMentionWithoutDuplicate('/me 挥了挥手', '未明');
    assert.deepEqual(withMeCommand, { value: '/me @未明 挥了挥手', inserted: true });
  });

  it('accurately detects @me across active persona, all owned personas, reply target, and pats', () => {
    const identity = {
      currentUserId: 'user-1',
      activePersonaId: 'p-main',
      myPersonaIds: ['p-main', 'p-alt'],
      myPersonaNames: ['阿星', '夜航'],
    };

    // 自己发的消息不算“有人 @ 我”
    assert.equal(
      isMessageMentioningMe(
        { userId: { _id: 'user-1' }, personaId: { _id: 'p-main' }, content: '@阿星 测试' },
        identity
      ),
      false
    );

    // 别人 @ 我名下非激活角色
    assert.equal(
      isMessageMentioningMe(
        { userId: { _id: 'user-2' }, personaId: { _id: 'p-other' }, content: '嘿 @夜航 在吗' },
        identity
      ),
      true
    );

    // 别人通过 mentions 结构化字段 @ 我的角色 ID（即使文本已修改）
    assert.equal(
      isMessageMentioningMe(
        {
          user_id: 'user-2',
          persona_id: 'p-other',
          content: '收到啦',
          mentions: [{ personaId: 'p-alt', name: '夜航' }],
        },
        identity
      ),
      true
    );

    // 别人回复了我名下角色发的消息（即使去掉了 @ 文本）
    assert.equal(
      isMessageMentioningMe(
        {
          user_id: 'user-2',
          persona_id: 'p-other',
          content: '我也这么觉得',
          replyTo: { _id: 'm1', personaId: 'p-alt', content: '原消息' },
        },
        identity
      ),
      true
    );

    // 别人拍了我
    assert.equal(
      isMessageMentioningMe(
        {
          user_id: 'user-2',
          is_pat: true,
          content: '旅人 拍了拍 夜航',
          pat_data: { targetPersonaId: 'p-alt', targetName: '夜航' },
        },
        identity
      ),
      true
    );

    // 前缀相似角色不应误判
    assert.equal(
      isMessageMentioningMe(
        { user_id: 'user-2', persona_id: 'p-other', content: '@夜航者 你好' },
        identity
      ),
      false
    );

    // AI 回复 @ 我时，虽然 user_id 可能是触发者，但只要 isAiReply 为真且 @ 了我即可正常识别
    assert.equal(
      isMessageMentioningMe(
        {
          user_id: 'user-1',
          ai_persona_id: 'ai-1',
          metadata: { isAiReply: true },
          content: '@阿星 我听见啦',
        },
        identity
      ),
      true
    );
  });

  it('builds deduplicated structured mentions payload', () => {
    const payload = buildMentionPayload({
      text: '@未明 @阿星 一起来看看',
      replyTarget: { personaId: 'ai-weiming', name: '未明', isAi: true },
      candidates: [
        { personaId: 'ai-weiming', name: '未明', isAi: true },
        { personaId: 'p-2', name: '阿星', userId: 'u-2' },
        { personaId: 'p-3', name: '阿星同学', userId: 'u-3' },
      ],
    });
    assert.equal(payload.length, 2);
    assert.equal(payload[0].personaId, 'ai-weiming');
    assert.equal(payload[0].isAi, true);
    assert.equal(payload[1].personaId, 'p-2');
  });
});
