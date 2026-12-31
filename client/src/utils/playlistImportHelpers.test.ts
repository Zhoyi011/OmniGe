import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrackDedupKey,
  deduplicateImportedTracks,
  detectPlaylistInput,
  extractAppleMusicPlaylistInfo,
  extractSpotifyPlaylistId,
  extractYouTubePlaylistId,
  formatPlaylistImportSummary,
  pickBestYouTubeMatchForTrack,
  scoreYouTubeCandidateForMV,
} from './playlistImportHelpers';
import type { PavilionTrack } from './musicPavilionHelpers';

describe('playlistImportHelpers', () => {
  it('detects YouTube playlist URLs and bare IDs', () => {
    assert.equal(
      extractYouTubePlaylistId('https://www.youtube.com/playlist?list=PL1234567890abcdef'),
      'PL1234567890abcdef'
    );
    assert.equal(
      extractYouTubePlaylistId('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=OLAK5uy_abcd1234efgh'),
      'OLAK5uy_abcd1234efgh'
    );
    assert.equal(
      extractYouTubePlaylistId('PLxxxxxxxxxxxxxxxx'),
      'PLxxxxxxxxxxxxxxxx'
    );
    assert.equal(extractYouTubePlaylistId('https://example.com/list?list=PL1234567890'), null);
    assert.equal(detectPlaylistInput('PLxxxxxxxxxxxxxxxx')?.platform, 'youtube');
  });

  it('detects Spotify and Apple Music playlist URLs', () => {
    assert.equal(
      extractSpotifyPlaylistId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'),
      '37i9dQZF1DXcBWIGoYBM5M'
    );
    assert.equal(
      extractSpotifyPlaylistId('https://open.spotify.com/intl-zh/playlist/37i9dQZF1DXcBWIGoYBM5M'),
      '37i9dQZF1DXcBWIGoYBM5M'
    );
    assert.equal(
      extractSpotifyPlaylistId('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'),
      '37i9dQZF1DXcBWIGoYBM5M'
    );
    assert.equal(detectPlaylistInput('https://open.spotify.com/track/12345678901234567890'), null);

    const apple = extractAppleMusicPlaylistInfo(
      'https://music.apple.com/cn/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb'
    );
    assert.equal(apple?.playlistId, 'pl.f4d106fed2bd41149aaacabb233eb5eb');
    assert.equal(detectPlaylistInput('https://music.apple.com/cn/playlist/demo/pl.u-1234567')?.platform, 'apple_music');
  });

  it('prefers official MV over cover/karaoke/audio when matching YouTube candidates', () => {
    const cover = {
      id: 'c1',
      title: '晴天 (Acoustic Cover)',
      channelName: 'RandomSinger',
      videoUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
      durationSeconds: 260,
    };
    const audio = {
      id: 'a1',
      title: '晴天 - 周杰伦 Official Audio',
      channelName: 'Jay Chou',
      videoUrl: 'https://www.youtube.com/watch?v=bbbbbbbbbbb',
      durationSeconds: 269,
    };
    const mv = {
      id: 'm1',
      title: '周杰伦 Jay Chou【晴天】Official Music Video',
      channelName: '周杰伦 Jay Chou Official',
      videoUrl: 'https://www.youtube.com/watch?v=ccccccccccc',
      durationSeconds: 270,
    };

    assert.ok(
      scoreYouTubeCandidateForMV(mv, '晴天', '周杰伦') >
        scoreYouTubeCandidateForMV(audio, '晴天', '周杰伦')
    );
    assert.ok(
      scoreYouTubeCandidateForMV(audio, '晴天', '周杰伦') >
        scoreYouTubeCandidateForMV(cover, '晴天', '周杰伦')
    );
    assert.equal(pickBestYouTubeMatchForTrack([cover, audio, mv], '晴天', '周杰伦')?.id, 'm1');
  });

  it('rejects completely unrelated YouTube candidates', () => {
    const bad = {
      id: 'x1',
      title: 'Cooking Pasta Tutorial 1 Hour',
      channelName: 'Chef Channel',
      videoUrl: 'https://www.youtube.com/watch?v=xxxxxxxxxxx',
      durationSeconds: 3600,
    };
    assert.equal(pickBestYouTubeMatchForTrack([bad], '晴天', '周杰伦'), null);
  });

  it('deduplicates tracks by canonical YouTube/Bilibili/URL key', () => {
    const existing: PavilionTrack[] = [
      {
        id: 'yt-1',
        title: 'Track A',
        artist: 'Artist A',
        coverUrl: '',
        videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        platform: 'youtube',
      },
    ];
    const incoming: PavilionTrack[] = [
      {
        id: 'yt-dup',
        title: 'Track A (Dup)',
        artist: 'Artist A',
        coverUrl: '',
        videoUrl: 'https://youtu.be/dQw4w9WgXcQ?t=5',
        platform: 'youtube',
      },
      {
        id: 'yt-new',
        title: 'Track B',
        artist: 'Artist B',
        coverUrl: '',
        videoUrl: 'https://www.youtube.com/watch?v=9bZkp7q19f0',
        platform: 'youtube',
      },
      {
        id: 'yt-new-dup',
        title: 'Track B Again',
        artist: 'Artist B',
        coverUrl: '',
        videoUrl: 'https://www.youtube.com/watch?v=9bZkp7q19f0',
        platform: 'youtube',
      },
    ];
    assert.equal(buildTrackDedupKey(existing[0]), 'yt:dQw4w9WgXcQ');
    const result = deduplicateImportedTracks(existing, incoming);
    assert.equal(result.toAdd.length, 1);
    assert.equal(result.toAdd[0].id, 'yt-new');
    assert.equal(result.duplicateCount, 2);
  });

  it('formats concise Chinese import summary', () => {
    assert.equal(
      formatPlaylistImportSummary({
        added: 8,
        duplicateSkipped: 2,
        sourceSkipped: 1,
        unmatchedCount: 3,
      }),
      '已加入 8 首，去重跳过 2 首，过滤失效/超限 1 首，未匹配 3 首'
    );
    assert.equal(
      formatPlaylistImportSummary({ added: 0, duplicateSkipped: 0 }),
      '未找到可导入的曲目'
    );
  });
});
