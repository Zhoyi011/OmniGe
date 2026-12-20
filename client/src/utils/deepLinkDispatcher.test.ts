// client/src/utils/deepLinkDispatcher.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseQRCode,
  generateQRUrl,
  sanitizeRouteSegment,
} from './qrProtocol';
import {
  parseDeepLink,
  createDeepLinkDeduplicator,
  dispatchDeepLinkUrl,
} from './deepLinkDispatcher';

describe('qrProtocol & deepLinkDispatcher', () => {
  it('preserves com.omnige.app://auth/callback OAuth redirect with query and hash', () => {
    const action = parseDeepLink(
      'com.omnige.app://auth/callback?code=abc123&next=/chat#access_token=xyz'
    );
    assert.ok(action);
    assert.equal(action.type, 'AUTH_CALLBACK');
    assert.equal(action.scheme, 'com.omnige.app');
    assert.equal(
      action.internalPath,
      '/auth/callback?code=abc123&next=/chat#access_token=xyz'
    );
    assert.equal(action.replaceHistory, true);
  });

  it('supports omnige:// primary scheme and wanwuge:// alias consistently', () => {
    const roomPrimary = parseDeepLink('omnige://room/room-42');
    const roomAlias = parseDeepLink('wanwuge://room/room-42');
    assert.equal(roomPrimary?.internalPath, '/chat/room-42');
    assert.equal(roomAlias?.internalPath, '/chat/room-42');
    assert.equal(roomPrimary?.type, 'ROOM_INVITE');
    assert.equal(roomAlias?.type, 'ROOM_INVITE');

    assert.equal(parseDeepLink('omnige://join/inv-99')?.internalPath, '/join/inv-99');
    assert.equal(parseDeepLink('wanwuge://user/p-123')?.internalPath, '/persona/p-123');
    assert.equal(parseDeepLink('omnige://persona/p-456')?.internalPath, '/persona/p-456');
    assert.equal(parseDeepLink('omnige://post/post-88')?.internalPath, '/feed?post=post-88');
    assert.equal(parseDeepLink('wanwuge://feed')?.internalPath, '/feed');
    assert.equal(parseDeepLink('omnige://private-chat/ai-1')?.internalPath, '/private-chat/ai-1');
    assert.equal(parseDeepLink('wanwuge://dm/ai-2')?.internalPath, '/private-chat/ai-2');
    assert.equal(parseDeepLink('omnige://voice-room/vr-1')?.internalPath, '/voice-room/vr-1');
    assert.equal(parseDeepLink('wanwuge://settings')?.internalPath, '/settings');
    assert.equal(parseDeepLink('omnige://app/share')?.internalPath, '/#download');
    assert.equal(parseDeepLink('wanwuge://download')?.internalPath, '/#download');
  });

  it('maps https OmniGe links to real App.tsx routes and ignores external links', () => {
    assert.equal(
      parseDeepLink('https://omnige.ai.studio/room/abc')?.internalPath,
      '/chat/abc'
    );
    assert.equal(
      parseDeepLink('https://omnige.ai.studio/user/u-7')?.internalPath,
      '/persona/u-7'
    );
    assert.equal(
      parseDeepLink('https://omnige.ai.studio/post/p-9')?.internalPath,
      '/feed?post=p-9'
    );
    assert.equal(parseDeepLink('https://omnige.ai.studio/download')?.internalPath, '/#download');
    assert.equal(parseDeepLink('https://omnige.ai.studio/chat?room=r-1')?.internalPath, '/chat/r-1');
    assert.equal(parseDeepLink('https://example.com/room/123'), null);
    assert.equal(parseQRCode('https://example.com/room/123').type, 'EXTERNAL_URL');
  });

  it('blocks malformed, path-traversal, and unsafe scheme URLs', () => {
    assert.equal(sanitizeRouteSegment('../admin'), null);
    assert.equal(sanitizeRouteSegment('a/b'), null);
    assert.equal(sanitizeRouteSegment('javascript:alert(1)'), null);
    assert.equal(sanitizeRouteSegment('id\nwithnewline'), null);

    assert.equal(parseDeepLink('omnige://room/../admin'), null);
    assert.equal(parseDeepLink('wanwuge://user/a%2Fb'), null);
    assert.equal(parseDeepLink('omnige://javascript:alert(1)'), null);
    assert.equal(parseDeepLink('javascript:alert(1)'), null);
    assert.equal(parseDeepLink('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(parseDeepLink('moxiangge://chapter/1'), null);
    assert.equal(parseDeepLink(''), null);
  });

  it('generates real aligned share URLs', () => {
    assert.ok(generateQRUrl('ROOM_INVITE', 'abc').endsWith('/chat/abc'));
    assert.ok(generateQRUrl('USER_PROFILE', 'p1').endsWith('/persona/p1'));
    assert.ok(generateQRUrl('POST_DETAIL', 'post1').endsWith('/feed?post=post1'));
    assert.ok(generateQRUrl('APP_SHARE').endsWith('/#download'));
  });

  it('deduplicates repeated cold/warm launch events and closes browser on auth callback', async () => {
    const dedupe = createDeepLinkDeduplicator(2000);
    const navCalls: Array<{ to: string; replace?: boolean }> = [];
    let closedCount = 0;

    const first = await dispatchDeepLinkUrl('com.omnige.app://auth/callback?code=1', {
      navigate: (to, options) => navCalls.push({ to, replace: options?.replace }),
      closeNativeBrowser: async () => {
        closedCount += 1;
      },
      shouldAccept: dedupe,
    });
    const duplicate = await dispatchDeepLinkUrl('com.omnige.app://auth/callback?code=1', {
      navigate: (to, options) => navCalls.push({ to, replace: options?.replace }),
      closeNativeBrowser: async () => {
        closedCount += 1;
      },
      shouldAccept: dedupe,
    });

    assert.equal(first, true);
    assert.equal(duplicate, false);
    assert.equal(closedCount, 1);
    assert.deepEqual(navCalls, [{ to: '/auth/callback?code=1', replace: true }]);
  });
});
