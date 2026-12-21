// client/src/services/maintenanceService.ts
// 维护模式云端服务：读取/保存配置、Realtime 订阅、通行密码 RPC 校验、维护期全量房间销毁（幂等）

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { readSystemSetting, upsertSystemSetting } from '../utils/systemSettings';
import {
  DEFAULT_MAINTENANCE_CONFIG,
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_BYPASS_STORAGE_KEY,
  MAINTENANCE_REALTIME_CHANNEL,
  MAINTENANCE_SETTING_KEY,
  MAINTENANCE_SNAPSHOT_STORAGE_KEY,
  hasValidMaintenanceBypass,
  normalizeMaintenanceConfig,
  type MaintenanceConfig,
} from '../utils/maintenanceHelpers';

export interface DestroyRoomsResult {
  ok: boolean;
  destroyedVoiceRooms: number;
  destroyedMusicRooms: number;
  usedFallback?: boolean;
  errorMessage?: string;
}

export function readCachedMaintenanceSnapshot(): MaintenanceConfig | null {
  try {
    const raw = window.localStorage.getItem(MAINTENANCE_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return normalizeMaintenanceConfig(parsed);
  } catch {
    return null;
  }
}

export function writeCachedMaintenanceSnapshot(config: MaintenanceConfig): void {
  try {
    window.localStorage.setItem(MAINTENANCE_SNAPSHOT_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function readMaintenanceBypassFlag(): boolean {
  try {
    return hasValidMaintenanceBypass(window.localStorage.getItem(MAINTENANCE_BYPASS_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function writeMaintenanceBypassFlag(durationMs = 24 * 60 * 60 * 1000): void {
  try {
    window.localStorage.setItem(MAINTENANCE_BYPASS_STORAGE_KEY, String(Date.now() + durationMs));
  } catch {
    // ignore storage errors
  }
}

export function clearMaintenanceBypassFlag(): void {
  try {
    window.localStorage.removeItem(MAINTENANCE_BYPASS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function fetchMaintenanceConfig(): Promise<MaintenanceConfig> {
  if (!isSupabaseConfigured) {
    return { ...DEFAULT_MAINTENANCE_CONFIG };
  }
  const { data } = await readSystemSetting<Record<string, unknown>>(
    MAINTENANCE_SETTING_KEY,
    DEFAULT_MAINTENANCE_CONFIG as unknown as Record<string, unknown>
  );
  const normalized = normalizeMaintenanceConfig(data);
  writeCachedMaintenanceSnapshot(normalized);
  return normalized;
}

export async function saveMaintenanceConfig(
  patch: Partial<{
    enabled: boolean;
    message: string;
    estimatedEnd: string | null;
    allow_admin_during_maintenance: boolean;
  }>
): Promise<{ ok: boolean; config?: MaintenanceConfig; errorMessage?: string }> {
  const { data: prev } = await readSystemSetting<Record<string, unknown>>(MAINTENANCE_SETTING_KEY, {});
  const current = normalizeMaintenanceConfig(prev);

  const allowAdmin =
    typeof patch.allow_admin_during_maintenance === 'boolean'
      ? patch.allow_admin_during_maintenance
      : current.allow_admin_during_maintenance;

  const nextEnabled = typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled;
  const nextMessage =
    typeof patch.message === 'string'
      ? patch.message.trim() || DEFAULT_MAINTENANCE_MESSAGE
      : current.message;
  const nextEstimatedEnd =
    patch.estimatedEnd !== undefined ? patch.estimatedEnd : current.estimatedEnd;
  const updatedAt = new Date().toISOString();

  // 不再向公开 system_settings 写入明文 passcode
  const rest = { ...prev };
  delete rest.passcode;

  const payload: Record<string, unknown> = {
    ...rest,
    enabled: nextEnabled,
    message: nextMessage,
    estimatedEnd: nextEstimatedEnd,
    allow_admin_during_maintenance: allowAdmin,
    exemptAdmin: allowAdmin,
    updatedAt,
  };

  const res = await upsertSystemSetting(MAINTENANCE_SETTING_KEY, payload);
  if (!res.ok) {
    return { ok: false, errorMessage: res.errorMessage };
  }

  const normalized = normalizeMaintenanceConfig(payload);
  writeCachedMaintenanceSnapshot(normalized);
  return { ok: true, config: normalized };
}

export async function setMaintenancePasscode(
  passcode: string
): Promise<{ ok: boolean; errorMessage?: string }> {
  const clean = passcode.trim();
  if (clean.length < 4 || clean.length > 64) {
    return { ok: false, errorMessage: '通行密码长度需在 4 至 64 位之间' };
  }

  const { error } = await supabase.rpc('set_maintenance_passcode', {
    p_passcode: clean,
  });

  if (error) {
    const msg = String(error.message || '');
    if (error.code === 'PGRST202' || msg.includes('set_maintenance_passcode')) {
      return {
        ok: false,
        errorMessage:
          '数据库尚未执行维护模式迁移脚本 (20261228_maintenance_mode_realtime_and_teardown.sql)，请先在 Supabase SQL Editor 中执行后重试。',
      };
    }
    return { ok: false, errorMessage: msg || '更新通行密码失败' };
  }

  return { ok: true };
}

export async function verifyMaintenancePasscode(
  passcode: string
): Promise<{ valid: boolean; errorMessage?: string }> {
  const clean = passcode.trim();
  if (!clean) {
    return { valid: false, errorMessage: '请输入 24h 维护通行密码' };
  }

  const { data, error } = await supabase.rpc('verify_maintenance_passcode', {
    p_passcode: clean,
  });

  if (error) {
    const msg = String(error.message || '');
    if (error.code === 'PGRST202' || msg.includes('verify_maintenance_passcode')) {
      return {
        valid: false,
        errorMessage: '维护通行密码校验服务尚未初始化，请使用管理员账号登录或联系站长',
      };
    }
    return { valid: false, errorMessage: msg || '通行密码校验失败' };
  }

  const resObj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const valid = resObj?.valid === true;
  if (!valid && resObj?.locked === true) {
    const retrySec = Number(resObj.retryAfterSeconds || 0);
    const waitMin = retrySec > 0 ? Math.max(1, Math.ceil(retrySec / 60)) : 15;
    return {
      valid: false,
      errorMessage: `尝试次数过多，请约 ${waitMin} 分钟后再试`,
    };
  }
  return { valid, errorMessage: valid ? undefined : '通行密码无效，请核对后重试' };
}

export async function destroyAllActiveRoomsForMaintenance(): Promise<DestroyRoomsResult> {
  if (!isSupabaseConfigured) {
    return { ok: true, destroyedVoiceRooms: 0, destroyedMusicRooms: 0 };
  }

  const { data, error } = await supabase.rpc('destroy_all_active_rooms_for_maintenance');

  if (!error && data && typeof data === 'object') {
    const row = data as { destroyedVoiceRooms?: unknown; destroyedMusicRooms?: unknown };
    return {
      ok: true,
      destroyedVoiceRooms: Number(row.destroyedVoiceRooms || 0),
      destroyedMusicRooms: Number(row.destroyedMusicRooms || 0),
    };
  }

  // 若旧库尚未执行 20261228 迁移脚本，返回提示信息，不抛出未捕获异常
  const msg = String(error?.message || '');
  if (error?.code === 'PGRST202' || msg.includes('destroy_all_active_rooms_for_maintenance')) {
    return {
      ok: false,
      destroyedVoiceRooms: 0,
      destroyedMusicRooms: 0,
      usedFallback: true,
      errorMessage:
        '请先执行 20261228_maintenance_mode_realtime_and_teardown.sql 以启用云端全量清房能力（在线客户端仍会自动断连并销毁本地音轨）。',
    };
  }

  return {
    ok: false,
    destroyedVoiceRooms: 0,
    destroyedMusicRooms: 0,
    errorMessage: msg || '云端清理活跃房间时发生异常',
  };
}

export function subscribeMaintenanceConfig(
  onUpdate: (config: MaintenanceConfig) => void
): () => void {
  if (!isSupabaseConfigured) {
    return () => {};
  }

  const channel: RealtimeChannel = supabase
    .channel(MAINTENANCE_REALTIME_CHANNEL)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'system_settings',
        filter: `key=eq.${MAINTENANCE_SETTING_KEY}`,
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const resetCfg = { ...DEFAULT_MAINTENANCE_CONFIG };
          writeCachedMaintenanceSnapshot(resetCfg);
          onUpdate(resetCfg);
          return;
        }
        const newRow = payload.new as { value?: unknown } | null;
        if (newRow && 'value' in newRow) {
          const normalized = normalizeMaintenanceConfig(newRow.value);
          writeCachedMaintenanceSnapshot(normalized);
          onUpdate(normalized);
        }
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
