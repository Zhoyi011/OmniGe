// client/src/contexts/MaintenanceContext.tsx
// 全局维护模式上下文：Realtime 订阅 system_settings(maintenance) + 切回前台兜底拉取 + 角色分级实时拦截/解拦 + 防初始化竞态/陈旧快照权威校验 + 房间自动销毁通知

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
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAppData } from './appDataContextShared';
import {
  DEFAULT_MAINTENANCE_CONFIG,
  MAINTENANCE_ACTIVATED_EVENT,
  MAINTENANCE_BYPASS_STORAGE_KEY,
  MAINTENANCE_TOGGLED_EVENT,
  buildMaintenanceRoleCheckKey,
  isAlwaysExemptMaintenanceRole,
  isLandingPageRoute,
  normalizeMaintenanceRole,
  resolveEffectiveMaintenanceRole,
  shouldBlockForMaintenance,
  shouldDeferMaintenanceCheck,
  type MaintenanceConfig,
  type NormalizedMaintenanceRole,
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
  isResolvingAccess: boolean;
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
  const { isInitialized, isAuthenticated, authSession, userInfo, refreshUserInfo } = useAppData();

  const [config, setConfig] = useState<MaintenanceConfig>(
    () => readCachedMaintenanceSnapshot() ?? { ...DEFAULT_MAINTENANCE_CONFIG }
  );
  const [loaded, setLoaded] = useState(false);
  const [bypassValid, setBypassValid] = useState<boolean>(() => readMaintenanceBypassFlag());
  const [toggleEpoch, setToggleEpoch] = useState(0);
  const [activationEpoch, setActivationEpoch] = useState(0);
  const [verifiedRoleState, setVerifiedRoleState] = useState<{
    userId: string;
    role: NormalizedMaintenanceRole;
    checkKey: string;
  } | null>(null);
  const [completedCheckKey, setCompletedCheckKey] = useState<string | null>(null);

  const prevEnabledRef = useRef<boolean | null>(null);
  const currentUserId = authSession?.user?.id || userInfo?._id || null;

  const emitActivatedIfTurnedOn = useCallback((next: MaintenanceConfig) => {
    const prev = prevEnabledRef.current;
    prevEnabledRef.current = next.enabled;
    // 仅在已知前态为 false -> true 或首次加载就发现已开启维护模式时通知房间清理
    if (next.enabled && prev === false) {
      setActivationEpoch((n) => n + 1);
    }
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
    setToggleEpoch((n) => n + 1);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MAINTENANCE_TOGGLED_EVENT));
    }
  }, []);

  const clearBypass = useCallback(() => {
    clearMaintenanceBypassFlag();
    setBypassValid(false);
    setToggleEpoch((n) => n + 1);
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
      setToggleEpoch((n) => n + 1);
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

  // 维护开启且已登录账号在前端缓存中非 owner/super_admin 时，向数据库做一次权威角色复核
  // 防止 localStorage 陈旧快照或角色刚提升时误拦 owner/admin
  const isLandingRoute = isLandingPageRoute(location.pathname);
  const cachedRoleNormalized = normalizeMaintenanceRole(userInfo?.role, Boolean(isAuthenticated));
  const needsAuthoritativeRoleCheck = Boolean(
    isSupabaseConfigured &&
      !isLandingRoute &&
      loaded &&
      config.enabled &&
      isInitialized &&
      isAuthenticated &&
      currentUserId &&
      !bypassValid &&
      !isAlwaysExemptMaintenanceRole(cachedRoleNormalized, true)
  );
  const roleCheckKey = buildMaintenanceRoleCheckKey({
    needsCheck: needsAuthoritativeRoleCheck,
    currentUserId,
    enabled: config.enabled,
    updatedAt: config.updatedAt,
    allowAdminDuringMaintenance: config.allow_admin_during_maintenance,
    toggleEpoch,
    activationEpoch,
  });

  useEffect(() => {
    if (!needsAuthoritativeRoleCheck || !currentUserId || !roleCheckKey) return undefined;
    if (completedCheckKey === roleCheckKey) return undefined;

    let active = true;
    void (async () => {
      try {
        const { data: profile, error } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', currentUserId)
          .maybeSingle();

        if (!active) return;

        if (!error && profile) {
          const freshRole = normalizeMaintenanceRole(profile.role, true);
          setVerifiedRoleState({
            userId: currentUserId,
            role: freshRole,
            checkKey: roleCheckKey,
          });
          // 若数据库中真实角色高于/不同于本地缓存（例如刚升为 owner/super_admin/admin），同步刷新全局用户信息
          if (freshRole !== cachedRoleNormalized) {
            void refreshUserInfo();
          }
        }
      } catch {
        // 复核失败时回退到现有状态，不阻断正常流程
      } finally {
        if (active) {
          setCompletedCheckKey(roleCheckKey);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [
    cachedRoleNormalized,
    completedCheckKey,
    currentUserId,
    needsAuthoritativeRoleCheck,
    refreshUserInfo,
    roleCheckKey,
  ]);

  const isVerifyingRole = Boolean(
    needsAuthoritativeRoleCheck && roleCheckKey && completedCheckKey !== roleCheckKey
  );

  const isResolvingAccess = shouldDeferMaintenanceCheck({
    isLandingRoute,
    maintenanceLoaded: loaded,
    configEnabled: config.enabled,
    isInitialized,
    isAuthenticated,
    hasUserInfo: Boolean(userInfo),
    isVerifyingRole,
  });

  const effectiveRole = resolveEffectiveMaintenanceRole({
    cachedRole: userInfo?.role,
    verifiedRole: verifiedRoleState?.role,
    verifiedUserId: verifiedRoleState?.userId,
    currentUserId,
    isAuthenticated,
  });

  const access = useMemo(() => {
    if (isResolvingAccess) {
      return { blocked: false, reason: 'none' as const };
    }
    return shouldBlockForMaintenance({
      pathname: location.pathname,
      config,
      role: effectiveRole,
      isAuthenticated,
      bypassValid,
    });
  }, [bypassValid, config, effectiveRole, isAuthenticated, isResolvingAccess, location.pathname]);

  const value = useMemo<MaintenanceContextValue>(
    () => ({
      config,
      loaded,
      isResolvingAccess,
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
      isResolvingAccess,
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
