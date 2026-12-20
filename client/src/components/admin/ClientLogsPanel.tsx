// client/src/components/admin/ClientLogsPanel.tsx
// 管理员工作台「举报审核 → 客户端日志 / 错误日志」查看、复制与处置面板

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Copy,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  Search,
  ChevronDown,
  ChevronRight,
  Eye,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { clientLogApi } from '../../services/clientLogApi';
import {
  formatLogsBundleForCopy,
  type ClientLogLevel,
  type ClientLogRecord,
  type ClientLogStatus,
} from '../../services/clientLogHelpers';
import { copyTextWithPermission } from '../../utils/clipboard';

const STATUS_META: Record<ClientLogStatus, { label: string; className: string }> = {
  pending: {
    label: '待排查',
    className: 'text-amber-600 dark:text-amber-400',
  },
  reviewed: {
    label: '已查看',
    className: 'text-sky-600 dark:text-sky-400',
  },
  resolved: {
    label: '已处理',
    className: 'text-emerald-600 dark:text-emerald-400',
  },
};

const LEVEL_META: Record<
  ClientLogLevel,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  error: {
    label: 'ERROR',
    className:
      'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    icon: XCircle,
  },
  warn: {
    label: 'WARN',
    className:
      'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    icon: AlertTriangle,
  },
  info: {
    label: 'INFO',
    className:
      'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    icon: Info,
  },
};

const ClientLogsPanel: React.FC = () => {
  const [records, setRecords] = useState<ClientLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ClientLogStatus>('pending');
  const [levelFilter, setLevelFilter] = useState<'all' | ClientLogLevel>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedContextId, setExpandedContextId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const list = await clientLogApi.listClientLogs({
        status: statusFilter,
        level: levelFilter,
      });
      setRecords(list);
    } catch (err) {
      setRecords([]);
      setErrorMsg(err instanceof Error ? err.message : '加载客户端日志失败');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, levelFilter]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadLogs();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loadLogs]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    return records.filter((rec) => {
      const ctxText = rec.contextLogs
        .map((c) => [c.module || '', c.message || '', c.stack || '', c.route?.pathname || ''].join(' '))
        .join('\n');
      return [
        rec.id,
        rec.summary,
        rec.userNote,
        rec.errorName,
        rec.reporterName,
        rec.anonymousId,
        rec.platform,
        rec.routePathname,
        rec.errorStack,
        rec.componentStack,
        ctxText,
      ]
        .join('\n')
        .toLowerCase()
        .includes(q);
    });
  }, [records, searchQuery]);

  const handleCopyStackAndContext = async (rec: ClientLogRecord) => {
    const lines = [
      `=== 客户端日志 #${rec.id} ===`,
      `时间: ${rec.createdAt}`,
      `级别: ${rec.level.toUpperCase()} | 状态: ${rec.status}`,
      `上报人: ${rec.reporterName} (anon: ${rec.anonymousId || 'none'})`,
      `环境: ${rec.platform} · v${rec.appVersion || 'unknown'} | 视口: ${String(rec.envSnapshot?.viewport || 'unknown')}`,
      `路由: ${rec.routePathname}${rec.routeSearch}${rec.routeHash}`,
      `摘要: ${rec.summary}`,
    ];
    if (rec.userNote) lines.push(`用户补充: ${rec.userNote}`);
    if (rec.errorStack) lines.push('', '错误堆栈:', rec.errorStack);
    if (rec.componentStack) lines.push('', '组件栈:', rec.componentStack);
    if (rec.contextLogs.length > 0) {
      lines.push('', formatLogsBundleForCopy(rec.contextLogs, rec.envSnapshot));
    }
    const ok = await copyTextWithPermission(lines.join('\n'));
    if (ok) toast.success('已复制堆栈与上下文日志');
  };

  const handleUpdateStatus = async (rec: ClientLogRecord, nextStatus: ClientLogStatus) => {
    setUpdatingId(rec.id);
    try {
      const note = notes[rec.id] ?? rec.adminNote ?? '';
      await clientLogApi.updateClientLogStatus(rec.id, nextStatus, note);
      toast.success(nextStatus === 'resolved' ? '已标记为已处理' : '已标记为已查看');
      await loadLogs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新状态失败');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'pending', label: '待排查' },
                { id: 'reviewed', label: '已查看' },
                { id: 'resolved', label: '已处理' },
                { id: 'all', label: '全部日志' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  statusFilter === st.id
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | ClientLogLevel)}
              className="min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="all">全部级别</option>
              <option value="error">仅 Error</option>
              <option value="warn">仅 Warn</option>
              <option value="info">仅 Info</option>
            </select>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新日志</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索摘要、上报人、匿名 ID、路由、平台或错误堆栈..."
            className="w-full min-h-[36px] pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
          />
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-400">
          正在加载客户端运行日志...
        </div>
      ) : errorMsg ? (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-2xl p-5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">无法加载客户端日志</p>
            <p className="break-words opacity-90">{errorMsg}</p>
          </div>
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            当前筛选下暂无客户端日志记录
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((rec) => {
            const levelMeta = LEVEL_META[rec.level];
            const LevelIcon = levelMeta.icon;
            const statusMeta = STATUS_META[rec.status];
            const isCtxOpen = expandedContextId === rec.id;

            return (
              <div
                key={rec.id}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold shrink-0 ${levelMeta.className}`}
                    >
                      <LevelIcon className="w-3 h-3" />
                      {levelMeta.label}
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white break-words">
                      {rec.summary}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span className={`text-xs font-semibold shrink-0 ${statusMeta.className}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {new Date(rec.createdAt).toLocaleString()}
                  </span>
                </div>

                {/* Metadata Grid */}
                <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 rounded-xl p-3 space-y-1.5">
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100">来源：</strong>
                      {rec.reporterName}
                    </span>
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100">平台：</strong>
                      {rec.platform} · v{rec.appVersion || 'unknown'}
                    </span>
                    {rec.envSnapshot?.viewport && (
                      <span>
                        <strong className="text-slate-800 dark:text-slate-100">视口：</strong>
                        {String(rec.envSnapshot.viewport)}
                      </span>
                    )}
                    <span className="font-mono text-[11px] break-all">
                      <strong className="font-sans text-slate-800 dark:text-slate-100">路由：</strong>
                      {rec.routePathname}
                      {rec.routeSearch}
                      {rec.routeHash}
                    </span>
                  </div>
                  {rec.userNote && (
                    <div>
                      <strong className="text-slate-800 dark:text-slate-100">用户说明：</strong>
                      {rec.userNote}
                    </div>
                  )}
                  {rec.adminNote && (
                    <div>
                      <strong className="text-slate-800 dark:text-slate-100">处理备注：</strong>
                      {rec.adminNote}
                    </div>
                  )}
                </div>

                {/* Error Stack & Component Stack */}
                {rec.errorStack && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-500">
                        错误堆栈 {rec.errorName ? `(${rec.errorName})` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyStackAndContext(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>复制堆栈与上下文</span>
                      </button>
                    </div>
                    <pre className="text-[11px] leading-relaxed text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-all max-h-52">
                      {rec.errorStack}
                    </pre>
                  </div>
                )}

                {rec.componentStack && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-slate-500">组件栈</span>
                    <pre className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800/80 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-all max-h-40">
                      {rec.componentStack}
                    </pre>
                  </div>
                )}

                {/* Collapsible Context Logs */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedContextId(isCtxOpen ? null : rec.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    {isCtxOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>
                      上下文运行日志（{rec.contextLogs.length} 条）
                    </span>
                  </button>

                  {!rec.errorStack && (
                    <button
                      type="button"
                      onClick={() => void handleCopyStackAndContext(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>复制完整日志</span>
                    </button>
                  )}
                </div>

                {isCtxOpen && rec.contextLogs.length > 0 && (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950/60 p-3 max-h-64 overflow-y-auto space-y-1.5 font-mono text-[10px]">
                    {rec.contextLogs.map((entry, idx) => (
                      <div
                        key={entry.id || idx}
                        className="border-b border-slate-200/50 dark:border-slate-800 last:border-0 pb-1.5 last:pb-0"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400">
                          <span
                            className={
                              entry.level === 'error'
                                ? 'text-rose-600 dark:text-rose-400 font-bold'
                                : entry.level === 'warn'
                                ? 'text-amber-600 dark:text-amber-400 font-bold'
                                : 'text-sky-600 dark:text-sky-400 font-bold'
                            }
                          >
                            [{String(entry.level || 'info').toUpperCase()}]
                          </span>
                          <span>[{entry.module || 'app'}]</span>
                          <span>{entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : ''}</span>
                          <span className="truncate">{entry.route?.pathname || '/'}</span>
                        </div>
                        <div className="text-slate-800 dark:text-slate-200 break-words whitespace-pre-wrap mt-0.5">
                          {entry.message}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Admin Status Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    type="text"
                    value={notes[rec.id] ?? rec.adminNote ?? ''}
                    onChange={(e) =>
                      setNotes((prev) => ({
                        ...prev,
                        [rec.id]: e.target.value,
                      }))
                    }
                    placeholder="填写排查结论或处理备注（可选）..."
                    className="flex-1 min-h-[38px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    {rec.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(rec, 'reviewed')}
                        disabled={updatingId === rec.id}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>标为已查看</span>
                      </button>
                    )}
                    {rec.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(rec, 'resolved')}
                        disabled={updatingId === rec.id}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{updatingId === rec.id ? '更新中...' : '标为已处理'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ClientLogsPanel;
