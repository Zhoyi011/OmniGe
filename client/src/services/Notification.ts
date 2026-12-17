// client/src/services/Notification.ts
// 跨端系统通知服务：Capacitor 原生本地通知（零字面量导入，防 Rollup 报错）+ MediaPlayback 原生兜底 + Web/PWA Service Worker + 浏览器 Notification 降级

import { isCapacitorNative } from '../lib/supabase';
import { getCapacitorGlobal, resolveCapacitorPlugin } from '../utils/capacitorBridge';
import {
  buildDirectMessageNotificationPayload,
  buildRoomNotificationPayload,
  computeSafeNotificationId,
  mapCapacitorPermissionDisplay,
  parseNotificationNavigation,
  type NormalizedNotificationPermission,
  type NotificationNavigationTarget,
} from './notificationHelpers';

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
const CHAT_CHANNEL_ID = 'omnige_chat_channel';
const FOREGROUND_PROMPT_FLAG_KEY = 'omnige_notif_perm_prompted_v1';

class NotificationService {
  private originalTitle: string;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unreadCount = 0;
  private audioContext: AudioContext | null = null;
  private swListenerBound = false;
  private nativePermState: 'granted' | 'denied' | 'default' = 'default';
  private nativeListenerInitialized = false;
  private nativeInitPromise: Promise<void> | null = null;
  private nativeChannelReady = false;
  private cachedNativePlugin: LocalNotificationsBridge | null = null;
  private cachedFallbackPlugin: NativeChatNotificationFallbackBridge | null = null;
  private fallbackListenerBound = false;
  private pendingNavigation: NotificationNavigationTarget | null = null;
  private foregroundPromptPromise: Promise<boolean> | null = null;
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
      const saved = localStorage.getItem('notification_config');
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
      localStorage.setItem('notification_config', JSON.stringify(this.config));
    } catch {
      // ignore storage errors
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
    if (this.nativeChannelReady) return;
    let created = false;

    if (plugin && typeof plugin.createChannel === 'function') {
      try {
        // 省略 sound 字段以使用 Android 系统默认高优先级通知铃声（传入不存在的 raw 文件名会导致静音）
        await plugin.createChannel({
          id: CHAT_CHANNEL_ID,
          name: '万物阁聊天通知',
          description: '群聊与私聊消息高优先级横幅与提示音通知',
          importance: 5,
          visibility: 1,
          vibration: true,
          lights: true,
        });
        created = true;
      } catch {
        // fallback below
      }
    }

    const fallback = this.resolveFallbackNotificationPlugin();
    if (fallback?.ensureChatNotificationChannel) {
      try {
        await fallback.ensureChatNotificationChannel();
        created = true;
      } catch {
        // ignore native channel fallback error
      }
    }

    this.nativeChannelReady = created;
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
    window.dispatchEvent(new CustomEvent('omnige:navigate', { detail: { to: target.url } }));
    if (target.openMailbox) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('omnige:open-mailbox'));
      }, 60);
    }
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
            return;
          }

          await this.ensureNativeChannel(plugin);

          if (plugin && typeof plugin.checkPermissions === 'function') {
            try {
              const res = await plugin.checkPermissions();
              this.nativePermState = mapCapacitorPermissionDisplay(res?.display);
              this.emitPermissionChanged();
            } catch {
              // fallback permission probe below
            }
          } else if (fallback?.getNotificationStatus) {
            try {
              const res = await fallback.getNotificationStatus();
              this.nativePermState = mapCapacitorPermissionDisplay(res?.display);
              this.emitPermissionChanged();
            } catch {
              // ignore status probe error
            }
          }

          if (plugin && typeof plugin.addListener === 'function') {
            try {
              await plugin.addListener('localNotificationActionPerformed', (event) => {
                const payload = event.notification?.extra ?? event.notification?.data;
                const target = parseNotificationNavigation(payload, '/chat');
                this.handleNotificationAction(target.url, target.openMailbox);
              });
            } catch {
              // ignore listener registration failure
            }
          }

          if (fallback && !this.fallbackListenerBound) {
            this.fallbackListenerBound = true;
            if (typeof fallback.addListener === 'function') {
              try {
                await fallback.addListener('chatNotificationTapped', (event) => {
                  const target = parseNotificationNavigation(event, '/chat');
                  this.handleNotificationAction(target.url, target.openMailbox);
                });
              } catch {
                // ignore fallback listener registration failure
              }
            }
            if (typeof fallback.consumePendingNotificationTap === 'function') {
              try {
                const pendingTap = await fallback.consumePendingNotificationTap();
                if (pendingTap?.url) {
                  const target = parseNotificationNavigation(pendingTap, '/chat');
                  this.handleNotificationAction(target.url, target.openMailbox);
                }
              } catch {
                // ignore cold-start tap read failure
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

  async checkPermissionAsync(): Promise<NormalizedNotificationPermission> {
    if (isCapacitorNative()) {
      try {
        const plugin = await this.resolveNativePlugin();
        if (plugin && typeof plugin.checkPermissions === 'function') {
          const res = await plugin.checkPermissions();
          this.nativePermState = mapCapacitorPermissionDisplay(res?.display);
          this.emitPermissionChanged();
          return this.nativePermState;
        }
        const fallback = this.resolveFallbackNotificationPlugin();
        if (fallback?.getNotificationStatus) {
          const res = await fallback.getNotificationStatus();
          this.nativePermState = mapCapacitorPermissionDisplay(res?.display);
          this.emitPermissionChanged();
          return this.nativePermState;
        }
        return this.nativePermState;
      } catch {
        return this.nativePermState;
      }
    }
    return this.getPermissionStatus();
  }

  /**
   * 在 Android 原生客户端首次登录后处于前台时，主动触发一次系统通知权限申请（避免后台收消息时弹窗被 Android 13+ 拦截）。
   */
  async ensureForegroundPermissionPrompt(): Promise<boolean> {
    if (!isCapacitorNative() || typeof window === 'undefined') return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
    if (this.foregroundPromptPromise) return this.foregroundPromptPromise;

    this.foregroundPromptPromise = (async () => {
      try {
        this.initNotification();
        const status = await this.checkPermissionAsync();
        if (status === 'granted') return true;
        if (status === 'denied') return false;

        try {
          if (localStorage.getItem(FOREGROUND_PROMPT_FLAG_KEY) === '1') {
            return false;
          }
          localStorage.setItem(FOREGROUND_PROMPT_FLAG_KEY, '1');
        } catch {
          // ignore storage access failure
        }

        return await this.requestPermission();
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
    if (!this.config.desktopEnabled || !this.isSystemNotificationSupported()) return false;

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
        options?.tag ? `${options.tag}-${Date.now()}` : `${title}-${Date.now()}`
      );

      const plugin = await this.resolveNativePlugin();
      const fallback = this.resolveFallbackNotificationPlugin();

      await this.ensureNativeChannel(plugin);

      let current: 'granted' | 'denied' | 'default' = this.nativePermState;
      if (plugin && typeof plugin.checkPermissions === 'function') {
        try {
          const perm = await plugin.checkPermissions();
          current = mapCapacitorPermissionDisplay(perm?.display);
        } catch {
          // fallback status probe below
        }
      } else if (fallback?.getNotificationStatus) {
        try {
          const perm = await fallback.getNotificationStatus();
          current = mapCapacitorPermissionDisplay(perm?.display);
        } catch {
          // ignore
        }
      }

      this.nativePermState = current;
      this.emitPermissionChanged();
      if (current !== 'granted') {
        // 绝不在后台静默回退为 Oscillator 蜂鸣声，也不在后台弹窗申请权限
        return false;
      }

      if (plugin && typeof plugin.schedule === 'function') {
        try {
          await plugin.schedule({
            notifications: [
              {
                id: notifId,
                title,
                body: options?.body || '',
                channelId: CHAT_CHANNEL_ID,
                smallIcon: 'ic_stat_omnige',
                iconColor: '#0EA5E9',
                group: options?.group || options?.tag,
                autoCancel: true,
                extra: extraData,
              },
            ],
          });
          return true;
        } catch {
          // 继续尝试 MediaPlaybackPlugin 原生 NotificationManagerCompat 兜底发送
        }
      }

      if (fallback?.showChatNotification) {
        try {
          const res = await fallback.showChatNotification({
            id: notifId,
            title,
            body: options?.body || '',
            group: options?.group || options?.tag,
            url: target.url,
            openMailbox: target.openMailbox,
          });
          return Boolean(res?.shown);
        } catch {
          return false;
        }
      }

      return false;
    }

    if (this.getPermissionStatus() !== 'granted') return false;

    const nativeRest: NotificationOptions = { ...(options || {}) };
    delete (nativeRest as SystemNotificationExtraOptions).url;
    delete (nativeRest as SystemNotificationExtraOptions).openMailbox;
    delete (nativeRest as SystemNotificationExtraOptions).silentAlert;
    delete (nativeRest as SystemNotificationExtraOptions).group;

    const mergedOptions: NotificationOptions = {
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      ...nativeRest,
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
          await registration.showNotification(title, mergedOptions);
          triggerWebAlertFeedback();
          return true;
        }
      } catch {
        // fallback to window.Notification below
      }
    }

    if (typeof window !== 'undefined' && typeof window.Notification === 'function') {
      try {
        const notification = new window.Notification(title, mergedOptions);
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
  }) {
    const payload = buildRoomNotificationPayload(params);
    await this.showSystemNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      tag: payload.tag,
      group: payload.group,
      url: payload.url,
      silentAlert: false,
      data: {
        roomId: params.roomId,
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
  }) {
    const payload = buildDirectMessageNotificationPayload(params);
    await this.showSystemNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      tag: payload.tag,
      group: payload.group,
      url: payload.url,
      silentAlert: false,
      data: {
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
        lastSender: lastMsg.personaId?.displayName || lastMsg.personaId?.name || '旅人',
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
        await this.ensureNativeChannel(plugin);
        if (plugin && typeof plugin.requestPermissions === 'function') {
          const req = await plugin.requestPermissions();
          this.nativePermState = mapCapacitorPermissionDisplay(req?.display);
          this.emitPermissionChanged();
          return this.nativePermState === 'granted';
        }
        const fallback = this.resolveFallbackNotificationPlugin();
        if (fallback?.requestChatNotificationPermission) {
          const req = await fallback.requestChatNotificationPermission();
          this.nativePermState = mapCapacitorPermissionDisplay(req?.display);
          this.emitPermissionChanged();
          return this.nativePermState === 'granted';
        }
        return false;
      } catch {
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
