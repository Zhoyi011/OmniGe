// client/src/components/chat/LinkPreviewContainer.tsx
import React, { useState, useEffect } from 'react';
import { linkPreviewApi, type LinkPreview } from '../../services/linkPreviewApi';
import { musicApi, type MusicItem } from '../../services/musicApi';
import { isMusicShareUrl } from '../../utils/linkParser';
import LinkPreviewCard from './LinkPreviewCard';
import LinkCard from '../common/LinkCard';
import MusicCard from './MusicCard';

interface Props {
  urls: string[];
  isSelf: boolean;
}

const isNonMusicVideoPlatform = (url: string): boolean => {
  return /(vimeo\.com|tiktok\.com|douyin\.com)/i.test(url);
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
  const [resolvedMusicMap, setResolvedMusicMap] = useState<Record<string, MusicItem>>({});
  const [fetchedKey, setFetchedKey] = useState<string>('');

  const urlKey = urls.join('\n');
  const loading = Boolean(urlKey) && fetchedKey !== urlKey;

  useEffect(() => {
    const targetUrls = urlKey ? urlKey.split('\n') : [];
    if (targetUrls.length === 0) return;

    let isMounted = true;

    const fetchPreviews = async () => {
      try {
        const musicUrls = targetUrls.filter((u) => isMusicShareUrl(u));
        const normalUrls = targetUrls.filter((u) => !isMusicShareUrl(u));

        const [musicResults, previewResults] = await Promise.all([
          Promise.all(
            musicUrls.map(async (u) => ({
              url: u,
              item: await musicApi.resolveMediaUrl(u).catch(() => null),
            }))
          ),
          normalUrls.length > 0 ? linkPreviewApi.getBatchPreviews(normalUrls) : Promise.resolve([]),
        ]);

        if (!isMounted) return;

        const nextMusicMap: Record<string, MusicItem> = {};
        const fallbackPreviewUrls: string[] = [];
        for (const entry of musicResults) {
          if (entry.item) {
            nextMusicMap[entry.url] = entry.item;
          } else {
            fallbackPreviewUrls.push(entry.url);
          }
        }

        let extraPreviews: LinkPreview[] = [];
        if (fallbackPreviewUrls.length > 0) {
          extraPreviews = await linkPreviewApi.getBatchPreviews(fallbackPreviewUrls);
        }

        if (!isMounted) return;
        setResolvedMusicMap(nextMusicMap);
        setPreviews([...previewResults, ...extraPreviews]);
      } catch (error) {
        console.error('获取链接预览失败:', error);
        if (isMounted) {
          setPreviews(
            targetUrls.map((url) => ({
              originalUrl: url,
              url,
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
              error: true,
            }))
          );
        }
      } finally {
        if (isMounted) {
          setFetchedKey(urlKey);
        }
      }
    };

    void fetchPreviews();

    return () => {
      isMounted = false;
    };
  }, [urlKey]);

  const musicItems = Object.entries(resolvedMusicMap);

  if (loading && previews.length === 0 && musicItems.length === 0) {
    return (
      <div className="mt-2 space-y-2">
        {urls.map((_, i) => (
          <div
            key={i}
            className={`rounded-xl p-3 animate-pulse ${
              isSelf ? 'bg-white/10' : 'bg-gray-100 dark:bg-slate-800'
            }`}
          >
            <div
              className={`h-3 w-24 rounded mb-2 ${
                isSelf ? 'bg-white/20' : 'bg-gray-200 dark:bg-slate-700'
              }`}
            />
            <div
              className={`h-2 w-48 rounded ${
                isSelf ? 'bg-white/20' : 'bg-gray-200 dark:bg-slate-700'
              }`}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {musicItems.map(([rawUrl, item], idx) => (
        <MusicCard
          key={`${rawUrl}-${idx}`}
          id={item.id}
          title={item.title}
          artist={item.artist}
          channelName={item.channelName}
          publishDate={item.publishDate}
          coverUrl={item.coverUrl}
          videoUrl={item.videoUrl}
          platform={item.platform}
          duration={item.duration}
          durationSeconds={item.durationSeconds}
          isOwn={isSelf}
        />
      ))}

      {previews.map((preview, i) => {
        if (isNonMusicVideoPlatform(preview.url)) {
          return <LinkCard key={`${preview.url}-${i}`} url={preview.url} isSelf={isSelf} />;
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
