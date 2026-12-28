import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveRouteSkeletonLayout,
  layoutHasDesktopSidebar,
  getSkeletonTimingSpec,
  getSkeletonItemCount,
  createListContentSwapMotion,
} from './skeletonLayout.ts';

test('resolveRouteSkeletonLayout maps every list and standalone route accurately', () => {
  assert.equal(resolveRouteSkeletonLayout('/'), 'landing');
  assert.equal(resolveRouteSkeletonLayout('/login?redirect=/chat'), 'auth');
  assert.equal(resolveRouteSkeletonLayout('/chat'), 'chat');
  assert.equal(resolveRouteSkeletonLayout('/chat/room-1'), 'chat');
  assert.equal(resolveRouteSkeletonLayout('/private-chat/p-1'), 'chat');
  assert.equal(resolveRouteSkeletonLayout('/feed'), 'feed');
  assert.equal(resolveRouteSkeletonLayout('/home'), 'home');
  assert.equal(resolveRouteSkeletonLayout('/persona'), 'persona-list');
  assert.equal(resolveRouteSkeletonLayout('/persona/create'), 'persona-form');
  assert.equal(resolveRouteSkeletonLayout('/persona/abc'), 'persona-detail');
  assert.equal(resolveRouteSkeletonLayout('/shop'), 'shop');
  assert.equal(resolveRouteSkeletonLayout('/inventory'), 'inventory');
  assert.equal(resolveRouteSkeletonLayout('/emojis'), 'emojis');
  assert.equal(resolveRouteSkeletonLayout('/voice-rooms'), 'voice-rooms');
  assert.equal(resolveRouteSkeletonLayout('/voice-room/vr-1'), 'media-room-detail');
  assert.equal(resolveRouteSkeletonLayout('/music-pavilion'), 'music-pavilion-rooms');
  assert.equal(resolveRouteSkeletonLayout('/music-pavilion/mp-2'), 'media-room-detail');
  assert.equal(resolveRouteSkeletonLayout('/search?tab=room'), 'search');
  assert.equal(resolveRouteSkeletonLayout('/room/r-1/members'), 'members-list');
  assert.equal(resolveRouteSkeletonLayout('/room/r-1/pending'), 'pending-list');
  assert.equal(resolveRouteSkeletonLayout('/settings'), 'settings');
  assert.equal(resolveRouteSkeletonLayout('/admin/dashboard'), 'admin');
  assert.equal(resolveRouteSkeletonLayout('/unknown-page'), 'default');
});

test('resolveRouteSkeletonLayout falls back cleanly to explicit legacy variant', () => {
  assert.equal(resolveRouteSkeletonLayout(undefined, 'persona'), 'persona-list');
  assert.equal(resolveRouteSkeletonLayout(undefined, 'detail'), 'persona-detail');
  assert.equal(resolveRouteSkeletonLayout(undefined, 'media-rooms'), 'voice-rooms');
  assert.equal(resolveRouteSkeletonLayout(undefined, 'shop'), 'shop');
  assert.equal(resolveRouteSkeletonLayout(undefined, 'chat'), 'chat');
  assert.equal(resolveRouteSkeletonLayout(undefined, undefined), 'default');
});

test('layoutHasDesktopSidebar only enables sidebar for chat workspace and admin', () => {
  assert.equal(layoutHasDesktopSidebar('chat'), true);
  assert.equal(layoutHasDesktopSidebar('admin'), true);

  const standaloneLayouts = [
    'feed',
    'home',
    'persona-list',
    'persona-form',
    'persona-detail',
    'shop',
    'inventory',
    'emojis',
    'voice-rooms',
    'music-pavilion-rooms',
    'media-room-detail',
    'search',
    'members-list',
    'pending-list',
    'settings',
    'auth',
    'landing',
    'default',
  ] as const;

  for (const layout of standaloneLayouts) {
    assert.equal(layoutHasDesktopSidebar(layout), false, `${layout} must not render chat sidebar`);
  }
});

test('getSkeletonTimingSpec delays non-immediate route skeletons and respects reduced motion', () => {
  const delayed = getSkeletonTimingSpec({ immediate: false });
  assert.ok(delayed.delaySec >= 0.08 && delayed.delaySec <= 0.16);
  assert.ok(delayed.fadeInDurationSec > 0 && delayed.contentEnterDurationSec > 0);
  assert.ok(delayed.initialY > 0 && delayed.contentInitialY > 0);

  const immediate = getSkeletonTimingSpec({ immediate: true });
  assert.equal(immediate.delaySec, 0);
  assert.equal(immediate.initialY, 0);

  const reduced = getSkeletonTimingSpec({ immediate: false, reducedMotion: true });
  assert.equal(reduced.delaySec, 0);
  assert.equal(reduced.initialY, 0);
  assert.equal(reduced.contentInitialY, 0);
  assert.equal(reduced.exitY, 0);
});

test('getSkeletonItemCount matches balanced grid multiples for list pages', () => {
  assert.equal(getSkeletonItemCount('voice-rooms'), 6);
  assert.equal(getSkeletonItemCount('music-pavilion-rooms'), 6);
  assert.equal(getSkeletonItemCount('persona-list'), 6);
  assert.equal(getSkeletonItemCount('shop'), 8);
  assert.equal(getSkeletonItemCount('emojis'), 24);
  assert.ok(getSkeletonItemCount('feed') >= 2);
});

test('createListContentSwapMotion uses compositor-only opacity and y transforms', () => {
  const normal = createListContentSwapMotion(false);
  assert.equal(normal.content.animate.opacity, 1);
  assert.equal(normal.content.animate.y, 0);
  assert.ok(normal.content.initial.y > 0);

  const reduced = createListContentSwapMotion(true);
  assert.equal(reduced.content.initial.y, 0);
});
