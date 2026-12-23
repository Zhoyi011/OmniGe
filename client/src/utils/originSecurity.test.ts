import test from 'node:test';
import assert from 'node:assert/strict';
import { isTrustedPostMessageOrigin } from './originSecurity.ts';

test('isTrustedPostMessageOrigin accepts exact HTTPS allowed domains and subdomains', () => {
  const yt = ['youtube.com', 'youtube-nocookie.com'];
  assert.equal(isTrustedPostMessageOrigin('https://www.youtube.com', yt), true);
  assert.equal(isTrustedPostMessageOrigin('https://youtube.com', yt), true);
  assert.equal(isTrustedPostMessageOrigin('https://www.youtube-nocookie.com', yt), true);
  assert.equal(isTrustedPostMessageOrigin('https://player.bilibili.com', ['bilibili.com']), true);
  assert.equal(isTrustedPostMessageOrigin('https://bilibili.com', ['bilibili.com']), true);
});

test('isTrustedPostMessageOrigin rejects spoofed prefix/suffix domains, non-HTTPS, and invalid origins', () => {
  const yt = ['youtube.com', 'youtube-nocookie.com'];
  assert.equal(isTrustedPostMessageOrigin('https://evil-youtube.com', yt), false);
  assert.equal(isTrustedPostMessageOrigin('https://youtube.com.evil.com', yt), false);
  assert.equal(isTrustedPostMessageOrigin('https://notyoutube.com', yt), false);
  assert.equal(isTrustedPostMessageOrigin('https://bilibili.com.attacker.example', ['bilibili.com']), false);
  assert.equal(isTrustedPostMessageOrigin('http://www.youtube.com', yt), false);
  assert.equal(isTrustedPostMessageOrigin('javascript:alert(1)', yt), false);
  assert.equal(isTrustedPostMessageOrigin('null', yt), false);
  assert.equal(isTrustedPostMessageOrigin('', yt), false);
});
