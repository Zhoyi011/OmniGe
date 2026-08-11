// client/src/components/portal/PortalFooter.tsx

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Heart, MessageSquare, Shield, FileText, ArrowUp } from 'lucide-react';

export const PortalFooter: React.FC = () => {
  const navigate = useNavigate();

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="border-t border-slate-200/80 dark:border-slate-800 bg-white/60 dark:bg-slate-950/60 backdrop-blur-xl py-12 px-4 relative">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-slate-500 dark:text-slate-400 font-medium">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="p-1 bg-sky-100 dark:bg-slate-800 rounded-xl">
            <img src="/favicon.svg" alt="万物阁" className="w-6 h-6" />
          </div>
          <div>
            <span className="font-bold text-slate-800 dark:text-white text-sm">万物阁 (OmniGe)</span>
            <p className="text-[11px] text-slate-400 mt-0.5">© 2026 万物阁 · AI 角色陪伴与第二人生宇宙</p>
          </div>
        </div>

        {/* Links */}
        <div className="flex flex-wrap items-center justify-center gap-6">
          <button onClick={() => navigate('/privacy')} className="hover:text-sky-600 dark:hover:text-sky-400 transition flex items-center gap-1">
            <Shield className="w-3.5 h-3.5" />
            <span>隐私政策</span>
          </button>
          <button onClick={() => navigate('/terms')} className="hover:text-sky-600 dark:hover:text-sky-400 transition flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" />
            <span>服务条款</span>
          </button>
          <button onClick={() => navigate('/feedback')} className="hover:text-sky-600 dark:hover:text-sky-400 transition flex items-center gap-1">
            <MessageSquare className="w-3.5 h-3.5 text-sky-500" />
            <span>意见反馈通道</span>
          </button>
        </div>

        {/* Back to Top */}
        <button
          onClick={scrollToTop}
          className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl transition flex items-center gap-1 text-xs font-bold shadow-sm"
        >
          <ArrowUp className="w-3.5 h-3.5 text-sky-500" />
          <span>返回顶部</span>
        </button>
      </div>
    </footer>
  );
};
