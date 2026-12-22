// client/src/services/aiMusicResolver.ts
// 将 AI 返回的音乐推荐检索为真实的站内可播放 MusicCard 数据（禁止任何伪造链接或占位 Mock）
// 策略：1. 先查站内本地与共享歌词库直接复用（省 Token + 零外部搜索）；2. 未命中时再搜源，并优先原唱/纯音频/歌词版避开 MV。

import { musicApi, type MusicItem } from './musicApi';
import { findPlayableCachedTrackForRecommendation } from './lyricsCacheService';
import type { AiMusicRecommendation } from '../utils/aiRichReply';
import {
  buildAudioPreferredSearchQuery,
  parseMusicQueryIntent,
  rankMusicCandidatesForResolution,
  scoreMusicCandidateForAudioPriority,
} from '../utils/musicSearchHelpers';

export interface ResolvedAiMusicOutput {
  /** 可直接发送并由 MusicCard 渲染的 JSON 字符串 */
  cardPayloads: string[];
  /** 别名，兼容部分调用方 */
  cardJsonPayloads: string[];
  /** 若某首曲目暂时未匹配到在线直连源，返回整洁的人类可读降级推荐语 */
  fallbackLines: string[];
  /** 别名，兼容部分调用方 */
  fallbackTextLines: string[];
}

export function buildMusicCardJsonPayload(music: MusicItem): string {
  return JSON.stringify({
    type: 'music',
    id: music.id,
    title: music.title,
    artist: music.artist,
    channelName: music.channelName || music.artist,
    publishDate: music.publishDate || null,
    coverUrl: music.coverUrl,
    videoUrl: music.videoUrl,
    platform: music.platform || 'youtube',
    duration: music.duration,
    durationSeconds: music.durationSeconds,
    cleanTitle: music.cleanTitle || music.normalizedTitle || music.title,
  });
}

async function resolveSingleRecommendation(
  rec: AiMusicRecommendation
): Promise<MusicItem | null> {
  const baseQuery = buildAudioPreferredSearchQuery(
    rec.title,
    rec.artist,
    rec.query
  );
  if (!baseQuery) return null;

  const primaryPlatform: 'youtube' | 'bilibili' =
    rec.platform === 'bilibili' ? 'bilibili' : 'youtube';
  const secondaryPlatform: 'youtube' | 'bilibili' =
    primaryPlatform === 'youtube' ? 'bilibili' : 'youtube';

  // 1. 优先复用站内已有歌词与有效音源（不消耗 LLM Token、不触发外部搜歌）
  try {
    const cachedTrack = await findPlayableCachedTrackForRecommendation({
      title: rec.title,
      artist: rec.artist,
      query: baseQuery,
      preferredPlatform: primaryPlatform,
    });
    if (cachedTrack) {
      return cachedTrack;
    }
  } catch {
    // 缓存检索异常时静默降级至正常搜歌流程
  }

  const rankOptions = {
    query: baseQuery,
    preferredTitle: rec.title,
    preferredArtist: rec.artist,
  };
  const precomputedMeta = {
    standardTitle: rec.title,
    originalArtist: rec.artist || '',
    searchQuery: baseQuery,
    usedAi: false,
  };
  const intent = parseMusicQueryIntent(baseQuery);

  const pickBestFromItems = (items: MusicItem[]): MusicItem | null => {
    if (items.length === 0) return null;
    const ranked = rankMusicCandidatesForResolution(items, rankOptions);
    return ranked[0] || null;
  };

  let bestCandidate: MusicItem | null = null;

  // 2. 检索首选平台，并按「已有歌词 > 原唱/纯音频/歌词版 > 常规结果 > MV/Live/Cover」择优
  try {
    const primaryItems = await musicApi.searchMusic(baseQuery, primaryPlatform, {
      precomputedMeta,
    });
    const pick = pickBestFromItems(primaryItems);
    if (pick) {
      bestCandidate = pick;
      const pickScore = scoreMusicCandidateForAudioPriority(pick, rankOptions);
      if (pick.hasSavedLyrics || pickScore >= 0) {
        return pick;
      }
    }
  } catch {
    // 尝试补充音频检索或备用平台
  }

  // 3. 若首选结果均为 MV/Live/Cover，主动补一次带 "audio" / "纯音频" 关键词的精确搜歌以避开 MV 前奏对轴偏移
  if (
    bestCandidate &&
    !bestCandidate.hasSavedLyrics &&
    !intent.wantsMv &&
    !intent.wantsLive &&
    !intent.wantsCover
  ) {
    const audioHintQuery =
      primaryPlatform === 'youtube'
        ? `${rec.title} ${rec.artist || ''} Official Audio`.trim()
        : `${rec.title} ${rec.artist || ''} 纯音频`.trim();
    try {
      const audioItems = await musicApi.searchMusic(audioHintQuery, primaryPlatform, {
        precomputedMeta,
      });
      const audioPick = pickBestFromItems(audioItems);
      if (audioPick) {
        const audioScore = scoreMusicCandidateForAudioPriority(audioPick, rankOptions);
        const prevScore = scoreMusicCandidateForAudioPriority(bestCandidate, rankOptions);
        if (audioPick.hasSavedLyrics || audioScore > prevScore) {
          bestCandidate = audioPick;
          if (audioPick.hasSavedLyrics || audioScore >= 0) {
            return audioPick;
          }
        }
      }
    } catch {
      // ignore audio hint query failure
    }
  }

  // 4. 若仍未找到非 MV 结果或主平台失败，尝试备用平台
  try {
    const secondaryItems = await musicApi.searchMusic(baseQuery, secondaryPlatform, {
      precomputedMeta,
    });
    const secondaryPick = pickBestFromItems(secondaryItems);
    if (secondaryPick) {
      if (!bestCandidate) return secondaryPick;
      const secScore = scoreMusicCandidateForAudioPriority(secondaryPick, rankOptions);
      const prevScore = scoreMusicCandidateForAudioPriority(bestCandidate, rankOptions);
      if (secondaryPick.hasSavedLyrics || secScore > prevScore + 15) {
        return secondaryPick;
      }
    }
  } catch {
    // 真实曲库暂不可用时返回已有候选或 null
  }

  return bestCandidate;
}

export async function resolveAiMusicRecommendations(
  recommendations: readonly AiMusicRecommendation[]
): Promise<ResolvedAiMusicOutput> {
  if (!recommendations || recommendations.length === 0) {
    return {
      cardPayloads: [],
      cardJsonPayloads: [],
      fallbackLines: [],
      fallbackTextLines: [],
    };
  }

  const cardPayloads: string[] = [];
  const fallbackLines: string[] = [];
  const seenKeys = new Set<string>();

  for (const rec of recommendations.slice(0, 2)) {
    const item = await resolveSingleRecommendation(rec);
    if (item) {
      const key = `${item.platform}:${item.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      cardPayloads.push(buildMusicCardJsonPayload(item));
    } else {
      const label = rec.artist ? `《${rec.title}》 - ${rec.artist}` : `《${rec.title}》`;
      fallbackLines.push(`🎵 推荐曲目：${label}`);
    }
  }

  return {
    cardPayloads,
    cardJsonPayloads: cardPayloads,
    fallbackLines,
    fallbackTextLines: fallbackLines,
  };
}
