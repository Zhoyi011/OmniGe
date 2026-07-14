import React from 'react';

interface Props {
  avatarUrl: string;
  frameName?: string | null;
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
  
  // 智能提取精简头像框标识符，用于匹配自定义调整样式
  const getCleanFrameKey = (nameOrUrl: string | null | undefined): string => {
    if (!nameOrUrl) return 'default';
    if (nameOrUrl.includes('/') || nameOrUrl.includes('http')) {
      const match = nameOrUrl.match(/\/([^/]+)\.(png|webp|jpg|jpeg|gif|svg)$/i);
      return match ? match[1].toLowerCase() : 'default';
    }
    return nameOrUrl.toLowerCase();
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
  
  // 智能解析最终的头像框图片 URL 路径（兼容本地、Cloudinary等网络绝对路径、或仅含名称）
  let frameUrl = null;
  if (frameName) {
    if (frameName.includes('/') || frameName.includes('http')) {
      frameUrl = frameName;
    } else {
      frameUrl = `/frames/${frameName}.png`;
    }
  }
  
  const defaultAvatar = `https://ui-avatars.com/api/?name=U&background=3b82f6&color=fff&size=128`;
  
  if (!frameUrl) {
    return (
      <div 
        className={`rounded-full overflow-hidden ${className}`}
        style={{ width: containerSize, height: containerSize }}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      >
        <img src={avatarUrl || defaultAvatar} alt="头像" className="w-full h-full object-cover" />
      </div>
    );
  }
  
  return (
    <div 
      className={`relative avatar-frame-container ${className}`}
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
          border-radius: 50% !important;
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
        src={avatarUrl || defaultAvatar}
        alt="头像"
        className="absolute object-cover avatar-frame-avatar"
        style={{
          top: '50%',
          left: '50%',
          transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
          zIndex: 1,
        }}
      />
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
    </div>
  );
};

export default AvatarFrame;