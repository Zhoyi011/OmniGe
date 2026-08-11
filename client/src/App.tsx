// client/src/App.tsx

import React, { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';

// 💡 动态检测是否在 Capacitor APP 或本地 file:// 协议中运行，若是则使用 HashRouter，否则使用 BrowserRouter
const isCapacitor = typeof window !== 'undefined' && (
  (((window as any).Capacitor !== undefined || window.hasOwnProperty('Capacitor')) && 
   (window as any).Capacitor?.getPlatform && (window as any).Capacitor.getPlatform() !== 'web') ||
  window.location.protocol === 'file:'
);

const Router = isCapacitor ? HashRouter : BrowserRouter;
import { motion, AnimatePresence } from 'framer-motion';
import { ThemeProvider } from './contexts/ThemeContext';
import { AFKProvider } from './contexts/AFKContext';
import { FriendProvider } from './contexts/FriendContext';
import { AIChatProvider } from './contexts/AIChatContext';
import { LogoutProvider } from './contexts/LogoutContext';
import { WaveTransitionProvider } from './components/common/WaveTransition';
import { AFKScreen } from './components/common/AFKScreen';
import toast, { Toaster, resolveValue } from 'react-hot-toast';
import { AppDataProvider } from './contexts/AppDataContext';
import { WifiOff, RefreshCw, LogOut } from 'lucide-react';

// ============================================================
// ✅ 公开页面（直接导入）
// ============================================================
import LandingPage from './pages/LandingPage';
import Login from './components/auth/Login';
import Register from './components/auth/Register';
import InviteCode from './components/auth/InviteCode';
import PrivacyPolicy from './components/legal/PrivacyPolicy';
import TermsOfService from './components/legal/TermsOfService';
import MaintenancePage from './components/common/MaintenancePage';

// ============================================================
// ✅ 核心功能（直接导入）
// ============================================================
import ChatHome from './components/chat/ChatHome';
import PersonaManager from './components/persona/PersonaManager';
import PersonaDetail from './components/persona/PersonaDetail';
import PersonaCreate from './components/persona/PersonaCreate';
import Settings from './components/settings/Settings';

// 🛡️ [Token & State Protection] Override localStorage to automatically sync critical session state to sessionStorage
try {
  const originalSetItem = localStorage.setItem;
  const originalRemoveItem = localStorage.removeItem;
  const originalClear = localStorage.clear;

  const criticalKeys = ['token', 'lastUsedPersonaId', 'cached_current_persona', 'cached_user_info'];

  localStorage.setItem = function(key, value) {
    originalSetItem.call(localStorage, key, value);
    if (criticalKeys.includes(key)) {
      sessionStorage.setItem(key, value);
    }
  };

  localStorage.removeItem = function(key) {
    originalRemoveItem.call(localStorage, key);
    if (criticalKeys.includes(key)) {
      sessionStorage.removeItem(key);
    }
  };

  localStorage.clear = function() {
    originalClear.call(localStorage);
    criticalKeys.forEach(k => sessionStorage.removeItem(k));
  };

  // On page load, restore critical keys from sessionStorage to localStorage if missing
  criticalKeys.forEach(key => {
    const localVal = localStorage.getItem(key);
    const sessionVal = sessionStorage.getItem(key);
    if (!localVal && sessionVal) {
      originalSetItem.call(localStorage, key, sessionVal);
      console.log(`🛡️ [State Protection] Restored ${key} from sessionStorage`);
    } else if (localVal && !sessionVal) {
      sessionStorage.setItem(key, localVal);
    }
  });
} catch (e) {
  console.warn('🛡️ State protection initialization failed:', e);
}
import SearchPage from './components/common/SearchPage';
import Changelog from './components/common/Changelog';
import FeedbackPage from './components/feedback/FeedbackPage';
import MobileFeed from './components/feed/MobileFeed';
import MobileHome from './components/home/MobileHome';
import Shop from './components/shop/Shop';
import Inventory from './components/inventory/Inventory';
import Wallet from './components/wallet/Wallet';
import OnboardingWizard from './components/onboarding/OnboardingWizard';
import ActivityPage from './components/activity/ActivityPage';
import { EmojiManager } from './components/emoji/EmojiManager';
import GroupDetail from './components/chat/GroupDetail';
import GroupSettings from './components/chat/GroupSettings';
import RoomMembers from './components/chat/RoomMembers';
import PendingRequests from './components/chat/PendingRequests';
import { useResponsive } from './hooks/useResponsive';
import { socketService } from './services/socket';
import { pollingService } from './services/pollingService';
import { useUserBehaviorTracker } from './components/common/UserBehaviorTracker';

import { ChurchHallList } from './components/wedding/ChurchHallList';

// ============================================================
// ✅ 墨香阁小说（直接导入）
// ============================================================
import NovelHome from './pages/novel/NovelHome';
import NovelMobileHome from './pages/novel/NovelMobileHome';
import AuthorDashboard from './pages/novel/AuthorDashboard';
import NovelCreate from './pages/novel/NovelCreate';
import NovelEdit from './pages/novel/NovelEdit';
import ChapterManage from './pages/novel/ChapterManage';
import ChapterEdit from './pages/novel/ChapterEdit';
import MyFavorites from './pages/novel/MyFavorites';
import MyFollows from './pages/novel/MyFollows';
import UserProfile from './pages/novel/UserProfile';
import AdminApplications from './pages/admin/AdminApplications';
import AdminDashboard from './pages/admin/AdminDashboard';

// ============================================================
// ✅ 语音房功能
// ============================================================
import { VoiceRooms } from './pages/voice/VoiceRooms';
import { VoiceRoomDetail } from './pages/voice/VoiceRoomDetail';

// ============================================================
// ✅ 天仪阁 - 懒加载（首屏不加载）
// ============================================================
const TianyiGe = lazy(() => import('./pages/tianyige/TianyiGe'));

// ============================================================
// ✅ 懒加载加载中占位组件
// ============================================================
const LazyLoadingFallback: React.FC = () => (
  <div className="min-h-screen bg-gradient-to-br from-gray-900 to-gray-800 flex items-center justify-center">
    <div className="text-center">
      <div className="w-12 h-12 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
      <p className="text-white/60 text-lg animate-pulse">宇宙加载中...</p>
    </div>
  </div>
);

const API_BASE = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_BASE || '/api';

// ============================================================
// ✅ 维护模式检测 Hook（天仪阁跳过）
// ============================================================
const useMaintenanceCheck = () => {
  const location = useLocation();
  const isTianyiGe = location.pathname === '/tianyige';
  
  const [isMaintenance, setIsMaintenance] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maintenanceEndTime, setMaintenanceEndTime] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [userRole, setUserRole] = useState<string | null>(null);

  const checkMaintenance = useCallback(async () => {
    // ✅ 天仪阁跳过维护检查
    if (isTianyiGe) {
      setChecking(false);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/admin/maintenance/status`);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();

      // 判断是否非 JSON 响应（服务器未就绪或未返回 API 数据）
      if (!contentType.includes('application/json') || text.includes('Starting Server') || text.includes('<!doctype html>') || text.includes('<html')) {
        setIsMaintenance(false);
        setChecking(false);
        return;
      }

      let data: any = {};
      try {
        data = JSON.parse(text);
      } catch (e) {
        setIsMaintenance(false);
        setChecking(false);
        return;
      }
      
      const token = localStorage.getItem('token');
      const bypassToken = localStorage.getItem('maintenance_bypass_token');
      let role = null;
      if (token && !isTianyiGe) {
        try {
          const userRes = await fetch(`${API_BASE}/auth/me`, {
            headers: {
              'Authorization': `Bearer ${token}`,
              ...(bypassToken && { 'x-maintenance-bypass-token': bypassToken })
            }
          });
          if (userRes.ok) {
            const userContentType = (userRes.headers.get('content-type') || '').toLowerCase();
            const userText = await userRes.text();
            if (userContentType.includes('application/json') && !userText.includes('Starting Server') && !userText.includes('<html')) {
              const userData = JSON.parse(userText);
              role = userData.role;
              setUserRole(role);
            }
          }
        } catch (e) {}
      }
      
      const isSuperAdmin = role === 'owner' || role === 'super_admin';
      
      if (data.maintenanceMode && !isSuperAdmin && !bypassToken) {
        setIsMaintenance(true);
        setMaintenanceMessage(data.message);
        setMaintenanceEndTime(data.endTime);
      } else {
        setIsMaintenance(false);
      }
    } catch (error) {
      console.warn('检查维护状态失败:', error);
      setIsMaintenance(false);
    } finally {
      setChecking(false);
    }
  }, [isTianyiGe]);

  useEffect(() => {
    checkMaintenance();
    if (isTianyiGe) return;
    
    const interval = setInterval(checkMaintenance, 30000);
    
    const onMaintenanceStatusChanged = (data: any) => {
      console.log('🔔 [Socket] Received maintenance_status_changed event:', data);
      checkMaintenance();
    };
    
    socketService.on('maintenance_status_changed', onMaintenanceStatusChanged);
    const handleMaintenanceToggle = () => checkMaintenance();
    window.addEventListener('maintenanceToggled', handleMaintenanceToggle);
    
    return () => {
      clearInterval(interval);
      socketService.off('maintenance_status_changed', onMaintenanceStatusChanged);
      window.removeEventListener('maintenanceToggled', handleMaintenanceToggle);
    };
  }, [checkMaintenance, isTianyiGe]);

  return { isMaintenance, maintenanceMessage, maintenanceEndTime, checking, userRole, checkMaintenance };
};

// ============================================================
// ✅ 受保护路由组件（天仪阁跳过额外请求）
// ============================================================
let cachedAuthState: {
  token: string;
  isAuthenticated: boolean;
  hasAccess: boolean;
  onboarded: boolean;
  hasApprovedPersona: boolean;
} | null = null;

const ProtectedRoute: React.FC<{ 
  children: React.ReactNode;
  skipExtra?: boolean;
}> = ({ children, skipExtra = false }) => {
  const currentToken = localStorage.getItem('token');
  const hasValidCache = !!(cachedAuthState && currentToken && cachedAuthState.token === currentToken && cachedAuthState.isAuthenticated);

  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(
    hasValidCache ? cachedAuthState!.isAuthenticated : null
  );
  const [hasAccess, setHasAccess] = useState<boolean | null>(
    hasValidCache ? cachedAuthState!.hasAccess : null
  );
  const [loading, setLoading] = useState(!hasValidCache);
  const [connectionError, setConnectionError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [needOnboardingRedirect, setNeedOnboardingRedirect] = useState(false);
  const location = useLocation();

  useEffect(() => {
    let isMounted = true;
    
    const checkAuth = async () => {
      const token = localStorage.getItem('token');
      
      if (!token) {
        cachedAuthState = null;
        if (isMounted) {
          setIsAuthenticated(false);
          setHasAccess(false);
          setLoading(false);
        }
        return;
      }

      // 仅在完全没有缓存时才开启全屏 loading，防止路由切换闪烁“验证中...”
      if (!cachedAuthState || cachedAuthState.token !== token) {
        if (isMounted) {
          setLoading(true);
          setConnectionError(false);
        }
      }

      try {
        let response;
        try {
          response = await fetch(`${API_BASE}/auth/me`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
        } catch (fetchError) {
          console.warn('连接服务器失败:', fetchError);
          if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
            setConnectionError(true);
            setLoading(false);
          }
          return;
        }

        if (!response.ok) {
          if (response.status >= 500) {
            console.warn('❌ 服务器返回 5xx 错误，可能是临时故障');
            if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
              setConnectionError(true);
              setLoading(false);
            }
            return;
          }

          console.log('🔄 Token 无效，尝试刷新...');
          try {
            let refreshRes;
            try {
              refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` }
              });
            } catch (refreshFetchError) {
              console.warn('刷新 Token 时连接服务器失败:', refreshFetchError);
              if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
                setConnectionError(true);
                setLoading(false);
              }
              return;
            }
            
            if (refreshRes.ok) {
              const refreshData = await refreshRes.json();
              localStorage.setItem('token', refreshData.token);
              console.log('✅ Token 刷新成功');
              
              let retryRes;
              try {
                retryRes = await fetch(`${API_BASE}/auth/me`, {
                  headers: { 'Authorization': `Bearer ${refreshData.token}` }
                });
              } catch (retryFetchError) {
                console.warn('重试验证时连接服务器失败:', retryFetchError);
                if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
                  setConnectionError(true);
                  setLoading(false);
                }
                return;
              }
              
              if (retryRes.ok) {
                const userData = await retryRes.json();
                if (userData.hasAccess && isMounted) {
                  cachedAuthState = {
                    token: refreshData.token,
                    isAuthenticated: true,
                    hasAccess: true,
                    onboarded: !!userData.onboarded,
                    hasApprovedPersona: !!userData.hasApprovedPersona
                  };
                  setIsAuthenticated(true);
                  setHasAccess(true);
                  
                  const isPublicOrOnboarding = ['/', '/login', '/register', '/invite', '/privacy', '/terms', '/moxiangge', '/tianyige', '/onboarding'].includes(location.pathname);
                  if (!isPublicOrOnboarding && (!userData.onboarded || !userData.hasApprovedPersona)) {
                    setNeedOnboardingRedirect(true);
                  } else {
                    setNeedOnboardingRedirect(false);
                  }
                  
                  setLoading(false);
                  return;
                }
              } else if (retryRes.status >= 500) {
                if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
                  setConnectionError(true);
                  setLoading(false);
                }
                return;
              }
            } else if (refreshRes.status >= 500) {
              if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
                setConnectionError(true);
                setLoading(false);
              }
              return;
            }
          } catch (refreshError) {
            console.warn('Token 刷新失败:', refreshError);
          }
          
          cachedAuthState = null;
          localStorage.removeItem('token');
          localStorage.removeItem('lastUsedPersonaId');
          if (isMounted) {
            setIsAuthenticated(false);
            setHasAccess(false);
            setLoading(false);
          }
          return;
        }

        const userData = await response.json();
        
        if (!userData.hasAccess) {
          console.warn('⚠️ 用户没有访问权限');
          cachedAuthState = null;
          localStorage.removeItem('token');
          localStorage.removeItem('lastUsedPersonaId');
          if (isMounted) {
            setIsAuthenticated(false);
            setHasAccess(false);
            setLoading(false);
          }
          return;
        }

        if (isMounted) {
          cachedAuthState = {
            token,
            isAuthenticated: true,
            hasAccess: true,
            onboarded: !!userData.onboarded,
            hasApprovedPersona: !!userData.hasApprovedPersona
          };
          setIsAuthenticated(true);
          setHasAccess(true);
          
          const isPublicOrOnboarding = ['/', '/login', '/register', '/invite', '/privacy', '/terms', '/moxiangge', '/tianyige', '/onboarding'].includes(location.pathname);
          if (!isPublicOrOnboarding && (!userData.onboarded || !userData.hasApprovedPersona)) {
            setNeedOnboardingRedirect(true);
          } else {
            setNeedOnboardingRedirect(false);
          }
        }
      } catch (error) {
        console.warn('认证检查失败:', error);
        if (isMounted && (!cachedAuthState || cachedAuthState.token !== token)) {
          setIsAuthenticated(false);
          setHasAccess(false);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    checkAuth();
    
    return () => {
      isMounted = false;
    };
  }, [retryCount]);

  if (connectionError) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-950 via-slate-900 to-indigo-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900/80 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl text-center">
          <div className="w-16 h-16 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-full flex items-center justify-center mx-auto mb-6">
            <WifiOff className="w-8 h-8" />
          </div>
          
          <h2 className="text-xl sm:text-2xl font-bold text-slate-100 mb-3 tracking-tight">
            网络连接异常 / 服务器未就绪
          </h2>
          
          <p className="text-slate-400 text-sm leading-relaxed mb-6 text-left sm:text-center">
            系统当前无法与星穹服务器建立稳定连接（可能是本地 network 波动，或后端服务器正在加载启动）。
            <span className="block mt-2 text-rose-400/90 font-medium">
              💡 别担心！为了保障您的本地数据与账号安全，我们已禁用“强制登出”机制。您的账号数据及万物之权安全无虞。
            </span>
          </p>
          
          <div className="space-y-3">
            <button
              onClick={() => setRetryCount(prev => prev + 1)}
              className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white font-medium rounded-xl transition duration-200 shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              立即重试连接
            </button>
            
            <button
              onClick={() => {
                if (window.confirm('您确定要退出登录吗？退出登录会清除当前设备的 Token 缓存。')) {
                  localStorage.removeItem('token');
                  localStorage.removeItem('lastUsedPersonaId');
                  window.location.reload();
                }
              }}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700/80 active:bg-slate-800/50 text-slate-400 hover:text-slate-200 text-sm font-medium rounded-xl transition duration-200 flex items-center justify-center gap-2 border border-slate-700/50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              退出登录 / 切换账号
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 to-gray-800 flex items-center justify-center">
        <div className="text-white/60 text-lg animate-pulse">验证中...</div>
      </div>
    );
  }

  if (!isAuthenticated || !hasAccess) {
    localStorage.removeItem('token');
    localStorage.removeItem('lastUsedPersonaId');
    const redirectTarget = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirectTarget}`} replace />;
  }

  if (needOnboardingRedirect) {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
};

// ============================================================
// AppContent
// ============================================================
function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const isTianyiGe = location.pathname === '/tianyige';
  
  // Track user behavior page duration
  useUserBehaviorTracker();

  // 📡 监听 Capacitor Deep Link 原生跳转
  useEffect(() => {
    if (!isCapacitor) return;

    let activeListener: any = null;

    const setupDeepLink = async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        
        // 应用程序接收到了 Deep Link URL 的事件
        activeListener = await CapApp.addListener('appUrlOpen', (event: { url: string }) => {
          console.log('📡 [DeepLink] 收到原生跳转 URL:', event.url);
          
          const urlStr = event.url;
          if (!urlStr) return;
          
          // 强化解析：支持 custom-scheme://path?query 以及 universal link (https)
          try {
            let parsedPath = '';
            let query = '';
            
            if (urlStr.includes('://')) {
              const part = urlStr.split('://')[1] || '';
              const firstSlashIdx = part.indexOf('/');
              if (firstSlashIdx !== -1) {
                const rest = part.substring(firstSlashIdx);
                const [p, q] = rest.split('?');
                parsedPath = p;
                query = q || '';
              } else {
                const [p, q] = part.split('?');
                parsedPath = p;
                query = q || '';
              }
            } else {
              const url = new URL(urlStr);
              parsedPath = url.pathname;
              query = url.search.substring(1);
            }
            
            // 规范化路径
            let cleanPath = parsedPath.startsWith('/') ? parsedPath : '/' + parsedPath;
            // 如果是在 hash 路由模式下，移除多余的 /app 等宿主前缀
            if (cleanPath.startsWith('/app/')) {
              cleanPath = cleanPath.substring(4);
            }
            
            console.log(`📡 [DeepLink] 解析完成 -> 目标路径: ${cleanPath} | 参数: ${query || '无'}`);
            
            if (query) {
              navigate(`${cleanPath}?${query}`);
            } else {
              navigate(cleanPath);
            }
          } catch (err) {
            console.error('📡 [DeepLink] 链接深度解析失败:', err);
          }
        });
      } catch (err) {
        console.error('📡 [DeepLink] 初始化失败:', err);
      }
    };

    setupDeepLink();

    return () => {
      if (activeListener && activeListener.remove) {
        activeListener.remove();
      }
    };
  }, [navigate]);
  
  const { isMaintenance, maintenanceMessage, maintenanceEndTime, checking, checkMaintenance } = useMaintenanceCheck();
  const { isMobile } = useResponsive();
  const [theme, setTheme] = React.useState(() => {
    const saved = localStorage.getItem('theme');
    if (saved) return saved;
    return 'light';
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
    const checkDataSaver = () => {
      const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
      const isSaveData = conn?.saveData === true;
      const isCellular = conn?.type === 'cellular' || ['2g', '3g', '4g'].includes(conn?.effectiveType);
      const userPreference = localStorage.getItem('dataSaverEnabled') === 'true';
      const enableDataSaver = isSaveData || userPreference || (isMobile && isCellular);

      pollingService.setDataSaverMode(enableDataSaver);

      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SET_DATA_SAVER',
          enabled: enableDataSaver
        });
      }
    };

    checkDataSaver();
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    if (conn) {
      conn.addEventListener('change', checkDataSaver);
      return () => conn.removeEventListener('change', checkDataSaver);
    }
  }, [isMobile]);

  useEffect(() => {
    const handleShowToast = (e: CustomEvent) => {
      toast.error(e.detail.message);
    };
    window.addEventListener('showToast', handleShowToast as EventListener);
    return () => window.removeEventListener('showToast', handleShowToast as EventListener);
  }, []);

  // ✅ 天仪阁跳过维护检查等待
  if (!isTianyiGe && checking) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 to-gray-800 flex items-center justify-center">
        <div className="text-white/60 text-lg animate-pulse">加载中...</div>
      </div>
    );
  }

  const isAuthPage = location.pathname === '/login' || location.pathname === '/register' || (location.pathname === '/' && !localStorage.getItem('token'));
  const hasBypassToken = Boolean(localStorage.getItem('maintenance_bypass_token'));

  // ✅ 天仪阁与登录/注册页面绝对跳过维护模式遮罩，且持 24h Passcode 的用户直接正常访问
  if (!isTianyiGe && !isAuthPage && !hasBypassToken && isMaintenance) {
    return <MaintenancePage message={maintenanceMessage} endTime={maintenanceEndTime} onAdminLoginSuccess={checkMaintenance} />;
  }

  return (
    <AFKScreen>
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
          className="w-full h-full min-h-screen"
        >
          <Routes location={location}>
        {/* ==========================================================
        公开页面
        ========================================================== */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/invite" element={<InviteCode />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<TermsOfService />} />
        
        {/* ==========================================================
        ✅ 墨香阁小说 - 公开访问（不需要登录）
        ========================================================== */}
        <Route path="/moxiangge" element={isMobile ? <NovelMobileHome /> : <NovelHome />} />
        
        {/* ==========================================================
        ✅ 天仪阁 - 公开访问（不需要登录）
        ========================================================== */}
        <Route path="/tianyige" element={
          <Suspense fallback={<LazyLoadingFallback />}>
            <TianyiGe />
          </Suspense>
        } />
        
        {/* ==========================================================
        墨香阁 - 需要登录的页面
        ========================================================== */}
        <Route path="/author/dashboard" element={
          <ProtectedRoute>
            <AuthorDashboard />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/create" element={
          <ProtectedRoute>
            <NovelCreate />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/edit/:novelId" element={
          <ProtectedRoute>
            <NovelEdit />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/:novelId/chapters" element={
          <ProtectedRoute>
            <ChapterManage />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/chapter/create/:novelId" element={
          <ProtectedRoute>
            <ChapterEdit />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/chapter/edit/:chapterId" element={
          <ProtectedRoute>
            <ChapterEdit />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/favorites" element={
          <ProtectedRoute>
            <MyFavorites />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/follows" element={
          <ProtectedRoute>
            <MyFollows />
          </ProtectedRoute>
        } />
        
        <Route path="/moxiangge/author/:personaId" element={
          <ProtectedRoute>
            <UserProfile />
          </ProtectedRoute>
        } />
        
        <Route path="/admin/applications" element={
          <ProtectedRoute>
            <AdminApplications />
          </ProtectedRoute>
        } />

        <Route path="/admin/dashboard" element={
          <ProtectedRoute>
            <AdminDashboard />
          </ProtectedRoute>
        } />

        {/* ==========================================================
        万物阁核心功能 - 需要登录
        ========================================================== */}
        <Route path="/chat" element={
          <ProtectedRoute>
            <ChatHome />
          </ProtectedRoute>
        } />
        <Route path="/chat/:roomId" element={
          <ProtectedRoute>
            <ChatHome />
          </ProtectedRoute>
        } />
        <Route path="/private-chat/:targetPersonaId" element={
          <ProtectedRoute>
            <ChatHome />
          </ProtectedRoute>
        } />
        
        <Route path="/voice-rooms" element={
          <ProtectedRoute>
            <VoiceRooms />
          </ProtectedRoute>
        } />
        
        <Route path="/voice-room/:roomId" element={
          <ProtectedRoute>
            <VoiceRoomDetail />
          </ProtectedRoute>
        } />

        <Route path="/wedding" element={
          <ProtectedRoute>
            <ChurchHallList />
          </ProtectedRoute>
        } />
        
        <Route path="/wedding/:id" element={
          <ProtectedRoute>
            <ChurchHallList />
          </ProtectedRoute>
        } />
        
        <Route path="/persona" element={
          <ProtectedRoute>
            <PersonaManager />
          </ProtectedRoute>
        } />
        
        <Route path="/persona/create" element={
          <ProtectedRoute>
            <PersonaCreate />
          </ProtectedRoute>
        } />
        
        <Route path="/persona/:personaId" element={
          <ProtectedRoute>
            <PersonaDetail />
          </ProtectedRoute>
        } />
              
        <Route path="/settings" element={
          <ProtectedRoute>
            <Settings />
          </ProtectedRoute>
        } />
        
        <Route path="/search" element={
          <ProtectedRoute>
            <SearchPage />
          </ProtectedRoute>
        } />
        
        <Route path="/changelog" element={
          <ProtectedRoute>
            <Changelog />
          </ProtectedRoute>
        } />
        
        <Route path="/feedback" element={
          <ProtectedRoute>
            <FeedbackPage />
          </ProtectedRoute>
        } />
        
        <Route path="/feed" element={
          <ProtectedRoute>
            <MobileFeed />
          </ProtectedRoute>
        } />
        
        <Route path="/home" element={
          <ProtectedRoute>
            <MobileHome />
          </ProtectedRoute>
        } />

        <Route path="/shop" element={
          <ProtectedRoute>
            <Shop />
          </ProtectedRoute>
        } />

        <Route path="/inventory" element={
          <ProtectedRoute>
            <Inventory />
          </ProtectedRoute>
        } />

        <Route path="/wallet" element={
          <ProtectedRoute>
            <Wallet />
          </ProtectedRoute>
        } />

        <Route path="/activity" element={
          <ProtectedRoute>
            <ActivityPage />
          </ProtectedRoute>
        } />

        <Route path="/emojis" element={
          <ProtectedRoute>
            <EmojiManager />
          </ProtectedRoute>
        } />

        <Route path="/onboarding" element={
          <ProtectedRoute>
            <OnboardingWizard />
          </ProtectedRoute>
        } />

        <Route path="/group/:roomId" element={
          <ProtectedRoute>
            <GroupDetail />
          </ProtectedRoute>
        } />

        <Route path="/group/:roomId/settings" element={
          <ProtectedRoute>
            <GroupSettings />
          </ProtectedRoute>
        } />

        <Route path="/room/:roomId/members" element={
          <ProtectedRoute>
            <RoomMembers />
          </ProtectedRoute>
        } />

        <Route path="/room/:roomId/pending" element={
          <ProtectedRoute>
            <PendingRequests />
          </ProtectedRoute>
        } />

        {/* 404 重定向 */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
        </motion.div>
      </AnimatePresence>
    </AFKScreen>
  );
}

// ============================================================
// App
// ============================================================
function App() {
  return (
    <ThemeProvider>
      <AFKProvider>
        <AppDataProvider>     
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
        </AppDataProvider>
      </AFKProvider>
    </ThemeProvider>
  );
}

export default App;