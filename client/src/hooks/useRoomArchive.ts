// client/src/hooks/useRoomArchive.ts
// 万物阁 (OmniGe) — 群聊本地归档 & P2P 匿名补位 Hook（从 ChatHome.tsx 拆出）

import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import toast from 'react-hot-toast';
import {
  chatArchiveDb,
  archivedToChatMessage,
  type RoomArchiveStats,
} from '../services/chatArchiveDb';
import {
  p2pHistorySync,
  type P2PRoomPeer,
  type P2PTransferSession,
} from '../services/p2pHistorySync';
import type { Message } from '../services/api';

export interface UseRoomArchiveOptions {
  roomId?: string;
  roomName?: string;
  userId?: string;
  currentRoomIdRef: MutableRefObject<string | null>;
  messagesContainerRef: RefObject<HTMLDivElement | null>;
  isPrependingRef: MutableRefObject<boolean>;
  prevScrollHeightRef: MutableRefObject<number>;
  prevScrollTopRef: MutableRefObject<number>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  setOldestMessageDate: Dispatch<SetStateAction<string | null>>;
}

export interface UseRoomArchiveResult {
  showArchiveModal: boolean;
  setShowArchiveModal: Dispatch<SetStateAction<boolean>>;
  localArchiveStats: RoomArchiveStats | null;
  setLocalArchiveStats: Dispatch<SetStateAction<RoomArchiveStats | null>>;
  p2pPeers: P2PRoomPeer[];
  p2pSessions: P2PTransferSession[];
  isRequestingBackfill: boolean;
  syncLocalHistoryIntoTimeline: (targetRoomId: string) => Promise<void>;
  handleRequestMissingRange: (endIso: string) => Promise<void>;
}

export function useRoomArchive({
  roomId,
  roomName,
  userId,
  currentRoomIdRef,
  messagesContainerRef,
  isPrependingRef,
  prevScrollHeightRef,
  prevScrollTopRef,
  setMessages,
  setOldestMessageDate,
}: UseRoomArchiveOptions): UseRoomArchiveResult {
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [localArchiveStats, setLocalArchiveStats] = useState<RoomArchiveStats | null>(null);
  const [p2pPeers, setP2pPeers] = useState<P2PRoomPeer[]>([]);
  const [p2pSessions, setP2pSessions] = useState<P2PTransferSession[]>([]);
  const [isRequestingBackfill, setIsRequestingBackfill] = useState(false);

  const syncLocalHistoryIntoTimeline = useCallback(
    async (targetRoomId: string) => {
      if (!targetRoomId || currentRoomIdRef.current !== targetRoomId) return;
      const stats = await chatArchiveDb.getRoomArchiveStats(targetRoomId);
      setLocalArchiveStats(stats);

      const allArchived = await chatArchiveDb.getAllRoomMessages(targetRoomId);
      if (allArchived.length === 0) return;

      const container = messagesContainerRef.current;
      if (container) {
        isPrependingRef.current = true;
        prevScrollHeightRef.current = container.scrollHeight;
        prevScrollTopRef.current = container.scrollTop;
      }

      setMessages((prev) => {
        const mergedMap = new Map<string, Message>();
        for (const arch of allArchived) {
          mergedMap.set(arch.id, archivedToChatMessage(arch));
        }
        for (const m of prev) {
          // 保留云端完整头像/角色徽章字段
          mergedMap.set(m._id, m);
        }
        const sorted = Array.from(mergedMap.values()).sort(
          (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
        );
        if (sorted.length > 0) {
          setOldestMessageDate(sorted[0].createdAt);
        }
        return sorted;
      });
    },
    [
      currentRoomIdRef,
      isPrependingRef,
      messagesContainerRef,
      prevScrollHeightRef,
      prevScrollTopRef,
      setMessages,
      setOldestMessageDate,
    ]
  );

  useEffect(() => {
    let cancelled = false;
    if (!roomId || !userId) {
      queueMicrotask(() => {
        if (cancelled) return;
        setP2pPeers([]);
        setP2pSessions([]);
        setLocalArchiveStats(null);
      });
      return () => {
        cancelled = true;
      };
    }

    const release = p2pHistorySync.joinRoom(roomId, roomName || '群聊', {
      accountDedupKey: String(userId),
    });

    const syncP2P = () => {
      if (cancelled) return;
      setP2pPeers(p2pHistorySync.getPeers(roomId));
      setP2pSessions(p2pHistorySync.getSessions(roomId));
    };
    syncP2P();
    void chatArchiveDb.getRoomArchiveStats(roomId).then((stats) => {
      if (!cancelled) setLocalArchiveStats(stats);
    });

    const unsub = p2pHistorySync.subscribe(syncP2P);
    const onArchiveUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string; stats?: RoomArchiveStats }>).detail;
      if (detail?.roomId === roomId) {
        if (detail.stats) setLocalArchiveStats(detail.stats);
        else void chatArchiveDb.getRoomArchiveStats(roomId).then(setLocalArchiveStats);
      }
    };
    const onSyncCompleted = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string }>).detail;
      if (detail?.roomId === roomId) {
        void syncLocalHistoryIntoTimeline(roomId);
      }
    };

    window.addEventListener('omnige:archive-updated', onArchiveUpdated);
    window.addEventListener('omnige:p2p-sync-completed', onSyncCompleted);
    return () => {
      cancelled = true;
      unsub();
      window.removeEventListener('omnige:archive-updated', onArchiveUpdated);
      window.removeEventListener('omnige:p2p-sync-completed', onSyncCompleted);
      release();
    };
  }, [roomId, roomName, userId, syncLocalHistoryIntoTimeline]);

  const handleRequestMissingRange = useCallback(
    async (endIso: string) => {
      if (!roomId) return;
      setIsRequestingBackfill(true);
      try {
        await p2pHistorySync.requestMissingRange({
          roomId,
          roomName: roomName || '群聊',
          endIso,
        });
        toast.success('已向在线匿名协助节点发起缺失历史补拉');
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : '发起匿名补拉失败';
        toast.error(message || '发起匿名补拉失败');
      } finally {
        setIsRequestingBackfill(false);
      }
    },
    [roomId, roomName]
  );

  return {
    showArchiveModal,
    setShowArchiveModal,
    localArchiveStats,
    setLocalArchiveStats,
    p2pPeers,
    p2pSessions,
    isRequestingBackfill,
    syncLocalHistoryIntoTimeline,
    handleRequestMissingRange,
  };
}
