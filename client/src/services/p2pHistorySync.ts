// client/src/services/p2pHistorySync.ts
// 万物阁群内匿名历史补位服务（新角色入群单账号单次匿名补位 + 匿名按需范围补拉）

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  chatArchiveDb,
  getAllowHistoryAssist,
  P2P_CHUNK_SIZE,
} from './chatArchiveDb';
import {
  buildAnonymousBackfillPacket,
  buildLocalAccountEventKey,
  buildOpaqueJoinEventId,
  createAnonymousNodeId,
  createAnonymousToken,
  hashOpaqueId,
  MAX_STORED_SENT_EVENTS,
  sanitizeMessageForAnonymousWire,
  toDayOnlyIso,
  validateIncomingBackfillPacket,
  type AnonymousWireMessage,
} from '../utils/p2pHistoryPrivacy';

export interface P2PRoomPeer {
  nodeId: string;
  allowAssist: boolean;
  hasArchive: boolean;
  earliestDay: string | null;
  latestDay: string | null;
  updatedAt: string;
}

export type P2PTransferStatus =
  | 'awaiting_accept'
  | 'connecting'
  | 'transferring'
  | 'completed'
  | 'timeout'
  | 'failed'
  | 'rejected'
  | 'cancelled';

export interface P2PTransferSession {
  sessionId: string;
  mode: 'range';
  direction: 'send' | 'receive';
  roomId: string;
  roomName: string;
  peerNodeId: string;
  peerLabel: string;
  status: P2PTransferStatus;
  totalMessages: number;
  transferredMessages: number;
  insertedMessages: number;
  totalChunks: number;
  completedChunks: number;
  partialSavedCount: number;
  errorMessage?: string;
  startedAt: number;
  rangeStartIso?: string;
  rangeEndIso?: string;
}

interface RoomChannelEntry {
  channel: RealtimeChannel;
  refCount: number;
  roomName: string;
  anonNodeId: string;
  accountDedupKey?: string;
  selfAccountHash?: string;
  peers: P2PRoomPeer[];
  isSubscribed: boolean;
}

interface ActiveRtcHandle {
  sessionId: string;
  roomId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  watchdogTimer: number | null;
  acceptTimer: number | null;
  writeChain: Promise<void>;
  aborted: boolean;
  messagesToSend?: AnonymousWireMessage[];
}

type WireFrame =
  | {
      type: 'meta';
      sessionId: string;
      mode: 'range';
      roomId: string;
      totalMessages: number;
      totalChunks: number;
      rangeStartIso?: string;
      rangeEndIso?: string;
    }
  | {
      type: 'chunk';
      sessionId: string;
      chunkIndex: number;
      totalChunks: number;
      messages: AnonymousWireMessage[];
    }
  | {
      type: 'ack';
      sessionId: string;
      chunkIndex: number;
      savedCount: number;
      insertedCount: number;
    }
  | {
      type: 'done';
      sessionId: string;
      totalSent: number;
    }
  | {
      type: 'error';
      sessionId: string;
      message: string;
    };

const RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
};

const SENT_EVENTS_STORAGE_KEY = 'omnige_p2p_sent_events_v1';
const ANON_PEER_LABEL = '匿名协助节点';
const CONNECT_OR_STALL_TIMEOUT_MS = 18_000;
const BUFFER_HIGH_WATERMARK = 512 * 1024;
const BUFFER_LOW_WATERMARK = 128 * 1024;
const BACKFILL_JITTER_MIN_MS = 150;
const BACKFILL_JITTER_MAX_MS = 1200;
const MAX_RECEIVED_PACKET_IDS = 300;
const MAX_RANGE_SYNC_MESSAGES = 2000;
const MAX_CHUNK_MESSAGES = Math.max(P2P_CHUNK_SIZE, 200);

function makeSessionId(): string {
  return createAnonymousToken('sess');
}

function readPersistedSentEvents(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SENT_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string' && v.length > 0)
      : [];
  } catch {
    return [];
  }
}

function writePersistedSentEvents(keys: string[]) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = keys.slice(-MAX_STORED_SENT_EVENTS);
    window.localStorage.setItem(SENT_EVENTS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

class P2PHistorySyncService {
  private roomEntries = new Map<string, RoomChannelEntry>();
  private sessions = new Map<string, P2PTransferSession>();
  private rtcHandles = new Map<string, ActiveRtcHandle>();
  private stateListeners = new Set<() => void>();
  private windowBound = false;

  // 单账号单次匿名补位防重集合（仅本地哈希键，绝不随网络广播）
  private sentEventKeys = new Set<string>();
  private inFlightEventKeys = new Set<string>();
  private selfJoinEvents = new Set<string>();
  private receivedPacketIds: string[] = [];
  private receivedPacketIdSet = new Set<string>();

  private ensureGlobalListeners() {
    if (this.windowBound || typeof window === 'undefined') return;
    this.windowBound = true;
    for (const k of readPersistedSentEvents()) {
      this.sentEventKeys.add(k);
    }

    const refreshAllPresence = () => {
      for (const roomId of this.roomEntries.keys()) {
        void this.trackRoomPresence(roomId);
      }
    };
    const syncCrossTabSentEvents = (evt: StorageEvent) => {
      if (evt.key !== SENT_EVENTS_STORAGE_KEY) return;
      for (const k of readPersistedSentEvents()) {
        this.sentEventKeys.add(k);
      }
    };

    window.addEventListener('omnige:archive-updated', refreshAllPresence);
    window.addEventListener('omnige:p2p-assist-pref-changed', refreshAllPresence);
    window.addEventListener('storage', syncCrossTabSentEvents);
  }

  private hasSentOrSuppressedEvent(localKey: string, eventId: string): boolean {
    if (this.selfJoinEvents.has(eventId)) return true;
    if (this.sentEventKeys.has(localKey) || this.inFlightEventKeys.has(localKey)) return true;
    // 读取最新 localStorage，防止同账号多标签页并发重复发送
    const latest = readPersistedSentEvents();
    for (const k of latest) {
      this.sentEventKeys.add(k);
    }
    return this.sentEventKeys.has(localKey);
  }

  private commitSentEvent(localKey: string): boolean {
    const latest = readPersistedSentEvents();
    for (const k of latest) {
      this.sentEventKeys.add(k);
    }
    if (this.sentEventKeys.has(localKey)) {
      return false;
    }
    this.sentEventKeys.add(localKey);
    const nextList = Array.from(this.sentEventKeys).slice(-MAX_STORED_SENT_EVENTS);
    this.sentEventKeys = new Set(nextList);
    writePersistedSentEvents(nextList);
    return true;
  }

  private rememberReceivedPacketId(packetId: string): boolean {
    if (this.receivedPacketIdSet.has(packetId)) return false;
    this.receivedPacketIdSet.add(packetId);
    this.receivedPacketIds.push(packetId);
    if (this.receivedPacketIds.length > MAX_RECEIVED_PACKET_IDS) {
      const oldest = this.receivedPacketIds.shift();
      if (oldest) this.receivedPacketIdSet.delete(oldest);
    }
    return true;
  }

  subscribe(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private notifyListeners() {
    this.stateListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // isolate UI listener errors
      }
    });
  }

  getPeers(roomId: string): P2PRoomPeer[] {
    if (!roomId) return [];
    const entry = this.roomEntries.get(roomId);
    if (!entry) return [];
    return entry.peers.filter((p) => p.nodeId && p.nodeId !== entry.anonNodeId);
  }

  getSessions(roomId?: string): P2PTransferSession[] {
    const all = Array.from(this.sessions.values()).sort((a, b) => b.startedAt - a.startedAt);
    return roomId ? all.filter((s) => s.roomId === roomId) : all;
  }

  getLatestVisibleSession(roomId?: string): P2PTransferSession | null {
    const list = this.getSessions(roomId);
    return list[0] || null;
  }

  dismissSession(sessionId: string) {
    this.sessions.delete(sessionId);
    this.notifyListeners();
  }

  joinRoom(
    roomId: string,
    roomName: string,
    options?: { accountDedupKey?: string }
  ): () => void {
    this.ensureGlobalListeners();
    if (!isSupabaseConfigured || !roomId) {
      return () => {};
    }

    const accountDedupKey = options?.accountDedupKey?.trim() || undefined;
    const existing = this.roomEntries.get(roomId);
    if (existing) {
      existing.refCount += 1;
      existing.roomName = roomName || existing.roomName;
      if (accountDedupKey && !existing.accountDedupKey) {
        existing.accountDedupKey = accountDedupKey;
        existing.selfAccountHash = hashOpaqueId(accountDedupKey);
      }
      if (existing.isSubscribed) {
        void this.trackRoomPresence(roomId);
      }
      return () => this.releaseRoom(roomId);
    }

    const anonNodeId = createAnonymousNodeId();
    const channel = supabase.channel(`p2p-history:${roomId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: anonNodeId },
      },
    });

    const entry: RoomChannelEntry = {
      channel,
      refCount: 1,
      roomName: roomName || '群聊',
      anonNodeId,
      accountDedupKey,
      selfAccountHash: accountDedupKey ? hashOpaqueId(accountDedupKey) : undefined,
      peers: [],
      isSubscribed: false,
    };
    this.roomEntries.set(roomId, entry);

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<Record<string, unknown>>();
        const list: P2PRoomPeer[] = [];
        for (const [key, presences] of Object.entries(state)) {
          const latest =
            Array.isArray(presences) && presences.length > 0
              ? presences[presences.length - 1]
              : null;
          if (!latest) continue;
          const nodeId = typeof latest.nodeId === 'string' && latest.nodeId ? latest.nodeId : key;
          list.push({
            nodeId,
            allowAssist: Boolean(latest.allowAssist),
            hasArchive: Boolean(latest.hasArchive),
            earliestDay: toDayOnlyIso(
              typeof latest.earliestDay === 'string' ? latest.earliestDay : null
            ),
            latestDay: toDayOnlyIso(
              typeof latest.latestDay === 'string' ? latest.latestDay : null
            ),
            updatedAt: typeof latest.updatedAt === 'string' ? latest.updatedAt : '',
          });
        }
        entry.peers = list;
        this.notifyListeners();
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_members',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          this.handleRoomMemberActiveChange(roomId, payload.new as Record<string, unknown> | null);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'room_members',
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const oldRow = payload.old as Record<string, unknown> | null;
          const newRow = payload.new as Record<string, unknown> | null;
          if (oldRow?.status === 'active') return;
          this.handleRoomMemberActiveChange(roomId, newRow);
        }
      )
      .on('broadcast', { event: 'anon-backfill-trigger' }, ({ payload }) => {
        this.handleIncomingBackfillTrigger(roomId, payload);
      })
      .on('broadcast', { event: 'anon-backfill-packet' }, ({ payload }) => {
        void this.handleIncomingBackfillPacket(roomId, payload);
      })
      .on('broadcast', { event: 'range-request' }, ({ payload }) => {
        void this.handleIncomingRangeRequest(roomId, payload);
      })
      .on('broadcast', { event: 'range-accept' }, ({ payload }) => {
        this.handleRangeAccepted(roomId, payload);
      })
      .on('broadcast', { event: 'range-unavailable' }, ({ payload }) => {
        this.handleRangeUnavailable(roomId, payload);
      })
      .on('broadcast', { event: 'rtc-offer' }, ({ payload }) => {
        void this.handleRtcOffer(roomId, payload);
      })
      .on('broadcast', { event: 'rtc-answer' }, ({ payload }) => {
        void this.handleRtcAnswer(roomId, payload);
      })
      .on('broadcast', { event: 'rtc-ice' }, ({ payload }) => {
        void this.handleRtcIce(roomId, payload);
      })
      .on('broadcast', { event: 'transfer-cancel' }, ({ payload }) => {
        this.handleRemoteCancel(roomId, payload);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          entry.isSubscribed = true;
          await this.trackRoomPresence(roomId);
        }
      });

    return () => this.releaseRoom(roomId);
  }

  private releaseRoom(roomId: string) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;
    entry.refCount -= 1;
    if (entry.refCount <= 0) {
      this.roomEntries.delete(roomId);
      void supabase.removeChannel(entry.channel);
      this.notifyListeners();
    }
  }

  /**
   * 仅广播随机匿名节点标识、协助开关及天级日期范围。
   * 绝不包含 userId、personaId、角色名、头像 URL、精确消息条数、入群时间或设备信息。
   */
  private async trackRoomPresence(roomId: string) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !entry.isSubscribed) return;
    const stats = await chatArchiveDb.getRoomArchiveStats(roomId);
    try {
      await entry.channel.track({
        nodeId: entry.anonNodeId,
        allowAssist: getAllowHistoryAssist(),
        hasArchive: stats.count > 0,
        earliestDay: toDayOnlyIso(stats.earliestAt),
        latestDay: toDayOnlyIso(stats.latestAt),
        updatedAt: new Date().toISOString().slice(0, 10),
      });
    } catch {
      // ignore presence track error
    }
  }

  private async sendBroadcast(roomId: string, event: string, payload: Record<string, unknown>) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) {
      throw new Error('未连接到群聊匿名同步通道');
    }
    if (entry.channel.state === 'joined') {
      await entry.channel.send({ type: 'broadcast', event, payload });
    } else if (typeof entry.channel.httpSend === 'function') {
      await entry.channel.httpSend(event, payload);
    } else {
      throw new Error('匿名同步通道尚在连接中，请稍候重试');
    }
  }

  // ==================== 新角色入群：单账号单次匿名补位 ====================

  /**
   * 当新角色直接入群或通过审核后调用，仅广播不可反查的 eventId 哈希。
   * 若 isSelfJoin 为 true，则本账号本地抑制对本次入群事件的回发。
   */
  async notifyNewMemberJoined(
    roomId: string,
    membershipEventSeed: string,
    options?: { isSelfJoin?: boolean }
  ): Promise<void> {
    this.ensureGlobalListeners();
    if (!isSupabaseConfigured || !roomId || !membershipEventSeed) return;

    const eventId = buildOpaqueJoinEventId(roomId, membershipEventSeed);
    if (options?.isSelfJoin) {
      this.selfJoinEvents.add(eventId);
    }

    const existing = this.roomEntries.get(roomId);
    if (existing && existing.isSubscribed) {
      await this.sendBroadcast(roomId, 'anon-backfill-trigger', { eventId }).catch(() => {});
      if (!options?.isSelfJoin) {
        void this.maybeSendSingleShotBackfill(roomId, eventId);
      }
      return;
    }

    // 未进入群通道（如 JoinRoom 或 PendingRequests 页）时使用临时匿名通道发送一次 trigger
    const tempChannel = supabase.channel(`p2p-history:${roomId}`, {
      config: { broadcast: { self: false } },
    });
    try {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        tempChannel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            window.clearTimeout(timer);
            resolve();
          }
        });
      });
      await tempChannel
        .send({
          type: 'broadcast',
          event: 'anon-backfill-trigger',
          payload: { eventId },
        })
        .catch(() => {});
    } finally {
      void supabase.removeChannel(tempChannel);
    }
  }

  private handleRoomMemberActiveChange(roomId: string, row: Record<string, unknown> | null) {
    if (!row || row.status !== 'active') return;
    const memberRowId = row.id ? String(row.id) : '';
    if (!memberRowId) return;

    const entry = this.roomEntries.get(roomId);
    if (!entry) return;

    const eventId = buildOpaqueJoinEventId(roomId, memberRowId);
    const joinedUserId = row.user_id ? String(row.user_id) : '';
    if (joinedUserId && entry.selfAccountHash && hashOpaqueId(joinedUserId) === entry.selfAccountHash) {
      this.selfJoinEvents.add(eventId);
      return;
    }

    void this.maybeSendSingleShotBackfill(roomId, eventId);
  }

  private handleIncomingBackfillTrigger(
    roomId: string,
    payload: Record<string, unknown> | undefined
  ) {
    if (!payload) return;
    const eventId = typeof payload.eventId === 'string' ? payload.eventId.trim() : '';
    if (!eventId) return;
    void this.maybeSendSingleShotBackfill(roomId, eventId);
  }

  /**
   * 严格保证：同一次新角色入群事件（eventId），每个已在群账号最多发送 1 条完全匿名的补位消息。
   */
  private async maybeSendSingleShotBackfill(roomId: string, eventId: string): Promise<void> {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !entry.isSubscribed) return;
    if (!getAllowHistoryAssist()) return;

    const localKey = buildLocalAccountEventKey(roomId, eventId, entry.accountDedupKey);
    if (this.hasSentOrSuppressedEvent(localKey, eventId)) return;

    this.inFlightEventKeys.add(localKey);
    try {
      // 随机抖动降低时间关联性
      const jitterMs =
        BACKFILL_JITTER_MIN_MS +
        Math.floor(Math.random() * (BACKFILL_JITTER_MAX_MS - BACKFILL_JITTER_MIN_MS));
      await new Promise((resolve) => window.setTimeout(resolve, jitterMs));

      // 抖动结束后再次确认开关状态与多标签页防重
      const currentEntry = this.roomEntries.get(roomId);
      if (!currentEntry || !currentEntry.isSubscribed || !getAllowHistoryAssist()) return;
      if (this.hasSentOrSuppressedEvent(localKey, eventId)) return;

      const allLocal = await chatArchiveDb.getAllRoomMessages(roomId);
      if (allLocal.length === 0) return;

      const packet = buildAnonymousBackfillPacket(
        allLocal as unknown as Array<Record<string, unknown>>,
        eventId
      );
      if (!packet) return;

      // 先落盘占位再发出，确保并发触发或同账号多角色不会发第二条
      if (!this.commitSentEvent(localKey)) return;

      await this.sendBroadcast(
        roomId,
        'anon-backfill-packet',
        packet as unknown as Record<string, unknown>
      );
    } catch {
      // 忽略网络瞬态错误，保持单次语义不刷屏重试
    } finally {
      this.inFlightEventKeys.delete(localKey);
    }
  }

  private async handleIncomingBackfillPacket(roomId: string, payload: unknown): Promise<void> {
    const packet = validateIncomingBackfillPacket(payload);
    if (!packet) return;
    if (!this.rememberReceivedPacketId(packet.packetId)) return;

    const res = await chatArchiveDb.upsertMessages(
      roomId,
      packet.messages,
      'p2p',
      { silent: false }
    );

    if (res.insertedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('omnige:p2p-sync-completed', {
          detail: {
            roomId,
            mode: 'auto-backfill',
            insertedMessages: res.insertedCount,
          },
        })
      );
    }
  }

  // ==================== 匿名按需范围补拉（30 天+ 边界） ====================

  private updateSession(sessionId: string, patch: Partial<P2PTransferSession>) {
    const current = this.sessions.get(sessionId);
    if (!current) return;
    this.sessions.set(sessionId, { ...current, ...patch });
    this.notifyListeners();
  }

  private clearTimers(handle: ActiveRtcHandle | undefined) {
    if (!handle) return;
    if (handle.watchdogTimer !== null) {
      window.clearTimeout(handle.watchdogTimer);
      handle.watchdogTimer = null;
    }
    if (handle.acceptTimer !== null) {
      window.clearTimeout(handle.acceptTimer);
      handle.acceptTimer = null;
    }
  }

  private cleanupRtcHandle(sessionId: string) {
    const handle = this.rtcHandles.get(sessionId);
    if (!handle) return;
    handle.aborted = true;
    this.clearTimers(handle);
    try {
      handle.dc?.close();
    } catch {
      // ignore
    }
    try {
      handle.pc.close();
    } catch {
      // ignore
    }
    this.rtcHandles.delete(sessionId);
  }

  private armWatchdog(sessionId: string, reasonText: string) {
    const handle = this.rtcHandles.get(sessionId);
    if (!handle || handle.aborted) return;
    if (handle.watchdogTimer !== null) {
      window.clearTimeout(handle.watchdogTimer);
    }
    handle.watchdogTimer = window.setTimeout(() => {
      const session = this.sessions.get(sessionId);
      if (!session) return;
      if (
        session.status === 'connecting' ||
        session.status === 'transferring' ||
        session.status === 'awaiting_accept'
      ) {
        this.cleanupRtcHandle(sessionId);
        this.updateSession(sessionId, {
          status: 'timeout',
          errorMessage: reasonText,
        });
      }
    }, CONNECT_OR_STALL_TIMEOUT_MS);
  }

  async requestMissingRange(params: {
    roomId: string;
    roomName: string;
    startIso?: string;
    endIso: string;
  }): Promise<P2PTransferSession> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('当前环境不支持点对点直连补拉');
    }
    const entry = this.roomEntries.get(params.roomId);
    if (!entry) {
      throw new Error('尚未接入本群匿名同步通道，请稍候重试');
    }

    const candidates = this.getPeers(params.roomId).filter((p) => p.allowAssist && p.hasArchive);
    const chosenPeer = candidates
      .slice()
      .sort((a, b) => {
        const aTime = a.earliestDay ? Date.parse(a.earliestDay) : Number.MAX_SAFE_INTEGER;
        const bTime = b.earliestDay ? Date.parse(b.earliestDay) : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      })[0];

    if (!chosenPeer) {
      throw new Error('当前群内暂无开启“允许协助补拉历史”的在线匿名节点');
    }

    const sessionId = makeSessionId();
    const session: P2PTransferSession = {
      sessionId,
      mode: 'range',
      direction: 'receive',
      roomId: params.roomId,
      roomName: params.roomName,
      peerNodeId: chosenPeer.nodeId,
      peerLabel: ANON_PEER_LABEL,
      status: 'awaiting_accept',
      totalMessages: 0,
      transferredMessages: 0,
      insertedMessages: 0,
      totalChunks: 0,
      completedChunks: 0,
      partialSavedCount: 0,
      startedAt: Date.now(),
      rangeStartIso: params.startIso,
      rangeEndIso: params.endIso,
    };
    this.sessions.set(sessionId, session);
    const handle = this.prepareReceiverPeerConnection(session);

    handle.acceptTimer = window.setTimeout(() => {
      const current = this.sessions.get(sessionId);
      if (current && (current.status === 'awaiting_accept' || current.status === 'connecting')) {
        this.cleanupRtcHandle(sessionId);
        this.updateSession(sessionId, {
          status: 'timeout',
          errorMessage: '匿名节点直连超时（可能受当前网络环境限制），请稍后重试',
        });
      }
    }, CONNECT_OR_STALL_TIMEOUT_MS);

    this.notifyListeners();

    await this.sendBroadcast(params.roomId, 'range-request', {
      sessionId,
      replyNodeId: entry.anonNodeId,
      targetNodeId: chosenPeer.nodeId,
      startIso: params.startIso || null,
      endIso: params.endIso,
    });

    return session;
  }

  private async handleIncomingRangeRequest(
    roomId: string,
    payload: Record<string, unknown> | undefined
  ) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;

    const sessionId = String(payload.sessionId || '');
    const replyNodeId = String(payload.replyNodeId || '');
    if (!sessionId || !replyNodeId) return;
    if (this.rtcHandles.has(sessionId) || this.sessions.has(sessionId)) return;

    if (!getAllowHistoryAssist()) {
      await this.sendBroadcast(roomId, 'range-unavailable', {
        sessionId,
        targetNodeId: replyNodeId,
        reason: '当前匿名节点已暂停协助补拉',
      }).catch(() => {});
      return;
    }

    const startIso = payload.startIso ? String(payload.startIso) : undefined;
    const endIso = payload.endIso ? String(payload.endIso) : undefined;
    const rangeMessages = await chatArchiveDb.getMessagesRange(roomId, {
      startIso,
      endIso,
    });

    const wireMessages: AnonymousWireMessage[] = [];
    for (const m of rangeMessages) {
      if (wireMessages.length >= MAX_RANGE_SYNC_MESSAGES) break;
      const clean = sanitizeMessageForAnonymousWire(m as unknown as Record<string, unknown>);
      if (clean) wireMessages.push(clean);
    }

    if (wireMessages.length === 0) {
      await this.sendBroadcast(roomId, 'range-unavailable', {
        sessionId,
        targetNodeId: replyNodeId,
        reason: '当前匿名节点暂无该时间段的历史记录',
      }).catch(() => {});
      return;
    }

    if (typeof RTCPeerConnection === 'undefined') {
      await this.sendBroadcast(roomId, 'range-unavailable', {
        sessionId,
        targetNodeId: replyNodeId,
        reason: '协助节点不支持点对点直连',
      }).catch(() => {});
      return;
    }

    const totalChunks = Math.max(1, Math.ceil(wireMessages.length / P2P_CHUNK_SIZE));
    const session: P2PTransferSession = {
      sessionId,
      mode: 'range',
      direction: 'send',
      roomId,
      roomName: entry.roomName || '群聊',
      peerNodeId: replyNodeId,
      peerLabel: ANON_PEER_LABEL,
      status: 'connecting',
      totalMessages: wireMessages.length,
      transferredMessages: 0,
      insertedMessages: 0,
      totalChunks,
      completedChunks: 0,
      partialSavedCount: 0,
      startedAt: Date.now(),
      rangeStartIso: startIso,
      rangeEndIso: endIso,
    };
    this.sessions.set(sessionId, session);

    const pc = new RTCPeerConnection(RTC_CONFIGURATION);
    const handle: ActiveRtcHandle = {
      sessionId,
      roomId,
      pc,
      dc: null,
      pendingIce: [],
      remoteDescSet: false,
      watchdogTimer: null,
      acceptTimer: null,
      writeChain: Promise.resolve(),
      aborted: false,
      messagesToSend: wireMessages,
    };
    this.rtcHandles.set(sessionId, handle);
    this.notifyListeners();

    try {
      await this.sendBroadcast(roomId, 'range-accept', {
        sessionId,
        targetNodeId: replyNodeId,
        fromNodeId: entry.anonNodeId,
        totalMessages: wireMessages.length,
        totalChunks,
      });

      await this.startOfferTransfer(handle, session, roomId);
    } catch (err) {
      this.cleanupRtcHandle(sessionId);
      this.updateSession(sessionId, {
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : '发起点对点补拉失败',
      });
    }
  }

  private handleRangeAccepted(roomId: string, payload: Record<string, unknown> | undefined) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;
    const sessionId = String(payload.sessionId || '');
    const session = this.sessions.get(sessionId);
    if (!session || session.direction !== 'receive' || session.status !== 'awaiting_accept') return;
    const fromNodeId = payload.fromNodeId ? String(payload.fromNodeId) : '';
    if (fromNodeId && fromNodeId !== session.peerNodeId) return;

    const handle = this.rtcHandles.get(sessionId);
    if (handle?.acceptTimer) {
      window.clearTimeout(handle.acceptTimer);
      handle.acceptTimer = null;
    }
    const rawTotalMessages = Number(payload.totalMessages);
    const rawTotalChunks = Number(payload.totalChunks);
    const totalMessages =
      Number.isFinite(rawTotalMessages) && rawTotalMessages >= 0
        ? Math.min(MAX_RANGE_SYNC_MESSAGES, Math.floor(rawTotalMessages))
        : 0;
    const totalChunks =
      Number.isFinite(rawTotalChunks) && rawTotalChunks >= 0
        ? Math.min(MAX_RANGE_SYNC_MESSAGES, Math.floor(rawTotalChunks))
        : 0;

    this.updateSession(sessionId, {
      status: 'connecting',
      totalMessages,
      totalChunks,
    });
    this.armWatchdog(sessionId, '点对点直连建立超时，已接收分片已安全保留在本地');
  }

  private handleRangeUnavailable(roomId: string, payload: Record<string, unknown> | undefined) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;
    const sessionId = String(payload.sessionId || '');
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'failed',
      errorMessage: String(payload.reason || '当前暂无可补拉该时间段的历史记录'),
    });
  }

  // ==================== WebRTC Offerer / Answerer & 分片流控 ====================

  private async startOfferTransfer(
    handle: ActiveRtcHandle,
    session: P2PTransferSession,
    roomId: string
  ) {
    const { pc, sessionId } = handle;
    const entry = this.roomEntries.get(roomId);
    const dc = pc.createDataChannel('omnige-history', { ordered: true });
    dc.bufferedAmountLowThreshold = BUFFER_LOW_WATERMARK;
    handle.dc = dc;

    pc.onicecandidate = (evt) => {
      if (evt.candidate && entry) {
        void this.sendBroadcast(roomId, 'rtc-ice', {
          sessionId,
          targetNodeId: session.peerNodeId,
          fromNodeId: entry.anonNodeId,
          candidate: evt.candidate.toJSON(),
        }).catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (handle.aborted) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        const cur = this.sessions.get(sessionId);
        if (cur && cur.status !== 'completed' && cur.status !== 'cancelled') {
          this.cleanupRtcHandle(sessionId);
          this.updateSession(sessionId, {
            status: 'failed',
            errorMessage: '匿名点对点连接中断，请稍后重试',
          });
        }
      }
    };

    dc.onopen = () => {
      void this.streamChunksOverDataChannel(handle, session);
    };

    dc.onmessage = (evt) => {
      try {
        const frame = JSON.parse(String(evt.data || '')) as WireFrame;
        if (frame.type === 'ack' && frame.sessionId === sessionId) {
          this.armWatchdog(sessionId, '等待对端确认分片超时，传输已中断');
          const cur = this.sessions.get(sessionId);
          if (cur) {
            const completedChunks = Math.max(cur.completedChunks, frame.chunkIndex + 1);
            this.updateSession(sessionId, {
              completedChunks,
              insertedMessages: cur.insertedMessages + Number(frame.insertedCount || 0),
            });
          }
        }
      } catch {
        // ignore invalid frame
      }
    };

    dc.onerror = () => {
      const cur = this.sessions.get(sessionId);
      if (cur && cur.status !== 'completed' && cur.status !== 'cancelled') {
        this.cleanupRtcHandle(sessionId);
        this.updateSession(sessionId, {
          status: 'failed',
          errorMessage: '匿名数据通道异常，请稍后重试',
        });
      }
    };

    this.armWatchdog(sessionId, '点对点连接超时，请稍后重试');

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.sendBroadcast(roomId, 'rtc-offer', {
      sessionId,
      targetNodeId: session.peerNodeId,
      fromNodeId: entry?.anonNodeId,
      sdp: pc.localDescription,
    });
  }

  private async streamChunksOverDataChannel(
    handle: ActiveRtcHandle,
    session: P2PTransferSession
  ) {
    const { dc, sessionId, messagesToSend = [] } = handle;
    if (!dc || handle.aborted) return;

    this.updateSession(sessionId, { status: 'transferring' });
    this.armWatchdog(sessionId, '分片发送超时，连接已断开');

    const totalMessages = messagesToSend.length;
    const totalChunks = Math.max(1, Math.ceil(totalMessages / P2P_CHUNK_SIZE));

    const waitBufferDrain = () =>
      new Promise<void>((resolve) => {
        if (handle.aborted || dc.readyState !== 'open' || dc.bufferedAmount < BUFFER_HIGH_WATERMARK) {
          resolve();
          return;
        }
        let finished = false;
        const done = () => {
          if (finished) return;
          finished = true;
          dc.removeEventListener('bufferedamountlow', done);
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(done, 1500);
        dc.addEventListener('bufferedamountlow', done, { once: true });
      });

    try {
      const metaFrame: WireFrame = {
        type: 'meta',
        sessionId,
        mode: 'range',
        roomId: session.roomId,
        totalMessages,
        totalChunks,
        rangeStartIso: session.rangeStartIso,
        rangeEndIso: session.rangeEndIso,
      };
      dc.send(JSON.stringify(metaFrame));

      let sentCount = 0;
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        if (handle.aborted || dc.readyState !== 'open') {
          throw new Error('数据通道已关闭');
        }
        await waitBufferDrain();
        if (handle.aborted || dc.readyState !== 'open') {
          throw new Error('数据通道已关闭');
        }

        const start = chunkIndex * P2P_CHUNK_SIZE;
        const slice = messagesToSend.slice(start, start + P2P_CHUNK_SIZE);
        const frame: WireFrame = {
          type: 'chunk',
          sessionId,
          chunkIndex,
          totalChunks,
          messages: slice,
        };
        dc.send(JSON.stringify(frame));
        sentCount += slice.length;

        this.armWatchdog(sessionId, '分片传输停滞超时，连接已中断');
        this.updateSession(sessionId, {
          transferredMessages: sentCount,
          completedChunks: Math.max(
            this.sessions.get(sessionId)?.completedChunks || 0,
            chunkIndex + 1
          ),
        });

        await new Promise((r) => setTimeout(r, 12));
      }

      await waitBufferDrain();
      if (handle.aborted || dc.readyState !== 'open') {
        throw new Error('数据通道已关闭');
      }
      dc.send(
        JSON.stringify({
          type: 'done',
          sessionId,
          totalSent: sentCount,
        } satisfies WireFrame)
      );

      this.clearTimers(handle);
      this.updateSession(sessionId, {
        status: 'completed',
        transferredMessages: sentCount,
        completedChunks: totalChunks,
      });

      window.setTimeout(() => {
        if (this.rtcHandles.get(sessionId) === handle) {
          this.cleanupRtcHandle(sessionId);
        }
      }, 2000);
    } catch (err: unknown) {
      if (!handle.aborted) {
        this.cleanupRtcHandle(sessionId);
        this.updateSession(sessionId, {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : '匿名补拉发送中断',
        });
      }
    }
  }

  private prepareReceiverPeerConnection(session: P2PTransferSession): ActiveRtcHandle {
    const existing = this.rtcHandles.get(session.sessionId);
    if (existing) return existing;

    const entry = this.roomEntries.get(session.roomId);
    const pc = new RTCPeerConnection(RTC_CONFIGURATION);
    const handle: ActiveRtcHandle = {
      sessionId: session.sessionId,
      roomId: session.roomId,
      pc,
      dc: null,
      pendingIce: [],
      remoteDescSet: false,
      watchdogTimer: null,
      acceptTimer: null,
      writeChain: Promise.resolve(),
      aborted: false,
    };
    this.rtcHandles.set(session.sessionId, handle);

    pc.onicecandidate = (evt) => {
      if (evt.candidate && entry) {
        void this.sendBroadcast(session.roomId, 'rtc-ice', {
          sessionId: session.sessionId,
          targetNodeId: session.peerNodeId,
          fromNodeId: entry.anonNodeId,
          candidate: evt.candidate.toJSON(),
        }).catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (handle.aborted) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        const cur = this.sessions.get(session.sessionId);
        if (cur && cur.status !== 'completed' && cur.status !== 'cancelled') {
          this.cleanupRtcHandle(session.sessionId);
          this.updateSession(session.sessionId, {
            status: 'failed',
            errorMessage:
              cur.partialSavedCount > 0
                ? `连接意外断开，已写入的 ${cur.partialSavedCount} 条记录已保留在本地`
                : '匿名点对点直连未建立，请稍后重试',
          });
        }
      }
    };

    pc.ondatachannel = (event) => {
      const dc = event.channel;
      handle.dc = dc;
      this.armWatchdog(session.sessionId, '接收分片超时，已写入本地的记录已保留');

      dc.onmessage = (msgEvt) => {
        let frame: WireFrame;
        try {
          frame = JSON.parse(String(msgEvt.data || '')) as WireFrame;
        } catch {
          return;
        }
        if (frame.sessionId !== session.sessionId) return;

        if (frame.type === 'meta') {
          this.armWatchdog(session.sessionId, '接收数据分片超时');
          this.updateSession(session.sessionId, {
            status: 'transferring',
            totalMessages: frame.totalMessages,
            totalChunks: frame.totalChunks,
          });
          return;
        }

        if (frame.type === 'chunk') {
          if (!Array.isArray(frame.messages)) return;
          this.armWatchdog(session.sessionId, '接收下一分片超时');
          handle.writeChain = handle.writeChain
            .then(async () => {
              if (handle.aborted) return;
              const sanitized: AnonymousWireMessage[] = [];
              for (const rawItem of frame.messages) {
                if (sanitized.length >= MAX_CHUNK_MESSAGES) break;
                const clean = sanitizeMessageForAnonymousWire(
                  rawItem as unknown as Record<string, unknown>
                );
                if (clean) sanitized.push(clean);
              }
              const res = await chatArchiveDb.upsertMessages(session.roomId, sanitized, 'p2p');
              const cur = this.sessions.get(session.sessionId);
              if (!cur) return;
              const nextTransferred = cur.transferredMessages + sanitized.length;
              const nextInserted = cur.insertedMessages + res.insertedCount;
              const chunkIndex =
                Number.isFinite(frame.chunkIndex) && frame.chunkIndex >= 0
                  ? Math.floor(frame.chunkIndex)
                  : 0;
              const nextCompletedChunks = Math.max(cur.completedChunks, chunkIndex + 1);
              this.updateSession(session.sessionId, {
                status: 'transferring',
                transferredMessages: nextTransferred,
                insertedMessages: nextInserted,
                completedChunks: nextCompletedChunks,
                partialSavedCount: nextTransferred,
              });
              if (dc.readyState === 'open') {
                try {
                  dc.send(
                    JSON.stringify({
                      type: 'ack',
                      sessionId: session.sessionId,
                      chunkIndex,
                      savedCount: sanitized.length,
                      insertedCount: res.insertedCount,
                    } satisfies WireFrame)
                  );
                } catch {
                  // channel may close mid-write
                }
              }
            })
            .catch(() => {
              // keep writeChain healthy for subsequent chunks
            });
          return;
        }

        if (frame.type === 'done') {
          handle.writeChain = handle.writeChain
            .then(() => {
              if (handle.aborted) return;
              this.clearTimers(handle);
              const cur = this.sessions.get(session.sessionId);
              this.updateSession(session.sessionId, {
                status: 'completed',
                completedChunks: cur?.totalChunks || 1,
              });
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('omnige:p2p-sync-completed', {
                    detail: {
                      roomId: session.roomId,
                      mode: session.mode,
                      sessionId: session.sessionId,
                      insertedMessages: cur?.insertedMessages || 0,
                    },
                  })
                );
              }
              window.setTimeout(() => {
                if (this.rtcHandles.get(session.sessionId) === handle) {
                  this.cleanupRtcHandle(session.sessionId);
                }
              }, 1500);
            })
            .catch(() => {
              // isolate completion errors
            });
          return;
        }

        if (frame.type === 'error') {
          this.cleanupRtcHandle(session.sessionId);
          this.updateSession(session.sessionId, {
            status: 'failed',
            errorMessage: frame.message || '协助节点已终止补拉',
          });
        }
      };
    };

    return handle;
  }

  private async handleRtcOffer(roomId: string, payload: Record<string, unknown> | undefined) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    const session = this.sessions.get(sessionId);
    if (!handle || !session || handle.aborted) return;
    const fromNodeId = payload.fromNodeId ? String(payload.fromNodeId) : '';
    if (fromNodeId && fromNodeId !== session.peerNodeId) return;

    try {
      await handle.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      handle.remoteDescSet = true;
      for (const candidate of handle.pendingIce) {
        await handle.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      handle.pendingIce = [];

      const answer = await handle.pc.createAnswer();
      await handle.pc.setLocalDescription(answer);
      await this.sendBroadcast(roomId, 'rtc-answer', {
        sessionId,
        targetNodeId: session.peerNodeId,
        fromNodeId: entry.anonNodeId,
        sdp: handle.pc.localDescription,
      });
    } catch {
      this.cleanupRtcHandle(sessionId);
      this.updateSession(sessionId, {
        status: 'failed',
        errorMessage: '匿名直连握手失败，已保留已写入分片',
      });
    }
  }

  private async handleRtcAnswer(roomId: string, payload: Record<string, unknown> | undefined) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    const session = this.sessions.get(sessionId);
    if (!handle || !session || handle.aborted) return;
    const fromNodeId = payload.fromNodeId ? String(payload.fromNodeId) : '';
    if (fromNodeId && fromNodeId !== session.peerNodeId) return;

    try {
      await handle.pc.setRemoteDescription(
        new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
      );
      handle.remoteDescSet = true;
      for (const candidate of handle.pendingIce) {
        await handle.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      handle.pendingIce = [];
    } catch {
      this.cleanupRtcHandle(sessionId);
      this.updateSession(sessionId, {
        status: 'failed',
        errorMessage: '匿名应答握手失败，请稍后重试',
      });
    }
  }

  private async handleRtcIce(roomId: string, payload: Record<string, unknown> | undefined) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    const session = this.sessions.get(sessionId);
    if (!handle || !session || handle.aborted || !payload.candidate) return;
    const fromNodeId = payload.fromNodeId ? String(payload.fromNodeId) : '';
    if (fromNodeId && fromNodeId !== session.peerNodeId) return;

    const candidate = payload.candidate as RTCIceCandidateInit;
    if (handle.remoteDescSet) {
      await handle.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    } else {
      handle.pendingIce.push(candidate);
    }
  }

  async cancelSession(sessionId: string) {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    const entry = this.roomEntries.get(session.roomId);
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'cancelled',
      errorMessage:
        session.partialSavedCount > 0
          ? `已取消，此前接收的 ${session.partialSavedCount} 条记录仍保留在本地存储`
          : '补拉已取消',
    });
    await this.sendBroadcast(session.roomId, 'transfer-cancel', {
      sessionId,
      targetNodeId: session.peerNodeId,
      ...(entry ? { fromNodeId: entry.anonNodeId } : {}),
    }).catch(() => {});
  }

  private handleRemoteCancel(roomId: string, payload: Record<string, unknown> | undefined) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !payload) return;
    if (String(payload.targetNodeId || '') !== entry.anonNodeId) return;
    const sessionId = String(payload.sessionId || '');
    const cur = this.sessions.get(sessionId);
    if (!cur) return;
    const fromNodeId = payload.fromNodeId ? String(payload.fromNodeId) : '';
    if (fromNodeId && fromNodeId !== cur.peerNodeId) return;
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'cancelled',
      errorMessage:
        cur.partialSavedCount > 0
          ? `协作方已取消传输，此前写入的 ${cur.partialSavedCount} 条记录已安全保留`
          : '协作方已取消本次补拉',
    });
  }
}

export const p2pHistorySync = new P2PHistorySyncService();
