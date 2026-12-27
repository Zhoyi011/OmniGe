// client/src/services/socket.ts
// 基于 Supabase Realtime（Postgres Changes + Presence + Broadcast）的实时通信服务

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { Message } from './api';
import { mapDbMessage, mapDbPrivateMessage } from './mappers';
import {
  DEFAULT_MAX_PERSONA_CACHE_ENTRIES,
  DEFAULT_RECOVERY_COOLDOWN_MS,
  DEFAULT_WATCHDOG_INTERVAL_MS,
  computeReconnectDelayMs,
  evaluateRoomChannelAction,
  isCooldownElapsed,
  setBoundedMapEntry,
  shouldReconnectChannel,
  shouldRecoverRealtimeTransport,
} from './socketResilience';
import { APP_RESUME_EVENT } from './authLifecycleService';

type AnyArgsFn = (...args: never[]) => void;
type PersonaSummaryRow = Record<string, unknown>;

interface ChannelMeta {
  userId: string;
  personaId: string;
  hasSubscribedOnce: boolean;
  retryCount: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
}

const PERSONA_SUMMARY_SELECT =
  'id, name, display_name, avatar_url, role_mode, category, ai_origin, instance_number, same_name_number, equipped, level, title';

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class SocketService {
  private listeners: Map<string, Set<AnyArgsFn>> = new Map();
  private roomChannels: Map<string, RealtimeChannel> = new Map();
  private roomMeta: Map<string, ChannelMeta> = new Map();
  private dmChannels: Map<string, RealtimeChannel> = new Map();
  private dmMeta: Map<string, ChannelMeta> = new Map();
  private personaSummaryCache: Map<string, PersonaSummaryRow> = new Map();
  private hydratedMessageIds: Set<string> = new Set();
  private userChannel: RealtimeChannel | null = null;
  private userRetryCount = 0;
  private userRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private userHasSubscribedOnce = false;
  private connectedUserId: string | null = null;
  private currentRoomId: string | null = null;
  private lifecycleAttached = false;
  private lastRecoveryAtMs = 0;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;

  private clearTimer(timer: ReturnType<typeof setTimeout> | null): null {
    if (timer !== null) {
      clearTimeout(timer);
    }
    return null;
  }

  private startWatchdog() {
    if (this.watchdogTimer !== null || typeof window === 'undefined') {
      return;
    }
    this.watchdogTimer = setInterval(() => {
      this.runHeartbeatWatchdog();
    }, DEFAULT_WATCHDOG_INTERVAL_MS);
  }

  private stopWatchdog() {
    if (this.watchdogTimer !== null) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private runHeartbeatWatchdog() {
    if (!isSupabaseConfigured) return;
    const hasActiveSubscriptions = Boolean(
      this.connectedUserId || this.roomMeta.size > 0 || this.dmMeta.size > 0
    );
    if (!hasActiveSubscriptions) return;

    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const isSocketConnected = supabase.realtime.isConnected();

    if (
      shouldRecoverRealtimeTransport({
        isSocketConnected,
        hasActiveSubscriptions,
        isOnline,
      })
    ) {
      try {
        supabase.realtime.connect();
      } catch {
        // ignore transient socket connect errors
      }
      this.recoverConnections(true);
      return;
    }

    if (isSocketConnected && isOnline) {
      void supabase.realtime.sendHeartbeat().catch(() => undefined);
    }

    const hasDegradedChannel =
      (this.connectedUserId &&
        (!this.userChannel ||
          this.userChannel.state === 'closed' ||
          this.userChannel.state === 'errored')) ||
      Array.from(this.roomMeta.keys()).some((roomId) => {
        const ch = this.roomChannels.get(roomId);
        return !ch || ch.state === 'closed' || ch.state === 'errored';
      }) ||
      Array.from(this.dmMeta.keys()).some((dmKey) => {
        const ch = this.dmChannels.get(dmKey);
        return !ch || ch.state === 'closed' || ch.state === 'errored';
      });

    if (hasDegradedChannel && isOnline) {
      this.recoverConnections(true);
    }
  }

  async syncRealtimeAuth(accessToken?: string | null): Promise<void> {
    if (!isSupabaseConfigured || !accessToken || !accessToken.includes('.')) return;
    try {
      await supabase.realtime.setAuth(accessToken);
    } catch {
      // ignore transient realtime auth sync errors
    }
  }

  private attachLifecycleListeners() {
    if (this.lifecycleAttached || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.lifecycleAttached = true;
    window.addEventListener('online', this.handleWakeRecovery);
    window.addEventListener(APP_RESUME_EVENT, this.handleWakeRecovery);
    document.addEventListener('visibilitychange', this.handleVisibilityRecovery);
  }

  private handleVisibilityRecovery = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.recoverConnections(false);
    }
  };

  private handleWakeRecovery = () => {
    this.recoverConnections(false);
  };

  recoverConnections(bypassCooldown = false) {
    if (!isSupabaseConfigured) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const now = Date.now();
    if (!bypassCooldown && !isCooldownElapsed(this.lastRecoveryAtMs, now, DEFAULT_RECOVERY_COOLDOWN_MS)) {
      return;
    }
    this.lastRecoveryAtMs = now;

    const hasActiveSubscriptions = Boolean(
      this.connectedUserId || this.roomMeta.size > 0 || this.dmMeta.size > 0
    );
    if (hasActiveSubscriptions && !supabase.realtime.isConnected()) {
      try {
        supabase.realtime.connect();
      } catch {
        // ignore transient socket connect errors
      }
    }

    // 恢复用户事件通道
    if (this.connectedUserId) {
      const state = this.userChannel?.state;
      if (!this.userChannel || state === 'closed' || state === 'errored') {
        const uid = this.connectedUserId;
        this.userRetryTimer = this.clearTimer(this.userRetryTimer);
        this.openUserChannel(uid);
      }
    }

    // 恢复当前房间通道
    for (const [roomId, meta] of this.roomMeta.entries()) {
      const ch = this.roomChannels.get(roomId);
      const action = evaluateRoomChannelAction({
        hasChannel: Boolean(ch),
        channelState: ch?.state ?? null,
        prevPersonaId: meta.personaId,
        nextPersonaId: meta.personaId,
      });
      if (action === 'join' || action === 'rejoin') {
        meta.retryTimer = this.clearTimer(meta.retryTimer);
        this.reopenRoomChannel(roomId, meta.userId, meta.personaId);
      }
    }

    // 恢复活跃私聊通道
    for (const [dmKey, meta] of this.dmMeta.entries()) {
      const ch = this.dmChannels.get(dmKey);
      const state = ch?.state;
      if (!ch || state === 'closed' || state === 'errored') {
        meta.retryTimer = this.clearTimer(meta.retryTimer);
        this.reopenDmChannel(dmKey, meta.userId, meta.personaId);
      }
    }
  }

  cachePersonaSummary(persona: PersonaSummaryRow | null | undefined) {
    if (!persona) return;
    const pid = persona.id || persona._id;
    if (!pid) return;
    setBoundedMapEntry(
      this.personaSummaryCache,
      String(pid),
      {
        id: String(pid),
        name: persona.name || '旅人',
        display_name: persona.display_name || persona.displayName || persona.name || '旅人',
        avatar_url: persona.avatar_url || persona.avatar || '',
        role_mode: persona.role_mode || persona.roleMode || 'normal',
        category:
          persona.category ||
          (persona.role_mode === 'oc' || persona.roleMode === 'oc' ? 'original' : 'public'),
        ai_origin: persona.ai_origin ?? persona.aiOrigin ?? null,
        instance_number: persona.instance_number ?? persona.instanceNumber ?? null,
        same_name_number: persona.same_name_number ?? persona.sameNameNumber ?? null,
        equipped:
          persona.equipped || (persona.avatarFrame ? { avatarFrame: persona.avatarFrame } : {}),
        level: persona.level ?? 1,
        title: persona.title || '初入星海',
      },
      DEFAULT_MAX_PERSONA_CACHE_ENTRIES
    );
  }

  cachePersonaSummaries(list: Array<PersonaSummaryRow | null | undefined>) {
    for (const item of list) {
      this.cachePersonaSummary(item);
    }
  }

  private async resolvePersonaRow(personaId: string): Promise<PersonaSummaryRow | null> {
    if (!personaId) return null;
    const cached = this.personaSummaryCache.get(String(personaId));
    if (cached && cached.name && cached.name !== '旅人') {
      return cached;
    }

    try {
      const { data } = await supabase
        .from('personas')
        .select(PERSONA_SUMMARY_SELECT)
        .eq('id', personaId)
        .maybeSingle();
      if (data) {
        const row = data as unknown as PersonaSummaryRow;
        this.cachePersonaSummary(row);
        return row;
      }
    } catch {
      // ignore and fall back to cache
    }
    return cached || null;
  }

  connect(token: string, userId?: string) {
    if (!isSupabaseConfigured || !userId) return null;
    this.attachLifecycleListeners();
    this.startWatchdog();
    if (token && token.includes('.')) {
      void this.syncRealtimeAuth(token);
    }

    if (
      this.connectedUserId === userId &&
      this.userChannel &&
      this.userChannel.state !== 'closed' &&
      this.userChannel.state !== 'errored'
    ) {
      return this.userChannel;
    }

    this.disconnectUserChannel();
    this.connectedUserId = userId;
    this.userRetryCount = 0;
    this.userHasSubscribedOnce = false;
    return this.openUserChannel(userId);
  }

  private openUserChannel(userId: string): RealtimeChannel | null {
    if (!isSupabaseConfigured || !userId || this.connectedUserId !== userId) return null;

    if (this.userChannel) {
      void supabase.removeChannel(this.userChannel);
      this.userChannel = null;
    }

    const channel = supabase
      .channel(`user-events:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          this.emit('notification', payload.new);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          this.emit('notification-updated', payload.new);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          this.emit('notification-deleted', payload.old);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'friendships',
        },
        (payload) => {
          const row = (payload.new || payload.old) as Record<string, unknown> | undefined;
          if (!row) return;
          if (payload.eventType === 'INSERT' && row.status === 'pending') {
            this.emit('friend-request-received', row);
          } else if (payload.eventType === 'UPDATE' && row.status === 'accepted') {
            this.emit('friend-request-accepted', row);
          } else if (payload.eventType === 'DELETE') {
            this.emit('friend-removed', row);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'private_messages',
          filter: `receiver_user_id=eq.${userId}`,
        },
        (payload) => {
          void this.hydrateAndEmitPrivateMessage(
            payload.new as Record<string, unknown>,
            'dm-inbox-message'
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'private_messages',
          filter: `receiver_user_id=eq.${userId}`,
        },
        (payload) => {
          this.emit('dm-inbox-updated', payload.new);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          const raw = payload.new as Record<string, unknown> | undefined;
          if (!raw?.id || !raw?.room_id) return;
          if (String(raw.room_id) === this.currentRoomId) return;
          void this.hydrateAndEmitMessage(raw, 'background-room-message');
        }
      )
      .subscribe((status) => {
        if (this.userChannel !== channel || this.connectedUserId !== userId) return;
        if (status === 'SUBSCRIBED') {
          this.userRetryCount = 0;
          this.userRetryTimer = this.clearTimer(this.userRetryTimer);
          if (this.userHasSubscribedOnce) {
            this.emit('user-channel-resync');
          }
          this.userHasSubscribedOnce = true;
        } else if (shouldReconnectChannel(status)) {
          if (this.userRetryTimer !== null) return;
          const delay = computeReconnectDelayMs(this.userRetryCount++);
          this.userRetryTimer = setTimeout(() => {
            this.userRetryTimer = null;
            if (this.connectedUserId === userId) {
              this.openUserChannel(userId);
            }
          }, delay);
        }
      });

    this.userChannel = channel;
    return channel;
  }

  private disconnectUserChannel() {
    this.userRetryTimer = this.clearTimer(this.userRetryTimer);
    if (this.userChannel) {
      void supabase.removeChannel(this.userChannel);
      this.userChannel = null;
    }
    this.connectedUserId = null;
    this.userHasSubscribedOnce = false;
    this.userRetryCount = 0;
  }

  disconnect() {
    this.stopWatchdog();
    this.disconnectUserChannel();
    for (const meta of this.roomMeta.values()) {
      this.clearTimer(meta.retryTimer);
    }
    this.roomMeta.clear();
    for (const ch of this.roomChannels.values()) {
      void supabase.removeChannel(ch);
    }
    this.roomChannels.clear();
    for (const meta of this.dmMeta.values()) {
      this.clearTimer(meta.retryTimer);
    }
    this.dmMeta.clear();
    for (const ch of this.dmChannels.values()) {
      void supabase.removeChannel(ch);
    }
    this.dmChannels.clear();
    this.currentRoomId = null;
    this.listeners.clear();
  }

  on<T extends unknown[] = unknown[]>(event: string, callback: (...args: T) => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback as unknown as AnyArgsFn);
  }

  off<T extends unknown[] = unknown[]>(event: string, callback?: (...args: T) => void) {
    if (!callback) {
      this.listeners.delete(event);
      return;
    }
    this.listeners.get(event)?.delete(callback as unknown as AnyArgsFn);
  }

  emit(event: string, ...args: unknown[]) {
    const set = this.listeners.get(event);
    if (!set) return;
    set.forEach((fn) => {
      try {
        (fn as (...a: unknown[]) => void)(...args);
      } catch {
        // isolate listener errors
      }
    });
  }

  private markHydratedMessageId(id: string): boolean {
    if (!id) return true;
    if (this.hydratedMessageIds.has(id)) return false;
    this.hydratedMessageIds.add(id);
    if (this.hydratedMessageIds.size > 300) {
      const oldest = this.hydratedMessageIds.values().next().value;
      if (oldest) this.hydratedMessageIds.delete(oldest);
    }
    return true;
  }

  private async hydrateAndEmitMessage(
    rawRow: Record<string, unknown>,
    eventName: 'new-message' | 'background-room-message' = 'new-message'
  ) {
    const rawId = rawRow?.id ? String(rawRow.id) : '';
    if (rawId && !this.markHydratedMessageId(rawId)) {
      return;
    }

    try {
      let hydratedRow: Record<string, unknown> | null = null;
      const { data } = await supabase
        .from('messages')
        .select(`*, personas:persona_id(${PERSONA_SUMMARY_SELECT})`)
        .eq('id', rawRow.id)
        .maybeSingle();

      if (data) {
        hydratedRow = data as unknown as Record<string, unknown>;
      } else {
        await waitMs(150);
        const retry = await supabase
          .from('messages')
          .select(`*, personas:persona_id(${PERSONA_SUMMARY_SELECT})`)
          .eq('id', rawRow.id)
          .maybeSingle();
        if (retry.data) {
          hydratedRow = retry.data as unknown as Record<string, unknown>;
        }
      }

      const targetRow = hydratedRow || { ...rawRow };
      if (targetRow.personas && typeof targetRow.personas === 'object') {
        this.cachePersonaSummary(targetRow.personas as PersonaSummaryRow);
      } else if (targetRow.persona_id) {
        const resolvedPersona = await this.resolvePersonaRow(String(targetRow.persona_id));
        if (resolvedPersona) {
          targetRow.personas = resolvedPersona;
        }
      }

      this.emit(eventName, mapDbMessage(targetRow));
      return;
    } catch {
      // fallback below
    }

    const fallbackRow = { ...rawRow };
    if (fallbackRow.persona_id && !fallbackRow.personas) {
      const cached = await this.resolvePersonaRow(String(fallbackRow.persona_id));
      if (cached) {
        fallbackRow.personas = cached;
      }
    }
    this.emit(eventName, mapDbMessage(fallbackRow));
  }

  private async hydrateAndEmitPrivateMessage(
    rawRow: Record<string, unknown>,
    eventName: 'dm-message' | 'dm-inbox-message' = 'dm-message'
  ) {
    try {
      const { data } = await supabase
        .from('private_messages')
        .select(`*, sender_persona:sender_persona_id(${PERSONA_SUMMARY_SELECT})`)
        .eq('id', rawRow.id)
        .maybeSingle();

      const targetRow = (data as unknown as Record<string, unknown> | null) || { ...rawRow };
      if (targetRow.sender_persona && typeof targetRow.sender_persona === 'object') {
        this.cachePersonaSummary(targetRow.sender_persona as PersonaSummaryRow);
      } else if (targetRow.sender_persona_id) {
        const resolvedPersona = await this.resolvePersonaRow(String(targetRow.sender_persona_id));
        if (resolvedPersona) {
          targetRow.sender_persona = resolvedPersona;
        }
      }

      this.emit(eventName, mapDbPrivateMessage(targetRow));
      return;
    } catch {
      // fallback below
    }

    const fallbackRow = { ...rawRow };
    if (fallbackRow.sender_persona_id && !fallbackRow.sender_persona) {
      const cached = await this.resolvePersonaRow(String(fallbackRow.sender_persona_id));
      if (cached) {
        fallbackRow.sender_persona = cached;
      }
    }
    this.emit(eventName, mapDbPrivateMessage(fallbackRow));
  }

  joinRoom(roomId: string, userId: string, personaId: string) {
    if (!isSupabaseConfigured || !roomId) return;
    this.attachLifecycleListeners();
    this.startWatchdog();

    if (roomId.startsWith('dm:')) {
      this.joinDmRoom(roomId, userId, personaId);
      return;
    }

    if (this.currentRoomId && this.currentRoomId !== roomId) {
      this.leaveRoom(this.currentRoomId);
    }
    this.currentRoomId = roomId;

    const existingChannel = this.roomChannels.get(roomId);
    const existingMeta = this.roomMeta.get(roomId);
    const action = evaluateRoomChannelAction({
      hasChannel: Boolean(existingChannel),
      channelState: existingChannel?.state ?? null,
      prevPersonaId: existingMeta?.personaId ?? null,
      nextPersonaId: personaId,
    });

    if (action === 'noop') {
      return;
    }
    if (action === 'retrack' && existingChannel && existingMeta) {
      existingMeta.personaId = personaId;
      existingMeta.userId = userId;
      if (existingChannel.state === 'joined' && userId) {
        void existingChannel.track({ userId, personaId, onlineAt: new Date().toISOString() });
      }
      return;
    }

    this.reopenRoomChannel(roomId, userId, personaId);
  }

  private reopenRoomChannel(roomId: string, userId: string, personaId: string) {
    const prevChannel = this.roomChannels.get(roomId);
    if (prevChannel) {
      void supabase.removeChannel(prevChannel);
      this.roomChannels.delete(roomId);
    }

    const prevMeta = this.roomMeta.get(roomId);
    const meta: ChannelMeta = prevMeta
      ? {
          ...prevMeta,
          userId,
          personaId,
          retryTimer: this.clearTimer(prevMeta.retryTimer),
        }
      : {
          userId,
          personaId,
          hasSubscribedOnce: false,
          retryCount: 0,
          retryTimer: null,
        };
    this.roomMeta.set(roomId, meta);

    const channel = supabase.channel(`room:${roomId}`, {
      config: { presence: { key: `${userId}:${personaId}` } },
    });

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          void this.hydrateAndEmitMessage(payload.new as Record<string, unknown>);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const updated = payload.new as Record<string, unknown>;
          if (updated.is_recalled) {
            this.emit('message-recalled', { messageId: updated.id, roomId });
          } else if (updated.is_deleted) {
            this.emit('message-deleted', { messageId: updated.id, roomId });
          }
        }
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const count = Object.keys(state).length;
        this.emit('room-online-count', { roomId, count });
      })
      .on('broadcast', { event: 'user-typing' }, (payload) => {
        this.emit('user-typing', payload.payload);
      })
      .subscribe(async (status) => {
        if (this.roomChannels.get(roomId) !== channel) return;
        const currentMeta = this.roomMeta.get(roomId);
        if (!currentMeta) return;

        if (status === 'SUBSCRIBED') {
          currentMeta.retryCount = 0;
          currentMeta.retryTimer = this.clearTimer(currentMeta.retryTimer);
          if (currentMeta.userId) {
            await channel.track({
              userId: currentMeta.userId,
              personaId: currentMeta.personaId,
              onlineAt: new Date().toISOString(),
            });
          }
          if (currentMeta.hasSubscribedOnce) {
            this.emit('room-channel-resync', { roomId });
            this.emit('reconnect', { roomId });
          }
          currentMeta.hasSubscribedOnce = true;
        } else if (shouldReconnectChannel(status)) {
          if (currentMeta.retryTimer !== null) return;
          const delay = computeReconnectDelayMs(currentMeta.retryCount++);
          currentMeta.retryTimer = setTimeout(() => {
            currentMeta.retryTimer = null;
            if (this.roomMeta.has(roomId) && this.currentRoomId === roomId) {
              this.reopenRoomChannel(roomId, currentMeta.userId, currentMeta.personaId);
            }
          }, delay);
        }
      });

    this.roomChannels.set(roomId, channel);
  }

  leaveRoom(roomId?: string) {
    const targetId = roomId || this.currentRoomId;
    if (!targetId) return;
    if (targetId.startsWith('dm:')) {
      this.leaveDmRoom(targetId);
      return;
    }
    const meta = this.roomMeta.get(targetId);
    if (meta) {
      this.clearTimer(meta.retryTimer);
      this.roomMeta.delete(targetId);
    }
    const ch = this.roomChannels.get(targetId);
    if (ch) {
      void supabase.removeChannel(ch);
      this.roomChannels.delete(targetId);
    }
    if (this.currentRoomId === targetId) {
      this.currentRoomId = null;
    }
  }

  joinDmRoom(dmKey: string, userId: string, personaId: string) {
    if (!isSupabaseConfigured || !dmKey) return;
    this.attachLifecycleListeners();
    this.startWatchdog();

    const existing = this.dmChannels.get(dmKey);
    if (existing && existing.state !== 'closed' && existing.state !== 'errored') {
      return;
    }

    this.reopenDmChannel(dmKey, userId, personaId);
  }

  private reopenDmChannel(dmKey: string, userId: string, personaId: string) {
    const prevChannel = this.dmChannels.get(dmKey);
    if (prevChannel) {
      void supabase.removeChannel(prevChannel);
      this.dmChannels.delete(dmKey);
    }

    const prevMeta = this.dmMeta.get(dmKey);
    const meta: ChannelMeta = prevMeta
      ? {
          ...prevMeta,
          userId,
          personaId,
          retryTimer: this.clearTimer(prevMeta.retryTimer),
        }
      : {
          userId,
          personaId,
          hasSubscribedOnce: false,
          retryCount: 0,
          retryTimer: null,
        };
    this.dmMeta.set(dmKey, meta);

    const channel = supabase.channel(`dm:${dmKey}`, {
      config: { presence: { key: `${userId}:${personaId}` } },
    });

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'private_messages',
          filter: `dm_key=eq.${dmKey}`,
        },
        (payload) => {
          void this.hydrateAndEmitPrivateMessage(
            payload.new as Record<string, unknown>,
            'dm-message'
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'private_messages',
          filter: `dm_key=eq.${dmKey}`,
        },
        (payload) => {
          const updated = payload.new as Record<string, unknown>;
          if (updated.is_recalled) {
            this.emit('dm-recalled', { messageId: updated.id, dmKey });
          } else {
            this.emit('dm-updated', updated);
          }
        }
      )
      .on('broadcast', { event: 'user-typing' }, (payload) => {
        this.emit('dm-typing', payload.payload);
      })
      .subscribe((status) => {
        if (this.dmChannels.get(dmKey) !== channel) return;
        const currentMeta = this.dmMeta.get(dmKey);
        if (!currentMeta) return;

        if (status === 'SUBSCRIBED') {
          currentMeta.retryCount = 0;
          currentMeta.retryTimer = this.clearTimer(currentMeta.retryTimer);
          if (currentMeta.hasSubscribedOnce) {
            this.emit('dm-channel-resync', { dmKey });
          }
          currentMeta.hasSubscribedOnce = true;
        } else if (shouldReconnectChannel(status)) {
          if (currentMeta.retryTimer !== null) return;
          const delay = computeReconnectDelayMs(currentMeta.retryCount++);
          currentMeta.retryTimer = setTimeout(() => {
            currentMeta.retryTimer = null;
            if (this.dmMeta.has(dmKey)) {
              this.reopenDmChannel(dmKey, currentMeta.userId, currentMeta.personaId);
            }
          }, delay);
        }
      });

    this.dmChannels.set(dmKey, channel);
  }

  leaveDmRoom(dmKey: string) {
    if (!dmKey) return;
    const meta = this.dmMeta.get(dmKey);
    if (meta) {
      this.clearTimer(meta.retryTimer);
      this.dmMeta.delete(dmKey);
    }
    const ch = this.dmChannels.get(dmKey);
    if (ch) {
      void supabase.removeChannel(ch);
      this.dmChannels.delete(dmKey);
    }
  }

  sendTyping(roomId: string, data: { personaId?: string; personaName: string; isTyping: boolean }) {
    const ch = roomId.startsWith('dm:') ? this.dmChannels.get(roomId) : this.roomChannels.get(roomId);
    if (!ch) return;
    const payload = { roomId, ...data };
    if (ch.state === 'joined') {
      void ch.send({
        type: 'broadcast',
        event: 'user-typing',
        payload,
      });
    } else if (typeof ch.httpSend === 'function') {
      void ch.httpSend('user-typing', payload).catch(() => undefined);
    }
  }

  sendMessage(..._args: unknown[]) {
    void _args;
  }
  switchPersona(..._args: unknown[]) {
    void _args;
  }

  onNewMessage(callback: (message: Message) => void) {
    this.on('new-message', callback);
  }
  onUserJoined(callback: (data: Record<string, unknown>) => void) {
    this.on('user-joined', callback);
  }
  onUserLeft(callback: (data: Record<string, unknown>) => void) {
    this.on('user-left', callback);
  }
  onPersonaSwitched(callback: (data: Record<string, unknown>) => void) {
    this.on('persona-switched', callback);
  }
  onRoomOnlineCount(callback: (data: { roomId: string; count: number }) => void) {
    this.on('room-online-count', callback);
  }
  onFriendRequestReceived(callback: (data: Record<string, unknown>) => void) {
    this.on('friend-request-received', callback);
  }
  onFriendRequestAccepted(callback: (data: Record<string, unknown>) => void) {
    this.on('friend-request-accepted', callback);
  }
  onFriendRemoved(callback: (data: Record<string, unknown>) => void) {
    this.on('friend-removed', callback);
  }

  offNewMessage(callback?: (message: Message) => void) {
    this.off('new-message', callback);
  }
  offRoomOnlineCount(callback?: (data: { roomId: string; count: number }) => void) {
    this.off('room-online-count', callback);
  }
  offFriendRequestReceived(callback?: (data: Record<string, unknown>) => void) {
    this.off('friend-request-received', callback);
  }
  offFriendRequestAccepted(callback?: (data: Record<string, unknown>) => void) {
    this.off('friend-request-accepted', callback);
  }
  offFriendRemoved(callback?: (data: Record<string, unknown>) => void) {
    this.off('friend-removed', callback);
  }

  removeAllListeners() {
    this.listeners.clear();
  }

  isConnected(): boolean {
    return Boolean(this.userChannel || this.roomChannels.size > 0 || this.dmChannels.size > 0);
  }

  getSocketId(): string | undefined {
    return this.connectedUserId || undefined;
  }

  getSocketInstance(): RealtimeChannel | null {
    return this.userChannel;
  }
}

export const socketService = new SocketService();
export const getSocket = () => socketService.getSocketInstance();