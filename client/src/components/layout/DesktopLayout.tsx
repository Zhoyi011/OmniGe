// client/src/components/layout/DesktopLayout.tsx
import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { authApi, type User, type Persona } from '../../services/api';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import AvatarFrame from '../common/AvatarFrame';
import toast from 'react-hot-toast';
import { ConnectionStatus } from '../common/ConnectionStatus';
import { useAFK } from '../../contexts/afkContextShared';
import { useFriend } from '../../contexts/friendContextShared';
import { useAppData } from '../../contexts/appDataContextShared';
import { useLogout } from '../../contexts/logoutContextShared';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  LazyAddFriendModal,
  LazyFriendList,
  LazyFriendRequests,
  LazyPrivateChat,
  LazyMailboxModal,
  LazyQRCodeGeneratorModal,
  LazyQRCodeScannerModal,
  prefetchRoute,
  qrScannerModule,
  qrGeneratorModule,
} from '../../routes/lazyPages';
import {
  Users,
  UserPlus,
  Mail,
  Disc3,
  LogOut,
  Settings,
  User as UserIcon,
  BookOpen,
  Lock,
  Mic,
  MessageSquare,
  Sparkles,
  QrCode,
  Share2,
  ExternalLink,
  History,
} from 'lucide-react';
import { MOXIANGGE_META, MOXIANGGE_URL, openMoXiangGe } from '../../constants/externalLinks';
import { DiscordCommunityLink } from '../common/DiscordCommunityLink';

interface Props {
  children: React.ReactNode;
}

interface NavItem {
  name: string;
  path: string;
  icon: React.ReactNode;
  badge?: number;
  external?: boolean;
  badgeText?: string;
}

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const frameObj = url as { image?: unknown; name?: unknown };
    urlStr =
      typeof frameObj.image === 'string'
        ? frameObj.image
        : typeof frameObj.name === 'string'
        ? frameObj.name
        : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const sidebarVariants: Variants = {
  expanded: { width: 224, transition: { type: 'spring', damping: 24, stiffness: 300 } },
  collapsed: { width: 72, transition: { type: 'spring', damping: 24, stiffness: 300 } },
};

const tooltipVariants: Variants = {
  hidden: { opacity: 0, x: -5, scale: 0.94 },
  visible: { opacity: 1, x: 0, scale: 1, transition: { duration: 0.14 } },
};

const DesktopLayoutContent: React.FC<Props> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { enterAFKManually } = useAFK();
  const { unreadCount: friendUnreadCount, totalDmUnread } = useFriend();
  const { logoutWithTransition } = useLogout();
  const {
    unreadTotal,
    unreadNotificationCount,
    currentPersona,
    switchPersona,
    personas: personasList,
    userInfo,
  } = useAppData();
  const mailboxBadgeCount =
    Math.max(0, friendUnreadCount) +
    Math.max(0, unreadNotificationCount) +
    Math.max(0, totalDmUnread);
  const mailboxBadgeLabel = mailboxBadgeCount > 99 ? '99+' : mailboxBadgeCount > 0 ? String(mailboxBadgeCount) : '';
  const { t } = useI18n();

  const [fallbackUserData, setFallbackUserData] = useState<User | null>(null);
  const userData = userInfo || fallbackUserData;
  const [collapsed, setCollapsed] = useState(false);
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);

  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showFriendList, setShowFriendList] = useState(false);
  const [showFriendRequests, setShowFriendRequests] = useState(false);
  const [showMailboxModal, setShowMailboxModal] = useState(false);
  const [selectedPrivateChat, setSelectedPrivateChat] = useState<{
    id: string;
    name: string;
    avatar?: string;
    number?: number;
  } | null>(null);

  const [showQRScanner, setShowQRScanner] = useState(false);
  const [showQRGenerator, setShowQRGenerator] = useState(false);

  const personaMenuRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const pageTitle = useMemo(() => {
    const path = location.pathname;
    if (path === '/chat' || path.startsWith('/chat/') || path.startsWith('/private-chat/')) return t('nav.chatTitle');
    if (path === '/feed') return t('nav.feedTitle');
    if (path === '/home') return t('nav.homeTitle');
    if (path === '/persona') return t('nav.personaTitle');
    if (path === '/shop') return t('nav.shopTitle');
    if (path === '/inventory') return t('nav.inventoryTitle');
    if (path === '/search') return t('nav.searchTitle');
    if (path === '/settings') return t('nav.settingsTitle');
    if (path === '/changelog') return t('nav.changelogTitle');
    if (path === '/voice-rooms') return t('nav.voiceRoomsTitle');
    if (path.startsWith('/voice-room/')) return t('nav.voiceRoomActiveTitle');
    if (path === '/music-pavilion' || path.startsWith('/music-pavilion/')) return t('nav.musicPavilionTitle');
    return t('common.appName');
  }, [location.pathname, t]);

  const pageDescription = useMemo(() => {
    const path = location.pathname;
    if (path === '/chat' || path.startsWith('/chat/') || path.startsWith('/private-chat/')) return t('nav.chatDesc');
    if (path === '/feed') return t('nav.feedDesc');
    if (path === '/home') return t('nav.homeDesc');
    if (path === '/persona') return t('nav.personaDesc');
    if (path === '/shop') return t('nav.shopDesc');
    if (path === '/search') return t('nav.searchDesc');
    if (path === '/voice-rooms') return t('nav.voiceRoomsDesc');
    if (path.startsWith('/voice-room/')) return t('nav.voiceRoomActiveDesc');
    if (path === '/music-pavilion' || path.startsWith('/music-pavilion/')) return t('nav.musicPavilionDesc');
    return t('nav.defaultDesc');
  }, [location.pathname, t]);

  const isChatRoute =
    location.pathname === '/chat' ||
    location.pathname.startsWith('/chat/') ||
    location.pathname.startsWith('/private-chat/');

  const pageIcon = useMemo(() => {
    const path = location.pathname;
    if (path === '/chat' || path.startsWith('/chat/')) return '💬';
    if (path === '/feed') return '📰';
    if (path === '/home') return '🏠';
    if (path === '/persona') return '🎭';
    if (path === '/shop') return '🛒';
    if (path === '/inventory') return '🎒';
    if (path === '/search') return '🔍';
    if (path === '/settings') return '⚙️';
    if (path === '/changelog') return '📋';
    if (path === '/voice-rooms' || path.startsWith('/voice-room/')) return '🎙️';
    return '✨';
  }, [location.pathname]);

  const navItems: NavItem[] = useMemo(
    () => [
      {
        name: t('nav.chat'),
        path: '/chat',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.6}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
        ),
        badge: unreadTotal + totalDmUnread,
      },
      {
        name: t('nav.feed'),
        path: '/feed',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.6}
              d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z"
            />
          </svg>
        ),
      },
      {
        name: t('nav.home'),
        path: '/home',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.6}
              d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
            />
          </svg>
        ),
      },
      {
        name: t('nav.persona'),
        path: '/persona',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.6}
              d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
            />
          </svg>
        ),
      },
      {
        name: t('nav.shop'),
        path: '/shop',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.6}
              d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-1.5 6M17 13l1.5 6M9 21a1 1 0 100-2 1 1 0 000 2zm8 0a1 1 0 100-2 1 1 0 000 2z"
            />
          </svg>
        ),
      },
      {
        name: t('nav.moxiangge'),
        path: MOXIANGGE_URL,
        icon: <BookOpen className="w-5 h-5" />,
        external: true,
        badgeText: MOXIANGGE_META.shortBadge,
      },
      {
        name: t('nav.voiceRooms'),
        path: '/voice-rooms',
        icon: <Mic className="w-5 h-5" />,
      },
      {
        name: t('nav.musicPavilion'),
        path: '/music-pavilion',
        icon: <Disc3 className="w-5 h-5" />,
      },
      {
        name: t('nav.search'),
        path: '/search',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.6}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
        ),
      },
    ],
    [unreadTotal, totalDmUnread, t]
  );

  useEffect(() => {
    if (userInfo) return undefined;
    let active = true;
    const loadUserData = async () => {
      try {
        const data = await authApi.getCurrentUser();
        if (active) setFallbackUserData(data);
      } catch {
        // ignore unauth fallback
      }
    };
    void loadUserData();
    return () => {
      active = false;
    };
  }, [userInfo]);

  const handleSwitchPersona = useCallback(
    async (persona: Persona) => {
      const success = await switchPersona(persona);
      if (success) {
        toast.success(`已切换至 ${persona.displayName || persona.name}`);
        setShowPersonaMenu(false);
      } else {
        toast.error('切换失败');
      }
    },
    [switchPersona]
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (personaMenuRef.current && !personaMenuRef.current.contains(e.target as Node)) {
        setShowPersonaMenu(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutWithTransition();
  }, [logoutWithTransition]);

  const isActive = useCallback(
    (path: string) => {
      if (path === '/chat') return location.pathname === '/chat' || location.pathname.startsWith('/chat/');
      return location.pathname === path;
    },
    [location.pathname]
  );

  const frameName = getFrameNameFromUrl(
    currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame
  );

  const expPercentage = useMemo(() => {
    const exp = currentPersona?.exp || 0;
    const level = currentPersona?.level || 1;
    const expNeeded = 50 + (level - 1) * 25;
    return Math.min((exp / expNeeded) * 100, 100);
  }, [currentPersona?.exp, currentPersona?.level]);

  const expText = useMemo(() => {
    const exp = currentPersona?.exp || 0;
    const level = currentPersona?.level || 1;
    const expNeeded = 50 + (level - 1) * 25;
    return `${exp} / ${expNeeded}`;
  }, [currentPersona?.exp, currentPersona?.level]);

  const handleReplayGuide = () => {
    window.dispatchEvent(new CustomEvent('omnige:replay-tour'));
    if (location.pathname !== '/chat') {
      navigate('/chat');
    }
  };

  return (
    <div className="flex h-[var(--app-height,100dvh)] w-full overflow-hidden bg-gradient-to-br from-slate-50 via-sky-50/50 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      {/* 左侧弹性导航栏 */}
      <motion.aside
        variants={sidebarVariants}
        animate={collapsed ? 'collapsed' : 'expanded'}
        className="relative shrink-0 h-full bg-white/85 dark:bg-slate-900/90 backdrop-blur-xl border-r border-sky-100/90 dark:border-slate-800 flex flex-col z-20 shadow-lg shadow-sky-900/5"
      >
        {/* 折叠开关 */}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="absolute -right-3 top-20 w-6 h-6 bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 rounded-full flex items-center justify-center shadow-md hover:border-sky-400 transition z-30"
          aria-label={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
        >
          <motion.svg
            className="w-3 h-3 text-slate-500 dark:text-slate-300"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            animate={{ rotate: collapsed ? 0 : 180 }}
            transition={{ duration: 0.25 }}
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </motion.svg>
        </button>

        {/* Logo 头部 */}
        <div
          className={`shrink-0 h-14 flex items-center ${
            collapsed ? 'justify-center px-2' : 'px-4'
          } border-b border-sky-100/80 dark:border-slate-800`}
        >
          <button
            type="button"
            className="flex items-center gap-2.5 text-left"
            onClick={() => navigate('/chat')}
          >
            <img src="/icons/favicon.png" alt={t('common.appName')} className="w-8 h-8 shrink-0 drop-shadow-sm" />
            {!collapsed && (
              <div className="min-w-0">
                <span className="block text-lg font-bold bg-gradient-to-r from-sky-600 to-cyan-600 dark:from-sky-400 dark:to-cyan-400 bg-clip-text text-transparent whitespace-nowrap">
                  {t('common.appName')}
                </span>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                  {t('common.appSubtitle')}
                </p>
              </div>
            )}
          </button>
        </div>

        {/* 主导航列表 */}
        <nav className="tour-desktop-sidebar flex-1 min-h-0 py-4 px-3 flex flex-col gap-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {navItems.map((item) => {
            const active = !item.external && isActive(item.path);
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => (item.external ? openMoXiangGe() : navigate(item.path))}
                onMouseEnter={() => {
                  setHoveredItem(item.name);
                  if (!item.external) prefetchRoute(item.path);
                }}
                onFocus={() => {
                  if (!item.external) prefetchRoute(item.path);
                }}
                onTouchStart={() => {
                  if (!item.external) prefetchRoute(item.path);
                }}
                onMouseLeave={() => setHoveredItem(null)}
                title={item.external ? `${item.name} · ${MOXIANGGE_META.badge}` : item.name}
                className={`w-full shrink-0 flex items-center ${
                  collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
                } py-2.5 rounded-xl transition-all duration-200 relative group ${
                  active
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-500/20 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-50/80 dark:hover:bg-slate-800/80'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative flex items-center justify-center shrink-0">
                    {item.icon}
                    {item.badge !== undefined && item.badge > 0 && !active && (
                      <span className="absolute -top-1.5 -right-2 min-w-[17px] h-[17px] bg-rose-500 text-white text-[10px] rounded-full flex items-center justify-center px-1 font-bold">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </div>
                  {!collapsed && (
                    <span className="text-sm font-medium truncate whitespace-nowrap">{item.name}</span>
                  )}
                </div>

                {!collapsed && item.external && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                    {item.badgeText && <span>{item.badgeText}</span>}
                    <ExternalLink className="w-3 h-3" />
                  </span>
                )}

                {collapsed && hoveredItem === item.name && (
                  <motion.div
                    variants={tooltipVariants}
                    initial="hidden"
                    animate="visible"
                    className="absolute left-full ml-3 px-3 py-1.5 bg-slate-900 text-white text-xs rounded-lg shadow-xl border border-slate-700 whitespace-nowrap z-[999]"
                  >
                    {item.external ? `${item.name} · ${MOXIANGGE_META.badge} ↗` : item.name}
                  </motion.div>
                )}
              </button>
            );
          })}
        </nav>

        {/* 底部交互与个人区 */}
        <div className="shrink-0 border-t border-sky-100/80 dark:border-slate-800 p-3 flex flex-col gap-2">
          {/* 好友操作组 */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFriendList(true)}
              className="relative flex-1 min-h-[38px] flex items-center justify-center gap-1.5 px-2 rounded-xl bg-sky-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-100 dark:hover:bg-slate-700 transition text-xs font-medium whitespace-nowrap"
              title={t('nav.friendsList')}
            >
              <Users className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
              {!collapsed && <span>{t('nav.friends')}</span>}
              {friendUnreadCount + totalDmUnread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 bg-rose-500 text-white text-[9px] rounded-full flex items-center justify-center font-bold">
                  {friendUnreadCount + totalDmUnread > 9 ? '9+' : friendUnreadCount + totalDmUnread}
                </span>
              )}
            </button>

            {!collapsed && (
              <button
                type="button"
                onClick={() => setShowAddFriendModal(true)}
                className="flex-1 min-h-[38px] flex items-center justify-center gap-1.5 px-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white hover:brightness-105 transition text-xs font-semibold whitespace-nowrap shadow-sm"
                title={t('nav.addFriendTitle')}
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>{t('nav.addFriend')}</span>
              </button>
            )}
          </div>

          {/* 收件箱与新手导览 */}
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setShowMailboxModal(true)}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-sky-50 dark:hover:bg-slate-800 transition ${
                collapsed ? 'justify-center' : ''
              }`}
              title={t('nav.mailbox')}
            >
              <div className="relative shrink-0">
                <Mail className="w-4 h-4 text-sky-500" />
                {mailboxBadgeCount > 0 && (
                  <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </div>
              {!collapsed && (
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300 flex-1 text-left truncate">
                  {t('nav.mailbox')}
                </span>
              )}
              {!collapsed && mailboxBadgeLabel && (
                <span className="text-[11px] font-semibold tabular-nums text-rose-500 shrink-0">
                  {mailboxBadgeLabel}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleReplayGuide}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800 transition ${
                collapsed ? 'justify-center' : ''
              }`}
              title={t('nav.guideFull')}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="text-xs font-medium truncate">{t('nav.guide')}</span>}
            </button>
          </div>

          {/* 当前激活角色卡片 */}
          <div className="tour-desktop-user-card relative" ref={personaMenuRef}>
            <button
              type="button"
              onClick={() => setShowPersonaMenu(!showPersonaMenu)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-sky-50/70 dark:bg-slate-800/70 hover:bg-sky-100/70 dark:hover:bg-slate-800 border border-sky-100 dark:border-slate-700/70 transition ${
                collapsed ? 'justify-center' : ''
              }`}
            >
              <div className="relative shrink-0">
                <AvatarFrame
                  avatarUrl={currentPersona?.avatar || ''}
                  frameName={frameName}
                  size="sm"
                  className="sidebar"
                />
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
              </div>
              {!collapsed && (
                <div className="flex-1 text-left min-w-0">
                  <div className="flex items-center justify-between gap-1.5">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {currentPersona?.displayName || currentPersona?.name || t('nav.selectPersona')}
                    </p>
                    <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                      Lv.{currentPersona?.level || 1}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-500 transition-all duration-300"
                        style={{ width: `${expPercentage}%` }}
                      />
                    </div>
                    <span className="text-[9px] text-slate-400 font-mono shrink-0">{expText}</span>
                  </div>
                </div>
              )}
            </button>

            <AnimatePresence>
              {showPersonaMenu && (
                <div className="absolute bottom-full left-0 mb-2 z-[9999]">
                  <PersonaSwitchPanel
                    personas={personasList}
                    currentPersona={currentPersona}
                    onSelect={handleSwitchPersona}
                    onClose={() => setShowPersonaMenu(false)}
                    position="top"
                    align="left"
                  />
                </div>
              )}
            </AnimatePresence>
          </div>

          {/* 账号设置菜单 */}
          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setShowUserMenu(!showUserMenu)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-sky-50 dark:hover:bg-slate-800 transition ${
                collapsed ? 'justify-center' : ''
              }`}
            >
              <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 shrink-0">
                <UserIcon className="w-3.5 h-3.5" />
              </div>
              {!collapsed && (
                <div className="flex-1 text-left min-w-0">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                    {t('nav.settingsTitle')}
                  </p>
                </div>
              )}
            </button>

            <AnimatePresence>
              {showUserMenu && !collapsed && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="absolute bottom-full left-0 mb-2 w-56 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-sky-100 dark:border-slate-800 py-1.5 z-[9999]"
                >
                  {currentPersona && (
                    <button
                      type="button"
                      onClick={() => {
                        navigate(`/persona/${currentPersona._id}`);
                        setShowUserMenu(false);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                    >
                      <UserIcon className="w-4 h-4 text-sky-500" />
                      <span>{t('nav.personaHomeSettings')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      navigate('/settings');
                      setShowUserMenu(false);
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Settings className="w-4 h-4 text-slate-400" />
                    <span>{t('nav.accountSettings')}</span>
                  </button>

                  {(userData?.role === 'admin' ||
                    userData?.role === 'super_admin' ||
                    userData?.role === 'owner') && (
                    <button
                      type="button"
                      onClick={() => {
                        navigate('/admin/dashboard');
                        setShowUserMenu(false);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-2.5"
                    >
                      <Lock className="w-4 h-4" />
                      <span>{t('nav.adminPanel')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      navigate('/feedback');
                      setShowUserMenu(false);
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <MessageSquare className="w-4 h-4 text-cyan-500" />
                    <span>{t('nav.feedback')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigate('/changelog');
                      setShowUserMenu(false);
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <History className="w-4 h-4 text-sky-500" />
                    <span>{t('nav.changelogTitle')}</span>
                  </button>

                  <DiscordCommunityLink
                    variant="menu-item"
                    onNavigate={() => setShowUserMenu(false)}
                  />

                  <div className="border-t border-slate-100 dark:border-slate-800 my-1" />

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full px-4 py-2.5 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t('nav.logout')}</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.aside>

      {/* 右侧弹性主内容区 */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        <header
          className={`shrink-0 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-sky-100/80 dark:border-slate-800 flex items-center justify-between gap-2 xl:gap-4 z-10 ${
            isChatRoute ? 'px-3.5 xl:px-5 py-1.5' : 'px-4 xl:px-6 py-2.5'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`rounded-xl bg-gradient-to-br from-sky-100 to-cyan-100 dark:from-sky-900/40 dark:to-cyan-900/40 flex items-center justify-center shrink-0 ${
                isChatRoute ? 'w-7 h-7 text-sm' : 'w-9 h-9 text-lg'
              }`}
            >
              {pageIcon}
            </div>
            <div className="min-w-0">
              <h1
                className={`font-bold text-slate-800 dark:text-slate-100 truncate ${
                  isChatRoute ? 'text-sm' : 'text-base'
                }`}
              >
                {pageTitle}
              </h1>
              {!isChatRoute && (
                <p className="text-xs text-slate-400 dark:text-slate-500 truncate">{pageDescription}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openMoXiangGe()}
              className={`flex items-center gap-1.5 px-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/30 border border-amber-200/60 dark:border-amber-700/40 text-xs font-medium whitespace-nowrap transition ${
                isChatRoute ? 'py-1' : 'py-1.5'
              }`}
              title={t('nav.moxianggeTitle')}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span className="hidden lg:inline">{t('nav.moxiangge')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/voice-rooms')}
              onMouseEnter={() => prefetchRoute('/voice-rooms')}
              onFocus={() => prefetchRoute('/voice-rooms')}
              className={`flex items-center gap-1.5 px-2.5 rounded-xl text-xs font-medium whitespace-nowrap transition ${
                isChatRoute ? 'py-1' : 'py-1.5'
              } ${
                location.pathname === '/voice-rooms' || location.pathname.startsWith('/voice-room/')
                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                  : 'bg-sky-50 dark:bg-slate-800 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-slate-700'
              }`}
              title={t('nav.voiceRoomsTitle')}
            >
              <Mic className="w-4 h-4 shrink-0" />
              <span className="hidden lg:inline">{t('nav.voiceRooms')}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/music-pavilion')}
              onMouseEnter={() => prefetchRoute('/music-pavilion')}
              onFocus={() => prefetchRoute('/music-pavilion')}
              className={`flex items-center gap-1.5 px-2.5 rounded-xl text-xs font-medium whitespace-nowrap transition ${
                isChatRoute ? 'py-1' : 'py-1.5'
              } ${
                location.pathname === '/music-pavilion' || location.pathname.startsWith('/music-pavilion/')
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-indigo-50 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-slate-700'
              }`}
              title={t('nav.musicPavilionTitle')}
            >
              <Disc3 className="w-4 h-4 shrink-0" />
              <span className="hidden lg:inline">{t('nav.musicPavilion')}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQRScanner(true)}
              onMouseEnter={() => void qrScannerModule.preload()}
              onFocus={() => void qrScannerModule.preload()}
              className={`tour-qr-scanner flex items-center gap-1.5 px-2.5 rounded-xl bg-sky-50 dark:bg-slate-800 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-100 dark:border-slate-700 text-xs font-medium whitespace-nowrap transition ${
                isChatRoute ? 'py-1' : 'py-1.5'
              }`}
              title={t('nav.qrScanTitle')}
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">{t('nav.qrScan')}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQRGenerator(true)}
              onMouseEnter={() => void qrGeneratorModule.preload()}
              onFocus={() => void qrGeneratorModule.preload()}
              className={`rounded-xl bg-sky-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-sky-100 dark:hover:bg-slate-700 transition ${
                isChatRoute ? 'p-1.5' : 'p-2'
              }`}
              title={t('nav.qrShare')}
            >
              <Share2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={enterAFKManually}
              className={`rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition ${
                isChatRoute ? 'p-1.5' : 'p-2'
              }`}
              title={t('nav.privacyModeTitle')}
            >
              <Lock className="w-4 h-4" />
            </button>

            <ConnectionStatus showText={true} />
          </div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
      </main>

      {/* 按需懒加载弹窗（未打开时不拉取 html5-qrcode / qrcode.react 等重型分包） */}
      {showAddFriendModal && (
        <Suspense fallback={null}>
          <LazyAddFriendModal
            isOpen={showAddFriendModal}
            onClose={() => setShowAddFriendModal(false)}
            availablePersonas={personasList}
          />
        </Suspense>
      )}

      <AnimatePresence>
        {showFriendList && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowFriendList(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md sm:max-w-lg h-[min(580px,86dvh)] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
            >
              <Suspense fallback={null}>
                <LazyFriendList
                  onSelectFriend={(id) => {
                    setShowFriendList(false);
                    navigate(`/private-chat/${id}`);
                  }}
                  onClose={() => setShowFriendList(false)}
                />
              </Suspense>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showFriendRequests && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowFriendRequests(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md sm:max-w-lg h-[min(560px,86dvh)] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
            >
              <Suspense fallback={null}>
                <LazyFriendRequests
                  onClose={() => setShowFriendRequests(false)}
                  onAccept={(pid) => {
                    setShowFriendRequests(false);
                    if (pid) navigate(`/private-chat/${pid}`);
                  }}
                  onMessage={(pid) => {
                    setShowFriendRequests(false);
                    if (pid) navigate(`/private-chat/${pid}`);
                  }}
                />
              </Suspense>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {selectedPrivateChat && (
        <Suspense fallback={null}>
          <LazyPrivateChat
            isOpen={!!selectedPrivateChat}
            onClose={() => setSelectedPrivateChat(null)}
            targetPersonaId={selectedPrivateChat.id}
            targetPersonaName={selectedPrivateChat.name}
            targetPersonaAvatar={selectedPrivateChat.avatar}
            targetPersonaNumber={selectedPrivateChat.number}
          />
        </Suspense>
      )}

      {showMailboxModal && (
        <Suspense fallback={null}>
          <LazyMailboxModal isOpen={showMailboxModal} onClose={() => setShowMailboxModal(false)} />
        </Suspense>
      )}

      {showQRScanner && (
        <Suspense fallback={null}>
          <LazyQRCodeScannerModal
            isOpen={showQRScanner}
            onClose={() => setShowQRScanner(false)}
            currentUser={userData}
            onScanSuccess={(result) => {
              if (result.redirectUrl) {
                navigate(result.redirectUrl);
              }
            }}
            onRequireAuth={() => {
              const redirectParam = encodeURIComponent(location.pathname + location.search);
              navigate(`/login?redirect=${redirectParam}`);
            }}
          />
        </Suspense>
      )}

      {showQRGenerator && (
        <Suspense fallback={null}>
          <LazyQRCodeGeneratorModal
            isOpen={showQRGenerator}
            onClose={() => setShowQRGenerator(false)}
            defaultType="APP_SHARE"
          />
        </Suspense>
      )}
    </div>
  );
};

const DesktopLayout: React.FC<Props> = ({ children }) => {
  return <DesktopLayoutContent>{children}</DesktopLayoutContent>;
};

export default DesktopLayout;
