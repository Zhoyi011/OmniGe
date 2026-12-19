import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRoomWordFilter,
  maskBannedWords,
  normalizeBannedWords,
  parseBannedWordInput,
} from './bannedWordFilter';

test('normalizeBannedWords deduplicates case-insensitively and strips zero-width chars', () => {
  const result = normalizeBannedWords(['  BadWord  ', 'badword', '笨\u200B蛋', '', '   ']);
  assert.deepEqual(result, ['BadWord', '笨蛋']);
});

test('parseBannedWordInput splits Chinese/English commas, semicolons, and newlines', () => {
  const result = parseBannedWordInput('词一, 词二，词三;\n词四；词一');
  assert.deepEqual(result, ['词一', '词二', '词三', '词四']);
});

test('maskBannedWords replaces matches with equal-length asterisks and prefers longest match', () => {
  const out = maskBannedWords('你是个大笨蛋和笨蛋，别发BADWORD', ['笨蛋', '大笨蛋', 'badword']);
  assert.equal(out.masked, '你是个***和**，别发*******');
  assert.equal(out.hitCount, 3);
  assert.equal(out.matchedWords.length, 3);
});

test('maskBannedWords catches zero-width obfuscation without shrinking star count incorrectly', () => {
  const out = maskBannedWords('不要说b\u200Ba\u200Bd', ['bad']);
  assert.equal(out.masked, '不要说***');
  assert.equal(out.hitCount, 1);
});

test('applyRoomWordFilter leaves structured JSON card payloads untouched', () => {
  const jsonPayload = '{"type":"music","title":"badword"}';
  assert.equal(applyRoomWordFilter(jsonPayload, ['badword']), jsonPayload);
  assert.equal(applyRoomWordFilter('普通badword文本', ['badword']), '普通*******文本');
});
