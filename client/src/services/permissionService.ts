// client/src/services/permissionService.ts
// 跨平台统一硬件与系统权限检测 / 申请 / 系统设置页跳转服务
// 覆盖：相机/镜头 (camera)、麦克风 (microphone)、通知 (notifications)、相册/存储 (storage)、剪贴板 (clipboard)

import { getCapacitorGlobal } from '../utils/capacitorBridge';
import { getRuntimePlatform } from '../utils/platform';
import { notificationService } from './Notification';
import {
  NOTIFICATION_NEVER_REMIND_KEY,
  PERMISSION_META,
  getPermissionGuideCopy,
  normalizePermissionState,
  shouldOpenSystemSettingsAfterAttempt,
  type AppPermission,
  type PermissionPlatform,
  type PermissionState,
} from './permissionHelpers';

export type { AppPermission, PermissionPlatform, PermissionState };
export {
  PERMISSION_META,
  NOTIFICATION_NEVER_REMIND_KEY,
  getPermissionGuideCopy,
  shouldShowStartupNotificationPrompt,
} from './permissionHelpers';

export interface PermissionCheckResult {
  permission: AppPermission;
  state: PermissionState;
  permanentlyDenied: boolean;
  platform: PermissionPlatform;
  canOpenSettings: boolean;
  message: string;
  hint: string;
}

export interface EnsurePermissionResult {
  granted: boolean;
  result: PermissionCheckResult;
  redirectedToSettings: boolean;
}

interface NativePermissionPluginBridge {
  checkAppPermission?: (options: { permission: AppPermission }) => Promise<{
    state?: string;
    permanentlyDenied?: boolean;
    canOpenSettings?: boolean;
  }>;
  requestAppPermission?: (options: { permission: AppPermission }) => Promise<{
    state?: string;
    permanentlyDenied?: boolean;
    canOpenSettings?: boolean;
    error?: string;
  }>;
  openAppSettings?: (options?: { section?: 'app' | 'notifications' }) => Promise<{
    opened?: boolean;
  }>;
}

export type PermissionGuideListener = (detail: {
  permission: AppPermission;
  result: PermissionCheckResult;
  onRetry?: () => void;
}) => void;

const guideListeners = new Set<PermissionGuideListener>();

export function subscribePermissionGuide(listener: PermissionGuideListener): () => void {
  guideListeners.add(listener);
  return () => {
    guideListeners.delete(listener);
  };
}

function emitPermissionGuide(
  permission: AppPermission,
  result: PermissionCheckResult,
  onRetry?: () => void
) {
  for (const listener of guideListeners) {
    try {
      listener({ permission, result, onRetry });
    } catch {
      // ignore listener error
    }
  }
}

export function getPermissionPlatform(): PermissionPlatform {
  const runtime = getRuntimePlatform();
  if (runtime === 'capacitor') return 'capacitor';
  if (runtime === 'tauri') return 'tauri';
  return 'web';
}

function getNativePermissionPlugin(): NativePermissionPluginBridge | null {
  if (getPermissionPlatform() !== 'capacitor') return null;
  const cap = getCapacitorGlobal();
  if (cap?.Plugins?.MediaPlayback) {
    return cap.Plugins.MediaPlayback as NativePermissionPluginBridge;
  }
  if (typeof cap?.registerPlugin === 'function') {
    try {
      return cap.registerPlugin<NativePermissionPluginBridge>('MediaPlayback');
    } catch {
      return null;
    }
  }
  return null;
}

function buildResult(
  permission: AppPermission,
  state: PermissionState,
  permanentlyDenied = false,
  platform: PermissionPlatform = getPermissionPlatform()
): PermissionCheckResult {
  const guide = getPermissionGuideCopy(permission, platform);
  const message =
    state === 'granted'
      ? `${PERMISSION_META[permission].title}已开启`
      : state === 'unsupported'
      ? `当前设备或浏览器不支持${PERMISSION_META[permission].title}`
      : state === 'denied'
      ? guide.title
      : `请授予${PERMISSION_META[permission].title}`;

  return {
    permission,
    state,
    permanentlyDenied,
    platform,
    canOpenSettings: guide.canOpenSettings,
    message,
    hint: guide.hint,
  };
}

async function queryBrowserPermissionApi(
  name: string
): Promise<PermissionState | null> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return null;
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return normalizePermissionState(status?.state);
  } catch {
    return null;
  }
}

export function getNotificationNeverRemind(): boolean {
  try {
    return localStorage.getItem(NOTIFICATION_NEVER_REMIND_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNotificationNeverRemind(value: boolean): void {
  try {
    if (value) {
      localStorage.setItem(NOTIFICATION_NEVER_REMIND_KEY, '1');
    } else {
      localStorage.removeItem(NOTIFICATION_NEVER_REMIND_KEY);
    }
  } catch {
    // ignore storage failure
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omnige:notification-reminder-pref-changed', { detail: value }));
  }
}

async function probeMediaHardwareAvailable(
  permission: 'camera' | 'microphone'
): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return null;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const targetKind = permission === 'camera' ? 'videoinput' : 'audioinput';
    return devices.some((d) => d.kind === targetKind);
  } catch {
    return null;
  }
}

/**
 * 实时查询指定硬件/系统权限状态（无缓存假成功，每次调用均走真实原生/浏览器 API）
 */
export async function checkPermission(
  permission: AppPermission
): Promise<PermissionCheckResult> {
  const platform = getPermissionPlatform();

  // 1. Capacitor Android 原生通道优先
  if (platform === 'capacitor') {
    const plugin = getNativePermissionPlugin();
    if (plugin?.checkAppPermission) {
      try {
        const res = await plugin.checkAppPermission({ permission });
        const state = normalizePermissionState(res?.state);
        return buildResult(permission, state, Boolean(res?.permanentlyDenied), platform);
      } catch {
        // fallback to specialized probe below
      }
    }

    if (permission === 'notifications') {
      const notifState = await notificationService.checkPermissionAsync();
      const mapped = normalizePermissionState(notifState);
      return buildResult(permission, mapped, mapped === 'denied', platform);
    }
  }

  // 2. Web / PWA / Tauri Desktop
  if (permission === 'notifications') {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return buildResult(permission, 'unsupported', false, platform);
    }
    const perm = normalizePermissionState(window.Notification.permission);
    return buildResult(permission, perm, perm === 'denied', platform);
  }

  if (permission === 'camera' || permission === 'microphone') {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return buildResult(permission, 'unsupported', false, platform);
    }
    const hasHardware = await probeMediaHardwareAvailable(permission);
    if (hasHardware === false) {
      return buildResult(permission, 'unsupported', false, platform);
    }
    const queried = await queryBrowserPermissionApi(permission);
    if (queried) {
      return buildResult(permission, queried, queried === 'denied', platform);
    }
    return buildResult(permission, 'prompt', false, platform);
  }

  if (permission === 'clipboard') {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      // 允许调用方退回 legacy copy，但真实标注状态
      return buildResult(permission, 'unsupported', false, platform);
    }
    const queried = await queryBrowserPermissionApi('clipboard-write');
    if (queried === 'denied') {
      return buildResult(permission, 'denied', true, platform);
    }
    return buildResult(permission, 'granted', false, platform);
  }

  // storage：Web/Desktop 依赖系统文件选择框的用户主动授权
  if (typeof document !== 'undefined') {
    return buildResult(permission, 'granted', false, platform);
  }
  return buildResult(permission, 'unsupported', false, platform);
}

/**
 * 打开系统「万物阁」应用详情 / 通知权限设置页（仅 Capacitor Android 支持）
 */
export async function openAppSystemSettings(
  section: 'app' | 'notifications' = 'app'
): Promise<{ opened: boolean }> {
  const platform = getPermissionPlatform();
  if (platform !== 'capacitor') {
    return { opened: false };
  }
  const plugin = getNativePermissionPlugin();
  if (!plugin?.openAppSettings) {
    return { opened: false };
  }
  try {
    const res = await plugin.openAppSettings({ section });
    return { opened: Boolean(res?.opened) };
  } catch {
    return { opened: false };
  }
}

/**
 * 发起真实系统/浏览器权限申请；已授权时直接返回 granted，不重复弹窗打扰
 */
export async function requestPermission(
  permission: AppPermission
): Promise<PermissionCheckResult> {
  const current = await checkPermission(permission);
  if (current.state === 'granted' || current.state === 'unsupported') {
    return current;
  }

  const platform = current.platform;

  // Capacitor 原生申请通道
  if (platform === 'capacitor') {
    const plugin = getNativePermissionPlugin();
    if (plugin?.requestAppPermission) {
      try {
        const res = await plugin.requestAppPermission({ permission });
        const state = normalizePermissionState(res?.state);
        return buildResult(
          permission,
          state,
          Boolean(res?.permanentlyDenied) || Boolean(res?.error),
          platform
        );
      } catch {
        return buildResult(permission, 'denied', true, platform);
      }
    }

    if (permission === 'notifications') {
      const granted = await notificationService.requestPermission();
      const nextState = normalizePermissionState(notificationService.getPermissionStatus());
      return buildResult(
        permission,
        granted ? 'granted' : nextState === 'prompt' ? 'denied' : nextState,
        !granted && nextState === 'denied',
        platform
      );
    }

    // 若原生自定义方法缺失，则回退尝试 WebView 标准申请（如 getUserMedia），失败则标记需去设置页
    if (permission === 'camera' || permission === 'microphone') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(
          permission === 'camera' ? { video: true } : { audio: true }
        );
        stream.getTracks().forEach((t) => t.stop());
        return buildResult(permission, 'granted', false, platform);
      } catch {
        return buildResult(permission, 'denied', true, platform);
      }
    }

    return buildResult(permission, 'denied', true, platform);
  }

  // Web / PWA / Tauri Desktop
  if (permission === 'notifications') {
    const granted = await notificationService.requestPermission();
    const status = normalizePermissionState(notificationService.getPermissionStatus());
    return buildResult(permission, granted ? 'granted' : status, !granted && status === 'denied', platform);
  }

  if (permission === 'camera' || permission === 'microphone') {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        permission === 'camera' ? { video: true } : { audio: true }
      );
      stream.getTracks().forEach((t) => t.stop());
      return buildResult(permission, 'granted', false, platform);
    } catch (err) {
      const errName = (err as { name?: string })?.name || '';
      const isDenied =
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError';
      return buildResult(
        permission,
        isDenied ? 'denied' : 'prompt',
        isDenied,
        platform
      );
    }
  }

  if (permission === 'clipboard') {
    return checkPermission('clipboard');
  }

  return buildResult(permission, 'granted', false, platform);
}

/**
 * 全局「先检测、再触发」统一权限守卫
 * - 每次触发前重新检查真实权限状态
 * - 已授权：直接静默放行
 * - 未授权：优先调用原生/浏览器申请入口
 * - 原生被永久拒绝或申请失败：弹出统一引导弹窗（可一键跳转系统「万物阁」应用设置页）
 * - 浏览器被拒绝/拦截：弹出克制的浏览器内指引，绝不尝试无效跳转
 */
export async function ensurePermission(
  permission: AppPermission,
  options?: {
    showGuideOnDenied?: boolean;
    onRetry?: () => void;
    autoOpenSettingsOnNativePermanentDeny?: boolean;
  }
): Promise<EnsurePermissionResult> {
  const showGuide = options?.showGuideOnDenied !== false;

  // 1. 每次使用前必检
  const initial = await checkPermission(permission);
  if (initial.state === 'granted') {
    return { granted: true, result: initial, redirectedToSettings: false };
  }

  if (initial.state === 'unsupported') {
    if (showGuide && permission !== 'clipboard') {
      emitPermissionGuide(permission, initial, options?.onRetry);
    }
    return { granted: false, result: initial, redirectedToSettings: false };
  }

  // 2. 若已在原生端明确永久拒绝，直接引导/跳转系统设置页
  if (initial.platform === 'capacitor' && initial.permanentlyDenied) {
    let opened = false;
    if (options?.autoOpenSettingsOnNativePermanentDeny) {
      const res = await openAppSystemSettings(
        permission === 'notifications' ? 'notifications' : 'app'
      );
      opened = res.opened;
    }
    if (showGuide) {
      emitPermissionGuide(permission, initial, options?.onRetry);
    }
    return { granted: false, result: initial, redirectedToSettings: opened };
  }

  // 3. 若在浏览器端已明确拒绝（无法再次弹窗），直接展示温和的浏览器地址栏指引
  if (initial.platform !== 'capacitor' && initial.state === 'denied') {
    if (showGuide) {
      emitPermissionGuide(permission, initial, options?.onRetry);
    }
    return { granted: false, result: initial, redirectedToSettings: false };
  }

  // 4. 发起原生/浏览器权限申请
  const requested = await requestPermission(permission);
  if (requested.state === 'granted') {
    return { granted: true, result: requested, redirectedToSettings: false };
  }

  const shouldOfferSettings = shouldOpenSystemSettingsAfterAttempt({
    platform: requested.platform,
    state: requested.state,
    permanentlyDenied: requested.permanentlyDenied,
  });

  let redirected = false;
  if (shouldOfferSettings && options?.autoOpenSettingsOnNativePermanentDeny) {
    const res = await openAppSystemSettings(
      permission === 'notifications' ? 'notifications' : 'app'
    );
    redirected = res.opened;
  }

  if (showGuide) {
    emitPermissionGuide(permission, requested, options?.onRetry);
  }

  return {
    granted: false,
    result: requested,
    redirectedToSettings: redirected,
  };
}
