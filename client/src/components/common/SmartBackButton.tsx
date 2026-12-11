// client/src/components/common/SmartBackButton.tsx
import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useSmartBack } from '../../hooks/useSmartBack';

export type SmartBackVariant =
  | 'ghost'
  | 'surface'
  | 'glass'
  | 'dark'
  | 'header-light'
  | 'outline';

export interface SmartBackButtonProps {
  fallback?: string;
  onBeforeBack?: () => boolean | void;
  onClick?: () => void;
  label?: string;
  showLabel?: boolean;
  variant?: SmartBackVariant;
  className?: string;
  iconClassName?: string;
  ariaLabel?: string;
  title?: string;
  id?: string;
  replace?: boolean;
}

const VARIANT_CLASSES: Record<SmartBackVariant, string> = {
  ghost:
    'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100/90 dark:hover:bg-gray-800/90 active:bg-gray-200/80 dark:active:bg-gray-700',
  surface:
    'bg-white/90 dark:bg-zinc-900/90 text-gray-700 dark:text-zinc-200 border border-gray-200/80 dark:border-zinc-700/80 hover:bg-gray-50 dark:hover:bg-zinc-800 shadow-sm',
  glass:
    'bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-md',
  dark:
    'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800',
  'header-light':
    'text-white hover:bg-white/20 active:bg-white/30',
  outline:
    'border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800',
};

export const SmartBackButton: React.FC<SmartBackButtonProps> = ({
  fallback,
  onBeforeBack,
  onClick,
  label = '返回',
  showLabel = false,
  variant = 'ghost',
  className = '',
  iconClassName = 'w-5 h-5',
  ariaLabel,
  title,
  id,
  replace = false,
}) => {
  const { goBack } = useSmartBack({ fallback, onBeforeBack, replace });

  const handlePress = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (onClick) {
      onClick();
      return;
    }
    goBack();
  };

  return (
    <button
      id={id}
      type="button"
      onClick={handlePress}
      aria-label={ariaLabel || title || label}
      title={title || label}
      className={`relative z-10 shrink-0 min-w-[44px] min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl transition-all duration-150 active:scale-95 select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70 ${
        showLabel ? 'px-3.5 py-2 text-sm font-medium' : 'p-2'
      } ${VARIANT_CLASSES[variant]} ${className}`}
    >
      <ArrowLeft className={`shrink-0 ${iconClassName}`} />
      {showLabel && <span className="whitespace-nowrap">{label}</span>}
    </button>
  );
};

export default SmartBackButton;
