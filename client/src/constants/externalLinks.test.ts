// client/src/constants/externalLinks.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOXIANGGE_URL,
  buildSafeExternalUrl,
  getSafeOpenWindowArgs,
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

  it('builds safe window.open arguments with noopener,noreferrer', () => {
    const args = getSafeOpenWindowArgs(MOXIANGGE_URL);
    assert.deepEqual(args, ['https://moxiangge.ai.studio/', '_blank', 'noopener,noreferrer']);
    assert.equal(getSafeOpenWindowArgs('javascript:void(0)'), null);
  });

  it('invokes opener with safe target and features and handles invalid input', () => {
    const calls: Array<{ url: string; target?: string; features?: string }> = [];
    const ok = openExternalApp(MOXIANGGE_URL, (url, target, features) => {
      calls.push({ url, target, features });
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      url: 'https://moxiangge.ai.studio/',
      target: '_blank',
      features: 'noopener,noreferrer',
    });

    const blocked = openExternalApp('javascript:alert(1)', (url, target, features) => {
      calls.push({ url, target, features });
    });
    assert.equal(blocked, false);
    assert.equal(calls.length, 1);
  });
});
