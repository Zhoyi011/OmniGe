// client/src/constants/externalLinks.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOXIANGGE_URL,
  TRUSTED_CUSTOM_SCHEMES,
  buildSafeExternalUrl,
  buildSafeCustomSchemeUrl,
  buildSafeNavigationUrl,
  isTrustedCustomSchemeUrl,
  getSafeOpenWindowArgs,
  openExternalUrlSafely,
  openExternalApp,
} from './externalLinks';

describe('externalLinks helpers', () => {
  it('exposes the canonical standalone MoXiangGe URL', () => {
    assert.equal(MOXIANGGE_URL, 'https://moxiangge.ai.studio');
  });

  it('allows https and http URLs and rejects unsafe schemes', () => {
    assert.equal(
      buildSafeExternalUrl('https://moxiangge.ai.studio'),
      'https://moxiangge.ai.studio/'
    );
    assert.equal(buildSafeExternalUrl('http://localhost:3000'), 'http://localhost:3000/');
    assert.equal(buildSafeExternalUrl('javascript:alert(1)'), null);
    assert.equal(buildSafeExternalUrl('data:text/html,<script>'), null);
    assert.equal(buildSafeExternalUrl('not-a-url'), null);
  });

  it('validates trusted custom schemes whitelist and rejects untrusted schemes', () => {
    assert.ok(TRUSTED_CUSTOM_SCHEMES.includes('omnige'));
    assert.ok(TRUSTED_CUSTOM_SCHEMES.includes('wanwuge'));
    assert.ok(TRUSTED_CUSTOM_SCHEMES.includes('moxiangge'));
    assert.ok(TRUSTED_CUSTOM_SCHEMES.includes('com.omnige.app'));

    assert.equal(isTrustedCustomSchemeUrl('omnige://room/123'), true);
    assert.equal(isTrustedCustomSchemeUrl('wanwuge://persona/abc'), true);
    assert.equal(isTrustedCustomSchemeUrl('moxiangge://book/1'), true);
    assert.equal(buildSafeCustomSchemeUrl('evilscheme://hack'), null);
    assert.equal(buildSafeCustomSchemeUrl('javascript:alert(1)'), null);
    assert.equal(buildSafeCustomSchemeUrl('omnige://'), null);
    assert.equal(buildSafeCustomSchemeUrl('omnige://bad url'), null);

    assert.deepEqual(buildSafeNavigationUrl('moxiangge://book/1'), {
      url: 'moxiangge://book/1',
      isCustomScheme: true,
    });
    assert.deepEqual(buildSafeNavigationUrl('omnige.ai.studio/chat'), {
      url: 'https://omnige.ai.studio/chat',
      isCustomScheme: false,
    });
    assert.equal(buildSafeNavigationUrl('javascript:alert(1)'), null);
    assert.equal(buildSafeNavigationUrl('unknownapp://foo'), null);
  });

  it('builds safe window.open arguments with noopener,noreferrer', () => {
    const args = getSafeOpenWindowArgs(MOXIANGGE_URL);
    assert.deepEqual(args, ['https://moxiangge.ai.studio/', '_blank', 'noopener,noreferrer']);
    assert.equal(getSafeOpenWindowArgs('javascript:void(0)'), null);
  });

  it('opens safely without passing noopener feature and clears popup.opener', () => {
    const calls: Array<{ url: string; target?: string; features?: string }> = [];
    const mockPopup: { opener: unknown; closed: boolean } = { opener: 'keep', closed: false };

    const ok = openExternalApp(MOXIANGGE_URL, (url, target, features) => {
      calls.push({ url, target, features });
      return mockPopup;
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      url: 'https://moxiangge.ai.studio/',
      target: '_blank',
      features: undefined,
    });
    assert.equal(mockPopup.opener, null);

    const blocked = openExternalApp('javascript:alert(1)', (url, target, features) => {
      calls.push({ url, target, features });
      return mockPopup;
    });
    assert.equal(blocked, false);
    assert.equal(calls.length, 1);
  });

  it('reports blocked accurately when popup is null or immediately closed and uses anchor fallback on throw', () => {
    const nullResult = openExternalUrlSafely(MOXIANGGE_URL, () => null);
    assert.deepEqual(nullResult, {
      opened: false,
      blocked: true,
      url: 'https://moxiangge.ai.studio/',
    });

    const closedResult = openExternalUrlSafely(MOXIANGGE_URL, () => ({
      opener: 'parent',
      closed: true,
    }));
    assert.deepEqual(closedResult, {
      opened: false,
      blocked: true,
      url: 'https://moxiangge.ai.studio/',
    });

    let fallbackUrl: string | null = null;
    const fallbackResult = openExternalUrlSafely(
      MOXIANGGE_URL,
      () => {
        throw new Error('window.open threw');
      },
      (url) => {
        fallbackUrl = url;
      }
    );
    assert.deepEqual(fallbackResult, {
      opened: true,
      blocked: false,
      url: 'https://moxiangge.ai.studio/',
      usedFallback: true,
    });
    assert.equal(fallbackUrl, 'https://moxiangge.ai.studio/');
  });
});
