import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EmailNotConfirmedAuthError,
  classifyEmailOtpError,
  extractRateLimitCooldownSeconds,
  isEmailNotConfirmedError,
  normalizeEmailOtpToken,
  validateEmailOtpInput,
} from './emailVerificationHelpers';

test('EmailNotConfirmedAuthError normalizes email and preserves identifier kind', () => {
  const err = new EmailNotConfirmedAuthError('邮箱未验证', {
    email: '  Traveler@Example.COM ',
    identifierKind: 'email',
  });
  assert.equal(err.code, 'EMAIL_NOT_CONFIRMED');
  assert.equal(err.email, 'traveler@example.com');
  assert.equal(err.identifierKind, 'email');
  assert.equal(isEmailNotConfirmedError(err), true);
});

test('isEmailNotConfirmedError identifies Supabase codes, messages, and localized errors', () => {
  assert.equal(isEmailNotConfirmedError({ code: 'email_not_confirmed', message: 'fail' }), true);
  assert.equal(isEmailNotConfirmedError({ code: 'EMAIL_NOT_CONFIRMED' }), true);
  assert.equal(isEmailNotConfirmedError(new Error('Email not confirmed')), true);
  assert.equal(isEmailNotConfirmedError({ message: 'Email address is not confirmed yet' }), true);
  assert.equal(isEmailNotConfirmedError('账号邮箱尚未完成验证，请通过邮箱验证码完成激活'), true);

  assert.equal(isEmailNotConfirmedError(new Error('Invalid login credentials')), false);
  assert.equal(isEmailNotConfirmedError({ code: 'invalid_credentials' }), false);
  assert.equal(isEmailNotConfirmedError(null), false);
});

test('normalizeEmailOtpToken strips spaces/hyphens and clamps length', () => {
  assert.equal(normalizeEmailOtpToken(' 123 456 '), '123456');
  assert.equal(normalizeEmailOtpToken('1234-5678'), '12345678');
  assert.equal(normalizeEmailOtpToken('123456789012345'), '123456789012');
});

test('validateEmailOtpInput validates email format and 6-12 char OTP codes', () => {
  assert.deepEqual(validateEmailOtpInput({ email: '', token: '123456' }), {
    valid: false,
    normalizedEmail: '',
    normalizedToken: '123456',
    reason: 'empty_email',
  });

  assert.deepEqual(validateEmailOtpInput({ email: 'not-an-email', token: '123456' }), {
    valid: false,
    normalizedEmail: 'not-an-email',
    normalizedToken: '123456',
    reason: 'invalid_email',
  });

  assert.deepEqual(validateEmailOtpInput({ email: 'user@omnige.app', token: '   ' }), {
    valid: false,
    normalizedEmail: 'user@omnige.app',
    normalizedToken: '',
    reason: 'empty_token',
  });

  assert.deepEqual(validateEmailOtpInput({ email: 'user@omnige.app', token: '12345' }), {
    valid: false,
    normalizedEmail: 'user@omnige.app',
    normalizedToken: '12345',
    reason: 'invalid_token',
  });

  assert.deepEqual(
    validateEmailOtpInput({ email: '  User@OmniGe.app ', token: '123 456' }),
    {
      valid: true,
      normalizedEmail: 'user@omnige.app',
      normalizedToken: '123456',
    }
  );

  assert.deepEqual(
    validateEmailOtpInput({ email: 'user@omnige.app', token: '1234-5678' }),
    {
      valid: true,
      normalizedEmail: 'user@omnige.app',
      normalizedToken: '12345678',
    }
  );
});

test('classifyEmailOtpError & extractRateLimitCooldownSeconds map GoTrue responses accurately', () => {
  assert.equal(
    classifyEmailOtpError({ status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 45 seconds.' }),
    'rate_limited'
  );
  assert.equal(
    extractRateLimitCooldownSeconds({ message: 'For security purposes, you can only request this after 45 seconds.' }),
    45
  );
  assert.equal(extractRateLimitCooldownSeconds({ message: '请 32 秒后重试' }), 32);
  assert.equal(extractRateLimitCooldownSeconds({ message: 'unknown' }, 60), 60);

  assert.equal(
    classifyEmailOtpError({ code: 'otp_expired', message: 'Token has expired or is invalid' }),
    'invalid_or_expired'
  );
  assert.equal(
    classifyEmailOtpError({ message: 'Email link is invalid or has expired' }),
    'invalid_or_expired'
  );
  assert.equal(
    classifyEmailOtpError({ message: 'User email is already confirmed' }),
    'already_confirmed'
  );
  assert.equal(classifyEmailOtpError({ code: 'user_not_found' }), 'email_not_found');
  assert.equal(classifyEmailOtpError(new Error('Failed to fetch')), 'network');
  assert.equal(classifyEmailOtpError(new Error('Unexpected server fault')), 'other');
});
