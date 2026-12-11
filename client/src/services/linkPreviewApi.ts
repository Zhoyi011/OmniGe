// client/src/services/linkPreviewApi.ts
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

const buildLocalPreview = (url: string): LinkPreview => {
  let domain = 'omnige.app';
  try {
    domain = new URL(url).hostname;
  } catch {}
  return {
    originalUrl: url,
    url,
    title: domain,
    description: '外部链接预览（纯前端展示模式）',
    image: '',
    favicon: '/favicon.svg',
    siteName: domain,
    type: 'website',
    linkType: 'website',
    domain,
    riskLevel: 'safe',
    warnings: [],
    isShortUrl: false,
  };
};

export const linkPreviewApi = {
  getBatchPreviews: async (urls: string[]): Promise<LinkPreview[]> =>
    (urls || []).map(buildLocalPreview),
  getSinglePreview: async (url: string): Promise<LinkPreview> => buildLocalPreview(url),
  expandUrl: async (url: string) => ({ originalUrl: url, expandedUrl: url, isShortUrl: false }),
};
