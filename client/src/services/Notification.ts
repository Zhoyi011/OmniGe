// client/src/services/Notification.ts
// 跨端系统通知服务：Capacitor 原生本地通知（零字面量导入，防 Rollup 报错）+ Web/PWA Service Worker + 浏览器 Notification 降级

import { isCapacitorNative } from '../lib/supabase';
import {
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

interface CapacitorBridgeGlobal {
  Plugins?: {
    LocalNotifications?: LocalNotificationsBridge;
  };
  isNativePlatform?: () => boolean;
  isPluginAvailable?: (name: string) => boolean;
  registerPlugin?: <T>(pluginName: string) => T;
}

const PERMISSION_EVENT = 'omnige:notification-permission-changed';
const CHAT_CHANNEL_ID = 'omnige_chat_channel';

class NotificationService {
  private originalTitle: string;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unreadCount = 0;
  private audioContext: AudioContext | null = null;
  private swListenerBound = false;
  private nativePermState: 'granted' | 'denied' | 'default' = 'default';
  private nativeListenerInitialized = false;
  private nativeChannelReady = false;
  private cachedNativePlugin: LocalNotificationsBridge | null = null;
  private pendingNavigation: NotificationNavigationTarget | null = null;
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

  /**
   * 安全加载 Capacitor LocalNotifications 原生插件：
   * 1. 优先复用原生注入的 window.Capacitor.Plugins.LocalNotifications
   * 2. 次选通过变量拼接动态导入（彻底规避 Vite/Rollup 静态解析报错）
   * 3. 兜底使用 Capacitor.registerPlugin('LocalNotifications') 绑定原生桥接代理
   */
  private async resolveNativePlugin(): Promise<LocalNotificationsBridge | null> {
    if (!isCapacitorNative() || typeof window === 'undefined') return null;
    if (this.cachedNativePlugin) return this.cachedNativePlugin;

    const cap = (window as unknown as { Capacitor?: CapacitorBridgeGlobal }).Capacitor;
    if (cap?.Plugins?.LocalNotifications) {
      this.cachedNativePlugin = cap.Plugins.LocalNotifications;
      return this.cachedNativePlugin;
    }

    try {
      const pluginPkg = ['@capacitor', 'local-notifications'].join('/');
      const mod = (await import(/* @vite-ignore */ pluginPkg)) as {
        LocalNotifications?: LocalNotificationsBridge;
      };
      if (mod?.LocalNotifications) {
        this.cachedNativePlugin = mod.LocalNotifications;
        return this.cachedNativePlugin;
      }
    } catch {
      // Packaged WebView without import map falls through to Capacitor native bridge registration
    }

    if (typeof cap?.registerPlugin === 'function') {
      try {
        const plugin = cap.registerPlugin<LocalNotificationsBridge>('LocalNotifications');
        if (plugin) {
          this.cachedNativePlugin = plugin;
          return plugin;
        }
      } catch {
        // fall through to @capacitor/core dynamic registration
      }
    }

    try {
      const corePkg = ['@capacitor', 'core'].join('/');
      const coreMod = (await import(/* @vite-ignore */ corePkg)) as {
        registerPlugin?: <T>(pluginName: string) => T;
      };
      if (typeof coreMod?.registerPlugin === 'function') {
        const plugin = coreMod.registerPlugin<LocalNotificationsBridge>('LocalNotifications');
        if (plugin) {
          this.cachedNativePlugin = plugin;
          return plugin;
        }
      }
    } catch {
      // ignore if core package cannot be resolved
    }

    return null;
  }

  private async ensureNativeChannel(plugin: LocalNotificationsBridge): Promise<void> {
    if (this.nativeChannelReady || typeof plugin.createChannel !== 'function') return;
    this.nativeChannelReady = true;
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
    } catch {
      this.nativeChannelReady = false;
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
      if (!this.nativeListenerInitialized) {
        this.nativeListenerInitialized = true;
        void this.resolveNativePlugin().then((plugin) => {
          if (!plugin) return;

          void this.ensureNativeChannel(plugin);

          void plugin
            .checkPermissions()
            .then((res) => {
              this.nativePermState = mapCapacitorPermissionDisplay(res?.display);
              this.emitPermissionChanged();
            })
            .catch(() => {});

          if (typeof plugin.addListener === 'function') {
            void plugin
              .addListener('localNotificationActionPerformed', (event) => {
                const payload = event.notification?.extra ?? event.notification?.data;
                const target = parseNotificationNavigation(payload, '/chat');
                this.handleNotificationAction(target.url, target.openMailbox);
              })
              .catch(() => {});
          }
        });
      }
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
        if (!plugin) return this.nativePermState;
        const res = await plugin.checkPermissions();
        this.nativePermState = mapCapacitorPermissionDisplay(res?.display);
        this.emitPermissionChanged();
        return this.nativePermState;
      } catch {
        return this.nativePermState;
      }
    }
    return this.getPermissionStatus();
  }

  async showSystemNotification(
    title = '万物阁新消息',
    options?: SystemNotificationExtraOptions
  ): Promise<boolean> {
    if (!options?.silentAlert) {
      if (this.config.soundEnabled) this.playBeep();
      if (this.config.vibrationEnabled) this.vibrate([120, 40, 120]);
    }
    if (!this.config.desktopEnabled || !this.isSystemNotificationSupported()) return false;

    const target = parseNotificationNavigation(
      { url: options?.url, openMailbox: options?.openMailbox },
      '/chat'
    );

    if (isCapacitorNative()) {
      try {
        const plugin = await this.resolveNativePlugin();
        if (!plugin) return false;

        await this.ensureNativeChannel(plugin);

        const perm = await plugin.checkPermissions();
        const current = mapCapacitorPermissionDisplay(perm?.display);
        if (current !== 'granted') {
          const req = await plugin.requestPermissions();
          this.nativePermState = mapCapacitorPermissionDisplay(req?.display);
          this.emitPermissionChanged();
          if (this.nativePermState !== 'granted') return false;
        } else {
          this.nativePermState = 'granted';
          this.emitPermissionChanged();
        }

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

        await plugin.schedule({
          notifications: [
            {
              id: notifId,
              title,
              body: options?.body || '',
              channelId: CHAT_CHANNEL_ID,
              group: options?.group || options?.tag,
              autoCancel: true,
              extra: extraData,
            },
          ],
        });
        return true;
      } catch {
        return false;
      }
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
        if (!plugin) return false;
        await this.ensureNativeChannel(plugin);
        const req = await plugin.requestPermissions();
        this.nativePermState = mapCapacitorPermissionDisplay(req?.display);
        this.emitPermissionChanged();
        return this.nativePermState === 'granted';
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
