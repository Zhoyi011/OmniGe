// client/src/services/p2pHistorySync.ts
// 万物阁群内 WebRTC DataChannel 点对点历史补位服务（模式一主动投喂 + 模式二按需补拉 + 分片持久化兜底）

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  chatArchiveDb,
  getAllowHistoryAssist,
  P2P_CHUNK_SIZE,
  type P2PWireMessage,
} from './chatArchiveDb';

export interface P2PRoomPeer {
  userId: string;
  personaId?: string;
  personaName: string;
  personaAvatar?: string;
  allowAssist: boolean;
  messageCount: number;
  earliestAt: string | null;
  latestAt: string | null;
  joinedAt?: string;
  updatedAt: string;
}

export interface IncomingFeedRequest {
  sessionId: string;
  roomId: string;
  roomName: string;
  fromUserId: string;
  fromName: string;
  totalMessages: number;
  totalChunks: number;
  earliestAt: string | null;
  latestAt: string | null;
  receivedAt: number;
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
  mode: 'feed' | 'range';
  direction: 'send' | 'receive';
  roomId: string;
  roomName: string;
  peerUserId: string;
  peerName: string;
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

interface SelfProfile {
  userId: string;
  personaId?: string;
  personaName: string;
  personaAvatar?: string;
}

interface RoomChannelEntry {
  channel: RealtimeChannel;
  refCount: number;
  roomName: string;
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
  messagesToSend?: P2PWireMessage[];
}

type WireFrame =
  | {
      type: 'meta';
      sessionId: string;
      mode: 'feed' | 'range';
      roomId: string;
      roomName: string;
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
      messages: P2PWireMessage[];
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

const ACCEPT_WAIT_TIMEOUT_MS = 25_000;
const CONNECT_OR_STALL_TIMEOUT_MS = 18_000;
const BUFFER_HIGH_WATERMARK = 512 * 1024;
const BUFFER_LOW_WATERMARK = 128 * 1024;

function makeSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `p2p_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

class P2PHistorySyncService {
  private roomEntries = new Map<string, RoomChannelEntry>();
  private selfProfile: SelfProfile | null = null;
  private sessions = new Map<string, P2PTransferSession>();
  private rtcHandles = new Map<string, ActiveRtcHandle>();
  private incomingRequests = new Map<string, IncomingFeedRequest>();
  private stateListeners = new Set<() => void>();
  private windowBound = false;

  private ensureGlobalListeners() {
    if (this.windowBound || typeof window === 'undefined') return;
    this.windowBound = true;
    const refreshAllPresence = () => {
      for (const roomId of this.roomEntries.keys()) {
        void this.trackRoomPresence(roomId);
      }
    };
    window.addEventListener('omnige:archive-updated', refreshAllPresence);
    window.addEventListener('omnige:p2p-assist-pref-changed', refreshAllPresence);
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
    const selfUid = this.selfProfile?.userId;
    return entry.peers.filter((p) => p.userId && p.userId !== selfUid);
  }

  getIncomingRequests(): IncomingFeedRequest[] {
    return Array.from(this.incomingRequests.values()).sort((a, b) => b.receivedAt - a.receivedAt);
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

  setSelfProfile(profile: SelfProfile) {
    const changed =
      !this.selfProfile ||
      this.selfProfile.userId !== profile.userId ||
      this.selfProfile.personaId !== profile.personaId ||
      this.selfProfile.personaName !== profile.personaName;
    this.selfProfile = profile;
    if (changed) {
      for (const roomId of this.roomEntries.keys()) {
        void this.trackRoomPresence(roomId);
      }
    }
  }

  joinRoom(roomId: string, roomName: string, profile: SelfProfile): () => void {
    this.ensureGlobalListeners();
    this.selfProfile = profile;
    if (!isSupabaseConfigured || !roomId || !profile.userId) {
      return () => {};
    }

    const existing = this.roomEntries.get(roomId);
    if (existing) {
      existing.refCount += 1;
      existing.roomName = roomName || existing.roomName;
      if (existing.isSubscribed) {
        void this.trackRoomPresence(roomId);
      }
      return () => this.releaseRoom(roomId);
    }

    const channel = supabase.channel(`p2p-history:${roomId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: profile.userId },
      },
    });

    const entry: RoomChannelEntry = {
      channel,
      refCount: 1,
      roomName: roomName || '群聊',
      peers: [],
      isSubscribed: false,
    };
    this.roomEntries.set(roomId, entry);

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<Record<string, unknown>>();
        const list: P2PRoomPeer[] = [];
        for (const [key, presences] of Object.entries(state)) {
          const latest = Array.isArray(presences) && presences.length > 0 ? presences[presences.length - 1] : null;
          if (!latest) continue;
          list.push({
            userId: String(latest.userId || key),
            personaId: latest.personaId ? String(latest.personaId) : undefined,
            personaName: String(latest.personaName || '旅人'),
            personaAvatar: latest.personaAvatar ? String(latest.personaAvatar) : undefined,
            allowAssist: Boolean(latest.allowAssist),
            messageCount: Number(latest.messageCount || 0),
            earliestAt: latest.earliestAt ? String(latest.earliestAt) : null,
            latestAt: latest.latestAt ? String(latest.latestAt) : null,
            joinedAt: latest.joinedAt ? String(latest.joinedAt) : undefined,
            updatedAt: String(latest.updatedAt || new Date().toISOString()),
          });
        }
        entry.peers = list;
        this.notifyListeners();
      })
      .on('broadcast', { event: 'feed-request' }, ({ payload }) => {
        this.handleIncomingFeedRequest(roomId, payload);
      })
      .on('broadcast', { event: 'feed-accept' }, ({ payload }) => {
        void this.handleFeedAccepted(roomId, payload);
      })
      .on('broadcast', { event: 'feed-reject' }, ({ payload }) => {
        this.handleFeedRejected(payload);
      })
      .on('broadcast', { event: 'range-request' }, ({ payload }) => {
        void this.handleIncomingRangeRequest(roomId, payload);
      })
      .on('broadcast', { event: 'range-accept' }, ({ payload }) => {
        this.handleRangeAccepted(payload);
      })
      .on('broadcast', { event: 'range-unavailable' }, ({ payload }) => {
        this.handleRangeUnavailable(payload);
      })
      .on('broadcast', { event: 'rtc-offer' }, ({ payload }) => {
        void this.handleRtcOffer(roomId, payload);
      })
      .on('broadcast', { event: 'rtc-answer' }, ({ payload }) => {
        void this.handleRtcAnswer(payload);
      })
      .on('broadcast', { event: 'rtc-ice' }, ({ payload }) => {
        void this.handleRtcIce(payload);
      })
      .on('broadcast', { event: 'transfer-cancel' }, ({ payload }) => {
        this.handleRemoteCancel(payload);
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

  private async trackRoomPresence(roomId: string) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !entry.isSubscribed || !this.selfProfile?.userId) return;
    const stats = await chatArchiveDb.getRoomArchiveStats(roomId);
    try {
      await entry.channel.track({
        userId: this.selfProfile.userId,
        personaId: this.selfProfile.personaId,
        personaName: this.selfProfile.personaName,
        personaAvatar: this.selfProfile.personaAvatar,
        allowAssist: getAllowHistoryAssist(),
        messageCount: stats.count,
        earliestAt: stats.earliestAt,
        latestAt: stats.latestAt,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // ignore presence track error
    }
  }

  private async sendBroadcast(roomId: string, event: string, payload: Record<string, unknown>) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) {
      throw new Error('未连接到群聊点对点信令通道');
    }
    if (entry.channel.state === 'joined') {
      await entry.channel.send({ type: 'broadcast', event, payload });
    } else if (typeof entry.channel.httpSend === 'function') {
      await entry.channel.httpSend(event, payload);
    } else {
      throw new Error('信令通道尚在连接中，请稍候重试');
    }
  }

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

  // ==================== 模式一：老手手动向新人发送完整历史记录 ====================

  async startFeedToMember(params: {
    roomId: string;
    roomName: string;
    targetUserId: string;
    targetName: string;
  }): Promise<P2PTransferSession> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('当前环境不支持 WebRTC 点对点直连，请改用「导出 JSON 备份文件」迁移');
    }
    if (!this.selfProfile?.userId) {
      throw new Error('登录状态无效，无法发起同步');
    }

    const allMessages = await chatArchiveDb.getAllRoomMessages(params.roomId);
    if (allMessages.length === 0) {
      throw new Error('你本地暂无该群的持久历史记录可发送');
    }

    const wireMessages: P2PWireMessage[] = allMessages.map((m) => ({
      id: m.id,
      content: m.content,
      senderName: m.senderName,
      senderAvatar: m.senderAvatar,
      personaId: m.personaId,
      userId: m.userId,
      speakMode: m.speakMode,
      createdAt: m.createdAt,
      emojiUrl: m.emojiUrl,
      audioUrl: m.audioUrl,
      audioDuration: m.audioDuration,
      mediaUrls: m.mediaUrls,
      isAction: m.isAction,
      isPat: m.isPat,
      isEmoji: m.isEmoji,
      isAudio: m.isAudio,
      isRecalled: m.isRecalled,
    }));

    const sessionId = makeSessionId();
    const totalChunks = Math.max(1, Math.ceil(wireMessages.length / P2P_CHUNK_SIZE));
    const session: P2PTransferSession = {
      sessionId,
      mode: 'feed',
      direction: 'send',
      roomId: params.roomId,
      roomName: params.roomName,
      peerUserId: params.targetUserId,
      peerName: params.targetName,
      status: 'awaiting_accept',
      totalMessages: wireMessages.length,
      transferredMessages: 0,
      insertedMessages: 0,
      totalChunks,
      completedChunks: 0,
      partialSavedCount: 0,
      startedAt: Date.now(),
    };
    this.sessions.set(sessionId, session);

    const pc = new RTCPeerConnection(RTC_CONFIGURATION);
    const handle: ActiveRtcHandle = {
      sessionId,
      roomId: params.roomId,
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

    handle.acceptTimer = window.setTimeout(() => {
      const current = this.sessions.get(sessionId);
      if (current && current.status === 'awaiting_accept') {
        this.cleanupRtcHandle(sessionId);
        this.updateSession(sessionId, {
          status: 'timeout',
          errorMessage: '对方暂未在线或未在 25 秒内确认接收，可改用「导出 JSON 备份文件」发送给对方',
        });
      }
    }, ACCEPT_WAIT_TIMEOUT_MS);

    this.notifyListeners();

    await this.sendBroadcast(params.roomId, 'feed-request', {
      sessionId,
      roomId: params.roomId,
      roomName: params.roomName,
      fromUserId: this.selfProfile.userId,
      fromName: this.selfProfile.personaName,
      targetUserId: params.targetUserId,
      totalMessages: wireMessages.length,
      totalChunks,
      earliestAt: wireMessages[0]?.createdAt || null,
      latestAt: wireMessages[wireMessages.length - 1]?.createdAt || null,
    });

    return session;
  }

  private handleIncomingFeedRequest(roomId: string, payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    if (!sessionId) return;

    this.incomingRequests.set(sessionId, {
      sessionId,
      roomId,
      roomName: String(payload.roomName || '群聊'),
      fromUserId: String(payload.fromUserId || ''),
      fromName: String(payload.fromName || '群友'),
      totalMessages: Number(payload.totalMessages || 0),
      totalChunks: Number(payload.totalChunks || 1),
      earliestAt: payload.earliestAt ? String(payload.earliestAt) : null,
      latestAt: payload.latestAt ? String(payload.latestAt) : null,
      receivedAt: Date.now(),
    });
    this.notifyListeners();
  }

  async acceptIncomingFeed(sessionId: string): Promise<void> {
    const req = this.incomingRequests.get(sessionId);
    if (!req || !this.selfProfile?.userId) return;
    this.incomingRequests.delete(sessionId);

    const session: P2PTransferSession = {
      sessionId,
      mode: 'feed',
      direction: 'receive',
      roomId: req.roomId,
      roomName: req.roomName,
      peerUserId: req.fromUserId,
      peerName: req.fromName,
      status: 'connecting',
      totalMessages: req.totalMessages,
      transferredMessages: 0,
      insertedMessages: 0,
      totalChunks: req.totalChunks,
      completedChunks: 0,
      partialSavedCount: 0,
      startedAt: Date.now(),
    };
    this.sessions.set(sessionId, session);
    this.prepareReceiverPeerConnection(session);
    this.notifyListeners();

    await this.sendBroadcast(req.roomId, 'feed-accept', {
      sessionId,
      targetUserId: req.fromUserId,
      fromUserId: this.selfProfile.userId,
      fromName: this.selfProfile.personaName,
    });
  }

  async rejectIncomingFeed(sessionId: string): Promise<void> {
    const req = this.incomingRequests.get(sessionId);
    if (!req || !this.selfProfile?.userId) return;
    this.incomingRequests.delete(sessionId);
    this.notifyListeners();

    try {
      await this.sendBroadcast(req.roomId, 'feed-reject', {
        sessionId,
        targetUserId: req.fromUserId,
        fromUserId: this.selfProfile.userId,
      });
    } catch {
      // ignore signal failure on decline
    }
  }

  private async handleFeedAccepted(roomId: string, payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    const session = this.sessions.get(sessionId);
    if (!handle || !session || handle.aborted) return;

    if (handle.acceptTimer !== null) {
      window.clearTimeout(handle.acceptTimer);
      handle.acceptTimer = null;
    }

    this.updateSession(sessionId, { status: 'connecting' });
    await this.startOfferTransfer(handle, session, roomId);
  }

  private handleFeedRejected(payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'rejected',
      errorMessage: '对方暂不接收本次历史同步',
    });
  }

  // ==================== 模式二：翻看 30 天+ 记录按需补拉缺失段 ====================

  async requestMissingRange(params: {
    roomId: string;
    roomName: string;
    startIso?: string;
    endIso: string;
    targetPeer?: P2PRoomPeer;
  }): Promise<P2PTransferSession> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('当前环境不支持 WebRTC 点对点直连，请改用「导入 JSON 备份文件」');
    }
    if (!this.selfProfile?.userId) {
      throw new Error('登录状态无效，无法发起补拉');
    }

    const candidates = this.getPeers(params.roomId).filter((p) => p.allowAssist);
    const chosenPeer =
      params.targetPeer ||
      candidates
        .slice()
        .sort((a, b) => {
          const aTime = a.earliestAt ? Date.parse(a.earliestAt) : Number.MAX_SAFE_INTEGER;
          const bTime = b.earliestAt ? Date.parse(b.earliestAt) : Number.MAX_SAFE_INTEGER;
          return aTime - bTime;
        })[0];

    if (!chosenPeer) {
      throw new Error('当前群内暂无开启“允许协助补拉历史”的在线成员，可改为导入 JSON 备份文件');
    }

    const sessionId = makeSessionId();
    const session: P2PTransferSession = {
      sessionId,
      mode: 'range',
      direction: 'receive',
      roomId: params.roomId,
      roomName: params.roomName,
      peerUserId: chosenPeer.userId,
      peerName: chosenPeer.personaName,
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
          errorMessage: '点对点补拉连接超时（可能受蜂窝网络或防火墙限制），可改为「导入 JSON 备份文件」',
        });
      }
    }, CONNECT_OR_STALL_TIMEOUT_MS);

    this.notifyListeners();

    await this.sendBroadcast(params.roomId, 'range-request', {
      sessionId,
      roomId: params.roomId,
      roomName: params.roomName,
      requesterUserId: this.selfProfile.userId,
      requesterName: this.selfProfile.personaName,
      targetUserId: chosenPeer.userId,
      startIso: params.startIso || null,
      endIso: params.endIso,
    });

    return session;
  }

  private async handleIncomingRangeRequest(roomId: string, payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;

    const sessionId = String(payload.sessionId || '');
    const requesterUserId = String(payload.requesterUserId || '');
    const requesterName = String(payload.requesterName || '群友');
    if (!sessionId || !requesterUserId) return;

    if (!getAllowHistoryAssist()) {
      await this.sendBroadcast(roomId, 'range-unavailable', {
        sessionId,
        targetUserId: requesterUserId,
        reason: '对方已关闭「允许协助补拉历史」',
      }).catch(() => {});
      return;
    }

    const startIso = payload.startIso ? String(payload.startIso) : undefined;
    const endIso = payload.endIso ? String(payload.endIso) : undefined;
    const rangeMessages = await chatArchiveDb.getMessagesRange(roomId, {
      startIso,
      endIso,
    });

    if (rangeMessages.length === 0) {
      await this.sendBroadcast(roomId, 'range-unavailable', {
        sessionId,
        targetUserId: requesterUserId,
        reason: '该群友本地暂无更早该时间段的历史记录',
      }).catch(() => {});
      return;
    }

    if (typeof RTCPeerConnection === 'undefined') {
      await this.sendBroadcast(roomId, 'range-unavailable', {
        sessionId,
        targetUserId: requesterUserId,
        reason: '对方端不支持 WebRTC 直连',
      }).catch(() => {});
      return;
    }

    const wireMessages: P2PWireMessage[] = rangeMessages.map((m) => ({
      id: m.id,
      content: m.content,
      senderName: m.senderName,
      senderAvatar: m.senderAvatar,
      personaId: m.personaId,
      userId: m.userId,
      speakMode: m.speakMode,
      createdAt: m.createdAt,
      emojiUrl: m.emojiUrl,
      audioUrl: m.audioUrl,
      audioDuration: m.audioDuration,
      mediaUrls: m.mediaUrls,
      isAction: m.isAction,
      isPat: m.isPat,
      isEmoji: m.isEmoji,
      isAudio: m.isAudio,
      isRecalled: m.isRecalled,
    }));

    const totalChunks = Math.max(1, Math.ceil(wireMessages.length / P2P_CHUNK_SIZE));
    const entry = this.roomEntries.get(roomId);
    const session: P2PTransferSession = {
      sessionId,
      mode: 'range',
      direction: 'send',
      roomId,
      roomName: String(payload.roomName || entry?.roomName || '群聊'),
      peerUserId: requesterUserId,
      peerName: requesterName,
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

    await this.sendBroadcast(roomId, 'range-accept', {
      sessionId,
      targetUserId: requesterUserId,
      totalMessages: wireMessages.length,
      totalChunks,
    });

    await this.startOfferTransfer(handle, session, roomId);
  }

  private handleRangeAccepted(payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    if (handle?.acceptTimer) {
      window.clearTimeout(handle.acceptTimer);
      handle.acceptTimer = null;
    }
    this.updateSession(sessionId, {
      status: 'connecting',
      totalMessages: Number(payload.totalMessages || 0),
      totalChunks: Number(payload.totalChunks || 0),
    });
    this.armWatchdog(
      sessionId,
      'WebRTC 点对点直连建立超时，已保留所有已接收分片，可改用 JSON 备份文件完成迁移'
    );
  }

  private handleRangeUnavailable(payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'failed',
      errorMessage: String(
        payload.reason || '对方暂无缺失时间段的历史记录，可改用 JSON 备份文件导入'
      ),
    });
  }

  // ==================== WebRTC Offerer / Answerer & 分片流控 ====================

  private async startOfferTransfer(
    handle: ActiveRtcHandle,
    session: P2PTransferSession,
    roomId: string
  ) {
    const { pc, sessionId } = handle;
    const dc = pc.createDataChannel('omnige-history', { ordered: true });
    dc.bufferedAmountLowThreshold = BUFFER_LOW_WATERMARK;
    handle.dc = dc;

    pc.onicecandidate = (evt) => {
      if (evt.candidate && this.selfProfile?.userId) {
        void this.sendBroadcast(roomId, 'rtc-ice', {
          sessionId,
          targetUserId: session.peerUserId,
          fromUserId: this.selfProfile.userId,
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
            errorMessage: '点对点传输连接中断（可能受 NAT/防火墙影响），建议改用「导出 JSON 备份」',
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
          errorMessage: 'WebRTC DataChannel 传输异常，建议改用 JSON 备份文件迁移',
        });
      }
    };

    this.armWatchdog(
      sessionId,
      '点对点连接超时（手机蜂窝网络或防火墙可能拦截直连），可改用「导出 JSON 备份文件」'
    );

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.sendBroadcast(roomId, 'rtc-offer', {
      sessionId,
      targetUserId: session.peerUserId,
      fromUserId: this.selfProfile?.userId,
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
    this.armWatchdog(sessionId, '分片发送超时，点对点连接已断开');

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
        mode: session.mode,
        roomId: session.roomId,
        roomName: session.roomName,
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

        // 让出主线程一帧，避免大归档卡顿 UI
        await new Promise((r) => setTimeout(r, 12));
      }

      await waitBufferDrain();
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

      window.setTimeout(() => this.cleanupRtcHandle(sessionId), 2000);
    } catch (err: unknown) {
      if (!handle.aborted) {
        this.cleanupRtcHandle(sessionId);
        this.updateSession(sessionId, {
          status: 'failed',
          errorMessage:
            err instanceof Error ? err.message : '发送中断，建议改用 JSON 备份文件迁移',
        });
      }
    }
  }

  private prepareReceiverPeerConnection(session: P2PTransferSession): ActiveRtcHandle {
    const existing = this.rtcHandles.get(session.sessionId);
    if (existing) return existing;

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
      if (evt.candidate && this.selfProfile?.userId) {
        void this.sendBroadcast(session.roomId, 'rtc-ice', {
          sessionId: session.sessionId,
          targetUserId: session.peerUserId,
          fromUserId: this.selfProfile.userId,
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
                ? `点对点连接意外断开，已成功写入的 ${cur.partialSavedCount} 条分片已安全保留在本地，剩余部分可改用「导入 JSON 备份」完成迁移`
                : '点对点直连失败（可能因手机蜂窝网络/防火墙限制），请改用「导出/导入本地聊天备份文件（JSON）」',
          });
        }
      }
    };

    pc.ondatachannel = (event) => {
      const dc = event.channel;
      handle.dc = dc;
      this.armWatchdog(
        session.sessionId,
        '接收分片超时，已写入本地的历史记录已保留，可改用 JSON 备份文件导入剩余记录'
      );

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
          this.armWatchdog(session.sessionId, '接收下一分片超时');
          handle.writeChain = handle.writeChain.then(async () => {
            if (handle.aborted) return;
            const res = await chatArchiveDb.upsertMessages(
              session.roomId,
              frame.messages,
              'p2p'
            );
            const cur = this.sessions.get(session.sessionId);
            if (!cur) return;
            const nextTransferred = cur.transferredMessages + frame.messages.length;
            const nextInserted = cur.insertedMessages + res.insertedCount;
            const nextCompletedChunks = Math.max(cur.completedChunks, frame.chunkIndex + 1);
            this.updateSession(session.sessionId, {
              status: 'transferring',
              transferredMessages: nextTransferred,
              insertedMessages: nextInserted,
              completedChunks: nextCompletedChunks,
              partialSavedCount: nextTransferred,
            });
            if (dc.readyState === 'open') {
              dc.send(
                JSON.stringify({
                  type: 'ack',
                  sessionId: session.sessionId,
                  chunkIndex: frame.chunkIndex,
                  savedCount: frame.messages.length,
                  insertedCount: res.insertedCount,
                } satisfies WireFrame)
              );
            }
          });
          return;
        }

        if (frame.type === 'done') {
          handle.writeChain = handle.writeChain.then(() => {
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
            window.setTimeout(() => this.cleanupRtcHandle(session.sessionId), 1500);
          });
          return;
        }

        if (frame.type === 'error') {
          this.cleanupRtcHandle(session.sessionId);
          this.updateSession(session.sessionId, {
            status: 'failed',
            errorMessage: frame.message || '对方终止了同步',
          });
        }
      };
    };

    return handle;
  }

  private async handleRtcOffer(roomId: string, payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    const session = this.sessions.get(sessionId);
    if (!handle || !session || handle.aborted) return;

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
        targetUserId: session.peerUserId,
        fromUserId: this.selfProfile.userId,
        sdp: handle.pc.localDescription,
      });
    } catch {
      this.cleanupRtcHandle(sessionId);
      this.updateSession(sessionId, {
        status: 'failed',
        errorMessage: 'WebRTC 握手失败，已保留已写分片，建议改用「导入 JSON 备份文件」',
      });
    }
  }

  private async handleRtcAnswer(payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    if (!handle || handle.aborted) return;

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
        errorMessage: 'WebRTC 应答握手失败，建议改用「导出 JSON 备份文件」',
      });
    }
  }

  private async handleRtcIce(payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    const handle = this.rtcHandles.get(sessionId);
    if (!handle || handle.aborted || !payload.candidate) return;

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
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'cancelled',
      errorMessage:
        session.partialSavedCount > 0
          ? `已取消，此前接收的 ${session.partialSavedCount} 条分片仍保留在本地存储`
          : '传输已取消',
    });
    if (this.selfProfile?.userId) {
      await this.sendBroadcast(session.roomId, 'transfer-cancel', {
        sessionId,
        targetUserId: session.peerUserId,
      }).catch(() => {});
    }
  }

  private handleRemoteCancel(payload: Record<string, unknown> | undefined) {
    if (!payload || !this.selfProfile?.userId) return;
    if (String(payload.targetUserId || '') !== this.selfProfile.userId) return;
    const sessionId = String(payload.sessionId || '');
    const cur = this.sessions.get(sessionId);
    if (!cur) return;
    this.cleanupRtcHandle(sessionId);
    this.updateSession(sessionId, {
      status: 'cancelled',
      errorMessage:
        cur.partialSavedCount > 0
          ? `对方已取消传输，此前已写入的 ${cur.partialSavedCount} 条消息已安全保留`
          : '对方已取消本次同步',
    });
  }
}

export const p2pHistorySync = new P2PHistorySyncService();
