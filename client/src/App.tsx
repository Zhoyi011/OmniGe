// client/src/App.tsx
import React, { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ThemeProvider } from './contexts/ThemeContext';
import { AFKProvider, useAFK } from './contexts/AFKContext';
import { FriendProvider } from './contexts/FriendContext';
import { AIChatProvider } from './contexts/AIChatContext';
import { LogoutProvider, useLogout } from './contexts/LogoutContext';
import { WaveTransitionProvider } from './components/common/WaveTransition';
import { AFKScreen } from './components/common/AFKScreen';
import NavigationTracker from './components/common/NavigationTracker';
import { PWAStatusPrompt } from './components/common/PWAStatusPrompt';
import { AppUpdateManager } from './components/common/AppUpdateModal';
import toast, { Toaster, resolveValue } from 'react-hot-toast';
import { AppDataProvider, useAppData } from './contexts/AppDataContext';
import { CropDraftProvider } from './contexts/CropDraftContext';
import { ByokPromptProvider } from './contexts/ByokPromptContext';
import { MusicPlayerProvider, useMusicPlayer } from './contexts/MusicPlayerContext';
import { ActiveRoomProvider } from './contexts/ActiveRoomContext';
import { MusicPavilionPlaybackProvider } from './contexts/MusicPavilionPlaybackContext';
import { PermissionProvider, usePermissionContext } from './contexts/PermissionContext';
import { MaintenanceProvider, useMaintenance } from './contexts/MaintenanceContext';
import GlobalMusicPlayerBar from './components/common/GlobalMusicPlayerBar';
import GlobalMinimizedRoomCard from './components/common/GlobalMinimizedRoomCard';
import MaintenancePage from './components/common/MaintenancePage';
import MailboxModal from './components/common/MailboxModal';
import { notificationService } from './services/Notification';
import { fcmPushService } from './services/fcmPushService';
import { attachCrossPlatformDeepLinkListeners } from './utils/deepLinkDispatcher';
import { sanitizeRouteSegment } from './utils/qrProtocol';
import { savePostAuthRedirect } from './lib/authRedirect';
import { isTauriDesktop } from './utils/platform';
import { useI18n } from './i18n/I18nContext';
import { P2PIncomingFeedOverlay } from './components/chat/P2PHistorySyncModal';

const Router = isTauriDesktop() ? HashRouter : BrowserRouter;

const LegacyPersonaRedirect: React.FC = () => {
  const { personaId } = useParams();
  const safeId = sanitizeRouteSegment(personaId);
  return <Navigate to={safeId ? `/persona/${safeId}` : '/persona'} replace />;
};

const LegacyPostRedirect: React.FC = () => {
  const { postId } = useParams();
  const safeId = sanitizeRouteSegment(postId);
  return <Navigate to={safeId ? `/feed?post=${safeId}` : '/feed'} replace />;
};

const LegacyRoomRedirect: React.FC = () => {
  const { roomId } = useParams();
  const safeId = sanitizeRouteSegment(roomId);
  return <Navigate to={safeId ? `/chat/${safeId}` : '/chat'} replace />;
};

// ============================================================
// ✅ 公开页面（直接导入）
// ============================================================
import LandingPage from './pages/LandingPage';
import Login from './components/auth/Login';
import { AuthPage } from './components/auth/AuthPage';
import AuthCallback from './components/auth/AuthCallback';

// ============================================================
// ✅ 其余公开与受保护业务页面（按路由懒加载，降低首屏体积）
// ============================================================
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage'));
const InviteCode = lazy(() => import('./components/auth/InviteCode'));
const PrivacyPolicy = lazy(() => import('./components/legal/PrivacyPolicy'));
const TermsOfService = lazy(() => import('./components/legal/TermsOfService'));
const CropStudioPage = lazy(() => import('./pages/CropStudioPage'));

const ChatHome = lazy(() => import('./components/chat/ChatHome'));
const PersonaManager = lazy(() => import('./components/persona/PersonaManager'));
const PersonaDetail = lazy(() => import('./components/persona/PersonaDetail'));
const PersonaCreate = lazy(() => import('./components/persona/PersonaCreate'));
const Settings = lazy(() => import('./components/settings/Settings'));
const SearchPage = lazy(() => import('./components/common/SearchPage'));
const Changelog = lazy(() => import('./components/common/Changelog'));
const FeedbackPage = lazy(() => import('./components/feedback/FeedbackPage'));
const MobileFeed = lazy(() => import('./components/feed/MobileFeed'));
const MobileHome = lazy(() => import('./components/home/MobileHome'));
const Shop = lazy(() => import('./components/shop/Shop'));
const Inventory = lazy(() => import('./components/inventory/Inventory'));
const OnboardingWizard = lazy(() => import('./components/onboarding/OnboardingWizard'));
const EmojiManager = lazy(() =>
  import('./components/emoji/EmojiManager').then((m) => ({ default: m.EmojiManager }))
);
const GroupDetail = lazy(() => import('./components/chat/GroupDetail'));
const GroupSettings = lazy(() => import('./components/chat/GroupSettings'));
const RoomMembers = lazy(() => import('./components/chat/RoomMembers'));
const PendingRequests = lazy(() => import('./components/chat/PendingRequests'));
const JoinRoom = lazy(() => import('./components/chat/JoinRoom'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));

const VoiceRooms = lazy(() =>
  import('./pages/voice/VoiceRooms').then((m) => ({ default: m.VoiceRooms }))
);
const VoiceRoomDetail = lazy(() =>
  import('./pages/voice/VoiceRoomDetail').then((m) => ({ default: m.VoiceRoomDetail }))
);
const MusicPavilionRooms = lazy(() =>
  import('./pages/music/MusicPavilionRooms').then((m) => ({ default: m.MusicPavilionRooms }))
);
const MusicPavilionDetail = lazy(() =>
  import('./pages/music/MusicPavilionDetail').then((m) => ({ default: m.MusicPavilionDetail }))
);

const TianyiGe = lazy(() => import('./pages/tianyige/TianyiGe'));

const LazyLoadingFallback: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 flex items-center justify-center overflow-x-hidden transition-colors duration-200">
      <div className="text-center">
        <div className="w-11 h-11 border-4 border-sky-500 border-t-transparent rounded-full animate-spin mx-auto mb-3.5" />
        <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">{t('nav.connecting')}</p>
      </div>
    </div>
  );
};

// 严格路由守卫：未登录自动携带 redirect 参数跳转至 /login；封禁账号拦截展示；未完成新手引导强制跳转至 /onboarding
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isInitialized, isAuthenticated, userInfo } = useAppData();
  const { logoutWithTransition } = useLogout();
  const location = useLocation();

  if (!isInitialized || (isAuthenticated && !userInfo)) {
    return <LazyLoadingFallback />;
  }

  if (!isAuthenticated) {
    const redirectTarget = `${location.pathname}${location.search}${location.hash}`;
    savePostAuthRedirect(redirectTarget);
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirectTarget)}`} replace />;
  }

  if (userInfo?.status === 'banned') {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-sky-50 via-white to-slate-100 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-rose-200 dark:border-rose-900/60 rounded-3xl p-7 shadow-xl text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center text-rose-600 dark:text-rose-400 text-2xl font-bold">
            !
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            账号已被永久封禁
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {userInfo.freezeReason
              ? `封禁原因：${userInfo.freezeReason}`
              : '该账号因违反社区规范已被管理员永久封禁，当前无法访问社区功能。'}
          </p>
          <button
            type="button"
            onClick={() => void logoutWithTransition()}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition"
          >
            退出当前账号
          </button>
        </div>
      </div>
    );
  }

  const onboardingExempt =
    location.pathname.startsWith('/onboarding') ||
    location.pathname.startsWith('/crop') ||
    location.pathname.startsWith('/privacy') ||
    location.pathname.startsWith('/terms') ||
    location.pathname.startsWith('/auth/callback');

  if (userInfo?.onboarded === false && !onboardingExempt) {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
};

function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isInitialized, isAuthenticated, userInfo } = useAppData();
  const { isPipMode } = useMusicPlayer();
  const { setAFKEligible, setPipSuppressed } = useAFK();
  const { triggerStartupNotificationCheck } = usePermissionContext();
  const {
    config: maintenanceConfig,
    loaded: maintenanceLoaded,
    isLandingRoute,
    isBlocked: isMaintenanceBlocked,
    blockReason: maintenanceBlockReason,
    refreshConfig: refreshMaintenanceConfig,
  } = useMaintenance();
  const isAppReadyForAFK = Boolean(isInitialized && isAuthenticated && !isMaintenanceBlocked);

  useEffect(() => {
    setAFKEligible(isAppReadyForAFK);
  }, [isAppReadyForAFK, setAFKEligible]);

  useEffect(() => {
    setPipSuppressed(isPipMode);
  }, [isPipMode, setPipSuppressed]);

  const [globalMailboxOpen, setGlobalMailboxOpen] = React.useState(false);

  useEffect(() => {
    notificationService.initNotification();
  }, []);

  useEffect(() => {
    if (!isInitialized) return;
    void fcmPushService.syncAuthUser(isAuthenticated ? userInfo?._id ?? null : null);
  }, [isInitialized, isAuthenticated, userInfo?._id]);

  useEffect(() => {
    if (!isAppReadyForAFK) return;
    void triggerStartupNotificationCheck();
  }, [isAppReadyForAFK, triggerStartupNotificationCheck]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('mailbox') === '1') {
      params.delete('mailbox');
      const nextSearch = params.toString();
      navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
      const raf = requestAnimationFrame(() => setGlobalMailboxOpen(true));
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    const handleShowToast = (e: CustomEvent) => {
      if (e.detail?.message) {
        toast.error(e.detail.message);
      }
    };
    const handleGlobalNavigate = (e: Event) => {
      const detail = (e as CustomEvent<{ to?: string; replace?: boolean; fromNotification?: boolean }>).detail;
      if (detail?.fromNotification) {
        notificationService.consumePendingNavigation();
      }
      if (detail?.to) {
        navigate(detail.to, { replace: Boolean(detail.replace) });
      }
    };
    const handleOpenMailbox = () => {
      setGlobalMailboxOpen(true);
    };
    window.addEventListener('showToast', handleShowToast as EventListener);
    window.addEventListener('omnige:navigate', handleGlobalNavigate);
    window.addEventListener('omnige:open-mailbox', handleOpenMailbox);

    const pendingNav = notificationService.consumePendingNavigation();
    if (pendingNav?.url) {
      navigate(pendingNav.url);
      if (pendingNav.openMailbox) {
        setTimeout(() => setGlobalMailboxOpen(true), 60);
      }
    }

    return () => {
      window.removeEventListener('showToast', handleShowToast as EventListener);
      window.removeEventListener('omnige:navigate', handleGlobalNavigate);
      window.removeEventListener('omnige:open-mailbox', handleOpenMailbox);
    };
  }, [navigate]);

  // 监听跨平台深度链接与冷启动参数（Capacitor Android / Tauri V2 Desktop）
  // 兼容 omnige://、wanwuge:// 以及既有 com.omnige.app://auth/callback 登录回跳
  useEffect(() => {
    return attachCrossPlatformDeepLinkListeners((to, options) => {
      navigate(to, options);
    });
  }, [navigate]);

  const showMaintenanceGate = !isLandingRoute && isMaintenanceBlocked;
  const showMaintenanceBootLoader = !isLandingRoute && !maintenanceLoaded;

  return (
    <AFKScreen enabled={isAppReadyForAFK && !isPipMode}>
      <NavigationTracker />
      {!showMaintenanceGate && <PWAStatusPrompt />}
      {!showMaintenanceGate && <AppUpdateManager />}
      {!showMaintenanceGate && <GlobalMusicPlayerBar />}
      {!showMaintenanceGate && <GlobalMinimizedRoomCard />}
      {!showMaintenanceGate && (
        <MailboxModal isOpen={globalMailboxOpen} onClose={() => setGlobalMailboxOpen(false)} />
      )}
      {!showMaintenanceGate && isAppReadyForAFK && <P2PIncomingFeedOverlay />}

      {showMaintenanceBootLoader ? (
        <LazyLoadingFallback />
      ) : showMaintenanceGate ? (
        <MaintenancePage
          message={maintenanceConfig.message}
          endTime={maintenanceConfig.estimatedEnd}
          blockReason={maintenanceBlockReason}
          onAdminLoginSuccess={() => {
            void refreshMaintenanceConfig();
          }}
        />
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6, scale: 0.995 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.995 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full min-h-[100dvh] overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 antialiased selection:bg-sky-500 selection:text-white"
          >
          <Suspense fallback={<LazyLoadingFallback />}>
          <Routes location={location}>
            {/* 公开与门户页面 */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<AuthPage initialMode="register" />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
            <Route path="/invite" element={<ProtectedRoute><InviteCode /></ProtectedRoute>} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />

            {/* 天仪阁（公开观星展示） */}
            <Route path="/tianyige" element={<TianyiGe />} />

            <Route path="/admin/dashboard" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />

            {/* 万物阁核心受保护业务页面 */}
            <Route path="/chat" element={<ProtectedRoute><ChatHome /></ProtectedRoute>} />
            <Route path="/chat/:roomId" element={<ProtectedRoute><ChatHome /></ProtectedRoute>} />
            <Route path="/private-chat/:targetPersonaId" element={<ProtectedRoute><ChatHome /></ProtectedRoute>} />
            <Route path="/voice-rooms" element={<ProtectedRoute><VoiceRooms /></ProtectedRoute>} />
            <Route path="/voice-room/:roomId" element={<ProtectedRoute><VoiceRoomDetail /></ProtectedRoute>} />
            <Route path="/music-pavilion" element={<ProtectedRoute><MusicPavilionRooms /></ProtectedRoute>} />
            <Route path="/music-pavilion/:roomId" element={<ProtectedRoute><MusicPavilionDetail /></ProtectedRoute>} />
            <Route path="/persona" element={<ProtectedRoute><PersonaManager /></ProtectedRoute>} />
            <Route path="/persona/create" element={<ProtectedRoute><PersonaCreate /></ProtectedRoute>} />
            <Route path="/persona/:personaId" element={<ProtectedRoute><PersonaDetail /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="/search" element={<ProtectedRoute><SearchPage /></ProtectedRoute>} />
            <Route path="/changelog" element={<ProtectedRoute><Changelog /></ProtectedRoute>} />
            <Route path="/feedback" element={<ProtectedRoute><FeedbackPage /></ProtectedRoute>} />
            <Route path="/feed" element={<ProtectedRoute><MobileFeed /></ProtectedRoute>} />
            <Route path="/home" element={<ProtectedRoute><MobileHome /></ProtectedRoute>} />
            <Route path="/shop" element={<ProtectedRoute><Shop /></ProtectedRoute>} />
            <Route path="/inventory" element={<ProtectedRoute><Inventory /></ProtectedRoute>} />
            <Route path="/emojis" element={<ProtectedRoute><EmojiManager /></ProtectedRoute>} />
            <Route path="/onboarding" element={<ProtectedRoute><OnboardingWizard /></ProtectedRoute>} />
            <Route path="/group/:roomId" element={<ProtectedRoute><GroupDetail /></ProtectedRoute>} />
            <Route path="/group/:roomId/settings" element={<ProtectedRoute><GroupSettings /></ProtectedRoute>} />
            <Route path="/room/:roomId/members" element={<ProtectedRoute><RoomMembers /></ProtectedRoute>} />
            <Route path="/room/:roomId/pending" element={<ProtectedRoute><PendingRequests /></ProtectedRoute>} />
            <Route path="/join/:roomId" element={<ProtectedRoute><JoinRoom /></ProtectedRoute>} />
            <Route path="/crop" element={<ProtectedRoute><CropStudioPage /></ProtectedRoute>} />

            {/* 深链兼容别名路由（避免 /download、/room/:id、/user/:id、/post/:id 误落入首页） */}
            <Route path="/download" element={<Navigate to="/#download" replace />} />
            <Route path="/app/download" element={<Navigate to="/#download" replace />} />
            <Route path="/room/:roomId" element={<LegacyRoomRedirect />} />
            <Route path="/user/:personaId" element={<LegacyPersonaRedirect />} />
            <Route path="/post/:postId" element={<LegacyPostRedirect />} />

            {/* 404 重定向 */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </motion.div>
      </AnimatePresence>
      )}

      <Toaster
        position="top-center"
        reverseOrder={false}
        gutter={8}
        toastOptions={{
          duration: 3500,
        }}
      >
        {(t) => (
          <div
            data-unified-ui="true"
            className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl shadow-xl border backdrop-blur-xl transition-all duration-200 max-w-sm sm:max-w-md ${
              t.visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 -translate-y-2'
            } ${
              t.type === 'success'
                ? 'bg-emerald-50/95 dark:bg-emerald-950/95 text-emerald-800 dark:text-emerald-200 border-emerald-200/70 dark:border-emerald-800/60'
                : t.type === 'error'
                ? 'bg-rose-50/95 dark:bg-rose-950/95 text-rose-800 dark:text-rose-200 border-rose-200/70 dark:border-rose-800/60'
                : t.type === 'loading'
                ? 'bg-sky-50/95 dark:bg-sky-950/95 text-sky-800 dark:text-sky-200 border-sky-200/70 dark:border-sky-800/60'
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border-slate-200/70 dark:border-slate-700/70'
            }`}
          >
            <span className="text-base flex-shrink-0 flex items-center justify-center">
              {t.type === 'success' ? '✅' : t.type === 'error' ? '❌' : t.type === 'loading' ? '⏳' : ''}
            </span>
            <div className="text-xs sm:text-sm font-medium pr-1 select-none break-words leading-snug">
              {resolveValue(t.message, t)}
            </div>
            {t.type !== 'loading' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toast.dismiss(t.id);
                }}
                className="ml-2 p-1.5 rounded-xl hover:bg-slate-900/5 dark:hover:bg-white/10 text-slate-400 hover:text-slate-600 dark:text-slate-400 dark:hover:text-slate-200 transition-colors flex-shrink-0"
                aria-label="Close"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        )}
      </Toaster>
    </AFKScreen>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AFKProvider>
        <AppDataProvider>
          <CropDraftProvider>
            <ByokPromptProvider>
              <FriendProvider>
                <AIChatProvider>
                  <Router>
                    <WaveTransitionProvider>
                      <LogoutProvider>
                        <MaintenanceProvider>
                          <MusicPlayerProvider>
                            <ActiveRoomProvider>
                              <MusicPavilionPlaybackProvider>
                                <PermissionProvider>
                                  <AppContent />
                                </PermissionProvider>
                              </MusicPavilionPlaybackProvider>
                            </ActiveRoomProvider>
                          </MusicPlayerProvider>
                        </MaintenanceProvider>
                      </LogoutProvider>
                    </WaveTransitionProvider>
                  </Router>
                </AIChatProvider>
              </FriendProvider>
            </ByokPromptProvider>
          </CropDraftProvider>
        </AppDataProvider>
      </AFKProvider>
    </ThemeProvider>
  );
}

export default App;