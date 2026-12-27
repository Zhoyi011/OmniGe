import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRoomWordFilter,
  areBannedWordListsEqual,
  containsBannedWord,
  getCanonicalBannedWordKey,
  maskBannedWords,
  normalizeBannedWords,
  parseBannedWordInput,
} from './bannedWordFilter';

test('normalizeBannedWords deduplicates case-insensitively, SC/TC-equivalently, and strips invisible chars', () => {
  const result = normalizeBannedWords([
    '  BadWord  ',
    'badword',
    '笨\u200B蛋',
    '廢物',
    '废物',
    '髒話',
    '脏话',
    '',
    '   ',
  ]);
  assert.deepEqual(result, ['BadWord', '笨蛋', '廢物', '髒話']);
});

test('getCanonicalBannedWordKey unifies Simplified, Traditional, HK variants, and full-width ASCII', () => {
  assert.equal(getCanonicalBannedWordKey('廢物'), '废物');
  assert.equal(getCanonicalBannedWordKey('废物'), '废物');
  assert.equal(getCanonicalBannedWordKey('裡面的'), '里面的');
  assert.equal(getCanonicalBannedWordKey('裏面的'), '里面的');
  assert.equal(getCanonicalBannedWordKey('ＢａｄＷｏｒｄ'), 'badword');
  assert.equal(getCanonicalBannedWordKey('噁心'), '恶心');
});

test('parseBannedWordInput splits Chinese/English commas, semicolons, and newlines', () => {
  const result = parseBannedWordInput('词一, 词二，词三;\n詞四；詞一');
  assert.deepEqual(result, ['词一', '词二', '词三', '詞四']);
});

test('maskBannedWords replaces matches with equal-length asterisks and prefers longest match', () => {
  const out = maskBannedWords('你是个大笨蛋和笨蛋，别发BADWORD', ['笨蛋', '大笨蛋', 'badword']);
  assert.equal(out.masked, '你是个***和**，别发*******');
  assert.equal(out.hitCount, 3);
  assert.equal(out.matchedWords.length, 3);
});

test('maskBannedWords detects Simplified/Traditional equivalents in both directions', () => {
  const simpInList = maskBannedWords('這個廢物太噁心了，少說髒話', ['废物', '恶心', '脏话']);
  assert.equal(simpInList.masked, '這個**太**了，少說**');
  assert.equal(simpInList.hitCount, 3);

  const tradInList = maskBannedWords('这个废物太恶心了，别说脏话', ['廢物', '噁心', '髒話']);
  assert.equal(tradInList.masked, '这个**太**了，别说**');
  assert.equal(tradInList.hitCount, 3);
});

test('maskBannedWords catches full-width, zero-width, soft-hyphen, and inline separator obfuscation', () => {
  const zw = maskBannedWords('不要说b\u200Ba\u200Bd', ['bad']);
  assert.equal(zw.masked, '不要说***');
  assert.equal(zw.hitCount, 1);

  const soft = maskBannedWords('别发b\u00ADa\u2060d', ['bad']);
  assert.equal(soft.masked, '别发***');
  assert.equal(soft.hitCount, 1);

  const fullWidth = maskBannedWords('别发ＢＡＤＷＯＲＤ好吗', ['badword']);
  assert.equal(fullWidth.masked, '别发*******好吗');
  assert.equal(fullWidth.hitCount, 1);

  const separated = maskBannedWords('别说 笨 蛋、廢·物、f.u.c.k、b_a_d', ['笨蛋', '废物', 'fuck', 'bad']);
  assert.equal(separated.masked, '别说 ***、***、*******、*****');
  assert.equal(separated.hitCount, 4);
});

test('maskBannedWords avoids cross-line or overly distant false positives', () => {
  const crossLine = maskBannedWords('废\n物', ['废物']);
  assert.equal(crossLine.masked, '废\n物');
  assert.equal(crossLine.hitCount, 0);

  const tooFar = maskBannedWords('废12345物', ['废物']);
  assert.equal(tooFar.masked, '废12345物');
  assert.equal(tooFar.hitCount, 0);
});

test('applyRoomWordFilter preserves valid JSON cards but still masks plain brace text', () => {
  const jsonPayload = '{"type":"music","title":"badword"}';
  assert.equal(applyRoomWordFilter(jsonPayload, ['badword']), jsonPayload);
  assert.equal(applyRoomWordFilter('{badword}', ['badword']), '{*******}');
  assert.equal(applyRoomWordFilter('普通badword文本', ['badword']), '普通*******文本');
});

test('containsBannedWord and areBannedWordListsEqual reflect canonical equivalence', () => {
  assert.equal(containsBannedWord('這真是個廢物', ['废物']), true);
  assert.equal(containsBannedWord('今天天气不错', ['废物']), false);
  assert.equal(areBannedWordListsEqual(['废物', 'bad'], ['废物', 'bad']), true);
  assert.equal(areBannedWordListsEqual(['废物'], ['廢物']), false);
});
