// client/src/components/portal/PortalFooter.tsx

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Shield, FileText, ArrowUp } from 'lucide-react';
import { getPrefetchHandlers } from '../../routes/lazyPages';
import { scrollAppToTop } from '../../utils/scrollHelpers';

interface PortalFooterProps {
  version?: string;
}

export const PortalFooter: React.FC<PortalFooterProps> = ({ version }) => {
  const navigate = useNavigate();

  const scrollToTop = () => {
    scrollAppToTop({ behavior: 'smooth' });
  };

  return (
    <footer className="border-t border-slate-200/80 dark:border-slate-800 bg-white/75 dark:bg-slate-950/80 backdrop-blur-xl py-10 px-4 relative">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-slate-500 dark:text-slate-400 font-medium">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-sky-50 dark:bg-slate-800 border border-sky-200/70 dark:border-slate-700 rounded-xl">
            <img src="/icons/favicon.svg" alt="万物阁" className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-white text-sm">万物阁 (OmniGe)</span>
              {version && (
                <span className="font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
                  {version}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">© 2026 万物阁 · AI 角色陪伴与第二人生宇宙</p>
          </div>
        </div>

        {/* Links */}
        <div className="flex flex-wrap items-center justify-center gap-6">
          <button
            type="button"
            onClick={() => navigate('/privacy')}
            {...getPrefetchHandlers('/privacy')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>隐私政策</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/terms')}
            {...getPrefetchHandlers('/terms')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>服务条款</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/feedback')}
            {...getPrefetchHandlers('/feedback')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-sky-500" />
            <span>意见反馈通道</span>
          </button>
        </div>

        {/* Back to Top */}
        <button
          type="button"
          onClick={scrollToTop}
          className="min-h-[38px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 rounded-xl transition-colors flex items-center gap-1.5 text-xs font-semibold shadow-sm whitespace-nowrap"
        >
          <ArrowUp className="w-3.5 h-3.5 text-sky-500" />
          <span>返回顶部</span>
        </button>
      </div>
    </footer>
  );
};
