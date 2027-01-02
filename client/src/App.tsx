// client/src/App.tsx
import React, { useEffect, useState, Suspense } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ThemeProvider } from './contexts/ThemeContext';
import { AFKProvider } from './contexts/AFKContext';
import { useAFK } from './contexts/afkContextShared';
import { FriendProvider } from './contexts/FriendContext';
import { AIChatProvider } from './contexts/AIChatContext';
import { LogoutProvider } from './contexts/LogoutContext';
import { useLogout } from './contexts/logoutContextShared';
import { WaveTransitionProvider } from './components/common/WaveTransition';
import { AFKScreen } from './components/common/AFKScreen';
import NavigationTracker from './components/common/NavigationTracker';
import toast, { Toaster, resolveValue } from 'react-hot-toast';
import { AppDataProvider } from './contexts/AppDataContext';
import { useAppData } from './contexts/appDataContextShared';
import { CropDraftProvider } from './contexts/CropDraftContext';
import { ByokPromptProvider } from './contexts/ByokPromptContext';
import { MusicPlayerProvider, useMusicPlayer } from './contexts/MusicPlayerContext';
import { ActiveRoomProvider, useActiveRoom } from './contexts/ActiveRoomContext';
import { MiniChatDockProvider } from './contexts/MiniChatDockContext';
import { MusicPavilionPlaybackProvider } from './contexts/MusicPavilionPlaybackContext';
import { LyricsPipProvider } from './components/common/LyricsDocumentPipHost';
import { PermissionProvider, usePermissionContext } from './contexts/PermissionContext';
import { MaintenanceProvider, useMaintenance } from './contexts/MaintenanceContext';
import { CosmeticsProvider } from './contexts/CosmeticsContext';
import GlobalMusicPlayerBar from './components/common/GlobalMusicPlayerBar';
import GlobalMinimizedRoomCard from './components/common/GlobalMinimizedRoomCard';
import MaintenancePage from './components/common/MaintenancePage';
import { RouteSkeleton } from './components/common/RouteSkeleton';
import { RouteProgressBar } from './components/common/RouteProgressBar';
import { RouteTransition } from './components/common/RouteTransition';
import { notificationService } from './services/Notification';
import { fcmPushService } from './services/fcmPushService';
import { nativeChatReplyBridge } from './services/nativeChatReplyBridge';
import { attachCrossPlatformDeepLinkListeners } from './utils/deepLinkDispatcher';
import { sanitizeRouteSegment } from './utils/qrProtocol';
import { savePostAuthRedirect } from './lib/authRedirect';
import { isTauriDesktop } from './utils/platform';
import { getRouteTransitionKey } from './utils/routeLoading';
import LandingPage from './pages/LandingPage';
import {
  Login,
  AuthPage,
  AuthCallback,
  ResetPasswordPage,
  InviteCode,
  PrivacyPolicy,
  TermsOfService,
  CropStudioPage,
  ChatHome,
  PersonaManager,
  PersonaDetail,
  PersonaCreate,
  Settings,
  SearchPage,
  Changelog,
  FeedbackPage,
  MobileFeed,
  MobileHome,
  Shop,
  Inventory,
  OnboardingWizard,
  EmojiManager,
  GroupDetail,
  GroupSettings,
  RoomMembers,
  PendingRequests,
  JoinRoom,
  AdminDashboard,
  VoiceRooms,
  VoiceRoomDetail,
  MusicPavilionRooms,
  MusicPavilionDetail,
  LazyPWAStatusPrompt,
  LazyAppUpdateManager,
  LazyMailboxModal,
  LazyMiniChatDock,
  LazyP2PIncomingFeedOverlay,
  scheduleIdleRoutePrefetch,
} from './routes/lazyPages';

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

// 严格路由守卫：未登录自动携带 redirect 参数跳转至 /login；封禁账号拦截展示；未完成新手引导强制跳转至 /onboarding
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isInitialized, isAuthenticated, userInfo } = useAppData();
  const { logoutWithTransition } = useLogout();
  const location = useLocation();

  if (!isInitialized || (isAuthenticated && !userInfo)) {
    return <RouteSkeleton pathname={location.pathname} immediate />;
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
  const { roomTransitionIntent } = useActiveRoom();
  const { isPipMode } = useMusicPlayer();
  const { setAFKEligible, setPipSuppressed } = useAFK();
  const { triggerStartupNotificationCheck } = usePermissionContext();
  const {
    config: maintenanceConfig,
    loaded: maintenanceLoaded,
    isResolvingAccess,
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

  const [globalMailboxOpen, setGlobalMailboxOpen] = useState(false);
  const [mailboxMounted, setMailboxMounted] = useState(false);
  const openGlobalMailbox = React.useCallback(() => {
    setMailboxMounted(true);
    setGlobalMailboxOpen(true);
  }, []);

  // 在浏览器空闲时段按登录态预加载高频页面模块
  useEffect(() => {
    if (!isInitialized || isMaintenanceBlocked) return undefined;
    return scheduleIdleRoutePrefetch(isAuthenticated);
  }, [isInitialized, isAuthenticated, isMaintenanceBlocked]);

  useEffect(() => {
    notificationService.initNotification();
  }, []);

  useEffect(() => {
    if (!isInitialized) return;
    void fcmPushService.syncAuthUser(isAuthenticated ? userInfo?._id ?? null : null);
    void nativeChatReplyBridge.syncAuthSession({
      userId: isAuthenticated ? userInfo?._id ?? null : null,
      username: isAuthenticated ? userInfo?.username ?? null : null,
      email: isAuthenticated ? userInfo?.email ?? null : null,
    });
  }, [isInitialized, isAuthenticated, userInfo?._id, userInfo?.username, userInfo?.email]);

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
      const raf = requestAnimationFrame(() => openGlobalMailbox());
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [location.pathname, location.search, navigate, openGlobalMailbox]);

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
      openGlobalMailbox();
    };
    window.addEventListener('showToast', handleShowToast as EventListener);
    window.addEventListener('omnige:navigate', handleGlobalNavigate);
    window.addEventListener('omnige:open-mailbox', handleOpenMailbox);

    const pendingNav = notificationService.consumePendingNavigation();
    if (pendingNav?.url) {
      navigate(pendingNav.url);
      if (pendingNav.openMailbox) {
        setTimeout(() => openGlobalMailbox(), 60);
      }
    }

    return () => {
      window.removeEventListener('showToast', handleShowToast as EventListener);
      window.removeEventListener('omnige:navigate', handleGlobalNavigate);
      window.removeEventListener('omnige:open-mailbox', handleOpenMailbox);
    };
  }, [navigate, openGlobalMailbox]);

  // 监听跨平台深度链接与冷启动参数（Capacitor Android / Tauri V2 Desktop）
  // 兼容 omnige://、wanwuge:// 以及既有 com.omnige.app://auth/callback 登录回跳
  useEffect(() => {
    return attachCrossPlatformDeepLinkListeners((to, options) => {
      navigate(to, options);
    });
  }, [navigate]);

  const showMaintenanceBootLoader = !isLandingRoute && (!maintenanceLoaded || isResolvingAccess);
  const showMaintenanceGate = !isLandingRoute && !showMaintenanceBootLoader && isMaintenanceBlocked;
  const routeTransitionKey = getRouteTransitionKey(location.pathname);

  const isBubbleMiniMode = new URLSearchParams(location.search).get('mini') === '1';

  return (
    <AFKScreen enabled={isAppReadyForAFK && !isPipMode}>
      <RouteProgressBar routeKey={routeTransitionKey} />
      <NavigationTracker />
      {!showMaintenanceGate && !isBubbleMiniMode && (
        <Suspense fallback={null}>
          <LazyPWAStatusPrompt />
          <LazyAppUpdateManager />
        </Suspense>
      )}
      {!showMaintenanceGate && !isBubbleMiniMode && <GlobalMusicPlayerBar />}
      {!showMaintenanceGate && !isBubbleMiniMode && <GlobalMinimizedRoomCard />}
      {!showMaintenanceGate && !isBubbleMiniMode && isAuthenticated && (
        <Suspense fallback={null}>
          <LazyMiniChatDock />
        </Suspense>
      )}
      {!showMaintenanceGate && mailboxMounted && (
        <Suspense fallback={null}>
          <LazyMailboxModal isOpen={globalMailboxOpen} onClose={() => setGlobalMailboxOpen(false)} />
        </Suspense>
      )}
      {!showMaintenanceGate && isAppReadyForAFK && (
        <Suspense fallback={null}>
          <LazyP2PIncomingFeedOverlay />
        </Suspense>
      )}

      {showMaintenanceBootLoader ? (
        <RouteSkeleton pathname={location.pathname} immediate />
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
        <RouteTransition transitionKey={routeTransitionKey} roomTransitionIntent={roomTransitionIntent}>
          <Suspense fallback={<RouteSkeleton pathname={location.pathname} />}>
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
        </RouteTransition>
      )}

      <Toaster
        position="top-center"
        reverseOrder={false}
        gutter={8}
        containerStyle={{ zIndex: 13000 }}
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
    <MotionConfig reducedMotion="user">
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
                                <MiniChatDockProvider>
                                  <MusicPavilionPlaybackProvider>
                                    <LyricsPipProvider>
                                      <PermissionProvider>
                                        <CosmeticsProvider>
                                          <AppContent />
                                        </CosmeticsProvider>
                                      </PermissionProvider>
                                    </LyricsPipProvider>
                                  </MusicPavilionPlaybackProvider>
                                </MiniChatDockProvider>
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
    </MotionConfig>
  );
}

export default App;