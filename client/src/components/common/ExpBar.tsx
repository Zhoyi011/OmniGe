// client/src/components/common/ExpBar.tsx
import React from 'react';
import { motion } from 'framer-motion';

interface ExpBarProps {
  exp: number;
  expNeeded: number;
  level: number;
  className?: string;
  showText?: boolean;
  height?: 'sm' | 'md' | 'lg';
  animated?: boolean;
  isMaxLevel?: boolean;
  ariaLabel?: string;
}

const heightConfig = {
  sm: 'h-1.5',
  md: 'h-2.5',
  lg: 'h-3.5',
};

const getBarColor = (lvl: number) => {
  if (lvl >= 50) return 'from-amber-400 to-yellow-500';
  if (lvl >= 40) return 'from-indigo-400 to-sky-500';
  if (lvl >= 30) return 'from-sky-400 to-cyan-500';
  if (lvl >= 20) return 'from-emerald-400 to-teal-500';
  if (lvl >= 10) return 'from-sky-500 to-blue-600';
  return 'from-sky-400 to-cyan-500';
};

export const ExpBar: React.FC<ExpBarProps> = ({
  exp,
  expNeeded,
  level,
  className = '',
  showText = true,
  height = 'md',
  animated = true,
  isMaxLevel = false,
  ariaLabel,
}) => {
  const safeNeeded = Math.max(1, Number(expNeeded) || 1);
  const safeExp = Math.max(0, Number(exp) || 0);
  const percentage = isMaxLevel
    ? 100
    : Math.max(0, Math.min(100, (safeExp / safeNeeded) * 100));
  const roundedPercent = Math.round(percentage);

  return (
    <div className={`w-full ${className}`}>
      <div
        role="progressbar"
        aria-label={ariaLabel || `Lv.${level} 经验进度`}
        aria-valuemin={0}
        aria-valuemax={isMaxLevel ? safeExp || 1 : safeNeeded}
        aria-valuenow={isMaxLevel ? safeExp || 1 : Math.min(safeExp, safeNeeded)}
        className={`w-full bg-sky-100/90 dark:bg-slate-800 rounded-full overflow-hidden relative ${heightConfig[height]}`}
      >
        <motion.div
          initial={animated ? { width: 0 } : { width: `${percentage}%` }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 0.65, type: 'spring', damping: 24, stiffness: 180 }}
          className={`h-full rounded-full bg-gradient-to-r ${getBarColor(level)} relative overflow-hidden`}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
        </motion.div>
      </div>
      {showText && (
        <div className="flex justify-between mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          <span>{isMaxLevel ? 'MAX' : `${safeExp} / ${safeNeeded} XP`}</span>
          <span>{roundedPercent}%</span>
        </div>
      )}
    </div>
  );
};