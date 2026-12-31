// client/src/utils/playlistImportHelpers.ts
// 乐音阁歌单导入纯逻辑：YouTube / Spotify / Apple Music 识别、MV 优先打分、去重与结果汇总

import type { PavilionTrack } from './musicPavilionHelpers';
import { extractBilibiliIdForEmbed, extractYouTubeIdForEmbed } from './musicPlayerHelpers';

export type PlaylistImportPlatform = 'youtube' | 'spotify' | 'apple_music';

export const PLAYLIST_IMPORT_MAX_YOUTUBE = 50;
export const PLAYLIST_IMPORT_MAX_MAP_TO_YT = 25;

export interface ParsedPlaylistInput {
  platform: PlaylistImportPlatform;
  playlistId: string;
  normalizedUrl: string;
}

export interface YouTubeMatchCandidate {
  id: string;
  title: string;
  artist?: string;
  channelName?: string;
  videoUrl: string;
  coverUrl?: string;
  duration?: string;
  durationSeconds?: number;
}

export interface PlaylistImportMetaTrack {
  title: string;
  artist: string;
  durationSeconds?: number;
}

export interface PlaylistImportResponse {
  platform: PlaylistImportPlatform;
  playlistTitle: string;
  totalFound: number;
  tracks: PavilionTrack[];
  unmatched: Array<{ title: string; artist: string; reason?: string }>;
  skipped: number;
  warnings: string[];
}

export function extractYouTubePlaylistId(raw: string): string | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  // Bare playlist ID (e.g. PL..., UU..., OLAK5uy_..., RD..., FL...)
  if (/^(?:PL|UU|OLAK5uy_|RD|FL|LL)[A-Za-z0-9_-]{8,120}$/.test(input)) {
    return input;
  }

  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtu.be'
    ) {
      const listId = parsed.searchParams.get('list')?.trim() || '';
      if (/^[A-Za-z0-9_-]{10,128}$/.test(listId)) {
        return listId;
      }
    }
  } catch {
    // fallback below
  }

  // Fallback for strings containing list= query param without protocol
  const match = input.match(/[?&]list=([A-Za-z0-9_-]{10,128})/);
  if (match?.[1] && /(?:youtube\.com|youtu\.be)/i.test(input)) {
    return match[1];
  }

  return null;
}

export function extractSpotifyPlaylistId(raw: string): string | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  const uriMatch = input.match(/^spotify:playlist:([A-Za-z0-9]{16,40})$/i);
  if (uriMatch?.[1]) return uriMatch[1];

  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();
    if (host === 'open.spotify.com' || host === 'spotify.link') {
      const pathMatch = parsed.pathname.match(
        /^(?:\/intl-[a-z-]+)?\/playlist\/([A-Za-z0-9]{16,40})(?:\/.*)?$/i
      );
      if (pathMatch?.[1]) return pathMatch[1];
    }
  } catch {
    return null;
  }
  return null;
}

export function extractAppleMusicPlaylistInfo(
  raw: string
): { playlistId: string; normalizedUrl: string } | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'music.apple.com') return null;
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const match = parsed.pathname.match(/\/playlist\/[^/]+\/(pl\.[A-Za-z0-9.-]+)/i);
    if (!match?.[1]) return null;
    return {
      playlistId: match[1],
      normalizedUrl: `https://music.apple.com${parsed.pathname}`,
    };
  } catch {
    return null;
  }
}

export function detectPlaylistInput(raw: string): ParsedPlaylistInput | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  const ytId = extractYouTubePlaylistId(input);
  if (ytId) {
    return {
      platform: 'youtube',
      playlistId: ytId,
      normalizedUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(ytId)}`,
    };
  }

  const spId = extractSpotifyPlaylistId(input);
  if (spId) {
    return {
      platform: 'spotify',
      playlistId: spId,
      normalizedUrl: `https://open.spotify.com/playlist/${encodeURIComponent(spId)}`,
    };
  }

  const apple = extractAppleMusicPlaylistInfo(input);
  if (apple) {
    return {
      platform: 'apple_music',
      playlistId: apple.playlistId,
      normalizedUrl: apple.normalizedUrl,
    };
  }

  return null;
}

function normalizeTokenText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[()[\]{}【】（）「」『』·•.,!?;:'"`~@#$%^&*+=|\\/<>_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(raw: string): string[] {
  const norm = normalizeTokenText(raw);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length >= 1);
}

/**
 * 为 Spotify / Apple Music 曲目匹配 YouTube 候选视频打分（优先官方 MV / Music Video）
 */
export function scoreYouTubeCandidateForMV(
  candidate: YouTubeMatchCandidate,
  expectedTitle: string,
  expectedArtist = ''
): number {
  const candTitleRaw = String(candidate.title || '').toLowerCase();
  const candArtistRaw = String(candidate.artist || candidate.channelName || '').toLowerCase();
  const candCombined = normalizeTokenText(`${candTitleRaw} ${candArtistRaw}`);
  const expTitleNorm = normalizeTokenText(expectedTitle);
  const expArtistNorm = normalizeTokenText(expectedArtist);

  if (!expTitleNorm) return -100;

  let score = 0;

  // 1) 标题匹配度
  if (candCombined.includes(expTitleNorm)) {
    score += 40;
  } else {
    const titleTokens = tokenize(expTitleNorm);
    if (titleTokens.length > 0) {
      let hits = 0;
      for (const tok of titleTokens) {
        if (candCombined.includes(tok)) hits += 1;
      }
      const ratio = hits / titleTokens.length;
      if (ratio === 0) return -50;
      score += Math.round(ratio * 32);
    }
  }

  // 2) 艺人匹配度
  if (expArtistNorm) {
    if (candCombined.includes(expArtistNorm)) {
      score += 24;
    } else {
      const artistTokens = tokenize(expArtistNorm);
      if (artistTokens.length > 0) {
        let hits = 0;
        for (const tok of artistTokens) {
          if (candCombined.includes(tok)) hits += 1;
        }
        score += Math.round((hits / artistTokens.length) * 18);
      }
    }
  }

  // 3) MV / 官方音乐视频优先加权
  const isOfficialMv =
    /\bofficial\s+music\s+video\b|\bofficial\s+mv\b|\bmusic\s+video\b|\b官方\s*mv\b|\b公式\s*mv\b/i.test(
      candTitleRaw
    );
  const isGenericMv = /\bmv\b|\bm\/v\b|\bofficial\s+video\b/i.test(candTitleRaw);
  const isOfficialChannel = /\bvevo\b|\bofficial\b/i.test(candArtistRaw);
  const isOfficialAudio = /\bofficial\s+audio\b|\blyric\s+video\b|\blyrics\b/i.test(candTitleRaw);

  if (isOfficialMv) {
    score += 26;
  } else if (isGenericMv) {
    score += 18;
  } else if (isOfficialAudio) {
    score += 6;
  }

  if (isOfficialChannel) {
    score += 8;
  }

  // 4) 惩罚非原曲干扰版本（除非原歌名本身包含该关键词）
  const noisePenalties: Array<{ pattern: RegExp; expectedCheck: RegExp; penalty: number }> = [
    { pattern: /\bcover\b|翻唱/i, expectedCheck: /\bcover\b|翻唱/i, penalty: 28 },
    { pattern: /\bkaraoke\b|伴奏|\binstrumental\b|纯音乐/i, expectedCheck: /\bkaraoke\b|伴奏|\binstrumental\b|纯音乐/i, penalty: 30 },
    { pattern: /\breaction\b/i, expectedCheck: /\breaction\b/i, penalty: 36 },
    { pattern: /\bnightcore\b|\bslowed\b|\bsped\s+up\b|\b8d\s+audio\b/i, expectedCheck: /\bnightcore\b|\bslowed\b|\bsped\s+up\b|\b8d\s+audio\b/i, penalty: 24 },
    { pattern: /\b1\s*hour\b|\bloop\b/i, expectedCheck: /\b1\s*hour\b|\bloop\b/i, penalty: 28 },
    { pattern: /\bremix\b/i, expectedCheck: /\bremix\b/i, penalty: 14 },
  ];
  for (const rule of noisePenalties) {
    if (rule.pattern.test(candTitleRaw) && !rule.expectedCheck.test(expectedTitle)) {
      score -= rule.penalty;
    }
  }

  // 5) 时长合理性（避免几秒预告或几小时合集）
  if (typeof candidate.durationSeconds === 'number' && Number.isFinite(candidate.durationSeconds)) {
    const dur = candidate.durationSeconds;
    if (dur >= 90 && dur <= 480) score += 6;
    else if (dur > 0 && dur < 45) score -= 22;
    else if (dur > 900) score -= 20;
  }

  return score;
}

export function pickBestYouTubeMatchForTrack(
  candidates: YouTubeMatchCandidate[],
  expectedTitle: string,
  expectedArtist = '',
  minScore = 15
): YouTubeMatchCandidate | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let best: YouTubeMatchCandidate | null = null;
  let bestScore = -Infinity;
  for (const cand of candidates) {
    if (!cand?.videoUrl) continue;
    const score = scoreYouTubeCandidateForMV(cand, expectedTitle, expectedArtist);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best && bestScore >= minScore ? best : null;
}

export function buildTrackDedupKey(track: Pick<PavilionTrack, 'id' | 'platform' | 'videoUrl' | 'title' | 'artist'>): string {
  const url = String(track.videoUrl || '').trim();
  const ytId = track.platform === 'youtube' ? extractYouTubeIdForEmbed(url) || '' : '';
  if (ytId) return `yt:${ytId}`;
  const biliId = track.platform === 'bilibili' ? extractBilibiliIdForEmbed(url) || '' : '';
  if (biliId) return `bili:${biliId.toUpperCase()}`;
  if (url) return `url:${url.toLowerCase()}`;
  return `meta:${normalizeTokenText(track.title)}|${normalizeTokenText(track.artist)}`;
}

export function deduplicateImportedTracks(
  existingQueue: PavilionTrack[],
  incomingTracks: PavilionTrack[]
): { toAdd: PavilionTrack[]; duplicateCount: number } {
  const seen = new Set<string>();
  for (const item of existingQueue) {
    seen.add(buildTrackDedupKey(item));
  }
  const toAdd: PavilionTrack[] = [];
  let duplicateCount = 0;
  for (const track of incomingTracks) {
    const key = buildTrackDedupKey(track);
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    toAdd.push(track);
  }
  return { toAdd, duplicateCount };
}

export function formatPlaylistImportSummary(params: {
  added: number;
  duplicateSkipped: number;
  sourceSkipped?: number;
  unmatchedCount?: number;
}): string {
  const parts: string[] = [];
  if (params.added > 0) parts.push(`已加入 ${params.added} 首`);
  if (params.duplicateSkipped > 0) parts.push(`去重跳过 ${params.duplicateSkipped} 首`);
  if (params.sourceSkipped && params.sourceSkipped > 0) {
    parts.push(`过滤失效/超限 ${params.sourceSkipped} 首`);
  }
  if (params.unmatchedCount && params.unmatchedCount > 0) {
    parts.push(`未匹配 ${params.unmatchedCount} 首`);
  }
  return parts.length > 0 ? parts.join('，') : '未找到可导入的曲目';
}
