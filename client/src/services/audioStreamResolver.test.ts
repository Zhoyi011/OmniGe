import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import {
  clearResolvedAudioStreamCache,
  extractBestAudioStreamFromResponse,
  invalidateResolvedAudioStream,
  resolvePlayableAudioStream,
  sanitizeHttpsAudioUrl,
} from './audioStreamResolver.ts';

beforeEach(() => {
  clearResolvedAudioStreamCache();
});

test('sanitizeHttpsAudioUrl upgrades protocol-relative URLs and rejects cleartext http', () => {
  assert.equal(
    sanitizeHttpsAudioUrl('//cdn.example.com/tracks/song.m4a'),
    'https://cdn.example.com/tracks/song.m4a'
  );
  assert.equal(sanitizeHttpsAudioUrl('http://cdn.example.com/song.mp3'), null);
  assert.equal(sanitizeHttpsAudioUrl('https://localhost/song.mp3'), null);
});

test('resolvePlayableAudioStream immediately returns direct audioUrl or audio platform stream', async () => {
  const explicitTrackResult = await resolvePlayableAudioStream(
    {
      id: 'dQw4w9WgXcQ',
      platform: 'youtube',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      audioUrl: 'https://cdn.example.com/audio/track.m4a',
      audioHeaders: { Referer: 'https://cdn.example.com/' },
      durationSeconds: 212,
    },
    { isNative: true }
  );

  assert.equal(explicitTrackResult.mode, 'native_audio');
  if (explicitTrackResult.mode === 'native_audio') {
    assert.equal(explicitTrackResult.audioUrl, 'https://cdn.example.com/audio/track.m4a');
    assert.equal(explicitTrackResult.source, 'direct');
    assert.deepEqual(explicitTrackResult.headers, { Referer: 'https://cdn.example.com/' });
  }

  const audioPlatformResult = await resolvePlayableAudioStream(
    {
      platform: 'audio',
      videoUrl: '//cdn.example.com/music/demo.mp3?token=1',
    },
    { isNative: false }
  );
  assert.equal(audioPlatformResult.mode, 'native_audio');
  if (audioPlatformResult.mode === 'native_audio') {
    assert.equal(audioPlatformResult.audioUrl, 'https://cdn.example.com/music/demo.mp3?token=1');
  }
});

test('resolvePlayableAudioStream skips remote resolution on non-native web/desktop embeds', async () => {
  let called = false;
  const result = await resolvePlayableAudioStream(
    {
      id: 'abc12345',
      platform: 'youtube',
      videoUrl: 'https://www.youtube.com/watch?v=abc12345',
    },
    {
      isNative: false,
      endpoints: ['https://resolver.example.com/audio'],
      fetchImpl: (async () => {
        called = true;
        throw new Error('should not be called on web');
      }) as typeof fetch,
    }
  );

  assert.equal(called, false);
  assert.equal(result.mode, 'embed');
  if (result.mode === 'embed') {
    assert.equal(result.reason, 'non_native_environment');
  }
});

test('resolvePlayableAudioStream selects best Android-compatible HTTPS stream, caches it, and invalidates on error', async () => {
  let fetchCount = 0;
  const now = 1_000_000;

  const track = {
    id: 'BV1xx411c7mD',
    platform: 'bilibili' as const,
    title: '海屿你',
    artist: '测试歌手',
    videoUrl: 'https://www.bilibili.com/video/BV1xx411c7mD',
  };

  const mockFetch = (async () => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({
        candidates: [
          { url: 'http://insecure.example.com/song.mp3', mimeType: 'audio/mpeg', bitrate: 320 },
          { url: 'https://cdn.example.com/stream.webm', codec: 'opus', bitrate: 160 },
          {
            audioUrl: 'https://cdn.example.com/audio/haiyuni.m4a',
            mimeType: 'audio/mp4',
            bitrate: 192,
            durationSeconds: 245,
            headers: { Referer: 'https://www.bilibili.com/' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const first = await resolvePlayableAudioStream(track, {
    isNative: true,
    endpoints: ['https://resolver.example.com/resolve'],
    fetchImpl: mockFetch,
    nowMs: () => now,
  });

  assert.equal(first.mode, 'native_audio');
  if (first.mode === 'native_audio') {
    assert.equal(first.audioUrl, 'https://cdn.example.com/audio/haiyuni.m4a');
    assert.equal(first.durationSeconds, 245);
    assert.equal(first.source, 'resolver');
    assert.deepEqual(first.headers, { Referer: 'https://www.bilibili.com/' });
  }
  assert.equal(fetchCount, 1);

  const second = await resolvePlayableAudioStream(track, {
    isNative: true,
    endpoints: ['https://resolver.example.com/resolve'],
    fetchImpl: mockFetch,
    nowMs: () => now + 5_000,
  });
  assert.equal(second.mode, 'native_audio');
  if (second.mode === 'native_audio') {
    assert.equal(second.source, 'cache');
  }
  assert.equal(fetchCount, 1);

  invalidateResolvedAudioStream(track);

  const third = await resolvePlayableAudioStream(track, {
    isNative: true,
    endpoints: ['https://resolver.example.com/resolve'],
    fetchImpl: mockFetch,
    nowMs: () => now + 6_000,
  });
  assert.equal(third.mode, 'native_audio');
  if (third.mode === 'native_audio') {
    assert.equal(third.source, 'resolver');
  }
  assert.equal(fetchCount, 2);
});

test('resolvePlayableAudioStream falls back across multiple endpoints and aborts cleanly on timeout', async () => {
  const attempts: string[] = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    attempts.push(url);
    if (url.includes('slow-endpoint')) {
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    }
    return new Response(
      JSON.stringify({
        data: {
          audioUrl: 'https://backup.example.com/song.mp3',
          mimeType: 'audio/mpeg',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const recovered = await resolvePlayableAudioStream(
    {
      id: 'yt123456',
      platform: 'youtube',
      videoUrl: 'https://www.youtube.com/watch?v=yt123456',
    },
    {
      isNative: true,
      timeoutMs: 30,
      endpoints: [
        'https://slow-endpoint.example.com/resolve',
        'https://backup-endpoint.example.com/resolve?url={url}&platform={platform}',
      ],
      fetchImpl: mockFetch,
    }
  );

  assert.equal(attempts.length, 2);
  assert.match(attempts[1], /backup-endpoint\.example\.com\/resolve\?url=/);
  assert.equal(recovered.mode, 'native_audio');
  if (recovered.mode === 'native_audio') {
    assert.equal(recovered.audioUrl, 'https://backup.example.com/song.mp3');
  }

  const allFailed = await resolvePlayableAudioStream(
    {
      id: 'yt999999',
      platform: 'youtube',
      videoUrl: 'https://www.youtube.com/watch?v=yt999999',
    },
    {
      isNative: true,
      timeoutMs: 25,
      endpoints: ['https://slow-endpoint.example.com/resolve'],
      fetchImpl: mockFetch,
    }
  );

  assert.equal(allFailed.mode, 'embed');
  if (allFailed.mode === 'embed') {
    assert.equal(allFailed.reason, 'resolver_unavailable_or_timeout');
  }
});

test('extractBestAudioStreamFromResponse rejects watch pages pretending to be audio streams', () => {
  const rejected = extractBestAudioStreamFromResponse({
    audioUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  assert.equal(rejected, null);
});
