// client/src/services/chatArchiveDb.ts
// 万物阁群聊本地持久历史归档存储（基于 IndexedDB，兼容 Web / PWA / Capacitor APK / Tauri EXE）

import { DEFAULT_AVATAR_URL } from '../constants/assets';
import type { Message } from './api';

export const CLOUD_RETENTION_DAYS = 30;
export const CLOUD_RETENTION_MS = CLOUD_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const P2P_CHUNK_SIZE = 300;

const DB_NAME = 'omnige_chat_archive_v1';
const DB_VERSION = 1;
const STORE_MESSAGES = 'messages';
const ASSIST_PREF_KEY = 'omnige_p2p_history_assist';

export interface P2PWireMessage {
  id: string;
  content: string;
  senderName: string;
  senderAvatar?: string;
  personaId?: string;
  userId?: string;
  speakMode?: 'character' | 'self';
  createdAt: string;
  emojiUrl?: string;
  audioUrl?: string;
  audioDuration?: number;
  mediaUrls?: string[];
  isAction?: boolean;
  isPat?: boolean;
  isEmoji?: boolean;
  isAudio?: boolean;
  isRecalled?: boolean;
  senderCategory?: string;
  senderRoleMode?: string;
  senderAiOrigin?: string | null;
  senderInstanceNumber?: number | null;
  senderSameNameNumber?: number | null;
}

export interface ArchivedChatMessage extends P2PWireMessage {
  archiveKey: string; // `${roomId}::${id}` — IndexedDB 主键天然保证同群按消息 ID 严格去重
  roomId: string;
  createdAtMs: number;
  source?: 'cloud' | 'p2p' | 'import';
}

export interface RoomArchiveStats {
  roomId: string;
  count: number;
  earliestAt: string | null;
  latestAt: string | null;
}

export interface RoomArchiveBackupFile {
  format: 'omnige-room-archive-v1';
  exportedAt: string;
  roomId: string;
  roomName: string;
  exportedBy?: string;
  messageCount: number;
  earliestAt: string | null;
  latestAt: string | null;
  messages: P2PWireMessage[];
}

export interface ImportArchiveResult {
  totalParsed: number;
  insertedCount: number;
  skippedDuplicates: number;
  totalAfter: number;
  earliestAt: string | null;
  latestAt: string | null;
  sourceRoomId?: string;
  sourceRoomName?: string;
  needsRoomConfirm?: boolean;
}

const memoryFallbackStore = new Map<string, ArchivedChatMessage>();
let dbOpenPromise: Promise<IDBDatabase | null> | null = null;

function isValidPersistedId(id: string): boolean {
  if (!id) return false;
  // 跳过尚未落库的临时乐观消息 ID，避免与真实云端/对端消息重复
  if (id.startsWith('temp_')) return false;
  return true;
}

function extractMediaUrls(input: {
  content?: string;
  emojiUrl?: string;
  audioUrl?: string;
  mediaUrls?: string[];
}): string[] {
  const urls = new Set<string>();
  if (Array.isArray(input.mediaUrls)) {
    for (const u of input.mediaUrls) {
      if (typeof u === 'string' && u.trim()) urls.add(u.trim());
    }
  }
  if (input.emojiUrl && input.emojiUrl.trim()) {
    urls.add(input.emojiUrl.trim());
  }
  if (input.audioUrl && input.audioUrl.trim()) {
    urls.add(input.audioUrl.trim());
  }
  const text = String(input.content || '');
  const matches = text.match(/https?:\/\/[^\s"'<>)\]]+/gi);
  if (matches) {
    for (const m of matches.slice(0, 8)) {
      urls.add(m);
    }
  }
  return Array.from(urls);
}

function parseTimestampMs(iso: string | undefined): number {
  if (!iso) return Date.now();
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function normalizeToWireMessage(
  raw: Message | P2PWireMessage | ArchivedChatMessage
): P2PWireMessage | null {
  if ('_id' in raw) {
    const id = String(raw._id || '');
    if (!isValidPersistedId(id)) return null;
    const pObj = raw.personaId && typeof raw.personaId === 'object' ? raw.personaId : null;
    const senderName = String(pObj?.displayName || pObj?.name || '旅人');
    const createdAt = String(raw.createdAt || new Date().toISOString());
    const mediaUrls = extractMediaUrls({
      content: raw.content,
      emojiUrl: raw.emojiUrl,
      audioUrl: raw.audioUrl,
    });
    return {
      id,
      content: String(raw.content || ''),
      senderName,
      senderAvatar: pObj?.avatar || undefined,
      personaId: pObj?._id || undefined,
      userId: raw.userId?._id || undefined,
      speakMode: raw.speakMode === 'self' ? 'self' : 'character',
      createdAt,
      emojiUrl: raw.emojiUrl || undefined,
      audioUrl: raw.audioUrl || undefined,
      audioDuration: raw.audioDuration,
      mediaUrls: mediaUrls.length > 0 ? mediaUrls : undefined,
      isAction: Boolean(raw.isAction) || undefined,
      isPat: Boolean(raw.isPat) || undefined,
      isEmoji: Boolean(raw.isEmoji) || undefined,
      isAudio: Boolean(raw.isAudio) || undefined,
      isRecalled: Boolean(raw.isRecalled) || undefined,
      senderCategory: pObj?.category || undefined,
      senderRoleMode: pObj?.roleMode || undefined,
      senderAiOrigin: pObj?.aiOrigin ?? null,
      senderInstanceNumber: pObj?.instanceNumber ?? null,
      senderSameNameNumber: pObj?.sameNameNumber ?? null,
    };
  }

  const id = String(raw.id || '');
  if (!isValidPersistedId(id)) return null;
  const createdAt = String(raw.createdAt || new Date().toISOString());
  const mediaUrls = extractMediaUrls({
    content: raw.content,
    emojiUrl: raw.emojiUrl,
    audioUrl: raw.audioUrl,
    mediaUrls: raw.mediaUrls,
  });
  return {
    id,
    content: String(raw.content || ''),
    senderName: String(raw.senderName || '旅人'),
    senderAvatar: raw.senderAvatar || undefined,
    personaId: raw.personaId || undefined,
    userId: raw.userId || undefined,
    speakMode: raw.speakMode === 'self' ? 'self' : 'character',
    createdAt,
    emojiUrl: raw.emojiUrl || undefined,
    audioUrl: raw.audioUrl || undefined,
    audioDuration: raw.audioDuration,
    mediaUrls: mediaUrls.length > 0 ? mediaUrls : undefined,
    isAction: Boolean(raw.isAction) || undefined,
    isPat: Boolean(raw.isPat) || undefined,
    isEmoji: Boolean(raw.isEmoji) || undefined,
    isAudio: Boolean(raw.isAudio) || undefined,
    isRecalled: Boolean(raw.isRecalled) || undefined,
    senderCategory: raw.senderCategory || undefined,
    senderRoleMode: raw.senderRoleMode || undefined,
    senderAiOrigin: raw.senderAiOrigin ?? null,
    senderInstanceNumber: raw.senderInstanceNumber ?? null,
    senderSameNameNumber: raw.senderSameNameNumber ?? null,
  };
}

export function archivedToChatMessage(item: ArchivedChatMessage): Message {
  return {
    _id: item.id,
    content: item.content,
    isAction: Boolean(item.isAction),
    isPat: Boolean(item.isPat),
    isAudio: Boolean(item.isAudio),
    audioUrl: item.audioUrl,
    audioDuration: item.audioDuration,
    isEmoji: Boolean(item.isEmoji),
    emojiUrl: item.emojiUrl,
    speakMode: item.speakMode || 'character',
    createdAt: item.createdAt,
    roomId: item.roomId,
    personaId: {
      _id: item.personaId || `archived-${item.senderName}`,
      name: item.senderName || '旅人',
      displayName: item.senderName || '旅人',
      avatar: item.senderAvatar || DEFAULT_AVATAR_URL,
      category: (item.senderCategory as 'public' | 'original' | 'ai') || 'public',
      roleMode: (item.senderRoleMode as 'normal' | 'oc') || undefined,
      aiOrigin: (item.senderAiOrigin as 'public' | 'original') || undefined,
      instanceNumber: item.senderInstanceNumber ?? undefined,
      sameNameNumber: item.senderSameNameNumber ?? undefined,
    },
    userId: {
      _id: item.userId || '',
    },
    isRecalled: Boolean(item.isRecalled),
  };
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          const store = db.createObjectStore(STORE_MESSAGES, { keyPath: 'archiveKey' });
          store.createIndex('by_room', 'roomId', { unique: false });
          store.createIndex('by_room_time', ['roomId', 'createdAtMs'], { unique: false });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbOpenPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbOpenPromise = null;
        resolve(null);
      };
    } catch {
      dbOpenPromise = null;
      resolve(null);
    }
  });

  return dbOpenPromise;
}

export function getAllowHistoryAssist(): boolean {
  try {
    const val = localStorage.getItem(ASSIST_PREF_KEY);
    if (val === null) return true;
    return val !== '0' && val !== 'false';
  } catch {
    return true;
  }
}

export function setAllowHistoryAssist(enabled: boolean): void {
  try {
    localStorage.setItem(ASSIST_PREF_KEY, enabled ? '1' : '0');
    window.dispatchEvent(
      new CustomEvent('omnige:p2p-assist-pref-changed', { detail: { enabled } })
    );
  } catch {
    // ignore storage restriction
  }
}

export function emitArchiveUpdated(roomId: string, stats?: RoomArchiveStats): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('omnige:archive-updated', { detail: { roomId, stats } })
  );
}

class ChatArchiveDbService {
  async upsertMessages(
    roomId: string,
    items: Array<Message | P2PWireMessage | ArchivedChatMessage>,
    source: 'cloud' | 'p2p' | 'import' = 'cloud',
    options?: { silent?: boolean }
  ): Promise<{ insertedCount: number; updatedCount: number; totalCount: number }> {
    if (!roomId || !Array.isArray(items) || items.length === 0) {
      const stats = await this.getRoomArchiveStats(roomId);
      return { insertedCount: 0, updatedCount: 0, totalCount: stats.count };
    }

    const dedupMap = new Map<string, ArchivedChatMessage>();
    for (const raw of items) {
      const wire = normalizeToWireMessage(raw);
      if (!wire) continue;
      const createdAtMs = parseTimestampMs(wire.createdAt);
      const archiveKey = `${roomId}::${wire.id}`;
      dedupMap.set(archiveKey, {
        ...wire,
        archiveKey,
        roomId,
        createdAtMs,
        source,
      });
    }

    const entries = Array.from(dedupMap.values());
    if (entries.length === 0) {
      const stats = await this.getRoomArchiveStats(roomId);
      return { insertedCount: 0, updatedCount: 0, totalCount: stats.count };
    }

    const db = await openDatabase();
    if (!db) {
      let insertedCount = 0;
      let updatedCount = 0;
      for (const entry of entries) {
        if (memoryFallbackStore.has(entry.archiveKey)) {
          updatedCount += 1;
        } else {
          insertedCount += 1;
        }
        memoryFallbackStore.set(entry.archiveKey, entry);
      }
      const stats = await this.getRoomArchiveStats(roomId);
      if (!options?.silent && insertedCount > 0) {
        emitArchiveUpdated(roomId, stats);
      }
      return { insertedCount, updatedCount, totalCount: stats.count };
    }

    const result = await new Promise<{ insertedCount: number; updatedCount: number }>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_MESSAGES, 'readwrite');
        const store = tx.objectStore(STORE_MESSAGES);
        let insertedCount = 0;
        let updatedCount = 0;

        for (const entry of entries) {
          const checkReq = store.getKey(entry.archiveKey);
          checkReq.onsuccess = () => {
            const existed = checkReq.result !== undefined;
            if (existed) {
              updatedCount += 1;
            } else {
              insertedCount += 1;
            }
            store.put(entry);
          };
        }

        tx.oncomplete = () => resolve({ insertedCount, updatedCount });
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 写入失败'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 事务中断'));
      }
    );

    const stats = await this.getRoomArchiveStats(roomId);
    if (!options?.silent && result.insertedCount > 0) {
      emitArchiveUpdated(roomId, stats);
    }
    return { ...result, totalCount: stats.count };
  }

  async getRoomArchiveStats(roomId: string): Promise<RoomArchiveStats> {
    if (!roomId) {
      return { roomId: '', count: 0, earliestAt: null, latestAt: null };
    }

    const db = await openDatabase();
    if (!db) {
      const roomItems = Array.from(memoryFallbackStore.values())
        .filter((m) => m.roomId === roomId)
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      return {
        roomId,
        count: roomItems.length,
        earliestAt: roomItems[0]?.createdAt || null,
        latestAt: roomItems[roomItems.length - 1]?.createdAt || null,
      };
    }

    return new Promise<RoomArchiveStats>((resolve) => {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const store = tx.objectStore(STORE_MESSAGES);
      const roomIndex = store.index('by_room');
      const timeIndex = store.index('by_room_time');
      const keyRange = IDBKeyRange.bound([roomId, 0], [roomId, Number.MAX_SAFE_INTEGER]);

      let count = 0;
      let earliestAt: string | null = null;
      let latestAt: string | null = null;

      const countReq = roomIndex.count(IDBKeyRange.only(roomId));
      countReq.onsuccess = () => {
        count = countReq.result || 0;
      };

      const firstCursor = timeIndex.openCursor(keyRange, 'next');
      firstCursor.onsuccess = () => {
        const cursor = firstCursor.result;
        if (cursor) {
          earliestAt = (cursor.value as ArchivedChatMessage).createdAt;
        }
      };

      const lastCursor = timeIndex.openCursor(keyRange, 'prev');
      lastCursor.onsuccess = () => {
        const cursor = lastCursor.result;
        if (cursor) {
          latestAt = (cursor.value as ArchivedChatMessage).createdAt;
        }
      };

      tx.oncomplete = () => resolve({ roomId, count, earliestAt, latestAt });
      tx.onerror = () => resolve({ roomId, count: 0, earliestAt: null, latestAt: null });
    });
  }

  async getMessagesRange(
    roomId: string,
    opts?: {
      beforeIso?: string;
      startIso?: string;
      endIso?: string;
      limit?: number;
    }
  ): Promise<ArchivedChatMessage[]> {
    if (!roomId) return [];
    const startMs = opts?.startIso ? parseTimestampMs(opts.startIso) : 0;
    const endMs = opts?.beforeIso
      ? Math.max(0, parseTimestampMs(opts.beforeIso) - 1)
      : opts?.endIso
      ? parseTimestampMs(opts.endIso)
      : Number.MAX_SAFE_INTEGER;
    const limit = opts?.limit && opts.limit > 0 ? opts.limit : Number.MAX_SAFE_INTEGER;
    const reverseForBefore = Boolean(opts?.beforeIso && opts?.limit);

    const db = await openDatabase();
    if (!db) {
      const filtered = Array.from(memoryFallbackStore.values())
        .filter((m) => m.roomId === roomId && m.createdAtMs >= startMs && m.createdAtMs <= endMs)
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      if (reverseForBefore) {
        return filtered.slice(-limit);
      }
      return filtered.slice(0, limit);
    }

    return new Promise<ArchivedChatMessage[]>((resolve) => {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const index = tx.objectStore(STORE_MESSAGES).index('by_room_time');
      const range = IDBKeyRange.bound([roomId, startMs], [roomId, endMs]);
      const items: ArchivedChatMessage[] = [];
      const direction: IDBCursorDirection = reverseForBefore ? 'prev' : 'next';

      const req = index.openCursor(range, direction);
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        items.push(cursor.value as ArchivedChatMessage);
        if (items.length < limit) {
          cursor.continue();
        }
      };

      tx.oncomplete = () => {
        if (reverseForBefore) {
          items.reverse();
        }
        resolve(items);
      };
      tx.onerror = () => resolve([]);
    });
  }

  async getAllRoomMessages(roomId: string): Promise<ArchivedChatMessage[]> {
    return this.getMessagesRange(roomId);
  }

  async buildRoomBackupPayload(
    roomId: string,
    roomName: string,
    exportedBy?: string
  ): Promise<RoomArchiveBackupFile> {
    const all = await this.getAllRoomMessages(roomId);
    const wireList: P2PWireMessage[] = all.map((m) => ({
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
    return {
      format: 'omnige-room-archive-v1',
      exportedAt: new Date().toISOString(),
      roomId,
      roomName,
      exportedBy,
      messageCount: wireList.length,
      earliestAt: wireList[0]?.createdAt || null,
      latestAt: wireList[wireList.length - 1]?.createdAt || null,
      messages: wireList,
    };
  }

  async exportRoomArchiveJson(
    roomId: string,
    roomName: string,
    exportedBy?: string
  ): Promise<{ messageCount: number; fileName: string }> {
    const payload = await this.buildRoomBackupPayload(roomId, roomName, exportedBy);
    const safeName = (roomName || 'group').replace(/[\\/:*?"<>|]/g, '_').slice(0, 32);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = `omnige-chat-${safeName}-${dateStamp}.json`;
    const jsonString = JSON.stringify(payload, null, 2);

    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 1000);

    return { messageCount: payload.messageCount, fileName };
  }

  async importRoomArchiveJson(
    targetRoomId: string,
    rawJsonText: string,
    options?: { allowDifferentRoom?: boolean }
  ): Promise<ImportArchiveResult> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJsonText);
    } catch {
      throw new Error('JSON 文件格式无效，无法解析备份内容');
    }

    let sourceRoomId: string | undefined;
    let sourceRoomName: string | undefined;
    let rawMessages: unknown[] = [];

    if (Array.isArray(parsed)) {
      rawMessages = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      'messages' in parsed &&
      Array.isArray((parsed as { messages?: unknown }).messages)
    ) {
      const obj = parsed as { roomId?: unknown; roomName?: unknown; messages: unknown[] };
      sourceRoomId = obj.roomId ? String(obj.roomId) : undefined;
      sourceRoomName = obj.roomName ? String(obj.roomName) : undefined;
      rawMessages = obj.messages;
    } else {
      throw new Error('备份文件缺少 messages 数组，请确认文件为万物阁聊天备份');
    }

    if (
      sourceRoomId &&
      sourceRoomId !== targetRoomId &&
      !options?.allowDifferentRoom
    ) {
      return {
        totalParsed: rawMessages.length,
        insertedCount: 0,
        skippedDuplicates: 0,
        totalAfter: (await this.getRoomArchiveStats(targetRoomId)).count,
        earliestAt: null,
        latestAt: null,
        sourceRoomId,
        sourceRoomName,
        needsRoomConfirm: true,
      };
    }

    const validWireList: P2PWireMessage[] = [];
    for (const item of rawMessages) {
      if (!item || typeof item !== 'object') continue;
      const wire = normalizeToWireMessage(item as P2PWireMessage | Message);
      if (wire) validWireList.push(wire);
    }

    if (validWireList.length === 0) {
      throw new Error('备份文件中未找到有效聊天消息');
    }

    const { insertedCount, updatedCount, totalCount } = await this.upsertMessages(
      targetRoomId,
      validWireList,
      'import'
    );
    const stats = await this.getRoomArchiveStats(targetRoomId);
    return {
      totalParsed: validWireList.length,
      insertedCount,
      skippedDuplicates: updatedCount,
      totalAfter: totalCount,
      earliestAt: stats.earliestAt,
      latestAt: stats.latestAt,
      sourceRoomId,
      sourceRoomName,
    };
  }
}

export const chatArchiveDb = new ChatArchiveDbService();
