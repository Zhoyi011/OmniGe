// client/src/components/common/AfkGlassLockButton.tsx
// 隐私保护模式统一毛玻璃半透明锁头按钮（有歌 / 无歌共享同一套视觉语言与 Framer Motion 微交互）

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, X } from 'lucide-react';
import {
  getAfkGlassSurfaceTokens,
  type AfkBackdropTone,
} from '../../utils/afkHelpers';

export interface AfkGlassLockButtonProps {
  expanded: boolean;
  tone?: AfkBackdropTone;
  size?: 'sm' | 'md' | 'lg';
  errorShake?: boolean;
  showHalo?: boolean;
  ariaLabel: string;
  title?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  asStaticVisual?: boolean;
}

const SIZE_CLASSES = {
  sm: 'w-11 h-11 min-w-[44px] min-h-[44px]',
  md: 'w-11 h-11 min-w-[44px] min-h-[44px]',
  lg: 'w-14 h-14 min-w-[56px] min-h-[56px]',
} as const;

const ICON_SIZE_CLASSES = {
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-6 h-6',
} as const;

export const AfkGlassLockButton: React.FC<AfkGlassLockButtonProps> = ({
  expanded,
  tone = 'dark',
  size = 'md',
  errorShake = false,
  showHalo = true,
  ariaLabel,
  title,
  onClick,
  className = '',
  asStaticVisual = false,
}) => {
  const tokens = getAfkGlassSurfaceTokens(tone);

  const iconContent = (
    <AnimatePresence mode="wait" initial={false}>
      {expanded ? (
        <motion.span
          key="afk-lock-expanded"
          initial={{ opacity: 0, rotate: -60, scale: 0.72 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: 60, scale: 0.72 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className={`flex items-center justify-center ${tokens.lockIcon}`}
        >
          <X className={ICON_SIZE_CLASSES[size]} strokeWidth={2} />
        </motion.span>
      ) : (
        <motion.span
          key="afk-lock-collapsed"
          initial={{ opacity: 0, rotate: 45, scale: 0.76 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: -45, scale: 0.76 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className={`flex items-center justify-center ${tokens.lockIcon}`}
        >
          <Lock className={ICON_SIZE_CLASSES[size]} strokeWidth={2} />
        </motion.span>
      )}
    </AnimatePresence>
  );

  const sharedClasses = `relative rounded-full flex items-center justify-center transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/80 ${SIZE_CLASSES[size]} ${
    expanded ? tokens.lockButtonActive : tokens.lockButton
  } ${className}`;

  const halo =
    showHalo && !expanded ? (
      <motion.span
        aria-hidden="true"
        animate={{ scale: [1, 1.24, 1], opacity: [0.55, 0.12, 0.55] }}
        transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
        className={`absolute inset-0 rounded-full pointer-events-none ${tokens.lockHalo}`}
      />
    ) : null;

  if (asStaticVisual) {
    return (
      <motion.div
        animate={errorShake ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
        transition={{ duration: 0.35 }}
        className={sharedClasses}
        aria-hidden="true"
      >
        {halo}
        <span className="relative z-10 flex items-center justify-center">{iconContent}</span>
      </motion.div>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      title={title ?? ariaLabel}
      whileHover={{ scale: 1.07 }}
      whileTap={{ scale: 0.92 }}
      animate={errorShake ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
      transition={{
        scale: { type: 'spring', stiffness: 460, damping: 24 },
        x: { duration: 0.35 },
      }}
      className={`${sharedClasses} cursor-pointer select-none`}
    >
      {halo}
      <span className="relative z-10 flex items-center justify-center">{iconContent}</span>
    </motion.button>
  );
};

export default AfkGlassLockButton;
