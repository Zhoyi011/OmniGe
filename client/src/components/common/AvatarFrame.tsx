import React, { useState, useEffect, useRef } from 'react';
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
const frameScaleAdjustments: Record<string, { frameScale: number; avatarScale: number; offsetXScale?: number; offsetYScale?: number }> = {
  'cat': { frameScale: 1.10, avatarScale: 0.62 },
  'demon': { frameScale: 1.18, avatarScale: 0.59, offsetYScale: 0.03 },
  'purple': { frameScale: 1.20, avatarScale: 0.65 },
  'img_2659_qfxcil': { frameScale: 1.20, avatarScale: 0.98, offsetXScale: 0.0016, offsetYScale: 0.0304 },
  'cat_svf77h': { frameScale: 1.20, avatarScale: 0.52, offsetXScale: 0.0090, offsetYScale: 0.0113 },
  'default': { frameScale: 1.18, avatarScale: 0.64 }, // 通用高质量比例，适配绝大多数 4000x4000 和 2000x2000 标准圆形头像框
};

// CSS Sprite 布局映射 (3x3 网格)
const spriteFrames: Record<string, { x: number; y: number }> = {
  'cat': { x: 0, y: 0 },
  'demon': { x: 1, y: 0 },
  'purple': { x: 2, y: 0 },
  'star': { x: 0, y: 1 },
  'frame_star': { x: 0, y: 1 },
  'sakura': { x: 1, y: 1 },
  'frame_sakura': { x: 1, y: 1 },
  'simple': { x: 2, y: 1 },
  'frame_simple': { x: 2, y: 1 },
  'img_2659_qfxcil': { x: 0, y: 2 },
  'cat_svf77h': { x: 1, y: 2 },
  'default': { x: 2, y: 2 },
};

const frameUrlMap: Record<string, string> = {
  'img_2659_qfxcil': 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/IMG_2659_qfxcil.png',
  'cat_svf77h': 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1779520053/cat_svf77h.png',
};

const AvatarFrame: React.FC<Props> = ({ 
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
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  // 1. Intersection Observer 延迟加载
  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      setInView(true); // 降级：若 ref 没获取到则直接显示
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '80px' } // 提前 80px 像素开始加载，消除用户滚动时的白块感
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  
  // 智能提取精简头像框标识符，用于匹配自定义调整样式
  const getCleanFrameKey = (nameOrUrl: FrameNameInput): string => {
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
    if (lowerStr.includes('cat_svf77h') || lowerStr.includes('元老') || lowerStr.includes('authority')) {
      return 'cat_svf77h';
    }
    
    if (str.includes('/') || str.includes('http')) {
      const match = str.match(/\/([^/]+)\.(png|webp|jpg|jpeg|gif|svg)$/i);
      return match ? match[1].toLowerCase() : 'default';
    }
    return str.toLowerCase();
  };

  const frameKey = getCleanFrameKey(frameName);
  
  // 获取该头像框的比例系数，若无则使用通用的 default 比例
  const adjustment = frameScaleAdjustments[frameKey] || frameScaleAdjustments.default;
  
  // 根据比例动态计算绝对像素大小
  const calculatedFrameSize = containerSize * adjustment.frameScale;
  const calculatedAvatarSize = containerSize * adjustment.avatarScale;
  const calculatedOffsetX = adjustment.offsetXScale ? containerSize * adjustment.offsetXScale : 0;
  const calculatedOffsetY = adjustment.offsetYScale ? containerSize * adjustment.offsetYScale : 0;
  
  const frameSize = propFrameSize ?? calculatedFrameSize;
  const avatarSize = propAvatarSize ?? calculatedAvatarSize;
  const offsetX = propOffsetX ?? calculatedOffsetX;
  const offsetY = propOffsetY ?? calculatedOffsetY;
  
  // 智能解析最终的头像框图片 URL 路径
  let frameUrl: string | null = null;
  let useSprite = false;
  let spriteStyle: React.CSSProperties = {};

  if (frameName) {
    let frameNameStr = '';
    if (typeof frameName === 'string') {
      frameNameStr = frameName;
    } else if (typeof frameName === 'object') {
      frameNameStr = frameName.image || frameName.name || '';
    }

    if (frameNameStr) {
      if (frameKey === 'img_2659_qfxcil' || frameKey === 'cat_svf77h') {
        useSprite = false;
        frameUrl = frameUrlMap[frameKey];
      } else if (spriteFrames[frameKey]) {
        useSprite = true;
        const sprite = spriteFrames[frameKey];
        const posX = sprite.x === 0 ? 0 : sprite.x === 1 ? 50 : 100;
        const posY = sprite.y === 0 ? 0 : sprite.y === 1 ? 50 : 100;
        
        spriteStyle = {
          backgroundImage: `url('/frames/sprite.png')`,
          backgroundPosition: `${posX}% ${posY}%`,
          backgroundSize: '300% 300%', // 3x3 宫格
          backgroundRepeat: 'no-repeat',
        };
      } else {
        if (frameNameStr.includes('/') || frameNameStr.includes('http')) {
          frameUrl = normalizeCloudinaryOriginalUrl(frameNameStr);
        } else {
          frameUrl = `/frames/${frameNameStr}.png`;
        }
      }
    }
  }

  const normalizedAvatarUrl = avatarUrl ? normalizeCloudinaryOriginalUrl(avatarUrl) : '';
  const defaultAvatar = `https://ui-avatars.com/api/?name=U&background=3b82f6&color=fff&size=128`;
  
  // 未进入视图时的骨架占位，避免布局抖动 (CLS)
  if (!inView) {
    return (
      <div 
        ref={containerRef}
        className={`rounded-full shrink-0 aspect-square bg-zinc-800/40 border border-zinc-800 animate-pulse ${className}`}
        style={{ width: containerSize, height: containerSize }}
      />
    );
  }

  if (!frameName && !frameUrl) {
    return (
      <div 
        ref={containerRef}
        className={`rounded-full shrink-0 aspect-square overflow-hidden ${className}`}
        style={{ width: containerSize, height: containerSize }}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      >
        <img src={normalizedAvatarUrl || defaultAvatar} alt="头像" className="w-full h-full object-cover rounded-full" />
      </div>
    );
  }
  
  return (
    <div 
      ref={containerRef}
      className={`relative shrink-0 aspect-square avatar-frame-container ${className}`}
      style={{ 
        width: containerSize, 
        height: containerSize, 
        overflow: 'visible',
        '--avatar-size': `${avatarSize}px`,
        '--frame-size': `${frameSize}px`,
        '--offset-x': `${offsetX}px`,
        '--offset-y': `${offsetY}px`,
      } as React.CSSProperties}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <style>{`
        .avatar-frame-container img {
          max-width: none !important;
          max-height: none !important;
          background: transparent !important;
          box-shadow: none !important;
        }
        .avatar-frame-avatar {
          width: var(--avatar-size) !important;
          height: var(--avatar-size) !important;
          aspect-ratio: 1 / 1 !important;
          border-radius: 50% !important;
          object-fit: cover !important;
          border: none !important;
          padding: 0 !important;
        }
        .avatar-frame-border {
          width: var(--frame-size) !important;
          height: var(--frame-size) !important;
          border-radius: 0 !important;
          border: none !important;
          padding: 0 !important;
        }
      `}</style>
      <img
        src={normalizedAvatarUrl || defaultAvatar}
        alt="头像"
        className="absolute object-cover avatar-frame-avatar"
        style={{
          top: '50%',
          left: '50%',
          transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
          zIndex: 1,
        }}
      />
      {useSprite ? (
        <div
          className="absolute avatar-frame-border"
          style={{
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 2,
            pointerEvents: 'none',
            ...spriteStyle
          }}
        />
      ) : frameUrl ? (
        <img
          src={frameUrl}
          alt="头像框"
          className="absolute avatar-frame-border"
          style={{
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 2,
            pointerEvents: 'none',
            objectFit: 'contain',
          }}
        />
      ) : null}
    </div>
  );
};

export default AvatarFrame;
