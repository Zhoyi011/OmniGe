// supabase/functions/media-proxy/index.ts
// Supabase Edge Function：音乐搜索代理（YouTube / Bilibili）、音视频元数据解析 & 外链安全预览抓取
// 部署命令：supabase functions deploy media-proxy

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://omnige.ai.studio',
  'https://moxiangge.ai.studio',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'tauri://localhost',
]);

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  const allowlistRaw = (Deno.env.get('ALLOWED_ORIGINS') ?? '').trim();
  if (allowlistRaw) {
    const allowed = allowlistRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return allowed.includes(origin);
  }
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      (hostname === 'omnige.ai.studio' ||
        hostname.endsWith('.omnige.ai.studio') ||
        hostname === 'moxiangge.ai.studio' ||
        hostname.endsWith('.run.app'))
    ) {
      return true;
    }
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function parsePublishableKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const dict = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof dict.default === 'string' && dict.default.trim()) return dict.default.trim();
      for (const v of Object.values(dict)) {
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
    } catch {
      // ignore malformed json
    }
  }
  return trimmed.split(',').map((s) => s.trim()).find(Boolean) || '';
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

type MusicPlatform =
  | 'youtube'
  | 'bilibili'
  | 'spotify'
  | 'soundcloud'
  | 'netease'
  | 'qqmusic'
  | 'audio'
  | 'external';

interface NormalizedMusicItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: MusicPlatform;
  duration?: string;
  durationSeconds?: number;
  channelName?: string;
  publishDate?: string;
  playCount?: number;
  danmakuCount?: number;
}

function jsonResponse(
  payload: unknown,
  status = 200,
  corsHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function stripHtmlTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, '')).trim();
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return _;
      }
    })
    .replace(/&#(\d+);/gi, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return _;
      }
    });
}

function normalizeUrlProtocol(url: string): string {
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  return url;
}

function formatDurationSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function parseDurationToSeconds(durationStr?: string | number): number {
  if (typeof durationStr === 'number') {
    return Number.isFinite(durationStr) && durationStr > 0 ? Math.floor(durationStr) : 0;
  }
  if (!durationStr || typeof durationStr !== 'string') return 0;
  const isoMatch = durationStr.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (isoMatch) {
    const h = parseInt(isoMatch[1] || '0', 10);
    const m = parseInt(isoMatch[2] || '0', 10);
    const s = parseInt(isoMatch[3] || '0', 10);
    return h * 3600 + m * 60 + s;
  }
  const parts = durationStr.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

// =========================================================================
// Pure TypeScript MD5 (for Bilibili WBI signing)
// =========================================================================
function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const msgLen = bytes.length;
  const bitLen = msgLen * 8;
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[msgLen] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const rot = s[i];
      B = (B + ((F << rot) | (F >>> (32 - rot)))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const toHex = (n: number) =>
    [0, 8, 16, 24].map((shift) => ((n >>> shift) & 0xff).toString(16).padStart(2, '0')).join('');
  return toHex(a0) + toHex(b0) + toHex(c0) + toHex(d0);
}

// =========================================================================
// SSRF 防护：严格阻断内网、回环、链路本地地址、IPv6 私有地址及非常规端口
// =========================================================================
function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((n) => parseInt(n, 10));
    if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  if (!host.includes('.')) return true;

  return false;
}

function validateSafeHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      return null;
    }
    if (isBlockedHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function safeFetchExternalPage(targetUrl: string): Promise<{
  finalUrl: string;
  redirectCount: number;
  response: Response;
}> {
  let currentUrl = targetUrl;
  let redirectCount = 0;

  while (redirectCount <= 5) {
    const validated = validateSafeHttpUrl(currentUrl);
    if (!validated) {
      throw new Error('Blocked unsafe or private network URL');
    }

    const response = await fetchWithTimeout(
      validated.toString(),
      {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
      },
      8000
    );

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { finalUrl: validated.toString(), redirectCount, response };
      }
      const resolvedNext = new URL(location, validated.toString()).toString();
      if (!validateSafeHttpUrl(resolvedNext)) {
        throw new Error('Redirect points to a blocked or invalid URL');
      }
      currentUrl = resolvedNext;
      redirectCount += 1;
      continue;
    }

    return { finalUrl: validated.toString(), redirectCount, response };
  }

  throw new Error('Too many redirects');
}

async function readTextLimited(response: Response, maxBytes = 512 * 1024): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        if (remaining <= 0) break;
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        chunks.push(slice);
        total += slice.byteLength;
        if (total >= maxBytes) break;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

// =========================================================================
// Bilibili Session Cookie (spi) + WBI Signing & Search
// =========================================================================
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

let bilibiliSessionCache: {
  cookie: string;
  imgKey: string;
  subKey: string;
  expiresAt: number;
} | null = null;

async function getBilibiliSession(): Promise<{ cookie: string; imgKey: string; subKey: string }> {
  const now = Date.now();
  if (bilibiliSessionCache && bilibiliSessionCache.expiresAt > now) {
    return bilibiliSessionCache;
  }

  let buvid3 = '';
  let buvid4 = '';
  let imgKey = '';
  let subKey = '';

  try {
    const spiRes = await fetchWithTimeout(
      'https://api.bilibili.com/x/frontend/finger/spi',
      {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: 'https://www.bilibili.com/',
        },
      },
      5000
    );
    if (spiRes.ok) {
      const spiJson = await spiRes.json();
      buvid3 = String(spiJson?.data?.b_3 || '');
      buvid4 = String(spiJson?.data?.b_4 || '');
    }
  } catch {
    // ignore spi failure
  }

  const cookieParts: string[] = [];
  if (buvid3) cookieParts.push(`buvid3=${buvid3}`);
  if (buvid4) cookieParts.push(`buvid4=${buvid4}`);
  cookieParts.push(`b_nut=${Math.floor(now / 1000)}`);
  const cookie = cookieParts.join('; ');

  try {
    const navRes = await fetchWithTimeout(
      'https://api.bilibili.com/x/web-interface/nav',
      {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: 'https://www.bilibili.com/',
          ...(cookie ? { Cookie: cookie } : {}),
        },
      },
      5000
    );
    if (navRes.ok) {
      const navJson = await navRes.json();
      const imgUrl = String(navJson?.data?.wbi_img?.img_url || '');
      const subUrl = String(navJson?.data?.wbi_img?.sub_url || '');
      imgKey = imgUrl.split('/').pop()?.split('.')[0] || '';
      subKey = subUrl.split('/').pop()?.split('.')[0] || '';
    }
  } catch {
    // ignore nav failure
  }

  bilibiliSessionCache = {
    cookie,
    imgKey,
    subKey,
    expiresAt: now + 20 * 60 * 1000,
  };
  return bilibiliSessionCache;
}

function signBilibiliWbi(
  params: Record<string, string | number>,
  imgKey: string,
  subKey: string
): string {
  const rawKey = imgKey + subKey;
  if (rawKey.length < 32) {
    return new URLSearchParams(
      Object.entries(params).map(([k, v]) => [k, String(v)])
    ).toString();
  }
  const mixinKey = MIXIN_KEY_ENC_TAB.map((i) => rawKey[i] || '').join('').slice(0, 32);
  const wts = Math.floor(Date.now() / 1000);
  const allParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    allParams[k] = String(v).replace(/[!'()*]/g, '');
  }
  allParams.wts = String(wts);

  const query = Object.keys(allParams)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(allParams[k])}`)
    .join('&');
  const wRid = md5Hex(query + mixinKey);
  return `${query}&w_rid=${wRid}`;
}

async function searchBilibili(query: string): Promise<NormalizedMusicItem[]> {
  const session = await getBilibiliSession();
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Referer: 'https://search.bilibili.com/',
    Origin: 'https://search.bilibili.com',
    Accept: 'application/json, text/plain, */*',
  };
  if (session.cookie) {
    headers.Cookie = session.cookie;
  }

  const wbiQuery = signBilibiliWbi(
    {
      search_type: 'video',
      keyword: query,
      page: 1,
      page_size: 15,
    },
    session.imgKey,
    session.subKey
  );

  const candidateUrls = [
    `https://api.bilibili.com/x/web-interface/wbi/search/type?${wbiQuery}`,
    `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
      query
    )}&page=1&page_size=15`,
    `https://api.bilibili.com/x/web-interface/wbi/search/all/v2?${signBilibiliWbi(
      { keyword: query, page: 1 },
      session.imgKey,
      session.subKey
    )}`,
  ];

  for (const apiUrl of candidateUrls) {
    try {
      const res = await fetchWithTimeout(apiUrl, { headers }, 7000);
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.code !== 0) continue;

      if (Array.isArray(json?.data?.result)) {
        // search/type returns flat items; search/all/v2 returns typed blocks
        const first = json.data.result[0];
        if (first && typeof first === 'object' && 'result_type' in first) {
          const videoBlock = json.data.result.find(
            (b: any) => b?.result_type === 'video' && Array.isArray(b?.data)
          );
          if (videoBlock?.data?.length > 0) {
            return mapBilibiliItems(videoBlock.data.slice(0, 12));
          }
        } else if (json.data.result.length > 0) {
          return mapBilibiliItems(json.data.result.slice(0, 12));
        }
      }
    } catch {
      // try next Bilibili endpoint
    }
  }

  return [];
}

function mapBilibiliItems(rows: any[]): NormalizedMusicItem[] {
  return rows
    .filter((item) => item && (item.bvid || item.aid))
    .map((item) => {
      const bvid = String(item.bvid || `av${item.aid}`);
      const durSeconds = parseDurationToSeconds(item.duration);
      const pubDate =
        typeof item.pubdate === 'number' && item.pubdate > 0
          ? new Date(item.pubdate * 1000).toISOString().slice(0, 10)
          : undefined;
      return {
        id: bvid,
        title: stripHtmlTags(String(item.title || bvid)),
        artist: String(item.author || 'UP主'),
        channelName: String(item.author || 'UP主'),
        coverUrl: normalizeUrlProtocol(String(item.pic || '')),
        videoUrl: `https://www.bilibili.com/video/${bvid}`,
        platform: 'bilibili' as const,
        duration: durSeconds > 0 ? formatDurationSeconds(durSeconds) : String(item.duration || ''),
        durationSeconds: durSeconds || undefined,
        publishDate: pubDate,
        playCount: typeof item.play === 'number' ? item.play : undefined,
        danmakuCount: typeof item.video_review === 'number' ? item.video_review : undefined,
      };
    });
}

async function getBilibiliVideoInfo(videoIdOrUrl: string) {
  const bvidMatch = videoIdOrUrl.match(/BV[0-9A-Za-z]+/);
  const aidMatch = !bvidMatch ? videoIdOrUrl.match(/(?:^|\/|av)(\d{4,})/i) : null;
  const queryParam = bvidMatch
    ? `bvid=${encodeURIComponent(bvidMatch[0])}`
    : aidMatch
    ? `aid=${encodeURIComponent(aidMatch[1])}`
    : `bvid=${encodeURIComponent(videoIdOrUrl.trim())}`;

  const res = await fetchWithTimeout(
    `https://api.bilibili.com/x/web-interface/view?${queryParam}`,
    {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: 'https://www.bilibili.com/',
      },
    },
    8000
  );

  if (!res.ok) {
    throw new Error(`Bilibili view HTTP ${res.status}`);
  }

  const json = await res.json();
  const data = json?.data;
  if (!data) {
    throw new Error(json?.message || '未找到该 Bilibili 视频');
  }

  return {
    bvid: data.bvid ? String(data.bvid) : undefined,
    title: String(data.title || bvidMatch?.[0] || 'Bilibili 视频'),
    channelName: String(data.owner?.name || 'Bilibili UP主'),
    channelId: data.owner?.mid ? String(data.owner.mid) : undefined,
    publishDate:
      typeof data.pubdate === 'number'
        ? new Date(data.pubdate * 1000).toISOString().slice(0, 10)
        : undefined,
    duration: typeof data.duration === 'number' ? data.duration : undefined,
    coverUrl: normalizeUrlProtocol(String(data.pic || '')),
    playCount: typeof data.stat?.view === 'number' ? data.stat.view : undefined,
    likeCount: typeof data.stat?.like === 'number' ? data.stat.like : undefined,
    danmakuCount: typeof data.stat?.danmaku === 'number' ? data.stat.danmaku : undefined,
  };
}

// =========================================================================
// YouTube Search (InnerTube -> Piped/Invidious -> HTML -> iTunes Audio)
// =========================================================================
function extractYouTubeItemsFromInitialData(initialData: any): NormalizedMusicItem[] {
  const sections =
    initialData?.contents?.twoColumnSearchResultsRenderer?.primaryContents
      ?.sectionListRenderer?.contents || [];

  const items: NormalizedMusicItem[] = [];
  for (const section of sections) {
    const contents = section?.itemSectionRenderer?.contents || [];
    for (const entry of contents) {
      const vr = entry?.videoRenderer;
      if (!vr || !vr.videoId) continue;

      const videoId = String(vr.videoId);
      const title =
        vr.title?.runs?.map((r: any) => r.text).join('') ||
        vr.title?.simpleText ||
        videoId;
      const artist =
        vr.ownerText?.runs?.[0]?.text ||
        vr.longBylineText?.runs?.[0]?.text ||
        vr.shortBylineText?.runs?.[0]?.text ||
        'YouTube';
      const thumbs = vr.thumbnail?.thumbnails || [];
      const coverUrl =
        thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const durationText = vr.lengthText?.simpleText || '';
      const durationSeconds = parseDurationToSeconds(durationText);

      items.push({
        id: videoId,
        title,
        artist,
        channelName: artist,
        coverUrl,
        videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
        platform: 'youtube',
        duration: durationText || undefined,
        durationSeconds: durationSeconds || undefined,
      });

      if (items.length >= 12) return items;
    }
  }
  return items;
}

async function searchYouTubeViaInnerTube(query: string): Promise<NormalizedMusicItem[]> {
  const res = await fetchWithTimeout(
    'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
    {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/json',
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20241126.01.00',
            hl: 'zh-CN',
            gl: 'US',
          },
        },
        query,
      }),
    },
    7000
  );

  if (!res.ok) {
    throw new Error(`YouTube InnerTube HTTP ${res.status}`);
  }
  const data = await res.json();
  return extractYouTubeItemsFromInitialData(data);
}

async function searchYouTubeViaHtml(query: string): Promise<NormalizedMusicItem[]> {
  const res = await fetchWithTimeout(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+678; SOCS=CAI',
      },
    },
    7500
  );

  if (!res.ok) {
    throw new Error(`YouTube HTML HTTP ${res.status}`);
  }

  const html = await readTextLimited(res, 950 * 1024);
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) continue;
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx === -1) continue;
    try {
      const initialData = JSON.parse(html.slice(jsonStart, endIdx));
      const parsed = extractYouTubeItemsFromInitialData(initialData);
      if (parsed.length > 0) return parsed;
    } catch {
      // try next marker
    }
  }
  return [];
}

async function searchYouTubeViaPiped(query: string): Promise<NormalizedMusicItem[]> {
  const endpoints = [
    `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(query)}&filter=videos`,
    `https://pipedapi.adminforge.de/search?q=${encodeURIComponent(query)}&filter=videos`,
    `https://api.piped.private.coffee/search?q=${encodeURIComponent(query)}&filter=videos`,
    `https://inv.nadeko.net/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
    `https://invidious.nerdvpn.de/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
        4500
      );
      if (!res.ok) continue;
      const data = await res.json();

      if (Array.isArray(data?.items)) {
        const mapped: NormalizedMusicItem[] = [];
        for (const item of data.items) {
          const urlPath = String(item.url || '');
          const match = urlPath.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
          const videoId = match ? match[1] : '';
          if (!videoId) continue;
          const durSec = typeof item.duration === 'number' ? item.duration : 0;
          mapped.push({
            id: videoId,
            title: String(item.title || videoId),
            artist: String(item.uploaderName || 'YouTube'),
            channelName: String(item.uploaderName || 'YouTube'),
            coverUrl:
              String(item.thumbnail || '') || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
            platform: 'youtube',
            duration: durSec > 0 ? formatDurationSeconds(durSec) : undefined,
            durationSeconds: durSec > 0 ? durSec : undefined,
            playCount: typeof item.views === 'number' ? item.views : undefined,
          });
          if (mapped.length >= 12) break;
        }
        if (mapped.length > 0) return mapped;
      }

      if (Array.isArray(data)) {
        const mapped: NormalizedMusicItem[] = [];
        for (const item of data) {
          if (!item?.videoId) continue;
          const durSec = typeof item.lengthSeconds === 'number' ? item.lengthSeconds : 0;
          const thumb =
            item.videoThumbnails?.[0]?.url ||
            `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
          mapped.push({
            id: String(item.videoId),
            title: String(item.title || item.videoId),
            artist: String(item.author || 'YouTube'),
            channelName: String(item.author || 'YouTube'),
            coverUrl: thumb,
            videoUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
            platform: 'youtube',
            duration: durSec > 0 ? formatDurationSeconds(durSec) : undefined,
            durationSeconds: durSec > 0 ? durSec : undefined,
            playCount: typeof item.viewCount === 'number' ? item.viewCount : undefined,
          });
          if (mapped.length >= 12) break;
        }
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // try next mirror
    }
  }
  return [];
}

async function searchItunesMusicFallback(query: string): Promise<NormalizedMusicItem[]> {
  try {
    const res = await fetchWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=10`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
      6000
    );
    if (!res.ok) return [];
    const data = await res.json();
    const rows = Array.isArray(data?.results) ? data.results : [];
    return rows
      .filter((r: any) => r?.trackId && r?.trackName)
      .map((r: any) => {
        const durSec =
          typeof r.trackTimeMillis === 'number' && r.trackTimeMillis > 0
            ? Math.round(r.trackTimeMillis / 1000)
            : undefined;
        const rawArtwork = String(r.artworkUrl100 || r.artworkUrl60 || '');
        const coverUrl = rawArtwork.replace('100x100bb', '400x400bb').replace('60x60bb', '400x400bb');
        const audioOrViewUrl = String(r.previewUrl || r.trackViewUrl || '');
        return {
          id: `itunes-${r.trackId}`,
          title: String(r.trackName),
          artist: String(r.artistName || '未知歌手'),
          channelName: String(r.collectionName || r.artistName || 'Apple Music'),
          coverUrl,
          videoUrl: audioOrViewUrl,
          platform: r.previewUrl ? ('audio' as const) : ('external' as const),
          duration: durSec ? formatDurationSeconds(durSec) : undefined,
          durationSeconds: durSec,
          publishDate: typeof r.releaseDate === 'string' ? r.releaseDate.slice(0, 10) : undefined,
        };
      })
      .filter((item: NormalizedMusicItem) => Boolean(item.videoUrl));
  } catch {
    return [];
  }
}

async function searchYouTube(query: string): Promise<NormalizedMusicItem[]> {
  try {
    const innerTubeResults = await searchYouTubeViaInnerTube(query);
    if (innerTubeResults.length > 0) return innerTubeResults;
  } catch {
    // fallback to HTML / Piped
  }

  try {
    const htmlResults = await searchYouTubeViaHtml(query);
    if (htmlResults.length > 0) return htmlResults;
  } catch {
    // fallback to Piped
  }

  try {
    const pipedResults = await searchYouTubeViaPiped(query);
    if (pipedResults.length > 0) return pipedResults;
  } catch {
    // fallback to iTunes
  }

  return searchItunesMusicFallback(query);
}

function extractCleanYouTubeId(input: string): string | null {
  const match = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/i
  );
  if (!match?.[1]) return null;
  return match[1].split(/[?&#/]/)[0] || null;
}

async function getYouTubeVideoInfo(videoIdOrUrl: string) {
  const extracted = extractCleanYouTubeId(videoIdOrUrl);
  const videoId = extracted || videoIdOrUrl.trim().split(/[?&#/]/)[0];
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

  const oembedPromise = fetchWithTimeout(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`,
    { headers: { 'User-Agent': USER_AGENT } },
    6500
  );

  let title = '';
  let channelName = '';
  let coverUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let duration: number | undefined;
  let publishDate: string | undefined;

  try {
    const res = await oembedPromise;
    if (res.ok) {
      const data = await res.json();
      title = data?.title ? String(data.title) : '';
      channelName = data?.author_name ? String(data.author_name) : '';
      if (data?.thumbnail_url) coverUrl = String(data.thumbnail_url);
    }
  } catch {
    // try HTML page fallback below
  }

  // Try fetching lightweight metadata (duration / publishDate / fallback title)
  try {
    const pageRes = await fetchWithTimeout(
      watchUrl,
      {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+678; SOCS=CAI',
        },
      },
      5500
    );
    if (pageRes.ok) {
      const html = await readTextLimited(pageRes, 250 * 1024);
      if (!title) title = extractTitle(html).replace(/\s*-\s*YouTube$/i, '');
      const durMeta = extractMetaContent(html, 'itemprop', 'duration');
      if (durMeta) {
        const parsedSec = parseDurationToSeconds(durMeta);
        if (parsedSec > 0) duration = parsedSec;
      }
      if (!duration) {
        const lenMatch = html.match(/"lengthSeconds":"(\d+)"/);
        if (lenMatch?.[1]) {
          const sec = parseInt(lenMatch[1], 10);
          if (sec > 0) duration = sec;
        }
      }
      const dateMeta =
        extractMetaContent(html, 'itemprop', 'datePublished') ||
        extractMetaContent(html, 'itemprop', 'uploadDate');
      if (dateMeta) publishDate = dateMeta.slice(0, 10);
      if (!channelName) {
        const authorMatch = html.match(/"author":"([^"]+)"/);
        if (authorMatch?.[1]) channelName = authorMatch[1];
      }
    }
  } catch {
    // ignore metadata enrich error
  }

  if (!title) {
    throw new Error('未能获取 YouTube 视频详情');
  }

  return {
    videoId,
    title,
    channelName: channelName || 'YouTube',
    coverUrl,
    duration,
    publishDate,
  };
}

// =========================================================================
// HTML Metadata Extraction, Media URL Resolver & Link Preview
// =========================================================================
function extractMetaContent(html: string, attrName: string, attrValue: string): string {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta[^>]*${attrName}\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']*)["'][^>]*>`,
    'i'
  );
  const patternB = new RegExp(
    `<meta[^>]*content\\s*=\\s*["']([^"']*)["'][^>]*${attrName}\\s*=\\s*["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = html.match(patternA) || html.match(patternB);
  return match?.[1] ? decodeHtmlEntities(match[1].trim()) : '';
}

function extractTitle(html: string): string {
  const ogTitle =
    extractMetaContent(html, 'property', 'og:title') ||
    extractMetaContent(html, 'name', 'twitter:title');
  if (ogTitle) return ogTitle;
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return titleMatch?.[1] ? stripHtmlTags(titleMatch[1]) : '';
}

function extractFavicon(html: string, baseUrl: string): string {
  const iconPattern =
    /<link[^>]*rel\s*=\s*["'](?:shortcut\s+icon|icon|apple-touch-icon)["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i;
  const iconPatternRev =
    /<link[^>]*href\s*=\s*["']([^"']+)["'][^>]*rel\s*=\s*["'](?:shortcut\s+icon|icon|apple-touch-icon)["'][^>]*>/i;
  const match = html.match(iconPattern) || html.match(iconPatternRev);
  if (match?.[1]) {
    try {
      const resolved = new URL(match[1].trim(), baseUrl).toString();
      const safe = validateSafeHttpUrl(resolved);
      if (safe) return safe.toString();
    } catch {
      // fall through
    }
  }
  try {
    const parsed = validateSafeHttpUrl(baseUrl);
    return parsed ? `${parsed.origin}/favicon.ico` : '';
  } catch {
    return '';
  }
}

async function resolveMediaByUrl(rawUrl: string): Promise<NormalizedMusicItem | null> {
  const parsedInput = validateSafeHttpUrl(rawUrl);
  if (!parsedInput) return null;

  let expandedUrl = parsedInput.toString();
  let html = '';

  // Expand short links or fetch metadata for non-YT/Bili URLs
  const needsExpand = /(b23\.tv|t\.cn|163cn\.tv|c\.y\.qq\.com|youtu\.be|spotify\.link|on\.soundcloud\.com)/i.test(
    expandedUrl
  );
  const directYtId = extractCleanYouTubeId(expandedUrl);
  const directBvidMatch = expandedUrl.match(/BV[0-9A-Za-z]+/);

  if (!directYtId && !directBvidMatch) {
    try {
      const fetched = await safeFetchExternalPage(expandedUrl);
      expandedUrl = fetched.finalUrl;
      const ctype = (fetched.response.headers.get('content-type') || '').toLowerCase();
      if (ctype.startsWith('audio/')) {
        const fname = new URL(expandedUrl).pathname.split('/').pop() || '音频文件';
        return {
          id: md5Hex(expandedUrl).slice(0, 12),
          title: decodeURIComponent(fname.replace(/\.[a-z0-9]+$/i, '')),
          artist: new URL(expandedUrl).hostname.replace(/^www\./, ''),
          coverUrl: '',
          videoUrl: expandedUrl,
          platform: 'audio',
        };
      }
      if (ctype.includes('text/html') || ctype.includes('xhtml')) {
        html = await readTextLimited(fetched.response, 400 * 1024);
      }
    } catch {
      // keep expandedUrl as parsedInput if network fetch fails
    }
  } else if (needsExpand) {
    try {
      const fetched = await safeFetchExternalPage(expandedUrl);
      expandedUrl = fetched.finalUrl;
    } catch {
      // ignore expand error
    }
  }

  // 1. YouTube (youtube.com / youtu.be / music.youtube.com / shorts)
  const ytId = extractCleanYouTubeId(expandedUrl);
  if (ytId) {
    try {
      const info = await getYouTubeVideoInfo(ytId);
      return {
        id: ytId,
        title: info.title,
        artist: info.channelName,
        channelName: info.channelName,
        coverUrl: info.coverUrl,
        videoUrl: `https://www.youtube.com/watch?v=${ytId}`,
        platform: 'youtube',
        duration: info.duration ? formatDurationSeconds(info.duration) : undefined,
        durationSeconds: info.duration,
        publishDate: info.publishDate,
      };
    } catch {
      return {
        id: ytId,
        title: `YouTube (${ytId})`,
        artist: 'YouTube',
        channelName: 'YouTube',
        coverUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        videoUrl: `https://www.youtube.com/watch?v=${ytId}`,
        platform: 'youtube',
      };
    }
  }

  // 2. Bilibili (bilibili.com / expanded b23.tv)
  const bvidMatch = expandedUrl.match(/BV[0-9A-Za-z]+/);
  const aidMatch = !bvidMatch ? expandedUrl.match(/bilibili\.com\/video\/av(\d+)/i) : null;
  if (bvidMatch || aidMatch) {
    const targetId = bvidMatch ? bvidMatch[0] : `av${aidMatch![1]}`;
    try {
      const info = await getBilibiliVideoInfo(targetId);
      const resolvedBvid = info.bvid || targetId;
      return {
        id: resolvedBvid,
        title: info.title,
        artist: info.channelName,
        channelName: info.channelName,
        coverUrl: info.coverUrl,
        videoUrl: `https://www.bilibili.com/video/${resolvedBvid}`,
        platform: 'bilibili',
        duration: info.duration ? formatDurationSeconds(info.duration) : undefined,
        durationSeconds: info.duration,
        publishDate: info.publishDate,
        playCount: info.playCount,
        danmakuCount: info.danmakuCount,
      };
    } catch {
      return {
        id: targetId,
        title: `Bilibili (${targetId})`,
        artist: 'Bilibili UP主',
        channelName: 'Bilibili UP主',
        coverUrl: '',
        videoUrl: `https://www.bilibili.com/video/${targetId}`,
        platform: 'bilibili',
      };
    }
  }

  // 3. Direct audio file link
  if (/\.(mp3|m4a|wav|ogg|flac|aac)(\?.*)?$/i.test(expandedUrl)) {
    const fname = new URL(expandedUrl).pathname.split('/').pop() || '在线音频';
    return {
      id: md5Hex(expandedUrl).slice(0, 12),
      title: decodeURIComponent(fname.replace(/\.[a-z0-9]+$/i, '')),
      artist: new URL(expandedUrl).hostname.replace(/^www\./, ''),
      coverUrl: '',
      videoUrl: expandedUrl,
      platform: 'audio',
    };
  }

  // 4. Music platforms (Spotify / SoundCloud / NetEase / QQ Music / Apple Music)
  const lower = expandedUrl.toLowerCase();
  const isSpotify = lower.includes('open.spotify.com');
  const isSoundCloud = lower.includes('soundcloud.com');
  const isNetease = lower.includes('music.163.com');
  const isQqMusic = lower.includes('y.qq.com');
  const isAppleMusic = lower.includes('music.apple.com');

  if (isSpotify || isSoundCloud || isNetease || isQqMusic || isAppleMusic) {
    let title = '';
    let artist = '';
    let coverUrl = '';

    if (isSpotify || isSoundCloud) {
      try {
        const oembedEndpoint = isSpotify
          ? `https://open.spotify.com/oembed?url=${encodeURIComponent(expandedUrl)}`
          : `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(expandedUrl)}`;
        const oeRes = await fetchWithTimeout(oembedEndpoint, { headers: { 'User-Agent': USER_AGENT } }, 5000);
        if (oeRes.ok) {
          const oe = await oeRes.json();
          title = oe?.title ? String(oe.title) : '';
          artist = oe?.author_name ? String(oe.author_name) : '';
          coverUrl = oe?.thumbnail_url ? String(oe.thumbnail_url) : '';
        }
      } catch {
        // fallback to HTML meta below
      }
    }

    if (!html && !title) {
      try {
        const fetched = await safeFetchExternalPage(expandedUrl);
        html = await readTextLimited(fetched.response, 400 * 1024);
      } catch {
        // ignore
      }
    }

    if (html) {
      if (!title) title = extractTitle(html);
      if (!coverUrl) {
        coverUrl =
          extractMetaContent(html, 'property', 'og:image') ||
          extractMetaContent(html, 'name', 'twitter:image');
      }
      if (!artist) {
        artist =
          extractMetaContent(html, 'property', 'music:musician_description') ||
          extractMetaContent(html, 'name', 'author') ||
          '';
      }
      // Clean NetEase/QQ/Spotify suffixes
      title = title
        .replace(/\s*-\s*(单曲\s*-\s*网易云音乐|网易云音乐|QQ音乐.*|Spotify|Apple Music)$/i, '')
        .trim();
      if (!artist && title.includes(' - ')) {
        const parts = title.split(' - ');
        if (parts.length >= 2) {
          title = parts[0].trim();
          artist = parts[1].trim();
        }
      }
    }

    const platform: MusicPlatform = isSpotify
      ? 'spotify'
      : isSoundCloud
      ? 'soundcloud'
      : isNetease
      ? 'netease'
      : isQqMusic
      ? 'qqmusic'
      : 'external';

    const songIdMatch = expandedUrl.match(/(?:id=|track\/|songDetail\/)([A-Za-z0-9]+)/i);
    return {
      id: songIdMatch?.[1] || md5Hex(expandedUrl).slice(0, 12),
      title: title || new URL(expandedUrl).hostname.replace(/^www\./, ''),
      artist:
        artist ||
        (isSpotify
          ? 'Spotify'
          : isSoundCloud
          ? 'SoundCloud'
          : isNetease
          ? '网易云音乐'
          : isQqMusic
          ? 'QQ音乐'
          : 'Apple Music'),
      coverUrl: normalizeUrlProtocol(coverUrl),
      videoUrl: expandedUrl,
      platform,
    };
  }

  return null;
}

function classifyLinkType(url: string): 'image' | 'video' | 'social' | 'github' | 'website' {
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp|ico)(\?.*)?$/i.test(url)) return 'image';
  if (
    /(youtube\.com|youtu\.be|music\.youtube\.com|bilibili\.com|b23\.tv|vimeo\.com|tiktok\.com|douyin\.com|open\.spotify\.com|soundcloud\.com|music\.163\.com|y\.qq\.com|music\.apple\.com)/i.test(
      url
    )
  ) {
    return 'video';
  }
  if (/(twitter\.com|x\.com|facebook\.com|instagram\.com|t\.me|discord\.com|reddit\.com)/i.test(url)) {
    return 'social';
  }
  if (/github\.com/i.test(url)) return 'github';
  return 'website';
}

function assessRisk(url: string, domain: string): {
  riskLevel: 'safe' | 'suspicious' | 'dangerous';
  warnings: string[];
  isShortUrl: boolean;
} {
  const shortDomains = [
    'bit.ly',
    't.co',
    'tinyurl.com',
    'b23.tv',
    'dwz.cn',
    'is.gd',
    'rb.gy',
    'shorturl.at',
    '163cn.tv',
  ];
  const isShortUrl = shortDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
  const warnings: string[] = [];
  let riskLevel: 'safe' | 'suspicious' | 'dangerous' = 'safe';

  if (url.startsWith('http://')) {
    warnings.push('该链接未使用 HTTPS 加密传输，请注意隐私保护');
    riskLevel = 'suspicious';
  }
  if (domain.startsWith('xn--')) {
    warnings.push('检测到国际化编码域名（Punycode），请核对真实站点名称');
    riskLevel = 'suspicious';
  }

  return { riskLevel, warnings, isShortUrl };
}

async function fetchLinkPreview(rawUrl: string) {
  const parsedInput = validateSafeHttpUrl(rawUrl);
  if (!parsedInput) {
    throw new Error('不支持或存在安全风险的链接地址');
  }

  const inputDomain = parsedInput.hostname.replace(/^www\./, '');
  const riskMeta = assessRisk(parsedInput.toString(), inputDomain);

  const { finalUrl, redirectCount, response } = await safeFetchExternalPage(parsedInput.toString());
  const finalParsed = new URL(finalUrl);
  const finalDomain = finalParsed.hostname.replace(/^www\./, '');
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (contentType.startsWith('image/')) {
    return {
      originalUrl: rawUrl,
      expandedUrl: finalUrl !== parsedInput.toString() ? finalUrl : undefined,
      url: finalUrl,
      title: finalParsed.pathname.split('/').pop() || finalDomain,
      description: '图片资源链接',
      image: finalUrl,
      favicon: `${finalParsed.origin}/favicon.ico`,
      siteName: finalDomain,
      type: 'image',
      linkType: 'image' as const,
      domain: finalDomain,
      riskLevel: riskMeta.riskLevel,
      warnings: riskMeta.warnings,
      isShortUrl: riskMeta.isShortUrl || redirectCount > 0,
    };
  }

  const html = await readTextLimited(response, 512 * 1024);
  const title = extractTitle(html) || finalDomain;
  const description =
    extractMetaContent(html, 'property', 'og:description') ||
    extractMetaContent(html, 'name', 'description') ||
    extractMetaContent(html, 'name', 'twitter:description') ||
    '';
  const rawImage =
    extractMetaContent(html, 'property', 'og:image') ||
    extractMetaContent(html, 'name', 'twitter:image') ||
    '';

  let resolvedImage = '';
  if (rawImage) {
    try {
      const imgUrl = new URL(rawImage, finalUrl).toString();
      if (validateSafeHttpUrl(imgUrl)) resolvedImage = imgUrl;
    } catch {
      resolvedImage = '';
    }
  }

  const siteName =
    extractMetaContent(html, 'property', 'og:site_name') || finalDomain;
  const ogType = extractMetaContent(html, 'property', 'og:type') || 'website';
  const favicon = extractFavicon(html, finalUrl);

  return {
    originalUrl: rawUrl,
    expandedUrl: finalUrl !== parsedInput.toString() ? finalUrl : undefined,
    url: finalUrl,
    title,
    description,
    image: resolvedImage,
    favicon,
    siteName,
    type: ogType,
    linkType: classifyLinkType(finalUrl),
    domain: finalDomain,
    riskLevel: riskMeta.riskLevel,
    warnings: riskMeta.warnings,
    isShortUrl: riskMeta.isShortUrl || redirectCount > 0,
  };
}

// =========================================================================
// Main Request Handler
// =========================================================================
Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  try {
    const authHeader = (req.headers.get('Authorization') ?? '').trim();
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders);
    }

    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const supabaseClientKey =
      parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '') ||
      (Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim() ||
      (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();

    if (!supabaseUrl || !supabaseClientKey) {
      return jsonResponse({ error: 'Server Supabase configuration missing' }, 500, corsHeaders);
    }

    const userClient = createClient(supabaseUrl, supabaseClientKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();
    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders);
    }

    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : '';

    if (action === 'search_music') {
      const platform = body?.platform === 'bilibili' ? 'bilibili' : 'youtube';
      const query = typeof body?.query === 'string' ? body.query.trim() : '';
      if (!query) {
        return jsonResponse({ items: [], error: '搜索关键词不能为空' }, 400, corsHeaders);
      }

      const items =
        platform === 'bilibili' ? await searchBilibili(query) : await searchYouTube(query);
      return jsonResponse({ items, platform }, 200, corsHeaders);
    }

    if (action === 'video_info') {
      const platform = body?.platform === 'bilibili' ? 'bilibili' : 'youtube';
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      const url = typeof body?.url === 'string' ? body.url.trim() : '';
      const target = url || id;
      if (!target) {
        return jsonResponse({ error: '缺少视频 ID 或链接' }, 400, corsHeaders);
      }

      const info =
        platform === 'bilibili'
          ? await getBilibiliVideoInfo(target)
          : await getYouTubeVideoInfo(target);
      return jsonResponse(info, 200, corsHeaders);
    }

    if (action === 'resolve_media') {
      const targetUrl = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!targetUrl) {
        return jsonResponse({ error: '缺少媒体链接' }, 400, corsHeaders);
      }
      const item = await resolveMediaByUrl(targetUrl);
      return jsonResponse({ item }, 200, corsHeaders);
    }

    if (action === 'link_preview') {
      const targetUrl = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!targetUrl) {
        return jsonResponse({ error: '缺少待解析的链接' }, 400, corsHeaders);
      }
      const preview = await fetchLinkPreview(targetUrl);
      return jsonResponse({ preview }, 200, corsHeaders);
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400, corsHeaders);
  } catch (err: any) {
    console.error('[media-proxy] error:', err);
    return jsonResponse(
      { error: err?.message || '媒体代理请求失败，请稍后重试' },
      500,
      corsHeaders
    );
  }
});
