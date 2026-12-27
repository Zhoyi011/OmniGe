// client/src/contexts/MaintenanceContext.tsx
// 全局维护模式上下文：Realtime 订阅 system_settings(maintenance) + 切回前台兜底拉取 + 角色分级实时拦截/解拦 + 房间自动销毁通知

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { useAppData } from './appDataContextShared';
import {
  DEFAULT_MAINTENANCE_CONFIG,
  MAINTENANCE_ACTIVATED_EVENT,
  MAINTENANCE_BYPASS_STORAGE_KEY,
  MAINTENANCE_TOGGLED_EVENT,
  isLandingPageRoute,
  shouldBlockForMaintenance,
  type MaintenanceConfig,
} from '../utils/maintenanceHelpers';
import {
  clearMaintenanceBypassFlag,
  fetchMaintenanceConfig,
  readCachedMaintenanceSnapshot,
  readMaintenanceBypassFlag,
  subscribeMaintenanceConfig,
  writeMaintenanceBypassFlag,
} from '../services/maintenanceService';

interface MaintenanceContextValue {
  config: MaintenanceConfig;
  loaded: boolean;
  isLandingRoute: boolean;
  bypassValid: boolean;
  isBlocked: boolean;
  blockReason: 'none' | 'guest' | 'user' | 'admin_disallowed';
  refreshConfig: () => Promise<MaintenanceConfig>;
  grantBypass: (durationMs?: number) => void;
  clearBypass: () => void;
  applyLocalConfig: (next: MaintenanceConfig) => void;
}

const MaintenanceContext = createContext<MaintenanceContextValue | null>(null);

export const MaintenanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const { isInitialized, isAuthenticated, userInfo } = useAppData();

  const [config, setConfig] = useState<MaintenanceConfig>(
    () => readCachedMaintenanceSnapshot() ?? { ...DEFAULT_MAINTENANCE_CONFIG }
  );
  const [loaded, setLoaded] = useState(false);
  const [bypassValid, setBypassValid] = useState<boolean>(() => readMaintenanceBypassFlag());

  const prevEnabledRef = useRef<boolean | null>(null);

  const emitActivatedIfTurnedOn = useCallback((next: MaintenanceConfig) => {
    const prev = prevEnabledRef.current;
    prevEnabledRef.current = next.enabled;
    // 仅在已知前态为 false -> true 或首次加载就发现已开启维护模式时通知房间清理
    if (next.enabled && prev !== true) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(MAINTENANCE_ACTIVATED_EVENT, {
            detail: { config: next, transitionedFromOff: prev === false },
          })
        );
      }
    }
  }, []);

  const applyLocalConfig = useCallback(
    (next: MaintenanceConfig) => {
      setConfig(next);
      setLoaded(true);
      emitActivatedIfTurnedOn(next);
    },
    [emitActivatedIfTurnedOn]
  );

  const refreshConfig = useCallback(async () => {
    const latest = await fetchMaintenanceConfig();
    setConfig(latest);
    setLoaded(true);
    setBypassValid(readMaintenanceBypassFlag());
    emitActivatedIfTurnedOn(latest);
    return latest;
  }, [emitActivatedIfTurnedOn]);

  const grantBypass = useCallback((durationMs = 24 * 60 * 60 * 1000) => {
    writeMaintenanceBypassFlag(durationMs);
    setBypassValid(true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MAINTENANCE_TOGGLED_EVENT));
    }
  }, []);

  const clearBypass = useCallback(() => {
    clearMaintenanceBypassFlag();
    setBypassValid(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MAINTENANCE_TOGGLED_EVENT));
    }
  }, []);

  // 初始拉取 + Realtime 订阅
  useEffect(() => {
    let active = true;
    void fetchMaintenanceConfig()
      .then((latest) => {
        if (!active) return;
        setConfig(latest);
        setLoaded(true);
        emitActivatedIfTurnedOn(latest);
      })
      .catch(() => {
        if (!active) return;
        setLoaded(true);
      });

    const unsubscribe = subscribeMaintenanceConfig((next) => {
      if (!active) return;
      setConfig(next);
      setLoaded(true);
      emitActivatedIfTurnedOn(next);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [emitActivatedIfTurnedOn]);

  // 切回前台 / 窗口聚焦 / 跨标签页通行凭证变化 / 自定义事件兜底拉取
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      void refreshConfig();
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === MAINTENANCE_BYPASS_STORAGE_KEY || e.key === null) {
        setBypassValid(readMaintenanceBypassFlag());
      }
    };

    const handleCustomToggle = () => {
      setBypassValid(readMaintenanceBypassFlag());
      void refreshConfig();
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(MAINTENANCE_TOGGLED_EVENT, handleCustomToggle);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(MAINTENANCE_TOGGLED_EVENT, handleCustomToggle);
    };
  }, [refreshConfig]);

  // 定期检查 24h 通行凭证是否过期，避免长期停留页面时凭证失效不拦截
  useEffect(() => {
    if (!config.enabled || !bypassValid) return undefined;
    const timer = window.setInterval(() => {
      const stillValid = readMaintenanceBypassFlag();
      if (!stillValid) {
        setBypassValid(false);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [bypassValid, config.enabled]);

  const isLandingRoute = isLandingPageRoute(location.pathname);

  const access = useMemo(() => {
    if (!isInitialized && isAuthenticated) {
      return { blocked: false, reason: 'none' as const };
    }
    return shouldBlockForMaintenance({
      pathname: location.pathname,
      config,
      role: userInfo?.role,
      isAuthenticated: Boolean(isAuthenticated && userInfo),
      bypassValid,
    });
  }, [bypassValid, config, isAuthenticated, isInitialized, location.pathname, userInfo]);

  const value = useMemo<MaintenanceContextValue>(
    () => ({
      config,
      loaded,
      isLandingRoute,
      bypassValid,
      isBlocked: access.blocked,
      blockReason: access.reason,
      refreshConfig,
      grantBypass,
      clearBypass,
      applyLocalConfig,
    }),
    [
      access.blocked,
      access.reason,
      applyLocalConfig,
      bypassValid,
      clearBypass,
      config,
      grantBypass,
      isLandingRoute,
      loaded,
      refreshConfig,
    ]
  );

  return <MaintenanceContext.Provider value={value}>{children}</MaintenanceContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useMaintenance(): MaintenanceContextValue {
  const ctx = useContext(MaintenanceContext);
  if (!ctx) {
    throw new Error('useMaintenance 必须在 MaintenanceProvider 内使用');
  }
  return ctx;
}
