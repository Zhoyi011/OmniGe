// client/src/utils/watchPartyParser.ts
// 语音房同步观影链接解析与校验（支持 YouTube 与 B站 / b23.tv）

import {
  extractBilibiliBvid,
  extractYouTubeVideoId,
  musicApi,
} from '../services/musicApi';
import type { WatchVideoPlatform } from '../services/voiceTypes';

export interface ParsedWatchVideo {
  platform: WatchVideoPlatform;
  videoId: string;
  part: number;
  rawUrl: string;
  title: string;
}

function extractBilibiliAvid(input: string): string | null {
  const match = input.match(/\bav(\d{4,})\b/i);
  return match?.[1] ? `av${match[1]}` : null;
}

function extractBilibiliPart(input: string): number {
  try {
    const u = new URL(input);
    const p = parseInt(u.searchParams.get('p') || '1', 10);
    return Number.isFinite(p) && p > 0 ? p : 1;
  } catch {
    const match = input.match(/[?&]p=(\d+)/i);
    if (match?.[1]) {
      const p = parseInt(match[1], 10);
      return Number.isFinite(p) && p > 0 ? p : 1;
    }
    return 1;
  }
}

export function buildBilibiliEmbedUrl(videoId: string, part = 1, muted = false): string {
  const safePart = Math.max(1, Math.floor(part || 1));
  if (/^av\d+$/i.test(videoId)) {
    const aid = videoId.replace(/^av/i, '');
    return `https://player.bilibili.com/player.html?aid=${encodeURIComponent(
      aid
    )}&page=${safePart}&autoplay=1&danmaku=0&high_quality=1&as_wide=1${muted ? '&muted=1' : ''}`;
  }
  return `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(
    videoId
  )}&page=${safePart}&autoplay=1&danmaku=0&high_quality=1&as_wide=1${muted ? '&muted=1' : ''}`;
}

export function buildYouTubeEmbedUrl(videoId: string, origin?: string): string {
  const originParam = origin ? `&origin=${encodeURIComponent(origin)}` : '';
  return `https://www.youtube.com/embed/${encodeURIComponent(
    videoId
  )}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1&controls=0&disablekb=1${originParam}`;
}

/**
 * 解析并校验用户输入的 YouTube / B站 视频链接。
 * 解析失败时返回明确的中文错误提示，绝不抛出未处理异常。
 */
export async function resolveWatchPartyUrl(
  inputUrl: string
): Promise<{ ok: true; data: ParsedWatchVideo } | { ok: false; error: string }> {
  const trimmed = (inputUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: '请输入 YouTube 或 B站 视频链接' };
  }

  let normalizedUrl = trimmed;
  if (!/^https?:\/\//i.test(normalizedUrl)) {
    // 支持直接粘贴 BV 号
    if (/^BV[0-9A-Za-z]{6,}$/.test(normalizedUrl)) {
      normalizedUrl = `https://www.bilibili.com/video/${normalizedUrl}`;
    } else if (/^(www\.)?(youtube\.com|youtu\.be|bilibili\.com|b23\.tv)/i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    } else {
      return { ok: false, error: '请输入有效的 http/https 视频链接（支持 YouTube 与 B站）' };
    }
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedUrl);
  } catch {
    return { ok: false, error: '视频链接格式无效，请检查后重试' };
  }

  const host = parsedUrl.hostname.toLowerCase();

  // 1. YouTube 直链解析
  if (
    host.includes('youtube.com') ||
    host.includes('youtu.be') ||
    host.includes('youtube-nocookie.com')
  ) {
    const ytId = extractYouTubeVideoId(normalizedUrl);
    if (!ytId) {
      return { ok: false, error: '未能从该 YouTube 链接中识别出有效视频 ID' };
    }
    const info = (await musicApi.getYouTubeInfo(ytId).catch(() => ({}))) as {
      title?: string;
    };
    return {
      ok: true,
      data: {
        platform: 'youtube',
        videoId: ytId,
        part: 1,
        rawUrl: `https://www.youtube.com/watch?v=${ytId}`,
        title: info?.title || `YouTube 视频 (${ytId})`,
      },
    };
  }

  // 2. B站 & b23.tv 短链解析（异常安全兜底）
  if (host.includes('bilibili.com') || host.includes('b23.tv')) {
    const part = extractBilibiliPart(normalizedUrl);
    let bvid = extractBilibiliBvid(normalizedUrl);
    let avid = extractBilibiliAvid(normalizedUrl);
    let resolvedTitle = '';
    let canonicalUrl = normalizedUrl;

    if (host.includes('b23.tv') || (!bvid && !avid)) {
      try {
        const resolved = await Promise.race([
          musicApi.resolveMediaUrl(normalizedUrl),
          new Promise<null>((_, reject) =>
            setTimeout(() => reject(new Error('B站链接解析超时')), 9000)
          ),
        ]);
        if (resolved?.videoUrl) {
          canonicalUrl = resolved.videoUrl;
          bvid = extractBilibiliBvid(resolved.videoUrl) || bvid;
          avid = extractBilibiliAvid(resolved.videoUrl) || avid;
          resolvedTitle = resolved.title || '';
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : undefined;
        return {
          ok: false,
          error: msg || 'B站短链解析超时或无法访问，请复制完整 BV 链接重试',
        };
      }
    }

    const finalId = bvid || avid;
    if (!finalId) {
      return {
        ok: false,
        error: '未能识别该 B站 视频（请粘贴包含 BV 号或 av 号的投稿视频链接，暂不支持番剧加密流）',
      };
    }

    if (!resolvedTitle && bvid) {
      const info = (await musicApi.getBilibiliInfo(bvid).catch(() => ({}))) as {
        title?: string;
      };
      resolvedTitle = info?.title || '';
    }

    return {
      ok: true,
      data: {
        platform: 'bilibili',
        videoId: finalId,
        part,
        rawUrl: bvid ? `https://www.bilibili.com/video/${bvid}?p=${part}` : canonicalUrl,
        title: resolvedTitle || `B站视频 (${finalId})`,
      },
    };
  }

  return {
    ok: false,
    error: '目前同步观影仅支持 YouTube 与 B站（bilibili.com / b23.tv）视频链接',
  };
}
