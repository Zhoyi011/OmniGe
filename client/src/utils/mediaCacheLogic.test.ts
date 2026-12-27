import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompressedCacheKey,
  buildMediaCacheKey,
  canServeCachedMedia,
  canStoreMediaCacheEntry,
  selectLruEvictionKeys,
  shouldDebounceTouch,
} from './mediaCacheLogic';

const SAFE_WEBP_DATA_URL = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4';

test('canStoreMediaCacheEntry rejects SVG, oversized items, pending, and unpermitted blocked items', () => {
  assert.equal(
    canStoreMediaCacheEntry({
      mimeType: 'image/webp',
      dataUrl: SAFE_WEBP_DATA_URL,
      byteSize: 20_000,
      moderationStatus: 'safe',
    }),
    true
  );

  assert.equal(
    canStoreMediaCacheEntry({
      mimeType: 'image/svg+xml',
      dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
      byteSize: 500,
      moderationStatus: 'safe',
    }),
    false
  );

  assert.equal(
    canStoreMediaCacheEntry({
      mimeType: 'image/webp',
      dataUrl: SAFE_WEBP_DATA_URL,
      byteSize: 700 * 1024,
      moderationStatus: 'warning',
    }),
    false
  );

  assert.equal(
    canStoreMediaCacheEntry({
      mimeType: 'image/webp',
      dataUrl: SAFE_WEBP_DATA_URL,
      byteSize: 20_000,
      moderationStatus: 'blocked',
      isHighSensitive: false,
    }),
    false
  );

  assert.equal(
    canStoreMediaCacheEntry({
      mimeType: 'image/webp',
      dataUrl: SAFE_WEBP_DATA_URL,
      byteSize: 20_000,
      moderationStatus: 'blocked',
      isHighSensitive: true,
    }),
    true
  );
});

test('canServeCachedMedia enforces live moderation, room policy toggle, recall, and user scoping', () => {
  const now = 1_700_000_000_000;
  const highSensEntry = {
    dataUrl: SAFE_WEBP_DATA_URL,
    mimeType: 'image/webp',
    moderationStatus: 'blocked' as const,
    isHighSensitive: true,
    expiresAt: now + 100_000,
  };

  // 群开启高敏感开关时允许命中，但关闭开关时必须立即拒绝并标记淘汰
  assert.equal(
    canServeCachedMedia(highSensEntry, { roomAllowsSensitive: true, now }).allowed,
    true
  );
  const tightened = canServeCachedMedia(highSensEntry, { roomAllowsSensitive: false, now });
  assert.equal(tightened.allowed, false);
  assert.equal(tightened.shouldEvict, true);

  // 已撤回消息禁止继续从缓存读取
  const recalled = canServeCachedMedia(
    { ...highSensEntry, moderationStatus: 'safe', isHighSensitive: false },
    { liveIsRecalled: true, now }
  );
  assert.equal(recalled.allowed, false);
  assert.equal(recalled.shouldEvict, true);

  // 私密/个人作用域仅匹配当前登录用户
  const privateEntry = {
    dataUrl: SAFE_WEBP_DATA_URL,
    mimeType: 'image/webp',
    moderationStatus: 'warning' as const,
    isPrivateOrPersonal: true,
    userId: 'user-a',
    expiresAt: now + 100_000,
  };
  assert.equal(canServeCachedMedia(privateEntry, { currentUserId: 'user-a', now }).allowed, true);
  assert.equal(canServeCachedMedia(privateEntry, { currentUserId: 'user-b', now }).allowed, false);
  assert.equal(canServeCachedMedia(privateEntry, { currentUserId: null, now }).allowed, false);
});

test('selectLruEvictionKeys removes expired entries first and evicts oldest accessed records on quota overflow', () => {
  const now = 10_000;
  const toDelete = selectLruEvictionKeys(
    [
      { cacheKey: 'expired', byteSize: 100, lastAccessedAt: 9000, expiresAt: 5000 },
      { cacheKey: 'oldest', byteSize: 400, lastAccessedAt: 1000, expiresAt: 50_000 },
      { cacheKey: 'middle', byteSize: 400, lastAccessedAt: 2000, expiresAt: 50_000 },
      { cacheKey: 'newest', byteSize: 400, lastAccessedAt: 8000, expiresAt: 50_000 },
    ],
    400,
    now,
    { maxBytes: 1000, maxEntries: 3 }
  );

  assert.deepEqual(toDelete, ['expired', 'oldest', 'middle']);
});

test('cache key builders and touch debounce behave deterministically', () => {
  assert.equal(buildCompressedCacheKey('abc'), 'cmp::abc');
  const k1 = buildMediaCacheKey({ sourceKey: 'https://example.com/a.webp', roomId: 'r1' });
  const k2 = buildMediaCacheKey({ sourceKey: 'https://example.com/a.webp', roomId: 'r1' });
  assert.equal(k1, k2);
  assert.equal(shouldDebounceTouch(9500, 10000, 1000), true);
  assert.equal(shouldDebounceTouch(8000, 10000, 1000), false);
});
