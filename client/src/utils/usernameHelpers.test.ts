import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLoginIdentifier,
  deriveFallbackUsernameFromEmail,
  filterUsernameInput,
  mapUsernameDbError,
  normalizeUsername,
  validateUsername,
} from './usernameHelpers.ts';

test('validateUsername accepts 3-20 ASCII letters, digits, dots, underscores, and hyphens', () => {
  assert.equal(validateUsername('abc').valid, true);
  assert.equal(validateUsername('Alex_01.dev-x').valid, true);
  assert.equal(validateUsername('Alex_01.dev-x').normalized, 'alex_01.dev-x');
  assert.equal(validateUsername('a'.repeat(20)).valid, true);
});

test('validateUsername rejects Chinese, spaces, invalid symbols, and bad lengths', () => {
  assert.equal(validateUsername('').valid, false);
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('a'.repeat(21)).valid, false);
  assert.equal(validateUsername('测试用户').valid, false);
  assert.equal(validateUsername('alex lee').valid, false);
  assert.equal(validateUsername('alex@home').valid, false);
  assert.equal(validateUsername('alex!').valid, false);
});

test('filterUsernameInput strips disallowed characters and explains why', () => {
  const cn = filterUsernameInput('alice中文01');
  assert.equal(cn.hasInvalid, true);
  assert.equal(cn.sanitized, 'alice01');
  assert.match(cn.reason || '', /中文/);

  const sp = filterUsernameInput('alice bob');
  assert.equal(sp.hasInvalid, true);
  assert.equal(sp.sanitized, 'alicebob');
  assert.match(sp.reason || '', /空格/);

  const sym = filterUsernameInput('alice#1');
  assert.equal(sym.hasInvalid, true);
  assert.equal(sym.sanitized, 'alice1');

  const ok = filterUsernameInput('Alice.Bob_1-2');
  assert.equal(ok.hasInvalid, false);
  assert.equal(ok.sanitized, 'Alice.Bob_1-2');
});

test('classifyLoginIdentifier distinguishes email, username, empty, and invalid', () => {
  assert.deepEqual(classifyLoginIdentifier('  '), {
    kind: 'empty',
    value: '',
    error: '请输入邮箱地址或用户名',
  });
  assert.deepEqual(classifyLoginIdentifier('User@Example.COM'), {
    kind: 'email',
    value: 'user@example.com',
  });
  assert.deepEqual(classifyLoginIdentifier('Star_Rider-01'), {
    kind: 'username',
    value: 'star_rider-01',
  });
  assert.equal(classifyLoginIdentifier('bad@email').kind, 'invalid');
  assert.equal(classifyLoginIdentifier('中文名').kind, 'invalid');
  assert.equal(classifyLoginIdentifier('ab').kind, 'invalid');
});

test('normalizeUsername, mapUsernameDbError, and deriveFallbackUsernameFromEmail behave safely', () => {
  assert.equal(normalizeUsername('  Omni_Ge.01  '), 'omni_ge.01');
  assert.match(
    mapUsernameDbError({ code: '23505', message: 'duplicate key value violates unique constraint "idx_profiles_username_lower_unique"' }) || '',
    /已被占用/
  );
  assert.match(
    mapUsernameDbError({ code: '23514', message: 'violates check constraint "chk_profiles_username_format"' }) || '',
    /3-20/
  );
  assert.equal(mapUsernameDbError({ code: '500', message: 'other error' }), null);

  const fallback = deriveFallbackUsernameFromEmail('中文a@example.com');
  assert.equal(validateUsername(fallback).valid, true);
});
