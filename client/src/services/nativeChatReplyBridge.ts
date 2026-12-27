// client/src/services/nativeChatReplyBridge.ts
// Capacitor Android 原生通知快捷回复 & 气泡会话桥接服务：
// - 仅在 Capacitor Android 原生环境启用，Web / PWA / Tauri / iOS 零副作用
// - 向原生 MODE_PRIVATE SharedPreferences 同步最小回复会话（Supabase URL、公开 key、JWT、活跃角色、群聊角色映射）
//   与本地账号脱敏拦截列表（blockedAccountNames，绝不上传服务端）
// - 监听原生快捷回复结果事件并通知站内刷新未读/消息列表

import { supabase } from '../lib/supabase';
import { resolveSupabaseClientKey } from '../lib/supabaseKey';
import { getCapacitorGlobal, isCapacitorNativeRuntime } from '../utils/capacitorBridge';
import { isAndroidCapacitorPlatform } from './fcmPushHelpers';
import { sanitizeNotificationPath } from './notificationHelpers';

interface MediaPlaybackChatReplyPlugin {
  syncChatReplySession?: (options: {
    supabaseUrl?: string;
    supabaseAnonKey?: string;
    accessToken?: string;
    refreshToken?: string;
    userId?: string;
    activePersonaId?: string;
    activePersonaName?: string;
    blockedAccountNames?: string[];
    roomPersonaMap?: Record<string, string>;
  }) => Promise<{ saved?: boolean }>;
  clearChatReplySession?: () => Promise<{ cleared?: boolean }>;
  openFullChatFromBubble?: (options: { url: string }) => Promise<{ opened?: boolean; url?: string }>;
  clearConversationNotification?: (options: { id: number }) => Promise<{ cleared?: boolean }>;
  addListener?: (
    eventName: 'chatDirectReplyResult',
    listener: (event: {
      roomId?: string;
      peerPersonaId?: string;
      type?: string;
      success?: boolean;
      messageId?: string;
    }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface SyncAuthContextInput {
  userId: string | null;
  username?: string | null;
  email?: string | null;
  activePersonaId?: string | null;
  activePersonaName?: string | null;
}

class NativeChatReplyBridge {
  private authUnsubscribe: (() => void) | null = null;
  private replyListenerBound = false;
  private cachedRoomPersonaMap: Record<string, string> = {};
  private lastBlockedNames: string[] = [];
  private lastActivePersonaId = '';
  private lastActivePersonaName = '';

  isAndroidNative(): boolean {
    if (typeof window === 'undefined' || !isCapacitorNativeRuntime()) return false;
    const cap = getCapacitorGlobal() as { isNativePlatform?: () => boolean; getPlatform?: () => string } | null;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    return isAndroidCapacitorPlatform(cap, ua);
  }

  private getPlugin(): MediaPlaybackChatReplyPlugin | null {
    if (!this.isAndroidNative()) return null;
    const cap = getCapacitorGlobal();
    const injected = cap?.Plugins?.MediaPlayback as MediaPlaybackChatReplyPlugin | undefined;
    return injected || null;
  }

  private resolveSupabaseEnv(): { url: string; key: string } {
    const env =
      typeof import.meta !== 'undefined' &&
      (import.meta as { env?: Record<string, string | undefined> }).env
        ? (import.meta as { env: Record<string, string | undefined> }).env
        : {};
    const { url, key } = resolveSupabaseClientKey(env);
    return { url, key };
  }

  private collectBlockedAccountNames(input?: {
    username?: string | null;
    email?: string | null;
  }): string[] {
    const set = new Set<string>(this.lastBlockedNames);
    const pushIfValid = (raw: unknown) => {
      if (typeof raw !== 'string') return;
      const trimmed = raw.trim();
      if (trimmed.length >= 2) {
        set.add(trimmed);
      }
    };
    pushIfValid(input?.username);
    pushIfValid(input?.email);
    const merged = Array.from(set).slice(0, 16);
    this.lastBlockedNames = merged;
    return merged;
  }

  private ensureListenersBound(): void {
    const plugin = this.getPlugin();
    if (!plugin) return;

    if (!this.replyListenerBound && typeof plugin.addListener === 'function') {
      this.replyListenerBound = true;
      void plugin
        .addListener('chatDirectReplyResult', (event) => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('omnige:native-direct-reply', { detail: event }));
            if (event?.success && event?.roomId) {
              window.dispatchEvent(
                new CustomEvent('omnige:room-marked-read', { detail: { roomId: event.roomId } })
              );
            }
          }
        })
        .catch(() => {
          this.replyListenerBound = false;
        });
    }

    if (!this.authUnsubscribe) {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || !session?.user?.id) {
          void this.clearSession();
          return;
        }
        const meta = session.user.user_metadata as Record<string, unknown> | undefined;
        const blocked = this.collectBlockedAccountNames({
          username: typeof meta?.username === 'string' ? meta.username : null,
          email: typeof session.user.email === 'string' ? session.user.email : null,
        });
        const { url, key } = this.resolveSupabaseEnv();
        const activePlugin = this.getPlugin();
        if (!activePlugin?.syncChatReplySession) return;
        void activePlugin
          .syncChatReplySession({
            supabaseUrl: url,
            supabaseAnonKey: key,
            accessToken: session.access_token,
            refreshToken: session.refresh_token,
            userId: session.user.id,
            activePersonaId: this.lastActivePersonaId || undefined,
            activePersonaName: this.lastActivePersonaName || undefined,
            blockedAccountNames: blocked,
            roomPersonaMap: this.cachedRoomPersonaMap,
          })
          .catch(() => {
            // 静默忽略非关键桥接异常
          });
      });
      this.authUnsubscribe = () => {
        try {
          data.subscription.unsubscribe();
        } catch {
          // ignore
        }
      };
    }
  }

  async syncAuthSession(input: SyncAuthContextInput): Promise<void> {
    if (!this.isAndroidNative()) return;
    const cleanUserId = input.userId ? input.userId.trim() : '';
    if (!cleanUserId) {
      await this.clearSession();
      return;
    }

    this.ensureListenersBound();

    if (input.activePersonaId) {
      this.lastActivePersonaId = input.activePersonaId.trim();
    }
    if (input.activePersonaName) {
      this.lastActivePersonaName = input.activePersonaName.trim();
    }
    const blocked = this.collectBlockedAccountNames({
      username: input.username,
      email: input.email,
    });

    const plugin = this.getPlugin();
    if (!plugin?.syncChatReplySession) return;

    try {
      const { data } = await supabase.auth.getSession();
      const session = data?.session;
      if (!session?.access_token || !session?.user?.id) return;

      const meta = session.user.user_metadata as Record<string, unknown> | undefined;
      const allBlocked = this.collectBlockedAccountNames({
        username: typeof meta?.username === 'string' ? meta.username : input.username,
        email: typeof session.user.email === 'string' ? session.user.email : input.email,
      });
      const { url, key } = this.resolveSupabaseEnv();

      await plugin.syncChatReplySession({
        supabaseUrl: url,
        supabaseAnonKey: key,
        accessToken: session.access_token,
        refreshToken: session.refresh_token,
        userId: session.user.id,
        activePersonaId: this.lastActivePersonaId || undefined,
        activePersonaName: this.lastActivePersonaName || undefined,
        blockedAccountNames: allBlocked.length > 0 ? allBlocked : blocked,
        roomPersonaMap: this.cachedRoomPersonaMap,
      });
    } catch {
      // ignore session bridge errors
    }
  }

  syncRoomSpeakerPersona(roomId: string, personaId: string, personaDisplayName?: string): void {
    const cleanRoom = (roomId || '').trim();
    const cleanPersona = (personaId || '').trim();
    if (!cleanRoom || !cleanPersona) return;

    this.cachedRoomPersonaMap[cleanRoom] = cleanPersona;
    this.lastActivePersonaId = cleanPersona;
    if (personaDisplayName && personaDisplayName.trim()) {
      this.lastActivePersonaName = personaDisplayName.trim();
    }

    const plugin = this.getPlugin();
    if (!plugin?.syncChatReplySession) return;

    void plugin
      .syncChatReplySession({
        activePersonaId: cleanPersona,
        activePersonaName: this.lastActivePersonaName || undefined,
        roomPersonaMap: { [cleanRoom]: cleanPersona },
      })
      .catch(() => {
        // ignore
      });
  }

  async clearSession(): Promise<void> {
    this.cachedRoomPersonaMap = {};
    this.lastBlockedNames = [];
    this.lastActivePersonaId = '';
    this.lastActivePersonaName = '';

    const plugin = this.getPlugin();
    if (!plugin?.clearChatReplySession) return;
    try {
      await plugin.clearChatReplySession();
    } catch {
      // ignore
    }
  }

  async openFullChatFromBubble(rawUrl: string): Promise<boolean> {
    const safeUrl = sanitizeNotificationPath(rawUrl, '/chat');
    const plugin = this.getPlugin();
    if (plugin?.openFullChatFromBubble) {
      try {
        const res = await plugin.openFullChatFromBubble({ url: safeUrl });
        return Boolean(res?.opened);
      } catch {
        // fall through to browser navigation
      }
    }
    return false;
  }
}

export const nativeChatReplyBridge = new NativeChatReplyBridge();
