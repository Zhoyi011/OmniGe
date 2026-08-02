// client/src/services/linkPreviewApi.ts
import { request } from './api';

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

export interface BatchLinkPreviewResponse {
  previews: LinkPreview[];
}

export interface SingleLinkPreviewResponse {
  preview: LinkPreview;
}

export interface ExpandUrlResponse {
  originalUrl: string;
  expandedUrl?: string;
  isShortUrl: boolean;
}

export const linkPreviewApi = {
  /**
   * 批量获取链接预览信息
   */
  getBatchPreviews: async (urls: string[]): Promise<LinkPreview[]> => {
    if (!urls || urls.length === 0) return [];
    const data = await request<BatchLinkPreviewResponse>('/link-preview/batch', {
      method: 'POST',
      body: JSON.stringify({ urls })
    });
    return data.previews || [];
  },

  /**
   * 获取单个链接预览信息
   */
  getSinglePreview: async (url: string): Promise<LinkPreview> => {
    const data = await request<SingleLinkPreviewResponse>('/link-preview/single', {
      method: 'POST',
      body: JSON.stringify({ url })
    });
    return data.preview;
  },

  /**
   * 展开短链接
   */
  expandUrl: (url: string): Promise<ExpandUrlResponse> => {
    return request<ExpandUrlResponse>('/link-preview/expand', {
      method: 'POST',
      body: JSON.stringify({ url })
    });
  }
};
