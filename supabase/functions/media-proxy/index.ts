// supabase/functions/media-proxy/index.ts
// Supabase Edge Function：音乐搜索代理（YouTube / Bilibili）、音视频元数据解析 & 外链安全预览抓取
// 部署命令：supabase functions deploy media-proxy

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface NormalizedMusicItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: 'youtube' | 'bilibili';
  duration?: string;
  durationSeconds?: number;
  channelName?: string;
  publishDate?: string;
  playCount?: number;
  danmakuCount?: number;
}

function jsonResponse(payload: unknown, status = 200): Response {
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
    .replace(/&#(\d+);/g, (_, dec) => {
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
  const parts = durationStr.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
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

  // IPv4 literal check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((n) => parseInt(n, 10));
    if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  // IPv6 literal check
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

  // Must look like a public domain name (at least one dot)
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

  while (redirectCount <= 4) {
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
// Bilibili Search & Video Detail
// =========================================================================
async function searchBilibili(query: string): Promise<NormalizedMusicItem[]> {
  const apiUrl = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
    query
  )}&page=1&page_size=12`;

  const res = await fetchWithTimeout(
    apiUrl,
    {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: 'https://www.bilibili.com/',
        Origin: 'https://www.bilibili.com',
        Accept: 'application/json, text/plain, */*',
        // Minimal buvid3 cookie helps Bilibili search API avoid -352 / empty throttling
        Cookie: 'buvid3=OMNIGE-MEDIA-PROXY-0001infoc;',
      },
    },
    8000
  );

  if (!res.ok) {
    throw new Error(`Bilibili search HTTP ${res.status}`);
  }

  const json = await res.json();
  const list = Array.isArray(json?.data?.result) ? json.data.result : [];
  if (list.length === 0) {
    // Fallback to search/all/v2 when typed endpoint is throttled
    const altUrl = `https://api.bilibili.com/x/web-interface/search/all/v2?keyword=${encodeURIComponent(query)}`;
    const altRes = await fetchWithTimeout(
      altUrl,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: 'https://www.bilibili.com/',
          Cookie: 'buvid3=OMNIGE-MEDIA-PROXY-0001infoc;',
        },
      },
      8000
    );
    if (altRes.ok) {
      const altJson = await altRes.json();
      const videoBlock = (altJson?.data?.result || []).find(
        (b: any) => b?.result_type === 'video' && Array.isArray(b?.data)
      );
      if (videoBlock) {
        return mapBilibiliItems(videoBlock.data.slice(0, 12));
      }
    }
  }

  return mapBilibiliItems(list.slice(0, 12));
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
  const bvid = bvidMatch ? bvidMatch[0] : videoIdOrUrl.trim();
  const res = await fetchWithTimeout(
    `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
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
    title: String(data.title || bvid),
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
// YouTube Search & Video Detail
// =========================================================================
async function searchYouTubeViaHtml(query: string): Promise<NormalizedMusicItem[]> {
  const res = await fetchWithTimeout(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
      },
    },
    8000
  );

  if (!res.ok) {
    throw new Error(`YouTube HTML HTTP ${res.status}`);
  }

  const html = await readTextLimited(res, 900 * 1024);
  const marker = 'var ytInitialData = ';
  const startIdx = html.indexOf(marker);
  if (startIdx === -1) return [];

  const jsonStart = startIdx + marker.length;
  const endIdx = html.indexOf(';</script>', jsonStart);
  if (endIdx === -1) return [];

  const initialData = JSON.parse(html.slice(jsonStart, endIdx));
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

async function searchYouTubeViaPiped(query: string): Promise<NormalizedMusicItem[]> {
  const endpoints = [
    `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(query)}&filter=videos`,
    `https://pipedapi.adminforge.de/search?q=${encodeURIComponent(query)}&filter=videos`,
    `https://inv.nadeko.net/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
        5500
      );
      if (!res.ok) continue;
      const data = await res.json();

      // Piped format
      if (Array.isArray(data?.items)) {
        const mapped: NormalizedMusicItem[] = [];
        for (const item of data.items) {
          const urlPath = String(item.url || '');
          const match = urlPath.match(/[?&]v=([^&]+)/);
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

      // Invidious format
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

async function searchYouTube(query: string): Promise<NormalizedMusicItem[]> {
  try {
    const pipedResults = await searchYouTubeViaPiped(query);
    if (pipedResults.length > 0) return pipedResults;
  } catch {
    // fallback to HTML parser
  }
  return searchYouTubeViaHtml(query);
}

async function getYouTubeVideoInfo(videoIdOrUrl: string) {
  const idMatch = videoIdOrUrl.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([^&/?]+)/);
  const videoId = idMatch ? idMatch[1] : videoIdOrUrl.trim();
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const res = await fetchWithTimeout(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`,
    { headers: { 'User-Agent': USER_AGENT } },
    7000
  );
  if (!res.ok) {
    throw new Error(`YouTube oEmbed HTTP ${res.status}`);
  }
  const data = await res.json();
  return {
    title: String(data.title || videoId),
    channelName: String(data.author_name || 'YouTube'),
    coverUrl: String(data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
  };
}

// =========================================================================
// HTML Metadata Extraction & Link Preview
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
      return new URL(match[1].trim(), baseUrl).toString();
    } catch {
      // fall through
    }
  }
  try {
    const parsed = new URL(baseUrl);
    return `${parsed.origin}/favicon.ico`;
  } catch {
    return '';
  }
}

function classifyLinkType(url: string): 'image' | 'video' | 'social' | 'github' | 'website' {
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp|ico)(\?.*)?$/i.test(url)) return 'image';
  if (/(youtube\.com|youtu\.be|bilibili\.com|vimeo\.com|tiktok\.com|douyin\.com)/i.test(url)) {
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

  // Direct image URL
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
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : '';

    if (action === 'search_music') {
      const platform = body?.platform === 'bilibili' ? 'bilibili' : 'youtube';
      const query = typeof body?.query === 'string' ? body.query.trim() : '';
      if (!query) {
        return jsonResponse({ items: [], error: '搜索关键词不能为空' }, 400);
      }

      const items =
        platform === 'bilibili' ? await searchBilibili(query) : await searchYouTube(query);
      return jsonResponse({ items, platform });
    }

    if (action === 'video_info') {
      const platform = body?.platform === 'bilibili' ? 'bilibili' : 'youtube';
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      const url = typeof body?.url === 'string' ? body.url.trim() : '';
      const target = url || id;
      if (!target) {
        return jsonResponse({ error: '缺少视频 ID 或链接' }, 400);
      }

      const info =
        platform === 'bilibili'
          ? await getBilibiliVideoInfo(target)
          : await getYouTubeVideoInfo(target);
      return jsonResponse(info);
    }

    if (action === 'link_preview') {
      const targetUrl = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!targetUrl) {
        return jsonResponse({ error: '缺少待解析的链接' }, 400);
      }
      const preview = await fetchLinkPreview(targetUrl);
      return jsonResponse({ preview });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err: any) {
    console.error('[media-proxy] error:', err);
    return jsonResponse(
      { error: err?.message || '媒体代理请求失败，请稍后重试' },
      500
    );
  }
});
