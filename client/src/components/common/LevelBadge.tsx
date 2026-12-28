// client/src/components/common/LevelBadge.tsx
import React from 'react';
import { motion } from 'framer-motion';

interface LevelBadgeProps {
  level: number;
  title?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  showTitle?: boolean;
}

const sizeConfig = {
  sm: { badge: 'px-2 py-0.5 text-[10px]', title: 'text-xs' },
  md: { badge: 'px-2.5 py-0.5 text-xs', title: 'text-sm' },
  lg: { badge: 'px-3 py-1 text-sm', title: 'text-base' },
};

const getLevelColor = (lvl: number) => {
  if (lvl >= 50) return 'from-amber-400 to-yellow-500 shadow-amber-500/30';
  if (lvl >= 40) return 'from-indigo-400 to-sky-500 shadow-indigo-500/30';
  if (lvl >= 30) return 'from-sky-400 to-cyan-500 shadow-sky-500/30';
  if (lvl >= 20) return 'from-emerald-400 to-teal-500 shadow-emerald-500/30';
  if (lvl >= 10) return 'from-sky-500 to-blue-600 shadow-sky-500/30';
  return 'from-sky-400 to-cyan-500 shadow-sky-500/25';
};

export const LevelBadge: React.FC<LevelBadgeProps> = ({
  level,
  title,
  size = 'md',
  className = '',
  showTitle = false,
}) => {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  const config = sizeConfig[size];

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <motion.span
        initial={{ scale: 0.92 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 400, damping: 24 }}
        aria-label={`等级 Lv.${safeLevel}`}
        className={`inline-flex items-center justify-center rounded-lg bg-gradient-to-br ${getLevelColor(safeLevel)} text-white font-bold font-mono tabular-nums shadow-sm ${config.badge}`}
      >
        Lv.{safeLevel}
      </motion.span>
      {showTitle && title && (
        <span className={`font-medium text-slate-600 dark:text-slate-300 truncate ${config.title}`}>
          {title}
        </span>
      )}
    </div>
  );
};