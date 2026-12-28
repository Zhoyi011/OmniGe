// client/src/utils/maintenanceHelpers.ts
// 维护模式纯逻辑：配置规范化、角色分级放行、Landing Page 白名单、24h 通行凭证校验、倒计时与格式化

export const MAINTENANCE_REALTIME_CHANNEL = 'omnige-maintenance-mode';
export const MAINTENANCE_SETTING_KEY = 'maintenance';
export const MAINTENANCE_BYPASS_STORAGE_KEY = 'admin_maintenance_bypass_until';
export const MAINTENANCE_SNAPSHOT_STORAGE_KEY = 'omnige_maintenance_snapshot_v1';
export const MAINTENANCE_ACTIVATED_EVENT = 'omnige:maintenance-activated';
export const MAINTENANCE_TOGGLED_EVENT = 'maintenanceToggled';
export const DEFAULT_MAINTENANCE_MESSAGE = '系统正在常规巡检中，请稍后再试。';

export type NormalizedMaintenanceRole = 'owner' | 'super_admin' | 'admin' | 'user' | 'guest';

export interface MaintenanceConfig {
  enabled: boolean;
  message: string;
  estimatedEnd: string | null;
  allow_admin_during_maintenance: boolean;
  updatedAt: string | null;
}

export const DEFAULT_MAINTENANCE_CONFIG: MaintenanceConfig = {
  enabled: false,
  message: DEFAULT_MAINTENANCE_MESSAGE,
  estimatedEnd: null,
  allow_admin_during_maintenance: true,
  updatedAt: null,
};

export interface MaintenanceAccessResult {
  blocked: boolean;
  reason: 'none' | 'guest' | 'user' | 'admin_disallowed';
}

export interface MaintenanceCountdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
}

export function normalizeMaintenanceRole(
  role: unknown,
  isAuthenticated: boolean
): NormalizedMaintenanceRole {
  if (!isAuthenticated) return 'guest';
  const raw = typeof role === 'string' ? role.trim().toLowerCase() : '';
  if (raw === 'owner') return 'owner';
  if (raw === 'super_admin' || raw === 'superadmin' || raw === 'super-admin') {
    return 'super_admin';
  }
  if (raw === 'admin') return 'admin';
  return 'user';
}

export function isAlwaysExemptMaintenanceRole(role: unknown, isAuthenticated: boolean): boolean {
  const normalized = normalizeMaintenanceRole(role, isAuthenticated);
  return normalized === 'owner' || normalized === 'super_admin';
}

export function shouldDeferMaintenanceCheck(params: {
  isLandingRoute: boolean;
  maintenanceLoaded: boolean;
  configEnabled: boolean;
  isInitialized: boolean;
  isAuthenticated: boolean;
  hasUserInfo: boolean;
  isVerifyingRole?: boolean;
}): boolean {
  if (params.isLandingRoute) return false;
  if (!params.maintenanceLoaded) return true;
  if (!params.configEnabled) return false;
  if (!params.isInitialized) return true;
  if (params.isAuthenticated && !params.hasUserInfo) return true;
  if (params.isAuthenticated && params.isVerifyingRole) return true;
  return false;
}

export function resolveEffectiveMaintenanceRole(params: {
  cachedRole: unknown;
  verifiedRole?: unknown;
  verifiedUserId?: string | null;
  currentUserId?: string | null;
  isAuthenticated: boolean;
}): NormalizedMaintenanceRole {
  if (!params.isAuthenticated) return 'guest';
  const hasMatchedVerifiedRole =
    Boolean(params.currentUserId) &&
    params.verifiedUserId === params.currentUserId &&
    typeof params.verifiedRole === 'string' &&
    params.verifiedRole.trim().length > 0;
  return normalizeMaintenanceRole(
    hasMatchedVerifiedRole ? params.verifiedRole : params.cachedRole,
    true
  );
}

export function buildMaintenanceRoleCheckKey(params: {
  needsCheck: boolean;
  currentUserId?: string | null;
  enabled: boolean;
  updatedAt?: string | null;
  allowAdminDuringMaintenance: boolean;
  toggleEpoch: number;
  activationEpoch: number;
}): string | null {
  if (!params.needsCheck || !params.currentUserId) return null;
  return `${params.currentUserId}:${params.enabled ? 1 : 0}:${params.updatedAt ?? 'default'}:${params.allowAdminDuringMaintenance ? 1 : 0}:${params.toggleEpoch}:${params.activationEpoch}`;
}

export function normalizeMaintenanceConfig(raw: unknown): MaintenanceConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MAINTENANCE_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = Boolean(obj.enabled);
  const rawMessage = typeof obj.message === 'string' ? obj.message.trim() : '';
  const message = rawMessage || DEFAULT_MAINTENANCE_MESSAGE;

  let estimatedEnd: string | null = null;
  if (typeof obj.estimatedEnd === 'string' && obj.estimatedEnd.trim()) {
    const parsed = Date.parse(obj.estimatedEnd);
    if (Number.isFinite(parsed)) {
      estimatedEnd = new Date(parsed).toISOString();
    }
  }

  // 优先读取新字段 allow_admin_during_maintenance，向下兼容旧字段 exemptAdmin，默认为 true
  let allowAdmin = true;
  if (typeof obj.allow_admin_during_maintenance === 'boolean') {
    allowAdmin = obj.allow_admin_during_maintenance;
  } else if (typeof obj.exemptAdmin === 'boolean') {
    allowAdmin = obj.exemptAdmin;
  }

  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim() : null;

  return {
    enabled,
    message,
    estimatedEnd,
    allow_admin_during_maintenance: allowAdmin,
    updatedAt,
  };
}

export function isLandingPageRoute(pathname: string): boolean {
  const clean = (pathname || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  return (
    clean === '/' ||
    clean === '/download' ||
    clean === '/app/download' ||
    clean === '/privacy' ||
    clean === '/terms'
  );
}

export function hasValidMaintenanceBypass(rawUntil: string | null | undefined, now = Date.now()): boolean {
  if (!rawUntil) return false;
  const until = Number(rawUntil);
  return Number.isFinite(until) && until > now;
}

export function shouldBlockForMaintenance(params: {
  pathname: string;
  config: MaintenanceConfig;
  role: unknown;
  isAuthenticated: boolean;
  bypassValid: boolean;
}): MaintenanceAccessResult {
  if (!params.config.enabled) {
    return { blocked: false, reason: 'none' };
  }

  // Landing Pages 始终放行
  if (isLandingPageRoute(params.pathname)) {
    return { blocked: false, reason: 'none' };
  }

  const role = normalizeMaintenanceRole(params.role, params.isAuthenticated);

  // owner 与 super_admin 始终放行
  if (role === 'owner' || role === 'super_admin') {
    return { blocked: false, reason: 'none' };
  }

  // admin 依据后台「允许 Admin 在维护期间访问」开关决定是否放行
  if (role === 'admin') {
    if (params.config.allow_admin_during_maintenance) {
      return { blocked: false, reason: 'none' };
    }
    return params.bypassValid
      ? { blocked: false, reason: 'none' }
      : { blocked: true, reason: 'admin_disallowed' };
  }

  // 24h 维护通行密码白名单
  if (params.bypassValid) {
    return { blocked: false, reason: 'none' };
  }

  return {
    blocked: true,
    reason: role === 'guest' ? 'guest' : 'user',
  };
}

export function computeMaintenanceCountdown(
  estimatedEnd: string | null | undefined,
  now = Date.now()
): MaintenanceCountdown | null {
  if (!estimatedEnd) return null;
  const endMs = Date.parse(estimatedEnd);
  if (!Number.isFinite(endMs)) return null;
  const diff = endMs - now;
  if (diff <= 0) return null;

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);

  return { days, hours, minutes, seconds, totalMs: diff };
}

export function format24HourDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}
