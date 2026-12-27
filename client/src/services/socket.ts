// client/src/services/socket.ts
// 基于 Supabase Realtime（Postgres Changes + Presence + Broadcast）的实时通信服务

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapDbMessage, mapDbPrivateMessage } from './mappers';

type Listener = (...args: any[]) => void;

const PERSONA_SUMMARY_SELECT =
  'id, name, display_name, avatar_url, role_mode, category, ai_origin, instance_number, same_name_number, equipped, level, title';

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class SocketService {
  private listeners: Map<string, Set<Listener>> = new Map();
  private roomChannels: Map<string, RealtimeChannel> = new Map();
  private dmChannels: Map<string, RealtimeChannel> = new Map();
  private personaSummaryCache: Map<string, Record<string, any>> = new Map();
  private hydratedMessageIds: Set<string> = new Set();
  private userChannel: RealtimeChannel | null = null;
  private connectedUserId: string | null = null;
  private currentRoomId: string | null = null;

  cachePersonaSummary(persona: Record<string, any> | null | undefined) {
    if (!persona) return;
    const pid = persona.id || persona._id;
    if (!pid) return;
    this.personaSummaryCache.set(String(pid), {
      id: String(pid),
      name: persona.name || '旅人',
      display_name: persona.display_name || persona.displayName || persona.name || '旅人',
      avatar_url: persona.avatar_url || persona.avatar || '',
      role_mode: persona.role_mode || persona.roleMode || 'normal',
      category: persona.category || (persona.role_mode === 'oc' || persona.roleMode === 'oc' ? 'original' : 'public'),
      ai_origin: persona.ai_origin ?? persona.aiOrigin ?? null,
      instance_number: persona.instance_number ?? persona.instanceNumber ?? null,
      same_name_number: persona.same_name_number ?? persona.sameNameNumber ?? null,
      equipped: persona.equipped || (persona.avatarFrame ? { avatarFrame: persona.avatarFrame } : {}),
      level: persona.level ?? 1,
      title: persona.title || '初入星海',
    });
  }

  cachePersonaSummaries(list: Array<Record<string, any> | null | undefined>) {
    for (const item of list) {
      this.cachePersonaSummary(item);
    }
  }

  private async resolvePersonaRow(personaId: string): Promise<Record<string, any> | null> {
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
        this.cachePersonaSummary(data as Record<string, any>);
        return data as Record<string, any>;
      }
    } catch {
      // ignore and fall back to cache
    }
    return cached || null;
  }

  connect(_token: string, userId?: string) {
    if (!isSupabaseConfigured || !userId) return null;
    if (this.connectedUserId === userId && this.userChannel) {
      return this.userChannel;
    }

    this.disconnectUserChannel();
    this.connectedUserId = userId;

    let hasSubscribedOnce = false;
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
          const row = (payload.new || payload.old) as Record<string, any> | undefined;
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
          void this.hydrateAndEmitPrivateMessage(payload.new as Record<string, any>, 'dm-inbox-message');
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
          const raw = payload.new as Record<string, any> | undefined;
          if (!raw?.id || !raw?.room_id) return;
          if (String(raw.room_id) === this.currentRoomId) return;
          void this.hydrateAndEmitMessage(raw, 'background-room-message');
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (hasSubscribedOnce) {
            this.emit('user-channel-resync');
          }
          hasSubscribedOnce = true;
        }
      });

    this.userChannel = channel;
    return channel;
  }

  private disconnectUserChannel() {
    if (this.userChannel) {
      void supabase.removeChannel(this.userChannel);
      this.userChannel = null;
    }
    this.connectedUserId = null;
  }

  disconnect() {
    this.disconnectUserChannel();
    for (const ch of this.roomChannels.values()) {
      void supabase.removeChannel(ch);
    }
    this.roomChannels.clear();
    for (const ch of this.dmChannels.values()) {
      void supabase.removeChannel(ch);
    }
    this.dmChannels.clear();
    this.currentRoomId = null;
    this.listeners.clear();
  }

  on(event: string, callback: Listener) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }

  off(event: string, callback?: Listener) {
    if (!callback) {
      this.listeners.delete(event);
      return;
    }
    this.listeners.get(event)?.delete(callback);
  }

  emit(event: string, ...args: any[]) {
    const set = this.listeners.get(event);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(...args);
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
    rawRow: Record<string, any>,
    eventName: 'new-message' | 'background-room-message' = 'new-message'
  ) {
    const rawId = rawRow?.id ? String(rawRow.id) : '';
    if (rawId && !this.markHydratedMessageId(rawId)) {
      return;
    }

    try {
      let hydratedRow: Record<string, any> | null = null;
      const { data } = await supabase
        .from('messages')
        .select(`*, personas:persona_id(${PERSONA_SUMMARY_SELECT})`)
        .eq('id', rawRow.id)
        .maybeSingle();

      if (data) {
        hydratedRow = data as Record<string, any>;
      } else {
        await waitMs(150);
        const retry = await supabase
          .from('messages')
          .select(`*, personas:persona_id(${PERSONA_SUMMARY_SELECT})`)
          .eq('id', rawRow.id)
          .maybeSingle();
        if (retry.data) {
          hydratedRow = retry.data as Record<string, any>;
        }
      }

      const targetRow = hydratedRow || { ...rawRow };
      if (targetRow.personas && typeof targetRow.personas === 'object') {
        this.cachePersonaSummary(targetRow.personas as Record<string, any>);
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
    rawRow: Record<string, any>,
    eventName: 'dm-message' | 'dm-inbox-message' = 'dm-message'
  ) {
    try {
      const { data } = await supabase
        .from('private_messages')
        .select(`*, sender_persona:sender_persona_id(${PERSONA_SUMMARY_SELECT})`)
        .eq('id', rawRow.id)
        .maybeSingle();

      const targetRow = (data as Record<string, any> | null) || { ...rawRow };
      if (targetRow.sender_persona && typeof targetRow.sender_persona === 'object') {
        this.cachePersonaSummary(targetRow.sender_persona as Record<string, any>);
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

    if (roomId.startsWith('dm:')) {
      this.joinDmRoom(roomId, userId, personaId);
      return;
    }

    if (this.currentRoomId && this.currentRoomId !== roomId) {
      this.leaveRoom(this.currentRoomId);
    }
    this.currentRoomId = roomId;

    if (this.roomChannels.has(roomId)) {
      return;
    }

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
          void this.hydrateAndEmitMessage(payload.new as Record<string, any>);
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
          const updated = payload.new as Record<string, any>;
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
        if (status === 'SUBSCRIBED' && userId) {
          await channel.track({ userId, personaId, onlineAt: new Date().toISOString() });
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
    if (this.dmChannels.has(dmKey)) return;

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
          void this.hydrateAndEmitPrivateMessage(payload.new as Record<string, any>, 'dm-message');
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
          const updated = payload.new as Record<string, any>;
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
      .subscribe();

    this.dmChannels.set(dmKey, channel);
  }

  leaveDmRoom(dmKey: string) {
    if (!dmKey) return;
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

  sendMessage(..._args: any[]) {}
  switchPersona(..._args: any[]) {}

  onNewMessage(callback: (message: any) => void) {
    this.on('new-message', callback);
  }
  onUserJoined(callback: (data: any) => void) {
    this.on('user-joined', callback);
  }
  onUserLeft(callback: (data: any) => void) {
    this.on('user-left', callback);
  }
  onPersonaSwitched(callback: (data: any) => void) {
    this.on('persona-switched', callback);
  }
  onRoomOnlineCount(callback: (data: { roomId: string; count: number }) => void) {
    this.on('room-online-count', callback);
  }
  onFriendRequestReceived(callback: (data: any) => void) {
    this.on('friend-request-received', callback);
  }
  onFriendRequestAccepted(callback: (data: any) => void) {
    this.on('friend-request-accepted', callback);
  }
  onFriendRemoved(callback: (data: any) => void) {
    this.on('friend-removed', callback);
  }

  offNewMessage(callback?: (message: any) => void) {
    this.off('new-message', callback);
  }
  offRoomOnlineCount(callback?: (data: { roomId: string; count: number }) => void) {
    this.off('room-online-count', callback);
  }
  offFriendRequestReceived(callback?: (data: any) => void) {
    this.off('friend-request-received', callback);
  }
  offFriendRequestAccepted(callback?: (data: any) => void) {
    this.off('friend-request-accepted', callback);
  }
  offFriendRemoved(callback?: (data: any) => void) {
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

  getSocketInstance(): any {
    return this.userChannel;
  }
}

export const socketService = new SocketService();
export const getSocket = () => socketService.getSocketInstance();