// client/src/utils/musicSearchHelpers.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  toSimplifiedMusicText,
  normalizeSimplifiedMetaToken,
  extractMatchSignals,
  doesLyricsRecordMatchTrack,
  scoreMusicCandidateForAudioPriority,
  rankMusicCandidatesForResolution,
} from './musicSearchHelpers.ts';

describe('musicSearchHelpers - 繁简归一化与已有歌词匹配', () => {
  it('能将繁体歌名与艺人名统一转换为简体并忽略噪声标点', () => {
    assert.equal(toSimplifiedMusicText('海嶼你'), '海屿你');
    assert.equal(
      normalizeSimplifiedMetaToken('《海嶼你》 (Official Audio)'),
      '海屿你officialaudio'
    );
  });

  it('能从带有完整版括号与频道上传者名的视频中匹配出站内已有歌词记录（如《海屿你》）', () => {
    const searchCandidate = {
      id: 'yt-haiyuni-1',
      title: '海嶼你 (完整版) - 馬也_Crabbit',
      artist: '华语音乐分享频道',
      channelName: '华语音乐分享频道',
      platform: 'youtube',
    };
    const dbRecord = {
      trackKey: 'yt:old-id',
      metaKey: 'meta:海屿你::马也crabbit',
      title: '海屿你 - 马也_Crabbit',
      artist: '马也_Crabbit',
      normalizedTitle: '海屿你',
      normalizedArtist: '马也_Crabbit',
    };

    assert.equal(doesLyricsRecordMatchTrack(searchCandidate, dbRecord), true);
  });

  it('当标题仅包含歌名且上传者只是通用频道时，也能凭借繁简归一化后的标准歌名命中已有歌词', () => {
    const searchCandidate = {
      title: '海嶼你【動態歌詞Lyrics】',
      artist: '每日好歌推荐',
      channelName: '每日好歌推荐',
      platform: 'youtube',
    };
    const dbRecord = {
      trackKey: 'bili:BV1xx',
      title: '海屿你',
      artist: '马也_Crabbit',
      normalizedTitle: '海屿你',
      normalizedArtist: '马也_Crabbit',
    };

    assert.equal(doesLyricsRecordMatchTrack(searchCandidate, dbRecord), true);
  });

  it('不同歌名绝不会发生误匹配', () => {
    const a = { title: '海屿你', artist: '马也_Crabbit' };
    const b = { title: '小半', artist: '陈粒' };
    assert.equal(doesLyricsRecordMatchTrack(a, b), false);
  });

  it('同歌名但明确冲突的原唱 vs 翻唱不会混淆（当双方都有明确艺人时）', () => {
    const candidate = { title: '后来', artist: '张三翻唱', channelName: '张三独立音乐' };
    const dbRecord = { title: '后来', artist: '刘若英', normalizedTitle: '后来', normalizedArtist: '刘若英' };
    assert.equal(doesLyricsRecordMatchTrack(candidate, dbRecord), false);
  });

  it('能正确提取繁简与破折号拆分的候选 metaKey', () => {
    const signals = extractMatchSignals({
      title: '劉若英 René Liu - 後來 Later (Lyrics)',
      artist: '滾石唱片 ROCK RECORDS',
      channelName: '滾石唱片 ROCK RECORDS',
    });
    assert.equal(signals.titleTokens.includes('后来'), true);
    assert.equal(signals.titleTokens.includes('后来later'), true);
    assert.equal(signals.artistFromChannelOnly, true);
  });
});

describe('musicSearchHelpers - 原唱/纯音频优先于 MV 排序', () => {
  it('AI 找歌排序会避开 Official Music Video，优先选择纯音频/歌词版/Topic 频道', () => {
    const mvCandidate = {
      id: 'mv-1',
      title: '劉若英 René Liu【後來 Later】Official Music Video',
      artist: '滾石唱片 ROCK RECORDS',
      channelName: '滾石唱片 ROCK RECORDS',
      platform: 'youtube',
    };
    const audioCandidate = {
      id: 'audio-1',
      title: '後來 - 劉若英 (Official Audio)',
      artist: '刘若英 - Topic',
      channelName: '刘若英 - Topic',
      platform: 'youtube',
    };
    const liveCandidate = {
      id: 'live-1',
      title: '刘若英 后来 (2023演唱会 Live 现场版)',
      artist: '现场精选',
      channelName: '现场精选',
      platform: 'youtube',
    };

    const ranked = rankMusicCandidatesForResolution(
      [mvCandidate, liveCandidate, audioCandidate],
      { query: '后来 刘若英', preferredTitle: '后来', preferredArtist: '刘若英' }
    );

    assert.equal(ranked[0]?.id, 'audio-1');
    assert.equal(ranked[2]?.id, 'mv-1');
  });

  it('若候选曲目在站内已有歌词，则优先复用已有歌词条目', () => {
    const externalAudio = {
      id: 'ext-audio',
      title: '小半 (Official Audio)',
      artist: '陈粒',
      platform: 'youtube',
      hasSavedLyrics: false,
    };
    const savedTrack = {
      id: 'saved-1',
      title: '小半 - 陈粒（歌词版）',
      artist: '陈粒',
      platform: 'youtube',
      hasSavedLyrics: true,
    };

    const ranked = rankMusicCandidatesForResolution([externalAudio, savedTrack], {
      query: '小半 陈粒',
      preferredTitle: '小半',
      preferredArtist: '陈粒',
    });

    assert.equal(ranked[0]?.id, 'saved-1');
  });

  it('当用户明确搜索 MV 或 Live 时不再强行惩罚对应版本', () => {
    const mvScoreNormal = scoreMusicCandidateForAudioPriority(
      { title: '后来 Official Music Video', artist: '刘若英' },
      { query: '后来 刘若英' }
    );
    const mvScoreExplicit = scoreMusicCandidateForAudioPriority(
      { title: '后来 Official Music Video', artist: '刘若英' },
      { query: '后来 刘若英 MV' }
    );
    assert.ok(mvScoreExplicit > mvScoreNormal);
  });
});
