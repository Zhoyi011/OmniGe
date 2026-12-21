// client/src/components/common/DiscordCommunityLink.tsx
import React from 'react';
import { ExternalLink } from 'lucide-react';
import {
  DISCORD_COMMUNITY_INVITE_URL,
  DISCORD_COMMUNITY_NAME,
} from '../../constants/community';
import { openLink } from '../../utils/openLink';
import { isCapacitorApp, isTauriDesktop } from '../../utils/platform';

export const DiscordBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

interface DiscordCommunityLinkProps {
  variant?: 'card' | 'button' | 'menu-item';
  className?: string;
  onNavigate?: () => void;
}

export const DiscordCommunityLink: React.FC<DiscordCommunityLinkProps> = ({
  variant = 'card',
  className = '',
  onNavigate,
}) => {
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onNavigate?.();
    if (isTauriDesktop() || isCapacitorApp()) {
      e.preventDefault();
      void openLink(DISCORD_COMMUNITY_INVITE_URL);
    }
  };

  if (variant === 'button') {
    return (
      <a
        href={DISCORD_COMMUNITY_INVITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold shadow-sm transition whitespace-nowrap shrink-0 ${className}`}
        title={DISCORD_COMMUNITY_NAME}
      >
        <DiscordBrandIcon className="w-4 h-4 shrink-0" />
        <span>加入官方社群</span>
      </a>
    );
  }

  if (variant === 'menu-item') {
    return (
      <a
        href={DISCORD_COMMUNITY_INVITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        className={`w-full px-4 py-2.5 text-left text-xs font-medium text-[#5865F2] dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center gap-2.5 transition ${className}`}
      >
        <DiscordBrandIcon className="w-4 h-4 shrink-0" />
        <span className="truncate flex-1">{DISCORD_COMMUNITY_NAME}</span>
        <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
      </a>
    );
  }

  return (
    <a
      href={DISCORD_COMMUNITY_INVITE_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClick}
      className={`group flex items-center justify-between gap-3 p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/50 transition ${className}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-[#5865F2] text-white flex items-center justify-center shrink-0 shadow-sm">
          <DiscordBrandIcon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
            {DISCORD_COMMUNITY_NAME}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
            获取实时更新动态、参与反馈交流与社群活动
          </p>
        </div>
      </div>
      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700/70 text-xs font-semibold text-[#5865F2] dark:text-indigo-300 group-hover:bg-[#5865F2] group-hover:text-white group-hover:border-[#5865F2] transition whitespace-nowrap shrink-0">
        <span>前往 Discord</span>
        <ExternalLink className="w-3.5 h-3.5" />
      </span>
    </a>
  );
};
