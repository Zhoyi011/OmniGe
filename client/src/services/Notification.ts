// client/src/services/Notification.ts
// 跨端系统通知服务：Capacitor 原生本地通知（零字面量导入，防 Rollup 报错）+ MediaPlayback 原生兜底 + Web/PWA Service Worker + 浏览器 Notification 降级

import { isCapacitorNative } from '../lib/supabase';
import { getCapacitorGlobal, resolveCapacitorPlugin } from '../utils/capacitorBridge';
import {
  ANDROID_IMPORTANCE_HIGH,
  CHAT_CHANNEL_ID,
  buildDirectMessageNotificationPayload,
  buildRoomNotificationPayload,
  computeSafeNotificationId,
  getDefaultNotificationBadgeUrl,
  getDefaultNotificationIconUrl,
  mapCapacitorPermissionDisplay,
  parseNotificationNavigation,
  sanitizeNotificationText,
  type NormalizedNotificationPermission,
  type NotificationNavigationTarget,
} from './notificationHelpers';
import { createNotificationDeduplicator } from './fcmPushHelpers';

interface Message {
  _id: string;
  content: string;
  isAction: boolean;
  createdAt?: string | Date;
  personaId?: {
    _id: string;
    name: string;
    displayName: string;
    avatar?: string;
  };
  roomId?: string | { _id: string; name: string };
}

interface NotificationConfig {
  soundEnabled: boolean;
  desktopEnabled: boolean;
  flashTitleEnabled: boolean;
  vibrationEnabled: boolean;
  groupByRoom: boolean;
  autoCloseDelay: number;
}

interface UnreadGroup {
  roomId: string;
  roomName: string;
  messages: Message[];
  lastSender: string;
  lastTime: Date;
  count: number;
}

export interface SystemNotificationExtraOptions extends NotificationOptions {
  url?: string;
  openMailbox?: boolean;
  silentAlert?: boolean;
  group?: string;
}

interface LocalNotificationScheduleItem {
  id: number;
  title: string;
  body: string;
  channelId?: string;
  smallIcon?: string;
  iconColor?: string;
  group?: string;
  autoCancel?: boolean;
  extra?: Record<string, unknown>;
}

interface LocalNotificationActionEvent {
  actionId?: string;
  notification?: {
    extra?: unknown;
    data?: unknown;
  };
}

interface LocalNotificationsBridge {
  checkPermissions: () => Promise<{ display?: string }>;
  requestPermissions: () => Promise<{ display?: string }>;
  createChannel: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    vibration?: boolean;
    lights?: boolean;
    sound?: string;
  }) => Promise<void>;
  schedule: (options: { notifications: LocalNotificationScheduleItem[] }) => Promise<unknown>;
  addListener: (
    eventName: 'localNotificationActionPerformed',
    listener: (event: LocalNotificationActionEvent) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface NativeChatNotificationFallbackBridge {
  ensureChatNotificationChannel?: () => Promise<{ channelId?: string }>;
  getNotificationStatus?: () => Promise<{ display?: string; notificationsEnabled?: boolean }>;
  requestChatNotificationPermission?: () => Promise<{ display?: string; notificationsEnabled?: boolean }>;
  showChatNotification?: (options: {
    id: number;
    title: string;
    body: string;
    type?: string;
    roomId?: string;
    senderPersonaId?: string;
    targetPersonaId?: string;
    senderName?: string;
    tag?: string;
    isPat?: boolean;
    group?: string;
    url?: string;
    openMailbox?: boolean;
  }) => Promise<{ shown?: boolean; reason?: string }>;
  consumePendingNotificationTap?: () => Promise<{ url?: string; openMailbox?: boolean }>;
  addListener?: (
    eventName: 'chatNotificationTapped',
    listener: (event: { url?: string; openMailbox?: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

const PERMISSION_EVENT = 'omnige:notification-permission-changed';
const CONFIG_CHANGED_EVENT = 'omnige:notification-config-changed';
const NOTIFICATION_CONFIG_STORAGE_KEY = 'notification_config';
const FOREGROUND_PROMPT_FLAG_KEY = 'omnige_notif_perm_prompted_v2';

class NotificationService {
  private originalTitle: string;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unreadCount = 0;
  private audioContext: AudioContext | null = null;
  private swListenerBound = false;
  private nativePermState: 'granted' | 'denied' | 'default' = 'default';
  private nativeListenerInitialized = false;
  private nativeInitPromise: Promise<void> | null = null;
  private localNotifChannelReady = false;
  private fallbackChannelReady = false;
  private cachedNativePlugin: LocalNotificationsBridge | null = null;
  private cachedFallbackPlugin: NativeChatNotificationFallbackBridge | null = null;
  private pluginListenerBound = false;
  private fallbackListenerBound = false;
  private pendingNavigation: NotificationNavigationTarget | null = null;
  private foregroundPromptPromise: Promise<boolean> | null = null;
  private shownMessageDeduper = createNotificationDeduplicator(90_000, 300);
  private config: NotificationConfig = {
    soundEnabled: true,
    desktopEnabled: true,
    flashTitleEnabled: true,
    vibrationEnabled: true,
    groupByRoom: true,
    autoCloseDelay: 5000,
  };

  private unreadMessages: Map<string, Message[]> = new Map();

  constructor() {
    this.originalTitle = typeof document !== 'undefined' ? document.title : '万物阁';
    this.loadConfig();
    if (typeof window !== 'undefined') {
      this.initNotification();
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          this.stopTitleFlashing();
        }
      });
    }
  }

  private loadConfig() {
    try {
      const saved = localStorage.getItem(NOTIFICATION_CONFIG_STORAGE_KEY);
      if (saved) {
        this.config = { ...this.config, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
  }

  saveConfig(config: Partial<NotificationConfig>) {
    this.config = { ...this.config, ...config };
    try {
      localStorage.setItem(NOTIFICATION_CONFIG_STORAGE_KEY, JSON.stringify(this.config));
    } catch {
      // ignore storage errors
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(CONFIG_CHANGED_EVENT, { detail: { ...this.config } }));
    }
  }

  syncDefaultsFromProfile(prefs: { desktopEnabled?: boolean; soundEnabled?: boolean }) {
    if (typeof window === 'undefined') return;
    let hasExplicitLocalConfig = false;
    try {
      hasExplicitLocalConfig = Boolean(localStorage.getItem(NOTIFICATION_CONFIG_STORAGE_KEY));
    } catch {
      hasExplicitLocalConfig = false;
    }
    if (hasExplicitLocalConfig) return;

    const patch: Partial<NotificationConfig> = {};
    if (typeof prefs.desktopEnabled === 'boolean') {
      patch.desktopEnabled = prefs.desktopEnabled;
    }
    if (typeof prefs.soundEnabled === 'boolean') {
      patch.soundEnabled = prefs.soundEnabled;
    }
    if (Object.keys(patch).length > 0) {
      this.config = { ...this.config, ...patch };
      window.dispatchEvent(new CustomEvent(CONFIG_CHANGED_EVENT, { detail: { ...this.config } }));
    }
  }

  getConfig() {
    return { ...this.config };
  }

  private emitPermissionChanged() {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent(PERMISSION_EVENT, { detail: this.getPermissionStatus() })
    );
  }

  private async resolveNativePlugin(): Promise<LocalNotificationsBridge | null> {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedNativePlugin) return this.cachedNativePlugin;

    const plugin = await resolveCapacitorPlugin<LocalNotificationsBridge>({
      pluginName: 'LocalNotifications',
      scope: '@capacitor',
      packageName: 'local-notifications',
      exportKey: 'LocalNotifications',
    });

    if (plugin) {
      this.cachedNativePlugin = plugin;
      return plugin;
    }

    return null;
  }

  private resolveFallbackNotificationPlugin(): NativeChatNotificationFallbackBridge | null {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedFallbackPlugin) return this.cachedFallbackPlugin;

    const cap = getCapacitorGlobal();
    if (cap?.Plugins?.MediaPlayback) {
      const injected = cap.Plugins.MediaPlayback as NativeChatNotificationFallbackBridge;
      this.cachedFallbackPlugin = injected;
      return injected;
    }

    if (typeof cap?.registerPlugin === 'function') {
      try {
        const registered = cap.registerPlugin<NativeChatNotificationFallbackBridge>('MediaPlayback');
        if (registered) {
          this.cachedFallbackPlugin = registered;
          return registered;
        }
      } catch {
        // ignore missing native plugin
      }
    }

    return null;
  }

  private async ensureNativeChannel(plugin?: LocalNotificationsBridge | null): Promise<void> {
    if (!this.localNotifChannelReady && plugin && typeof plugin.createChannel === 'function') {
      try {
        // 使用 IMPORTANCE_HIGH (4) 与系统默认提示音；省略 sound 以避免不存在的 raw 资源导致静音
        await plugin.createChannel({
          id: CHAT_CHANNEL_ID,
          name: '万物阁聊天通知',
          description: '群聊与私聊消息高优先级横幅与提示音通知',
          importance: ANDROID_IMPORTANCE_HIGH,
          visibility: 1,
          vibration: true,
          lights: true,
        });
        this.localNotifChannelReady = true;
      } catch (err) {
        console.warn('[OmniGe/Notify] LocalNotifications.createChannel failed:', err);
      }
    }

    const fallback = this.resolveFallbackNotificationPlugin();
    if (!this.fallbackChannelReady && fallback?.ensureChatNotificationChannel) {
      try {
        await fallback.ensureChatNotificationChannel();
        this.fallbackChannelReady = true;
      } catch (err) {
        console.warn('[OmniGe/Notify] MediaPlayback.ensureChatNotificationChannel failed:', err);
      }
    }
  }

  private handleNotificationAction(url?: string, openMailbox?: boolean) {
    if (typeof window === 'undefined') return;
    const target = parseNotificationNavigation({ url, openMailbox }, '/chat');
    this.pendingNavigation = target;
    try {
      window.focus();
    } catch {
      // ignore focus error
    }
    window.dispatchEvent(
      new CustomEvent('omnige:navigate', {
        detail: { to: target.url, fromNotification: true },
      })
    );
    if (target.openMailbox) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('omnige:open-mailbox'));
      }, 60);
    }
  }

  stageExternalNavigation(url?: string, openMailbox?: boolean) {
    this.handleNotificationAction(url, openMailbox);
  }

  consumePendingNavigation(): NotificationNavigationTarget | null {
    const next = this.pendingNavigation;
    this.pendingNavigation = null;
    return next;
  }

  initNotification() {
    if (typeof window === 'undefined') return;

    if (isCapacitorNative()) {
      if (this.nativeListenerInitialized || this.nativeInitPromise) {
        return;
      }
      this.nativeInitPromise = (async () => {
        try {
          const [plugin, fallback] = await Promise.all([
            this.resolveNativePlugin(),
            Promise.resolve(this.resolveFallbackNotificationPlugin()),
          ]);

          if (!plugin && !fallback) {
            console.warn('[OmniGe/Notify] 原生通知插件暂未就绪，等待下次调度重试');
            return;
          }

          await this.ensureNativeChannel(plugin);

          const probedPerm = await this.probeNativePermission(plugin, fallback);
          this.nativePermState = probedPerm;
          this.emitPermissionChanged();

          if (plugin && !this.pluginListenerBound && typeof plugin.addListener === 'function') {
            try {
              await plugin.addListener('localNotificationActionPerformed', (event) => {
                const payload = event.notification?.extra ?? event.notification?.data;
                const target = parseNotificationNavigation(payload, '/chat');
                this.handleNotificationAction(target.url, target.openMailbox);
              });
              this.pluginListenerBound = true;
            } catch (err) {
              console.warn('[OmniGe/Notify] LocalNotifications.addListener failed:', err);
            }
          }

          if (fallback && !this.fallbackListenerBound) {
            if (typeof fallback.addListener === 'function') {
              try {
                await fallback.addListener('chatNotificationTapped', (event) => {
                  const target = parseNotificationNavigation(event, '/chat');
                  this.handleNotificationAction(target.url, target.openMailbox);
                });
                this.fallbackListenerBound = true;
              } catch (err) {
                console.warn('[OmniGe/Notify] MediaPlayback chatNotificationTapped listener failed:', err);
              }
            }
            if (typeof fallback.consumePendingNotificationTap === 'function') {
              try {
                const pendingTap = await fallback.consumePendingNotificationTap();
                if (pendingTap?.url) {
                  const target = parseNotificationNavigation(pendingTap, '/chat');
                  this.handleNotificationAction(target.url, target.openMailbox);
                }
              } catch (err) {
                console.warn('[OmniGe/Notify] consumePendingNotificationTap failed:', err);
              }
            }
          }

          this.nativeListenerInitialized = true;
        } finally {
          this.nativeInitPromise = null;
        }
      })();
      return;
    }

    if (!this.swListenerBound && 'serviceWorker' in navigator) {
      this.swListenerBound = true;
      navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
        const payload = event.data as { type?: string; url?: string; openMailbox?: boolean } | null;
        if (payload?.type === 'NOTIFICATION_CLICK') {
          this.handleNotificationAction(payload.url, Boolean(payload.openMailbox));
        }
      });
    }

    if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((permStatus) => {
          permStatus.onchange = () => {
            this.emitPermissionChanged();
          };
        })
        .catch(() => {
          // ignore unsupported Permissions API query
        });
    }
  }

  subscribePermissionChange(cb: (status: NormalizedNotificationPermission) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = () => cb(this.getPermissionStatus());
    window.addEventListener(PERMISSION_EVENT, handler);
    return () => window.removeEventListener(PERMISSION_EVENT, handler);
  }

  private playBeep() {
    if (!this.config.soundEnabled || typeof window === 'undefined') return;
    try {
      if (!this.audioContext) {
        const winWithWebkit = window as Window & { webkitAudioContext?: typeof AudioContext };
        const AudioCtx = window.AudioContext || winWithWebkit.webkitAudioContext;
        if (!AudioCtx) return;
        this.audioContext = new AudioCtx();
      }
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => {});
      }
      const oscillator = this.audioContext.createOscillator();
      const gain = this.audioContext.createGain();
      oscillator.connect(gain);
      gain.connect(this.audioContext.destination);
      oscillator.frequency.value = 880;
      gain.gain.value = 0.05;
      oscillator.start();
      gain.gain.exponentialRampToValueAtTime(0.00001, this.audioContext.currentTime + 0.3);
      oscillator.stop(this.audioContext.currentTime + 0.3);
    } catch {
      // ignore audio errors
    }
  }

  private vibrate(pattern: number | number[]) {
    if (!this.config.vibrationEnabled || typeof navigator === 'undefined') return;
    if ('vibrate' in navigator) {
      try {
        (navigator as Navigator & { vibrate?: (p: number | number[]) => boolean }).vibrate?.(pattern);
      } catch {
        // ignore vibration errors
      }
    }
  }

  isSystemNotificationSupported(): boolean {
    if (isCapacitorNative()) return true;
    return typeof window !== 'undefined' && ('Notification' in window || 'serviceWorker' in navigator);
  }

  getPermissionStatus(): NormalizedNotificationPermission {
    if (isCapacitorNative()) {
      return this.nativePermState;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  }

  private async probeNativePermission(
    plugin: LocalNotificationsBridge | null,
    fallback: NativeChatNotificationFallbackBridge | null
  ): Promise<'granted' | 'denied' | 'default'> {
    let pluginStatus: 'granted' | 'denied' | 'default' | null = null;
    if (plugin && typeof plugin.checkPermissions === 'function') {
      try {
        const perm = await plugin.checkPermissions();
        pluginStatus = mapCapacitorPermissionDisplay(perm?.display);
        if (pluginStatus === 'granted') {
          return 'granted';
        }
      } catch (err) {
        console.warn('[OmniGe/Notify] LocalNotifications.checkPermissions failed:', err);
      }
    }

    if (fallback?.getNotificationStatus) {
      try {
        const statusRes = await fallback.getNotificationStatus();
        const fallbackStatus = mapCapacitorPermissionDisplay(statusRes?.display);
        if (fallbackStatus === 'granted' || pluginStatus === null) {
          return fallbackStatus;
        }
      } catch (err) {
        console.warn('[OmniGe/Notify] MediaPlayback.getNotificationStatus failed:', err);
      }
    }

    return pluginStatus ?? this.nativePermState;
  }

  async checkPermissionAsync(): Promise<NormalizedNotificationPermission> {
    if (isCapacitorNative()) {
      try {
        const plugin = await this.resolveNativePlugin();
        const fallback = this.resolveFallbackNotificationPlugin();
        this.nativePermState = await this.probeNativePermission(plugin, fallback);
        this.emitPermissionChanged();
        return this.nativePermState;
      } catch (err) {
        console.warn('[OmniGe/Notify] checkPermissionAsync failed:', err);
        return this.nativePermState;
      }
    }
    return this.getPermissionStatus();
  }

  /**
   * 在 Android 原生客户端首次登录后处于前台时，主动触发一次系统通知权限申请（避免后台收消息时弹窗被 Android 13+ 拦截）。
   * 仅当原生插件可用且真正调用了系统授权弹窗后才写入一次性标记，避免插件尚未就绪时被提前锁死。
   */
  async ensureForegroundPermissionPrompt(): Promise<boolean> {
    if (!isCapacitorNative() || typeof window === 'undefined') return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
    if (this.foregroundPromptPromise) return this.foregroundPromptPromise;

    this.foregroundPromptPromise = (async () => {
      try {
        this.initNotification();
        const [plugin, fallback] = await Promise.all([
          this.resolveNativePlugin(),
          Promise.resolve(this.resolveFallbackNotificationPlugin()),
        ]);
        if (!plugin && !fallback) {
          return false;
        }

        const status = await this.checkPermissionAsync();
        if (status === 'granted') return true;
        if (status === 'denied') return false;

        try {
          if (localStorage.getItem(FOREGROUND_PROMPT_FLAG_KEY) === '1') {
            return false;
          }
        } catch {
          // ignore storage access failure
        }

        const granted = await this.requestPermission();
        try {
          localStorage.setItem(FOREGROUND_PROMPT_FLAG_KEY, '1');
        } catch {
          // ignore storage write failure
        }
        return granted;
      } finally {
        this.foregroundPromptPromise = null;
      }
    })();

    return this.foregroundPromptPromise;
  }

  async showSystemNotification(
    title = '万物阁新消息',
    options?: SystemNotificationExtraOptions
  ): Promise<boolean> {
    if (!this.config.desktopEnabled) {
      console.info('[OmniGe/Notify] 已跳过系统通知：desktopEnabled=false');
      return false;
    }
    if (!this.isSystemNotificationSupported()) {
      return false;
    }

    const safeTitle = sanitizeNotificationText(title, '万物阁新消息');
    let safeBody = sanitizeNotificationText(options?.body);
    const brokenPrefix = safeBody.match(/^(?:null|undefined)\s*[:：]\s*(.*)$/i);
    if (brokenPrefix) {
      safeBody = `群成员: ${brokenPrefix[1].trim() || '发来一条新消息'}`;
    }

    const target = parseNotificationNavigation(
      { url: options?.url, openMailbox: options?.openMailbox },
      '/chat'
    );

    if (isCapacitorNative()) {
      const extraData: Record<string, unknown> = {
        url: target.url,
        openMailbox: target.openMailbox,
      };
      if (options?.data && typeof options.data === 'object') {
        const dataRec = options.data as Record<string, unknown>;
        if (typeof dataRec.roomId === 'string') extraData.roomId = dataRec.roomId;
        if (typeof dataRec.messageId === 'string') extraData.messageId = dataRec.messageId;
      }

      const notifId = computeSafeNotificationId(
        options?.tag ? `${options.tag}-${Date.now()}` : `${safeTitle}-${Date.now()}`
      );

      const plugin = await this.resolveNativePlugin();
      const fallback = this.resolveFallbackNotificationPlugin();

      await this.ensureNativeChannel(plugin);

      const current = await this.probeNativePermission(plugin, fallback);
      this.nativePermState = current;
      this.emitPermissionChanged();
      if (current !== 'granted') {
        console.warn('[OmniGe/Notify] 原生通知未发送：系统通知权限状态 =', current);
        // 绝不在后台静默回退为 Oscillator 蜂鸣声，也不在后台弹窗申请权限
        return false;
      }

      // 1. 优先通过 MediaPlayback.showChatNotification 发送（原生态 NotificationCompat.Builder：
      //    IMPORTANCE_HIGH(v2通道) + PRIORITY_HIGH + CATEGORY_MESSAGE + DEFAULT_ALL + VISIBILITY_PUBLIC），
      //    确保在 App 前台停留于其他页面或后台时也能弹出 Android 横幅通知
      if (fallback?.showChatNotification) {
        try {
          const dataRec =
            options?.data && typeof options.data === 'object'
              ? (options.data as Record<string, unknown>)
              : {};
          const res = await fallback.showChatNotification({
            id: notifId,
            title: safeTitle,
            body: safeBody,
            type: typeof dataRec.type === 'string' ? dataRec.type : undefined,
            roomId: typeof dataRec.roomId === 'string' ? dataRec.roomId : undefined,
            senderPersonaId:
              typeof dataRec.senderPersonaId === 'string' ? dataRec.senderPersonaId : undefined,
            targetPersonaId:
              typeof dataRec.targetPersonaId === 'string' ? dataRec.targetPersonaId : undefined,
            senderName: typeof dataRec.senderName === 'string' ? dataRec.senderName : undefined,
            isPat: Boolean(dataRec.isPat),
            tag: options?.tag,
            group: options?.group || options?.tag,
            url: target.url,
            openMailbox: target.openMailbox,
          });
          if (res?.shown) {
            console.info('[OmniGe/Notify] 原生通知发送成功 (MediaPlayback):', {
              notifId,
              channelId: CHAT_CHANNEL_ID,
              url: target.url,
            });
            return true;
          }
          console.warn('[OmniGe/Notify] MediaPlayback.showChatNotification 返回未展示:', res);
        } catch (err) {
          console.warn('[OmniGe/Notify] MediaPlayback.showChatNotification 异常，准备回退 LocalNotifications:', err);
        }
      }

      // 2. 回退到 Capacitor LocalNotifications.schedule（不传无 summary 的 group，避免 Android 折叠/吞掉横幅）
      if (plugin && typeof plugin.schedule === 'function') {
        try {
          await plugin.schedule({
            notifications: [
              {
                id: notifId,
                title: safeTitle,
                body: safeBody,
                channelId: CHAT_CHANNEL_ID,
                smallIcon: 'ic_stat_notify_white',
                iconColor: '#0EA5E9',
                autoCancel: true,
                extra: extraData,
              },
            ],
          });
          console.info('[OmniGe/Notify] 原生通知发送成功 (LocalNotifications):', {
            notifId,
            channelId: CHAT_CHANNEL_ID,
            url: target.url,
          });
          return true;
        } catch (err) {
          console.warn('[OmniGe/Notify] LocalNotifications.schedule 失败:', err);
        }
      }

      console.warn('[OmniGe/Notify] 原生通知双通道均未成功展示');
      return false;
    }

    if (this.getPermissionStatus() !== 'granted') return false;

    const nativeRest: NotificationOptions = { ...(options || {}) };
    delete (nativeRest as SystemNotificationExtraOptions).url;
    delete (nativeRest as SystemNotificationExtraOptions).openMailbox;
    delete (nativeRest as SystemNotificationExtraOptions).silentAlert;
    delete (nativeRest as SystemNotificationExtraOptions).group;
    const defaultIcon = getDefaultNotificationIconUrl();
    const defaultBadge = getDefaultNotificationBadgeUrl();
    const requestedIcon = sanitizeNotificationText(nativeRest.icon);
    const requestedBadge = sanitizeNotificationText(nativeRest.badge);

    const mergedOptions: NotificationOptions = {
      ...nativeRest,
      body: safeBody,
      icon: requestedIcon || defaultIcon,
      badge: requestedBadge || defaultBadge,
      data: {
        url: target.url,
        openMailbox: target.openMailbox,
        ...(nativeRest.data && typeof nativeRest.data === 'object' ? nativeRest.data : {}),
      },
    };

    const triggerWebAlertFeedback = () => {
      if (!options?.silentAlert) {
        if (this.config.soundEnabled) this.playBeep();
        if (this.config.vibrationEnabled) this.vibrate([120, 40, 120]);
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        let registration = await navigator.serviceWorker.getRegistration();
        if (!registration) {
          registration = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 600)),
          ]);
        }
        if (registration && typeof registration.showNotification === 'function') {
          await registration.showNotification(safeTitle, mergedOptions);
          triggerWebAlertFeedback();
          return true;
        }
      } catch {
        // fallback to window.Notification below
      }
    }

    if (typeof window !== 'undefined' && typeof window.Notification === 'function') {
      try {
        const notification = new window.Notification(safeTitle, mergedOptions);
        notification.onclick = () => {
          notification.close();
          this.handleNotificationAction(target.url, target.openMailbox);
        };
        if (this.config.autoCloseDelay > 0) {
          setTimeout(() => notification.close(), this.config.autoCloseDelay);
        }
        triggerWebAlertFeedback();
        return true;
      } catch {
        // ignore restricted WebView environments
      }
    }

    return false;
  }

  async notifyRoomMessage(params: {
    roomId: string;
    roomName?: string;
    senderName: string;
    content: string;
    avatar?: string;
    messageId?: string;
    isPat?: boolean;
  }): Promise<boolean> {
    if (params.messageId && !this.shownMessageDeduper.shouldProcess(`room:${params.messageId}`)) {
      return false;
    }
    const payload = buildRoomNotificationPayload(params);
    return this.showSystemNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      group: payload.group,
      url: payload.url,
      silentAlert: false,
      data: {
        type: 'room',
        roomId: params.roomId,
        senderName: params.senderName,
        isPat: Boolean(params.isPat),
        messageId: params.messageId,
      },
    });
  }

  async notifyDirectMessage(params: {
    senderPersonaId: string;
    senderName: string;
    content: string;
    avatar?: string;
    messageId?: string;
  }): Promise<boolean> {
    if (params.messageId && !this.shownMessageDeduper.shouldProcess(`dm:${params.messageId}`)) {
      return false;
    }
    const payload = buildDirectMessageNotificationPayload(params);
    return this.showSystemNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      group: payload.group,
      url: payload.url,
      silentAlert: false,
      data: {
        type: 'dm',
        senderPersonaId: params.senderPersonaId,
        senderName: params.senderName,
        messageId: params.messageId,
      },
    });
  }

  async notifySystemNotice(params: {
    id?: string;
    type?: string;
    title?: string;
    message: string;
  }) {
    if (params.id && !this.shownMessageDeduper.shouldProcess(`sys:${params.id}`)) {
      return;
    }
    const typeLabelMap: Record<string, string> = {
      persona_review: '角色审核通知',
      persona_approved: '角色审核通过',
      persona_rejected: '角色审核未通过',
      friend_request: '好友申请提醒',
      report: '举报处理结果',
      system: '万物阁系统通知',
    };
    const resolvedTitle =
      params.title ||
      (params.type && typeLabelMap[params.type]) ||
      (params.type?.includes('review') || params.type?.includes('persona')
        ? '角色审核通知'
        : '万物阁收件箱通知');

    await this.showSystemNotification(resolvedTitle, {
      body: params.message || '您有一条新的系统通知，点击查看',
      tag: `notif-${params.id || Date.now()}`,
      url: '/chat',
      openMailbox: true,
    });
  }

  startTitleFlashing(message = '💬 新消息', count: number = this.unreadCount) {
    if (!this.config.flashTitleEnabled || typeof document === 'undefined') return;
    this.unreadCount = count;
    if (this.interval) return;

    let flashCount = 0;
    this.interval = setInterval(() => {
      if (flashCount >= 12) {
        this.stopTitleFlashing();
        return;
      }
      document.title = flashCount % 2 === 0 ? `(${this.unreadCount}) ${message}` : this.originalTitle;
      flashCount++;
    }, 800);
  }

  stopTitleFlashing() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
      if (typeof document !== 'undefined') {
        document.title = this.originalTitle;
      }
      this.unreadCount = 0;
    }
  }

  updateUnreadCount(count: number) {
    if (count > 0 && typeof document !== 'undefined' && document.hidden) {
      this.startTitleFlashing('💬 新消息', count);
    } else {
      this.stopTitleFlashing();
    }
  }

  getUnreadGroups(): UnreadGroup[] {
    const groups: Map<string, UnreadGroup> = new Map();
    for (const [roomId, messages] of this.unreadMessages) {
      const lastMsg = messages[messages.length - 1];
      groups.set(roomId, {
        roomId,
        roomName:
          typeof lastMsg.roomId === 'object' && lastMsg.roomId ? lastMsg.roomId.name : '聊天室',
        messages,
        lastSender:
          sanitizeNotificationText(lastMsg.personaId?.displayName) ||
          sanitizeNotificationText(lastMsg.personaId?.name) ||
          '旅人',
        lastTime: new Date(lastMsg.createdAt || Date.now()),
        count: messages.length,
      });
    }
    return Array.from(groups.values());
  }

  clearRoomUnread(roomId: string) {
    this.unreadMessages.delete(roomId);
  }

  clearAllUnread() {
    this.unreadMessages.clear();
    this.stopTitleFlashing();
  }

  onNewMessage() {}

  getTotalUnreadCount(): number {
    let total = 0;
    for (const messages of this.unreadMessages.values()) {
      total += messages.length;
    }
    return total;
  }

  async requestPermission(): Promise<boolean> {
    if (isCapacitorNative()) {
      try {
        const plugin = await this.resolveNativePlugin();
        const fallback = this.resolveFallbackNotificationPlugin();
        await this.ensureNativeChannel(plugin);
        if (plugin && typeof plugin.requestPermissions === 'function') {
          try {
            const req = await plugin.requestPermissions();
            this.nativePermState = mapCapacitorPermissionDisplay(req?.display);
            this.emitPermissionChanged();
            if (this.nativePermState === 'granted') {
              return true;
            }
          } catch (err) {
            console.warn('[OmniGe/Notify] LocalNotifications.requestPermissions failed:', err);
          }
        }
        if (fallback?.requestChatNotificationPermission) {
          const req = await fallback.requestChatNotificationPermission();
          this.nativePermState = mapCapacitorPermissionDisplay(req?.display);
          this.emitPermissionChanged();
          return this.nativePermState === 'granted';
        }
        return this.nativePermState === 'granted';
      } catch (err) {
        console.warn('[OmniGe/Notify] requestPermission failed:', err);
        return false;
      }
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (window.Notification.permission === 'granted') return true;
    try {
      const result = await window.Notification.requestPermission();
      this.emitPermissionChanged();
      return result === 'granted';
    } catch {
      return false;
    }
  }

  testSound() {
    this.playBeep();
  }

  testVibration() {
    this.vibrate([150, 50, 150]);
  }
}

export const notificationService = new NotificationService();
