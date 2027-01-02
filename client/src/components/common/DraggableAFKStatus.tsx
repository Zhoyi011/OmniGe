// client/src/components/common/DraggableAFKStatus.tsx
// 隐私保护模式（无歌壁纸态）可拖拽毛玻璃锁头按钮，与播歌态共用统一视觉与 Framer Motion 交互

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useMotionValue } from 'framer-motion';
import { useAFK } from '../../contexts/afkContextShared';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  AFK_LAYER_Z_INDEX,
  getAfkGlassSurfaceTokens,
  type AfkBackdropTone,
} from '../../utils/afkHelpers';
import { AfkGlassLockButton } from './AfkGlassLockButton';

interface DraggableAFKStatusProps {
  enabled?: boolean;
  isExpanded?: boolean;
  tone?: AfkBackdropTone;
  size?: 'sm' | 'md' | 'lg';
  errorShake?: boolean;
  onToggleUI?: () => void;
}

const STORAGE_KEY = 'afk_status_position';

export const DraggableAFKStatus: React.FC<DraggableAFKStatusProps> = ({
  enabled = true,
  isExpanded = false,
  tone = 'dark',
  size = 'md',
  errorShake = false,
  onToggleUI,
}) => {
  const { isAFK, isReady, afkEligible, pipSuppressed, afkDuration } = useAFK();
  const { t } = useI18n();
  const [showTooltip, setShowTooltip] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const justDraggedRef = useRef(false);
  const glassTokens = getAfkGlassSurfaceTokens(tone);

  const buttonSize = size === 'lg' ? 56 : 44;

  const getBounds = useCallback(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const h = typeof window !== 'undefined' ? window.innerHeight : 768;
    return {
      left: 12,
      right: Math.max(12, w - buttonSize - 12),
      top: 12,
      bottom: Math.max(12, h - buttonSize - 12),
    };
  }, [buttonSize]);

  const [positionState, setPositionState] = useState(() => {
    const bounds = {
      left: 12,
      right: Math.max(12, (typeof window !== 'undefined' ? window.innerWidth : 1024) - buttonSize - 12),
      top: 12,
      bottom: Math.max(12, (typeof window !== 'undefined' ? window.innerHeight : 768) - buttonSize - 12),
    };
    let startX = bounds.right - 4;
    let startY = 20;
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (saved) {
        const pos = JSON.parse(saved) as { x?: number; y?: number };
        if (typeof pos.x === 'number' && Number.isFinite(pos.x)) {
          startX = Math.min(Math.max(pos.x, bounds.left), bounds.right);
        }
        if (typeof pos.y === 'number' && Number.isFinite(pos.y)) {
          startY = Math.min(Math.max(pos.y, bounds.top), bounds.bottom);
        }
      }
    } catch {
      // 忽略损坏的本地缓存位置
    }
    return { x: startX, y: startY };
  });

  const x = useMotionValue(positionState.x);
  const y = useMotionValue(positionState.y);

  useEffect(() => {
    const bounds = getBounds();
    const clampedX = Math.min(Math.max(x.get(), bounds.left), bounds.right);
    const clampedY = Math.min(Math.max(y.get(), bounds.top), bounds.bottom);
    x.set(clampedX);
    y.set(clampedY);
  }, [getBounds, x, y]);

  const savePosition = useCallback(
    (newX: number, newY: number) => {
      const bounds = getBounds();
      const clampedX = Math.min(Math.max(newX, bounds.left), bounds.right);
      const clampedY = Math.min(Math.max(newY, bounds.top), bounds.bottom);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ x: clampedX, y: clampedY }));
      } catch {
        // 隐私模式或存储受限时忽略持久化异常
      }
      setPositionState({ x: clampedX, y: clampedY });
    },
    [getBounds]
  );

  useEffect(() => {
    const unsubscribeX = x.on('change', (latestX) => {
      const bounds = getBounds();
      const clampedX = Math.min(Math.max(latestX, bounds.left), bounds.right);
      if (clampedX !== latestX) x.set(clampedX);
    });
    const unsubscribeY = y.on('change', (latestY) => {
      const bounds = getBounds();
      const clampedY = Math.min(Math.max(latestY, bounds.top), bounds.bottom);
      if (clampedY !== latestY) y.set(clampedY);
    });
    return () => {
      unsubscribeX();
      unsubscribeY();
    };
  }, [getBounds, x, y]);

  useEffect(() => {
    const handleResize = () => {
      const bounds = getBounds();
      const newX = Math.min(Math.max(x.get(), bounds.left), bounds.right);
      const newY = Math.min(Math.max(y.get(), bounds.top), bounds.bottom);
      x.set(newX);
      y.set(newY);
      setPositionState({ x: newX, y: newY });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [getBounds, x, y]);

  const handleDragStart = () => {
    setIsDragging(true);
    justDraggedRef.current = false;
    dragStartRef.current = { x: x.get(), y: y.get() };
  };

  const handleDragEnd = () => {
    const currentX = x.get();
    const currentY = y.get();
    const origin = dragStartRef.current;
    if (origin && (Math.abs(currentX - origin.x) > 4 || Math.abs(currentY - origin.y) > 4)) {
      justDraggedRef.current = true;
    }
    dragStartRef.current = null;
    savePosition(currentX, currentY);
    window.setTimeout(() => {
      setIsDragging(false);
    }, 60);
  };

  const handleLockClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (isDragging || justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    onToggleUI?.();
  };

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) return `${mins}分${secs > 0 ? `${secs}秒` : ''}`;
    return `${secs}秒`;
  };

  if (!enabled || !isReady || !afkEligible || pipSuppressed || !isAFK) return null;
  if (typeof document === 'undefined') return null;

  const dragConstraints = getBounds();
  const isNearRightEdge =
    positionState.x > (typeof window !== 'undefined' ? window.innerWidth : 1024) - 180;

  return createPortal(
    <div
      className="draggable-afk-container fixed inset-0 pointer-events-none"
      style={{ zIndex: AFK_LAYER_Z_INDEX.STATUS_CONTAINER }}
    >
      <motion.div
        drag
        dragMomentum={false}
        dragElastic={0}
        dragConstraints={dragConstraints}
        style={{
          position: 'fixed',
          x,
          y,
          zIndex: AFK_LAYER_Z_INDEX.STATUS_BUTTON,
          cursor: isDragging ? 'grabbing' : 'pointer',
          touchAction: 'none',
          pointerEvents: 'auto',
        }}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
      >
        <AfkGlassLockButton
          expanded={isExpanded}
          tone={tone}
          size={size}
          errorShake={errorShake}
          ariaLabel={
            isExpanded
              ? t('afk.collapseControls', '收起隐私控制面板')
              : t('afk.expandControls', '展开隐私控制面板')
          }
          onClick={handleLockClick}
        />

        {/* 桌面悬停轻提示（收起态且非拖拽时显示） */}
        <AnimatePresence>
          {showTooltip && !isExpanded && !isDragging && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.94 }}
              transition={{ duration: 0.14 }}
              className={`hidden sm:flex absolute top-1/2 -translate-y-1/2 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] pointer-events-none ${glassTokens.panel} ${
                isNearRightEdge ? 'right-full mr-2.5' : 'left-full ml-2.5'
              }`}
            >
              <span className={`font-semibold tabular-nums ${glassTokens.accentText}`}>
                {formatDuration(afkDuration)}
              </span>
              <span className={glassTokens.mutedText}>
                {t('afk.clickToToggle', '点击展开')}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>,
    document.body
  );
};

export default DraggableAFKStatus;