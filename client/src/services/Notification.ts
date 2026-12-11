// client/src/services/Notification.ts
// 纯前端静态展示版通知服务（移除 404 音频预加载及 Capacitor 原生依赖）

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

class NotificationService {
  private originalTitle: string;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unreadCount: number = 0;
  private audioContext: AudioContext | null = null;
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
    } catch {}
  }

  saveConfig(config: Partial<NotificationConfig>) {
    this.config = { ...this.config, ...config };
    try {
      localStorage.setItem('notification_config', JSON.stringify(this.config));
    } catch {}
  }

  getConfig() {
    return { ...this.config };
  }

  async initNotification() {
    // 展示模式下不强制弹窗申请权限，也不预加载不存在的音频文件
  }

  private playBeep() {
    if (!this.config.soundEnabled || typeof window === 'undefined') return;
    try {
      if (!this.audioContext) {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        this.audioContext = new AudioCtx();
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
    } catch {}
  }

  private vibrate(pattern: number | number[]) {
    if (!this.config.vibrationEnabled || typeof navigator === 'undefined') return;
    if ('vibrate' in navigator) {
      try {
        (navigator as any).vibrate(pattern);
      } catch {}
    }
  }

  isSystemNotificationSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window && typeof window.Notification === 'function';
  }

  getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (!this.isSystemNotificationSupported()) return 'unsupported';
    return window.Notification.permission;
  }

  showSystemNotification(title = '万物阁新消息', options?: NotificationOptions) {
    if (this.config.soundEnabled) this.playBeep();
    if (this.config.vibrationEnabled) this.vibrate([120, 40, 120]);
    if (!this.config.desktopEnabled || !this.isSystemNotificationSupported()) return;
    if (window.Notification.permission !== 'granted') return;

    try {
      const notification = new window.Notification(title, {
        icon: '/pwa-192x192.png',
        ...options,
      });
      if (this.config.autoCloseDelay > 0) {
        setTimeout(() => notification.close(), this.config.autoCloseDelay);
      }
    } catch {
      // ignore restricted WebView environments
    }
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
        roomName: typeof lastMsg.roomId === 'object' && lastMsg.roomId ? lastMsg.roomId.name : '聊天室',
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
    if (!this.isSystemNotificationSupported()) return false;
    if (window.Notification.permission === 'granted') return true;
    try {
      const result = await window.Notification.requestPermission();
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