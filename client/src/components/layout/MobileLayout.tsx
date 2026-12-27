// client/src/components/layout/MobileLayout.tsx
import React, { useState, useEffect, useCallback, useRef, useMemo, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { authApi, type User, type Persona } from '../../services/api';
import { useAppData } from '../../contexts/appDataContextShared';
import { useLogout } from '../../contexts/logoutContextShared';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import AvatarFrame from '../common/AvatarFrame';
import toast from 'react-hot-toast';
import { useAFK } from '../../contexts/afkContextShared';
import { useFriend } from '../../contexts/friendContextShared';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  LazyAddFriendModal,
  LazyFriendList,
  LazyFriendRequests,
  LazyPrivateChat,
  LazyMailboxModal,
  LazyQRCodeScannerModal,
  LazyQRCodeGeneratorModal,
  prefetchRoute,
  qrScannerModule,
} from '../../routes/lazyPages';
import {
  Users,
  UserPlus,
  Mail,
  Disc3,
  Menu,
  Home,
  MessageCircle,
  Newspaper,
  Lock,
  Search,
  LogOut,
  Settings,
  User as UserIcon,
  ShoppingBag,
  ChevronRight,
  BookOpen,
  Sparkles,
  Mic,
  MessageSquare,
  ExternalLink,
  QrCode,
  Share2,
} from 'lucide-react';
import { MOXIANGGE_META, MOXIANGGE_URL, openMoXiangGe } from '../../constants/externalLinks';

interface Props {
  children: React.ReactNode;
  hideBottomNav?: boolean;
}

interface TabItem {
  id: 'chat' | 'feed' | 'home' | 'novel';
  name: string;
  path: string;
  icon: React.ReactNode;
  activeIcon?: React.ReactNode;
  external?: boolean;
}

interface MenuItemConfig {
  icon: React.ReactNode;
  label: string;
  action: string;
  color: string;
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

const overlayVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.2 } },
  exit: { opacity: 0, transition: { duration: 0.2 } },
};

const drawerVariants: Variants = {
  hidden: { x: '-100%' },
  visible: { x: 0, transition: { type: 'spring', damping: 25, stiffness: 220 } },
  exit: { x: '-100%', transition: { type: 'spring', damping: 25, stiffness: 220 } },
};

const MobileLayoutContent: React.FC<Props> = ({ children, hideBottomNav = false }) => {
  const [activeTab, setActiveTab] = useState<'chat' | 'feed' | 'home'>('chat');
  const {
    unreadTotal,
    unreadNotificationCount,
    currentPersona,
    switchPersona,
    personas: personasList,
    userInfo,
  } = useAppData();
  const [fallbackUserData, setFallbackUserData] = useState<User | null>(null);
  const userData = userInfo || fallbackUserData;
  const [showSwitchPanel, setShowSwitchPanel] = useState(false);
  const [showSideMenu, setShowSideMenu] = useState(false);
  const switchPanelRef = useRef<HTMLDivElement>(null);
  const sideMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { isKeyboardOpen } = useKeyboardHeight();
  const { enterAFKManually, requestIOSPlayback } = useAFK();
  const { unreadCount: friendUnreadCount, totalDmUnread } = useFriend();
  const mailboxBadgeCount = friendUnreadCount + unreadNotificationCount + totalDmUnread;
  const mailboxBadgeLabel = mailboxBadgeCount > 99 ? '99+' : mailboxBadgeCount > 0 ? String(mailboxBadgeCount) : '';
  const { logoutWithTransition } = useLogout();
  const { t } = useI18n();

  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showFriendList, setShowFriendList] = useState(false);
  const [showFriendRequests, setShowFriendRequests] = useState(false);
  const [showMailboxModal, setShowMailboxModal] = useState(false);
  const [showQRScanner, setShowQRScanner] = useState(false);
  const [showQRGenerator, setShowQRGenerator] = useState(false);
  const [selectedPrivateChat, setSelectedPrivateChat] = useState<{
    id: string;
    name: string;
    avatar?: string;
    number?: number;
  } | null>(null);

  const handleEnterAFK = useCallback(() => {
    enterAFKManually();
    if (/iPad|iPhone|iPod/.test(navigator.userAgent)) {
      setTimeout(() => {
        requestIOSPlayback?.();
      }, 500);
    }
  }, [enterAFKManually, requestIOSPlayback]);

  const tabs: TabItem[] = useMemo(
    () => [
      {
        id: 'chat',
        name: t('nav.chat'),
        path: '/chat',
        icon: <MessageCircle className="w-5 h-5" />,
        activeIcon: <MessageCircle className="w-5 h-5 fill-current" />,
      },
      {
        id: 'feed',
        name: t('nav.feed'),
        path: '/feed',
        icon: <Newspaper className="w-5 h-5" />,
        activeIcon: <Newspaper className="w-5 h-5 fill-current" />,
      },
      {
        id: 'home',
        name: t('nav.home'),
        path: '/home',
        icon: <Home className="w-5 h-5" />,
        activeIcon: <Home className="w-5 h-5 fill-current" />,
      },
      {
        id: 'novel',
        name: t('nav.moxiangge'),
        path: MOXIANGGE_URL,
        icon: <BookOpen className="w-5 h-5" />,
        external: true,
      },
    ],
    [t]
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
        setShowSwitchPanel(false);
      } else {
        toast.error('切换失败');
      }
    },
    [switchPersona]
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (switchPanelRef.current && !switchPanelRef.current.contains(e.target as Node)) {
        setShowSwitchPanel(false);
      }
      if (
        sideMenuRef.current &&
        !sideMenuRef.current.contains(e.target as Node) &&
        !(e.target as HTMLElement).closest('.menu-trigger')
      ) {
        setShowSideMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [prevPathname, setPrevPathname] = useState(location.pathname);
  if (location.pathname !== prevPathname) {
    setPrevPathname(location.pathname);
    const path = location.pathname;
    if (path === '/chat' || path.startsWith('/chat/')) {
      setActiveTab('chat');
    } else if (path === '/feed') {
      setActiveTab('feed');
    } else if (path === '/home') {
      setActiveTab('home');
    }
  }

  const handleTabChange = useCallback(
    (tab: TabItem) => {
      if (tab.external) {
        openMoXiangGe();
        return;
      }
      if (tab.id !== 'novel') {
        setActiveTab(tab.id);
      }
      navigate(tab.path);
    },
    [navigate]
  );

  const handleLogout = useCallback(async () => {
    await logoutWithTransition();
  }, [logoutWithTransition]);

  const frameName = getFrameNameFromUrl(
    currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame
  );
  const displayName = currentPersona?.displayName || currentPersona?.name || t('nav.noPersonaSelected');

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
    return `${exp}/${expNeeded}`;
  }, [currentPersona?.exp, currentPersona?.level]);

  const menuGroups = useMemo<{ title: string; items: MenuItemConfig[] }[]>(
    () => [
      {
        title: t('nav.groupRoleplay'),
        items: [
          {
            icon: <Settings className="w-4 h-4" />,
            label: t('nav.personaHomeSettings'),
            action: 'personaSettings',
            color: 'from-sky-500 to-cyan-500',
          },
          {
            icon: <UserIcon className="w-4 h-4" />,
            label: t('nav.personaTitle'),
            action: 'persona',
            color: 'from-cyan-500 to-teal-500',
          },
        ],
      },
      {
        title: t('nav.groupSocial'),
        items: [
          {
            icon: <Users className="w-4 h-4" />,
            label: t('nav.friendsList'),
            action: 'friends',
            color: 'from-emerald-500 to-teal-500',
            badge: totalDmUnread,
          },
          {
            icon: <UserPlus className="w-4 h-4" />,
            label: t('nav.addFriendTitle'),
            action: 'addFriend',
            color: 'from-sky-500 to-blue-500',
          },
          {
            icon: <Mail className="w-4 h-4" />,
            label: t('nav.mailbox'),
            action: 'mailbox',
            color: 'from-amber-500 to-orange-500',
            badge: friendUnreadCount + unreadNotificationCount + totalDmUnread,
          },
          {
            icon: <QrCode className="w-4 h-4" />,
            label: t('nav.qrScanTitle'),
            action: 'qrScan',
            color: 'from-sky-500 to-cyan-500',
          },
          {
            icon: <Share2 className="w-4 h-4" />,
            label: t('nav.qrShareShort'),
            action: 'qrShare',
            color: 'from-cyan-500 to-sky-500',
          },
        ],
      },
      {
        title: t('nav.groupWorld'),
        items: [
          {
            icon: <Mic className="w-4 h-4" />,
            label: t('nav.voiceRoomsTitle'),
            action: 'voiceRooms',
            color: 'from-violet-500 to-fuchsia-500',
          },
          {
            icon: <Disc3 className="w-4 h-4" />,
            label: t('nav.musicPavilionTitle'),
            action: 'musicPavilion',
            color: 'from-indigo-500 to-cyan-500',
          },
          {
            icon: <BookOpen className="w-4 h-4" />,
            label: t('nav.moxiangge'),
            action: 'novel',
            color: 'from-amber-500 to-orange-500',
            external: true,
            badgeText: MOXIANGGE_META.shortBadge,
          },
          {
            icon: <ShoppingBag className="w-4 h-4" />,
            label: t('nav.shopTitle'),
            action: 'shop',
            color: 'from-blue-500 to-cyan-500',
          },
        ],
      },
      {
        title: t('nav.groupSystem'),
        items: [
          {
            icon: <Search className="w-4 h-4" />,
            label: t('nav.search'),
            action: 'search',
            color: 'from-sky-500 to-cyan-500',
          },
          {
            icon: <Sparkles className="w-4 h-4" />,
            label: t('nav.guideFull'),
            action: 'replayTour',
            color: 'from-sky-500 to-cyan-500',
          },
          {
            icon: <Settings className="w-4 h-4" />,
            label: t('nav.settingsTitle'),
            action: 'settings',
            color: 'from-slate-500 to-slate-600',
          },
          {
            icon: <MessageSquare className="w-4 h-4" />,
            label: t('nav.feedback'),
            action: 'feedback',
            color: 'from-cyan-500 to-blue-500',
          },
          ...(userData?.role === 'admin' ||
          userData?.role === 'super_admin' ||
          userData?.role === 'owner'
            ? [
                {
                  icon: <Lock className="w-4 h-4" />,
                  label: t('nav.adminDashboard'),
                  action: 'adminDashboard',
                  color: 'from-amber-500 to-orange-500',
                },
              ]
            : []),
        ],
      },
    ],
    [friendUnreadCount, unreadNotificationCount, totalDmUnread, userData?.role, t]
  );

  const handleMenuAction = useCallback(
    (action: string) => {
      setShowSideMenu(false);
      switch (action) {
        case 'personaSettings':
          if (currentPersona) {
            navigate(`/persona/${currentPersona._id}`);
          } else {
            toast.error('您还没有选择角色');
          }
          break;
        case 'friends':
          setShowFriendList(true);
          break;
        case 'addFriend':
          setShowAddFriendModal(true);
          break;
        case 'requests':
        case 'mailbox':
          setShowMailboxModal(true);
          break;
        case 'qrScan':
          setShowQRScanner(true);
          break;
        case 'qrShare':
          setShowQRGenerator(true);
          break;
        case 'replayTour':
          window.dispatchEvent(new CustomEvent('omnige:replay-tour'));
          if (location.pathname !== '/chat') navigate('/chat');
          break;
        case 'search':
          navigate('/search');
          break;
        case 'persona':
          navigate('/persona');
          break;
        case 'novel':
          openMoXiangGe();
          break;
        case 'voiceRooms':
          navigate('/voice-rooms');
          break;
        case 'musicPavilion':
          navigate('/music-pavilion');
          break;
        case 'shop':
          navigate('/shop');
          break;
        case 'settings':
          navigate('/settings');
          break;
        case 'feedback':
          navigate('/feedback');
          break;
        case 'adminDashboard':
          navigate('/admin/dashboard');
          break;
      }
    },
    [navigate, currentPersona, location.pathname]
  );

  return (
    <div
      className="h-[var(--app-height,100dvh)] w-full flex flex-col overflow-hidden bg-gradient-to-br from-slate-50 via-sky-50/50 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {/* 顶部弹性导航栏 (紧凑单排，不遮挡内容) */}
      <header className="shrink-0 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-b border-sky-100/80 dark:border-slate-800 z-20 shadow-sm shadow-sky-900/5">
        <div className="flex items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 min-h-[48px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <img src="/icons/favicon.png" alt={t('common.appName')} className="w-6 h-6 shrink-0" />
            <h1 className="text-sm font-bold bg-gradient-to-r from-sky-600 to-cyan-600 dark:from-sky-400 dark:to-cyan-400 bg-clip-text text-transparent whitespace-nowrap truncate">
              {t('common.appName')}
            </h1>
            {currentPersona && !isKeyboardOpen && (
              <span className="hidden min-[420px]:inline text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[84px] sm:max-w-[140px]">
                · {displayName}
              </span>
            )}
          </div>

          {/* 右侧触摸控件组 (>=44px hitbox) */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowQRScanner(true)}
              onTouchStart={() => void qrScannerModule.preload()}
              onMouseEnter={() => void qrScannerModule.preload()}
              className="tour-qr-scanner min-w-[40px] min-h-[40px] flex items-center justify-center text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800 rounded-xl transition"
              title={t('nav.qrScanTitle')}
              aria-label={t('nav.qrScan')}
            >
              <QrCode className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleEnterAFK}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-sky-600 rounded-xl hover:bg-sky-50 dark:hover:bg-slate-800 transition"
              title={t('nav.privacyMode')}
              aria-label={t('nav.privacyMode')}
            >
              <Lock className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/voice-rooms')}
              onTouchStart={() => prefetchRoute('/voice-rooms')}
              onMouseEnter={() => prefetchRoute('/voice-rooms')}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition ${
                location.pathname === '/voice-rooms' || location.pathname.startsWith('/voice-room/')
                  ? 'text-violet-500 bg-violet-100 dark:bg-violet-900/30'
                  : 'text-slate-500 dark:text-slate-300 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-slate-800'
              }`}
              title={t('nav.voiceRoomsTitle')}
              aria-label={t('nav.voiceRoomsTitle')}
            >
              <Mic className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/music-pavilion')}
              onTouchStart={() => prefetchRoute('/music-pavilion')}
              onMouseEnter={() => prefetchRoute('/music-pavilion')}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition ${
                location.pathname === '/music-pavilion' || location.pathname.startsWith('/music-pavilion/')
                  ? 'text-indigo-500 bg-indigo-100 dark:bg-indigo-900/30'
                  : 'text-slate-500 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-800'
              }`}
              title={t('nav.musicPavilionTitle')}
              aria-label={t('nav.musicPavilionTitle')}
            >
              <Disc3 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowMailboxModal(true)}
              className="hidden min-[400px]:flex relative min-w-[40px] min-h-[40px] items-center justify-center text-slate-500 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 rounded-xl hover:bg-sky-50 dark:hover:bg-slate-800 transition cursor-pointer"
              title={mailboxBadgeLabel ? `${t('nav.mailbox')}（${mailboxBadgeLabel} 条未读）` : t('nav.mailbox')}
              aria-label={mailboxBadgeLabel ? `${t('nav.mailbox')}，${mailboxBadgeLabel} 条未读` : t('nav.mailbox')}
            >
              <Mail className="w-4 h-4" />
              {mailboxBadgeLabel && (
                <span
                  data-testid="mobile-mailbox-badge"
                  className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold leading-none tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-slate-900"
                >
                  {mailboxBadgeLabel}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowSideMenu(true)}
              className="menu-trigger tour-mobile-menu-btn min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-sky-600 rounded-xl hover:bg-sky-50 dark:hover:bg-slate-800 transition relative"
              title={t('nav.menu')}
              aria-label={t('nav.openMenu')}
            >
              <Menu className="w-4 h-4" />
              {mailboxBadgeCount > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 bg-rose-500 rounded-full" />
              )}
            </button>

            <div className="relative ml-0.5" ref={switchPanelRef}>
              <button
                type="button"
                onClick={() => setShowSwitchPanel(!showSwitchPanel)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center relative focus:outline-none"
                aria-label="切换角色"
              >
                <AvatarFrame
                  avatarUrl={currentPersona?.avatar || ''}
                  frameName={frameName}
                  size="sm"
                  className="mobile-header"
                />
                <span className="absolute bottom-1 right-1 w-2 h-2 bg-emerald-500 rounded-full ring-1 ring-white dark:ring-slate-900" />
              </button>

              <AnimatePresence>
                {showSwitchPanel && (
                  <div className="absolute top-full right-0 mt-2 z-[9999]">
                    <PersonaSwitchPanel
                      personas={personasList}
                      currentPersona={currentPersona}
                      onSelect={handleSwitchPersona}
                      onClose={() => setShowSwitchPanel(false)}
                      position="bottom"
                      align="right"
                    />
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>

      {/* 弹性主内容容器 */}
      <main
        className={`flex-1 min-h-0 flex flex-col overflow-x-hidden ${
          hideBottomNav ||
          location.pathname.startsWith('/chat/') ||
          location.pathname.startsWith('/private-chat/') ||
          location.pathname.startsWith('/voice-room/') ||
          location.pathname.startsWith('/music-pavilion/')
            ? 'overflow-hidden'
            : 'overflow-y-auto overscroll-y-contain'
        }`}
      >
        {children}
      </main>

      {/* 底部弹性导航栏（进入单聊/群聊会话或键盘弹出时隐藏，避免遮挡输入框与挤压聊天空间） */}
      {!isKeyboardOpen &&
        !hideBottomNav &&
        !location.pathname.startsWith('/chat/') &&
        !location.pathname.startsWith('/private-chat/') &&
        !location.pathname.startsWith('/voice-room/') &&
        !location.pathname.startsWith('/music-pavilion/') && (
        <nav
          className="shrink-0 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-t border-sky-100/80 dark:border-slate-800 z-20 tour-mobile-tabs shadow-lg shadow-sky-900/5"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="flex justify-around items-center h-14 px-2">
            {tabs.map((tab) => {
              const active = !tab.external && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab)}
                  onTouchStart={() => {
                    if (!tab.external) prefetchRoute(tab.path);
                  }}
                  onMouseEnter={() => {
                    if (!tab.external) prefetchRoute(tab.path);
                  }}
                  onFocus={() => {
                    if (!tab.external) prefetchRoute(tab.path);
                  }}
                  title={tab.external ? `${tab.name} · ${MOXIANGGE_META.badge}` : tab.name}
                  className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition ${
                    active
                      ? 'text-sky-600 dark:text-sky-400 font-semibold'
                      : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
                  }`}
                >
                  <div className="relative flex items-center justify-center">
                    {active ? tab.activeIcon || tab.icon : tab.icon}
                    {tab.external && (
                      <ExternalLink className="w-2.5 h-2.5 absolute -top-0.5 -right-2.5 text-amber-500" />
                    )}
                    {tab.id === 'chat' && unreadTotal + totalDmUnread > 0 && !active && (
                      <span className="absolute -top-1 -right-2.5 min-w-[16px] h-4 bg-rose-500 text-white text-[9px] rounded-full flex items-center justify-center px-1 font-bold">
                        {unreadTotal + totalDmUnread > 99 ? '99+' : unreadTotal + totalDmUnread}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] whitespace-nowrap">{tab.name}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* 左侧边抽屉 */}
      <AnimatePresence>
        {showSideMenu && (
          <>
            <motion.div
              variants={overlayVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-0 bg-black/50 backdrop-blur-sm z-30"
              onClick={() => setShowSideMenu(false)}
            />

            <motion.div
              ref={sideMenuRef}
              variants={drawerVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed left-0 top-0 bottom-0 w-72 bg-white dark:bg-slate-900 shadow-2xl z-40 flex flex-col"
              style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
            >
              <div
                onClick={() => {
                  if (currentPersona) {
                    setShowSideMenu(false);
                    navigate(`/persona/${currentPersona._id}`);
                  }
                }}
                className="shrink-0 p-5 border-b border-sky-100 dark:border-slate-800 bg-gradient-to-r from-sky-500/10 to-cyan-500/10 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <AvatarFrame
                    avatarUrl={currentPersona?.avatar || ''}
                    frameName={frameName}
                    size="md"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-800 dark:text-slate-100 text-base truncate">
                        {displayName}
                      </p>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-sky-500 text-white font-bold shrink-0">
                        Lv.{currentPersona?.level || 1}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {currentPersona?.title || '🌱 初入万物'}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-500"
                          style={{ width: `${expPercentage}%` }}
                        />
                      </div>
                      <span className="text-[9px] text-slate-400 font-mono shrink-0">{expText}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex-1 min-h-0 py-2 overflow-y-auto overflow-x-hidden space-y-4">
                {menuGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <div className="px-5 py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500 tracking-wider">
                      {group.title}
                    </div>
                    <div>
                      {group.items.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => handleMenuAction(item.action)}
                          className="w-full min-h-[44px] px-5 py-2 flex items-center gap-3 text-slate-700 dark:text-slate-200 hover:bg-sky-50/70 dark:hover:bg-slate-800/60 transition group"
                        >
                          <div
                            className={`w-7 h-7 rounded-lg bg-gradient-to-r ${item.color} flex items-center justify-center text-white shadow-sm shrink-0`}
                          >
                            {item.icon}
                          </div>
                          <span className="text-sm font-medium truncate">{item.label}</span>
                          {item.badge !== undefined && item.badge > 0 && (
                            <span className="ml-auto px-1.5 py-0.5 text-[10px] rounded-full bg-rose-500 text-white font-semibold shrink-0">
                              {item.badge > 99 ? '99+' : item.badge}
                            </span>
                          )}
                          {item.external ? (
                            <span className="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-semibold shrink-0">
                              {item.badgeText && <span>{item.badgeText}</span>}
                              <ExternalLink className="w-3 h-3" />
                            </span>
                          ) : (
                            !(item.badge && item.badge > 0) && (
                              <ChevronRight className="w-4 h-4 text-slate-400 ml-auto shrink-0" />
                            )
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div
                className="shrink-0 p-4 border-t border-sky-100 dark:border-slate-800"
                style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))' }}
              >
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-xl transition font-semibold text-sm"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t('nav.logout')}</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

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
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowFriendList(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-[84dvh] sm:h-[min(560px,85dvh)] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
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
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowFriendRequests(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-[84dvh] sm:h-[min(540px,85dvh)] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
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

const MobileLayout: React.FC<Props> = ({ children, hideBottomNav }) => {
  return <MobileLayoutContent hideBottomNav={hideBottomNav}>{children}</MobileLayoutContent>;
};

export default MobileLayout;
