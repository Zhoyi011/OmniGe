// client/src/services/linkPreviewApi.ts
import { supabase } from '../lib/supabase';
import { getDomain, getLinkType, isValidUrl } from '../utils/linkParser';

export interface LinkPreview {
  originalUrl: string;
  expandedUrl?: string;
  url: string;
  title: string;
  description: string;
  image: string;
  favicon: string;
  siteName: string;
  type: string;
  linkType: 'image' | 'video' | 'social' | 'github' | 'website';
  domain: string;
  riskLevel: 'safe' | 'suspicious' | 'dangerous';
  warnings: string[];
  isShortUrl: boolean;
  error?: boolean;
}

const previewSessionCache = new Map<string, LinkPreview>();

export function sanitizeHttpUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '#';
}

const buildFallbackPreview = (url: string, hadError = false): LinkPreview => {
  const safeUrl = sanitizeHttpUrl(url);
  const normalizedUrl = safeUrl === '#' ? url : safeUrl;
  const domain = getDomain(normalizedUrl) || 'external-link';
  const linkType = getLinkType(normalizedUrl);
  let originFavicon = '/icons/favicon.svg';
  try {
    originFavicon = `${new URL(normalizedUrl).origin}/favicon.ico`;
  } catch {
    originFavicon = '/icons/favicon.svg';
  }

  return {
    originalUrl: url,
    url: normalizedUrl,
    title: domain,
    description: hadError ? '暂未能拉取完整摘要，点击可安全确认后跳转访问' : normalizedUrl,
    image: linkType === 'image' ? normalizedUrl : '',
    favicon: originFavicon,
    siteName: domain,
    type: linkType,
    linkType,
    domain,
    riskLevel: normalizedUrl.startsWith('http://') ? 'suspicious' : 'safe',
    warnings: normalizedUrl.startsWith('http://')
      ? ['该链接未使用 HTTPS 加密传输，请注意隐私保护']
      : [],
    isShortUrl: false,
    error: hadError,
  };
};

export const linkPreviewApi = {
  async getSinglePreview(url: string): Promise<LinkPreview> {
    const trimmed = (url || '').trim();
    if (!trimmed || !isValidUrl(trimmed) || sanitizeHttpUrl(trimmed) === '#') {
      return buildFallbackPreview(trimmed, true);
    }

    const cached = previewSessionCache.get(trimmed);
    if (cached) return cached;

    try {
      const { data, error } = await supabase.functions.invoke('media-proxy', {
        body: {
          action: 'link_preview',
          url: trimmed,
        },
      });

      if (!error && data?.preview && typeof data.preview === 'object') {
        const preview = data.preview as LinkPreview;
        previewSessionCache.set(trimmed, preview);
        return preview;
      }
    } catch {
      // fall through to clean domain-based fallback
    }

    const fallback = buildFallbackPreview(trimmed, false);
    previewSessionCache.set(trimmed, fallback);
    return fallback;
  },

  async getBatchPreviews(urls: string[]): Promise<LinkPreview[]> {
    const uniqueUrls = Array.from(new Set((urls || []).filter(Boolean))).slice(0, 6);
    if (uniqueUrls.length === 0) return [];
    return Promise.all(uniqueUrls.map((u) => this.getSinglePreview(u)));
  },

  async expandUrl(url: string) {
    const preview = await this.getSinglePreview(url);
    return {
      originalUrl: preview.originalUrl,
      expandedUrl: preview.expandedUrl || preview.url,
      isShortUrl: preview.isShortUrl,
    };
  },
};
