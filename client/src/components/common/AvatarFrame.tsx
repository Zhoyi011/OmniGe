import React, { useMemo, useState } from 'react';
import { normalizeCloudinaryOriginalUrl } from '../../utils/cloudinaryMedia';

export type FrameNameInput = string | { image?: string; name?: string } | null | undefined;

interface Props {
  avatarUrl: string;
  frameName?: FrameNameInput;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  frameSize?: number;
  avatarSize?: number;
  offsetX?: number;
  offsetY?: number;
}

const sizeMap = {
  sm: 36,
  md: 64,
  lg: 96,
  xl: 128,
};

// 使用比例系数（相对于 containerSize）进行精细微调，确保所有尺寸下完美等比对齐
const frameScaleAdjustments: Record<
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
  default: { frameScale: 1.18, avatarScale: 0.64 },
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

const frameUrlMap: Record<string, string> = {
  img_2659_qfxcil:
    'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/IMG_2659_qfxcil.png',
  cat_svf77h: 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1779520053/cat_svf77h.png',
};

const DEFAULT_FALLBACK_AVATAR =
  'https://ui-avatars.com/api/?name=U&background=3b82f6&color=fff&size=128';

function getCleanFrameKey(nameOrUrl: FrameNameInput): string {
  if (!nameOrUrl) return 'default';
  let str = '';
  if (typeof nameOrUrl === 'string') {
    str = nameOrUrl;
  } else if (typeof nameOrUrl === 'object') {
    str = nameOrUrl.image || nameOrUrl.name || '';
  }
  if (!str || typeof str !== 'string') return 'default';

  const lowerStr = str.toLowerCase();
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

  if (str.includes('/') || str.includes('http')) {
    const match = str.match(/\/([^/]+)\.(png|webp|jpg|jpeg|gif|svg)$/i);
    return match ? match[1].toLowerCase() : 'default';
  }
  return str.toLowerCase();
}

const AvatarFrameBase: React.FC<Props> = ({
  avatarUrl,
  frameName,
  size = 'md',
  className = '',
  onClick,
  onDoubleClick,
  frameSize: propFrameSize,
  avatarSize: propAvatarSize,
  offsetX: propOffsetX,
  offsetY: propOffsetY,
}) => {
  const containerSize = sizeMap[size];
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

  const { frameKey, frameUrl, useSprite, spriteStyle } = useMemo(() => {
    const key = getCleanFrameKey(frameName);
    let url: string | null = null;
    let spriteMode = false;
    let style: React.CSSProperties = {};

    if (frameName) {
      let frameNameStr = '';
      if (typeof frameName === 'string') {
        frameNameStr = frameName;
      } else if (typeof frameName === 'object') {
        frameNameStr = frameName.image || frameName.name || '';
      }

      if (frameNameStr) {
        if (key === 'img_2659_qfxcil' || key === 'cat_svf77h') {
          spriteMode = false;
          url = frameUrlMap[key];
        } else if (spriteFrames[key]) {
          spriteMode = true;
          const sprite = spriteFrames[key];
          const posX = sprite.x === 0 ? 0 : sprite.x === 1 ? 50 : 100;
          const posY = sprite.y === 0 ? 0 : sprite.y === 1 ? 50 : 100;
          style = {
            backgroundImage: `url('/frames/sprite.png')`,
            backgroundPosition: `${posX}% ${posY}%`,
            backgroundSize: '300% 300%',
            backgroundRepeat: 'no-repeat',
          };
        } else if (frameNameStr.includes('/') || frameNameStr.includes('http')) {
          url = normalizeCloudinaryOriginalUrl(frameNameStr);
        } else {
          url = `/frames/${frameNameStr}.png`;
        }
      }
    }

    return { frameKey: key, frameUrl: url, useSprite: spriteMode, spriteStyle: style };
  }, [frameName]);

  const adjustment = frameScaleAdjustments[frameKey] || frameScaleAdjustments.default;
  const frameSize = propFrameSize ?? containerSize * adjustment.frameScale;
  const avatarSize = propAvatarSize ?? containerSize * adjustment.avatarScale;
  const offsetX =
    propOffsetX ?? (adjustment.offsetXScale ? containerSize * adjustment.offsetXScale : 0);
  const offsetY =
    propOffsetY ?? (adjustment.offsetYScale ? containerSize * adjustment.offsetYScale : 0);

  // 高频小图直接 eager 渲染，不再使用会卡在灰底占位的 IntersectionObserver
  if (!frameName && !frameUrl) {
    return (
      <div
        className={`rounded-full shrink-0 aspect-square overflow-hidden bg-slate-200/70 dark:bg-slate-800 ${className}`}
        style={{ width: containerSize, height: containerSize }}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      >
        <img
          src={effectiveAvatarSrc}
          alt="头像"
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

  const showFrameImg = Boolean(frameUrl && failedFrameUrl !== frameUrl);

  return (
    <div
      className={`relative shrink-0 aspect-square avatar-frame-container ${className}`}
      style={
        {
          width: containerSize,
          height: containerSize,
          overflow: 'visible',
          '--avatar-size': `${avatarSize}px`,
          '--frame-size': `${frameSize}px`,
          '--offset-x': `${offsetX}px`,
          '--offset-y': `${offsetY}px`,
        } as React.CSSProperties
      }
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <img
        src={effectiveAvatarSrc}
        alt="头像"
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
          transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
        }}
      />
      {useSprite ? (
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[2] pointer-events-none avatar-frame-border"
          style={spriteStyle}
        />
      ) : showFrameImg && frameUrl ? (
        <img
          src={frameUrl}
          alt="头像框"
          loading="eager"
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => {
            if (frameUrl && failedFrameUrl !== frameUrl) {
              setFailedFrameUrl(frameUrl);
            }
          }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[2] pointer-events-none object-contain avatar-frame-border"
        />
      ) : null}
    </div>
  );
};

const AvatarFrame = React.memo(AvatarFrameBase);
AvatarFrame.displayName = 'AvatarFrame';

export default AvatarFrame;
