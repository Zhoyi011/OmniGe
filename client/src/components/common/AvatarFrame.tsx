import React, { useMemo, useState } from 'react';
import { normalizeCloudinaryOriginalUrl } from '../../utils/cloudinaryMedia';
import { useCosmetics } from '../../contexts/cosmeticsContextShared';
import type { AvatarFrameSizeTier, CosmeticCalibration } from '../../types/cosmetics';
import {
  DEFAULT_FRAME_CALIBRATION,
  computeFrameRenderMetrics,
  getCosmeticAssetUrl,
  isCloudinaryAssetUrl,
  parseFrameInput,
  pickFrameTierForPixels,
  shouldSuppressUnmatchedFrameFallback,
} from '../../utils/cosmeticHelpers';

export type FrameNameInput =
  | string
  | { id?: string; cosmeticId?: string; frameId?: string; image?: string; imageUrl?: string; name?: string }
  | null
  | undefined;

interface Props {
  avatarUrl: string;
  frameName?: FrameNameInput;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** 可选自定义容器像素尺寸（覆盖 size 预设，保证不同字号/尺寸等比缩放对齐） */
  pixelSize?: number;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  frameSize?: number;
  avatarSize?: number;
  offsetX?: number;
  offsetY?: number;
  /** 后台校准器实时预览专用覆盖参数 */
  calibrationOverride?: CosmeticCalibration | null;
  /** 可选强制固定 Cloudinary 档位（默认按容器像素自动收敛 sm/md/lg） */
  tierOverride?: AvatarFrameSizeTier;
  alt?: string;
}

const sizeMap = {
  sm: 36,
  md: 64,
  lg: 96,
  xl: 128,
};

// 兼容旧版内置头像框的相对比例参数（未入库 legacy 资产继续无缝渲染）
const legacyFrameScaleAdjustments: Record<
  string,
  { frameScale: number; avatarScale: number; offsetXScale?: number; offsetYScale?: number }
> = {
  cat: { frameScale: 1.1, avatarScale: 0.62 },
  demon: { frameScale: 1.18, avatarScale: 0.59, offsetYScale: 0.03 },
  purple: { frameScale: 1.2, avatarScale: 0.65 },
  img_2659_qfxcil: {
    frameScale: 1.2,
    avatarScale: 0.98,
    offsetXScale: 0.0016,
    offsetYScale: 0.0304,
  },
  cat_svf77h: {
    frameScale: 1.2,
    avatarScale: 0.52,
    offsetXScale: 0.009,
    offsetYScale: 0.0113,
  },
  default: {
    frameScale: DEFAULT_FRAME_CALIBRATION.scale,
    avatarScale: DEFAULT_FRAME_CALIBRATION.avatarScale,
  },
};

// CSS Sprite 布局映射 (3x3 网格)
const spriteFrames: Record<string, { x: number; y: number }> = {
  cat: { x: 0, y: 0 },
  demon: { x: 1, y: 0 },
  purple: { x: 2, y: 0 },
  star: { x: 0, y: 1 },
  frame_star: { x: 0, y: 1 },
  sakura: { x: 1, y: 1 },
  frame_sakura: { x: 1, y: 1 },
  simple: { x: 2, y: 1 },
  frame_simple: { x: 2, y: 1 },
  img_2659_qfxcil: { x: 0, y: 2 },
  cat_svf77h: { x: 1, y: 2 },
  default: { x: 2, y: 2 },
};

const legacyFrameUrlMap: Record<string, string> = {
  img_2659_qfxcil:
    'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/IMG_2659_qfxcil.png',
  cat_svf77h: 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1779520053/cat_svf77h.png',
};

const DEFAULT_FALLBACK_AVATAR =
  'https://ui-avatars.com/api/?name=U&background=3b82f6&color=fff&size=128';

function getCleanLegacyFrameKey(raw: string): string {
  if (!raw) return 'default';
  const lowerStr = raw.toLowerCase();
  if (lowerStr.includes('img_2659_qfxcil') || lowerStr.includes('小猫')) {
    return 'img_2659_qfxcil';
  }
  if (
    lowerStr.includes('cat_svf77h') ||
    lowerStr.includes('元老') ||
    lowerStr.includes('authority')
  ) {
    return 'cat_svf77h';
  }
  if (raw.includes('/') || raw.includes('http')) {
    const clean = raw.split('?')[0];
    const match = clean.match(/\/([^/]+)\.(png|webp|jpg|jpeg|gif|svg)$/i);
    return match ? match[1].toLowerCase() : 'default';
  }
  return lowerStr;
}

const AvatarFrameBase: React.FC<Props> = ({
  avatarUrl,
  frameName,
  size = 'md',
  pixelSize,
  className = '',
  onClick,
  onDoubleClick,
  frameSize: propFrameSize,
  avatarSize: propAvatarSize,
  offsetX: propOffsetX,
  offsetY: propOffsetY,
  calibrationOverride,
  tierOverride,
  alt = '头像',
}) => {
  const { findById, findBySlug, findByUrl, hasLoaded } = useCosmetics();
  const containerSize = pixelSize && pixelSize > 0 ? pixelSize : sizeMap[size];
  const resolvedTier = tierOverride ?? pickFrameTierForPixels(containerSize);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const [failedFrameUrl, setFailedFrameUrl] = useState<string | null>(null);

  const normalizedAvatarUrl = useMemo(
    () => (avatarUrl ? normalizeCloudinaryOriginalUrl(avatarUrl) : ''),
    [avatarUrl]
  );

  const effectiveAvatarSrc =
    normalizedAvatarUrl && failedAvatarUrl !== normalizedAvatarUrl
      ? normalizedAvatarUrl
      : DEFAULT_FALLBACK_AVATAR;

  const resolvedFrame = useMemo(() => {
    const parsed = parseFrameInput(frameName);
    if (!parsed.id && !parsed.rawValue) {
      return {
        hasFrame: false,
        frameUrl: null as string | null,
        useSprite: false,
        spriteStyle: {} as React.CSSProperties,
        calibration: null as CosmeticCalibration | null,
        legacyKey: 'default',
        isCloudinaryFrame: false,
      };
    }

    // 1. 优先匹配全新装扮库中的生效项（获取全局校准参数 + assetVersion 缓存号）
    const matched =
      (parsed.id ? findById(parsed.id) : undefined) ||
      (parsed.rawValue ? findById(parsed.rawValue) : undefined) ||
      (parsed.rawValue ? findBySlug(parsed.rawValue) : undefined) ||
      (parsed.rawValue ? findByUrl(parsed.rawValue) : undefined);

    if (matched) {
      if (!matched.isActive || matched.slot !== 'frame' || !matched.imageUrl) {
        return {
          hasFrame: false,
          frameUrl: null,
          useSprite: false,
          spriteStyle: {},
          calibration: null,
          legacyKey: 'default',
          isCloudinaryFrame: false,
        };
      }
      const tieredUrl = getCosmeticAssetUrl(matched.imageUrl, resolvedTier, matched.assetVersion);
      return {
        hasFrame: Boolean(tieredUrl),
        frameUrl: tieredUrl,
        useSprite: false,
        spriteStyle: {},
        calibration: matched.calibration,
        legacyKey: 'default',
        isCloudinaryFrame: isCloudinaryAssetUrl(tieredUrl),
      };
    }

    // 2. 兼容旧版内置 / 外部头像框引用（对已停用/删除的装扮或纯 UUID 静默回退无框，不发 404 请求）
    const rawStr = parsed.rawValue || '';
    if (!rawStr || shouldSuppressUnmatchedFrameFallback({ parsed, hasLoaded })) {
      return {
        hasFrame: false,
        frameUrl: null,
        useSprite: false,
        spriteStyle: {},
        calibration: null,
        legacyKey: 'default',
        isCloudinaryFrame: false,
      };
    }
    const key = getCleanLegacyFrameKey(rawStr);
    if (key === 'img_2659_qfxcil' || key === 'cat_svf77h') {
      const legacyUrl = getCosmeticAssetUrl(legacyFrameUrlMap[key], resolvedTier);
      return {
        hasFrame: true,
        frameUrl: legacyUrl,
        useSprite: false,
        spriteStyle: {},
        calibration: null,
        legacyKey: key,
        isCloudinaryFrame: isCloudinaryAssetUrl(legacyUrl),
      };
    }

    if (spriteFrames[key]) {
      const sprite = spriteFrames[key];
      const posX = sprite.x === 0 ? 0 : sprite.x === 1 ? 50 : 100;
      const posY = sprite.y === 0 ? 0 : sprite.y === 1 ? 50 : 100;
      return {
        hasFrame: true,
        frameUrl: null,
        useSprite: true,
        spriteStyle: {
          backgroundImage: `url('/frames/sprite.png')`,
          backgroundPosition: `${posX}% ${posY}%`,
          backgroundSize: '300% 300%',
          backgroundRepeat: 'no-repeat',
        },
        calibration: null,
        legacyKey: key,
        isCloudinaryFrame: false,
      };
    }

    if (rawStr.includes('/') || rawStr.includes('http') || rawStr.startsWith('data:') || rawStr.startsWith('blob:')) {
      const url = isCloudinaryAssetUrl(rawStr)
        ? getCosmeticAssetUrl(rawStr, resolvedTier)
        : rawStr;
      return {
        hasFrame: true,
        frameUrl: url,
        useSprite: false,
        spriteStyle: {},
        calibration: null,
        legacyKey: key,
        isCloudinaryFrame: isCloudinaryAssetUrl(url),
      };
    }

    const fallbackLocalUrl = `/frames/${rawStr}.png`;
    return {
      hasFrame: true,
      frameUrl: fallbackLocalUrl,
      useSprite: false,
      spriteStyle: {},
      calibration: null,
      legacyKey: key,
      isCloudinaryFrame: false,
    };
  }, [findById, findBySlug, findByUrl, frameName, hasLoaded, resolvedTier]);

  const effectiveCalibration = calibrationOverride ?? resolvedFrame.calibration;
  const legacyAdj =
    legacyFrameScaleAdjustments[resolvedFrame.legacyKey] || legacyFrameScaleAdjustments.default;

  const calMetrics = effectiveCalibration
    ? computeFrameRenderMetrics(containerSize, effectiveCalibration)
    : null;

  const computedFrameSize =
    propFrameSize ?? (calMetrics ? calMetrics.frameSize : containerSize * legacyAdj.frameScale);
  const computedAvatarSize =
    propAvatarSize ?? (calMetrics ? calMetrics.avatarSize : containerSize * legacyAdj.avatarScale);
  const frameOffsetX = propOffsetX ?? (calMetrics ? calMetrics.frameOffsetXPx : 0);
  const frameOffsetY = propOffsetY ?? (calMetrics ? calMetrics.frameOffsetYPx : 0);
  const avatarOffsetX =
    propOffsetX ??
    (!calMetrics && legacyAdj.offsetXScale ? containerSize * legacyAdj.offsetXScale : 0);
  const avatarOffsetY =
    propOffsetY ??
    (!calMetrics && legacyAdj.offsetYScale ? containerSize * legacyAdj.offsetYScale : 0);

  const frameBroken = Boolean(resolvedFrame.frameUrl && failedFrameUrl === resolvedFrame.frameUrl);
  const shouldRenderFrame = resolvedFrame.hasFrame && (resolvedFrame.useSprite || (Boolean(resolvedFrame.frameUrl) && !frameBroken));

  // 无框或图片失效时静默回退为标准圆头像，绝不展示破图图标
  if (!shouldRenderFrame) {
    return (
      <div
        className={`rounded-full shrink-0 aspect-square overflow-hidden bg-slate-200/70 dark:bg-slate-800 ${className}`}
        style={{ width: containerSize, height: containerSize }}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      >
        <img
          src={effectiveAvatarSrc}
          alt={alt}
          loading="eager"
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => {
            if (normalizedAvatarUrl && failedAvatarUrl !== normalizedAvatarUrl) {
              setFailedAvatarUrl(normalizedAvatarUrl);
            }
          }}
          className="w-full h-full object-cover rounded-full"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 aspect-square avatar-frame-container ${className}`}
      style={
        {
          width: containerSize,
          height: containerSize,
          overflow: 'visible',
          '--avatar-size': `${computedAvatarSize}px`,
          '--frame-size': `${computedFrameSize}px`,
          '--offset-x': `${avatarOffsetX}px`,
          '--offset-y': `${avatarOffsetY}px`,
        } as React.CSSProperties
      }
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <img
        src={effectiveAvatarSrc}
        alt={alt}
        loading="eager"
        decoding="sync"
        referrerPolicy="no-referrer"
        onError={() => {
          if (normalizedAvatarUrl && failedAvatarUrl !== normalizedAvatarUrl) {
            setFailedAvatarUrl(normalizedAvatarUrl);
          }
        }}
        className="absolute top-1/2 left-1/2 z-[1] object-cover avatar-frame-avatar bg-slate-200/70 dark:bg-slate-800"
        style={{
          transform: `translate(calc(-50% + ${avatarOffsetX}px), calc(-50% + ${avatarOffsetY}px))`,
        }}
      />
      {resolvedFrame.useSprite ? (
        <div
          aria-hidden="true"
          className="absolute top-1/2 left-1/2 z-[2] pointer-events-none select-none avatar-frame-border"
          style={{
            ...resolvedFrame.spriteStyle,
            transform: `translate(calc(-50% + ${frameOffsetX}px), calc(-50% + ${frameOffsetY}px))`,
          }}
        />
      ) : resolvedFrame.frameUrl ? (
        <img
          src={resolvedFrame.frameUrl}
          alt=""
          aria-hidden="true"
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          crossOrigin={resolvedFrame.isCloudinaryFrame ? 'anonymous' : undefined}
          onError={() => {
            if (resolvedFrame.frameUrl && failedFrameUrl !== resolvedFrame.frameUrl) {
              setFailedFrameUrl(resolvedFrame.frameUrl);
            }
          }}
          className="absolute top-1/2 left-1/2 z-[2] pointer-events-none select-none object-contain avatar-frame-border"
          style={{
            transform: `translate(calc(-50% + ${frameOffsetX}px), calc(-50% + ${frameOffsetY}px))`,
          }}
        />
      ) : null}
    </div>
  );
};

const AvatarFrame = React.memo(AvatarFrameBase);
AvatarFrame.displayName = 'AvatarFrame';

export default AvatarFrame;
