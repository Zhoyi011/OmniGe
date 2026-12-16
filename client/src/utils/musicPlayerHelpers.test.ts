import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPlayRejection,
  describeAudioMediaError,
  describeYouTubeErrorCode,
  resolveAdjacentTrackIndex,
  resolveToggleIntent,
  resolveTrackEmbedConfig,
  resolveYouTubeRetryStrategy,
  shouldAcceptAudioError,
  shouldExtendYouTubeAutoplayGrace,
  shouldRunEmbedProgressTimer,
  sortMusicSearchItemsByLyrics,
  upsertTrackIntoQueue,
} from './musicPlayerHelpers';

test('resolveTrackEmbedConfig handles direct audio streams and direct mp3 URLs', () => {
  const directAudio = resolveTrackEmbedConfig({
    platform: 'audio',
    videoUrl: 'https://cdn.example.com/song.mp3',
  });
  assert.deepEqual(directAudio, {
    kind: 'audio',
    key: 'audio-https://cdn.example.com/song.mp3',
    src: 'https://cdn.example.com/song.mp3',
    canExpandVideo: false,
    supportsJsPlaybackControl: true,
  });

  const taggedExternalMp3 = resolveTrackEmbedConfig({
    platform: 'external',
    videoUrl: 'https://cdn.example.com/track.m4a?token=123',
  });
  assert.equal(taggedExternalMp3?.kind, 'audio');
  assert.equal(taggedExternalMp3?.supportsJsPlaybackControl, true);
});

test('resolveTrackEmbedConfig handles YouTube http vs capacitor/tauri origins cleanly', () => {
  const webCfg = resolveTrackEmbedConfig(
    {
      platform: 'youtube',
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    },
    'https://omnige.app'
  );
  assert.equal(webCfg?.kind, 'iframe');
  assert.equal(webCfg?.key, 'yt-dQw4w9WgXcQ');
  assert.match(webCfg?.src || '', /origin=https%3A%2F%2Fomnige\.app/);
  assert.equal(webCfg?.canExpandVideo, true);
  assert.equal(webCfg?.supportsJsPlaybackControl, true);

  const capCfg = resolveTrackEmbedConfig(
    {
      platform: 'youtube',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    },
    'capacitor://localhost'
  );
  assert.equal(capCfg?.kind, 'iframe');
  assert.doesNotMatch(capCfg?.src || '', /origin=/);
});

test('resolveTrackEmbedConfig resolves Bilibili, NetEase, Spotify, SoundCloud, and external fallbacks', () => {
  const bili = resolveTrackEmbedConfig({
    platform: 'bilibili',
    videoUrl: 'https://www.bilibili.com/video/BV1GJ411x7h7',
  });
  assert.equal(bili?.kind, 'iframe');
  assert.equal(bili?.key, 'bili-BV1GJ411x7h7');
  assert.match(bili?.src || '', /player\.bilibili\.com\/player\.html\?bvid=BV1GJ411x7h7/);

  const neteasePath = resolveTrackEmbedConfig({
    platform: 'netease',
    videoUrl: 'https://music.163.com/#/song/186016',
  });
  assert.equal(neteasePath?.kind, 'iframe');
  assert.match(neteasePath?.src || '', /id=186016/);

  const spotify = resolveTrackEmbedConfig({
    platform: 'spotify',
    videoUrl: 'https://open.spotify.com/intl-zh/track/4uLU6hMCjMI75M1A2tKUQC',
  });
  assert.equal(spotify?.kind, 'iframe');
  assert.equal(spotify?.src, 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC');

  const soundcloud = resolveTrackEmbedConfig({
    platform: 'soundcloud',
    videoUrl: 'https://soundcloud.com/artist/demo-track',
  });
  assert.equal(soundcloud?.kind, 'iframe');
  assert.match(soundcloud?.src || '', /w\.soundcloud\.com\/player/);

  const qq = resolveTrackEmbedConfig({
    platform: 'qqmusic',
    videoUrl: 'https://y.qq.com/n/ryqq/songDetail/001',
  });
  assert.equal(qq?.kind, 'external');
  assert.equal(qq?.canExpandVideo, false);
});

test('resolveToggleIntent trusts actual <audio> DOM paused/ended state over stale React state', () => {
  assert.equal(
    resolveToggleIntent({
      embedKind: 'audio',
      isPlayingState: true,
      audioPaused: true,
      audioEnded: false,
    }),
    'play'
  );
  assert.equal(
    resolveToggleIntent({
      embedKind: 'audio',
      isPlayingState: false,
      audioPaused: false,
      audioEnded: false,
    }),
    'pause'
  );
  assert.equal(
    resolveToggleIntent({
      embedKind: 'audio',
      isPlayingState: true,
      audioPaused: false,
      audioEnded: true,
    }),
    'play'
  );
  assert.equal(
    resolveToggleIntent({
      embedKind: 'iframe',
      isPlayingState: false,
    }),
    'play'
  );
  assert.equal(
    resolveToggleIntent({
      embedKind: 'external',
      isPlayingState: false,
    }),
    'external'
  );
});

test('shouldAcceptAudioError ignores reset/switch events and non-audio tracks', () => {
  assert.equal(
    shouldAcceptAudioError({
      isSwitchingTrack: true,
      activePlatform: 'audio',
      hasSrcAttribute: true,
      embedKind: 'audio',
    }),
    false
  );
  assert.equal(
    shouldAcceptAudioError({
      isSwitchingTrack: false,
      activePlatform: 'audio',
      hasSrcAttribute: false,
      embedKind: 'audio',
    }),
    false
  );
  assert.equal(
    shouldAcceptAudioError({
      isSwitchingTrack: false,
      activePlatform: 'youtube',
      hasSrcAttribute: true,
      embedKind: 'iframe',
    }),
    false
  );
  assert.equal(
    shouldAcceptAudioError({
      isSwitchingTrack: false,
      activePlatform: 'audio',
      hasSrcAttribute: true,
      embedKind: 'audio',
    }),
    true
  );
});

test('error classifiers and progress timer guards return clear feedback', () => {
  assert.match(describeAudioMediaError(2), /网络异常/);
  assert.match(describeAudioMediaError(4), /失效|限制/);
  assert.match(describeYouTubeErrorCode(150), /禁止站外嵌入/);

  assert.deepEqual(classifyPlayRejection(Object.assign(new Error('aborted'), { name: 'AbortError' })), {
    kind: 'aborted',
    userMessage: null,
  });
  assert.equal(
    classifyPlayRejection(Object.assign(new Error('not allowed'), { name: 'NotAllowedError' })).kind,
    'autoplay_blocked'
  );
  assert.equal(
    classifyPlayRejection(Object.assign(new Error('no supported source'), { name: 'NotSupportedError' })).kind,
    'unsupported'
  );

  assert.equal(shouldRunEmbedProgressTimer('iframe'), true);
  assert.equal(shouldRunEmbedProgressTimer('iframe', { isBuffering: true }), false);
  assert.equal(
    shouldRunEmbedProgressTimer('iframe', { platform: 'youtube', hasConfirmedRemotePlay: false }),
    false
  );
  assert.equal(
    shouldRunEmbedProgressTimer('iframe', {
      platform: 'youtube',
      hasConfirmedRemotePlay: true,
      isBuffering: false,
    }),
    true
  );
  assert.equal(shouldRunEmbedProgressTimer('audio'), false);
  assert.equal(shouldRunEmbedProgressTimer('external'), false);
});

test('queue helpers upsert tracks without duplicates and resolve circular next/prev indices', () => {
  const getKey = (t: { id: string }) => t.id;
  const first = upsertTrackIntoQueue([], { id: 'a', title: 'A' }, getKey);
  assert.equal(first.index, 0);
  const second = upsertTrackIntoQueue(first.queue, { id: 'b', title: 'B' }, getKey);
  assert.equal(second.index, 1);
  const updated = upsertTrackIntoQueue(second.queue, { id: 'a', title: 'A2' }, getKey);
  assert.equal(updated.queue.length, 2);
  assert.equal(updated.index, 0);
  assert.equal(updated.queue[0].title, 'A2');

  assert.equal(resolveAdjacentTrackIndex(0, 2, 'next'), 1);
  assert.equal(resolveAdjacentTrackIndex(1, 2, 'next'), 0);
  assert.equal(resolveAdjacentTrackIndex(0, 2, 'prev'), 1);
  assert.equal(resolveAdjacentTrackIndex(-1, 0, 'next'), -1);
});

test('sortMusicSearchItemsByLyrics prioritizes saved-lyrics tracks while preserving tier order', () => {
  const sorted = sortMusicSearchItemsByLyrics([
    { id: '1', hasSavedLyrics: false },
    { id: '2', hasSavedLyrics: true },
    { id: '3', hasSavedLyrics: false },
    { id: '4', hasSavedLyrics: true },
  ]);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['2', '4', '1', '3']
  );
});

test('YouTube retry strategy prefers direct command when handshake is alive and extends grace while buffering', () => {
  assert.equal(
    resolveYouTubeRetryStrategy({ hasHandshake: true, hasFatalError: false }),
    'command'
  );
  assert.equal(
    resolveYouTubeRetryStrategy({ hasHandshake: false, hasFatalError: false }),
    'reload'
  );
  assert.equal(
    resolveYouTubeRetryStrategy({ hasHandshake: true, hasFatalError: true }),
    'reload'
  );

  assert.equal(shouldExtendYouTubeAutoplayGrace(3), true);
  assert.equal(shouldExtendYouTubeAutoplayGrace(5), false);
  assert.equal(shouldExtendYouTubeAutoplayGrace(-1), false);
  assert.equal(shouldExtendYouTubeAutoplayGrace(null), false);
});


