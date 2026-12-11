// client/src/components/portal/PortalNavbar.tsx

import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Sparkles, MessageSquare, Mail, Settings, LogIn } from 'lucide-react';
import type { User } from '../../services/api';
import { useI18n } from '../../i18n/I18nContext';
import { PWAInstallButton } from '../common/PWAStatusPrompt';
import { getCurrentAppVersion } from '../../services/appUpdateService';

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
  version = `v${getCurrentAppVersion()}`
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const isAdmin = userInfo?.role === 'admin' || userInfo?.username === 'admin' || localStorage.getItem('omnige_admin_passcode_token') !== null;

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
    <header className="fixed top-4 left-0 right-0 z-50 px-4 max-w-6xl mx-auto pointer-events-none">
      <div className="pointer-events-auto bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-2xl shadow-xl shadow-sky-500/5 px-4 py-2.5 flex items-center justify-between transition-all duration-300">
        {/* Brand Logo & Version Badge */}
        <div 
          onClick={() => navigate('/')} 
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="relative p-1.5 bg-gradient-to-br from-sky-100 to-indigo-100 dark:from-slate-800 dark:to-indigo-950 rounded-xl border border-sky-200/80 dark:border-slate-700 shadow-sm group-hover:scale-105 transition-transform">
            <img src="/favicon.svg" alt={t('common.appName')} className="w-7 h-7 drop-shadow-sm" />
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="text-lg font-extrabold bg-gradient-to-r from-sky-600 via-indigo-600 to-purple-600 dark:from-sky-400 dark:to-purple-400 bg-clip-text text-transparent tracking-tight">
                {t('common.appName')}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200/60 dark:border-sky-800">
                {version}
              </span>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium hidden sm:inline">
              OmniGe Character Portal
            </span>
          </div>
        </div>

        {/* Center Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <button 
            onClick={() => scrollToSection('features')} 
            className="hover:text-sky-600 dark:hover:text-sky-400 transition"
          >
            {t('portal.features')}
          </button>
          <button 
            onClick={() => scrollToSection('showcase')} 
            className="hover:text-sky-600 dark:hover:text-sky-400 transition"
          >
            {t('portal.showcase')}
          </button>
          <button 
            onClick={() => scrollToSection('timeline')} 
            className="hover:text-sky-600 dark:hover:text-sky-400 transition"
          >
            {t('portal.timeline')}
          </button>
          <button 
            onClick={() => scrollToSection('download')} 
            className="hover:text-sky-600 dark:hover:text-sky-400 transition"
          >
            {t('portal.download')}
          </button>
          <button 
            onClick={() => scrollToSection('team')} 
            className="hover:text-sky-600 dark:hover:text-sky-400 transition"
          >
            {t('portal.team')}
          </button>
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>
          {/* Admin Toggle Button (if Admin) */}
          {isAdmin && (
            <button
              onClick={onOpenAdmin}
              className="px-2.5 py-1.5 text-xs font-bold bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 rounded-xl transition flex items-center gap-1 shadow-sm"
              title={t('portal.adminConfig')}
            >
              <Settings className="w-3.5 h-3.5 animate-spin-slow" />
              <span className="hidden sm:inline">⚙️ {t('portal.adminConfig')}</span>
            </button>
          )}

          {userInfo ? (
            <div className="flex items-center gap-2">
              {/* Mailbox Icon */}
              {onOpenMailbox && (
                <button
                  onClick={onOpenMailbox}
                  className="relative p-2 text-slate-600 dark:text-slate-300 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-slate-800 rounded-xl transition"
                  title={t('nav.mailbox')}
                >
                  <Mail className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white" />
                  )}
                </button>
              )}

              {/* Enter Chat CTA */}
              <button
                onClick={() => navigate('/chat')}
                className="px-3.5 py-1.5 text-xs font-bold bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-95 transition flex items-center gap-1.5"
              >
                {userInfo.avatar ? (
                  <img src={userInfo.avatar} alt="Avatar" className="w-4 h-4 rounded-full object-cover border border-white/50" />
                ) : (
                  <MessageSquare className="w-3.5 h-3.5" />
                )}
                <span>{t('portal.enterChat')}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => navigate(`/login?redirect=${getRedirectParam()}`)}
                className="px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition flex items-center gap-1"
              >
                <LogIn className="w-3.5 h-3.5 text-sky-500" />
                <span>{t('portal.login')}</span>
              </button>
              <button
                onClick={() => navigate('/chat')}
                className="px-3.5 py-1.5 text-xs font-bold bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 text-white rounded-xl shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-95 transition flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-200" />
                <span>{t('portal.tryNow')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
