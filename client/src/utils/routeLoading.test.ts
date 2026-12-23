import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePathname,
  getRouteTransitionKey,
  getRouteSkeletonVariant,
  isChunkLoadError,
  shouldReloadForChunkError,
  createLazyWithRetry,
  shouldAllowIdlePrefetch,
  createRoutePrefetcher,
} from './routeLoading.ts';

test('normalizePathname cleans query, hash, and trailing slashes', () => {
  assert.equal(normalizePathname('/chat/?room=1#top'), '/chat');
  assert.equal(normalizePathname('/persona//create/'), '/persona/create');
  assert.equal(normalizePathname('/'), '/');
  assert.equal(normalizePathname('settings'), '/settings');
  assert.equal(normalizePathname(''), '/');
});

test('getRouteTransitionKey keeps chat workspace mounted across rooms', () => {
  assert.equal(getRouteTransitionKey('/chat'), 'chat-workspace');
  assert.equal(getRouteTransitionKey('/chat/room-123'), 'chat-workspace');
  assert.equal(getRouteTransitionKey('/private-chat/persona-9?tab=1'), 'chat-workspace');
  assert.equal(getRouteTransitionKey('/feed'), '/feed');
  assert.equal(getRouteTransitionKey('/voice-rooms'), '/voice-rooms');
  assert.equal(getRouteTransitionKey('/voice-room/vr-1'), '/voice-room/vr-1');
  assert.equal(getRouteTransitionKey('/persona/p-1'), '/persona/p-1');
});

test('getRouteSkeletonVariant maps all application routes to appropriate shells', () => {
  assert.equal(getRouteSkeletonVariant('/'), 'landing');
  assert.equal(getRouteSkeletonVariant('/login?redirect=/chat'), 'auth');
  assert.equal(getRouteSkeletonVariant('/register'), 'auth');
  assert.equal(getRouteSkeletonVariant('/auth/reset-password'), 'auth');
  assert.equal(getRouteSkeletonVariant('/onboarding'), 'auth');
  assert.equal(getRouteSkeletonVariant('/chat'), 'chat');
  assert.equal(getRouteSkeletonVariant('/chat/general'), 'chat');
  assert.equal(getRouteSkeletonVariant('/private-chat/123'), 'chat');
  assert.equal(getRouteSkeletonVariant('/feed'), 'feed');
  assert.equal(getRouteSkeletonVariant('/home'), 'home');
  assert.equal(getRouteSkeletonVariant('/persona'), 'persona');
  assert.equal(getRouteSkeletonVariant('/persona/create'), 'persona');
  assert.equal(getRouteSkeletonVariant('/persona/abc'), 'detail');
  assert.equal(getRouteSkeletonVariant('/shop'), 'shop');
  assert.equal(getRouteSkeletonVariant('/inventory'), 'shop');
  assert.equal(getRouteSkeletonVariant('/emojis'), 'shop');
  assert.equal(getRouteSkeletonVariant('/voice-rooms'), 'media-rooms');
  assert.equal(getRouteSkeletonVariant('/voice-room/1'), 'media-rooms');
  assert.equal(getRouteSkeletonVariant('/music-pavilion'), 'media-rooms');
  assert.equal(getRouteSkeletonVariant('/music-pavilion/2'), 'media-rooms');
  assert.equal(getRouteSkeletonVariant('/admin/dashboard'), 'admin');
  assert.equal(getRouteSkeletonVariant('/settings'), 'settings');
  assert.equal(getRouteSkeletonVariant('/group/g-1/settings'), 'settings');
  assert.equal(getRouteSkeletonVariant('/unknown/route'), 'default');
});

test('isChunkLoadError identifies browser and bundler dynamic import failures', () => {
  assert.equal(
    isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/Foo.js')),
    true
  );
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError({ name: 'ChunkLoadError', message: 'boom' }), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/style.css')), true);
  assert.equal(isChunkLoadError(new Error('Network timeout saving message')), false);
  assert.equal(isChunkLoadError(null), false);
});

test('shouldReloadForChunkError enforces one-time reload cooldown', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  assert.equal(shouldReloadForChunkError(mockStorage, 'k', 1000, 30_000), true);
  assert.equal(shouldReloadForChunkError(mockStorage, 'k', 5000, 30_000), false);
  assert.equal(shouldReloadForChunkError(mockStorage, 'k', 32_000, 30_000), true);
});

test('createLazyWithRetry retries transient failures and deduplicates concurrent calls', async () => {
  let attempts = 0;
  const fakeComp = () => null;
  const entry = createLazyWithRetry(
    async () => {
      attempts += 1;
      if (attempts < 2) {
        throw new Error('temporary network blip');
      }
      return { default: fakeComp };
    },
    { retries: 2, baseDelayMs: 1, reloadOnChunkError: false }
  );

  const [res1, res2] = await Promise.all([entry.preload(), entry.preload()]);
  assert.equal(res1.default, fakeComp);
  assert.equal(res2.default, fakeComp);
  assert.equal(attempts, 2);

  // Subsequent preload uses cached promise
  await entry.preload();
  assert.equal(attempts, 2);
});

test('createLazyWithRetry clears cache after exhausting retries so manual retry works', async () => {
  let calls = 0;
  const fakeComp = () => null;
  const entry = createLazyWithRetry(
    async () => {
      calls += 1;
      if (calls <= 2) {
        throw new Error('offline');
      }
      return { default: fakeComp };
    },
    { retries: 1, baseDelayMs: 1, reloadOnChunkError: false }
  );

  await assert.rejects(() => entry.preload(), /offline/);
  assert.equal(calls, 2);

  const recovered = await entry.preload();
  assert.equal(recovered.default, fakeComp);
  assert.equal(calls, 3);
});

test('shouldAllowIdlePrefetch respects saveData and slow connections', () => {
  assert.equal(shouldAllowIdlePrefetch(null), true);
  assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: '4g' }), true);
  assert.equal(shouldAllowIdlePrefetch({ saveData: true, effectiveType: '4g' }), false);
  assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: '2g' }), false);
  assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: 'slow-2g' }), false);
});

test('createRoutePrefetcher deduplicates rules, ignores external links, and retries failures', async () => {
  let chatCalls = 0;
  let feedCalls = 0;
  const prefetcher = createRoutePrefetcher([
    {
      id: 'chat',
      match: (p) => p === '/chat' || p.startsWith('/chat/'),
      preload: async () => {
        chatCalls += 1;
      },
    },
    {
      id: 'feed',
      match: (p) => p === '/feed',
      preload: async () => {
        feedCalls += 1;
        if (feedCalls === 1) throw new Error('transient');
      },
    },
  ]);

  await prefetcher.prefetchRoute('https://example.com/chat');
  assert.equal(chatCalls, 0);

  await Promise.all([
    prefetcher.prefetchRoute('/chat'),
    prefetcher.prefetchRoute('/chat/room-99'),
  ]);
  assert.equal(chatCalls, 1);
  assert.equal(prefetcher.hasPrefetched('/chat/other'), true);

  await prefetcher.prefetchRoute('/feed');
  assert.equal(feedCalls, 1);
  assert.equal(prefetcher.hasPrefetched('/feed'), false);

  await prefetcher.prefetchRoute('/feed');
  assert.equal(feedCalls, 2);
  assert.equal(prefetcher.hasPrefetched('/feed'), true);
});
