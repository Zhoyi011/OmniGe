// client/src/components/common/SafeImage.tsx
// 群聊与万物阁动态共用的四态安全图片组件（safe / pending / warning 毛玻璃点击查看 / blocked 已移除）

import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldAlert, ImageOff } from 'lucide-react';
import type { MediaModerationStatus } from '../../services/moderationService';

export interface SafeImageProps {
  src?: string | null;
  alt?: string;
  status?: MediaModerationStatus;
  reason?: string;
  className?: string;
  imgClassName?: string;
  onClick?: () => void;
  /** 是否允许在 warning 状态下临时点击展开（默认 true） */
  allowReveal?: boolean;
  /** 容器纵横比类名，默认 aspect-square */
  aspectClassName?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt = '图片',
  status = 'safe',
  reason,
  className = '',
  imgClassName = 'object-cover w-full h-full',
  onClick,
  allowReveal = true,
  aspectClassName = 'aspect-square',
}) => {
  const [revealed, setRevealed] = useState(false);
  const [loadError, setLoadError] = useState(false);

  if (status === 'blocked') {
    return (
      <div
        role="img"
        aria-label="已移除的违规图片"
        className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 text-slate-500 dark:text-slate-400 px-4 py-6 text-center select-none ${aspectClassName} ${className}`}
      >
        <ShieldAlert className="w-6 h-6 text-slate-400 dark:text-slate-500 shrink-0" />
        <p className="text-xs font-medium leading-relaxed text-slate-600 dark:text-slate-300">
          该图片涉嫌严重违规，已被系统移除并撤回
        </p>
        {reason && (
          <p className="text-[11px] text-slate-400 dark:text-slate-500 line-clamp-2">
            {reason}
          </p>
        )}
      </div>
    );
  }

  if (status === 'pending') {
    return (
      <div
        role="status"
        aria-label="图片检测中"
        className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 overflow-hidden ${aspectClassName} ${className}`}
      >
        {src && !loadError && (
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setLoadError(true)}
            className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
          />
        )}
        <div className="relative z-10 flex flex-col items-center gap-2 px-3 text-center">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-500 dark:text-indigo-400" />
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            图片检测中
          </span>
        </div>
      </div>
    );
  }

  const hasValidSrc = Boolean(src && !loadError);
  const showBlurOverlay = status === 'warning' && !revealed;

  return (
    <div
      className={`relative rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 group ${aspectClassName} ${className}`}
    >
      {hasValidSrc ? (
        <img
          src={src || undefined}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setLoadError(true)}
          onClick={showBlurOverlay ? undefined : onClick}
          className={`${imgClassName} transition-all duration-200 ${
            showBlurOverlay
              ? 'blur-2xl scale-110 select-none pointer-events-none brightness-75'
              : onClick
              ? 'cursor-pointer group-hover:scale-[1.03]'
              : ''
          }`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 w-full h-full text-slate-400 dark:text-slate-500 bg-gradient-to-br from-slate-100 to-slate-200/70 dark:from-slate-800 dark:to-slate-900 px-3 text-center">
          <ImageOff className="w-5 h-5" />
          <span className="text-[11px]">图片暂不可用</span>
        </div>
      )}

      {showBlurOverlay && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 px-4 text-center bg-slate-950/55 backdrop-blur-md">
          <ShieldAlert className="w-6 h-6 text-amber-300 shrink-0" />
          <div className="space-y-0.5 max-w-[220px]">
            <p className="text-xs font-semibold text-white">敏感内容提示</p>
            <p className="text-[11px] text-slate-200/90 leading-snug">
              {reason || '可能包含令人不适的内容'}
            </p>
          </div>
          {allowReveal && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setRevealed(true);
              }}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-white/95 hover:bg-white text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              点击查看
            </button>
          )}
        </div>
      )}

      {status === 'warning' && revealed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRevealed(false);
          }}
          aria-label="重新隐藏敏感图片"
          className="absolute top-2 right-2 z-10 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900/90 text-white text-[11px] font-medium inline-flex items-center gap-1 backdrop-blur-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 whitespace-nowrap"
        >
          <EyeOff className="w-3.5 h-3.5" />
          隐藏
        </button>
      )}
    </div>
  );
};

export default SafeImage;
