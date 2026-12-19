// client/src/services/aiMusicResolver.ts
// 将 AI 返回的音乐推荐检索为真实的站内可播放 MusicCard 数据（禁止任何伪造链接或占位 Mock）

import { musicApi, type MusicItem } from './musicApi';
import type { AiMusicRecommendation } from '../utils/aiRichReply';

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
  const query = (rec.query || [rec.title, rec.artist].filter(Boolean).join(' ')).trim();
  if (!query) return null;

  const primaryPlatform: 'youtube' | 'bilibili' =
    rec.platform === 'bilibili' ? 'bilibili' : 'youtube';
  const secondaryPlatform: 'youtube' | 'bilibili' =
    primaryPlatform === 'youtube' ? 'bilibili' : 'youtube';

  try {
    const primaryItems = await musicApi.searchMusic(query, primaryPlatform);
    if (primaryItems.length > 0) {
      return primaryItems[0];
    }
  } catch {
    // 尝试备用平台
  }

  try {
    const secondaryItems = await musicApi.searchMusic(query, secondaryPlatform);
    if (secondaryItems.length > 0) {
      return secondaryItems[0];
    }
  } catch {
    // 真实曲库暂不可用时返回 null，交由调用方走清晰文本推荐
  }

  return null;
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
