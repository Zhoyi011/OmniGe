// client/src/components/chat/P2PHistorySyncModal.tsx
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Archive,
  CheckCircle2,
  HardDrive,
  History,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import {
  chatArchiveDb,
  CLOUD_RETENTION_MS,
  getAllowHistoryAssist,
  setAllowHistoryAssist,
  type RoomArchiveStats,
} from '../../services/chatArchiveDb';
import {
  p2pHistorySync,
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
      return session.direction === 'send' ? '正在响应匿名补拉...' : '正在等待匿名节点响应...';
    case 'connecting':
      return '正在建立匿名点对点连接...';
    case 'transferring':
      return session.direction === 'send'
        ? `匿名分片发送中 (${session.completedChunks}/${session.totalChunks} 片)`
        : `匿名分片写入中 (${session.completedChunks}/${session.totalChunks} 片)`;
    case 'completed':
      return session.direction === 'send'
        ? '匿名补拉发送完成'
        : `补拉完成 · 新去重写入 ${session.insertedMessages} 条`;
    case 'timeout':
      return '匿名连接超时';
    case 'failed':
      return '匿名连接中断';
    case 'rejected':
      return '节点暂不可用';
    case 'cancelled':
      return '同步已取消';
    default:
      return '';
  }
}

// ==================== 全局悬浮：匿名补拉传输进度提示 ====================
export const P2PIncomingFeedOverlay: React.FC = () => {
  const [sessions, setSessions] = useState<P2PTransferSession[]>(() =>
    p2pHistorySync.getSessions()
  );

  useEffect(() => {
    const syncState = () => {
      setSessions(p2pHistorySync.getSessions());
    };
    syncState();
    return p2pHistorySync.subscribe(syncState);
  }, []);

  const visibleSessions = sessions.filter(
    (s) =>
      s.status === 'connecting' ||
      s.status === 'transferring' ||
      s.status === 'awaiting_accept' ||
      s.status === 'timeout' ||
      s.status === 'failed'
  );
  const topSession = visibleSessions[0] || null;

  if (!topSession) return null;

  return (
    <div
      data-unified-ui="true"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[9500] flex flex-col gap-2.5 pointer-events-none pb-[env(safe-area-inset-bottom)]"
    >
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
              {topSession.roomName} · {topSession.peerLabel}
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
          <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed bg-amber-50 dark:bg-amber-950/40 rounded-lg p-2.5">
            {topSession.errorMessage ||
              '受当前网络环境限制，匿名点对点直连未完成，已写入分片已安全保留在本地。'}
          </p>
        )}
      </div>
    </div>
  );
};

// ==================== 群聊历史归档与匿名补位弹窗 ====================
export const RoomArchiveModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  oldestLoadedIso?: string | null;
}> = ({ isOpen, onClose, roomId, roomName, oldestLoadedIso }) => {
  const [stats, setStats] = useState<RoomArchiveStats | null>(null);
  const [assistEnabled, setAssistEnabled] = useState<boolean>(() => getAllowHistoryAssist());
  const [peers, setPeers] = useState<P2PRoomPeer[]>([]);
  const [sessions, setSessions] = useState<P2PTransferSession[]>([]);
  const [busyAction, setBusyAction] = useState(false);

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
        ? '已开启「允许协助群友补拉历史」，新角色入群或补拉时将完全匿名参与'
        : '已关闭协助补拉历史'
    );
  };

  const handleRequestMissingBeforeBoundary = async () => {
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
      });
      toast.success('已向在线匿名协助节点发起缺失历史补拉');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '发起匿名补拉失败');
    } finally {
      setBusyAction(false);
    }
  };

  const latestSession = sessions[0] || null;
  const assistPeers = peers.filter((p) => p.allowAssist && p.hasArchive);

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
        {/* 顶部栏 */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Archive className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                历史归档与匿名补位
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {roomName} · 本机持久存储与匿名互助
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
              云端主库保留近 30 天记录；超过 30 天的历史仅保存在本机，接收补位时按消息唯一 ID 严格去重。
            </p>
          </div>

          {/* 协助补拉开关 */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                允许协助群友补拉历史
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                开启后，有新角色入群时本账号仅匿名发送 1 条补位片段；也不展示任何账号或角色标识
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

          {/* 隐私保护说明 */}
          <div className="bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50 rounded-2xl p-4 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-100">
                完全匿名与单账号单次补位
              </p>
              <p>
                新角色入群时，已在群的每个账号针对该次入群仅发送 1 条匿名历史片段。传输内容已移除账号、用户名、设备信息、头像地址与真实角色 ID 关联，仅保留展示文本、角色昵称、时间、媒体链接与去重 ID。
              </p>
            </div>
          </div>

          {/* 最近匿名补拉状态 */}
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
                    {getStatusLabel(latestSession)} · {latestSession.peerLabel}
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

          {/* 匿名协助节点概览（不展示成员列表、角色名或任何身份标识） */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-800/40">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                当前在线匿名协助节点：{assistPeers.length} 个
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {assistPeers.length > 0
                  ? '可匿名请求补拉 30 天边界前的缺失历史片段，不显示发送方信息'
                  : '暂无其他开启协助且持有归档的在线节点'}
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction || assistPeers.length === 0}
              onClick={() => void handleRequestMissingBeforeBoundary()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold disabled:opacity-45 transition inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <History className="w-4 h-4" />
              <span>匿名补拉缺失历史</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
