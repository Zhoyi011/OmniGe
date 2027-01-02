import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLyricsDocumentPipSupport,
  formatLyricsPipWindowTitle,
  resolveLyricsPipTrack,
  shouldAdvancePavilionFromAuthoritativeClock,
} from './lyricsPipHelpers';
import {
  projectAuthoritativePlaybackTime,
  shouldAutoAdvanceGlobalTrack,
} from './musicPlayerHelpers';

test('detectLyricsDocumentPipSupport strictly requires desktop secure context and API', () => {
  assert.deepEqual(
    detectLyricsDocumentPipSupport({
      hasWindow: true,
      isSecureContext: true,
      hasDocumentPipApi: true,
      isNative: false,
      isMobile: false,
    }),
    { supported: true }
  );

  assert.equal(
    detectLyricsDocumentPipSupport({
      hasWindow: true,
      isSecureContext: false,
      hasDocumentPipApi: true,
      isNative: false,
      isMobile: false,
    }).supported,
    false
  );

  assert.equal(
    detectLyricsDocumentPipSupport({
      hasWindow: true,
      isSecureContext: true,
      hasDocumentPipApi: false,
      isNative: false,
      isMobile: false,
    }).supported,
    false
  );

  assert.equal(
    detectLyricsDocumentPipSupport({
      hasWindow: true,
      isSecureContext: true,
      hasDocumentPipApi: true,
      isNative: false,
      isMobile: true,
    }).supported,
    false
  );

  assert.equal(
    detectLyricsDocumentPipSupport({
      hasWindow: true,
      isSecureContext: true,
      hasDocumentPipApi: true,
      isNative: true,
      isMobile: false,
    }).supported,
    false
  );
});

test('formatLyricsPipWindowTitle and resolveLyricsPipTrack keep playing track precedence and paused fallback', () => {
  assert.equal(formatLyricsPipWindowTitle('晴天'), '晴天 · 歌词小窗 · OmniGe');
  assert.equal(formatLyricsPipWindowTitle(''), '歌词小窗 · OmniGe');

  const pavilionPlaying = resolveLyricsPipTrack({
    pavilionTrack: {
      id: 'p1',
      title: '稻香',
      artist: '周杰伦',
      videoUrl: 'https://youtu.be/aaa',
      coverUrl: 'https://i.ytimg.com/vi/aaa/hqdefault.jpg',
      durationSeconds: 223,
    },
    pavilionIsPlaying: true,
    pavilionCurrentTime: 44,
    pavilionDuration: 223,
    playerTrack: { id: 'g1', title: '晴天', artist: '周杰伦', videoUrl: 'https://youtu.be/bbb' },
    playerIsPlaying: true,
  });
  assert.ok(pavilionPlaying);
  assert.equal(pavilionPlaying.source, 'pavilion');
  assert.equal(pavilionPlaying.isPlaying, true);
  assert.equal(pavilionPlaying.currentTime, 44);

  const globalPlayingOverridesPausedPavilion = resolveLyricsPipTrack({
    pavilionTrack: { id: 'p1', title: '稻香', videoUrl: 'https://youtu.be/aaa' },
    pavilionIsPlaying: false,
    playerTrack: {
      id: 'g1',
      title: '晴天',
      artist: '周杰伦',
      videoUrl: 'https://youtu.be/bbb',
      coverUrl: 'javascript:alert(1)',
    },
    playerIsPlaying: true,
    playerCurrentTime: 18,
    playerDuration: 269,
  });
  assert.ok(globalPlayingOverridesPausedPavilion);
  assert.equal(globalPlayingOverridesPausedPavilion.source, 'global');
  assert.equal(globalPlayingOverridesPausedPavilion.coverUrl, '');

  const pausedRetained = resolveLyricsPipTrack({
    pavilionTrack: { id: 'p1', title: '稻香', videoUrl: 'https://youtu.be/aaa' },
    pavilionIsPlaying: false,
  });
  assert.ok(pausedRetained);
  assert.equal(pausedRetained.isPlaying, false);
});

test('projectAuthoritativePlaybackTime and auto-advance helpers handle background tab throttling safely', () => {
  const projected = projectAuthoritativePlaybackTime({
    baseTime: 180,
    anchorAtMs: 1000,
    nowMs: 61000,
    isPlaying: true,
    duration: 210,
  });
  assert.equal(projected, 210);

  const pausedProjected = projectAuthoritativePlaybackTime({
    baseTime: 180,
    anchorAtMs: 1000,
    nowMs: 61000,
    isPlaying: false,
    duration: 210,
  });
  assert.equal(pausedProjected, 180);

  assert.equal(
    shouldAutoAdvanceGlobalTrack({
      queueLength: 2,
      isPlaying: true,
      explicitUserPause: false,
      isSwitchingTrack: false,
      currentTime: 209.6,
      duration: 210,
      advanceToken: 'track-1:0',
      lastAdvanceToken: '',
    }),
    true
  );

  // Explicit user pause MUST never auto-advance
  assert.equal(
    shouldAutoAdvanceGlobalTrack({
      queueLength: 2,
      isPlaying: true,
      explicitUserPause: true,
      isSwitchingTrack: false,
      currentTime: 210,
      duration: 210,
      advanceToken: 'track-1:0',
      lastAdvanceToken: '',
    }),
    false
  );

  // Duplicate token guard prevents skipping track 2
  assert.equal(
    shouldAutoAdvanceGlobalTrack({
      queueLength: 2,
      isPlaying: true,
      explicitUserPause: false,
      isSwitchingTrack: false,
      currentTime: 210,
      duration: 210,
      advanceToken: 'track-1:0',
      lastAdvanceToken: 'track-1:0',
    }),
    false
  );

  // Pavilion authoritative fallback catches frozen YT iframe time after tab switch
  assert.equal(
    shouldAdvancePavilionFromAuthoritativeClock({
      isPlaying: true,
      canControl: true,
      inFlight: false,
      smoothedTime: 195,
      authoritativeTime: 212,
      duration: 210,
      currentToken: '0:t1',
      lastAdvanceToken: '',
    }),
    true
  );
  assert.equal(
    shouldAdvancePavilionFromAuthoritativeClock({
      isPlaying: true,
      canControl: false,
      inFlight: false,
      smoothedTime: 210,
      authoritativeTime: 212,
      duration: 210,
      currentToken: '0:t1',
      lastAdvanceToken: '',
    }),
    false
  );
});
