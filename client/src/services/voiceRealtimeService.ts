// client/src/services/voiceRealtimeService.ts
// 语音房权威状态同步服务（Supabase Postgres RPC + Realtime postgres_changes + Presence 在线感知）

import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseKeepaliveCredentials, isSupabaseConfigured, supabase } from '../lib/supabase';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import {
  createDefaultWatchPartyState,
  type VoiceRoomMember,
  type VoiceRoomMessage,
  type VoiceRoomState,
  type VoiceSeat,
  type WatchControlMode,
} from './voiceTypes';
import { normalizeMusicControlMode } from '../utils/voiceRoomHelpers';
import { shouldAcceptIncomingPavilionState, type ActivePersonaEntry } from '../utils/musicPavilionHelpers';
import { APP_RESUME_EVENT } from './authLifecycleService';
import {
  DEFAULT_RECOVERY_COOLDOWN_MS,
  computeReconnectDelayMs,
  isCooldownElapsed,
  shouldReconnectChannel,
} from './socketResilience';

function buildEmptySeats(): VoiceSeat[] {
  return Array.from({ length: 8 }, (_, index) => ({
    index,
    persona: null,
    userId: null,
    muted: true,
    isLocked: false,
    isMutedByHost: false,
  }));
}

export function normalizeVoiceRoomState(
  roomId: string,
  creatorId: string,
  rawState: unknown,
  members: VoiceRoomMember[] = []
): VoiceRoomState {
  const s = (rawState && typeof rawState === 'object' ? rawState : {}) as Record<string, unknown>;
  const rawSeats = Array.isArray(s.seats) ? s.seats : [];
  const seats: VoiceSeat[] =
    rawSeats.length === 8
      ? rawSeats.map((rawItem: unknown, idx: number) => {
          const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<
            string,
            unknown
          >;
          return {
            index: typeof item.index === 'number' ? item.index : idx,
            persona: (item.persona as VoiceSeat['persona']) || null,
            userId: item.userId ? String(item.userId) : null,
            muted: Boolean(item.muted),
            isLocked: Boolean(item.isLocked),
            isMutedByHost: Boolean(item.isMutedByHost),
          };
        })
      : buildEmptySeats();

  const rawWatch = (
    s.watchParty && typeof s.watchParty === 'object' ? s.watchParty : {}
  ) as Record<string, unknown>;
  const defaults = createDefaultWatchPartyState();
  const controlMode: WatchControlMode =
    rawWatch.controlMode === 'host_and_admin' || rawWatch.controlMode === 'host_admin_speaker'
      ? rawWatch.controlMode
      : 'host_only';

  return {
    roomId: String(s.roomId || roomId),
    creatorId: String(s.creatorId || creatorId || ''),
    members,
    seats,
    hostSeat: (s.hostSeat as VoiceRoomState['hostSeat']) || null,
    intimacySeatEnabled: Boolean(s.intimacySeatEnabled),
    intimacySeat: (s.intimacySeat as VoiceRoomState['intimacySeat']) || null,
    intimacySeatApplicants: Array.isArray(s.intimacySeatApplicants)
      ? (s.intimacySeatApplicants as VoiceRoomState['intimacySeatApplicants'])
      : [],
    admins: Array.isArray(s.admins) ? s.admins.map(String) : [],
    musicControlMode: normalizeMusicControlMode(s.musicControlMode),
    sharedMusic: (s.sharedMusic as VoiceRoomState['sharedMusic']) || null,
    watchParty: {
      ...defaults,
      ...rawWatch,
      enabled: Boolean(rawWatch.enabled),
      controlMode,
      platform:
        rawWatch.platform === 'youtube' || rawWatch.platform === 'bilibili'
          ? rawWatch.platform
          : null,
      videoId: typeof rawWatch.videoId === 'string' ? rawWatch.videoId : '',
      part: Number(rawWatch.part || 1),
      rawUrl: typeof rawWatch.rawUrl === 'string' ? rawWatch.rawUrl : '',
      title: typeof rawWatch.title === 'string' ? rawWatch.title : '',
      isPlaying: Boolean(rawWatch.isPlaying),
      baseTime: Number(rawWatch.baseTime || 0),
      updatedAt: Number(rawWatch.updatedAt || Date.now()),
      updatedBy: (rawWatch.updatedBy as VoiceRoomState['watchParty']['updatedBy']) || null,
    },
    activePersonas: Array.isArray(s.activePersonas)
      ? (s.activePersonas as ActivePersonaEntry[])
          .filter((p) => p && p.userId && p.personaId)
          .map((p) => ({
            ...p,
            userId: String(p.userId),
            personaId: String(p.personaId),
            displayName: String(p.displayName || p.name || '旅人'),
            name: String(p.name || p.displayName || '旅人'),
            avatar: p.avatar || DEFAULT_AVATAR_URL,
          }))
      : [],
  };
}

function mapDbVoiceMessage(row: Record<string, unknown>): VoiceRoomMessage {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    userId: row.user_id ? String(row.user_id) : null,
    personaId: row.persona_id ? String(row.persona_id) : null,
    sender: String(row.sender_name || '旅人'),
    senderAvatar: row.sender_avatar ? String(row.sender_avatar) : '',
    content: String(row.content || ''),
    msgType:
      row.msg_type === 'system' || row.msg_type === 'gift' || row.msg_type === 'music_card'
        ? row.msg_type
        : 'text',
    metadata:
      row.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, unknown>)
        : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export interface VoiceRoomSubscriptionHandlers {
  onStateChange: (state: VoiceRoomState) => void;
  onRoomClosed: (reason?: string) => void;
  onMessageReceived: (message: VoiceRoomMessage) => void;
  onGiftEffect?: (payload: {
    senderName: string;
    targetName: string;
    giftName: string;
    giftImage?: string;
    diamondCost?: number;
  }) => void;
  onReconnect?: () => void;
}

interface VoiceSubscriptionRecord {
  roomId: string;
  creatorId: string;
  member: VoiceRoomMember;
  handlers: VoiceRoomSubscriptionHandlers;
  hasSubscribedOnce: boolean;
  retryCount: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
}

class VoiceRealtimeService {
  private channels: Map<string, RealtimeChannel> = new Map();
  private subscriptions: Map<string, VoiceSubscriptionRecord> = new Map();
  private memberSnapshots: Map<string, VoiceRoomMember[]> = new Map();
  private rawStateSnapshots: Map<string, { creatorId: string; rawState: unknown }> = new Map();
  private exitedRoomIds: Set<string> = new Set();
  private lifecycleAttached = false;
  private lastRecoveryAtMs = 0;

  markAccountLeftRoom(roomId: string) {
    if (!roomId) return;
    this.exitedRoomIds.add(roomId);
    this.memberSnapshots.delete(roomId);
    this.rawStateSnapshots.delete(roomId);
  }

  clearAccountLeftRoom(roomId: string) {
    if (!roomId) return;
    this.exitedRoomIds.delete(roomId);
  }

  hasAccountLeftRoom(roomId: string): boolean {
    return this.exitedRoomIds.has(roomId);
  }

  keepaliveLeaveAccount(roomId: string) {
    if (!roomId || typeof fetch !== 'function') return;
    const creds = getSupabaseKeepaliveCredentials();
    if (!creds.configured || !creds.accessToken) return;
    const baseUrl = creds.url.trim().replace(/\/+$/, '');
    try {
      void fetch(`${baseUrl}/rest/v1/rpc/rpc_voice_room_multi_persona`, {
        method: 'POST',
        headers: {
          apikey: creds.key,
          Authorization: `Bearer ${creds.accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          p_room_id: roomId,
          p_action: 'leave_account',
          p_payload: {},
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // ignore keepalive failures
    }
  }

  private extractUpdatedAt(rawState: unknown): number {
    if (!rawState || typeof rawState !== 'object') return 0;
    const val = (rawState as Record<string, unknown>).updatedAt;
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  }

  private extractStateVersion(rawState: unknown): number {
    if (!rawState || typeof rawState !== 'object') return 0;
    const val = (rawState as Record<string, unknown>).stateVersion;
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  }

  private clearTimer(timer: ReturnType<typeof setTimeout> | null): null {
    if (timer !== null) {
      clearTimeout(timer);
    }
    return null;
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
      this.handleWakeRecovery();
    }
  };

  private handleWakeRecovery = () => {
    if (!isSupabaseConfigured || this.subscriptions.size === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    if (!isCooldownElapsed(this.lastRecoveryAtMs, now, DEFAULT_RECOVERY_COOLDOWN_MS)) {
      return;
    }
    this.lastRecoveryAtMs = now;

    if (!supabase.realtime.isConnected()) {
      try {
        supabase.realtime.connect();
      } catch {
        // ignore transient connect errors
      }
    }

    for (const [roomId, record] of this.subscriptions.entries()) {
      const ch = this.channels.get(roomId);
      if (!ch || ch.state === 'closed' || ch.state === 'errored') {
        record.retryTimer = this.clearTimer(record.retryTimer);
        this.openRoomChannel(record);
      }
    }
  };

  async initRoomState(roomId: string, creatorId: string): Promise<VoiceRoomState> {
    const { data, error } = await supabase.rpc('rpc_voice_room_action', {
      p_room_id: roomId,
      p_action: 'init_state',
      p_payload: {},
    });
    if (error) throw error;
    this.rawStateSnapshots.set(roomId, { creatorId, rawState: data });
    return normalizeVoiceRoomState(
      roomId,
      creatorId,
      data,
      this.memberSnapshots.get(roomId) || []
    );
  }

  async performAction(
    roomId: string,
    creatorId: string,
    action: string,
    payload: Record<string, unknown> = {}
  ): Promise<VoiceRoomState> {
    const { data, error } = await supabase.rpc('rpc_voice_room_action', {
      p_room_id: roomId,
      p_action: action,
      p_payload: payload,
    });
    if (error) throw new Error(error.message || '语音房操作失败');
    const prevSnap = this.rawStateSnapshots.get(roomId);
    if (
      shouldAcceptIncomingPavilionState({
        currentUpdatedAt: this.extractUpdatedAt(prevSnap?.rawState),
        incomingUpdatedAt: this.extractUpdatedAt(data),
        currentVersion: this.extractStateVersion(prevSnap?.rawState),
        incomingVersion: this.extractStateVersion(data),
        sameRoom: true,
      })
    ) {
      this.rawStateSnapshots.set(roomId, { creatorId, rawState: data });
    }
    return normalizeVoiceRoomState(
      roomId,
      creatorId,
      data,
      this.memberSnapshots.get(roomId) || []
    );
  }

  async performMultiPersonaAction(
    roomId: string,
    creatorId: string,
    action: 'join_persona' | 'leave_persona' | 'swap_host_persona' | 'leave_account',
    payload: Record<string, unknown> = {}
  ): Promise<VoiceRoomState> {
    const { data, error } = await supabase.rpc('rpc_voice_room_multi_persona', {
      p_room_id: roomId,
      p_action: action,
      p_payload: payload,
    });
    if (error) throw new Error(error.message || '语音房角色操作失败');
    const prevSnap = this.rawStateSnapshots.get(roomId);
    if (
      shouldAcceptIncomingPavilionState({
        currentUpdatedAt: this.extractUpdatedAt(prevSnap?.rawState),
        incomingUpdatedAt: this.extractUpdatedAt(data),
        currentVersion: this.extractStateVersion(prevSnap?.rawState),
        incomingVersion: this.extractStateVersion(data),
        sameRoom: true,
      })
    ) {
      this.rawStateSnapshots.set(roomId, { creatorId, rawState: data });
    }
    return normalizeVoiceRoomState(
      roomId,
      creatorId,
      data,
      this.memberSnapshots.get(roomId) || []
    );
  }

  async fetchRecentMessages(roomId: string, limit = 60): Promise<VoiceRoomMessage[]> {
    const { data, error } = await supabase
      .from('voice_room_messages')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []).reverse().map((r) => mapDbVoiceMessage(r as Record<string, unknown>));
  }

  async sendMessage(params: {
    roomId: string;
    userId: string;
    personaId?: string | null;
    senderName: string;
    senderAvatar?: string;
    content: string;
    msgType?: 'text' | 'system' | 'gift' | 'music_card';
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const { error } = await supabase.from('voice_room_messages').insert({
      room_id: params.roomId,
      user_id: params.userId,
      persona_id: params.personaId || null,
      sender_name: params.senderName,
      sender_avatar: params.senderAvatar || '',
      content: params.content,
      msg_type: params.msgType || 'text',
      metadata: params.metadata || {},
    });
    if (error) throw new Error(error.message || '发送语音房消息失败');
  }

  async updatePresencePersona(
    roomId: string,
    member: VoiceRoomMember
  ): Promise<void> {
    const record = this.subscriptions.get(roomId);
    if (record) {
      record.member = member;
    }
    const ch = this.channels.get(roomId);
    if (!ch) return;
    await ch.track({
      ...member,
      joinedAt: member.joinedAt || new Date().toISOString(),
    });
  }

  async broadcastRoomClosed(roomId: string): Promise<void> {
    const ch = this.channels.get(roomId);
    if (!ch) return;
    try {
      await ch.send({
        type: 'broadcast',
        event: 'room-closed',
        payload: { roomId, closedAt: Date.now() },
      });
    } catch {
      // ignore broadcast errors on teardown
    }
  }

  subscribeRoom(
    roomId: string,
    creatorId: string,
    initialMember: VoiceRoomMember,
    handlers: VoiceRoomSubscriptionHandlers
  ): () => void {
    if (!isSupabaseConfigured || !roomId) {
      return () => {};
    }

    this.attachLifecycleListeners();
    this.unsubscribeRoom(roomId);

    const record: VoiceSubscriptionRecord = {
      roomId,
      creatorId,
      member: initialMember,
      handlers,
      hasSubscribedOnce: false,
      retryCount: 0,
      retryTimer: null,
    };
    this.subscriptions.set(roomId, record);
    this.openRoomChannel(record);

    return () => {
      this.unsubscribeRoom(roomId);
    };
  }

  private openRoomChannel(record: VoiceSubscriptionRecord) {
    const { roomId, creatorId, handlers } = record;
    const prevChannel = this.channels.get(roomId);
    if (prevChannel) {
      try {
        void prevChannel.untrack();
      } catch {
        // ignore
      }
      void supabase.removeChannel(prevChannel);
      this.channels.delete(roomId);
    }

    const channel = supabase.channel(`voice-room:${roomId}`, {
      config: {
        presence: { key: `${record.member.userId}:${record.member._id}` },
      },
    });

    const emitMerged = () => {
      if (this.exitedRoomIds.has(roomId)) return;
      const snap = this.rawStateSnapshots.get(roomId);
      if (!snap) return;
      handlers.onStateChange(
        normalizeVoiceRoomState(
          roomId,
          snap.creatorId,
          snap.rawState,
          this.memberSnapshots.get(roomId) || []
        )
      );
    };

    channel
      .on('broadcast', { event: 'room-closed' }, () => {
        handlers.onRoomClosed('closed');
      })
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'voice_rooms',
          filter: `id=eq.${roomId}`,
        },
        (payload) => {
          if (this.exitedRoomIds.has(roomId)) return;
          const updated = payload.new as Record<string, unknown>;
          if (updated.is_active === false) {
            handlers.onRoomClosed('closed');
            return;
          }
          const prevSnap = this.rawStateSnapshots.get(roomId);
          if (
            !shouldAcceptIncomingPavilionState({
              currentUpdatedAt: this.extractUpdatedAt(prevSnap?.rawState),
              incomingUpdatedAt: this.extractUpdatedAt(updated.state),
              currentVersion: this.extractStateVersion(prevSnap?.rawState),
              incomingVersion: this.extractStateVersion(updated.state),
              sameRoom: true,
            })
          ) {
            return;
          }
          this.rawStateSnapshots.set(roomId, {
            creatorId: String(updated.creator_user_id || creatorId || ''),
            rawState: updated.state,
          });
          emitMerged();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'voice_rooms',
          filter: `id=eq.${roomId}`,
        },
        () => {
          handlers.onRoomClosed('closed');
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'voice_room_messages',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const msg = mapDbVoiceMessage(payload.new as Record<string, unknown>);
          handlers.onMessageReceived(msg);
          if (msg.msgType === 'gift' && msg.metadata && handlers.onGiftEffect) {
            handlers.onGiftEffect({
              senderName: msg.sender,
              targetName: String(msg.metadata.targetName || '全麦嘉宾'),
              giftName: String(msg.metadata.giftName || '礼物'),
              giftImage: msg.metadata.giftImage ? String(msg.metadata.giftImage) : undefined,
              diamondCost: Number(msg.metadata.diamondCost || 0),
            });
          }
        }
      )
      .on('presence', { event: 'sync' }, () => {
        if (this.channels.get(roomId) !== channel || this.subscriptions.get(roomId) !== record || this.exitedRoomIds.has(roomId)) {
          return;
        }
        const presenceState = channel.presenceState<VoiceRoomMember>();
        const list: VoiceRoomMember[] = [];
        const seenKeys = new Set<string>();
        Object.entries(presenceState).forEach(([, entries]) => {
          entries.forEach((item) => {
            if (!item || !item.userId) return;
            const k = `${item.userId}:${item._id || ''}`;
            if (seenKeys.has(k)) return;
            seenKeys.add(k);
            list.push({
              _id: String(item._id || ''),
              userId: String(item.userId),
              name: String(item.name || '旅人'),
              displayName: String(item.displayName || item.name || '旅人'),
              avatar: item.avatar || DEFAULT_AVATAR_URL,
              avatarFrame: item.avatarFrame,
              sameNameNumber: item.sameNameNumber,
              title: item.title,
              joinedAt: item.joinedAt,
            });
          });
        });
        this.memberSnapshots.set(roomId, list);
        emitMerged();
      })
      .subscribe(async (status) => {
        if (this.channels.get(roomId) !== channel || this.subscriptions.get(roomId) !== record || this.exitedRoomIds.has(roomId)) {
          return;
        }
        if (status === 'SUBSCRIBED') {
          record.retryCount = 0;
          record.retryTimer = this.clearTimer(record.retryTimer);
          await channel.track({
            ...record.member,
            joinedAt: new Date().toISOString(),
          });
          if (record.hasSubscribedOnce) {
            handlers.onReconnect?.();
          } else {
            record.hasSubscribedOnce = true;
          }
        } else if (shouldReconnectChannel(status)) {
          if (record.retryTimer !== null) return;
          const delay = computeReconnectDelayMs(record.retryCount++);
          record.retryTimer = setTimeout(() => {
            record.retryTimer = null;
            if (this.subscriptions.get(roomId) === record && !this.exitedRoomIds.has(roomId)) {
              this.openRoomChannel(record);
            }
          }, delay);
        }
      });

    this.channels.set(roomId, channel);
  }

  private async teardownChannelGracefully(channel: RealtimeChannel): Promise<void> {
    try {
      await Promise.race([
        channel.untrack().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 260)),
      ]);
    } catch {
      // ignore untrack timeout/errors
    }
    try {
      await supabase.removeChannel(channel);
    } catch {
      // ignore removeChannel errors
    }
  }

  unsubscribeRoomGracefully(roomId: string): Promise<void> {
    const record = this.subscriptions.get(roomId);
    if (record) {
      this.clearTimer(record.retryTimer);
      this.subscriptions.delete(roomId);
    }
    const ch = this.channels.get(roomId);
    if (ch) {
      this.channels.delete(roomId);
    }
    this.memberSnapshots.delete(roomId);
    this.rawStateSnapshots.delete(roomId);
    return ch ? this.teardownChannelGracefully(ch) : Promise.resolve();
  }

  unsubscribeRoom(roomId: string) {
    void this.unsubscribeRoomGracefully(roomId);
  }

  unsubscribeAll() {
    for (const roomId of Array.from(new Set([...this.channels.keys(), ...this.subscriptions.keys()]))) {
      this.unsubscribeRoom(roomId);
    }
    this.memberSnapshots.clear();
    this.rawStateSnapshots.clear();
  }
}

export const voiceRealtimeService = new VoiceRealtimeService();
