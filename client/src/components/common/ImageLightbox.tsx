// client/src/components/common/ImageLightbox.tsx
// 站内多图灯箱预览组件（支持键盘左右切图、ESC 关闭与移动端触控热区）

import React, { useEffect } from 'react';
import { X, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { openLink } from '../../utils/openLink';

export interface LightboxImage {
  url: string;
  alt?: string;
}

interface ImageLightboxProps {
  images: LightboxImage[];
  initialIndex: number;
  isOpen: boolean;
  onClose: () => void;
  onIndexChange?: (nextIndex: number) => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  images,
  initialIndex,
  isOpen,
  onClose,
  onIndexChange,
}) => {
  const clampedInitial = Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1)));
  const syncKey = `${isOpen}:${initialIndex}:${images.length}`;
  const [prevSyncKey, setPrevSyncKey] = React.useState(syncKey);
  const [currentIndex, setCurrentIndex] = React.useState(clampedInitial);

  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    setCurrentIndex(clampedInitial);
  }

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setCurrentIndex((prev) => {
          const next = (prev - 1 + images.length) % images.length;
          onIndexChange?.(next);
          return next;
        });
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        setCurrentIndex((prev) => {
          const next = (prev + 1) % images.length;
          onIndexChange?.(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, images.length, onClose, onIndexChange]);

  if (!isOpen || images.length === 0) return null;

  const active = images[currentIndex] || images[0];
  if (!active?.url) return null;

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (currentIndex - 1 + images.length) % images.length;
    setCurrentIndex(next);
    onIndexChange?.(next);
  };

  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (currentIndex + 1) % images.length;
    setCurrentIndex(next);
    onIndexChange?.(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="图片大图预览"
      onClick={onClose}
      className="fixed inset-0 z-[10050] bg-slate-950/92 backdrop-blur-sm flex flex-col"
    >
      <div
        className="flex items-center justify-between px-4 py-3 text-white/90 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-sm font-medium tabular-nums">
          {currentIndex + 1} / {images.length}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openLink(active.url)}
            aria-label="在新窗口打开原图"
            className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭大图预览"
            className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center p-4 min-h-0">
        {images.length > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="上一张"
            className="absolute left-3 sm:left-6 z-10 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        <img
          src={active.url}
          alt={active.alt || `图片 ${currentIndex + 1}`}
          referrerPolicy="no-referrer"
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full object-contain rounded-lg shadow-2xl select-none"
        />

        {images.length > 1 && (
          <button
            type="button"
            onClick={goNext}
            aria-label="下一张"
            className="absolute right-3 sm:right-6 z-10 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>
    </div>
  );
};

export default ImageLightbox;
