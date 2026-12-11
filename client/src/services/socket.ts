// client/src/services/socket.ts
// 基于 Supabase Realtime（Postgres Changes + Presence + Broadcast）的实时通信服务

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapDbMessage } from './mappers';

type Listener = (...args: any[]) => void;

class SocketService {
  private listeners: Map<string, Set<Listener>> = new Map();
  private roomChannels: Map<string, RealtimeChannel> = new Map();
  private userChannel: RealtimeChannel | null = null;
  private connectedUserId: string | null = null;
  private currentRoomId: string | null = null;

  connect(_token: string, userId?: string) {
    if (!isSupabaseConfigured || !userId) return null;
    if (this.connectedUserId === userId && this.userChannel) {
      return this.userChannel;
    }

    this.disconnectUserChannel();
    this.connectedUserId = userId;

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
      .subscribe();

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

  private async hydrateAndEmitMessage(rawRow: Record<string, any>) {
    try {
      const { data } = await supabase
        .from('messages')
        .select(
          '*, personas(id, name, display_name, avatar_url, same_name_number, equipped, level, title)'
        )
        .eq('id', rawRow.id)
        .maybeSingle();

      if (data) {
        this.emit('new-message', mapDbMessage(data as Record<string, any>));
        return;
      }
    } catch {
      // fallback to raw payload
    }
    this.emit('new-message', mapDbMessage(rawRow));
  }

  joinRoom(roomId: string, userId: string, personaId: string) {
    if (!isSupabaseConfigured || !roomId) return;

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
    const ch = this.roomChannels.get(targetId);
    if (ch) {
      void supabase.removeChannel(ch);
      this.roomChannels.delete(targetId);
    }
    if (this.currentRoomId === targetId) {
      this.currentRoomId = null;
    }
  }

  sendTyping(roomId: string, data: { personaId?: string; personaName: string; isTyping: boolean }) {
    const ch = this.roomChannels.get(roomId);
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
    return Boolean(this.userChannel || this.roomChannels.size > 0);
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