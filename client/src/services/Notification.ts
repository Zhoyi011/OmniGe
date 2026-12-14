// client/src/services/Notification.ts
// 浏览器与 PWA 原生系统通知服务（优先 Service Worker registration.showNotification，降级 new Notification；集成 Capacitor LocalNotifications 原生通知）

import { isCapacitorNative } from '../lib/supabase';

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
}

interface CapacitorLocalNotificationItem {
  title: string;
  body: string;
  id: number;
  channelId?: string;
  extra?: Record<string, unknown>;
}

interface CapacitorLocalNotificationsPlugin {
  checkPermissions: () => Promise<{ display?: string }>;
  requestPermissions: () => Promise<{ display?: string }>;
  schedule: (options: { notifications: CapacitorLocalNotificationItem[] }) => Promise<unknown>;
  addListener: (
    eventName: 'localNotificationActionPerformed',
    cb: (event: { notification?: { extra?: { url?: string; openMailbox?: boolean } } }) => void
  ) => Promise<unknown>;
  createChannel: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    sound?: string;
    vibration?: boolean;
  }) => Promise<unknown>;
}

const PERMISSION_EVENT = 'omnige:notification-permission-changed';

class NotificationService {
  private originalTitle: string;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unreadCount: number = 0;
  private audioContext: AudioContext | null = null;
  private swListenerBound = false;
  private nativePermState: 'granted' | 'denied' | 'prompt' = 'prompt';
  private nativeListenerInitialized = false;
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

  private async loadLocalNotifications(): Promise<CapacitorLocalNotificationsPlugin | null> {
    try {
      const pkg = ['@capacitor', 'local-notifications'].join('/');
      const mod = (await import(/* @vite-ignore */ pkg)) as {
        LocalNotifications?: CapacitorLocalNotificationsPlugin;
      };
      return mod?.LocalNotifications ?? null;
    } catch {
      return null;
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

  private handleNotificationAction(url?: string, openMailbox?: boolean) {
    if (typeof window === 'undefined') return;
    try {
      window.focus();
    } catch {
      // ignore focus error
    }
    if (url) {
      window.dispatchEvent(new CustomEvent('omnige:navigate', { detail: { to: url } }));
    }
    if (openMailbox) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('omnige:open-mailbox'));
      }, 60);
    }
  }

  initNotification() {
    if (typeof window === 'undefined') return;

    if (isCapacitorNative()) {
      if (!this.nativeListenerInitialized) {
        this.nativeListenerInitialized = true;
        void this.loadLocalNotifications().then((LocalNotifications) => {
          if (!LocalNotifications) return;
          void LocalNotifications.checkPermissions()
            .then((res) => {
              this.nativePermState =
                res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'prompt';
              window.dispatchEvent(
                new CustomEvent(PERMISSION_EVENT, { detail: this.getPermissionStatus() })
              );
            })
            .catch(() => {});

          LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
            const extra = event.notification?.extra;
            this.handleNotificationAction(extra?.url, Boolean(extra?.openMailbox));
          }).catch(() => {});

          LocalNotifications.createChannel({
            id: 'omnige_chat_channel',
            name: '万物阁聊天通知',
            description: '群聊与私聊消息高优先级通知',
            importance: 5,
            visibility: 1,
            sound: 'default',
            vibration: true,
          }).catch(() => {});
        });
      }
      return;
    }

    if (!this.swListenerBound && 'serviceWorker' in navigator) {
      this.swListenerBound = true;
      navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
        const payload = event.data;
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
            window.dispatchEvent(
              new CustomEvent(PERMISSION_EVENT, { detail: this.getPermissionStatus() })
            );
          };
        })
        .catch(() => {
          // ignore unsupported Permissions API query
        });
    }
  }

  subscribePermissionChange(cb: (status: NotificationPermission | 'unsupported') => void): () => void {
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
    return true;
  }

  getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (isCapacitorNative()) {
      return this.nativePermState as NotificationPermission;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return 'prompt';
    return window.Notification.permission;
  }

  async checkPermissionAsync(): Promise<NotificationPermission | 'unsupported'> {
    if (isCapacitorNative()) {
      try {
        const LocalNotifications = await this.loadLocalNotifications();
        if (!LocalNotifications) return 'prompt';
        const res = await LocalNotifications.checkPermissions();
        this.nativePermState =
          res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'prompt';
        window.dispatchEvent(
          new CustomEvent(PERMISSION_EVENT, { detail: this.getPermissionStatus() })
        );
        return this.nativePermState as NotificationPermission;
      } catch {
        return 'prompt';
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

    const targetUrl = options?.url || '/chat';
    const openMailbox = Boolean(options?.openMailbox);

    if (isCapacitorNative()) {
      try {
        const LocalNotifications = await this.loadLocalNotifications();
        if (!LocalNotifications) return false;

        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') {
          const req = await LocalNotifications.requestPermissions();
          this.nativePermState = req.display === 'granted' ? 'granted' : 'denied';
          window.dispatchEvent(
            new CustomEvent(PERMISSION_EVENT, { detail: this.getPermissionStatus() })
          );
          if (req.display !== 'granted') return false;
        } else {
          this.nativePermState = 'granted';
        }

        await LocalNotifications.schedule({
          notifications: [
            {
              title,
              body: options?.body || '',
              id: Math.floor(Math.random() * 2000000000) + 1,
              channelId: 'omnige_chat_channel',
              extra: {
                url: targetUrl,
                openMailbox,
              },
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

    const mergedOptions: NotificationOptions = {
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      ...nativeRest,
      data: {
        url: targetUrl,
        openMailbox,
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
          this.handleNotificationAction(targetUrl, openMailbox);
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
    const title = params.roomName || '万物阁群聊';
    const body = `${params.senderName}: ${params.content || '发来了一条新消息'}`;
    await this.showSystemNotification(title, {
      body,
      icon: params.avatar || '/pwa-192x192.png',
      tag: `room-${params.roomId}`,
      url: `/chat/${params.roomId}`,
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

  startTitleFlashing(message: string = '💬 新消息', count: number = this.unreadCount) {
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
        const LocalNotifications = await this.loadLocalNotifications();
        if (!LocalNotifications) return false;
        const req = await LocalNotifications.requestPermissions();
        this.nativePermState = req.display === 'granted' ? 'granted' : 'denied';
        window.dispatchEvent(
          new CustomEvent(PERMISSION_EVENT, { detail: this.getPermissionStatus() })
        );
        return req.display === 'granted';
      } catch {
        return false;
      }
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (window.Notification.permission === 'granted') return true;
    try {
      const result = await window.Notification.requestPermission();
      window.dispatchEvent(new CustomEvent(PERMISSION_EVENT, { detail: result }));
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
