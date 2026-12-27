// client/src/components/layout/TabletLayout.tsx
import React, { useState, useEffect, useCallback, useRef, useMemo, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { authApi, type User, type Persona } from '../../services/api';
import { useAppData } from '../../contexts/appDataContextShared';
import { useLogout } from '../../contexts/logoutContextShared';
import { ConnectionStatus } from '../common/ConnectionStatus';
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
  LazyMailboxModal,
  LazyPrivateChat,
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
  LogOut,
  Settings,
  User as UserIcon,
  Home,
  MessageCircle,
  Newspaper,
  Search,
  ShoppingBag,
  Menu,
  Lock,
  BookOpen,
  ChevronDown,
  Mic,
  MessageSquare,
  Sparkles,
  ExternalLink,
  QrCode,
  Share2,
  History,
} from 'lucide-react';
import {
  DISCORD_COMMUNITY_INVITE_URL,
  DISCORD_COMMUNITY_NAME,
} from '../../constants/community';
import { openLink } from '../../utils/openLink';
import { DiscordBrandIcon } from '../common/DiscordCommunityLink';
import { MOXIANGGE_META, openMoXiangGe } from '../../constants/externalLinks';

interface TabletMenuItem {
  icon: React.ReactNode;
  label: string;
  action: string;
  badge?: number;
  external?: boolean;
  badgeText?: string;
}

interface Props {
  children: React.ReactNode;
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

const getExpPercentage = (persona: Persona | null): number => {
  const exp = persona?.exp || 0;
  const level = persona?.level || 1;
  const expNeeded = 50 + (level - 1) * 25;
  return Math.min((exp / expNeeded) * 100, 100);
};

const getExpText = (persona: Persona | null): string => {
  const exp = persona?.exp || 0;
  const level = persona?.level || 1;
  const expNeeded = 50 + (level - 1) * 25;
  return `${exp}/${expNeeded}`;
};

const TabletLayoutContent: React.FC<Props> = ({ children }) => {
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
  const mailboxBadgeCount = friendUnreadCount + unreadNotificationCount + totalDmUnread;
  const mailboxBadgeLabel = mailboxBadgeCount > 99 ? '99+' : mailboxBadgeCount > 0 ? String(mailboxBadgeCount) : '';
  const { t } = useI18n();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [fallbackUserData, setFallbackUserData] = useState<User | null>(null);
  const userData = userInfo || fallbackUserData;
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const personaMenuRef = useRef<HTMLDivElement>(null);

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
      if (
        sidebarRef.current &&
        !sidebarRef.current.contains(e.target as Node) &&
        !(e.target as HTMLElement).closest('.menu-trigger')
      ) {
        setSidebarOpen(false);
      }
      if (personaMenuRef.current && !personaMenuRef.current.contains(e.target as Node)) {
        setShowPersonaMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutWithTransition();
  }, [logoutWithTransition]);

  const frameName = getFrameNameFromUrl(
    currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame
  );
  const displayName = currentPersona?.displayName || currentPersona?.name || t('nav.selectPersona');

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
    if (path === '/voice-rooms' || path.startsWith('/voice-room/')) return t('nav.voiceRoomsTitle');
    if (path === '/music-pavilion' || path.startsWith('/music-pavilion/')) return t('nav.musicPavilionTitle');
    return t('common.appName');
  }, [location.pathname, t]);

  const expText = useMemo(() => getExpText(currentPersona), [currentPersona]);

  const menuGroups = useMemo<{ title: string; items: TabletMenuItem[] }[]>(
    () => [
      {
        title: t('nav.groupRoleplay'),
        items: [
          { icon: <Settings className="w-4 h-4 text-sky-500" />, label: t('nav.personaHomeSettings'), action: 'personaSettings' },
          { icon: <UserIcon className="w-4 h-4 text-cyan-500" />, label: t('nav.personaTitle'), action: 'persona' },
        ],
      },
      {
        title: t('nav.groupSocial'),
        items: [
          {
            icon: <Users className="w-4 h-4 text-emerald-500" />,
            label: t('nav.friendsList'),
            action: 'friends',
            badge: totalDmUnread,
          },
          { icon: <UserPlus className="w-4 h-4 text-sky-500" />, label: t('nav.addFriendTitle'), action: 'addFriend' },
          {
            icon: <Mail className="w-4 h-4 text-amber-500" />,
            label: t('nav.mailbox'),
            action: 'mailbox',
            badge: friendUnreadCount + unreadNotificationCount + totalDmUnread,
          },
          { icon: <QrCode className="w-4 h-4 text-cyan-500" />, label: t('nav.qrScanTitle'), action: 'qrScan' },
          { icon: <Share2 className="w-4 h-4 text-sky-500" />, label: t('nav.qrShare'), action: 'qrShare' },
        ],
      },
      {
        title: t('nav.groupWorld'),
        items: [
          {
            icon: <MessageCircle className="w-4 h-4 text-sky-500" />,
            label: t('nav.chatTitle'),
            action: 'chat',
            badge: unreadTotal + totalDmUnread,
          },
          { icon: <Newspaper className="w-4 h-4 text-cyan-500" />, label: t('nav.feedTitle'), action: 'feed' },
          { icon: <Home className="w-4 h-4 text-sky-600" />, label: t('nav.homeTitle'), action: 'home' },
          { icon: <Mic className="w-4 h-4 text-violet-500" />, label: t('nav.voiceRoomsTitle'), action: 'voiceRooms' },
          { icon: <Disc3 className="w-4 h-4 text-indigo-500" />, label: t('nav.musicPavilionTitle'), action: 'musicPavilion' },
          {
            icon: <BookOpen className="w-4 h-4 text-amber-500" />,
            label: t('nav.moxiangge'),
            action: 'novel',
            external: true,
            badgeText: MOXIANGGE_META.shortBadge,
          },
          { icon: <ShoppingBag className="w-4 h-4 text-cyan-500" />, label: t('nav.shopTitle'), action: 'shop' },
        ],
      },
      {
        title: t('nav.groupSystem'),
        items: [
          { icon: <Search className="w-4 h-4 text-sky-500" />, label: t('nav.searchTitle'), action: 'search' },
          { icon: <Sparkles className="w-4 h-4 text-sky-500" />, label: t('nav.guide'), action: 'replayTour' },
          { icon: <Lock className="w-4 h-4 text-slate-500" />, label: t('nav.privacyMode'), action: 'afk' },
          { icon: <Settings className="w-4 h-4 text-slate-500" />, label: t('nav.settingsTitle'), action: 'settings' },
          { icon: <History className="w-4 h-4 text-sky-500" />, label: t('nav.changelogTitle'), action: 'changelog' },
          { icon: <MessageSquare className="w-4 h-4 text-cyan-500" />, label: t('nav.feedback'), action: 'feedback' },
          {
            icon: <DiscordBrandIcon className="w-4 h-4 text-[#5865F2]" />,
            label: DISCORD_COMMUNITY_NAME,
            action: 'discordCommunity',
            external: true,
          },
          ...(userData?.role === 'admin' ||
          userData?.role === 'super_admin' ||
          userData?.role === 'owner'
            ? [
                {
                  icon: <Lock className="w-4 h-4 text-amber-500" />,
                  label: t('nav.adminDashboard'),
                  action: 'adminDashboard',
                },
              ]
            : []),
        ],
      },
    ],
    [friendUnreadCount, unreadNotificationCount, totalDmUnread, unreadTotal, userData?.role, t]
  );

  const handleMenuAction = useCallback(
    (action: string) => {
      setSidebarOpen(false);
      switch (action) {
        case 'personaSettings':
          if (currentPersona) {
            navigate(`/persona/${currentPersona._id}`);
          } else {
            toast.error('您还没有选择角色');
          }
          break;
        case 'persona':
          navigate('/persona');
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
        case 'chat':
          navigate('/chat');
          break;
        case 'feed':
          navigate('/feed');
          break;
        case 'home':
          navigate('/home');
          break;
        case 'voiceRooms':
          navigate('/voice-rooms');
          break;
        case 'musicPavilion':
          navigate('/music-pavilion');
          break;
        case 'novel':
          openMoXiangGe();
          break;
        case 'shop':
          navigate('/shop');
          break;
        case 'search':
          navigate('/search');
          break;
        case 'afk':
          enterAFKManually();
          break;
        case 'settings':
          navigate('/settings');
          break;
        case 'changelog':
          navigate('/changelog');
          break;
        case 'feedback':
          navigate('/feedback');
          break;
        case 'discordCommunity':
          void openLink(DISCORD_COMMUNITY_INVITE_URL);
          break;
        case 'adminDashboard':
          navigate('/admin/dashboard');
          break;
      }
    },
    [currentPersona, navigate, enterAFKManually, location.pathname]
  );

  return (
    <div className="h-[var(--app-height,100dvh)] w-full pb-[env(safe-area-inset-bottom,0px)] bg-gradient-to-br from-slate-50 via-sky-50/50 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex flex-col overflow-hidden">
      {/* 平板弹性顶部栏 */}
      <header className="shrink-0 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-b border-sky-100/80 dark:border-slate-800 pt-[max(0.625rem,env(safe-area-inset-top,0px))] pb-2.5 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] flex items-center justify-between gap-3 z-20 shadow-sm shadow-sky-900/5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="menu-trigger tour-tablet-menu-btn min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 rounded-xl hover:bg-sky-50 dark:hover:bg-slate-800 transition relative shrink-0"
            title={t('nav.openMenu')}
            aria-label={t('nav.openMenu')}
          >
            <Menu className="w-5 h-5" />
            {(mailboxBadgeCount > 0 || unreadTotal > 0) && (
              <span className="absolute top-2 right-2 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
            )}
          </button>

          <button
            type="button"
            className="flex items-center gap-2.5 text-left min-w-0"
            onClick={() => navigate('/chat')}
          >
            <img src="/icons/favicon.png" alt={t('common.appName')} className="w-8 h-8 shrink-0 drop-shadow-sm" />
            <div className="min-w-0">
              <h1 className="text-base font-bold bg-gradient-to-r from-sky-600 to-cyan-600 dark:from-sky-400 dark:to-cyan-400 bg-clip-text text-transparent truncate">
                {t('common.appName')}
              </h1>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 font-medium truncate">
                {pageTitle}
              </p>
            </div>
          </button>
        </div>

        {/* 右侧统一操作组 */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMailboxModal(true)}
            className="relative min-w-[44px] min-h-[44px] rounded-xl bg-sky-50 dark:bg-slate-800 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-100 dark:border-slate-700 flex items-center justify-center transition cursor-pointer"
            title={mailboxBadgeLabel ? `${t('nav.mailbox')}（${mailboxBadgeLabel} 条未读）` : t('nav.mailbox')}
            aria-label={mailboxBadgeLabel ? `${t('nav.mailbox')}，${mailboxBadgeLabel} 条未读` : t('nav.mailbox')}
          >
            <Mail className="w-4 h-4 shrink-0" />
            {mailboxBadgeLabel && (
              <span
                data-testid="tablet-mailbox-badge"
                className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-slate-900 shadow-sm"
              >
                {mailboxBadgeLabel}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowQRScanner(true)}
            onMouseEnter={() => void qrScannerModule.preload()}
            onTouchStart={() => void qrScannerModule.preload()}
            className="tour-qr-scanner min-w-[44px] min-h-[44px] px-2.5 md:px-3 rounded-xl bg-sky-50 dark:bg-slate-800 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-100 dark:border-slate-700 flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap transition"
            title={t('nav.qrScanTitle')}
            aria-label={t('nav.qrScan')}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline">{t('nav.qrScan')}</span>
          </button>

          <ConnectionStatus showText={false} />

          {/* 角色切换 */}
          <div className="relative" ref={personaMenuRef}>
            <button
              type="button"
              onClick={() => setShowPersonaMenu(!showPersonaMenu)}
              className="tour-tablet-persona-btn min-h-[44px] flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-sky-50/80 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 transition border border-sky-100 dark:border-slate-700"
            >
              <AvatarFrame avatarUrl={currentPersona?.avatar || ''} frameName={frameName} size="sm" />
              <div className="text-left hidden sm:block max-w-[120px]">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {displayName}
                </span>
                <span className="block text-[10px] text-sky-600 dark:text-sky-400 font-semibold">
                  Lv.{currentPersona?.level || 1}
                </span>
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                  showPersonaMenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {showPersonaMenu && (
                <div className="absolute top-full right-0 mt-2 z-[9999]">
                  <PersonaSwitchPanel
                    personas={personasList}
                    currentPersona={currentPersona}
                    onSelect={handleSwitchPersona}
                    onClose={() => setShowPersonaMenu(false)}
                    position="bottom"
                    align="right"
                  />
                </div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* 平板侧边抽屉 */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              variants={overlayVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-30"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.div
              ref={sidebarRef}
              variants={drawerVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed left-0 top-0 bottom-0 w-80 bg-white dark:bg-slate-900 shadow-2xl z-40 flex flex-col"
            >
              {/* 头部角色名片 */}
              <div
                onClick={() => {
                  if (currentPersona) {
                    setSidebarOpen(false);
                    navigate(`/persona/${currentPersona._id}`);
                  }
                }}
                className="shrink-0 p-5 border-b border-sky-100 dark:border-slate-800 bg-gradient-to-r from-sky-500/10 to-cyan-500/10 cursor-pointer transition"
              >
                <div className="flex items-center gap-3.5">
                  <AvatarFrame avatarUrl={currentPersona?.avatar || ''} frameName={frameName} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-slate-800 dark:text-slate-100 text-base truncate">
                        {displayName}
                      </p>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-sky-500 text-white font-bold shrink-0">
                        Lv.{currentPersona?.level || 1}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {currentPersona?.title || '🌱 初入万物'}
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-500"
                          style={{ width: `${getExpPercentage(currentPersona)}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">{expText}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 菜单分组 */}
              <div className="flex-1 min-h-0 py-3 overflow-y-auto overflow-x-hidden space-y-4 px-3">
                {menuGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500 tracking-wider">
                      {group.title}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => handleMenuAction(item.action)}
                          onMouseEnter={() => {
                            const actionRouteMap: Record<string, string> = {
                              chat: '/chat',
                              feed: '/feed',
                              home: '/home',
                              persona: '/persona',
                              voiceRooms: '/voice-rooms',
                              musicPavilion: '/music-pavilion',
                              shop: '/shop',
                              search: '/search',
                              settings: '/settings',
                              changelog: '/changelog',
                              feedback: '/feedback',
                              adminDashboard: '/admin/dashboard',
                            };
                            const target = actionRouteMap[item.action];
                            if (target) prefetchRoute(target);
                          }}
                          className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800 hover:text-sky-600 dark:hover:text-sky-400 transition text-sm font-medium"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {item.icon}
                            <span className="truncate">{item.label}</span>
                          </div>
                          {item.badge !== undefined && item.badge > 0 && (
                            <span className="px-2 py-0.5 text-xs rounded-full bg-rose-500 text-white font-bold shrink-0">
                              {item.badge > 99 ? '99+' : item.badge}
                            </span>
                          )}
                          {item.external && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-semibold shrink-0">
                              {item.badgeText && <span>{item.badgeText}</span>}
                              <ExternalLink className="w-3 h-3" />
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* 底部退出 */}
              <div className="shrink-0 p-4 border-t border-sky-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition font-semibold text-sm"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t('nav.logout')}</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 弹性主内容 */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {children}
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

const TabletLayout: React.FC<Props> = ({ children }) => {
  return <TabletLayoutContent>{children}</TabletLayoutContent>;
};

export default TabletLayout;
