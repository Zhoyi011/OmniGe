// client/src/utils/mentionHelper.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasExactAtMention,
  prependMentionWithoutDuplicate,
  isMessageMentioningMe,
  buildMentionPayload,
  getMentionSuperscriptBadge,
  resolveMentionTargetPersonaId,
  parseMessageMentions,
  isValidPersonaUuid,
} from './mentionHelper';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';
const UUID_AI_ROW = '44444444-4444-4444-8444-444444444444';
const UUID_AI_LINKED = '55555555-5555-4555-8555-555555555555';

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

  it('builds deduplicated structured mentions payload with category and linkedPersonaId', () => {
    const payload = buildMentionPayload({
      text: '@未明 @阿星 一起来看看',
      replyTarget: {
        personaId: UUID_AI_ROW,
        linkedPersonaId: UUID_AI_LINKED,
        name: '未明',
        isAi: true,
        category: 'ai',
      },
      candidates: [
        {
          personaId: UUID_AI_ROW,
          linkedPersonaId: UUID_AI_LINKED,
          name: '未明',
          isAi: true,
          category: 'ai',
        },
        {
          personaId: UUID_A,
          name: '阿星',
          userId: 'u-2',
          category: 'original',
          roleMode: 'oc',
        },
        {
          personaId: UUID_B,
          name: '阿星同学',
          userId: 'u-3',
          category: 'public',
        },
      ],
    });
    assert.equal(payload.length, 2);
    assert.equal(payload[0].personaId, UUID_AI_ROW);
    assert.equal(payload[0].linkedPersonaId, UUID_AI_LINKED);
    assert.equal(payload[0].isAi, true);
    assert.equal(payload[0].category, 'ai');
    assert.equal(payload[1].personaId, UUID_A);
    assert.equal(payload[1].category, 'original');
    assert.equal(payload[1].roleMode, 'oc');
  });

  it('returns pure ASCII superscript badges and safe persona target IDs', () => {
    assert.equal(getMentionSuperscriptBadge({ isAi: true, category: 'ai' }), 'AI');
    assert.equal(getMentionSuperscriptBadge({ category: 'ai', roleMode: 'oc' }), 'AI');
    assert.equal(getMentionSuperscriptBadge({ category: 'original' }), 'OC');
    assert.equal(getMentionSuperscriptBadge({ category: 'public', roleMode: 'oc' }), 'OC');
    assert.equal(getMentionSuperscriptBadge({ category: 'public', roleMode: 'normal' }), null);
    assert.equal(getMentionSuperscriptBadge(null), null);

    assert.equal(isValidPersonaUuid(UUID_A), true);
    assert.equal(isValidPersonaUuid('ai-12345'), false);
    assert.equal(isValidPersonaUuid('system'), false);

    assert.equal(
      resolveMentionTargetPersonaId({ personaId: UUID_A, category: 'original' }),
      UUID_A
    );
    assert.equal(
      resolveMentionTargetPersonaId({
        personaId: UUID_AI_ROW,
        linkedPersonaId: UUID_AI_LINKED,
        isAi: true,
      }),
      UUID_AI_LINKED
    );
    assert.equal(
      resolveMentionTargetPersonaId({
        personaId: UUID_AI_ROW,
        linkedPersonaId: null,
        isAi: true,
      }),
      null
    );
  });

  it('parses mentions accurately with AI/OC superscripts, rename safety, duplicates, and email exclusion', () => {
    const candidates = [
      {
        personaId: UUID_AI_ROW,
        linkedPersonaId: UUID_AI_LINKED,
        name: '未明',
        isAi: true,
        category: 'ai',
      },
      {
        personaId: UUID_A,
        name: '阿星',
        category: 'original',
        roleMode: 'oc',
      },
      {
        personaId: UUID_B,
        name: '白昼 #2',
        category: 'public',
        instanceNumber: 2,
      },
      {
        personaId: UUID_C,
        name: '白昼 #1',
        category: 'public',
        instanceNumber: 1,
      },
    ];

    const segs = parseMessageMentions(
      '看 @未明 和 @阿星 还有 @白昼 #2，别管 @所有人 和 user@example.com 或 https://x.com/@demo',
      { candidates }
    );

    const mentions = segs.filter((s) => s.type === 'mention');
    assert.equal(mentions.length, 4);

    assert.deepEqual(mentions[0], {
      type: 'mention',
      raw: '@未明',
      name: '未明',
      badge: 'AI',
      status: 'resolved',
      targetPersonaId: UUID_AI_LINKED,
      isAi: true,
    });
    assert.deepEqual(mentions[1], {
      type: 'mention',
      raw: '@阿星',
      name: '阿星',
      badge: 'OC',
      status: 'resolved',
      targetPersonaId: UUID_A,
      isAi: false,
    });
    assert.deepEqual(mentions[2], {
      type: 'mention',
      raw: '@白昼 #2',
      name: '白昼 #2',
      badge: null,
      status: 'resolved',
      targetPersonaId: UUID_B,
      isAi: false,
    });
    assert.deepEqual(mentions[3], {
      type: 'mention',
      raw: '@所有人',
      name: '所有人',
      badge: null,
      status: 'broadcast',
      targetPersonaId: null,
      isAi: false,
    });

    // 确认不包含 Unicode 上标字符
    const serialized = JSON.stringify(segs);
    assert.equal(/[ᴬᴵᵒᶜ]/.test(serialized), false);
  });

  it('safely degrades ambiguous duplicate names, AI without profile, and renamed/historical mentions', () => {
    // 1) 重名无编号且无 messageMentions -> ambiguous（不乱跳）
    const dupSegs = parseMessageMentions('@重名角色 你好', {
      candidates: [
        { personaId: UUID_A, name: '重名角色', category: 'original' },
        { personaId: UUID_B, name: '重名角色', category: 'original' },
      ],
    });
    assert.equal(dupSegs[0].type, 'mention');
    if (dupSegs[0].type === 'mention') {
      assert.equal(dupSegs[0].status, 'ambiguous');
      assert.equal(dupSegs[0].targetPersonaId, null);
      assert.equal(dupSegs[0].badge, 'OC');
    }

    // 2) 消息自带结构化 mentions 时，即便角色已改名，仍按旧名命中并跳转到精确 ID
    const renamedSegs = parseMessageMentions('嗨 @旧名字！', {
      messageMentions: [{ personaId: UUID_A, name: '旧名字', category: 'original' }],
      candidates: [{ personaId: UUID_A, name: '新名字', category: 'original' }],
    });
    const renamed = renamedSegs.find((s) => s.type === 'mention');
    assert.ok(renamed && renamed.type === 'mention');
    assert.equal(renamed.status, 'resolved');
    assert.equal(renamed.targetPersonaId, UUID_A);
    assert.equal(renamed.badge, 'OC');

    // 3) 无独立主页的 AI 角色 -> ai_no_profile + 保留 AI 上标
    const aiNoLink = parseMessageMentions('@小雾 你好', {
      candidates: [{ personaId: UUID_AI_ROW, linkedPersonaId: null, name: '小雾', isAi: true }],
    });
    assert.ok(aiNoLink[0].type === 'mention');
    assert.equal(aiNoLink[0].status, 'ai_no_profile');
    assert.equal(aiNoLink[0].targetPersonaId, null);
    assert.equal(aiNoLink[0].badge, 'AI');

    // 4) 未知历史纯文本 @提及 -> unresolved（点击安全提示）
    const hist = parseMessageMentions('好久不见 @失联旅人，还记得吗 @123', { candidates: [] });
    const histMentions = hist.filter((s) => s.type === 'mention');
    assert.equal(histMentions.length, 1);
    assert.equal(histMentions[0].name, '失联旅人');
    assert.equal(histMentions[0].status, 'unresolved');
    assert.equal(histMentions[0].targetPersonaId, null);
  });
});
