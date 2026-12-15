import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMediaPositionState,
  getBackgroundRestrictionNotice,
  isReliableBackgroundPlatform,
  sanitizeNativeMediaPayload,
} from './nativeMediaService.ts';

test('isReliableBackgroundPlatform distinguishes direct audio from embedded web players', () => {
  assert.equal(isReliableBackgroundPlatform('audio'), true);
  assert.equal(isReliableBackgroundPlatform('youtube'), false);
  assert.equal(isReliableBackgroundPlatform('bilibili'), false);
  assert.equal(isReliableBackgroundPlatform('netease'), false);
  assert.equal(isReliableBackgroundPlatform('spotify'), false);
});

test('getBackgroundRestrictionNotice returns warning only for restricted embed sources', () => {
  assert.equal(getBackgroundRestrictionNotice('audio'), null);
  const ytNotice = getBackgroundRestrictionNotice('youtube');
  assert.ok(ytNotice && ytNotice.includes('YouTube'));
});

test('clampMediaPositionState guards MediaSession setPositionState inputs', () => {
  assert.equal(clampMediaPositionState(10, 0), null);
  assert.equal(clampMediaPositionState(10, Number.NaN), null);
  assert.deepEqual(clampMediaPositionState(-5, 120), {
    duration: 120,
    position: 0,
    playbackRate: 1,
  });
  assert.deepEqual(clampMediaPositionState(250, 120, 0), {
    duration: 120,
    position: 120,
    playbackRate: 1,
  });
});

test('sanitizeNativeMediaPayload populates safe defaults for Android foreground service', () => {
  const sanitized = sanitizeNativeMediaPayload({
    title: '  ',
    artist: '',
    album: '',
    coverUrl: ' https://example.com/a.jpg ',
    isPlaying: true,
    duration: -10,
    currentTime: -3,
  });
  assert.deepEqual(sanitized, {
    title: '万物阁音乐',
    artist: '正在播放',
    album: '万物阁',
    coverUrl: 'https://example.com/a.jpg',
    isPlaying: true,
    duration: 0,
    currentTime: 0,
  });
});
