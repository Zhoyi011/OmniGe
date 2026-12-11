import React from 'react';
import { Bot, Sparkles, User, Drama } from 'lucide-react';

export type RoleCategory = 'public' | 'original' | 'ai';

interface BadgeSizeProps {
  size?: 'xs' | 'sm';
  className?: string;
}

export const AiRoleBadge: React.FC<BadgeSizeProps> = ({ size = 'xs', className = '' }) => {
  const padding = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-[10px]';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-sky-500 to-cyan-500 text-white font-bold shadow-sm border border-sky-300/40 shrink-0 ${padding} ${className}`}
      title="AI 角色"
    >
      <Bot className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
      <span>AI</span>
    </span>
  );
};

export const OriginalRoleBadge: React.FC<BadgeSizeProps & { label?: string }> = ({
  size = 'xs',
  label = '原创',
  className = '',
}) => {
  const padding = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-[10px]';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold shadow-sm border border-amber-200/40 shrink-0 ${padding} ${className}`}
      title="原创角色"
    >
      <Sparkles className={size === 'sm' ? 'w-3 h-3' : 'w-2.5 h-2.5'} />
      <span>{label}</span>
    </span>
  );
};

export const PublicNumberBadge: React.FC<BadgeSizeProps & { number?: number | null }> = ({
  number,
  size = 'xs',
  className = '',
}) => {
  if (!number || number <= 0) return null;
  const padding = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-[10px]';
  return (
    <span
      className={`inline-flex items-center rounded-lg bg-sky-100/90 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 font-semibold border border-sky-200/80 dark:border-sky-700/60 shrink-0 ${padding} ${className}`}
      title={`同模板编号 #${number}`}
    >
      #{number}
    </span>
  );
};

export const RoleIdentityBadges: React.FC<{
  category?: RoleCategory | null;
  roleMode?: 'normal' | 'oc' | null;
  aiOrigin?: 'public' | 'original' | null;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
  size?: 'xs' | 'sm';
  originalLabel?: string;
}> = ({
  category,
  roleMode,
  aiOrigin,
  instanceNumber,
  sameNameNumber,
  size = 'xs',
  originalLabel = '原创',
}) => {
  const effectiveCategory: RoleCategory =
    category || (roleMode === 'oc' ? 'original' : 'public');
  const isOriginal =
    effectiveCategory === 'original' ||
    (effectiveCategory === 'ai' && aiOrigin === 'original');
  const showNumber =
    !isOriginal && (effectiveCategory === 'public' || (effectiveCategory === 'ai' && aiOrigin === 'public'));
  const resolvedNumber = instanceNumber ?? sameNameNumber ?? null;

  return (
    <span className="inline-flex items-center gap-1 flex-wrap shrink-0">
      {effectiveCategory === 'ai' && <AiRoleBadge size={size} />}
      {isOriginal && <OriginalRoleBadge size={size} label={originalLabel} />}
      {showNumber && <PublicNumberBadge size={size} number={resolvedNumber} />}
    </span>
  );
};

export const SpeakModeTag: React.FC<{
  mode?: 'character' | 'self' | null;
  isAi?: boolean;
  className?: string;
}> = ({ mode, isAi = false, className = '' }) => {
  if (isAi) {
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200/80 dark:border-cyan-800/60 ${className}`}
      >
        <Bot className="w-2.5 h-2.5" />
        <span>AI说</span>
      </span>
    );
  }
  if (mode === 'self') {
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 ${className}`}
      >
        <User className="w-2.5 h-2.5" />
        <span>本人说</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/60 ${className}`}
    >
      <Drama className="w-2.5 h-2.5" />
      <span>角色说</span>
    </span>
  );
};
