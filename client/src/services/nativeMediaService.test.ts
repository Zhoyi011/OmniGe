import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNativeMediaSyncSignature,
  clampMediaPositionState,
  getBackgroundRestrictionNotice,
  isReliableBackgroundPlatform,
  normalizeNativeArtworkUrl,
  resolveEffectiveNativePlayingState,
  sanitizeNativeMediaPayload,
  shouldAcceptNativeMediaAction,
  shouldAcceptNativePlaybackState,
  shouldUseBrowserMediaSession,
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

test('sanitizeNativeMediaPayload populates safe defaults and sessionId for Android foreground service', () => {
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
    audioHeaders: { Referer: ' https://www.bilibili.com/ ', Empty: '   ' },
    useNativeAudio: true,
    forceReloadAudio: true,
    sessionId: 7.9,
  });
  assert.equal(withNativeAudio.coverUrl, 'https://cdn.example.com/art.png');
  assert.equal(withNativeAudio.audioUrl, 'https://cdn.example.com/song.mp3');
  assert.deepEqual(withNativeAudio.audioHeaders, { Referer: 'https://www.bilibili.com/' });
  assert.equal(withNativeAudio.useNativeAudio, true);
  assert.equal(withNativeAudio.forceReloadAudio, true);
  assert.equal(withNativeAudio.sessionId, 7);
});

test('shouldAcceptNativeMediaAction blocks stale stop/ended events that cause flash-and-close', () => {
  // Rejects stop from an older track session
  assert.equal(
    shouldAcceptNativeMediaAction({
      action: 'stop',
      eventSessionId: 2,
      activeSessionId: 3,
      hasActiveTrack: true,
      hasNativeSession: true,
      nowMs: 10_000,
      lastPlayStartedAtMs: 5_000,
    }),
    false
  );

  // Rejects un-tagged stop immediately after starting playback (defense against legacy bridge echo)
  assert.equal(
    shouldAcceptNativeMediaAction({
      action: 'stop',
      eventSessionId: undefined,
      activeSessionId: 3,
      hasActiveTrack: true,
      hasNativeSession: true,
      nowMs: 5_300,
      lastPlayStartedAtMs: 5_000,
    }),
    false
  );

  // Rejects stop when no native session is active (e.g., external track or idle)
  assert.equal(
    shouldAcceptNativeMediaAction({
      action: 'stop',
      eventSessionId: 3,
      activeSessionId: 3,
      hasActiveTrack: true,
      hasNativeSession: false,
      nowMs: 10_000,
      lastPlayStartedAtMs: 5_000,
    }),
    false
  );

  // Accepts legitimate user stop matching active session
  assert.equal(
    shouldAcceptNativeMediaAction({
      action: 'stop',
      eventSessionId: 3,
      activeSessionId: 3,
      hasActiveTrack: true,
      hasNativeSession: true,
      nowMs: 5_200,
      lastPlayStartedAtMs: 5_000,
    }),
    true
  );

  // Rejects stale ended from previous track
  assert.equal(
    shouldAcceptNativeMediaAction({
      action: 'ended',
      eventSessionId: 1,
      activeSessionId: 2,
      hasActiveTrack: true,
      hasNativeSession: true,
      nowMs: 9_000,
      lastPlayStartedAtMs: 8_500,
    }),
    false
  );
});

test('shouldAcceptNativePlaybackState rejects stale session updates and idle states', () => {
  assert.equal(
    shouldAcceptNativePlaybackState({
      eventSessionId: 1,
      activeSessionId: 2,
      hasActiveTrack: true,
    }),
    false
  );
  assert.equal(
    shouldAcceptNativePlaybackState({
      eventSessionId: 2,
      activeSessionId: 2,
      hasActiveTrack: false,
    }),
    false
  );
  assert.equal(
    shouldAcceptNativePlaybackState({
      eventSessionId: 2,
      activeSessionId: 2,
      hasActiveTrack: true,
    }),
    true
  );
});

test('buildNativeMediaSyncSignature ignores currentTime-only ticks and detects track/play changes', () => {
  const sig1 = buildNativeMediaSyncSignature({
    title: 'Song A',
    artist: 'Artist',
    coverUrl: 'https://cdn.example.com/a.jpg',
    isPlaying: true,
    duration: 210,
    currentTime: 5,
    useNativeAudio: false,
    sessionId: 4,
  });
  const sig2 = buildNativeMediaSyncSignature({
    title: 'Song A',
    artist: 'Artist',
    coverUrl: 'https://cdn.example.com/a.jpg',
    isPlaying: true,
    duration: 210,
    currentTime: 48,
    useNativeAudio: false,
    sessionId: 4,
  });
  const sigPaused = buildNativeMediaSyncSignature({
    title: 'Song A',
    artist: 'Artist',
    coverUrl: 'https://cdn.example.com/a.jpg',
    isPlaying: false,
    duration: 210,
    currentTime: 48,
    useNativeAudio: false,
    sessionId: 4,
  });

  assert.equal(sig1, sig2);
  assert.notEqual(sig1, sigPaused);
});

test('shouldUseBrowserMediaSession delegates native sessions solely to OmniGeMediaSession', () => {
  assert.equal(shouldUseBrowserMediaSession({ isNative: true, hasActiveTrack: true }), false);
  assert.equal(shouldUseBrowserMediaSession({ isNative: true, hasActiveTrack: false }), false);
  assert.equal(shouldUseBrowserMediaSession({ isNative: false, hasActiveTrack: true }), true);
  assert.equal(shouldUseBrowserMediaSession({ isNative: false, hasActiveTrack: false }), false);
});

test('resolveEffectiveNativePlayingState shields embed playback from transient pause flips', () => {
  // Keeps playing state while buffering an active embed
  assert.equal(
    resolveEffectiveNativePlayingState({
      isPlaying: false,
      isBuffering: true,
      isEmbed: true,
      explicitUserPause: false,
      nowMs: 20_000,
      lastBackgroundTransitionAtMs: 0,
      lastPlayStartedAtMs: 5_000,
      wasPreviouslyPlaying: true,
    }),
    true
  );

  // Shields transient pause during Control Center pull-down / window focus change
  assert.equal(
    resolveEffectiveNativePlayingState({
      isPlaying: false,
      isBuffering: false,
      isEmbed: true,
      explicitUserPause: false,
      nowMs: 11_500,
      lastBackgroundTransitionAtMs: 10_000,
      lastPlayStartedAtMs: 2_000,
      wasPreviouslyPlaying: true,
    }),
    true
  );

  // Respects explicit user pause immediately even during transition
  assert.equal(
    resolveEffectiveNativePlayingState({
      isPlaying: false,
      isBuffering: true,
      isEmbed: true,
      explicitUserPause: true,
      nowMs: 11_500,
      lastBackgroundTransitionAtMs: 10_000,
      lastPlayStartedAtMs: 2_000,
      wasPreviouslyPlaying: true,
    }),
    false
  );

  // Allows genuine pause once transition window has elapsed and player is not buffering
  assert.equal(
    resolveEffectiveNativePlayingState({
      isPlaying: false,
      isBuffering: false,
      isEmbed: true,
      explicitUserPause: false,
      nowMs: 20_000,
      lastBackgroundTransitionAtMs: 10_000,
      lastPlayStartedAtMs: 2_000,
      wasPreviouslyPlaying: true,
    }),
    false
  );
});



