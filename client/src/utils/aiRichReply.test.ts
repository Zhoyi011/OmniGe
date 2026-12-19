import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStructuredAiReply, sanitizeAiDisplayText } from './aiRichReply';

test('sanitizeAiDisplayText removes markdown headings/bold/code noise while keeping *action* and #number', () => {
  const raw = [
    '### 操作指南',
    '**未明**：你可以点右下角 `音乐` 图标，或者询问 @初音未来#12 一起点歌！',
    '*轻轻推了推眼镜*',
    '- 第一步：打开群聊',
  ].join('\n');

  const cleaned = sanitizeAiDisplayText(raw);
  assert.equal(cleaned.includes('###'), false);
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('`'), false);
  assert.ok(cleaned.includes('#12'), 'persona number #12 must be preserved');
  assert.ok(cleaned.includes('*轻轻推了推眼镜*'), 'roleplay single-asterisk action must be preserved');
  assert.ok(cleaned.includes('· 第一步：打开群聊'));
});

test('parseStructuredAiReply extracts musicRecommendations cleanly without leaking JSON', () => {
  const modelOutput = [
    '```json',
    JSON.stringify({
      speakMode: 'character',
      messages: [
        '*把耳机分出一只递给你* 今晚风很温柔，听这首吧。',
      ],
      musicRecommendations: [
        {
          title: '晴天',
          artist: '周杰伦',
          platform: 'youtube',
          query: '周杰伦 晴天',
        },
      ],
    }),
    '```',
  ].join('\n');

  const parsed = parseStructuredAiReply(modelOutput, 'character', 3);
  assert.equal(parsed.speakMode, 'character');
  assert.deepEqual(parsed.messages, ['*把耳机分出一只递给你* 今晚风很温柔，听这首吧。']);
  assert.equal(parsed.musicRecommendations.length, 1);
  assert.equal(parsed.musicRecommendations[0].title, '晴天');
  assert.equal(parsed.musicRecommendations[0].artist, '周杰伦');
  assert.equal(parsed.musicRecommendations[0].platform, 'youtube');
});

test('parseStructuredAiReply handles ordinary non-music chat cleanly with zero music cards', () => {
  const plainJson = JSON.stringify({
    speakMode: 'self',
    messages: ['早安呀，今天也一起加油吧！'],
    musicRecommendations: [],
  });

  const parsed = parseStructuredAiReply(plainJson, 'character', 2);
  assert.equal(parsed.speakMode, 'self');
  assert.deepEqual(parsed.messages, ['早安呀，今天也一起加油吧！']);
  assert.equal(parsed.musicRecommendations.length, 0);
});

test('parseStructuredAiReply cleans raw text fallback without leaking [music: ...] tags', () => {
  const fallbackRaw = '### 推荐\n试试这首 [music: 夜曲 - 周杰伦] 吧！\n\n*微笑着点头*';
  const parsed = parseStructuredAiReply(fallbackRaw, 'character', 3);

  assert.equal(parsed.musicRecommendations.length, 0);
  assert.equal(parsed.messages.length, 2);
  assert.equal(parsed.messages[0].includes('###'), false);
  assert.equal(parsed.messages[0].includes('[music:'), false);
  assert.ok(parsed.messages[0].includes('🎵 夜曲 - 周杰伦'));
});
