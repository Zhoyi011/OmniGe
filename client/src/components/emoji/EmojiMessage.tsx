// client/src/components/emoji/EmojiMessage.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ImageOff } from 'lucide-react';
import {
  hasLoadedMediaUrl,
  markMediaUrlLoaded,
  normalizeCloudinaryOriginalUrl,
} from '../../utils/cloudinaryMedia';

interface EmojiMessageProps {
  url: string;
  emojiId?: string;
  isGif?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
}

interface EmojiImageProps {
  canonicalUrl: string;
  isGif: boolean;
  sizeClass: string;
  onClick?: () => void;
}

const EmojiImageInner: React.FC<EmojiImageProps> = ({
  canonicalUrl,
  isGif,
  sizeClass,
  onClick,
}) => {
  const [imageError, setImageError] = useState(false);
  const [loaded, setLoaded] = useState(() => hasLoadedMediaUrl(canonicalUrl));
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const img = imgRef.current;
    if (!img || !img.complete) return;
    if (img.naturalWidth > 0) {
      markMediaUrlLoaded(canonicalUrl);
      const id = window.requestAnimationFrame(() => setLoaded(true));
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [canonicalUrl]);

  if (imageError) {
    return (
      <div className={`${sizeClass} bg-gray-200 dark:bg-gray-700 rounded-lg flex items-center justify-center`}>
        <ImageOff className="w-6 h-6 text-gray-400" />
      </div>
    );
  }

  return (
    <div
      className="relative group cursor-pointer overflow-hidden rounded-lg"
      onClick={onClick}
    >
      {/* 骨架屏（仅在尚未命中本地内存/浏览器缓存时展示） */}
      {!loaded && (
        <div className={`${sizeClass} bg-gray-200 dark:bg-gray-700 rounded-lg animate-pulse`} />
      )}

      <img
        ref={imgRef}
        src={canonicalUrl}
        alt="表情"
        className={`${sizeClass} object-contain rounded-lg transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0 absolute inset-0'
        } hover:scale-105 transition-transform`}
        loading="eager"
        decoding="async"
        onLoad={() => {
          markMediaUrlLoaded(canonicalUrl);
          setLoaded(true);
        }}
        onError={() => {
          setImageError(true);
          setLoaded(false);
        }}
      />

      {isGif && (
        <span className="absolute bottom-0.5 right-0.5 text-[9px] bg-black/60 text-white px-1 rounded backdrop-blur-sm">
          GIF
        </span>
      )}
    </div>
  );
};

export const EmojiMessage: React.FC<EmojiMessageProps> = ({
  url,
  isGif = false,
  size = 'md',
  onClick,
}) => {
  // 统一使用规范化原始 URL，避免按 sm/md/lg 拼接 ?w=&c=&q=&f= 与模糊占位图请求触发多余 Cloudinary 变换与重复加载
  const canonicalUrl = useMemo(() => normalizeCloudinaryOriginalUrl(url), [url]);

  const sizeClasses = {
    sm: 'w-16 h-16',
    md: 'w-24 h-24',
    lg: 'w-32 h-32',
  };

  if (!canonicalUrl) {
    return (
      <div className={`${sizeClasses[size]} bg-gray-200 dark:bg-gray-700 rounded-lg flex items-center justify-center`}>
        <ImageOff className="w-6 h-6 text-gray-400" />
      </div>
    );
  }

  return (
    <EmojiImageInner
      key={canonicalUrl}
      canonicalUrl={canonicalUrl}
      isGif={isGif}
      sizeClass={sizeClasses[size]}
      onClick={onClick}
    />
  );
};