// client/src/components/common/SafeImage.tsx
// 群聊与万物阁动态共用的四态安全图片组件（safe / pending / warning / 群高敏感隔离 / blocked 已移除 + 本地强缓存加速）

import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldAlert, ImageOff } from 'lucide-react';
import type { MediaModerationStatus } from '../../services/moderationService';
import { mediaCacheService } from '../../services/mediaCacheService';
import { isSafeDisplayImageSrc } from '../../utils/imageCompressionHelpers';
import { useI18n } from '../../i18n/i18nContextShared';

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
  /** 当群聊开启 allow_sensitive_images 且当前记录为高敏感 Base64 时，允许点击确认后展开查看 */
  allowHighSensitive?: boolean;
  /** 本地强缓存关联键与权限作用域 */
  roomId?: string;
  targetId?: string;
  userId?: string;
  isPrivateOrPersonal?: boolean;
  /** 容器纵横比类名，默认 aspect-square */
  aspectClassName?: string;
  /** 图片加载策略，默认 eager，避免聊天滚动容器内新消息停留在占位 */
  loading?: 'eager' | 'lazy';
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
  allowHighSensitive = false,
  roomId,
  targetId,
  userId,
  isPrivateOrPersonal = false,
  aspectClassName = 'aspect-square',
  loading = 'eager',
}) => {
  const { t } = useI18n();
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [errorForSrc, setErrorForSrc] = useState<string | null>(null);
  const [cachedEntry, setCachedEntry] = useState<{ forSrc: string; resolvedUrl: string } | null>(null);

  const sanitizedPropSrc = useMemo(() => {
    if (!src) return '';
    return isSafeDisplayImageSrc(src) ? src.trim() : '';
  }, [src]);

  const revealScopeKey = `${targetId || ''}|${sanitizedPropSrc}|${status}|${allowHighSensitive ? '1' : '0'}`;
  const revealed =
    (status === 'warning' || (status === 'blocked' && allowHighSensitive)) &&
    revealedKey === revealScopeKey;

  // 受控本地持久化缓存加速：绝不绕过 status 或 allowHighSensitive 校验
  useEffect(() => {
    let cancelled = false;

    if (!sanitizedPropSrc || status === 'pending') {
      return;
    }
    if (status === 'blocked' && !allowHighSensitive) {
      if (targetId) {
        void mediaCacheService.invalidateByTarget(targetId);
      }
      return;
    }

    if (sanitizedPropSrc.startsWith('data:')) {
      void mediaCacheService.resolveCachedMediaSrc({
        src: sanitizedPropSrc,
        roomId,
        targetId,
        userId,
        status,
        allowHighSensitive,
        isPrivateOrPersonal,
      });
      return;
    }

    void mediaCacheService
      .resolveCachedMediaSrc({
        src: sanitizedPropSrc,
        roomId,
        targetId,
        userId,
        status,
        allowHighSensitive,
        isPrivateOrPersonal,
      })
      .then((resolved) => {
        if (!cancelled && resolved) {
          setCachedEntry({ forSrc: sanitizedPropSrc, resolvedUrl: resolved });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    sanitizedPropSrc,
    status,
    allowHighSensitive,
    roomId,
    targetId,
    userId,
    isPrivateOrPersonal,
  ]);

  const isRestrictedHidden =
    status === 'pending' || (status === 'blocked' && !allowHighSensitive);
  const cachedSrc =
    !isRestrictedHidden && cachedEntry?.forSrc === sanitizedPropSrc
      ? cachedEntry.resolvedUrl
      : null;
  const effectiveSrc = isRestrictedHidden ? '' : cachedSrc || sanitizedPropSrc;
  const loadError = Boolean(effectiveSrc) && errorForSrc === effectiveSrc;
  const isHighSensitiveMode =
    status === 'blocked' && allowHighSensitive && Boolean(effectiveSrc) && !loadError;

  if (status === 'blocked' && !isHighSensitiveMode) {
    return (
      <div
        role="img"
        aria-label={t('mediaModeration.blockedAria', '已移除的违规图片')}
        className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 text-slate-500 dark:text-slate-400 px-4 py-6 text-center select-none ${aspectClassName} ${className}`}
      >
        <ShieldAlert className="w-6 h-6 text-slate-400 dark:text-slate-500 shrink-0" />
        <p className="text-xs font-medium leading-relaxed text-slate-600 dark:text-slate-300">
          {t('mediaModeration.blockedRemoved', '该图片涉嫌严重违规，已被系统移除并撤回')}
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
        aria-label={t('mediaModeration.pending', '图片检测中')}
        className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 overflow-hidden ${aspectClassName} ${className}`}
      >
        {effectiveSrc && !loadError && (
          <img
            src={effectiveSrc}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setErrorForSrc(effectiveSrc)}
            className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
          />
        )}
        <div className="relative z-10 flex flex-col items-center gap-2 px-3 text-center">
          <Loader2 className="w-5 h-5 animate-spin text-sky-500 dark:text-sky-400" />
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            {t('mediaModeration.pending', '图片检测中')}
          </span>
        </div>
      </div>
    );
  }

  const hasValidSrc = Boolean(effectiveSrc && !loadError);
  const needsOverlay =
    (status === 'warning' || isHighSensitiveMode) && !revealed;

  return (
    <div
      className={`relative rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 group ${aspectClassName} ${className}`}
    >
      {hasValidSrc ? (
        <img
          src={effectiveSrc || undefined}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={loading}
          onError={() => setErrorForSrc(effectiveSrc)}
          onClick={needsOverlay ? undefined : onClick}
          className={`${imgClassName} transition-all duration-200 ${
            needsOverlay
              ? isHighSensitiveMode
                ? 'blur-3xl scale-110 select-none pointer-events-none brightness-50'
                : 'blur-2xl scale-110 select-none pointer-events-none brightness-75'
              : onClick
              ? 'cursor-pointer group-hover:scale-[1.03]'
              : ''
          }`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 w-full h-full text-slate-400 dark:text-slate-500 bg-gradient-to-br from-slate-100 to-slate-200/70 dark:from-slate-800 dark:to-slate-900 px-3 text-center">
          <ImageOff className="w-5 h-5" />
          <span className="text-[11px]">{t('mediaModeration.unavailable', '图片暂不可用')}</span>
        </div>
      )}

      {needsOverlay && (
        <div
          className={`absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 px-4 text-center backdrop-blur-md ${
            isHighSensitiveMode ? 'bg-slate-950/75' : 'bg-slate-950/55'
          }`}
        >
          <ShieldAlert
            className={`w-6 h-6 shrink-0 ${
              isHighSensitiveMode ? 'text-rose-400' : 'text-amber-300'
            }`}
          />
          <div className="space-y-0.5 max-w-[230px]">
            <p className="text-xs font-semibold text-white">
              {isHighSensitiveMode
                ? t('mediaModeration.highSensitiveTitle', '高敏感内容隔离')
                : t('mediaModeration.sensitiveTitle', '敏感内容提示')}
            </p>
            <p className="text-[11px] text-slate-200/95 leading-snug">
              {isHighSensitiveMode
                ? t('mediaModeration.highSensitivePrompt', '该图片为高敏感图片……点击查看')
                : reason || t('mediaModeration.sensitiveDefaultReason', '可能包含令人不适的内容')}
            </p>
            {isHighSensitiveMode && reason && (
              <p className="text-[10px] text-rose-200/80 leading-snug line-clamp-2">
                {reason}
              </p>
            )}
          </div>
          {allowReveal && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setRevealedKey(revealScopeKey);
              }}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 whitespace-nowrap cursor-pointer ${
                isHighSensitiveMode
                  ? 'bg-rose-500 hover:bg-rose-600 text-white focus-visible:ring-rose-300'
                  : 'bg-white/95 hover:bg-white text-slate-900 focus-visible:ring-amber-300'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {t('mediaModeration.clickToView', '点击查看')}
            </button>
          )}
        </div>
      )}

      {(status === 'warning' || isHighSensitiveMode) && revealed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRevealedKey(null);
          }}
          aria-label={t('mediaModeration.rehideAria', '重新隐藏敏感图片')}
          className="absolute top-2 right-2 z-10 min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900/75 hover:bg-slate-900/90 text-white text-[11px] font-medium inline-flex items-center gap-1 backdrop-blur-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 whitespace-nowrap cursor-pointer"
        >
          <EyeOff className="w-3.5 h-3.5" />
          {t('mediaModeration.hide', '隐藏')}
        </button>
      )}
    </div>
  );
};

export default SafeImage;
