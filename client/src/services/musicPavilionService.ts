// client/src/services/musicPavilionService.ts
// 乐音阁纯听歌聊天房间服务（Supabase Realtime + RPC，零 Agora 依赖，私有待播列表严格去标识化）

import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseKeepaliveCredentials, isSupabaseConfigured, supabase } from '../lib/supabase';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import {
  DEFAULT_UNIFIED_VOLUME,
  clampUnitVolume,
  estimateClockOffsetFromRtt,
  normalizeLoopMode,
  normalizePavilionTrack,
  normalizePermissionMode,
  sanitizePlaylistForUi,
  shouldAcceptIncomingPavilionState,
  shouldCalibrateClockFromAction,
  type ActivePersonaEntry,
  type PavilionLoopMode,
  type PavilionTrack,
  type PlaybackSyncBeacon,
  type RoomPermissionMode,
  type SanitizedPrivatePlaylist,
} from '../utils/musicPavilionHelpers';
import { APP_RESUME_EVENT } from './authLifecycleService';
import {
  DEFAULT_RECOVERY_COOLDOWN_MS,
  computeReconnectDelayMs,
  isCooldownElapsed,
  shouldReconnectChannel,
} from './socketResilience';

export interface MusicPavilionRoom {
  _id: string;
  name: string;
  description: string;
  creatorId: string;
  creatorPersonaId?: string;
  creatorName: string;
  creatorAvatar: string;
  creatorAvatarFrame?: string;
  isPublic: boolean;
  isActive: boolean;
  state: MusicPavilionState;
  createdAt: string;
}

export interface MusicPavilionState {
  roomId: string;
  creatorId: string;
  admins: string[];
  musicControlMode: RoomPermissionMode;
  volumeControlMode: RoomPermissionMode;
  progressControlMode: RoomPermissionMode;
  unifiedVolume: number;
  loopMode: PavilionLoopMode;
  currentIndex: number;
  isPlaying: boolean;
  baseTime: number;
  updatedAt: number;
  playbackUpdatedAt: number;
  stateVersion: number;
  queue: PavilionTrack[];
  activePersonas: ActivePersonaEntry[];
}

export interface MusicPavilionMessage {
  id: string;
  roomId: string;
  personaId?: string | null;
  sender: string;
  senderAvatar?: string;
  content: string;
  msgType: 'text' | 'system' | 'music_card';
  metadata?: { track?: PavilionTrack };
  createdAt: string;
}

export function normalizeMusicPavilionState(
  roomId: string,
  creatorId: string,
  rawState: unknown
): MusicPavilionState {
  const s = (rawState && typeof rawState === 'object' ? rawState : {}) as Record<string, unknown>;
  const rawQueue = Array.isArray(s.queue) ? s.queue : [];
  const queue = rawQueue
    .map((item) => normalizePavilionTrack(item))
    .filter((t): t is PavilionTrack => t !== null);

  const rawPersonas = Array.isArray(s.activePersonas) ? s.activePersonas : [];
  const activePersonas: ActivePersonaEntry[] = rawPersonas
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      personaId: String(item.personaId || item._id || ''),
      userId: String(item.userId || ''),
      name: String(item.name || '旅人'),
      displayName: String(item.displayName || item.name || '旅人'),
      avatar: typeof item.avatar === 'string' && item.avatar ? item.avatar : DEFAULT_AVATAR_URL,
      avatarFrame: typeof item.avatarFrame === 'string' ? item.avatarFrame : undefined,
      title: typeof item.title === 'string' ? item.title : undefined,
      sameNameNumber:
        typeof item.sameNameNumber === 'number' ? item.sameNameNumber : undefined,
      joinedAt: typeof item.joinedAt === 'string' ? item.joinedAt : undefined,
    }))
    .filter((p) => Boolean(p.personaId && p.userId));

  const rawIdx = typeof s.currentIndex === 'number' ? s.currentIndex : -1;
  const currentIndex = rawIdx >= 0 && rawIdx < queue.length ? rawIdx : queue.length > 0 ? 0 : -1;

  return {
    roomId: String(s.roomId || roomId),
    creatorId: String(s.creatorId || creatorId || ''),
    admins: Array.isArray(s.admins) ? s.admins.map(String) : [],
    musicControlMode: normalizePermissionMode(s.musicControlMode, 'host_and_admin'),
    volumeControlMode: normalizePermissionMode(s.volumeControlMode, 'host_and_admin'),
    progressControlMode: normalizePermissionMode(s.progressControlMode, 'host_and_admin'),
    unifiedVolume: clampUnitVolume(
      typeof s.unifiedVolume === 'number' ? s.unifiedVolume : DEFAULT_UNIFIED_VOLUME,
      DEFAULT_UNIFIED_VOLUME
    ),
    loopMode: normalizeLoopMode(s.loopMode),
    currentIndex,
    isPlaying: Boolean(s.isPlaying),
    baseTime: typeof s.baseTime === 'number' && Number.isFinite(s.baseTime) ? Math.max(0, s.baseTime) : 0,
    updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
    playbackUpdatedAt:
      typeof s.playbackUpdatedAt === 'number' && Number.isFinite(s.playbackUpdatedAt) && s.playbackUpdatedAt > 0
        ? s.playbackUpdatedAt
        : typeof s.updatedAt === 'number' && Number.isFinite(s.updatedAt) && s.updatedAt > 0
          ? s.updatedAt
          : Date.now(),
    stateVersion:
      typeof s.stateVersion === 'number' && Number.isFinite(s.stateVersion) && s.stateVersion >= 0
        ? s.stateVersion
        : 0,
    queue,
    activePersonas,
  };
}

function mapDbRoom(row: Record<string, unknown>): MusicPavilionRoom {
  const persona = (row.personas && typeof row.personas === 'object'
    ? row.personas
    : null) as Record<string, unknown> | null;
  const equipped = (persona?.equipped && typeof persona.equipped === 'object'
    ? persona.equipped
    : null) as Record<string, unknown> | null;
  const id = String(row.id);
  const creatorId = String(row.creator_user_id || '');
  return {
    _id: id,
    name: String(row.name || '乐音阁'),
    description: String(row.description || ''),
    creatorId,
    creatorPersonaId: row.creator_persona_id ? String(row.creator_persona_id) : undefined,
    creatorName: String(persona?.display_name || persona?.name || '房主'),
    creatorAvatar: String(persona?.avatar_url || ''),
    creatorAvatarFrame: typeof equipped?.avatarFrame === 'string' ? equipped.avatarFrame : undefined,
    isPublic: row.is_public !== false,
    isActive: row.is_active !== false,
    state: normalizeMusicPavilionState(id, creatorId, row.state),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapDbMessage(row: Record<string, unknown>): MusicPavilionMessage {
  const rawMeta =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as Record<string, unknown>)
      : {};
  const track = rawMeta.track ? normalizePavilionTrack(rawMeta.track) : null;
  const rawType = String(row.msg_type || 'text');
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    personaId: row.persona_id ? String(row.persona_id) : null,
    sender: String(row.sender_name || '旅人'),
    senderAvatar: row.sender_avatar ? String(row.sender_avatar) : '',
    content: String(row.content || ''),
    msgType:
      rawType === 'music_card' || rawType === 'system' ? rawType : 'text',
    metadata: track ? { track } : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

interface MusicSubscriptionRecord {
  roomId: string;
  creatorId: string;
  initialPersona: ActivePersonaEntry;
  handlers: {
    onStateChange: (state: MusicPavilionState) => void;
    onRoomClosed: () => void;
    onMessage: (msg: MusicPavilionMessage) => void;
    onReconnect?: () => void;
    onPlaybackSync?: (beacon: PlaybackSyncBeacon) => void;
    onPlaybackSyncRequest?: (req: { roomId: string; requesterId: string; requestId?: string }) => void;
  };
  hasSubscribedOnce: boolean;
  retryCount: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
}

class MusicPavilionService {
  private channels = new Map<string, RealtimeChannel>();
  private subscriptions = new Map<string, MusicSubscriptionRecord>();
  private presencePersonas = new Map<string, ActivePersonaEntry[]>();
  private stateSnapshots = new Map<string, { creatorId: string; rawState: unknown }>();
  private exitedRoomIds = new Set<string>();
  private serverClockOffsetMs: number | null = null;
  private lifecycleAttached = false;
  private lastRecoveryAtMs = 0;

  getServerClockOffsetMs(): number {
    return this.serverClockOffsetMs ?? 0;
  }

  resetServerClockOffset() {
    this.serverClockOffsetMs = null;
  }

  seedStateSnapshot(roomId: string, creatorId: string, rawState: unknown, force = false) {
    if (!roomId || !rawState || typeof rawState !== 'object') return;
    if (!force) {
      const prevSnap = this.stateSnapshots.get(roomId);
      if (
        prevSnap &&
        !shouldAcceptIncomingPavilionState({
          currentUpdatedAt: this.extractUpdatedAt(prevSnap.rawState),
          incomingUpdatedAt: this.extractUpdatedAt(rawState),
          currentVersion: this.extractStateVersion(prevSnap.rawState),
          incomingVersion: this.extractStateVersion(rawState),
          sameRoom: true,
        })
      ) {
        return;
      }
    }
    this.stateSnapshots.set(roomId, { creatorId, rawState });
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

  markAccountLeftRoom(roomId: string) {
    if (!roomId) return;
    this.exitedRoomIds.add(roomId);
    this.presencePersonas.delete(roomId);
    this.stateSnapshots.delete(roomId);
  }

  clearAccountLeftRoom(roomId: string) {
    if (!roomId) return;
    this.exitedRoomIds.delete(roomId);
  }

  hasAccountLeftRoom(roomId: string): boolean {
    return this.exitedRoomIds.has(roomId);
  }

  async listRooms(): Promise<MusicPavilionRoom[]> {
    const { data, error } = await supabase
      .from('music_pavilion_rooms')
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .eq('is_active', true)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message || '获取乐音阁房间列表失败');
    return (data || []).map((row) => mapDbRoom(row as Record<string, unknown>));
  }

  async getRoomDetails(roomId: string): Promise<MusicPavilionRoom | null> {
    const { data, error } = await supabase
      .from('music_pavilion_rooms')
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .eq('id', roomId)
      .maybeSingle();
    if (error) throw new Error(error.message || '获取乐音阁房间详情失败');
    if (!data) return null;
    return mapDbRoom(data as Record<string, unknown>);
  }

  async createRoom(params: {
    name: string;
    description?: string;
    isPublic?: boolean;
    personaId?: string;
    musicControlMode?: RoomPermissionMode;
    volumeControlMode?: RoomPermissionMode;
    progressControlMode?: RoomPermissionMode;
  }): Promise<MusicPavilionRoom> {
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) throw new Error('请先登录后再创建乐音阁房间');

    const nowMs = Date.now();
    const initialState = {
      creatorId: user.id,
      admins: [],
      musicControlMode: params.musicControlMode || 'host_and_admin',
      volumeControlMode: params.volumeControlMode || 'host_and_admin',
      progressControlMode: params.progressControlMode || 'host_and_admin',
      unifiedVolume: DEFAULT_UNIFIED_VOLUME,
      loopMode: 'list',
      currentIndex: -1,
      isPlaying: false,
      baseTime: 0,
      updatedAt: nowMs,
      playbackUpdatedAt: nowMs,
      stateVersion: 0,
      queue: [],
      activePersonas: [],
    };

    const { data, error } = await supabase
      .from('music_pavilion_rooms')
      .insert({
        name: params.name.trim(),
        description: (params.description || '').trim(),
        creator_user_id: user.id,
        creator_persona_id: params.personaId || null,
        is_public: params.isPublic !== false,
        is_active: true,
        state: initialState,
      })
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .single();

    if (error) throw new Error(error.message || '创建乐音阁房间失败');
    return mapDbRoom(data as Record<string, unknown>);
  }

  async performAction(
    roomId: string,
    creatorId: string,
    action: string,
    payload: Record<string, unknown> = {}
  ): Promise<MusicPavilionState> {
    const sentAtMs = Date.now();
    const { data, error } = await supabase.rpc('rpc_music_pavilion_action', {
      p_room_id: roomId,
      p_action: action,
      p_payload: payload,
    });
    const receivedAtMs = Date.now();
    if (error) throw new Error(error.message || '乐音阁操作失败');

    const prevSnap = this.stateSnapshots.get(roomId);
    const prevTs = this.extractUpdatedAt(prevSnap?.rawState);
    const nextTs = this.extractUpdatedAt(data);
    const prevVer = this.extractStateVersion(prevSnap?.rawState);
    const nextVer = this.extractStateVersion(data);

    if (
      shouldCalibrateClockFromAction({
        action,
        previousUpdatedAt: prevTs,
        nextUpdatedAt: nextTs,
        previousVersion: prevVer,
        nextVersion: nextVer,
        sentAtMs,
        receivedAtMs,
      })
    ) {
      const nextOffset = estimateClockOffsetFromRtt({
        serverTsMs: nextTs,
        sentAtMs,
        receivedAtMs,
        previousOffsetMs: this.serverClockOffsetMs,
      });
      if (nextOffset !== null) {
        this.serverClockOffsetMs = nextOffset;
      }
    }

    if (
      shouldAcceptIncomingPavilionState({
        currentUpdatedAt: prevTs,
        incomingUpdatedAt: nextTs,
        currentVersion: prevVer,
        incomingVersion: nextVer,
        sameRoom: true,
      })
    ) {
      this.stateSnapshots.set(roomId, { creatorId, rawState: data });
    }
    return this.mergeWithPresence(roomId, creatorId, data);
  }

  keepaliveExitOrCloseRoom(roomId: string, isCreator: boolean) {
    if (!roomId || typeof fetch !== 'function') return;
    const creds = getSupabaseKeepaliveCredentials();
    if (!creds.configured || !creds.accessToken) return;
    const baseUrl = creds.url.trim().replace(/\/+$/, '');
    try {
      void fetch(`${baseUrl}/rest/v1/rpc/rpc_music_pavilion_action`, {
        method: 'POST',
        headers: {
          apikey: creds.key,
          Authorization: `Bearer ${creds.accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          p_room_id: roomId,
          p_action: isCreator ? 'close_room' : 'leave_account',
          p_payload: {},
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // ignore pagehide keepalive failures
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

  async fetchMessages(roomId: string, limit = 80): Promise<MusicPavilionMessage[]> {
    const { data, error } = await supabase
      .from('music_pavilion_messages')
      .select('id, room_id, persona_id, sender_name, sender_avatar, content, msg_type, metadata, created_at')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message || '获取乐音阁消息失败');
    return (data || []).reverse().map((r) => mapDbMessage(r as Record<string, unknown>));
  }

  async sendMessage(params: {
    roomId: string;
    userId: string;
    personaId?: string | null;
    senderName: string;
    senderAvatar?: string;
    content: string;
    msgType?: 'text' | 'system' | 'music_card';
    metadata?: { track?: PavilionTrack };
  }): Promise<void> {
    const { error } = await supabase.from('music_pavilion_messages').insert({
      room_id: params.roomId,
      user_id: params.userId,
      persona_id: params.personaId || null,
      sender_name: params.senderName,
      sender_avatar: params.senderAvatar || '',
      content: params.content,
      msg_type: params.msgType || 'text',
      metadata: params.metadata || {},
    });
    if (error) throw new Error(error.message || '发送消息失败');
  }

  // ===== 账号级私有待播列表（严格去标识化，绝不返回 user_id/email/username/displayName） =====
  async listPrivatePlaylists(): Promise<SanitizedPrivatePlaylist[]> {
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) throw new Error('请先登录后再管理私有待播列表');

    const { data, error } = await supabase
      .from('music_pavilion_playlists')
      .select('id, title, tracks, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(error.message || '读取私有待播列表失败');
    return (data || []).map((row) => sanitizePlaylistForUi(row as Record<string, unknown>));
  }

  async createPrivatePlaylist(
    title: string,
    tracks: PavilionTrack[]
  ): Promise<SanitizedPrivatePlaylist> {
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) throw new Error('请先登录后再保存待播列表');
    const cleanTitle = title.trim();
    if (!cleanTitle) throw new Error('请输入待播列表名称');

    const { data, error } = await supabase
      .from('music_pavilion_playlists')
      .insert({
        user_id: user.id,
        title: cleanTitle.slice(0, 60),
        tracks,
        updated_at: new Date().toISOString(),
      })
      .select('id, title, tracks, updated_at')
      .single();
    if (error) throw new Error(error.message || '保存待播列表失败');
    return sanitizePlaylistForUi(data as Record<string, unknown>);
  }

  async updatePrivatePlaylist(
    id: string,
    patch: { title?: string; tracks?: PavilionTrack[] }
  ): Promise<SanitizedPrivatePlaylist> {
    const updateBody: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.title !== undefined) {
      const clean = patch.title.trim();
      if (!clean) throw new Error('待播列表名称不能为空');
      updateBody.title = clean.slice(0, 60);
    }
    if (patch.tracks !== undefined) {
      updateBody.tracks = patch.tracks;
    }

    const { data, error } = await supabase
      .from('music_pavilion_playlists')
      .update(updateBody)
      .eq('id', id)
      .select('id, title, tracks, updated_at')
      .single();
    if (error) throw new Error(error.message || '更新待播列表失败');
    return sanitizePlaylistForUi(data as Record<string, unknown>);
  }

  async deletePrivatePlaylist(id: string): Promise<void> {
    const { error } = await supabase
      .from('music_pavilion_playlists')
      .delete()
      .eq('id', id);
    if (error) throw new Error(error.message || '删除待播列表失败');
  }

  private mergeWithPresence(
    roomId: string,
    creatorId: string,
    rawState: unknown
  ): MusicPavilionState {
    const normalized = normalizeMusicPavilionState(roomId, creatorId, rawState);
    const hasAuthoritativePersonasArray =
      Boolean(rawState && typeof rawState === 'object') &&
      Array.isArray((rawState as Record<string, unknown>).activePersonas);
    // 当服务端已返回权威 activePersonas 数组（包括空数组）时，不再用尚未清理完的 Presence 快照“复活”已退房成员
    if (hasAuthoritativePersonasArray || this.exitedRoomIds.has(roomId)) {
      return normalized;
    }
    const presence = this.presencePersonas.get(roomId) || [];
    if (normalized.activePersonas.length === 0 && presence.length > 0) {
      return { ...normalized, activePersonas: presence };
    }
    return normalized;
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
      // ignore teardown broadcast errors
    }
  }

  async broadcastPlaybackSync(
    roomId: string,
    payload: Omit<PlaybackSyncBeacon, 'receivedAtMs'>
  ): Promise<void> {
    const ch = this.channels.get(roomId);
    if (!ch || ch.state !== 'joined') return;
    try {
      await ch.send({
        type: 'broadcast',
        event: 'playback-sync',
        payload,
      });
    } catch {
      // ignore transient broadcast failures
    }
  }

  async broadcastPlaybackSyncRequest(
    roomId: string,
    payload: { requesterId: string; requestId?: string }
  ): Promise<void> {
    const ch = this.channels.get(roomId);
    if (!ch || ch.state !== 'joined') return;
    try {
      await ch.send({
        type: 'broadcast',
        event: 'playback-sync-request',
        payload: { roomId, ...payload },
      });
    } catch {
      // ignore transient broadcast failures
    }
  }

  subscribeRoom(
    roomId: string,
    creatorId: string,
    initialPersona: ActivePersonaEntry,
    handlers: {
      onStateChange: (state: MusicPavilionState) => void;
      onRoomClosed: () => void;
      onMessage: (msg: MusicPavilionMessage) => void;
      onReconnect?: () => void;
      onPlaybackSync?: (beacon: PlaybackSyncBeacon) => void;
      onPlaybackSyncRequest?: (req: { roomId: string; requesterId: string; requestId?: string }) => void;
    }
  ): () => void {
    if (!isSupabaseConfigured || !roomId) return () => {};
    this.attachLifecycleListeners();
    this.unsubscribeRoom(roomId);

    const record: MusicSubscriptionRecord = {
      roomId,
      creatorId,
      initialPersona,
      handlers,
      hasSubscribedOnce: false,
      retryCount: 0,
      retryTimer: null,
    };
    this.subscriptions.set(roomId, record);
    this.openRoomChannel(record);
    return () => this.unsubscribeRoom(roomId);
  }

  private openRoomChannel(record: MusicSubscriptionRecord) {
    const { roomId, creatorId, initialPersona, handlers } = record;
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

    const presenceKey = `${initialPersona.userId}:${initialPersona.personaId}`;
    const channel = supabase.channel(`music-pavilion:${roomId}`, {
      config: { presence: { key: presenceKey }, broadcast: { self: false } },
    });

    const emitState = () => {
      const snap = this.stateSnapshots.get(roomId);
      if (!snap) return;
      handlers.onStateChange(this.mergeWithPresence(roomId, snap.creatorId, snap.rawState));
    };

    channel
      .on('broadcast', { event: 'room-closed' }, () => {
        handlers.onRoomClosed();
      })
      .on('broadcast', { event: 'playback-sync' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object' || !handlers.onPlaybackSync) return;
        const raw = payload as Record<string, unknown>;
        const positionSec = typeof raw.positionSec === 'number' ? raw.positionSec : Number(raw.positionSec);
        const currentIndex = typeof raw.currentIndex === 'number' ? raw.currentIndex : Number(raw.currentIndex);
        if (!Number.isFinite(positionSec) || !Number.isFinite(currentIndex)) return;
        handlers.onPlaybackSync({
          roomId: String(raw.roomId || ''),
          senderId: String(raw.senderId || ''),
          isFromHost: Boolean(raw.isFromHost),
          currentIndex,
          trackId: String(raw.trackId || ''),
          isPlaying: Boolean(raw.isPlaying),
          positionSec,
          playbackUpdatedAt: Number(raw.playbackUpdatedAt) || 0,
          stateVersion: Number(raw.stateVersion) || 0,
          receivedAtMs: Date.now(),
        });
      })
      .on('broadcast', { event: 'playback-sync-request' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object' || !handlers.onPlaybackSyncRequest) return;
        const raw = payload as Record<string, unknown>;
        handlers.onPlaybackSyncRequest({
          roomId: String(raw.roomId || ''),
          requesterId: String(raw.requesterId || ''),
          requestId: typeof raw.requestId === 'string' ? raw.requestId : undefined,
        });
      })
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'music_pavilion_rooms',
          filter: `id=eq.${roomId}`,
        },
        (payload) => {
          const updated = payload.new as Record<string, unknown>;
          if (updated.is_active === false) {
            handlers.onRoomClosed();
            return;
          }
          const prevSnap = this.stateSnapshots.get(roomId);
          const prevTs = this.extractUpdatedAt(prevSnap?.rawState);
          const nextTs = this.extractUpdatedAt(updated.state);
          const prevVer = this.extractStateVersion(prevSnap?.rawState);
          const nextVer = this.extractStateVersion(updated.state);
          if (
            !shouldAcceptIncomingPavilionState({
              currentUpdatedAt: prevTs,
              incomingUpdatedAt: nextTs,
              currentVersion: prevVer,
              incomingVersion: nextVer,
              sameRoom: true,
            })
          ) {
            return;
          }
          this.stateSnapshots.set(roomId, {
            creatorId: String(updated.creator_user_id || creatorId),
            rawState: updated.state,
          });
          emitState();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'music_pavilion_rooms',
          filter: `id=eq.${roomId}`,
        },
        () => handlers.onRoomClosed()
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'music_pavilion_messages',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          handlers.onMessage(mapDbMessage(payload.new as Record<string, unknown>));
        }
      )
      .on('presence', { event: 'sync' }, () => {
        if (this.channels.get(roomId) !== channel || this.subscriptions.get(roomId) !== record) {
          return;
        }
        const presenceState = channel.presenceState<ActivePersonaEntry>();
        const list: ActivePersonaEntry[] = [];
        const seen = new Set<string>();
        Object.values(presenceState).forEach((entries) => {
          entries.forEach((item) => {
            if (!item?.userId || !item?.personaId) return;
            const k = `${item.userId}:${item.personaId}`;
            if (seen.has(k)) return;
            seen.add(k);
            list.push(item);
          });
        });
        this.presencePersonas.set(roomId, list);
        emitState();
      })
      .subscribe(async (status) => {
        if (this.channels.get(roomId) !== channel || this.subscriptions.get(roomId) !== record) {
          return;
        }
        if (status === 'SUBSCRIBED') {
          record.retryCount = 0;
          record.retryTimer = this.clearTimer(record.retryTimer);
          await channel.track({ ...initialPersona, joinedAt: new Date().toISOString() });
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
            if (this.subscriptions.get(roomId) === record) {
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
    this.presencePersonas.delete(roomId);
    this.stateSnapshots.delete(roomId);
    return ch ? this.teardownChannelGracefully(ch) : Promise.resolve();
  }

  unsubscribeRoom(roomId: string) {
    void this.unsubscribeRoomGracefully(roomId);
  }

  unsubscribeAll() {
    for (const roomId of Array.from(new Set([...this.channels.keys(), ...this.subscriptions.keys()]))) {
      this.unsubscribeRoom(roomId);
    }
    this.presencePersonas.clear();
    this.stateSnapshots.clear();
  }
}

export const musicPavilionService = new MusicPavilionService();
