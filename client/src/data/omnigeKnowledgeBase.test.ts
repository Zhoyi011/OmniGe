import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OMNIGE_KNOWLEDGE_VERSION,
  OMNIGE_KNOWLEDGE_SECTIONS,
  buildWeimingKnowledgePrompt,
  isWeimingAiPersona,
  selectRelevantKnowledgeSections,
} from './omnigeKnowledgeBase';
import {
  OFFICIAL_WEIMING_AI_PERSONA_ID,
  OFFICIAL_WEIMING_PERSONA_ID,
} from '../constants/assets';

test('isWeimingAiPersona accurately identifies Weiming by ID or default flag', () => {
  assert.equal(isWeimingAiPersona({ _id: OFFICIAL_WEIMING_AI_PERSONA_ID }), true);
  assert.equal(isWeimingAiPersona({ id: OFFICIAL_WEIMING_PERSONA_ID }), true);
  assert.equal(
    isWeimingAiPersona({ linkedPersonaId: OFFICIAL_WEIMING_PERSONA_ID }),
    true
  );
  assert.equal(isWeimingAiPersona({ name: '未明', isDefault: true }), true);
  assert.equal(isWeimingAiPersona({ name: '未明', isDefault: false }), false);
  assert.equal(isWeimingAiPersona({ _id: 'random-id', name: '其他角色' }), false);
});

test('knowledge base includes core OmniGe site workflows and rules', () => {
  const full = buildWeimingKnowledgePrompt({
    channel: 'private',
    compact: false,
  });

  assert.ok(full.includes(OMNIGE_KNOWLEDGE_VERSION));
  assert.ok(full.includes('创作者与程序员'));
  assert.ok(full.includes('最多保存 50 条'));
  assert.ok(full.includes('[有人@我]'));
  assert.ok(full.includes('原创角色（OC / category=original）及原创 AI 角色不显示编号'));
  assert.ok(full.includes('9 张配图'));
  assert.ok(full.includes('等长「*」'));
  assert.ok(full.includes('safe') && full.includes('warning') && full.includes('blocked'));
  assert.ok(full.includes('BYOK'));
  assert.equal(OMNIGE_KNOWLEDGE_SECTIONS.length, 6);
});

test('selectRelevantKnowledgeSections prioritizes query-matching modules', () => {
  const patSections = selectRelevantKnowledgeSections('自定义拍一拍最多多少条？有人@我什么时候提示？', 2);
  assert.equal(patSections[0]?.id, 'group_chat_interactions');

  const musicSections = selectRelevantKnowledgeSections('推荐一首歌，怎么搜歌词？', 2);
  assert.equal(musicSections[0]?.id, 'music_and_lyrics');

  const safetySections = selectRelevantKnowledgeSections('敏感图片遮罩和动态9图怎么回事？', 2);
  assert.equal(safetySections[0]?.id, 'feed_and_safety');
});

test('compact group prompt stays shorter while preserving creator persona', () => {
  const compactGroup = buildWeimingKnowledgePrompt({
    channel: 'group',
    userQuery: '怎么配置密钥？',
    compact: true,
  });
  const fullPrivate = buildWeimingKnowledgePrompt({
    channel: 'private',
    userQuery: '怎么配置密钥？',
    compact: false,
  });

  assert.ok(compactGroup.includes('【群聊】'));
  assert.ok(compactGroup.includes('未明'));
  assert.ok(compactGroup.length < fullPrivate.length);
});
