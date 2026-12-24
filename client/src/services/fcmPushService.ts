// client/src/services/fcmPushService.ts
// Capacitor Android FCM 原生推送服务：
// - 仅在 Capacitor Android 原生环境启用，Web / PWA / Tauri / iOS 零副作用
// - FydeOS / 模拟器 / 无完整 Google Play 服务设备全程 try/catch 静默降级，绝不阻断登录或弹报错
// - 支持登录注册、Token 刷新上报、退出/切号解绑防串号、前台静默刷新、后台/杀进程点击回跳与 messageId 去重

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  getCapacitorGlobal,
  resolveCapacitorPlugin,
  type CapacitorGlobalBridge,
} from '../utils/capacitorBridge';
import { getCurrentAppVersion } from './appUpdateService';
import { recordClientLog } from './clientLogService';
import {
  FCM_DEFAULT_CHANNEL_ID,
  FCM_DEVICE_ID_STORAGE_KEY,
  FCM_LAST_TOKEN_STORAGE_KEY,
  buildPushNavigationTarget,
  createNotificationDeduplicator,
  extractPushDedupeKey,
  isAndroidCapacitorPlatform,
  isRetryablePushTokenUploadError,
  normalizeFcmToken,
  resolveFcmAppVersion,
  sanitizeDeviceId,
  shouldSuppressForegroundSystemNotification,
} from './fcmPushHelpers';
import { ANDROID_IMPORTANCE_HIGH } from './notificationHelpers';
import { notificationService } from './Notification';

const TOKEN_UPLOAD_RETRY_DELAYS_MS = [600, 1800];

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

interface PushTokenResult {
  value?: string;
}

interface PushRegistrationError {
  error?: string;
}

interface PushNotificationPayload {
  id?: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
}

interface PushNotificationActionEvent {
  actionId?: string;
  notification?: PushNotificationPayload;
}

interface PushNotificationsBridge {
  checkPermissions: () => Promise<{ receive?: string }>;
  requestPermissions: () => Promise<{ receive?: string }>;
  register: () => Promise<void>;
  unregister?: () => Promise<void>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    vibration?: boolean;
    lights?: boolean;
  }) => Promise<void>;
  addListener: (
    eventName:
      | 'registration'
      | 'registrationError'
      | 'pushNotificationReceived'
      | 'pushNotificationActionPerformed',
    listener: (payload: unknown) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface ExtendedCapacitorGlobal extends CapacitorGlobalBridge {
  getPlatform?: () => string;
}

function getOrCreateLocalDeviceId(): string {
  try {
    const existing = sanitizeDeviceId(localStorage.getItem(FCM_DEVICE_ID_STORAGE_KEY));
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `and-${crypto.randomUUID()}`
        : `and-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(FCM_DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return '';
  }
}

function readStoredToken(): string | null {
  try {
    return normalizeFcmToken(localStorage.getItem(FCM_LAST_TOKEN_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(FCM_LAST_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(FCM_LAST_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

class FcmPushService {
  private plugin: PushNotificationsBridge | null = null;
  private listenersBound = false;
  private lifecycleListenersBound = false;
  private channelEnsured = false;
  private initInFlight: Promise<void> | null = null;
  private uploadInFlight = new Map<string, Promise<void>>();
  private activeUserId: string | null = null;
  private currentToken: string | null = null;
  private lastUploadedKey = '';
  private foregroundDeduper = createNotificationDeduplicator(90_000, 300);
  private actionDeduper = createNotificationDeduplicator(15_000, 100);

  isSupportedEnvironment(): boolean {
    if (typeof window === 'undefined') return false;
    const cap = getCapacitorGlobal() as ExtendedCapacitorGlobal | null;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    return isAndroidCapacitorPlatform(cap, ua);
  }

  private async resolvePlugin(): Promise<PushNotificationsBridge | null> {
    if (!this.isSupportedEnvironment()) return null;
    if (this.plugin) return this.plugin;
    try {
      const resolved = await resolveCapacitorPlugin<PushNotificationsBridge>({
        pluginName: 'PushNotifications',
        scope: '@capacitor',
        packageName: 'push-notifications',
        exportKey: 'PushNotifications',
      });
      if (resolved) {
        this.plugin = resolved;
      }
      return resolved;
    } catch {
      return null;
    }
  }

  private async ensureAndroidChannel(plugin: PushNotificationsBridge): Promise<void> {
    if (this.channelEnsured || typeof plugin.createChannel !== 'function') return;
    try {
      await plugin.createChannel({
        id: FCM_DEFAULT_CHANNEL_ID,
        name: '万物阁聊天通知',
        description: '群聊、私聊与房间消息推送通知',
        importance: ANDROID_IMPORTANCE_HIGH,
        visibility: 1,
        vibration: true,
        lights: true,
      });
      this.channelEnsured = true;
    } catch (err) {
      recordClientLog({
        level: 'warn',
        module: 'fcm',
        message: `FCM 通知渠道创建跳过: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  private resolveAppVersion(): string {
    const envVersion =
      typeof import.meta !== 'undefined' &&
      typeof (import.meta as { env?: { VITE_APP_VERSION?: string } }).env?.VITE_APP_VERSION === 'string'
        ? String((import.meta as { env?: { VITE_APP_VERSION?: string } }).env?.VITE_APP_VERSION)
        : '';
    return resolveFcmAppVersion(envVersion, getCurrentAppVersion());
  }

  private bindLifecycleListenersOnce(): void {
    if (this.lifecycleListenersBound || typeof window === 'undefined') return;
    this.lifecycleListenersBound = true;

    const handleResumeSync = () => {
      if (!this.isSupportedEnvironment() || !this.activeUserId) return;
      const token = this.currentToken || readStoredToken();
      if (token) {
        const expectedKey = `${this.activeUserId}:${token}`;
        if (this.lastUploadedKey !== expectedKey) {
          void this.uploadTokenForUser(this.activeUserId, token);
        }
        return;
      }
      // 尚未拿到过 Token 时，联网/回到前台后轻量重试一次初始化注册
      void this.syncAuthUser(this.activeUserId);
    };

    window.addEventListener('online', handleResumeSync);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          handleResumeSync();
        }
      });
    }
  }

  private async uploadTokenForUser(userId: string, token: string): Promise<void> {
    if (!isSupabaseConfigured || !userId) return;
    const cleanToken = normalizeFcmToken(token);
    if (!cleanToken) return;

    const uploadKey = `${userId}:${cleanToken}`;
    if (this.lastUploadedKey === uploadKey) return;

    // 并发防重锁：同一账号 + 同一 Token 同时仅保留一个上报 Promise
    const existingPromise = this.uploadInFlight.get(uploadKey);
    if (existingPromise) {
      return existingPromise;
    }

    const task = (async () => {
      const deviceId = getOrCreateLocalDeviceId();
      const appVersion = this.resolveAppVersion();
      const maxAttempts = 1 + TOKEN_UPLOAD_RETRY_DELAYS_MS.length;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        // 切号或退出时立即终止旧账号重试
        if (this.activeUserId !== userId) return;

        if (attempt > 0) {
          await waitMs(TOKEN_UPLOAD_RETRY_DELAYS_MS[attempt - 1]);
          if (this.activeUserId !== userId) return;
        }

        // 先确认当前 Supabase 会话 JWT 已就绪，避免刚登录时无会话白发 RPC
        try {
          const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
          const hasAccessToken = Boolean(sessionData?.session?.access_token);
          if (sessionError || !hasAccessToken) {
            if (attempt < maxAttempts - 1) {
              continue;
            }
            recordClientLog({
              level: 'warn',
              module: 'fcm',
              message: `上报 FCM Token 跳过：当前会话未就绪${sessionError?.message ? ` (${sessionError.message})` : ''}`,
              meta: { appVersion, attempt: attempt + 1 },
            });
            return;
          }
        } catch (sessionErr) {
          if (attempt < maxAttempts - 1) {
            continue;
          }
          recordClientLog({
            level: 'warn',
            module: 'fcm',
            message: `读取会话失败，暂缓上报 FCM Token: ${sessionErr instanceof Error ? sessionErr.message : String(sessionErr)}`,
            meta: { appVersion, attempt: attempt + 1 },
          });
          return;
        }

        try {
          const { error: rpcError } = await supabase.rpc('rpc_register_push_token', {
            p_token: cleanToken,
            p_platform: 'android',
            p_device_id: deviceId,
            p_app_version: appVersion,
          });

          if (rpcError) {
            const rpcCode = String((rpcError as { code?: string }).code || '');
            const rpcMsg = String(rpcError.message || '').toLowerCase();
            const isMissingRpc =
              rpcCode === 'PGRST202' ||
              rpcCode === '42883' ||
              rpcMsg.includes('could not find the function') ||
              rpcMsg.includes('does not exist');

            if (!isMissingRpc) {
              if (attempt < maxAttempts - 1 && isRetryablePushTokenUploadError(rpcError)) {
                continue;
              }
              recordClientLog({
                level: 'warn',
                module: 'fcm',
                message: `RPC 上报 FCM Token 失败（已跳过不安全的直写回退）: ${rpcError.message}`,
                meta: { code: rpcCode || undefined, appVersion, attempt: attempt + 1 },
              });
              return;
            }

            // 仅在迁移脚本尚未创建 RPC 时使用直接 upsert 回退
            const { error: upsertError } = await supabase.from('push_tokens').upsert(
              {
                user_id: userId,
                token: cleanToken,
                platform: 'android',
                device_id: deviceId,
                app_version: appVersion,
                is_active: true,
                last_seen_at: new Date().toISOString(),
              },
              { onConflict: 'user_id,token' }
            );
            if (upsertError) {
              if (attempt < maxAttempts - 1 && isRetryablePushTokenUploadError(upsertError)) {
                continue;
              }
              recordClientLog({
                level: 'warn',
                module: 'fcm',
                message: `上报 FCM Token 失败（已静默降级）: ${upsertError.message}`,
                meta: { appVersion, attempt: attempt + 1 },
              });
              return;
            }
          }

          if (this.activeUserId !== userId) return;
          this.currentToken = cleanToken;
          this.lastUploadedKey = uploadKey;
          writeStoredToken(cleanToken);
          recordClientLog({
            level: 'info',
            module: 'fcm',
            message: '已同步 Android FCM 推送设备 Token',
            meta: { hasDeviceId: Boolean(deviceId), appVersion, attempt: attempt + 1 },
          });
          return;
        } catch (err) {
          if (attempt < maxAttempts - 1 && isRetryablePushTokenUploadError(err)) {
            continue;
          }
          recordClientLog({
            level: 'warn',
            module: 'fcm',
            message: `上报 FCM Token 异常（已静默降级）: ${err instanceof Error ? err.message : String(err)}`,
            meta: { appVersion, attempt: attempt + 1 },
          });
          return;
        }
      }
    })();

    this.uploadInFlight.set(uploadKey, task);
    try {
      await task;
    } finally {
      if (this.uploadInFlight.get(uploadKey) === task) {
        this.uploadInFlight.delete(uploadKey);
      }
    }
  }

  private async bindListenersOnce(plugin: PushNotificationsBridge): Promise<void> {
    if (this.listenersBound) return;
    this.listenersBound = true;

    try {
      await plugin.addListener('registration', (rawPayload) => {
        const res = rawPayload as PushTokenResult | null;
        const token = normalizeFcmToken(res?.value);
        if (!token) return;
        this.currentToken = token;
        writeStoredToken(token);
        if (this.activeUserId) {
          void this.uploadTokenForUser(this.activeUserId, token);
        }
      });

      await plugin.addListener('registrationError', (rawErr) => {
        const err = rawErr as PushRegistrationError | null;
        // 模拟器 / FydeOS / 无 Google Play 服务环境只记录告警，绝不弹窗打扰用户
        recordClientLog({
          level: 'warn',
          module: 'fcm',
          message: `FCM 注册不可用（已静默降级）: ${err?.error || 'unknown error'}`,
        });
      });

      await plugin.addListener('pushNotificationReceived', (rawPayload) => {
        const payload = rawPayload as PushNotificationPayload | null;
        const dedupeKey = extractPushDedupeKey(payload);
        if (!this.foregroundDeduper.shouldProcess(dedupeKey)) {
          return;
        }

        const isForeground =
          typeof document !== 'undefined' &&
          shouldSuppressForegroundSystemNotification({
            visibilityState: document.visibilityState,
            hidden: document.hidden,
          });

        // 前台运行：不弹系统通知，改为触发应用内未读/列表刷新，避免与 Realtime 消息重复
        if (isForeground && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'messages' } }));
          window.dispatchEvent(
            new CustomEvent('omnige:fcm-foreground-message', {
              detail: {
                id: payload?.id,
                title: payload?.title,
                body: payload?.body,
                data: payload?.data || {},
              },
            })
          );
          recordClientLog({
            level: 'info',
            module: 'fcm',
            message: '前台收到 FCM 推送，已转为应用内刷新（未重复弹系统通知）',
          });
        }
      });

      await plugin.addListener('pushNotificationActionPerformed', (rawEvent) => {
        const event = rawEvent as PushNotificationActionEvent | null;
        const notification = event?.notification;
        const dedupeKey = extractPushDedupeKey(notification);
        if (!this.actionDeduper.shouldProcess(dedupeKey)) {
          return;
        }

        const target = buildPushNavigationTarget(notification?.data, '/chat');
        recordClientLog({
          level: 'info',
          module: 'fcm',
          message: '点击系统 FCM 通知，准备跳转目标页面',
          meta: { url: target.url, openMailbox: target.openMailbox },
        });
        notificationService.stageExternalNavigation(target.url, target.openMailbox);
      });
    } catch (err) {
      this.listenersBound = false;
      recordClientLog({
        level: 'warn',
        module: 'fcm',
        message: `绑定 FCM 监听失败（已静默降级）: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  /**
   * 同步当前登录账号：
   * - 账号退出或切换时，先解除旧账号的设备 Token 绑定
   * - 登录后在 Capacitor Android 原生环境静默申请权限并注册 FCM
   */
  async syncAuthUser(nextUserId: string | null): Promise<void> {
    const cleanNext = nextUserId ? nextUserId.trim() : null;
    if (!this.isSupportedEnvironment()) {
      this.activeUserId = cleanNext;
      return;
    }

    const prevUserId = this.activeUserId;
    if (prevUserId && prevUserId !== cleanNext) {
      this.lastUploadedKey = '';
      // 注意：切号场景下先置空当前活跃账号引用，避免异步回调误把旧账号数据与新 Token 绑定
      this.activeUserId = cleanNext;
      if (!cleanNext) {
        await this.unregisterCurrentDeviceToken();
      }
    }

    this.activeUserId = cleanNext;
    if (!cleanNext) return;

    this.bindLifecycleListenersOnce();

    if (this.initInFlight) {
      return this.initInFlight;
    }

    this.initInFlight = (async () => {
      try {
        const plugin = await this.resolvePlugin();
        if (!plugin) return;

        await this.bindListenersOnce(plugin);
        await this.ensureAndroidChannel(plugin);

        // 先检查权限状态；仅在未明确拒绝时按需请求权限，避免干扰用户
        let receiveState = 'default';
        try {
          const checked = await plugin.checkPermissions();
          receiveState = String(checked?.receive || 'default');
        } catch {
          receiveState = 'default';
        }

        if (receiveState === 'prompt' || receiveState === 'prompt-with-rationale' || receiveState === 'default') {
          try {
            const requested = await plugin.requestPermissions();
            receiveState = String(requested?.receive || receiveState);
          } catch {
            // 权限插件异常时静默降级
          }
        }

        if (receiveState !== 'granted') {
          recordClientLog({
            level: 'info',
            module: 'fcm',
            message: `通知权限未授予 (${receiveState})，跳过 FCM register`,
          });
          return;
        }

        // 若当前会话或本地已缓存有效 Token，立即尝试与当前账号绑定（防止切号时 registration 不重复回调）
        const cachedToken = this.currentToken || readStoredToken();
        if (cachedToken && this.activeUserId) {
          void this.uploadTokenForUser(this.activeUserId, cachedToken);
        }

        await plugin.register();
      } catch (err) {
        recordClientLog({
          level: 'warn',
          module: 'fcm',
          message: `初始化 FCM 失败（已静默降级）: ${err instanceof Error ? err.message : String(err)}`,
        });
      } finally {
        this.initInFlight = null;
      }
    })();

    return this.initInFlight;
  }

  /**
   * 退出登录前调用（此时 Supabase JWT 仍有效）：
   * 从数据库解绑当前设备 Token 并注销原生注册，防止登出后继续收到前账号消息。
   */
  async unregisterCurrentDeviceToken(): Promise<void> {
    if (!this.isSupportedEnvironment()) return;
    const token = this.currentToken || readStoredToken() || '';
    const deviceId = getOrCreateLocalDeviceId();
    const userId = this.activeUserId;

    this.lastUploadedKey = '';
    this.activeUserId = null;

    if (isSupabaseConfigured && (token || deviceId)) {
      try {
        const { error: rpcError } = await supabase.rpc('rpc_unregister_push_token', {
          p_token: token,
          p_device_id: deviceId,
        });
        if (rpcError && userId) {
          const query = supabase.from('push_tokens').delete().eq('user_id', userId);
          if (token) {
            await query.eq('token', token);
          } else if (deviceId) {
            await query.eq('device_id', deviceId);
          }
        }
      } catch (err) {
        recordClientLog({
          level: 'warn',
          module: 'fcm',
          message: `解绑 FCM Token 异常（忽略继续退出）: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    try {
      const plugin = await this.resolvePlugin();
      if (plugin?.unregister) {
        await plugin.unregister();
      }
    } catch {
      // ignore unregister error on devices without GMS
    }

    this.currentToken = null;
    writeStoredToken(null);
  }
}

export const fcmPushService = new FcmPushService();
