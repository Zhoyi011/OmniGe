// client/src/services/mediaCacheService.ts
// OmniGe 本地强化图片与压缩结果持久化缓存服务（IndexedDB 优先 + 内存 LRU 降级）
// 职责：加速历史/Base64/合规远端图片加载与本地压缩去重；严格受限于实时权限、群聊策略开关与四态审核状态

import type { MediaModerationStatus } from './moderationService';
import {
  estimateDataUrlBinaryBytes,
  isAllowedRasterMime,
  isSafeRasterDataUrl,
  normalizeRasterMime,
} from '../utils/imageCompressionHelpers';
import {
  buildCompressedCacheKey,
  buildMediaCacheKey,
  canServeCachedMedia,
  canStoreMediaCacheEntry,
  MEDIA_CACHE_MAX_ENTRIES,
  MEDIA_CACHE_MAX_ENTRY_BYTES,
  MEDIA_CACHE_MAX_TOTAL_BYTES,
  MEDIA_CACHE_TTL_MS,
  selectLruEvictionKeys,
  shouldDebounceTouch,
  type CompressedCacheEntry,
  type EvictionCandidate,
  type MediaCacheAccessContext,
  type MediaDisplayCacheEntry,
} from '../utils/mediaCacheLogic';

const DB_NAME = 'omnige_media_cache_v1';
const DB_VERSION = 1;
const STORE_COMPRESSED = 'compressed';
const STORE_MEDIA = 'media';

export interface MediaCacheStats {
  entryCount: number;
  compressedCount: number;
  mediaCount: number;
  totalBytes: number;
  storageEngine: 'indexeddb' | 'memory';
}

const memoryCompressedStore = new Map<string, CompressedCacheEntry>();
const memoryMediaStore = new Map<string, MediaDisplayCacheEntry>();
const listeners = new Set<() => void>();
const inflightRemoteFetches = new Map<string, Promise<string | null>>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
let lastEngine: 'indexeddb' | 'memory' = 'memory';

function notifyListeners(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omnige:media-cache-updated'));
  }
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

function openMediaCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
    lastEngine = 'memory';
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_COMPRESSED)) {
          const cmp = db.createObjectStore(STORE_COMPRESSED, { keyPath: 'cacheKey' });
          cmp.createIndex('by_last_accessed', 'lastAccessedAt', { unique: false });
          cmp.createIndex('by_expires_at', 'expiresAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          const med = db.createObjectStore(STORE_MEDIA, { keyPath: 'cacheKey' });
          med.createIndex('by_last_accessed', 'lastAccessedAt', { unique: false });
          med.createIndex('by_expires_at', 'expiresAt', { unique: false });
          med.createIndex('by_room_id', 'roomId', { unique: false });
          med.createIndex('by_target_id', 'targetId', { unique: false });
          med.createIndex('by_user_id', 'userId', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        lastEngine = 'indexeddb';
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        lastEngine = 'memory';
        resolve(null);
      };
    } catch {
      dbPromise = null;
      lastEngine = 'memory';
      resolve(null);
    }
  });

  return dbPromise;
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbPut<T>(db: IDBDatabase, storeName: string, value: T): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbDeleteKeys(db: IDBDatabase, storeName: string, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const k of keys) {
        store.delete(k);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function scanStoreMetadata(
  db: IDBDatabase,
  storeName: string
): Promise<EvictionCandidate[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const list: EvictionCandidate[] = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const val = cursor.value as Partial<CompressedCacheEntry | MediaDisplayCacheEntry>;
        if (val?.cacheKey) {
          list.push({
            cacheKey: String(val.cacheKey),
            byteSize: Number(val.byteSize || 0),
            lastAccessedAt: Number(val.lastAccessedAt || val.createdAt || 0),
            expiresAt: Number(val.expiresAt || 0),
          });
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve(list);
      tx.onerror = () => resolve(list);
    } catch {
      resolve([]);
    }
  });
}

function evictMemoryStore(
  store: Map<string, { cacheKey: string; byteSize: number; lastAccessedAt: number; expiresAt: number }>,
  incomingBytes: number,
  maxBytes: number,
  maxEntries: number
): void {
  const candidates = Array.from(store.values()).map((item) => ({
    cacheKey: item.cacheKey,
    byteSize: item.byteSize,
    lastAccessedAt: item.lastAccessedAt,
    expiresAt: item.expiresAt,
  }));
  const keys = selectLruEvictionKeys(candidates, incomingBytes, Date.now(), {
    maxBytes,
    maxEntries,
  });
  for (const k of keys) {
    store.delete(k);
  }
}

async function evictDbStoreIfNeeded(
  db: IDBDatabase,
  storeName: string,
  incomingBytes: number,
  maxBytes: number,
  maxEntries: number
): Promise<void> {
  const candidates = await scanStoreMetadata(db, storeName);
  const toDelete = selectLruEvictionKeys(candidates, incomingBytes, Date.now(), {
    maxBytes,
    maxEntries,
  });
  if (toDelete.length > 0) {
    await idbDeleteKeys(db, storeName, toDelete);
  }
}

async function blobToRasterDataUrl(blob: Blob): Promise<string | null> {
  if (!isAllowedRasterMime(blob.type) || blob.size <= 0 || blob.size > MEDIA_CACHE_MAX_ENTRY_BYTES) {
    return null;
  }
  if (typeof FileReader !== 'undefined') {
    const raw = await new Promise<string | null>((resolve) => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      } catch {
        resolve(null);
      }
    });
    return isSafeRasterDataUrl(raw, MEDIA_CACHE_MAX_ENTRY_BYTES * 2) ? raw : null;
  }
  return null;
}

class MediaCacheService {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  async getCompressed(fingerprint: string): Promise<CompressedCacheEntry | null> {
    if (!fingerprint) return null;
    const cacheKey = buildCompressedCacheKey(fingerprint);
    const now = Date.now();
    const db = await openMediaCacheDb();

    if (!db) {
      const hit = memoryCompressedStore.get(cacheKey);
      if (!hit) return null;
      if (hit.expiresAt <= now) {
        memoryCompressedStore.delete(cacheKey);
        return null;
      }
      if (!shouldDebounceTouch(hit.lastAccessedAt, now)) {
        hit.lastAccessedAt = now;
      }
      return hit;
    }

    const hit = await idbGet<CompressedCacheEntry>(db, STORE_COMPRESSED, cacheKey);
    if (!hit) return null;
    if (
      hit.expiresAt <= now ||
      !isSafeRasterDataUrl(hit.storageDataUrl, MEDIA_CACHE_MAX_ENTRY_BYTES * 2)
    ) {
      await idbDeleteKeys(db, STORE_COMPRESSED, [cacheKey]);
      return null;
    }
    if (!shouldDebounceTouch(hit.lastAccessedAt, now)) {
      void idbPut(db, STORE_COMPRESSED, { ...hit, lastAccessedAt: now });
    }
    return hit;
  }

  async setCompressed(input: {
    fingerprint: string;
    precheckDataUrl: string;
    storageDataUrl: string;
    mimeType: string;
    byteSize: number;
    width: number;
    height: number;
  }): Promise<void> {
    if (
      !input.fingerprint ||
      !isAllowedRasterMime(input.mimeType) ||
      !isSafeRasterDataUrl(input.precheckDataUrl, MEDIA_CACHE_MAX_ENTRY_BYTES * 3) ||
      !isSafeRasterDataUrl(input.storageDataUrl, MEDIA_CACHE_MAX_ENTRY_BYTES * 2) ||
      input.byteSize <= 0 ||
      input.byteSize > MEDIA_CACHE_MAX_ENTRY_BYTES
    ) {
      return;
    }

    const now = Date.now();
    const entry: CompressedCacheEntry = {
      cacheKey: buildCompressedCacheKey(input.fingerprint),
      fingerprint: input.fingerprint,
      precheckDataUrl: input.precheckDataUrl,
      storageDataUrl: input.storageDataUrl,
      mimeType: normalizeRasterMime(input.mimeType),
      byteSize: input.byteSize,
      width: input.width,
      height: input.height,
      createdAt: now,
      lastAccessedAt: now,
      expiresAt: now + MEDIA_CACHE_TTL_MS,
    };

    const db = await openMediaCacheDb();
    if (!db) {
      evictMemoryStore(
        memoryCompressedStore,
        entry.byteSize,
        Math.floor(MEDIA_CACHE_MAX_TOTAL_BYTES * 0.4),
        Math.floor(MEDIA_CACHE_MAX_ENTRIES * 0.4)
      );
      memoryCompressedStore.set(entry.cacheKey, entry);
      notifyListeners();
      return;
    }

    await evictDbStoreIfNeeded(
      db,
      STORE_COMPRESSED,
      entry.byteSize,
      Math.floor(MEDIA_CACHE_MAX_TOTAL_BYTES * 0.4),
      Math.floor(MEDIA_CACHE_MAX_ENTRIES * 0.4)
    );
    await idbPut(db, STORE_COMPRESSED, entry);
    notifyListeners();
  }

  async getMedia(
    params: { sourceKey: string; roomId?: string; targetId?: string },
    accessCtx: MediaCacheAccessContext = {}
  ): Promise<string | null> {
    if (!params.sourceKey) return null;
    const cacheKey = buildMediaCacheKey(params);
    const now = Date.now();
    const db = await openMediaCacheDb();

    if (!db) {
      const hit = memoryMediaStore.get(cacheKey);
      if (!hit) return null;
      const decision = canServeCachedMedia(hit, { ...accessCtx, now });
      if (!decision.allowed) {
        if (decision.shouldEvict) memoryMediaStore.delete(cacheKey);
        return null;
      }
      if (!shouldDebounceTouch(hit.lastAccessedAt, now)) {
        hit.lastAccessedAt = now;
      }
      return hit.dataUrl;
    }

    const hit = await idbGet<MediaDisplayCacheEntry>(db, STORE_MEDIA, cacheKey);
    if (!hit) return null;
    const decision = canServeCachedMedia(hit, { ...accessCtx, now });
    if (!decision.allowed) {
      if (decision.shouldEvict) {
        await idbDeleteKeys(db, STORE_MEDIA, [cacheKey]);
      }
      return null;
    }
    if (!shouldDebounceTouch(hit.lastAccessedAt, now)) {
      void idbPut(db, STORE_MEDIA, { ...hit, lastAccessedAt: now });
    }
    return hit.dataUrl;
  }

  async setMedia(input: {
    sourceKey: string;
    dataUrl: string;
    mimeType: string;
    byteSize?: number;
    moderationStatus: MediaModerationStatus;
    roomId?: string;
    targetId?: string;
    userId?: string;
    isHighSensitive?: boolean;
    isPrivateOrPersonal?: boolean;
    isRecalled?: boolean;
    isDeleted?: boolean;
  }): Promise<void> {
    const byteSize = input.byteSize ?? estimateDataUrlBinaryBytes(input.dataUrl);
    if (
      !canStoreMediaCacheEntry({
        mimeType: input.mimeType,
        dataUrl: input.dataUrl,
        byteSize,
        moderationStatus: input.moderationStatus,
        isHighSensitive: input.isHighSensitive,
        isRecalled: input.isRecalled,
        isDeleted: input.isDeleted,
      })
    ) {
      return;
    }

    const now = Date.now();
    const entry: MediaDisplayCacheEntry = {
      cacheKey: buildMediaCacheKey({
        sourceKey: input.sourceKey,
        roomId: input.roomId,
        targetId: input.targetId,
      }),
      sourceUrl: input.sourceKey,
      dataUrl: input.dataUrl,
      mimeType: normalizeRasterMime(input.mimeType),
      byteSize,
      moderationStatus: input.moderationStatus,
      roomId: input.roomId,
      targetId: input.targetId,
      userId: input.userId,
      isHighSensitive: Boolean(input.isHighSensitive),
      isPrivateOrPersonal: Boolean(input.isPrivateOrPersonal),
      isRecalled: false,
      isDeleted: false,
      createdAt: now,
      lastAccessedAt: now,
      expiresAt: now + MEDIA_CACHE_TTL_MS,
    };

    const db = await openMediaCacheDb();
    if (!db) {
      evictMemoryStore(
        memoryMediaStore,
        entry.byteSize,
        Math.floor(MEDIA_CACHE_MAX_TOTAL_BYTES * 0.6),
        Math.floor(MEDIA_CACHE_MAX_ENTRIES * 0.6)
      );
      memoryMediaStore.set(entry.cacheKey, entry);
      notifyListeners();
      return;
    }

    await evictDbStoreIfNeeded(
      db,
      STORE_MEDIA,
      entry.byteSize,
      Math.floor(MEDIA_CACHE_MAX_TOTAL_BYTES * 0.6),
      Math.floor(MEDIA_CACHE_MAX_ENTRIES * 0.6)
    );
    await idbPut(db, STORE_MEDIA, entry);
    notifyListeners();
  }

  /**
   * 仅针对已验证安全且许可查看的远端 HTTP(S) 图片执行按需单条读取与缓存；
   * 严禁绕过 moderationStatus / roomAllowsSensitive / isRecalled / isDeleted 权威状态。
   */
  async resolveCachedMediaSrc(params: {
    src: string;
    roomId?: string;
    targetId?: string;
    userId?: string;
    status: MediaModerationStatus;
    allowHighSensitive?: boolean;
    isPrivateOrPersonal?: boolean;
    isRecalled?: boolean;
    isDeleted?: boolean;
  }): Promise<string | null> {
    const cleanSrc = params.src.trim();
    if (!cleanSrc) return null;

    if (params.isRecalled || params.isDeleted || params.status === 'pending') {
      return null;
    }
    if (params.status === 'blocked' && !params.allowHighSensitive) {
      if (params.targetId) {
        void this.invalidateByTarget(params.targetId);
      }
      return null;
    }

    // 1. Base64 原图优先写入/刷新访问，并严格验证合法性
    if (cleanSrc.startsWith('data:')) {
      if (!isSafeRasterDataUrl(cleanSrc, MEDIA_CACHE_MAX_ENTRY_BYTES * 2)) {
        return null;
      }
      const mimeMatch = cleanSrc.match(/^data:(image\/[a-z0-9+.-]+);base64,/i);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/webp';
      if (params.targetId) {
        void this.setMedia({
          sourceKey: cleanSrc,
          dataUrl: cleanSrc,
          mimeType,
          moderationStatus: params.status,
          roomId: params.roomId,
          targetId: params.targetId,
          userId: params.userId,
          isHighSensitive: params.status === 'blocked' && Boolean(params.allowHighSensitive),
          isPrivateOrPersonal: params.isPrivateOrPersonal,
        });
      }
      return cleanSrc;
    }

    // 2. 远端 HTTPS 安全图查缓存（命中直接返回 DataURL，避免重复网络拉取）
    const cached = await this.getMedia(
      { sourceKey: cleanSrc, roomId: params.roomId, targetId: params.targetId },
      {
        currentUserId: params.userId,
        roomAllowsSensitive: params.allowHighSensitive,
        liveStatus: params.status,
        liveIsRecalled: params.isRecalled,
        liveIsDeleted: params.isDeleted,
      }
    );
    if (cached) {
      return cached;
    }

    if (typeof fetch !== 'function' || !cleanSrc.startsWith('https://')) {
      return null;
    }

    const inflightKey = buildMediaCacheKey({
      sourceKey: cleanSrc,
      roomId: params.roomId,
      targetId: params.targetId,
    });
    const existing = inflightRemoteFetches.get(inflightKey);
    if (existing) return existing;

    const job = (async (): Promise<string | null> => {
      try {
        const resp = await fetch(cleanSrc, { mode: 'cors', credentials: 'omit' });
        if (!resp.ok) return null;
        const contentLen = Number(resp.headers.get('content-length') || 0);
        if (contentLen > MEDIA_CACHE_MAX_ENTRY_BYTES) {
          return null;
        }
        const blob = await resp.blob();
        const dataUrl = await blobToRasterDataUrl(blob);
        if (!dataUrl) return null;
        await this.setMedia({
          sourceKey: cleanSrc,
          dataUrl,
          mimeType: blob.type || 'image/webp',
          byteSize: blob.size,
          moderationStatus: params.status,
          roomId: params.roomId,
          targetId: params.targetId,
          userId: params.userId,
          isHighSensitive: params.status === 'blocked' && Boolean(params.allowHighSensitive),
          isPrivateOrPersonal: params.isPrivateOrPersonal,
        });
        return dataUrl;
      } catch {
        return null;
      } finally {
        inflightRemoteFetches.delete(inflightKey);
      }
    })();

    inflightRemoteFetches.set(inflightKey, job);
    return job;
  }

  async invalidateByTarget(targetId: string): Promise<void> {
    if (!targetId) return;
    for (const [k, v] of memoryMediaStore.entries()) {
      if (v.targetId === targetId) memoryMediaStore.delete(k);
    }
    const db = await openMediaCacheDb();
    if (!db) {
      notifyListeners();
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_MEDIA, 'readwrite');
        const index = tx.objectStore(STORE_MEDIA).index('by_target_id');
        const req = index.openCursor(IDBKeyRange.only(targetId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    notifyListeners();
  }

  async invalidateByRoom(
    roomId: string,
    opts?: { onlyRestricted?: boolean }
  ): Promise<void> {
    if (!roomId) return;
    const onlyRestricted = Boolean(opts?.onlyRestricted);
    for (const [k, v] of memoryMediaStore.entries()) {
      if (v.roomId !== roomId) continue;
      if (!onlyRestricted || v.isHighSensitive || v.moderationStatus === 'blocked') {
        memoryMediaStore.delete(k);
      }
    }
    const db = await openMediaCacheDb();
    if (!db) {
      notifyListeners();
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_MEDIA, 'readwrite');
        const index = tx.objectStore(STORE_MEDIA).index('by_room_id');
        const req = index.openCursor(IDBKeyRange.only(roomId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          const val = cursor.value as Partial<MediaDisplayCacheEntry>;
          if (!onlyRestricted || val.isHighSensitive || val.moderationStatus === 'blocked') {
            cursor.delete();
          }
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    notifyListeners();
  }

  async clearSensitiveOrUserCache(userId?: string | null): Promise<void> {
    for (const [k, v] of memoryMediaStore.entries()) {
      if (
        v.isPrivateOrPersonal ||
        v.isHighSensitive ||
        v.moderationStatus === 'blocked' ||
        v.moderationStatus === 'warning' ||
        (userId && v.userId === userId)
      ) {
        memoryMediaStore.delete(k);
      }
    }
    const db = await openMediaCacheDb();
    if (!db) {
      notifyListeners();
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_MEDIA, 'readwrite');
        const store = tx.objectStore(STORE_MEDIA);
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          const val = cursor.value as Partial<MediaDisplayCacheEntry>;
          if (
            val.isPrivateOrPersonal ||
            val.isHighSensitive ||
            val.moderationStatus === 'blocked' ||
            val.moderationStatus === 'warning' ||
            (userId && val.userId === userId)
          ) {
            cursor.delete();
          }
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    notifyListeners();
  }

  async clearAll(): Promise<void> {
    memoryCompressedStore.clear();
    memoryMediaStore.clear();
    const db = await openMediaCacheDb();
    if (!db) {
      notifyListeners();
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction([STORE_COMPRESSED, STORE_MEDIA], 'readwrite');
        tx.objectStore(STORE_COMPRESSED).clear();
        tx.objectStore(STORE_MEDIA).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    notifyListeners();
  }

  async getStats(): Promise<MediaCacheStats> {
    const db = await openMediaCacheDb();
    if (!db) {
      const cmp = Array.from(memoryCompressedStore.values());
      const med = Array.from(memoryMediaStore.values());
      const totalBytes =
        cmp.reduce((s, e) => s + e.byteSize, 0) + med.reduce((s, e) => s + e.byteSize, 0);
      return {
        entryCount: cmp.length + med.length,
        compressedCount: cmp.length,
        mediaCount: med.length,
        totalBytes,
        storageEngine: lastEngine,
      };
    }

    const [cmpList, medList] = await Promise.all([
      scanStoreMetadata(db, STORE_COMPRESSED),
      scanStoreMetadata(db, STORE_MEDIA),
    ]);
    const totalBytes =
      cmpList.reduce((s, e) => s + e.byteSize, 0) +
      medList.reduce((s, e) => s + e.byteSize, 0);
    return {
      entryCount: cmpList.length + medList.length,
      compressedCount: cmpList.length,
      mediaCount: medList.length,
      totalBytes,
      storageEngine: 'indexeddb',
    };
  }
}

export const mediaCacheService = new MediaCacheService();
