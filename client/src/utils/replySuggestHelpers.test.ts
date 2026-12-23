// client/src/utils/replySuggestHelpers.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpeakerAwareSuggestContext,
  buildInspirationReplyPrompts,
  sanitizeSuggestedReply,
  formatChatMessageForSuggest,
} from './replySuggestHelpers.ts';

const sampleMessages = [
  {
    _id: 'm1',
    content: '今晚吃什么啊',
    speakMode: 'self' as const,
    userId: { _id: 'u-me' },
    personaId: { _id: 'p1', name: '林深', displayName: '林深' },
  },
  {
    _id: 'm2',
    content: '我想点火锅或者烧烤',
    speakMode: 'self' as const,
    userId: { _id: 'u-other' },
    personaId: { _id: 'p2', name: '苏禾', displayName: '苏禾' },
  },
  {
    _id: 'm3',
    content: '哈哈那必须火锅',
    speakMode: 'self' as const,
    userId: { _id: 'u-me' },
    personaId: { _id: 'p1', name: '林深', displayName: '林深' },
  },
  {
    _id: 'm4',
    content: '*轻轻合上书本* 原来你也喜欢这一句。',
    isAction: false,
    speakMode: 'character' as const,
    userId: { _id: 'u-me' },
    personaId: { _id: 'p1', name: '林深', displayName: '林深' },
  },
  {
    _id: 'm5',
    content: '{"type":"music","title":"小半","artist":"陈粒"}',
    speakMode: 'character' as const,
    userId: { _id: 'u-other' },
    personaId: { _id: 'p2', name: '苏禾', displayName: '苏禾' },
  },
];

describe('replySuggestHelpers - 灵感回复上下文与身份区分', () => {
  it('能够把音乐卡片 JSON 整理为可读摘要供上下文理解', () => {
    assert.equal(
      formatChatMessageForSuggest({
        content: '{"type":"music","title":"小半","artist":"陈粒"}',
      }),
      '[分享了音乐《小半》 - 陈粒]'
    );
  });

  it('【本人说】仅提取当前用户本人说的近期消息来学习长度与语气，并禁止动作描写', () => {
    const profile = buildSpeakerAwareSuggestContext({
      messages: sampleMessages,
      speakerMode: 'self',
      currentUserId: 'u-me',
      currentUserName: '阿哲',
      selectedPersona: { _id: 'p1', name: '林深', displayName: '林深' },
    });

    assert.equal(profile.speakerMode, 'self');
    assert.equal(profile.speakerName, '阿哲');
    assert.deepEqual(profile.recentOwnSamples, ['今晚吃什么啊', '哈哈那必须火锅']);
    assert.equal(profile.usesActions, false);
    assert.ok(profile.targetMaxChars <= 25);

    const { systemPrompt, userPrompt } = buildInspirationReplyPrompts(profile);
    assert.ok(systemPrompt.includes('【本人说】'));
    assert.ok(systemPrompt.includes('绝对不要写小说体旁白或动作描写'));
    assert.ok(userPrompt.includes('阿哲（本人说）'));
    assert.ok(userPrompt.includes('哈哈那必须火锅'));
  });

  it('【角色说】匹配当前角色的发言样本与设定口吻', () => {
    const profile = buildSpeakerAwareSuggestContext({
      messages: sampleMessages,
      speakerMode: 'character',
      currentUserId: 'u-me',
      currentUserName: '阿哲',
      selectedPersona: {
        _id: 'p1',
        name: '林深',
        displayName: '林深',
        personality: '温柔内敛',
        speakingTone: '说话轻缓但真诚',
      },
    });

    assert.equal(profile.speakerMode, 'character');
    assert.equal(profile.speakerName, '林深');
    assert.deepEqual(profile.recentOwnSamples, ['*轻轻合上书本* 原来你也喜欢这一句。']);
    assert.equal(profile.usesActions, true);

    const { systemPrompt, userPrompt } = buildInspirationReplyPrompts(profile);
    assert.ok(systemPrompt.includes('【角色说】'));
    assert.ok(systemPrompt.includes('禁止套话'));
    assert.ok(userPrompt.includes('温柔内敛'));
    assert.ok(userPrompt.includes('林深'));
  });

  it('在角色近期发言没有动作描写时，提示词要求直接说人话而不强塞 *动作描写*', () => {
    const profile = buildSpeakerAwareSuggestContext({
      messages: [
        {
          _id: 'c1',
          content: '这么晚还没睡？',
          speakMode: 'character',
          userId: { _id: 'u-me' },
          personaId: { _id: 'p1', name: '林深', displayName: '林深' },
        },
        {
          _id: 'c2',
          content: '刚才外面下雨了',
          speakMode: 'character',
          userId: { _id: 'u-other' },
          personaId: { _id: 'p2', name: '苏禾', displayName: '苏禾' },
        },
      ],
      speakerMode: 'character',
      currentUserId: 'u-me',
      selectedPersona: { _id: 'p1', name: '林深', displayName: '林深' },
    });

    assert.equal(profile.usesActions, false);
    const { systemPrompt } = buildInspirationReplyPrompts(profile);
    assert.ok(systemPrompt.includes('不要硬塞 *动作描写*'));
  });

  it('sanitizeSuggestedReply 在本人说模式下会剥离残留 *动作描写* 与前缀引号', () => {
    assert.equal(
      sanitizeSuggestedReply('阿哲：“*笑了一声* 那待会儿直接点火锅呗”', 'self', '阿哲'),
      '那待会儿直接点火锅呗'
    );
    assert.equal(
      sanitizeSuggestedReply('林深:「我也挺喜欢这首的。」', 'character', '林深'),
      '我也挺喜欢这首的。'
    );
  });

  it('防御异常音乐卡片字段、空白 ID 差异以及嵌套引号与超长输出', () => {
    assert.equal(
      formatChatMessageForSuggest({
        content: '{"type":"music","title":{"bad":true},"artist":["arr"]}',
      }),
      '[分享了音乐《歌曲》]'
    );

    const profile = buildSpeakerAwareSuggestContext({
      messages: [
        {
          _id: 'trim-1',
          content: '收到啦',
          speakMode: 'self',
          userId: { _id: '  u-me  ' },
        },
      ],
      speakerMode: 'self',
      currentUserId: 'u-me',
      currentUserName: '阿哲',
    });
    assert.deepEqual(profile.recentOwnSamples, ['收到啦']);

    assert.equal(
      sanitizeSuggestedReply('“"哈哈好啊"”', 'self', '阿哲'),
      '哈哈好啊'
    );
    assert.equal(
      sanitizeSuggestedReply('字'.repeat(300), 'character', '林深').length,
      240
    );
  });
});
