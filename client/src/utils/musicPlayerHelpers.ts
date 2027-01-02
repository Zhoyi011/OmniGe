// client/src/utils/musicPlayerHelpers.ts
// 音乐播放器核心纯逻辑：音源解析、MediaError 诊断与真实播放状态判定

import type { MusicPlatform } from '../services/musicApi';

export type EmbedKind = 'audio' | 'iframe' | 'external';

export interface ResolvedEmbedConfig {
  kind: EmbedKind;
  key: string;
  src: string;
  canExpandVideo: boolean;
  supportsJsPlaybackControl: boolean;
}

export interface TrackEmbedInput {
  id?: string;
  platform: MusicPlatform;
  videoUrl: string;
}

export function extractYouTubeIdForEmbed(input: string): string | null {
  if (!input) return null;
  const match = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/i
  );
  if (!match?.[1]) return null;
  return match[1].split(/[?&#/]/)[0] || null;
}

export function extractBilibiliIdForEmbed(input: string): string | null {
  if (!input) return null;
  const match = input.match(/BV[0-9A-Za-z]{6,}/);
  return match ? match[0] : null;
}

export function extractNeteaseIdForEmbed(input: string): string | null {
  if (!input) return null;
  const queryMatch = input.match(/[?&#]id=(\d+)/i);
  if (queryMatch?.[1]) return queryMatch[1];
  const pathMatch = input.match(/music\.163\.com\/(?:#\/)?(?:song|program)\/(\d+)/i);
  return pathMatch?.[1] || null;
}

export function extractSpotifyEmbedMatch(
  input: string
): { type: string; id: string } | null {
  if (!input) return null;
  const match = input.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode)\/([A-Za-z0-9]+)/i
  );
  if (!match?.[1] || !match?.[2]) return null;
  return { type: match[1].toLowerCase(), id: match[2] };
}

export function resolveTrackEmbedConfig(
  track: TrackEmbedInput | null | undefined,
  windowOrigin?: string
): ResolvedEmbedConfig | null {
  const videoUrl = (track?.videoUrl || '').trim();
  const platform = track?.platform;
  if (!videoUrl || !platform) return null;

  if (platform === 'audio') {
    return {
      kind: 'audio',
      key: `audio-${videoUrl}`,
      src: videoUrl,
      canExpandVideo: false,
      supportsJsPlaybackControl: true,
    };
  }

  if (platform === 'youtube') {
    const ytId = extractYouTubeIdForEmbed(videoUrl) || track.id;
    if (!ytId) {
      return {
        kind: 'external',
        key: `ext-${videoUrl}`,
        src: videoUrl,
        canExpandVideo: false,
        supportsJsPlaybackControl: false,
      };
    }
    const isHttpOrigin = Boolean(windowOrigin && /^https?:\/\//i.test(windowOrigin));
    const originQuery = isHttpOrigin
      ? `&origin=${encodeURIComponent(windowOrigin!)}`
      : '';
    return {
      kind: 'iframe',
      key: `yt-${ytId}`,
      src: `https://www.youtube.com/embed/${encodeURIComponent(
        ytId
      )}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originQuery}`,
      canExpandVideo: true,
      supportsJsPlaybackControl: true,
    };
  }

  if (platform === 'bilibili') {
    const bvid = extractBilibiliIdForEmbed(videoUrl) || (track.id && /^BV/i.test(track.id) ? track.id : null);
    if (bvid) {
      return {
        kind: 'iframe',
        key: `bili-${bvid}`,
        src: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(
          bvid
        )}&page=1&autoplay=1&danmaku=0&high_quality=1`,
        canExpandVideo: true,
        supportsJsPlaybackControl: false,
      };
    }
  }

  if (platform === 'netease') {
    const neteaseId = extractNeteaseIdForEmbed(videoUrl);
    if (neteaseId) {
      return {
        kind: 'iframe',
        key: `netease-${neteaseId}`,
        src: `https://music.163.com/outchain/player?type=2&id=${encodeURIComponent(
          neteaseId
        )}&auto=1&height=66`,
        canExpandVideo: true,
        supportsJsPlaybackControl: false,
      };
    }
  }

  if (platform === 'spotify') {
    const sp = extractSpotifyEmbedMatch(videoUrl);
    if (sp) {
      return {
        kind: 'iframe',
        key: `spotify-${sp.id}`,
        src: `https://open.spotify.com/embed/${sp.type}/${sp.id}`,
        canExpandVideo: true,
        supportsJsPlaybackControl: false,
      };
    }
  }

  if (platform === 'soundcloud' && /^https?:\/\/(?:www\.|m\.|on\.)?soundcloud\.com\//i.test(videoUrl)) {
    return {
      kind: 'iframe',
      key: `sc-${videoUrl}`,
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(
        videoUrl
      )}&auto_play=true&visual=false`,
      canExpandVideo: true,
      supportsJsPlaybackControl: false,
    };
  }

  // Direct audio file fallback even if platform metadata was tagged external
  if (/\.(mp3|m4a|wav|ogg|flac|aac|opus)(\?.*)?$/i.test(videoUrl)) {
    return {
      kind: 'audio',
      key: `audio-${videoUrl}`,
      src: videoUrl,
      canExpandVideo: false,
      supportsJsPlaybackControl: true,
    };
  }

  return {
    kind: 'external',
    key: `ext-${videoUrl}`,
    src: videoUrl,
    canExpandVideo: false,
    supportsJsPlaybackControl: false,
  };
}

export function describeAudioMediaError(errorCode?: number | null): string {
  switch (errorCode) {
    case 1:
      return '音频加载被中止，请重试播放';
    case 2:
      return '网络异常导致音频流加载失败，请检查网络或切换音源';
    case 3:
      return '该音频格式解码失败，请尝试在原平台打开';
    case 4:
      return '该音频链接已失效或受跨域/格式限制，请切换音源或在原平台打开';
    default:
      return '该音频流暂无法播放，请切换音源或在原平台打开';
  }
}

export function shouldAcceptAudioError(params: {
  isSwitchingTrack: boolean;
  activePlatform?: MusicPlatform | null;
  hasSrcAttribute: boolean;
  embedKind?: EmbedKind | null;
}): boolean {
  if (params.isSwitchingTrack) return false;
  if (!params.hasSrcAttribute) return false;
  return params.activePlatform === 'audio' || params.embedKind === 'audio';
}

export function resolveToggleIntent(params: {
  embedKind: EmbedKind;
  isPlayingState: boolean;
  audioPaused?: boolean;
  audioEnded?: boolean;
}): 'play' | 'pause' | 'external' {
  if (params.embedKind === 'external') {
    return 'external';
  }
  if (params.embedKind === 'audio' && typeof params.audioPaused === 'boolean') {
    // 以真实 HTMLAudioElement 状态为准，避免 state 与 DOM 脱节导致“点播放却调用 pause()”
    return params.audioPaused || Boolean(params.audioEnded) ? 'play' : 'pause';
  }
  return params.isPlayingState ? 'pause' : 'play';
}

export function describeYouTubeErrorCode(code?: number | null): string {
  switch (code) {
    case 2:
      return 'YouTube 视频标识无效，请检查链接或改用原平台打开';
    case 5:
      return '浏览器 HTML5 播放器暂不支持加载该 YouTube 内容';
    case 100:
      return '该 YouTube 视频已被删除或设为私密，无法播放';
    case 101:
    case 150:
      return '该视频版权方禁止站外嵌入播放，请点击「在原平台打开」观看';
    default:
      return 'YouTube 播放器加载失败，请重试或在原平台打开';
  }
}

export type PlayRejectionKind =
  | 'aborted'
  | 'autoplay_blocked'
  | 'unsupported'
  | 'failed';

export function classifyPlayRejection(err: unknown): {
  kind: PlayRejectionKind;
  userMessage: string | null;
} {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const msg =
    typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : typeof err === 'string'
      ? err
      : '';

  if (name === 'AbortError' || /aborted|interrupted by a call to pause/i.test(msg)) {
    return { kind: 'aborted', userMessage: null };
  }
  if (name === 'NotAllowedError' || /notallowed|user didn't interact|autoplay/i.test(msg)) {
    return {
      kind: 'autoplay_blocked',
      userMessage: '浏览器限制了自动播放，请再次点击播放按钮触发',
    };
  }
  if (name === 'NotSupportedError' || /no supported source|not supported/i.test(msg)) {
    return {
      kind: 'unsupported',
      userMessage: '当前设备暂不支持该音频编码或链接已失效，请切换音源',
    };
  }
  return {
    kind: 'failed',
    userMessage: '音频启动失败，请重试或在原平台打开',
  };
}

export function shouldRunEmbedProgressTimer(
  embedKind?: EmbedKind | null,
  options?: {
    isBuffering?: boolean;
    platform?: MusicPlatform | null;
    hasConfirmedRemotePlay?: boolean;
  }
): boolean {
  if (embedKind !== 'iframe') return false;
  if (options?.isBuffering) return false;
  if (options?.platform === 'youtube' && options?.hasConfirmedRemotePlay === false) {
    return false;
  }
  return true;
}

export function resolveYouTubeRetryStrategy(params: {
  hasHandshake: boolean;
  hasFatalError: boolean;
}): 'command' | 'reload' {
  if (params.hasHandshake && !params.hasFatalError) {
    return 'command';
  }
  return 'reload';
}

export function shouldExtendYouTubeAutoplayGrace(playerState?: number | null): boolean {
  return playerState === 3;
}

export function upsertTrackIntoQueue<T>(
  queue: T[],
  track: T,
  getKey: (item: T) => string
): { queue: T[]; index: number } {
  const nextKey = getKey(track);
  const existingIdx = queue.findIndex((item) => getKey(item) === nextKey);
  if (existingIdx >= 0) {
    const nextQueue = [...queue];
    nextQueue[existingIdx] = track;
    return { queue: nextQueue, index: existingIdx };
  }
  const nextQueue = [...queue, track];
  return { queue: nextQueue, index: nextQueue.length - 1 };
}

export function resolveAdjacentTrackIndex(
  currentIndex: number,
  queueLength: number,
  direction: 'next' | 'prev'
): number {
  if (queueLength <= 0) return -1;
  if (queueLength === 1) return 0;
  const safeIdx = currentIndex >= 0 && currentIndex < queueLength ? currentIndex : 0;
  if (direction === 'next') {
    return (safeIdx + 1) % queueLength;
  }
  return (safeIdx - 1 + queueLength) % queueLength;
}

import {
  scoreMusicCandidateForAudioPriority,
  type AudioPriorityOptions,
  type MusicRankingCandidate,
} from './musicSearchHelpers';

export function sortMusicSearchItemsByLyrics<
  T extends {
    hasSavedLyrics?: boolean;
    title?: string;
    artist?: string;
    channelName?: string;
    platform?: string;
  }
>(items: T[], options?: AudioPriorityOptions): T[] {
  if (items.length <= 1) return items;
  const withLyrics: T[] = [];
  const withoutLyrics: T[] = [];
  for (const item of items) {
    if (item.hasSavedLyrics) {
      withLyrics.push(item);
    } else {
      withoutLyrics.push(item);
    }
  }

  const sortGroupByAudioPriority = (group: T[]): T[] => {
    if (!options || group.length <= 1) return group;
    return group
      .map((item, idx) => ({
        item,
        idx,
        audioScore: scoreMusicCandidateForAudioPriority(
          item as MusicRankingCandidate,
          options
        ),
      }))
      .sort((a, b) => {
        if (b.audioScore !== a.audioScore) {
          return b.audioScore - a.audioScore;
        }
        return a.idx - b.idx;
      })
      .map((entry) => entry.item);
  };

  const sortedWithLyrics = sortGroupByAudioPriority(withLyrics);
  const sortedWithoutLyrics = sortGroupByAudioPriority(withoutLyrics);
  return [...sortedWithLyrics, ...sortedWithoutLyrics];
}

/**
 * 基于锚点时间戳投射当前权威播放进度，用于标签页后台节流或失焦恢复时补偿计时滞后。
 */
export function projectAuthoritativePlaybackTime(params: {
  baseTime: number;
  anchorAtMs: number;
  nowMs: number;
  isPlaying: boolean;
  duration?: number;
}): number {
  const safeBase = Number.isFinite(params.baseTime) ? Math.max(0, params.baseTime) : 0;
  const maxDur =
    typeof params.duration === 'number' && Number.isFinite(params.duration) && params.duration > 0
      ? params.duration
      : 0;
  if (!params.isPlaying || !Number.isFinite(params.anchorAtMs) || params.anchorAtMs <= 0) {
    return maxDur > 0 ? Math.min(maxDur, safeBase) : safeBase;
  }
  const elapsedSec = Math.max(0, (params.nowMs - params.anchorAtMs) / 1000);
  const projected = safeBase + elapsedSec;
  return maxDur > 0 ? Math.min(maxDur, projected) : projected;
}

/**
 * 判断全局播放器/语音房共享音乐在后台或切回前台时是否应当自动切到下一首：
 * - 严格区分「自然播完」与「主动暂停」（explicitUserPause === true 时绝不自动切歌）
 * - 队列少于 2 首或已在当前 token 触发过切歌时返回 false，避免重复跳歌
 */
export function shouldAutoAdvanceGlobalTrack(params: {
  queueLength: number;
  isPlaying: boolean;
  explicitUserPause: boolean;
  isSwitchingTrack: boolean;
  currentTime: number;
  duration: number;
  advanceToken: string;
  lastAdvanceToken: string;
  graceSec?: number;
}): boolean {
  if (params.queueLength <= 1) return false;
  if (!params.isPlaying || params.explicitUserPause || params.isSwitchingTrack) return false;
  if (!Number.isFinite(params.duration) || params.duration <= 5) return false;
  if (!Number.isFinite(params.currentTime) || params.currentTime <= 0) return false;
  if (!params.advanceToken || params.advanceToken === params.lastAdvanceToken) return false;
  const grace = Math.max(0.1, params.graceSec ?? 0.6);
  return params.currentTime >= params.duration - grace;
}


