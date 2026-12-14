// client/src/components/chat/P2PHistorySyncModal.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Archive,
  CheckCircle2,
  Download,
  FileJson,
  HardDrive,
  History,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  chatArchiveDb,
  CLOUD_RETENTION_MS,
  getAllowHistoryAssist,
  P2P_CHUNK_SIZE,
  setAllowHistoryAssist,
  type RoomArchiveStats,
} from '../../services/chatArchiveDb';
import {
  p2pHistorySync,
  type IncomingFeedRequest,
  type P2PRoomPeer,
  type P2PTransferSession,
} from '../../services/p2pHistorySync';

function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '暂无';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '暂无';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function getStatusLabel(session: P2PTransferSession): string {
  switch (session.status) {
    case 'awaiting_accept':
      return session.direction === 'send' ? '等待对方确认接收...' : '正在响应补拉请求...';
    case 'connecting':
      return '正在建立 WebRTC 点对点直连...';
    case 'transferring':
      return session.direction === 'send'
        ? `分片发送中 (${session.completedChunks}/${session.totalChunks} 片)`
        : `分片写入本地中 (${session.completedChunks}/${session.totalChunks} 片)`;
    case 'completed':
      return session.direction === 'send'
        ? '历史归档同步发送完成'
        : `同步完成 · 新去重写入 ${session.insertedMessages} 条`;
    case 'timeout':
      return '点对点直连超时';
    case 'failed':
      return '点对点连接中断';
    case 'rejected':
      return '对方暂不接收';
    case 'cancelled':
      return '同步已取消';
    default:
      return '';
  }
}

// ==================== 全局/聊天窗内悬浮：新人收到投喂请求 & 传输进度提示 ====================
export const P2PIncomingFeedOverlay: React.FC<{
  onOpenBackupModal?: (roomId: string) => void;
}> = ({ onOpenBackupModal }) => {
  const [requests, setRequests] = useState<IncomingFeedRequest[]>(() =>
    p2pHistorySync.getIncomingRequests()
  );
  const [sessions, setSessions] = useState<P2PTransferSession[]>(() =>
    p2pHistorySync.getSessions()
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importTargetRoomId, setImportTargetRoomId] = useState<string>('');

  useEffect(() => {
    const syncState = () => {
      setRequests(p2pHistorySync.getIncomingRequests());
      setSessions(p2pHistorySync.getSessions());
    };
    syncState();
    return p2pHistorySync.subscribe(syncState);
  }, []);

  const activeRequest = requests[0] || null;
  const visibleSessions = sessions.filter(
    (s) =>
      s.status === 'connecting' ||
      s.status === 'transferring' ||
      s.status === 'awaiting_accept' ||
      s.status === 'timeout' ||
      s.status === 'failed'
  );
  const topSession = visibleSessions[0] || null;

  const handleFallbackFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !importTargetRoomId) return;
    try {
      const text = await file.text();
      const res = await chatArchiveDb.importRoomArchiveJson(importTargetRoomId, text, {
        allowDifferentRoom: false,
      });
      if (res.needsRoomConfirm) {
        const forceRes = await chatArchiveDb.importRoomArchiveJson(importTargetRoomId, text, {
          allowDifferentRoom: true,
        });
        toast.success(
          `已从备份导入 ${forceRes.insertedCount} 条新消息（跳过重复 ${forceRes.skippedDuplicates} 条）`
        );
      } else {
        toast.success(
          `已从备份导入 ${res.insertedCount} 条新消息（跳过重复 ${res.skippedDuplicates} 条）`
        );
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '导入备份文件失败';
      toast.error(message);
    }
  };

  if (!activeRequest && !topSession) return null;

  return (
    <div
      data-unified-ui="true"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[9500] flex flex-col gap-2.5 pointer-events-none pb-[env(safe-area-inset-bottom)]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleFallbackFilePick}
      />

      {activeRequest && (
        <div className="pointer-events-auto bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800/70 rounded-2xl shadow-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <History className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  收到群历史同步邀请
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {activeRequest.fromName} · {activeRequest.roomName}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div>
              归档规模：<span className="font-semibold text-slate-900 dark:text-white">{activeRequest.totalMessages} 条</span>
              {' · '}约 {activeRequest.totalChunks} 个分片（每片 {P2P_CHUNK_SIZE} 条）
            </div>
            <div>
              时间跨度：{formatDateTimeShort(activeRequest.earliestAt)} ~{' '}
              {formatDateTimeShort(activeRequest.latestAt)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              仅通过点对点接收文本、角色名、时间及媒体链接，按消息 ID 去重写入本地，不会与近 30 天云端记录重复。
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void p2pHistorySync.rejectIncomingFeed(activeRequest.sessionId)}
              className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              暂不接收
            </button>
            <button
              type="button"
              onClick={() => void p2pHistorySync.acceptIncomingFeed(activeRequest.sessionId)}
              className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold transition"
            >
              确认接收同步
            </button>
          </div>
        </div>
      )}

      {topSession && (
        <div className="pointer-events-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                {topSession.status === 'timeout' || topSession.status === 'failed' ? (
                  <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-sky-500 animate-spin shrink-0" />
                )}
                <span className="truncate">{getStatusLabel(topSession)}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {topSession.roomName} · 对端 {topSession.peerName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (
                  topSession.status === 'awaiting_accept' ||
                  topSession.status === 'connecting' ||
                  topSession.status === 'transferring'
                ) {
                  void p2pHistorySync.cancelSession(topSession.sessionId);
                } else {
                  p2pHistorySync.dismissSession(topSession.sessionId);
                }
              }}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              aria-label="关闭或取消"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {topSession.totalMessages > 0 && (
            <div className="space-y-1">
              <div className="h-2 w-full rounded-md bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    topSession.status === 'timeout' || topSession.status === 'failed'
                      ? 'bg-amber-500'
                      : 'bg-sky-500'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (topSession.transferredMessages / Math.max(1, topSession.totalMessages)) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {topSession.transferredMessages} / {topSession.totalMessages} 条
                </span>
                {topSession.direction === 'receive' && (
                  <span>去重新增 {topSession.insertedMessages} 条</span>
                )}
              </div>
            </div>
          )}

          {(topSession.status === 'timeout' || topSession.status === 'failed') && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed bg-amber-50 dark:bg-amber-950/40 rounded-lg p-2.5">
                {topSession.errorMessage ||
                  '受当前蜂窝网络或防火墙限制，点对点直连未完成。已接收分片已安全保留，可改用 JSON 文件导入或导出完成迁移。'}
              </p>
              <div className="flex items-center gap-2">
                {topSession.direction === 'send' ? (
                  <button
                    type="button"
                    onClick={() => {
                      void chatArchiveDb
                        .exportRoomArchiveJson(topSession.roomId, topSession.roomName)
                        .then((r) => toast.success(`已导出 ${r.messageCount} 条备份文件`))
                        .catch((e) => toast.error(e?.message || '导出失败'));
                    }}
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出 JSON 备份</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenBackupModal) {
                        onOpenBackupModal(topSession.roomId);
                      } else {
                        setImportTargetRoomId(topSession.roomId);
                        fileInputRef.current?.click();
                      }
                    }}
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>导入 JSON 备份</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ==================== 模式一：老手手动投喂确认弹窗 ====================
export const P2PFeedConfirmModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  targetUserId: string;
  targetName: string;
  targetJoinedAt?: string;
  localStats: RoomArchiveStats | null;
  onlinePeer?: P2PRoomPeer;
  onTransferStarted?: (session: P2PTransferSession) => void;
}> = ({
  isOpen,
  onClose,
  roomId,
  roomName,
  targetUserId,
  targetName,
  targetJoinedAt,
  localStats,
  onlinePeer,
  onTransferStarted,
}) => {
  const [sending, setSending] = useState(false);

  if (!isOpen) return null;

  const count = localStats?.count || 0;
  const totalChunks = Math.max(1, Math.ceil(count / P2P_CHUNK_SIZE));

  const handleStart = async () => {
    if (count === 0) {
      toast.error('你本地暂无该群持久存储的历史消息');
      return;
    }
    setSending(true);
    try {
      const session = await p2pHistorySync.startFeedToMember({
        roomId,
        roomName,
        targetUserId,
        targetName,
      });
      toast.success(`已向 ${targetName} 发送同步邀请，等待对方确认`);
      onTransferStarted?.(session);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '发起历史同步失败';
      toast.error(message);
    } finally {
      setSending(false);
    }
  };

  const handleExportJsonFallback = async () => {
    try {
      const res = await chatArchiveDb.exportRoomArchiveJson(roomId, roomName);
      toast.success(`已导出 ${res.messageCount} 条群历史备份（${res.fileName}），可私信发给对方导入`);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '导出备份文件失败';
      toast.error(message);
    }
  };

  return (
    <div
      data-unified-ui="true"
      className="fixed inset-0 z-[9800] bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                同步完整历史记录给 {targetName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                WebRTC 点对点分片直连 · {roomName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">本地持久历史数量</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {count} 条 · 约 {totalChunks} 片（每片 {P2P_CHUNK_SIZE} 条）
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">本地最早消息时间</span>
              <span>{formatDateTimeShort(localStats?.earliestAt)}</span>
            </div>
            {targetJoinedAt && (
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">对方入群时间</span>
                <span>{formatDateTimeShort(targetJoinedAt)}</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">点对点在线状态</span>
              <span className={onlinePeer ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400'}>
                {onlinePeer ? '在线可直连' : '暂未在群 P2P 通道上线'}
              </span>
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed space-y-1">
            <p className="flex items-start gap-1.5">
              <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
              <span>
                传输仅包含文本、角色名、时间及媒体链接，对方按消息唯一 ID 去重写入本地存储，不会与最近 30 天云端记录重复。
              </span>
            </p>
            {!onlinePeer && (
              <p className="text-amber-600 dark:text-amber-400">
                提示：对方当前未连入本群 P2P 通道，若发起超时，建议直接点击下方「导出 JSON 备份」离线发给对方导入。
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={count === 0}
              onClick={() => void handleExportJsonFallback()}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition flex items-center justify-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              <span>导出 JSON 备份</span>
            </button>
            <button
              type="button"
              disabled={sending || count === 0}
              onClick={() => void handleStart()}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold disabled:opacity-50 transition flex items-center justify-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? '正在发起...' : '向 TA 同步完整历史记录'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ==================== 群聊历史归档与 P2P 补位管理弹窗 ====================
export const RoomArchiveModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  selfUserId: string;
  selfName: string;
  oldestLoadedIso?: string | null;
  onArchiveImported?: () => void;
}> = ({
  isOpen,
  onClose,
  roomId,
  roomName,
  selfName,
  oldestLoadedIso,
  onArchiveImported,
}) => {
  const [stats, setStats] = useState<RoomArchiveStats | null>(null);
  const [assistEnabled, setAssistEnabled] = useState<boolean>(() => getAllowHistoryAssist());
  const [peers, setPeers] = useState<P2PRoomPeer[]>([]);
  const [sessions, setSessions] = useState<P2PTransferSession[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [pendingCrossRoomImport, setPendingCrossRoomImport] = useState<{
    rawText: string;
    sourceRoomName: string;
    count: number;
  } | null>(null);
  const [confirmFeedTarget, setConfirmFeedTarget] = useState<P2PRoomPeer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadStats = useCallback(async () => {
    if (!roomId) return;
    const s = await chatArchiveDb.getRoomArchiveStats(roomId);
    setStats(s);
  }, [roomId]);

  useEffect(() => {
    if (!isOpen || !roomId) return;
    let cancelled = false;
    void chatArchiveDb.getRoomArchiveStats(roomId).then((s) => {
      if (!cancelled) setStats(s);
    });

    const syncP2P = () => {
      setPeers(p2pHistorySync.getPeers(roomId));
      setSessions(p2pHistorySync.getSessions(roomId));
    };
    syncP2P();
    const unsub = p2pHistorySync.subscribe(syncP2P);
    const onArchiveUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string }>).detail;
      if (!detail?.roomId || detail.roomId === roomId) {
        void loadStats();
      }
    };
    window.addEventListener('omnige:archive-updated', onArchiveUpdated);
    return () => {
      cancelled = true;
      unsub();
      window.removeEventListener('omnige:archive-updated', onArchiveUpdated);
    };
  }, [isOpen, roomId, loadStats]);

  if (!isOpen) return null;

  const handleToggleAssist = () => {
    const next = !assistEnabled;
    setAllowHistoryAssist(next);
    setAssistEnabled(next);
    toast.success(
      next
        ? '已开启「允许协助补拉历史」，在线时可帮助群友补齐 30 天前缺失段'
        : '已关闭协助补拉历史'
    );
  };

  const handleRequestMissingBeforeBoundary = async (peer?: P2PRoomPeer) => {
    setBusyAction(true);
    try {
      const boundaryIso =
        oldestLoadedIso ||
        stats?.earliestAt ||
        new Date(Date.now() - CLOUD_RETENTION_MS).toISOString();
      await p2pHistorySync.requestMissingRange({
        roomId,
        roomName,
        endIso: boundaryIso,
        targetPeer: peer,
      });
      toast.success(
        peer
          ? `已向 ${peer.personaName} 发起缺失历史段补拉`
          : '已向在线协助成员发起缺失历史段补拉'
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '发起按需补拉失败');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportJson = async () => {
    setBusyAction(true);
    try {
      const res = await chatArchiveDb.exportRoomArchiveJson(roomId, roomName, selfName);
      toast.success(`已导出 ${res.messageCount} 条聊天记录（${res.fileName}）`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '导出备份文件失败');
    } finally {
      setBusyAction(false);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyAction(true);
    try {
      const text = await file.text();
      const res = await chatArchiveDb.importRoomArchiveJson(roomId, text);
      if (res.needsRoomConfirm) {
        setPendingCrossRoomImport({
          rawText: text,
          sourceRoomName: res.sourceRoomName || res.sourceRoomId || '其他群聊',
          count: res.totalParsed,
        });
        return;
      }
      toast.success(
        `导入成功：新增 ${res.insertedCount} 条，自动去重跳过 ${res.skippedDuplicates} 条`
      );
      await loadStats();
      onArchiveImported?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '导入 JSON 备份失败');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmCrossRoomImport = async () => {
    if (!pendingCrossRoomImport) return;
    setBusyAction(true);
    try {
      const res = await chatArchiveDb.importRoomArchiveJson(roomId, pendingCrossRoomImport.rawText, {
        allowDifferentRoom: true,
      });
      setPendingCrossRoomImport(null);
      toast.success(
        `导入成功：新增 ${res.insertedCount} 条，去重跳过 ${res.skippedDuplicates} 条`
      );
      await loadStats();
      onArchiveImported?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusyAction(false);
    }
  };

  const latestSession = sessions[0] || null;
  const assistPeers = peers.filter((p) => p.allowAssist);

  return (
    <div
      data-unified-ui="true"
      className="fixed inset-0 z-[9700] bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[86dvh] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportFileChange}
        />

        {/* 顶部栏 */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Archive className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                群历史归档与 P2P 补位
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {roomName} · 本地持久存储与点对点互助
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 内容滚动区 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* 本地归档概览 */}
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                <HardDrive className="w-4 h-4 text-sky-500" />
                <span>本机持久存储归档（IndexedDB）</span>
              </div>
              <span className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                {stats?.count ?? 0} 条记录
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div>
                最早记录：
                <span className="text-slate-800 dark:text-slate-200 font-medium block mt-0.5">
                  {formatDateTimeShort(stats?.earliestAt)}
                </span>
              </div>
              <div>
                最新记录：
                <span className="text-slate-800 dark:text-slate-200 font-medium block mt-0.5">
                  {formatDateTimeShort(stats?.latestAt)}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              云端主库保留近 30 天记录；超过 30 天的历史持久保存在本地，可通过 WebRTC 群友点对点直连按每片 {P2P_CHUNK_SIZE} 条补位并按消息 ID 严格去重。
            </p>
          </div>

          {/* 协助补拉开关 */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                允许协助群友补拉历史
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                开启后，当群友上滑翻看 30 天前缺失历史时，可自动从你本机补拉对应时间段分片
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={assistEnabled}
              onClick={handleToggleAssist}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                assistEnabled ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${
                  assistEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* 最近传输进度或异常兜底 */}
          {latestSession && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  {latestSession.status === 'completed' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : latestSession.status === 'timeout' || latestSession.status === 'failed' ? (
                    <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-sky-500 animate-spin shrink-0" />
                  )}
                  <span>
                    {getStatusLabel(latestSession)} · {latestSession.peerName}
                  </span>
                </div>
                {(latestSession.status === 'awaiting_accept' ||
                  latestSession.status === 'connecting' ||
                  latestSession.status === 'transferring') && (
                  <button
                    type="button"
                    onClick={() => void p2pHistorySync.cancelSession(latestSession.sessionId)}
                    className="text-xs text-rose-600 dark:text-rose-400 font-semibold hover:underline"
                  >
                    取消
                  </button>
                )}
              </div>

              {latestSession.totalMessages > 0 && (
                <div className="space-y-1">
                  <div className="h-2 rounded-md bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        latestSession.status === 'completed'
                          ? 'bg-emerald-500'
                          : latestSession.status === 'timeout' || latestSession.status === 'failed'
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (latestSession.transferredMessages /
                              Math.max(1, latestSession.totalMessages)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      进度 {latestSession.transferredMessages}/{latestSession.totalMessages} 条（
                      {latestSession.completedChunks}/{latestSession.totalChunks} 片）
                    </span>
                    {latestSession.direction === 'receive' && (
                      <span>已写入新增 {latestSession.insertedMessages} 条</span>
                    )}
                  </div>
                </div>
              )}

              {latestSession.errorMessage && (
                <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-xl p-2.5 leading-relaxed">
                  {latestSession.errorMessage}
                </p>
              )}
            </div>
          )}

          {/* 在线群成员 P2P 互助列表 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                当前群内在线 P2P 成员 ({peers.length} 人)
              </h4>
              {assistPeers.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRequestMissingBeforeBoundary()}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
                >
                  一键补拉更早 30 天+ 记录
                </button>
              )}
            </div>

            {peers.length === 0 ? (
              <div className="border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-4 text-center text-xs text-slate-400 space-y-1">
                <p>暂无其他在线群成员连入本群 P2P 通道</p>
                <p>对方打开本群聊天室或成员页后即可直连，也可直接下方导出/导入 JSON 备份</p>
              </div>
            ) : (
              <div className="space-y-2">
                {peers.map((peer) => (
                  <div
                    key={peer.userId}
                    className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50/60 dark:bg-slate-800/40"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {peer.personaName}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          · 本地 {peer.messageCount} 条
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        最早至 {formatDateTimeShort(peer.earliestAt)} ·{' '}
                        {peer.allowAssist ? '允许协助补拉' : '未开启协助补拉'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyAction || !peer.allowAssist || peer.messageCount === 0}
                        onClick={() => void handleRequestMissingBeforeBoundary(peer)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-40 transition"
                      >
                        向 TA 补拉旧史
                      </button>
                      <button
                        type="button"
                        disabled={busyAction || (stats?.count || 0) === 0}
                        onClick={() => setConfirmFeedTarget(peer)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold disabled:opacity-40 transition"
                      >
                        投喂全量历史
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 跨群 JSON 导入确认提示 */}
          {pendingCrossRoomImport && (
            <div className="border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 rounded-2xl p-3.5 space-y-2.5">
              <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                检测到备份文件来自「{pendingCrossRoomImport.sourceRoomName}」（共{' '}
                {pendingCrossRoomImport.count} 条），确认要将其中消息导入并去重合并到当前群「
                {roomName}」吗？
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingCrossRoomImport(null)}
                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCrossRoomImport()}
                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                >
                  确认合并导入
                </button>
              </div>
            </div>
          )}

          {/* 异常与网络兜底：JSON 导出与导入 */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <FileJson className="w-4 h-4 text-sky-500" />
              <span>网络兜底与本地全量迁移（JSON 文件）</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              若因手机蜂窝网络或防火墙导致点对点直连超时，可通过导出/导入 JSON 备份文件完成全量迁移，导入时同样按消息唯一 ID 自动去重。
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busyAction || (stats?.count || 0) === 0}
                onClick={() => void handleExportJson()}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 transition flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>导出聊天备份</span>
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold disabled:opacity-45 transition flex items-center justify-center gap-1.5"
              >
                <Upload className="w-4 h-4" />
                <span>导入聊天备份</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {confirmFeedTarget && (
        <P2PFeedConfirmModal
          isOpen={true}
          onClose={() => setConfirmFeedTarget(null)}
          roomId={roomId}
          roomName={roomName}
          targetUserId={confirmFeedTarget.userId}
          targetName={confirmFeedTarget.personaName}
          localStats={stats}
          onlinePeer={confirmFeedTarget}
        />
      )}
    </div>
  );
};
