// client/src/services/lyricsCacheService.ts
// 万物阁音乐歌词持久化缓存与跨设备共享存储服务
// 查询顺序：内存热缓存 -> 本地 IndexedDB -> Supabase 共享云端存储（均未命中才触发 AI 查找）

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { cleanTrackMetadataFallback } from './musicAiService';
import {
  cleanArtistDisplayName,
  doesLyricsRecordMatchTrack,
  extractMatchSignals,
  normalizeSimplifiedMetaToken,
  rankMusicCandidatesForResolution,
  toSimplifiedMusicText,
} from '../utils/musicSearchHelpers';
import type { MusicItem, MusicPlatform } from './musicApi';

export interface TrackIdentityInput {
  id?: string;
  videoUrl?: string;
  platform?: string;
  title?: string;
  artist?: string;
  channelName?: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  cleanTitle?: string;
  durationSeconds?: number;
}

export interface TrackIdentity {
  trackKey: string;
  metaKey: string | null;
  candidateMetaKeys: string[];
  canonicalUrl: string;
  normalizedTitle: string;
  normalizedArtist: string;
  platform: string;
}

export type LyricsRecordSource = 'ai' | 'ai+lrclib' | 'lrclib' | 'manual';

export interface StoredLyricsRecord {
  trackKey: string;
  metaKey?: string | null;
  canonicalUrl?: string;
  platform: string;
  title: string;
  artist: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  syncedLyrics?: string;
  plainLyrics?: string;
  matchedTrackName?: string;
  matchedArtistName?: string;
  source: LyricsRecordSource;
  usedAi: boolean;
  durationSeconds?: number;
  updatedAt: number;
  storageOrigin?: 'indexeddb' | 'cloud';
}

export interface LyricsCacheLookupResult {
  hit: boolean;
  storageOrigin?: 'indexeddb' | 'cloud';
  record: StoredLyricsRecord | null;
  identity: TrackIdentity;
}

const DB_NAME = 'omnige_music_lyrics_v1';
const DB_VERSION = 1;
const STORE_NAME = 'lyrics';
export const LYRICS_UPDATED_EVENT = 'omnige:lyrics-updated';

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'si',
  't',
  'time_continue',
  'feature',
  'app',
  'from',
  'share_source',
  'share_medium',
  'share_plat',
  'share_session_id',
  'share_tag',
  'share_times',
  'share_id',
  'buvid',
  'vd_source',
  'spm_id_from',
  'from_spmid',
  'plat_id',
  'mid',
  'up_id',
  'userid',
  'fbclid',
  'gclid',
  'ref',
  's',
  'is_story_h5',
  'unique_k',
  'seid',
  'u_code',
]);

const GENERIC_TITLES = new Set([
  '未命名曲目',
  '音频曲目',
  '分享曲目',
  'bilibili分享曲目',
  'youtube分享曲目',
  'spotify分享曲目',
  'soundcloud分享曲目',
  '网易云音乐分享曲目',
  'qq音乐分享曲目',
  'applemusic分享曲目',
]);

const memoryByTrackKey = new Map<string, StoredLyricsRecord>();
const memoryByMetaKey = new Map<string, StoredLyricsRecord>();
let dbOpenPromise: Promise<IDBDatabase | null> | null = null;
let primaryCloudTableUnavailable = false;
let primaryCloudRpcUnavailable = false;
let legacyCloudTableUnavailable = false;
let legacyCloudRpcUnavailable = false;

export function extractYouTubeId(input: string): string | null {
  if (!input) return null;
  const match = input.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/i
  );
  if (!match?.[1]) return null;
  return match[1].split(/[?&#/]/)[0] || null;
}

export function extractBilibiliId(input: string): string | null {
  if (!input) return null;
  const match = input.match(/BV[0-9A-Za-z]{6,}/);
  return match ? match[0] : null;
}

function extractNeteaseSongId(input: string): string | null {
  if (!input) return null;
  const match = input.match(/music\.163\.com\/(?:#\/)?(?:song|program)(?:\?[^#]*&|\?)(?:id=)(\d+)/i);
  if (match?.[1]) return match[1];
  const alt = input.match(/[?&#]id=(\d+)/i);
  if (/163\.com/i.test(input) && alt?.[1]) return alt[1];
  return null;
}

function extractQqMusicId(input: string): string | null {
  if (!input) return null;
  const match = input.match(
    /y\.qq\.com\/.*?(?:songDetail\/|songmid=|mid=|song\/)([A-Za-z0-9]+)/i
  );
  return match?.[1] || null;
}

function extractSpotifyIdentity(input: string): string | null {
  if (!input) return null;
  const match = input.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode)\/([A-Za-z0-9]+)/i
  );
  if (!match) return null;
  return `${match[1].toLowerCase()}:${match[2]}`;
}

function extractAppleMusicId(input: string): string | null {
  if (!input) return null;
  if (!/music\.apple\.com/i.test(input)) return null;
  try {
    const u = new URL(input);
    const trackParam = u.searchParams.get('i');
    if (trackParam && /^\d+$/.test(trackParam)) {
      return `track:${trackParam}`;
    }
    const cleanPath = u.pathname.replace(/\/+$/, '').toLowerCase();
    return cleanPath ? `path:${cleanPath}` : null;
  } catch {
    return null;
  }
}

export function cleanTrackUrl(rawUrl?: string, platform?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  if (platform === 'youtube' || /youtu\.be|youtube\.com/i.test(trimmed)) {
    const ytId = extractYouTubeId(trimmed);
    if (ytId) return `https://www.youtube.com/watch?v=${ytId}`;
  }
  if (platform === 'bilibili' || /bilibili\.com/i.test(trimmed)) {
    const bvid = extractBilibiliId(trimmed);
    if (bvid) return `https://www.bilibili.com/video/${bvid}`;
  }
  if (platform === 'netease' || /music\.163\.com/i.test(trimmed)) {
    const neId = extractNeteaseSongId(trimmed);
    if (neId) return `https://music.163.com/song?id=${neId}`;
  }

  try {
    const u = new URL(trimmed);
    const nextParams = new URLSearchParams();
    const sortedKeys = Array.from(u.searchParams.keys()).sort();
    for (const key of sortedKeys) {
      const lowerKey = key.toLowerCase();
      if (TRACKING_QUERY_PARAMS.has(lowerKey) || lowerKey.startsWith('utm_')) {
        continue;
      }
      const vals = u.searchParams.getAll(key);
      for (const val of vals) {
        if (val !== '') nextParams.append(key, val);
      }
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.replace(/\/+$/, '') || '';
    const queryStr = nextParams.toString();
    return `${u.protocol.toLowerCase()}//${host}${pathname}${queryStr ? `?${queryStr}` : ''}`;
  } catch {
    return trimmed;
  }
}

export function normalizeMetaToken(text?: string): string {
  return normalizeSimplifiedMetaToken(text);
}

export function buildCanonicalTrackIdentity(input: TrackIdentityInput): TrackIdentity {
  const platform = (input.platform || 'external').toLowerCase().trim() || 'external';
  const rawUrl = (input.videoUrl || '').trim();
  const canonicalUrl = cleanTrackUrl(rawUrl, platform);

  const cleanedMeta = cleanTrackMetadataFallback({
    title: input.title,
    artist: input.artist,
    channelName: input.channelName,
    mode: 'lyrics',
  });
  const normalizedTitle =
    (input.normalizedTitle || input.cleanTitle || cleanedMeta.standardTitle || input.title || '').trim();
  const normalizedArtist = (input.normalizedArtist || cleanedMeta.originalArtist || '').trim();

  const titleToken = normalizeMetaToken(normalizedTitle);
  const artistToken = normalizeMetaToken(normalizedArtist);

  const isGenericTitle =
    !titleToken ||
    GENERIC_TITLES.has(titleToken) ||
    /^youtube视频/.test(titleToken) ||
    /^bilibili视频/.test(titleToken);

  const signals = extractMatchSignals({
    ...input,
    normalizedTitle,
    normalizedArtist,
  });

  // 仅当歌名有效且非通用占位符、且歌手也明确时，生成跨链接复用的标准化 metaKey（统一简繁）
  const primaryMetaKey =
    !isGenericTitle && titleToken.length >= 2 && artistToken.length >= 1
      ? `meta:${titleToken}::${artistToken}`.slice(0, 320)
      : signals.metaKeys[0] || null;

  const candidateMetaKeys = Array.from(
    new Set([
      ...(primaryMetaKey ? [primaryMetaKey] : []),
      ...signals.metaKeys,
    ])
  );

  let trackKey = '';

  if (platform === 'youtube' || /youtu\.be|youtube\.com/i.test(rawUrl)) {
    const ytId = extractYouTubeId(rawUrl) || (input.id && !/^https?:/i.test(input.id) ? input.id : '');
    if (ytId) trackKey = `yt:${ytId}`;
  } else if (platform === 'bilibili' || /bilibili\.com/i.test(rawUrl)) {
    const bvid = extractBilibiliId(rawUrl) || (input.id && /^BV/i.test(input.id) ? input.id : '');
    if (bvid) trackKey = `bili:${bvid}`;
  } else if (platform === 'netease' || /music\.163\.com/i.test(rawUrl)) {
    const neId = extractNeteaseSongId(rawUrl) || (input.id && /^\d+$/.test(input.id) ? input.id : '');
    if (neId) trackKey = `netease:${neId}`;
  } else if (platform === 'qqmusic' || /y\.qq\.com/i.test(rawUrl)) {
    const qqId = extractQqMusicId(rawUrl) || (input.id && !/^https?:/i.test(input.id) ? input.id : '');
    if (qqId) trackKey = `qqmusic:${qqId}`;
  } else if (platform === 'spotify' || /open\.spotify\.com/i.test(rawUrl)) {
    const spId = extractSpotifyIdentity(rawUrl) || (input.id && !/^https?:/i.test(input.id) ? input.id : '');
    if (spId) trackKey = `spotify:${spId}`;
  } else if (/music\.apple\.com/i.test(rawUrl)) {
    const appleId = extractAppleMusicId(rawUrl);
    if (appleId) trackKey = `apple:${appleId}`;
  }

  if (!trackKey && canonicalUrl) {
    trackKey = `url:${canonicalUrl.slice(0, 290)}`;
  }

  if (!trackKey && input.id && input.id.trim()) {
    const cleanId = cleanTrackUrl(input.id.trim(), platform) || input.id.trim();
    trackKey = `${platform}:${cleanId.slice(0, 260)}`;
  }

  if (!trackKey) {
    trackKey = primaryMetaKey || `meta:${titleToken || 'unknown'}::${artistToken || 'unknown'}`;
  }

  return {
    trackKey: trackKey.slice(0, 320),
    metaKey: primaryMetaKey ? primaryMetaKey.slice(0, 320) : null,
    candidateMetaKeys,
    canonicalUrl,
    normalizedTitle,
    normalizedArtist,
    platform,
  };
}

function openLyricsDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'trackKey' });
          store.createIndex('by_meta_key', 'metaKey', { unique: false });
          store.createIndex('by_updated_at', 'updatedAt', { unique: false });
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

function hasRecordContent(record: StoredLyricsRecord | null | undefined): record is StoredLyricsRecord {
  if (!record) return false;
  return Boolean(
    (record.syncedLyrics && record.syncedLyrics.trim()) ||
      (record.plainLyrics && record.plainLyrics.trim())
  );
}

function cacheInMemory(record: StoredLyricsRecord) {
  memoryByTrackKey.set(record.trackKey, record);
  if (record.metaKey) {
    memoryByMetaKey.set(record.metaKey, record);
  }
}

export function emitLyricsUpdated(record: StoredLyricsRecord): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(LYRICS_UPDATED_EVENT, {
      detail: {
        trackKey: record.trackKey,
        metaKey: record.metaKey || null,
        record,
      },
    })
  );
}

export function subscribeLyricsUpdates(
  listener: (detail: { trackKey: string; metaKey: string | null; record: StoredLyricsRecord }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{
      trackKey: string;
      metaKey: string | null;
      record: StoredLyricsRecord;
    }>;
    if (custom.detail?.record) {
      listener(custom.detail);
    }
  };
  window.addEventListener(LYRICS_UPDATED_EVENT, handler);
  return () => window.removeEventListener(LYRICS_UPDATED_EVENT, handler);
}

function getLookupTrackKeys(trackKey: string): string[] {
  const keys = [trackKey];
  if (trackKey.startsWith('yt:')) {
    keys.push(`youtube:${trackKey.slice(3)}`);
  } else if (trackKey.startsWith('bili:')) {
    keys.push(`bilibili:${trackKey.slice(5)}`);
  }
  return keys;
}

async function readAllLocalLyricsRecords(): Promise<StoredLyricsRecord[]> {
  const byKey = new Map<string, StoredLyricsRecord>();
  for (const record of memoryByTrackKey.values()) {
    if (hasRecordContent(record)) {
      byKey.set(record.trackKey, { ...record, storageOrigin: record.storageOrigin || 'indexeddb' });
    }
  }
  const db = await openLyricsDatabase();
  if (db) {
    try {
      const rows = await new Promise<StoredLyricsRecord[]>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as StoredLyricsRecord[] | undefined) || []);
        req.onerror = () => resolve([]);
      });
      for (const row of rows) {
        if (hasRecordContent(row)) {
          const hydrated: StoredLyricsRecord = { ...row, storageOrigin: row.storageOrigin || 'indexeddb' };
          byKey.set(hydrated.trackKey, hydrated);
          cacheInMemory(hydrated);
        }
      }
    } catch {
      // ignore readAll error
    }
  }
  return Array.from(byKey.values());
}

export async function getLocalLyrics(
  identity: TrackIdentity,
  rawInput?: TrackIdentityInput
): Promise<StoredLyricsRecord | null> {
  const candidateKeys = getLookupTrackKeys(identity.trackKey);
  for (const key of candidateKeys) {
    const memTrack = memoryByTrackKey.get(key);
    if (hasRecordContent(memTrack)) {
      return { ...memTrack, storageOrigin: memTrack.storageOrigin || 'indexeddb' };
    }
  }

  const metaCandidates =
    identity.candidateMetaKeys.length > 0
      ? identity.candidateMetaKeys
      : identity.metaKey
      ? [identity.metaKey]
      : [];

  for (const mk of metaCandidates) {
    const memMeta = memoryByMetaKey.get(mk);
    if (hasRecordContent(memMeta)) {
      return { ...memMeta, storageOrigin: memMeta.storageOrigin || 'indexeddb' };
    }
  }

  const db = await openLyricsDatabase();
  if (db) {
    try {
      for (const key of candidateKeys) {
        const byTrack = await new Promise<StoredLyricsRecord | null>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(key);
          req.onsuccess = () => resolve((req.result as StoredLyricsRecord | undefined) || null);
          req.onerror = () => resolve(null);
        });

        if (hasRecordContent(byTrack)) {
          const hydrated: StoredLyricsRecord = { ...byTrack, storageOrigin: 'indexeddb' };
          cacheInMemory(hydrated);
          return hydrated;
        }
      }

      for (const mk of metaCandidates) {
        const byMeta = await new Promise<StoredLyricsRecord | null>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const idx = store.index('by_meta_key');
          const req = idx.getAll(IDBKeyRange.only(mk));
          req.onsuccess = () => {
            const rows = (req.result as StoredLyricsRecord[] | undefined) || [];
            if (rows.length === 0) {
              resolve(null);
              return;
            }
            rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            resolve(rows[0] || null);
          };
          req.onerror = () => resolve(null);
        });

        if (hasRecordContent(byMeta)) {
          const hydrated: StoredLyricsRecord = { ...byMeta, storageOrigin: 'indexeddb' };
          memoryByTrackKey.set(identity.trackKey, hydrated);
          memoryByMetaKey.set(mk, hydrated);
          return hydrated;
        }
      }
    } catch {
      // fall through to fuzzy local match
    }
  }

  // 兜底：当标题繁简/副标题括号/频道名导致 metaKey 不完全一致时，基于本地记录做结构化曲目匹配
  const queryShape = rawInput || {
    title: identity.normalizedTitle,
    artist: identity.normalizedArtist,
    normalizedTitle: identity.normalizedTitle,
    normalizedArtist: identity.normalizedArtist,
    platform: identity.platform,
    metaKey: identity.metaKey,
  };
  if (queryShape.title || identity.normalizedTitle) {
    const allLocal = await readAllLocalLyricsRecords();
    const matched = allLocal
      .filter((rec) => doesLyricsRecordMatchTrack(queryShape, rec))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (matched[0]) {
      return matched[0];
    }
  }

  return null;
}

export async function saveLocalLyrics(
  record: StoredLyricsRecord,
  options?: { silent?: boolean }
): Promise<void> {
  if (!hasRecordContent(record)) return;

  const cleanRecord: StoredLyricsRecord = {
    ...record,
    updatedAt: record.updatedAt || Date.now(),
    storageOrigin: record.storageOrigin || 'indexeddb',
  };

  cacheInMemory(cleanRecord);

  const db = await openLyricsDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(cleanRecord);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  if (!options?.silent) {
    emitLyricsUpdated(cleanRecord);
  }
}

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: string; status?: number; message?: string };
  const code = String(candidate.code || '');
  const msg = String(candidate.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

function isMissingFunctionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: string; status?: number; message?: string };
  const code = String(candidate.code || '');
  const msg = String(candidate.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

function mapCloudRowToStoredRecord(row: Record<string, unknown>): StoredLyricsRecord | null {
  const trackKey = typeof row.track_key === 'string' ? row.track_key : '';
  let syncedLyrics = typeof row.synced_lyrics === 'string' ? row.synced_lyrics : undefined;
  let plainLyrics = typeof row.plain_lyrics === 'string' ? row.plain_lyrics : undefined;
  const rawLyricsText = typeof row.lyrics_text === 'string' ? row.lyrics_text : undefined;

  if (!syncedLyrics?.trim() && !plainLyrics?.trim() && rawLyricsText?.trim()) {
    if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(rawLyricsText)) {
      syncedLyrics = rawLyricsText;
    } else {
      plainLyrics = rawLyricsText;
    }
  }

  if (!trackKey || (!syncedLyrics?.trim() && !plainLyrics?.trim())) {
    return null;
  }

  const rawSource = String(row.source || 'ai');
  const source: LyricsRecordSource =
    rawSource === 'ai+lrclib' || rawSource === 'lrclib' || rawSource === 'manual'
      ? rawSource
      : 'ai';

  const updatedAtMs =
    typeof row.updated_at === 'string' ? Date.parse(row.updated_at) || Date.now() : Date.now();

  return {
    trackKey,
    metaKey: typeof row.meta_key === 'string' ? row.meta_key : null,
    canonicalUrl: typeof row.canonical_url === 'string' ? row.canonical_url : undefined,
    platform: typeof row.platform === 'string' ? row.platform : 'external',
    title: typeof row.title === 'string' ? row.title : '',
    artist: typeof row.artist === 'string' ? row.artist : '',
    normalizedTitle: typeof row.normalized_title === 'string' ? row.normalized_title : undefined,
    normalizedArtist: typeof row.normalized_artist === 'string' ? row.normalized_artist : undefined,
    syncedLyrics,
    plainLyrics,
    matchedTrackName: typeof row.matched_track_name === 'string' ? row.matched_track_name : undefined,
    matchedArtistName:
      typeof row.matched_artist_name === 'string' ? row.matched_artist_name : undefined,
    source,
    usedAi: typeof row.used_ai === 'boolean' ? row.used_ai : true,
    durationSeconds:
      typeof row.duration_seconds === 'number' ? row.duration_seconds : undefined,
    updatedAt: updatedAtMs,
    storageOrigin: 'cloud',
  };
}

const SHARED_MUSIC_LYRICS_SELECT_COLS =
  'track_key,meta_key,canonical_url,platform,title,artist,normalized_title,normalized_artist,synced_lyrics,plain_lyrics,matched_track_name,matched_artist_name,source,used_ai,duration_seconds,updated_at';
const SHARED_LYRICS_SELECT_COLS = `${SHARED_MUSIC_LYRICS_SELECT_COLS},lyrics_text`;

function getLyricsSelectCols(table: 'shared_lyrics' | 'shared_music_lyrics'): string {
  return table === 'shared_lyrics' ? SHARED_LYRICS_SELECT_COLS : SHARED_MUSIC_LYRICS_SELECT_COLS;
}

async function queryCloudLyricsTable(
  table: 'shared_lyrics' | 'shared_music_lyrics',
  rpcName: 'rpc_get_shared_lyrics' | 'rpc_get_shared_music_lyrics',
  identity: TrackIdentity,
  flags: { tableUnavailable: boolean; rpcUnavailable: boolean },
  setFlags: (next: { tableUnavailable?: boolean; rpcUnavailable?: boolean }) => void
): Promise<StoredLyricsRecord | null> {
  if (flags.tableUnavailable) return null;

  const lookupKeys = getLookupTrackKeys(identity.trackKey);

  if (!flags.rpcUnavailable) {
    for (const key of lookupKeys) {
      const { data, error } = await supabase.rpc(rpcName, {
        p_track_key: key,
        p_meta_key: key === identity.trackKey ? identity.metaKey : null,
      });

      if (!error) {
        const rows = Array.isArray(data) ? data : data ? [data] : [];
        if (rows.length > 0 && rows[0] && typeof rows[0] === 'object') {
          return mapCloudRowToStoredRecord(rows[0] as Record<string, unknown>);
        }
        continue;
      }

      if (isMissingFunctionError(error)) {
        setFlags({ rpcUnavailable: true });
        break;
      } else if (isMissingRelationError(error)) {
        setFlags({ tableUnavailable: true });
        return null;
      }
    }
  }

  for (const key of lookupKeys) {
    const byTrackRes = await supabase
      .from(table)
      .select(getLyricsSelectCols(table))
      .eq('track_key', key)
      .maybeSingle();

    if (byTrackRes.error) {
      if (isMissingRelationError(byTrackRes.error)) {
        setFlags({ tableUnavailable: true });
        return null;
      }
      continue;
    }

    if (byTrackRes.data) {
      return mapCloudRowToStoredRecord(byTrackRes.data as unknown as Record<string, unknown>);
    }
  }

  const metaCandidates =
    identity.candidateMetaKeys.length > 0
      ? identity.candidateMetaKeys
      : identity.metaKey
      ? [identity.metaKey]
      : [];

  if (metaCandidates.length > 0) {
    const byMetaRes = await supabase
      .from(table)
      .select(getLyricsSelectCols(table))
      .in('meta_key', metaCandidates)
      .order('updated_at', { ascending: false })
      .limit(5);

    if (!byMetaRes.error && Array.isArray(byMetaRes.data) && byMetaRes.data.length > 0) {
      for (const row of byMetaRes.data as unknown as Array<Record<string, unknown>>) {
        const mapped = mapCloudRowToStoredRecord(row);
        if (mapped) return mapped;
      }
    }
  }

  // 兜底：当历史记录 meta_key 为繁体或因频道名污染未精准对齐时，按核心歌名候选拉取少数行并做精确校验
  const queryTitle = identity.normalizedTitle.trim();
  if (queryTitle.length >= 2) {
    const simpTitle = toSimplifiedMusicText(queryTitle);
    const titleQueries = Array.from(new Set([queryTitle, simpTitle])).slice(0, 2);
    for (const tq of titleQueries) {
      const sanitizedPattern = tq.replace(/[%_\\]/g, '').trim();
      if (sanitizedPattern.length < 2) continue;
      const byTitleRes = await supabase
        .from(table)
        .select(getLyricsSelectCols(table))
        .or(
          `normalized_title.ilike.%${sanitizedPattern}%,title.ilike.%${sanitizedPattern}%,matched_track_name.ilike.%${sanitizedPattern}%`
        )
        .order('updated_at', { ascending: false })
        .limit(8);

      if (!byTitleRes.error && Array.isArray(byTitleRes.data)) {
        for (const row of byTitleRes.data as unknown as Array<Record<string, unknown>>) {
          const mapped = mapCloudRowToStoredRecord(row);
          if (
            mapped &&
            doesLyricsRecordMatchTrack(
              {
                title: identity.normalizedTitle,
                artist: identity.normalizedArtist,
                normalizedTitle: identity.normalizedTitle,
                normalizedArtist: identity.normalizedArtist,
              },
              mapped
            )
          ) {
            return mapped;
          }
        }
      }
    }
  }

  return null;
}

export async function getCloudLyrics(
  identity: TrackIdentity
): Promise<StoredLyricsRecord | null> {
  if (!isSupabaseConfigured) return null;

  try {
    const primaryHit = await queryCloudLyricsTable(
      'shared_lyrics',
      'rpc_get_shared_lyrics',
      identity,
      {
        tableUnavailable: primaryCloudTableUnavailable,
        rpcUnavailable: primaryCloudRpcUnavailable,
      },
      (next) => {
        if (next.tableUnavailable !== undefined) primaryCloudTableUnavailable = next.tableUnavailable;
        if (next.rpcUnavailable !== undefined) primaryCloudRpcUnavailable = next.rpcUnavailable;
      }
    );
    if (primaryHit) return primaryHit;

    // 兼容仅存在历史 shared_music_lyrics 表的环境
    const legacyHit = await queryCloudLyricsTable(
      'shared_music_lyrics',
      'rpc_get_shared_music_lyrics',
      identity,
      {
        tableUnavailable: legacyCloudTableUnavailable,
        rpcUnavailable: legacyCloudRpcUnavailable,
      },
      (next) => {
        if (next.tableUnavailable !== undefined) legacyCloudTableUnavailable = next.tableUnavailable;
        if (next.rpcUnavailable !== undefined) legacyCloudRpcUnavailable = next.rpcUnavailable;
      }
    );
    if (legacyHit) return legacyHit;
  } catch {
    // 共享存储查询失败时静默降级至本地缓存/AI 查找
  }

  return null;
}

async function upsertCloudLyricsTable(
  table: 'shared_lyrics' | 'shared_music_lyrics',
  rpcName: 'rpc_upsert_shared_lyrics' | 'rpc_upsert_shared_music_lyrics',
  record: StoredLyricsRecord,
  flags: { tableUnavailable: boolean; rpcUnavailable: boolean },
  setFlags: (next: { tableUnavailable?: boolean; rpcUnavailable?: boolean }) => void
): Promise<boolean> {
  if (flags.tableUnavailable) return false;

  const durInt =
    typeof record.durationSeconds === 'number' && Number.isFinite(record.durationSeconds)
      ? Math.round(record.durationSeconds)
      : null;

  if (!flags.rpcUnavailable) {
    const { data, error } = await supabase.rpc(rpcName, {
      p_track_key: record.trackKey,
      p_meta_key: record.metaKey || null,
      p_canonical_url: record.canonicalUrl || null,
      p_platform: record.platform,
      p_title: record.title,
      p_artist: record.artist,
      p_normalized_title: record.normalizedTitle || null,
      p_normalized_artist: record.normalizedArtist || null,
      p_synced_lyrics: record.syncedLyrics || null,
      p_plain_lyrics: record.plainLyrics || null,
      p_matched_track_name: record.matchedTrackName || null,
      p_matched_artist_name: record.matchedArtistName || null,
      p_source: record.source,
      p_used_ai: record.usedAi,
      p_duration_seconds: durInt,
    });

    if (!error && data) {
      return true;
    }
    if (error && isMissingFunctionError(error)) {
      setFlags({ rpcUnavailable: true });
    } else if (error && isMissingRelationError(error)) {
      setFlags({ tableUnavailable: true });
      return false;
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const basePayload: Record<string, unknown> = {
    track_key: record.trackKey,
    meta_key: record.metaKey || null,
    canonical_url: record.canonicalUrl || null,
    platform: record.platform,
    title: record.title,
    artist: record.artist,
    normalized_title: record.normalizedTitle || null,
    normalized_artist: record.normalizedArtist || null,
    synced_lyrics: record.syncedLyrics || null,
    plain_lyrics: record.plainLyrics || null,
    matched_track_name: record.matchedTrackName || null,
    matched_artist_name: record.matchedArtistName || null,
    source: record.source,
    used_ai: record.usedAi,
    duration_seconds: durInt,
    updated_by: user.id,
    updated_at: new Date().toISOString(),
  };

  if (table === 'shared_lyrics') {
    basePayload.lyrics_text = (record.syncedLyrics || record.plainLyrics || '').trim();
  }

  const { error } = await supabase.from(table).upsert(basePayload, { onConflict: 'track_key' });
  if (error) {
    if (isMissingRelationError(error)) {
      setFlags({ tableUnavailable: true });
    }
    return false;
  }

  return true;
}

export async function saveCloudLyrics(
  record: StoredLyricsRecord
): Promise<{ savedCloud: boolean }> {
  if (!isSupabaseConfigured || !hasRecordContent(record)) {
    return { savedCloud: false };
  }

  try {
    const savedPrimary = await upsertCloudLyricsTable(
      'shared_lyrics',
      'rpc_upsert_shared_lyrics',
      record,
      {
        tableUnavailable: primaryCloudTableUnavailable,
        rpcUnavailable: primaryCloudRpcUnavailable,
      },
      (next) => {
        if (next.tableUnavailable !== undefined) primaryCloudTableUnavailable = next.tableUnavailable;
        if (next.rpcUnavailable !== undefined) primaryCloudRpcUnavailable = next.rpcUnavailable;
      }
    );
    if (savedPrimary) {
      return { savedCloud: true };
    }

    const savedLegacy = await upsertCloudLyricsTable(
      'shared_music_lyrics',
      'rpc_upsert_shared_music_lyrics',
      record,
      {
        tableUnavailable: legacyCloudTableUnavailable,
        rpcUnavailable: legacyCloudRpcUnavailable,
      },
      (next) => {
        if (next.tableUnavailable !== undefined) legacyCloudTableUnavailable = next.tableUnavailable;
        if (next.rpcUnavailable !== undefined) legacyCloudRpcUnavailable = next.rpcUnavailable;
      }
    );
    return { savedCloud: savedLegacy };
  } catch {
    return { savedCloud: false };
  }
}

/**
 * 严格按优先级检索歌词缓存：
 * 1. 本地持久化存储（IndexedDB）
 * 2. 共享云端存储（Supabase shared_music_lyrics），命中后回填至本地 IndexedDB
 */
export async function lookupCachedLyrics(
  input: TrackIdentityInput
): Promise<LyricsCacheLookupResult> {
  const identity = buildCanonicalTrackIdentity(input);

  const localHit = await getLocalLyrics(identity, input);
  if (localHit) {
    return {
      hit: true,
      storageOrigin: 'indexeddb',
      record: localHit,
      identity,
    };
  }

  const cloudHit = await getCloudLyrics(identity);
  if (cloudHit) {
    // 同步一份至当前身份的本地 IndexedDB，确保后续离线/刷新零延迟命中
    await saveLocalLyrics(
      {
        ...cloudHit,
        trackKey: identity.trackKey,
        metaKey: cloudHit.metaKey || identity.metaKey,
        canonicalUrl: cloudHit.canonicalUrl || identity.canonicalUrl,
        storageOrigin: 'cloud',
      },
      { silent: true }
    );
    return {
      hit: true,
      storageOrigin: 'cloud',
      record: cloudHit,
      identity,
    };
  }

  return {
    hit: false,
    record: null,
    identity,
  };
}

/**
 * 立即将歌词绑定到歌曲规范化标识并同时写入本地 IndexedDB 与共享云端存储
 */
export async function saveLyricsToStores(
  input: TrackIdentityInput,
  payload: {
    normalizedTitle?: string;
    normalizedArtist?: string;
    syncedLyrics?: string;
    plainLyrics?: string;
    matchedTrackName?: string;
    matchedArtistName?: string;
    source: LyricsRecordSource;
    usedAi: boolean;
  }
): Promise<{ record: StoredLyricsRecord; savedCloud: boolean }> {
  const identity = buildCanonicalTrackIdentity({
    ...input,
    title: payload.normalizedTitle || input.title,
    artist: payload.normalizedArtist || input.artist,
  });

  // 同时保留原始输入对应的主 trackKey（避免补充歌手后主键发生偏移）
  const primaryIdentity = buildCanonicalTrackIdentity(input);

  const record: StoredLyricsRecord = {
    trackKey: primaryIdentity.trackKey,
    metaKey: identity.metaKey || primaryIdentity.metaKey,
    canonicalUrl: primaryIdentity.canonicalUrl || identity.canonicalUrl,
    platform: primaryIdentity.platform,
    title: (input.title || payload.normalizedTitle || '').trim(),
    artist: (input.artist || payload.normalizedArtist || '').trim(),
    normalizedTitle: payload.normalizedTitle || primaryIdentity.normalizedTitle,
    normalizedArtist: payload.normalizedArtist || primaryIdentity.normalizedArtist,
    syncedLyrics: payload.syncedLyrics?.trim() || undefined,
    plainLyrics: payload.plainLyrics?.trim() || undefined,
    matchedTrackName: payload.matchedTrackName,
    matchedArtistName: payload.matchedArtistName,
    source: payload.source,
    usedAi: payload.usedAi,
    durationSeconds: input.durationSeconds,
    updatedAt: Date.now(),
    storageOrigin: 'indexeddb',
  };

  await saveLocalLyrics(record);
  const { savedCloud } = await saveCloudLyrics(record);

  const finalRecord: StoredLyricsRecord = {
    ...record,
    storageOrigin: savedCloud ? 'cloud' : 'indexeddb',
  };
  return { record: finalRecord, savedCloud };
}

export interface BatchLyricsCheckHit {
  hasSavedLyrics: boolean;
  storageOrigin?: 'indexeddb' | 'cloud';
}

interface CloudSummaryRow {
  trackKey: string;
  metaKey: string | null;
  title: string;
  artist: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  matchedTrackName?: string;
  matchedArtistName?: string;
}

function mapSummaryRow(row: Record<string, unknown>): CloudSummaryRow | null {
  const trackKey = typeof row.track_key === 'string' ? row.track_key : '';
  if (!trackKey) return null;
  return {
    trackKey,
    metaKey: typeof row.meta_key === 'string' ? row.meta_key : null,
    title: typeof row.title === 'string' ? row.title : '',
    artist: typeof row.artist === 'string' ? row.artist : '',
    normalizedTitle: typeof row.normalized_title === 'string' ? row.normalized_title : undefined,
    normalizedArtist: typeof row.normalized_artist === 'string' ? row.normalized_artist : undefined,
    matchedTrackName: typeof row.matched_track_name === 'string' ? row.matched_track_name : undefined,
    matchedArtistName: typeof row.matched_artist_name === 'string' ? row.matched_artist_name : undefined,
  };
}

async function batchQueryCloudTrackKeys(
  table: 'shared_lyrics' | 'shared_music_lyrics',
  trackKeys: string[],
  metaKeys: string[],
  titlePatterns: string[],
  tableUnavailable: boolean,
  markUnavailable: () => void
): Promise<{
  hitTrackKeys: Set<string>;
  hitMetaKeys: Set<string>;
  cloudRows: CloudSummaryRow[];
}> {
  const hitTrackKeys = new Set<string>();
  const hitMetaKeys = new Set<string>();
  const cloudRows: CloudSummaryRow[] = [];
  if (
    tableUnavailable ||
    (!trackKeys.length && !metaKeys.length && !titlePatterns.length)
  ) {
    return { hitTrackKeys, hitMetaKeys, cloudRows };
  }

  const summaryColumns =
    'track_key,meta_key,title,artist,normalized_title,normalized_artist,matched_track_name,matched_artist_name';

  const collectRows = (data: unknown) => {
    if (!Array.isArray(data)) return;
    for (const raw of data as Array<Record<string, unknown>>) {
      const mapped = mapSummaryRow(raw);
      if (!mapped) continue;
      hitTrackKeys.add(mapped.trackKey);
      if (mapped.metaKey) hitMetaKeys.add(mapped.metaKey);
      cloudRows.push(mapped);
    }
  };

  const queries: Promise<void>[] = [];
  if (trackKeys.length > 0) {
    queries.push(
      Promise.resolve(
        supabase.from(table).select(summaryColumns).in('track_key', trackKeys)
      ).then(({ data, error }) => {
        if (error) {
          if (isMissingRelationError(error)) markUnavailable();
          return;
        }
        collectRows(data);
      })
    );
  }

  if (metaKeys.length > 0) {
    queries.push(
      Promise.resolve(
        supabase.from(table).select(summaryColumns).in('meta_key', metaKeys)
      ).then(({ data, error }) => {
        if (error) {
          if (isMissingRelationError(error)) markUnavailable();
          return;
        }
        collectRows(data);
      })
    );
  }

  // 对核心歌名发起兜底检索：兼容历史繁体条目（如海嶼你 vs 海屿你）、副标题差异与搬运频道名覆盖艺人字段
  if (titlePatterns.length > 0) {
    const orClauses: string[] = [];
    for (const pat of titlePatterns.slice(0, 4)) {
      const cleanPat = pat.replace(/[%_\\,()]/g, '').trim();
      if (cleanPat.length < 2) continue;
      orClauses.push(`normalized_title.ilike.%${cleanPat}%`);
      orClauses.push(`title.ilike.%${cleanPat}%`);
      orClauses.push(`matched_track_name.ilike.%${cleanPat}%`);
    }
    if (orClauses.length > 0) {
      queries.push(
        Promise.resolve(
          supabase.from(table).select(summaryColumns).or(orClauses.join(',')).limit(40)
        ).then(({ data, error }) => {
          if (error) {
            if (isMissingRelationError(error)) markUnavailable();
            return;
          }
          collectRows(data);
        })
      );
    }
  }

  await Promise.allSettled(queries);
  return { hitTrackKeys, hitMetaKeys, cloudRows };
}

/**
 * 批量检查搜索结果是否已有已保存歌词（仅检查内存、本地 IndexedDB 与共享云端曲库，绝不触发 AI）：
 * 返回按输入数组索引对应的 Map<number, BatchLyricsCheckHit>。
 */
export async function batchCheckSavedLyrics(
  items: TrackIdentityInput[],
  timeoutMs = 2400
): Promise<Map<number, BatchLyricsCheckHit>> {
  const resultMap = new Map<number, BatchLyricsCheckHit>();
  if (!Array.isArray(items) || items.length === 0) return resultMap;

  const identities = items.map((item) => buildCanonicalTrackIdentity(item));
  const pendingCloudIndices: number[] = [];

  // 1. 先并发查内存 + 本地 IndexedDB（毫秒级，含繁简与核心歌名兜底）
  await Promise.all(
    identities.map(async (identity, idx) => {
      try {
        const local = await getLocalLyrics(identity, items[idx]);
        if (local) {
          resultMap.set(idx, {
            hasSavedLyrics: true,
            storageOrigin: local.storageOrigin || 'indexeddb',
          });
          return;
        }
      } catch {
        // ignore local check error
      }
      pendingCloudIndices.push(idx);
    })
  );

  // 2. 对本地未命中的候选曲目发起一次批量云端查表（带超时保护）
  if (pendingCloudIndices.length > 0 && isSupabaseConfigured) {
    const trackKeySet = new Set<string>();
    const metaKeySet = new Set<string>();
    const titlePatternSet = new Set<string>();

    for (const idx of pendingCloudIndices) {
      const ident = identities[idx];
      for (const k of getLookupTrackKeys(ident.trackKey)) {
        trackKeySet.add(k);
      }
      for (const mk of ident.candidateMetaKeys) {
        metaKeySet.add(mk);
      }
      const signals = extractMatchSignals(items[idx]);
      for (const tc of signals.titleCandidates) {
        const cleanTc = tc.trim();
        if (cleanTc.length >= 2) {
          titlePatternSet.add(cleanTc);
          const simpTc = toSimplifiedMusicText(cleanTc);
          if (simpTc.length >= 2) titlePatternSet.add(simpTc);
        }
      }
    }

    const trackKeys = Array.from(trackKeySet);
    const metaKeys = Array.from(metaKeySet).slice(0, 60);
    const titlePatterns = Array.from(titlePatternSet).slice(0, 6);

    const cloudTask = Promise.all([
      batchQueryCloudTrackKeys(
        'shared_lyrics',
        trackKeys,
        metaKeys,
        titlePatterns,
        primaryCloudTableUnavailable,
        () => {
          primaryCloudTableUnavailable = true;
        }
      ),
      batchQueryCloudTrackKeys(
        'shared_music_lyrics',
        trackKeys,
        metaKeys,
        titlePatterns,
        legacyCloudTableUnavailable,
        () => {
          legacyCloudTableUnavailable = true;
        }
      ),
    ]);

    try {
      const cloudRes = await Promise.race([
        cloudTask,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);

      if (cloudRes) {
        const combinedTrackKeys = new Set<string>([
          ...cloudRes[0].hitTrackKeys,
          ...cloudRes[1].hitTrackKeys,
        ]);
        const combinedMetaKeys = new Set<string>([
          ...cloudRes[0].hitMetaKeys,
          ...cloudRes[1].hitMetaKeys,
        ]);
        const combinedRows: CloudSummaryRow[] = [
          ...cloudRes[0].cloudRows,
          ...cloudRes[1].cloudRows,
        ];

        for (const idx of pendingCloudIndices) {
          const ident = identities[idx];
          const item = items[idx];
          const matchedByTrack = getLookupTrackKeys(ident.trackKey).some((k) =>
            combinedTrackKeys.has(k)
          );
          const matchedByMeta = ident.candidateMetaKeys.some((mk) =>
            combinedMetaKeys.has(mk)
          );
          const matchedByRecord =
            !matchedByTrack &&
            !matchedByMeta &&
            combinedRows.some((row) => doesLyricsRecordMatchTrack(item, row));

          if (matchedByTrack || matchedByMeta || matchedByRecord) {
            resultMap.set(idx, {
              hasSavedLyrics: true,
              storageOrigin: 'cloud',
            });
          }
        }
      }
    } catch {
      // ignore cloud lookup timeout/error
    }
  }

  return resultMap;
}

function buildPlayableMusicItemFromRecord(
  record: StoredLyricsRecord
): MusicItem | null {
  const rawTrackKey = (record.trackKey || '').trim();
  const canonicalUrl = (record.canonicalUrl || '').trim();
  const rawPlatform = (record.platform || 'external').toLowerCase();

  let id = '';
  let platform: MusicPlatform = 'external';
  let videoUrl = canonicalUrl;
  let coverUrl = '';

  const ytId =
    extractYouTubeId(canonicalUrl) ||
    (rawTrackKey.startsWith('yt:') ? rawTrackKey.slice(3) : null) ||
    (rawTrackKey.startsWith('youtube:') ? rawTrackKey.slice(8) : null);
  const biliId =
    extractBilibiliId(canonicalUrl) ||
    (rawTrackKey.startsWith('bili:') ? rawTrackKey.slice(5) : null) ||
    (rawTrackKey.startsWith('bilibili:') ? rawTrackKey.slice(9) : null);
  const neteaseId =
    extractNeteaseSongId(canonicalUrl) ||
    (rawTrackKey.startsWith('netease:') ? rawTrackKey.slice(8) : null);
  const spotifyId =
    extractSpotifyIdentity(canonicalUrl) ||
    (rawTrackKey.startsWith('spotify:') ? rawTrackKey.slice(8) : null);

  if (ytId) {
    id = ytId;
    platform = 'youtube';
    videoUrl = `https://www.youtube.com/watch?v=${ytId}`;
    coverUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
  } else if (biliId) {
    id = biliId;
    platform = 'bilibili';
    videoUrl = `https://www.bilibili.com/video/${biliId}`;
  } else if (neteaseId) {
    id = neteaseId;
    platform = 'netease';
    videoUrl = canonicalUrl || `https://music.163.com/song?id=${neteaseId}`;
  } else if (spotifyId) {
    id = spotifyId;
    platform = 'spotify';
    if (!videoUrl && spotifyId.includes(':')) {
      const [spType, spCode] = spotifyId.split(':');
      if (spType && spCode) {
        videoUrl = `https://open.spotify.com/${spType}/${spCode}`;
      }
    }
  } else if (canonicalUrl && /^https?:\/\//i.test(canonicalUrl)) {
    id = canonicalUrl;
    platform =
      rawPlatform === 'audio' || /\.(mp3|m4a|wav|ogg|flac|aac)(\?.*)?$/i.test(canonicalUrl)
        ? 'audio'
        : rawPlatform === 'soundcloud'
        ? 'soundcloud'
        : rawPlatform === 'qqmusic'
        ? 'qqmusic'
        : 'external';
  } else if (rawTrackKey.startsWith('url:http')) {
    videoUrl = rawTrackKey.slice(4);
    id = videoUrl;
    platform = /\.(mp3|m4a|wav|ogg|flac|aac)(\?.*)?$/i.test(videoUrl) ? 'audio' : 'external';
  }

  if (!id || !videoUrl || !/^https?:\/\//i.test(videoUrl)) {
    return null;
  }

  const displayTitle =
    (record.title || record.matchedTrackName || record.normalizedTitle || '').trim() || id;
  const displayArtist =
    cleanArtistDisplayName(
      record.matchedArtistName || record.normalizedArtist || record.artist
    ) ||
    record.artist ||
    '未知歌手';

  let duration: string | undefined;
  if (typeof record.durationSeconds === 'number' && record.durationSeconds > 0) {
    const mins = Math.floor(record.durationSeconds / 60);
    const secs = Math.floor(record.durationSeconds % 60);
    duration = `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  return {
    id,
    title: displayTitle,
    artist: displayArtist,
    channelName: record.artist || displayArtist,
    coverUrl,
    videoUrl,
    platform,
    duration,
    durationSeconds: record.durationSeconds,
    normalizedTitle: record.normalizedTitle || record.matchedTrackName || displayTitle,
    normalizedArtist: record.normalizedArtist || record.matchedArtistName || displayArtist,
    cleanTitle: record.normalizedTitle || displayTitle,
    hasSavedLyrics: true,
    lyricsStorageOrigin: record.storageOrigin || 'indexeddb',
  };
}

/**
 * 问题一：AI 推荐歌曲时先查站内已存 / 共享歌词库，
 * 若命中带有有效可播放音源（videoUrl / yt / bili 等）且已有歌词的曲目，直接复用，避免浪费 Token 与重复搜索。
 */
export async function findPlayableCachedTrackForRecommendation(params: {
  title?: string;
  artist?: string;
  query?: string;
  preferredPlatform?: 'youtube' | 'bilibili';
}): Promise<MusicItem | null> {
  const recTitle = (params.title || '').trim();
  const recArtist = (params.artist || '').trim();
  const recQuery = (params.query || [recTitle, recArtist].filter(Boolean).join(' ')).trim();
  if (!recTitle && !recQuery) return null;

  const queryTrack: TrackIdentityInput = {
    title: recTitle || recQuery,
    artist: recArtist,
    normalizedTitle: recTitle || undefined,
    normalizedArtist: recArtist || undefined,
  };

  const candidates: Array<{ record: StoredLyricsRecord; item: MusicItem }> = [];

  // 1. 先查本地 IndexedDB + 内存热缓存
  try {
    const localRecords = await readAllLocalLyricsRecords();
    for (const rec of localRecords) {
      if (!doesLyricsRecordMatchTrack(queryTrack, rec)) continue;
      const item = buildPlayableMusicItemFromRecord(rec);
      if (item) {
        candidates.push({ record: rec, item });
      }
    }
  } catch {
    // ignore local read failure
  }

  // 2. 若本地无可用曲目，再查 Supabase 共享歌词表（不调用任何 LLM / 外部搜歌 API）
  if (candidates.length === 0 && isSupabaseConfigured) {
    const identity = buildCanonicalTrackIdentity(queryTrack);
    const metaKeys = identity.candidateMetaKeys.slice(0, 8);
    const signals = extractMatchSignals(queryTrack);
    const titlePatterns = Array.from(
      new Set(
        signals.titleCandidates
          .flatMap((tc) => [tc.trim(), toSimplifiedMusicText(tc).trim()])
          .filter((tc) => tc.length >= 2)
      )
    ).slice(0, 3);

    const queryTableForPlayable = async (
      table: 'shared_lyrics' | 'shared_music_lyrics',
      tableUnavailable: boolean,
      markUnavailable: () => void
    ) => {
      if (tableUnavailable) return;
      const matchedRows: StoredLyricsRecord[] = [];
      if (metaKeys.length > 0) {
        const { data, error } = await supabase
          .from(table)
          .select(getLyricsSelectCols(table))
          .in('meta_key', metaKeys)
          .order('updated_at', { ascending: false })
          .limit(6);
        if (error) {
          if (isMissingRelationError(error)) markUnavailable();
        } else if (Array.isArray(data)) {
          for (const row of data as unknown as Array<Record<string, unknown>>) {
            const mapped = mapCloudRowToStoredRecord(row);
            if (mapped) matchedRows.push(mapped);
          }
        }
      }

      if (matchedRows.length === 0 && titlePatterns.length > 0) {
        const orClauses: string[] = [];
        for (const pat of titlePatterns) {
          const cleanPat = pat.replace(/[%_\\,()]/g, '').trim();
          if (cleanPat.length < 2) continue;
          orClauses.push(`normalized_title.ilike.%${cleanPat}%`);
          orClauses.push(`title.ilike.%${cleanPat}%`);
          orClauses.push(`matched_track_name.ilike.%${cleanPat}%`);
        }
        if (orClauses.length > 0) {
          const { data, error } = await supabase
            .from(table)
            .select(getLyricsSelectCols(table))
            .or(orClauses.join(','))
            .order('updated_at', { ascending: false })
            .limit(10);
          if (error) {
            if (isMissingRelationError(error)) markUnavailable();
          } else if (Array.isArray(data)) {
            for (const row of data as unknown as Array<Record<string, unknown>>) {
              const mapped = mapCloudRowToStoredRecord(row);
              if (mapped && doesLyricsRecordMatchTrack(queryTrack, mapped)) {
                matchedRows.push(mapped);
              }
            }
          }
        }
      }

      for (const rec of matchedRows) {
        const item = buildPlayableMusicItemFromRecord(rec);
        if (item) {
          candidates.push({ record: rec, item });
        }
      }
    };

    try {
      await Promise.race([
        (async () => {
          await queryTableForPlayable('shared_lyrics', primaryCloudTableUnavailable, () => {
            primaryCloudTableUnavailable = true;
          });
          if (candidates.length === 0) {
            await queryTableForPlayable(
              'shared_music_lyrics',
              legacyCloudTableUnavailable,
              () => {
                legacyCloudTableUnavailable = true;
              }
            );
          }
        })(),
        new Promise<void>((resolve) => setTimeout(resolve, 2000)),
      ]);
    } catch {
      // ignore cloud query failure
    }
  }

  if (candidates.length === 0) return null;

  // 若多条缓存命中，同样按纯音频/避开 MV 排序并轻微倾向调用方指定平台
  const rankedItems = rankMusicCandidatesForResolution(
    candidates.map((c) => c.item),
    {
      query: recQuery,
      preferredTitle: recTitle,
      preferredArtist: recArtist,
    }
  );
  const chosen =
    (params.preferredPlatform
      ? rankedItems.find((i) => i.platform === params.preferredPlatform)
      : undefined) || rankedItems[0];

  if (!chosen) return null;

  const chosenRecord = candidates.find(
    (c) => c.item.platform === chosen.platform && c.item.id === chosen.id
  )?.record;
  if (chosenRecord && chosenRecord.storageOrigin === 'cloud') {
    void saveLocalLyrics(chosenRecord, { silent: true });
  }

  return chosen;
}

