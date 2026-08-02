import React, { useState, useEffect } from 'react';
import { linkPreviewApi, type LinkPreview } from '../../services/linkPreviewApi';
import LinkPreviewCard from './LinkPreviewCard';
import LinkCard from '../common/LinkCard';

interface Props {
  urls: string[];
  isSelf: boolean;
}

// 判断是否为支持内嵌的视频平台
const isEmbeddableVideo = (url: string): boolean => {
  const videoPlatforms = /(youtube\.com|youtu\.be|bilibili\.com|tiktok\.com|vimeo\.com)/i;
  return videoPlatforms.test(url);
};

function getDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const LinkPreviewContainer: React.FC<Props> = ({ urls, isSelf }) => {
  const [previews, setPreviews] = useState<LinkPreview[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!urls || urls.length === 0) return;

    let isMounted = true;
    setLoading(true);

    const fetchPreviews = async () => {
      try {
        const data = await linkPreviewApi.getBatchPreviews(urls);
        if (isMounted) {
          setPreviews(data);
        }
      } catch (error) {
        console.error('获取链接预览失败:', error);
        if (isMounted) {
          setPreviews(
            urls.map(url => ({
              originalUrl: url,
              url: url,
              title: '',
              description: '',
              image: '',
              favicon: '',
              siteName: '',
              type: 'website',
              linkType: 'website' as const,
              domain: getDomainFromUrl(url),
              riskLevel: 'safe' as const,
              warnings: [],
              isShortUrl: false,
              error: true
            }))
          );
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchPreviews();

    return () => {
      isMounted = false;
    };
  }, [urls.join(',')]);

  if (loading && previews.length === 0) {
    return (
      <div className="mt-2 space-y-2">
        {urls.map((_, i) => (
          <div key={i} className={`rounded-xl p-3 animate-pulse ${isSelf ? 'bg-white/10' : 'bg-gray-100'}`}>
            <div className={`h-3 w-24 rounded mb-2 ${isSelf ? 'bg-white/20' : 'bg-gray-200'}`} />
            <div className={`h-2 w-48 rounded ${isSelf ? 'bg-white/20' : 'bg-gray-200'}`} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {previews.map((preview, i) => {
        if (isEmbeddableVideo(preview.url)) {
          return (
            <LinkCard
              key={`${preview.url}-${i}`}
              url={preview.url}
              isSelf={isSelf}
            />
          );
        }
        return (
          <LinkPreviewCard
            key={`${preview.url}-${i}`}
            preview={preview}
            isSelf={isSelf}
            isCompact={urls.length > 2}
          />
        );
      })}
    </div>
  );
};

export default LinkPreviewContainer;
