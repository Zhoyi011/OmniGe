// client/src/components/common/NavigationTracker.tsx
import React, { useEffect } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useAppData } from '../../contexts/appDataContextShared';
import { isCapacitorNative } from '../../lib/supabase';
import { resolveCapacitorPlugin } from '../../utils/capacitorBridge';
import {
  commitSmartBack,
  getMinimizedRoomPath,
  getRoomLobbyFallbackFromPath,
  isRoomClosedPath,
  recordNavigation,
  resolveSmartBackTarget,
} from '../../utils/navigationHistory';
import { recordClientLog } from '../../services/clientLogService';

const ROOT_EXIT_PATHS = new Set(['/chat', '/', '/login', '/home']);

export const NavigationTracker: React.FC = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const { isAuthenticated } = useAppData();

  // 记录每一次路由变化到智能回退栈与诊断日志（并拦截已解散或已缩小房间的回跳）
  useEffect(() => {
    const cleanPath =
      location.pathname.length > 1 && location.pathname.endsWith('/')
        ? location.pathname.slice(0, -1)
        : location.pathname;

    if (navigationType === 'POP') {
      if (isRoomClosedPath(cleanPath)) {
        const lobby = getRoomLobbyFallbackFromPath(cleanPath) || (isAuthenticated ? '/chat' : '/');
        navigate(lobby, { replace: true });
        return;
      }
      const minimizedPath = getMinimizedRoomPath();
      if (minimizedPath && cleanPath === minimizedPath) {
        const resolution = resolveSmartBackTarget(
          location.pathname,
          location.search,
          isAuthenticated,
          getRoomLobbyFallbackFromPath(cleanPath) || undefined
        );
        commitSmartBack(resolution);
        navigate(resolution.target, { replace: true });
        return;
      }
    }

    recordNavigation(location.pathname, location.search, navigationType);
    recordClientLog({
      level: 'info',
      module: 'router',
      message: `${navigationType} -> ${location.pathname}${location.search}`,
      route: {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
    });
  }, [isAuthenticated, location.pathname, location.search, location.hash, navigationType, navigate]);

  // Capacitor Android 物理返回键智能接入
  useEffect(() => {
    if (!isCapacitorNative()) return;

    let disposed = false;
    let removeListener: (() => Promise<void>) | undefined;
    void resolveCapacitorPlugin<{
      addListener: (
        event: 'backButton',
        cb: (data: { canGoBack: boolean }) => void
      ) => Promise<{ remove: () => Promise<void> }>;
      exitApp: () => Promise<void>;
    }>({
      pluginName: 'App',
      scope: '@capacitor',
      packageName: 'app',
      exportKey: 'App',
    }).then(async (CapacitorApp) => {
      if (!CapacitorApp || disposed) return;
      try {
        const handle = await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
          const cleanPath =
            location.pathname.length > 1 && location.pathname.endsWith('/')
              ? location.pathname.slice(0, -1)
              : location.pathname;

          // 如果当前位于主根页且已无栈内层级，交由原生默认行为或退出确认
          if (ROOT_EXIT_PATHS.has(cleanPath)) {
            if (canGoBack) {
              window.history.back();
            } else {
              void CapacitorApp.exitApp();
            }
            return;
          }

          const resolution = resolveSmartBackTarget(
            location.pathname,
            location.search,
            isAuthenticated
          );
          commitSmartBack(resolution);
          navigate(resolution.target, { replace: resolution.strategy === 'fallback' });
        });
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          removeListener = () => handle.remove();
        }
      } catch {
        // non-Capacitor fallback
      }
    });

    return () => {
      disposed = true;
      if (removeListener) void removeListener();
    };
  }, [location.pathname, location.search, isAuthenticated, navigate]);

  return null;
};

export default NavigationTracker;
