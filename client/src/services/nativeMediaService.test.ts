import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMediaPositionState,
  getBackgroundRestrictionNotice,
  isReliableBackgroundPlatform,
  normalizeNativeArtworkUrl,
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

test('normalizeNativeArtworkUrl cleans protocol-relative, localhost, and data URLs safely', () => {
  assert.equal(normalizeNativeArtworkUrl('//i0.hdslb.com/bfs/archive/a.jpg'), 'https://i0.hdslb.com/bfs/archive/a.jpg');
  assert.equal(normalizeNativeArtworkUrl('/pwa-192x192.png'), '');
  assert.equal(normalizeNativeArtworkUrl('https://localhost/pwa-192x192.png'), '');
  assert.equal(normalizeNativeArtworkUrl('data:image/png;base64,AAA='), 'data:image/png;base64,AAA=');
  assert.equal(normalizeNativeArtworkUrl('https://p1.music.126.net/cover.jpg'), 'https://p1.music.126.net/cover.jpg');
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

  const withNativeAudio = sanitizeNativeMediaPayload({
    title: 'Song',
    artist: 'Artist',
    coverUrl: '//cdn.example.com/art.png',
    isPlaying: true,
    duration: 215,
    currentTime: 12,
    audioUrl: '//cdn.example.com/song.mp3',
    useNativeAudio: true,
    forceReloadAudio: true,
  });
  assert.equal(withNativeAudio.coverUrl, 'https://cdn.example.com/art.png');
  assert.equal(withNativeAudio.audioUrl, 'https://cdn.example.com/song.mp3');
  assert.equal(withNativeAudio.useNativeAudio, true);
  assert.equal(withNativeAudio.forceReloadAudio, true);
});
