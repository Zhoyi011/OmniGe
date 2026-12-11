import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countLoginMethods,
  evaluateUnlinkEligibility,
  normalizeAuthIdentity,
  validatePasswordPair,
} from './authSecurity.ts';

test('evaluateUnlinkEligibility blocks unlinking when fewer than 2 login methods exist', () => {
  const onlyGoogle = [{ id: 'g1', identity_id: 'g1', provider: 'google', email: 'a@b.com' }];
  const res = evaluateUnlinkEligibility(onlyGoogle, onlyGoogle[0]);
  assert.equal(res.allowed, false);
  assert.ok(res.reason?.includes('至少需保留 2 种'));
});

test('evaluateUnlinkEligibility blocks unlinking email identity directly', () => {
  const identities = [
    { id: 'e1', identity_id: 'e1', provider: 'email', email: 'a@b.com' },
    { id: 'g1', identity_id: 'g1', provider: 'google', email: 'a@b.com' },
  ];
  const emailRes = evaluateUnlinkEligibility(identities, identities[0]);
  assert.equal(emailRes.allowed, false);

  const googleRes = evaluateUnlinkEligibility(identities, identities[1]);
  assert.equal(googleRes.allowed, true);
});

test('evaluateUnlinkEligibility allows unlinking when 2+ OAuth methods exist', () => {
  const twoOAuth = [
    { id: 'g1', identity_id: 'g1', provider: 'google' },
    { id: 'gh1', identity_id: 'gh1', provider: 'github' },
  ];
  assert.equal(countLoginMethods(twoOAuth), 2);
  assert.equal(evaluateUnlinkEligibility(twoOAuth, twoOAuth[0]).allowed, true);
});

test('normalizeAuthIdentity extracts readable labels and hints', () => {
  const normalized = normalizeAuthIdentity({
    id: 'gh-123',
    provider: 'github',
    identity_data: { user_name: 'zhoyi' },
  });
  assert.equal(normalized.displayLabel, 'GitHub');
  assert.equal(normalized.accountHint, 'zhoyi');
});

test('validatePasswordPair enforces length and matching passwords', () => {
  assert.equal(validatePasswordPair('12345', '12345').valid, false);
  assert.equal(validatePasswordPair('123456', '654321').valid, false);
  assert.equal(validatePasswordPair('abcdef12', 'abcdef12').valid, true);
});
