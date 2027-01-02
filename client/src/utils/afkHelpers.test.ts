import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFK_LAYER_Z_INDEX,
  classifyAfkBackdropTone,
  computeAfkProgressPercent,
  computeAverageLuminanceFromPixels,
  findActiveAfkLyricIndex,
  formatAfkClock,
  getAfkGlassSurfaceTokens,
  hasDisplayableAfkLyrics,
  isSafeAfkCoverUrl,
  resolveAfkEscapeAction,
  resolveAfkPlayingTrack,
} from './afkHelpers';

test('AFK_LAYER_Z_INDEX stays strictly ordered above all app layers', () => {
  assert.ok(AFK_LAYER_Z_INDEX.OVERLAY >= 99990);
  assert.ok(AFK_LAYER_Z_INDEX.CONTENT > AFK_LAYER_Z_INDEX.OVERLAY);
  assert.ok(AFK_LAYER_Z_INDEX.STATUS_CONTAINER > AFK_LAYER_Z_INDEX.CONTENT);
  assert.ok(AFK_LAYER_Z_INDEX.STATUS_BUTTON > AFK_LAYER_Z_INDEX.STATUS_CONTAINER);
  assert.ok(AFK_LAYER_Z_INDEX.STATUS_MENU > AFK_LAYER_Z_INDEX.STATUS_BUTTON);
});

test('resolveAfkEscapeAction exits immediately when password is disabled regardless of panel state', () => {
  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: false,
      afkPasswordEnabled: false,
      showUI: false,
      showPasswordField: false,
    }),
    'ignore'
  );

  // Key bugfix: pressing Escape while UI panel is open without password MUST exit
  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: false,
      showUI: true,
      showPasswordField: false,
    }),
    'exit'
  );

  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: false,
      showUI: false,
      showPasswordField: false,
    }),
    'exit'
  );

  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: false,
      showUI: true,
      showPasswordField: false,
      isMusicMode: true,
    }),
    'exit'
  );
});

test('resolveAfkEscapeAction never bypasses password protection', () => {
  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: true,
      showUI: true,
      showPasswordField: true,
    }),
    'hide_password'
  );

  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: true,
      showUI: true,
      showPasswordField: false,
    }),
    'hide_ui'
  );

  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: true,
      showUI: false,
      showPasswordField: false,
    }),
    'show_unlock_ui'
  );

  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: true,
      showUI: true,
      showPasswordField: false,
      isMusicMode: true,
    }),
    'hide_ui'
  );

  assert.equal(
    resolveAfkEscapeAction({
      shouldRenderAFK: true,
      afkPasswordEnabled: true,
      showUI: false,
      showPasswordField: false,
      isMusicMode: true,
    }),
    'show_unlock_ui'
  );
});

test('resolveAfkPlayingTrack prefers actively playing Music Pavilion track over global player and returns null when paused', () => {
  const paused = resolveAfkPlayingTrack({
    pavilionTrack: { id: 'p1', title: '海屿你', artist: '马也', videoUrl: 'https://youtu.be/abc' },
    pavilionIsPlaying: false,
    playerTrack: { id: 'g1', title: '晴天', artist: '周杰伦', videoUrl: 'https://youtu.be/def' },
    playerIsPlaying: false,
  });
  assert.equal(paused, null);

  const pavilionActive = resolveAfkPlayingTrack({
    pavilionTrack: {
      id: 'p1',
      title: '海屿你',
      artist: '马也',
      coverUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
      videoUrl: 'https://youtu.be/abc',
      platform: 'youtube',
      durationSeconds: 240,
    },
    pavilionIsPlaying: true,
    pavilionCurrentTime: 62.5,
    pavilionDuration: 240,
    playerTrack: {
      id: 'g1',
      title: '晴天',
      artist: '周杰伦',
      videoUrl: 'https://youtu.be/def',
    },
    playerIsPlaying: true,
  });
  assert.ok(pavilionActive);
  assert.equal(pavilionActive.source, 'pavilion');
  assert.equal(pavilionActive.title, '海屿你');
  assert.equal(pavilionActive.currentTime, 62.5);
  assert.equal(pavilionActive.duration, 240);
  assert.equal(pavilionActive.preloadedLyrics, null);

  const globalFallback = resolveAfkPlayingTrack({
    pavilionTrack: { id: 'p1', title: '海屿你', videoUrl: 'https://youtu.be/abc' },
    pavilionIsPlaying: false,
    playerTrack: {
      id: 'g1',
      title: '晴天',
      artist: '周杰伦',
      coverUrl: 'javascript:alert(1)',
      videoUrl: 'https://youtu.be/def',
      durationSeconds: 269,
    },
    playerIsPlaying: true,
    playerCurrentTime: 30,
    playerDuration: 269,
    playerLyrics: {
      status: 'synced',
      lines: [{ time: 10, text: '故事的小黄花' }],
      plainText: '故事的小黄花',
      normalizedTitle: '晴天 (Standard)',
    },
  });
  assert.ok(globalFallback);
  assert.equal(globalFallback.source, 'global');
  assert.equal(globalFallback.coverUrl, '');
  assert.equal(globalFallback.title, '晴天 (Standard)');
  assert.equal(hasDisplayableAfkLyrics(globalFallback.preloadedLyrics), true);
});

test('cover URL sanitization, progress calculation, clock formatting, and lyric tracking work safely', () => {
  assert.equal(isSafeAfkCoverUrl('https://cdn.example.com/a.jpg'), true);
  assert.equal(isSafeAfkCoverUrl('http://cdn.example.com/a.jpg'), true);
  assert.equal(isSafeAfkCoverUrl('data:image/svg+xml,<svg/>'), false);
  assert.equal(isSafeAfkCoverUrl('javascript:void(0)'), false);
  assert.equal(isSafeAfkCoverUrl(''), false);

  assert.equal(computeAfkProgressPercent(0, 0), 0);
  assert.equal(computeAfkProgressPercent(50, 200), 25);
  assert.equal(computeAfkProgressPercent(300, 200), 100);
  assert.equal(computeAfkProgressPercent(-10, 200), 0);

  assert.equal(formatAfkClock(0), '0:00');
  assert.equal(formatAfkClock(65.9), '1:05');
  assert.equal(formatAfkClock(Number.NaN), '0:00');

  const lines = [
    { time: 5, text: 'Line 1' },
    { time: 12, text: 'Line 2' },
    { time: 20, text: 'Line 3' },
  ];
  assert.equal(findActiveAfkLyricIndex(lines, 0), -1);
  assert.equal(findActiveAfkLyricIndex(lines, 4.85), 0);
  assert.equal(findActiveAfkLyricIndex(lines, 14), 1);
  assert.equal(findActiveAfkLyricIndex(lines, 99), 2);
  assert.equal(findActiveAfkLyricIndex([], 10), -1);

  assert.equal(hasDisplayableAfkLyrics({ status: 'loading', lines: [], plainText: '' }), false);
  assert.equal(hasDisplayableAfkLyrics({ status: 'static', lines: [], plainText: '   ' }), false);
  assert.equal(hasDisplayableAfkLyrics({ status: 'static', lines: [], plainText: '纯文本歌词' }), true);
});

test('backdrop luminance sampling and frosted-glass surface tokens adapt cleanly without orange styling', () => {
  assert.equal(computeAverageLuminanceFromPixels([]), null);
  assert.equal(computeAverageLuminanceFromPixels([255, 255, 255, 0]), null);

  const brightLum = computeAverageLuminanceFromPixels([245, 248, 255, 255, 230, 238, 245, 255]);
  assert.ok(brightLum !== null && brightLum > 0.9);
  assert.equal(classifyAfkBackdropTone(brightLum), 'light');

  const darkLum = computeAverageLuminanceFromPixels([15, 23, 42, 255, 30, 41, 59, 255]);
  assert.ok(darkLum !== null && darkLum < 0.25);
  assert.equal(classifyAfkBackdropTone(darkLum), 'dark');
  assert.equal(classifyAfkBackdropTone(null), 'dark');
  assert.equal(classifyAfkBackdropTone(Number.NaN), 'dark');

  const darkTokens = getAfkGlassSurfaceTokens('dark');
  const lightTokens = getAfkGlassSurfaceTokens('light');
  assert.ok(darkTokens.lockButton.includes('backdrop-blur'));
  assert.ok(lightTokens.lockButton.includes('backdrop-blur'));
  assert.ok(!darkTokens.lockButton.includes('orange'));
  assert.ok(!lightTokens.lockButton.includes('orange'));
  assert.ok(lightTokens.lockButton.includes('bg-slate-900/'));
  assert.ok(darkTokens.lockButton.includes('bg-white/'));
});
