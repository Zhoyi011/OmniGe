// client/src/lib/oauthFlowHelpers.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCleanedCallbackPath,
  createPendingCallbackBuffer,
  decideResumeRecoveryAction,
  formatOAuthErrorMessage,
  hasOAuthCallbackCredentials,
  isAuthCallbackUrl,
  isPendingOAuthFlowExpired,
  OAUTH_PENDING_TIMEOUT_MS,
  parsePendingOAuthFlow,
  sanitizeOAuthUrlForLog,
  type PendingOAuthFlowState,
} from './oauthFlowHelpers';

test('sanitizeOAuthUrlForLog redacts sensitive OAuth query and hash tokens while preserving error context', () => {
  const raw =
    'com.omnige.app://auth/callback?code=secret-code-123&state=xyz&error=access_denied&error_description=User+cancelled#access_token=jwt.abc.def&refresh_token=ref-999&token_hash=hash-888&type=recovery';
  const safe = sanitizeOAuthUrlForLog(raw);

  assert.ok(!safe.includes('secret-code-123'));
  assert.ok(!safe.includes('jwt.abc.def'));
  assert.ok(!safe.includes('ref-999'));
  assert.ok(!safe.includes('hash-888'));
  assert.ok(!safe.includes('state=xyz'));

  assert.ok(safe.includes('com.omnige.app://auth/callback'));
  assert.ok(safe.includes('code=%5BREDACTED%5D'));
  assert.ok(safe.includes('state=%5BREDACTED%5D'));
  assert.ok(safe.includes('access_token=%5BREDACTED%5D'));
  assert.ok(safe.includes('refresh_token=%5BREDACTED%5D'));
  assert.ok(safe.includes('token_hash=%5BREDACTED%5D'));
  assert.ok(safe.includes('error=access_denied'));
  assert.ok(safe.includes('type=recovery'));
});

test('isAuthCallbackUrl and hasOAuthCallbackCredentials detect callback shapes accurately', () => {
  assert.equal(isAuthCallbackUrl('com.omnige.app://auth/callback?code=1'), true);
  assert.equal(isAuthCallbackUrl('omnige://auth/reset-password?token_hash=abc'), true);
  assert.equal(isAuthCallbackUrl('https://omnige.app/auth/callback#access_token=a&refresh_token=b'), true);
  assert.equal(isAuthCallbackUrl('omnige://chat/room-1'), false);

  assert.equal(
    hasOAuthCallbackCredentials({
      code: 'abc',
      tokenHash: null,
      accessToken: null,
      refreshToken: null,
      error: null,
      errorDescription: null,
      type: null,
    }),
    true
  );
  assert.equal(
    hasOAuthCallbackCredentials({
      code: null,
      tokenHash: null,
      accessToken: 'only-access',
      refreshToken: null,
      error: null,
      errorDescription: null,
      type: null,
    }),
    false
  );
  assert.equal(
    hasOAuthCallbackCredentials({
      code: null,
      tokenHash: null,
      accessToken: 'a',
      refreshToken: 'r',
      error: null,
      errorDescription: null,
      type: null,
    }),
    true
  );
  assert.equal(
    hasOAuthCallbackCredentials({
      code: null,
      tokenHash: null,
      accessToken: null,
      refreshToken: null,
      error: 'access_denied',
      errorDescription: null,
      type: null,
    }),
    true
  );
});

test('createPendingCallbackBuffer stages, deduplicates, consumes, and expires entries', () => {
  const buf = createPendingCallbackBuffer({ ttlMs: 1000, consumedTtlMs: 5000, maxConsumed: 10 });
  const url = 'com.omnige.app://auth/callback?code=one';

  assert.equal(buf.stage(url, 'capacitor-launchUrl', 100), true);
  // Duplicate staging while pending is ignored
  assert.equal(buf.stage(url, 'capacitor-appUrlOpen', 150), false);
  assert.equal(buf.peek(200)?.url, url);
  assert.equal(buf.isConsumed(url, 200), false);

  // Consume marks it consumed and prevents replay
  const consumed = buf.consume(undefined, 300);
  assert.equal(consumed?.url, url);
  assert.equal(buf.peek(350), null);
  assert.equal(buf.isConsumed(url, 350), true);
  assert.equal(buf.stage(url, 'capacitor-appUrlOpen', 400), false);

  // Once consumed TTL passes, same URL can be staged again
  assert.equal(buf.isConsumed(url, 5400), false);
  assert.equal(buf.stage(url, 'retry', 5400), true);

  // Pending entry expires after ttlMs
  assert.equal(buf.peek(6500), null);
});

test('decideResumeRecoveryAction handles authenticated, pending callback, cancel/return, timeout, and idle states', () => {
  const now = 100_000;
  const nativeFlow: PendingOAuthFlowState = {
    provider: 'google',
    mode: 'native',
    startedAt: now - 5_000,
  };
  const expiredFlow: PendingOAuthFlowState = {
    provider: 'github',
    mode: 'native',
    startedAt: now - OAUTH_PENDING_TIMEOUT_MS - 1,
  };
  const popupFlow: PendingOAuthFlowState = {
    provider: 'discord',
    mode: 'popup',
    startedAt: now - 5_000,
  };

  assert.equal(
    decideResumeRecoveryAction({
      flow: nativeFlow,
      hasSession: true,
      hasPendingCallback: false,
      now,
    }),
    'authenticated'
  );
  assert.equal(
    decideResumeRecoveryAction({
      flow: null,
      hasSession: false,
      hasPendingCallback: false,
      now,
    }),
    'none'
  );
  assert.equal(
    decideResumeRecoveryAction({
      flow: nativeFlow,
      hasSession: false,
      hasPendingCallback: true,
      now,
    }),
    'await-callback'
  );
  assert.equal(
    decideResumeRecoveryAction({
      flow: nativeFlow,
      hasSession: false,
      hasPendingCallback: false,
      now,
    }),
    'cancelled-or-returned'
  );
  assert.equal(
    decideResumeRecoveryAction({
      flow: expiredFlow,
      hasSession: false,
      hasPendingCallback: false,
      now,
    }),
    'timed-out'
  );
  assert.equal(
    decideResumeRecoveryAction({
      flow: popupFlow,
      hasSession: false,
      hasPendingCallback: false,
      now,
    }),
    'none'
  );
});

test('parsePendingOAuthFlow validates shape and expiry cleanly', () => {
  const now = 200_000;
  const valid = JSON.stringify({
    provider: 'github',
    mode: 'native',
    startedAt: now - 10_000,
    url: 'https://example.supabase.co/auth/v1/authorize',
    popupBlocked: false,
  });

  const parsed = parsePendingOAuthFlow(valid, now);
  assert.ok(parsed);
  assert.equal(parsed.provider, 'github');
  assert.equal(parsed.mode, 'native');
  assert.equal(isPendingOAuthFlowExpired(parsed, now), false);

  assert.equal(parsePendingOAuthFlow('{bad json', now), null);
  assert.equal(
    parsePendingOAuthFlow(
      JSON.stringify({ provider: 'unknown', mode: 'native', startedAt: now }),
      now
    ),
    null
  );
  assert.equal(
    parsePendingOAuthFlow(
      JSON.stringify({
        provider: 'google',
        mode: 'native',
        startedAt: now - OAUTH_PENDING_TIMEOUT_MS - 120_000,
      }),
      now
    ),
    null
  );
});

test('formatOAuthErrorMessage returns friendly localized Chinese errors', () => {
  assert.equal(
    formatOAuthErrorMessage('access_denied', 'User denied access'),
    '未完成授权或已取消，可重新发起登录'
  );
  assert.equal(
    formatOAuthErrorMessage('invalid_grant', 'code verifier not found'),
    '授权凭据已过期或已使用，请返回登录页重新发起登录'
  );
  assert.equal(
    formatOAuthErrorMessage(null, 'request timeout'),
    '网络波动或授权校验超时，请检查网络后重试'
  );
  assert.equal(
    formatOAuthErrorMessage('server_error', 'Custom+error+message'),
    'Custom error message'
  );
});

test('buildCleanedCallbackPath removes OAuth secrets and error params while preserving non-auth params', () => {
  const cleaned = buildCleanedCallbackPath(
    '/auth/callback',
    '?code=abc&state=xyz&error=access_denied&error_description=cancelled&next=%2Ffeed',
    '#access_token=a&refresh_token=b&section=top'
  );
  assert.equal(cleaned, '/auth/callback?next=%2Ffeed#section=top');

  const fullyCleaned = buildCleanedCallbackPath(
    '/auth/callback',
    '?code=abc&error_code=otp_expired',
    '#token_hash=zzz'
  );
  assert.equal(fullyCleaned, '/auth/callback');
});
