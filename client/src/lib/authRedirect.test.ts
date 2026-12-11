import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAuthRedirectUrl,
  getPasswordResetRedirectUrl,
  isEmbeddedIframe,
  parseOAuthCallbackParams,
  sanitizeInternalRedirectPath,
} from './authRedirect.ts';

test('getAuthRedirectUrl resolves web and Capacitor native callback URLs', () => {
  assert.equal(
    getAuthRedirectUrl({ origin: 'https://omnige.example.com/', isNative: false }),
    'https://omnige.example.com/auth/callback'
  );
  assert.equal(
    getAuthRedirectUrl({ isNative: true, scheme: 'com.omnige.app' }),
    'com.omnige.app://auth/callback'
  );
});

test('getPasswordResetRedirectUrl targets /auth/reset-password on web', () => {
  assert.equal(
    getPasswordResetRedirectUrl({ origin: 'https://omnige.example.com/', isNative: false }),
    'https://omnige.example.com/auth/reset-password'
  );
});

test('isEmbeddedIframe detects iframe and handles cross-origin access errors safely', () => {
  const sameObj = {};
  assert.equal(isEmbeddedIframe({ self: sameObj, top: sameObj }), false);
  assert.equal(isEmbeddedIframe({ self: {}, top: {} }), true);

  const restrictedWin = {};
  Object.defineProperty(restrictedWin, 'top', {
    get() {
      throw new Error('Blocked a frame with origin from accessing a cross-origin frame.');
    },
  });
  Object.defineProperty(restrictedWin, 'self', { value: restrictedWin });
  assert.equal(isEmbeddedIframe(restrictedWin), true);
  assert.equal(isEmbeddedIframe(undefined), false);
});

test('sanitizeInternalRedirectPath prevents open redirects', () => {
  assert.equal(sanitizeInternalRedirectPath('/chat?room=1'), '/chat?room=1');
  assert.equal(sanitizeInternalRedirectPath('https://evil.com'), '/chat');
  assert.equal(sanitizeInternalRedirectPath('//evil.com'), '/chat');
  assert.equal(sanitizeInternalRedirectPath('/\nevil'), '/chat');
});

test('parseOAuthCallbackParams parses PKCE code, token_hash, and hash tokens', () => {
  const pkce = parseOAuthCallbackParams('?code=pkce_123&type=signup');
  assert.equal(pkce.code, 'pkce_123');
  assert.equal(pkce.type, 'signup');

  const recovery = parseOAuthCallbackParams('?token_hash=hash_abc&type=recovery');
  assert.equal(recovery.tokenHash, 'hash_abc');
  assert.equal(recovery.type, 'recovery');

  const nativeDeepLink = parseOAuthCallbackParams(
    'com.omnige.app://auth/callback?code=dl_456#access_token=tok_1&refresh_token=ref_1'
  );
  assert.equal(nativeDeepLink.code, 'dl_456');
  assert.equal(nativeDeepLink.accessToken, 'tok_1');
  assert.equal(nativeDeepLink.refreshToken, 'ref_1');
});
