// client/src/components/portal/PortalNavbar.tsx

import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Sparkles, MessageSquare, Mail, Settings, LogIn } from 'lucide-react';
import type { User } from '../../services/api';
import { useI18n } from '../../i18n/I18nContext';
import { PWAInstallButton } from '../common/PWAStatusPrompt';

interface PortalNavbarProps {
  userInfo: User | null;
  unreadCount?: number;
  onOpenAdmin: () => void;
  onOpenMailbox?: () => void;
  version?: string;
}

export const PortalNavbar: React.FC<PortalNavbarProps> = ({
  userInfo,
  unreadCount = 0,
  onOpenAdmin,
  onOpenMailbox,
  version,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const normalizedRole = String(userInfo?.role || '').toLowerCase();
  const isAdmin =
    normalizedRole === 'owner' ||
    normalizedRole === 'super_admin' ||
    normalizedRole === 'superadmin' ||
    normalizedRole === 'admin';

  const getRedirectParam = () => {
    return encodeURIComponent(location.pathname + location.search);
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="fixed top-3.5 left-0 right-0 z-50 px-4 max-w-6xl mx-auto pointer-events-none">
      <div className="pointer-events-auto bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4 sm:gap-8 transition-colors duration-200">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 cursor-pointer group shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-xl"
        >
          <div className="p-1.5 bg-sky-50 dark:bg-slate-800 rounded-xl border border-sky-200/70 dark:border-slate-700 transition-transform duration-200 group-hover:scale-105">
            <img src="/icons/favicon.svg" alt={t('common.appName')} className="w-6 h-6" />
          </div>
          <span className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight whitespace-nowrap shrink-0">
            {t('common.appName')}
          </span>
          {version && (
            <span className="hidden sm:inline-block font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-400 tabular-nums whitespace-nowrap shrink-0 opacity-85">
              {version}
            </span>
          )}
        </button>

        {/* Zone 2: Center Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => scrollToSection('gameplay')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer"
          >
            双模式玩法
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('characters')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer"
          >
            特色角色
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('showcase')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer"
          >
            界面预览
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('download')}
            className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer"
          >
            多端下载
          </button>
        </nav>

        {/* Zone 3: Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              title="进入管理后台"
            >
              <Settings className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="hidden sm:inline">管理后台</span>
            </button>
          )}

          {userInfo ? (
            <div className="flex items-center gap-2">
              {onOpenMailbox && (
                <button
                  type="button"
                  onClick={onOpenMailbox}
                  className="relative min-h-[38px] min-w-[38px] p-2 text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors flex items-center justify-center shrink-0"
                  title={t('nav.mailbox')}
                >
                  <Mail className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('/chat')}
                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {userInfo.avatar ? (
                  <img
                    src={userInfo.avatar}
                    alt="Avatar"
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 rounded-full object-cover border border-white/50 shrink-0"
                  />
                ) : (
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{t('portal.enterChat')}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(`/login?redirect=${getRedirectParam()}`)}
                className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{t('portal.login')}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/chat')}
                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{t('portal.tryNow')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
