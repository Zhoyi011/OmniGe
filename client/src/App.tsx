// client/src/App.tsx
import React, { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ThemeProvider } from './contexts/ThemeContext';
import { AFKProvider } from './contexts/AFKContext';
import { FriendProvider } from './contexts/FriendContext';
import { AIChatProvider } from './contexts/AIChatContext';
import { LogoutProvider } from './contexts/LogoutContext';
import { WaveTransitionProvider } from './components/common/WaveTransition';
import { AFKScreen } from './components/common/AFKScreen';
import NavigationTracker from './components/common/NavigationTracker';
import { PWAStatusPrompt } from './components/common/PWAStatusPrompt';
import toast, { Toaster, resolveValue } from 'react-hot-toast';
import { AppDataProvider, useAppData } from './contexts/AppDataContext';
import { CropDraftProvider } from './contexts/CropDraftContext';
import { ByokPromptProvider } from './contexts/ByokPromptContext';
import { isCapacitorNative } from './lib/supabase';
import { isTauriDesktop } from './utils/platform';
import { useI18n } from './i18n/I18nContext';
import CropStudioPage from './pages/CropStudioPage';

const Router = isTauriDesktop() ? HashRouter : BrowserRouter;

// ============================================================
// ✅ 公开页面（直接导入）
// ============================================================
import LandingPage from './pages/LandingPage';
import Login from './components/auth/Login';
import { AuthPage } from './components/auth/AuthPage';
import AuthCallback from './components/auth/AuthCallback';
import ResetPasswordPage from './components/auth/ResetPasswordPage';
import InviteCode from './components/auth/InviteCode';
import PrivacyPolicy from './components/legal/PrivacyPolicy';
import TermsOfService from './components/legal/TermsOfService';

// ============================================================
// ✅ 核心受保护业务页面（直接导入）
// ============================================================
import ChatHome from './components/chat/ChatHome';
import PersonaManager from './components/persona/PersonaManager';
import PersonaDetail from './components/persona/PersonaDetail';
import PersonaCreate from './components/persona/PersonaCreate';
import Settings from './components/settings/Settings';
import SearchPage from './components/common/SearchPage';
import Changelog from './components/common/Changelog';
import FeedbackPage from './components/feedback/FeedbackPage';
import MobileFeed from './components/feed/MobileFeed';
import MobileHome from './components/home/MobileHome';
import Shop from './components/shop/Shop';
import Inventory from './components/inventory/Inventory';
import OnboardingWizard from './components/onboarding/OnboardingWizard';
import { EmojiManager } from './components/emoji/EmojiManager';
import GroupDetail from './components/chat/GroupDetail';
import GroupSettings from './components/chat/GroupSettings';
import RoomMembers from './components/chat/RoomMembers';
import PendingRequests from './components/chat/PendingRequests';
import AdminDashboard from './pages/admin/AdminDashboard';

// ============================================================
// ✅ 语音房功能
// ============================================================
import { VoiceRooms } from './pages/voice/VoiceRooms';
import { VoiceRoomDetail } from './pages/voice/VoiceRoomDetail';

// ============================================================
// ✅ 天仪阁 - 懒加载
// ============================================================
const TianyiGe = lazy(() => import('./pages/tianyige/TianyiGe'));

const LazyLoadingFallback: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center overflow-x-hidden">
      <div className="text-center">
        <div className="w-12 h-12 border-4 border-sky-400 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-white/70 text-base animate-pulse">{t('nav.connecting')}</p>
      </div>
    </div>
  );
};

// 严格路由守卫：未登录自动携带 redirect 参数跳转至 /login
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isInitialized, isAuthenticated } = useAppData();
  const location = useLocation();

  if (!isInitialized) {
    return <LazyLoadingFallback />;
  }

  if (!isAuthenticated) {
    const redirectTarget = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirectTarget)}`} replace />;
  }

  return <>{children}</>;
};

function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const [theme] = React.useState(() => {
    const saved = localStorage.getItem('theme');
    return saved || 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => {
    const handleShowToast = (e: CustomEvent) => {
      if (e.detail?.message) {
        toast.error(e.detail.message);
      }
    };
    window.addEventListener('showToast', handleShowToast as EventListener);
    return () => window.removeEventListener('showToast', handleShowToast as EventListener);
  }, []);

  // 监听 Capacitor 原生深度链接回跳（如 com.omnige.app://auth/callback?code=...）
  useEffect(() => {
    if (!isCapacitorNative()) return;

    let removeListener: (() => Promise<void>) | undefined;
    import('@capacitor/app')
      .then(async ({ App: CapacitorApp }) => {
        const handle = await CapacitorApp.addListener('appUrlOpen', async ({ url }) => {
          if (!url || !url.includes('auth/callback')) return;
          try {
            const { Browser } = await import('@capacitor/browser');
            await Browser.close();
          } catch {
            // ignore browser close errors
          }
          const idx = url.indexOf('auth/callback');
          const suffix = url.slice(idx + 'auth/callback'.length);
          navigate(`/auth/callback${suffix}`, { replace: true });
        });
        removeListener = () => handle.remove();
      })
      .catch(() => {
        // non-Capacitor environment fallback
      });

    return () => {
      if (removeListener) void removeListener();
    };
  }, [navigate]);

  return (
    <AFKScreen>
      <NavigationTracker />
      <PWAStatusPrompt />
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
            className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl shadow-xl border backdrop-blur-md transition-all duration-300 max-w-sm sm:max-w-md ${
              t.visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 -translate-y-2'
            } ${
              t.type === 'success'
                ? 'bg-emerald-50/95 dark:bg-emerald-950/95 text-emerald-800 dark:text-emerald-200 border-emerald-200/50 dark:border-emerald-800/50'
                : t.type === 'error'
                ? 'bg-rose-50/95 dark:bg-rose-950/95 text-rose-800 dark:text-rose-200 border-rose-200/50 dark:border-rose-800/50'
                : t.type === 'loading'
                ? 'bg-blue-50/95 dark:bg-blue-950/95 text-blue-800 dark:text-blue-200 border-blue-200/50 dark:border-blue-800/50'
                : 'bg-white/95 dark:bg-gray-850/95 text-gray-800 dark:text-gray-200 border-gray-200/50 dark:border-gray-700/50'
            }`}
          >
            <span className="text-base flex-shrink-0 flex items-center justify-center">
              {t.type === 'success' ? '✅' : t.type === 'error' ? '❌' : t.type === 'loading' ? '⏳' : ''}
            </span>
            <div className="text-xs sm:text-sm font-medium pr-1 select-none break-all leading-snug">
              {resolveValue(t.message, t)}
            </div>
            {t.type !== 'loading' && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toast.dismiss(t.id);
                }}
                className="ml-2 p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-gray-400 hover:text-gray-600 dark:text-gray-400 dark:hover:text-gray-200 transition-all flex-shrink-0"
                aria-label="Close"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        )}
      </Toaster>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6, scale: 0.995 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.995 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="w-full h-full min-h-[100dvh] overflow-x-hidden"
        >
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
            <Route
              path="/tianyige"
              element={
                <Suspense fallback={<LazyLoadingFallback />}>
                  <TianyiGe />
                </Suspense>
              }
            />

            <Route path="/admin/dashboard" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />

            {/* 万物阁核心受保护业务页面 */}
            <Route path="/chat" element={<ProtectedRoute><ChatHome /></ProtectedRoute>} />
            <Route path="/chat/:roomId" element={<ProtectedRoute><ChatHome /></ProtectedRoute>} />
            <Route path="/private-chat/:targetPersonaId" element={<ProtectedRoute><ChatHome /></ProtectedRoute>} />
            <Route path="/voice-rooms" element={<ProtectedRoute><VoiceRooms /></ProtectedRoute>} />
            <Route path="/voice-room/:roomId" element={<ProtectedRoute><VoiceRoomDetail /></ProtectedRoute>} />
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
            <Route path="/crop" element={<ProtectedRoute><CropStudioPage /></ProtectedRoute>} />

            {/* 404 重定向 */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </motion.div>
      </AnimatePresence>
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
                        <AppContent />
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