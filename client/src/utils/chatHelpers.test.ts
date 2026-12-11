import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AI_PROMPT_LENGTH,
  buildAiProxyPayload,
  formatDmRoomId,
  maskSecretKey,
  parseDmRoomId,
} from './chatHelpers.ts';

test('formatDmRoomId produces symmetric deterministic dm:{min}:{max} IDs', () => {
  const idA = '11111111-1111-1111-1111-111111111111';
  const idB = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  assert.equal(formatDmRoomId(idA, idB), `dm:${idA}:${idB}`);
  assert.equal(formatDmRoomId(idB, idA), `dm:${idA}:${idB}`);
  assert.throws(() => formatDmRoomId(idA, idA));
  assert.throws(() => formatDmRoomId('', idB));
});

test('parseDmRoomId extracts participant persona IDs and rejects invalid formats', () => {
  assert.deepEqual(parseDmRoomId('dm:p1:p2'), ['p1', 'p2']);
  assert.equal(parseDmRoomId('00000000-0000-0000-0000-000000000001'), null);
  assert.equal(parseDmRoomId('dm:onlyone'), null);
});

test('buildAiProxyPayload validates, trims, and bounds prompt size', () => {
  assert.throws(() => buildAiProxyPayload({ prompt: '   ' }));
  const longPrompt = 'a'.repeat(MAX_AI_PROMPT_LENGTH + 500);
  const payload = buildAiProxyPayload({
    prompt: longPrompt,
    systemInstruction: '  roleplay  ',
  });
  assert.equal(payload.prompt.length, MAX_AI_PROMPT_LENGTH);
  assert.equal(payload.systemInstruction, 'roleplay');
});

test('maskSecretKey redacts middle characters safely', () => {
  assert.equal(maskSecretKey(''), '');
  assert.equal(maskSecretKey('shortkey'), 'sh****');
  assert.equal(maskSecretKey('AIzaSyABCDEFGH1234567890'), 'AIza••••••••7890');
});
