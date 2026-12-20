// client/src/components/settings/AppLogsModal.tsx
// 「设置 → 应用日志」查看、搜索、复制、清理与上报弹窗

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  RefreshCw,
  Copy,
  Trash2,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Info,
  XCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  buildEnvSnapshot,
  clearClientLogs,
  getClientLogs,
  subscribeClientLogs,
  uploadClientLogBundle,
} from '../../services/clientLogService';
import {
  MAX_CLIENT_LOG_ENTRIES,
  MAX_CONTEXT_LOGS_FOR_UPLOAD,
  filterClientLogs,
  formatLogEntryForCopy,
  formatLogsBundleForCopy,
  formatRouteDisplay,
  type ClientLogEntry,
  type ClientLogLevel,
} from '../../services/clientLogHelpers';
import { copyTextWithPermission } from '../../utils/clipboard';

interface AppLogsModalProps {
  open: boolean;
  onClose: () => void;
}

const LEVEL_META: Record<
  ClientLogLevel,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  error: {
    label: '错误',
    badgeClass:
      'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    icon: XCircle,
  },
  warn: {
    label: '警告',
    badgeClass:
      'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    icon: AlertTriangle,
  },
  info: {
    label: '信息',
    badgeClass:
      'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    icon: Info,
  },
};

const AppLogsModal: React.FC<AppLogsModalProps> = ({ open, onClose }) => {
  const [logs, setLogs] = useState<ClientLogEntry[]>(() => getClientLogs());
  const [levelFilter, setLevelFilter] = useState<'all' | ClientLogLevel>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmClearTimerRef = useRef<number | null>(null);

  const [showUploadBox, setShowUploadBox] = useState(false);
  const [userNote, setUserNote] = useState('');
  const [uploadState, setUploadState] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [uploadedId, setUploadedId] = useState('');
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    return () => {
      if (confirmClearTimerRef.current !== null) {
        window.clearTimeout(confirmClearTimerRef.current);
        confirmClearTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const syncTimer = window.setTimeout(() => {
      setLogs(getClientLogs());
    }, 0);
    const unsub = subscribeClientLogs((next) => setLogs(next));
    return () => {
      window.clearTimeout(syncTimer);
      unsub();
    };
  }, [open]);

  const counts = useMemo(() => {
    let error = 0;
    let warn = 0;
    let info = 0;
    for (const item of logs) {
      if (item.level === 'error') error += 1;
      else if (item.level === 'warn') warn += 1;
      else info += 1;
    }
    return { all: logs.length, error, warn, info };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    return filterClientLogs(logs, { level: levelFilter, query }).slice().reverse();
  }, [logs, levelFilter, query]);

  if (!open) return null;

  const handleRefresh = () => {
    setLogs(getClientLogs());
    toast.success('已刷新本地日志');
  };

  const handleCopyOne = async (entry: ClientLogEntry) => {
    const ok = await copyTextWithPermission(formatLogEntryForCopy(entry));
    if (ok) toast.success('已复制该条日志');
  };

  const handleCopyAll = async () => {
    if (filteredLogs.length === 0) {
      toast('当前筛选下没有可复制的日志', { icon: 'ℹ️' });
      return;
    }
    const env = buildEnvSnapshot();
    const ok = await copyTextWithPermission(formatLogsBundleForCopy(filteredLogs, env));
    if (ok) toast.success(`已复制 ${filteredLogs.length} 条日志（已自动脱敏）`);
  };

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmClearTimerRef.current !== null) {
        window.clearTimeout(confirmClearTimerRef.current);
      }
      confirmClearTimerRef.current = window.setTimeout(() => {
        confirmClearTimerRef.current = null;
        setConfirmClear(false);
      }, 4000);
      return;
    }
    if (confirmClearTimerRef.current !== null) {
      window.clearTimeout(confirmClearTimerRef.current);
      confirmClearTimerRef.current = null;
    }
    clearClientLogs();
    setConfirmClear(false);
    setExpandedId(null);
    toast.success('已清空本地运行日志');
  };

  const handleUpload = async () => {
    setUploadState('uploading');
    setUploadError('');
    setUploadedId('');
    try {
      const res = await uploadClientLogBundle({
        summary: userNote.trim() || undefined,
        userNote: userNote.trim(),
        entries: logs,
      });
      setUploadState('success');
      setUploadedId(res.id);
      toast.success('诊断日志已上传至管理后台');
    } catch (err) {
      setUploadState('error');
      setUploadError(err instanceof Error ? err.message : '上传失败，请稍后重试');
    }
  };

  const envSnapshot = buildEnvSnapshot();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="应用运行日志"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl max-h-[92dvh] sm:max-h-[86dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              应用运行日志
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              本地保留最近 {logs.length}/{MAX_CLIENT_LOG_ENTRIES} 条 · 已自动脱敏密钥、令牌与隐私信息 · {envSnapshot.platform} v{envSnapshot.appVersion}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭应用日志"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0 bg-slate-50/70 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `全部 (${counts.all})` },
                  { id: 'error', label: `错误 (${counts.error})` },
                  { id: 'warn', label: `警告 (${counts.warn})` },
                  { id: 'info', label: `信息 (${counts.info})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLevelFilter(tab.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                    levelFilter === tab.id
                      ? tab.id === 'error'
                        ? 'bg-rose-600 text-white'
                        : tab.id === 'warn'
                        ? 'bg-amber-500 text-white'
                        : 'bg-sky-600 text-white'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleRefresh}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>刷新</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyAll()}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1 transition"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>复制全部</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1 transition ${
                  confirmClear
                    ? 'bg-rose-600 border-rose-600 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmClear ? '确认清空' : '清空日志'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowUploadBox((prev) => !prev);
                  if (uploadState === 'success') {
                    setUploadState('idle');
                    setUploadedId('');
                  }
                }}
                className="min-h-[32px] px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 transition shadow-sm"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>上传日志</span>
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="按模块、关键词、路由或报错堆栈筛选..."
              className="w-full min-h-[36px] pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {/* Upload Drawer */}
          {showUploadBox && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800/60 bg-sky-50/70 dark:bg-sky-950/30 p-3 space-y-2">
              <div className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                上传脱敏诊断日志至管理员后台
              </div>
              <textarea
                rows={2}
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="可选：简述发生问题前的操作步骤（例如：点击扫码后黑屏 / 某页面白屏）"
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500 resize-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  将打包最近 {Math.min(logs.length, MAX_CONTEXT_LOGS_FOR_UPLOAD)} 条日志与当前环境信息
                </span>
                <button
                  type="button"
                  onClick={() => void handleUpload()}
                  disabled={uploadState === 'uploading'}
                  className="min-h-[34px] px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 transition"
                >
                  {uploadState === 'uploading' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>上传中...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadState === 'error' ? '重试上传' : '确认上传'}</span>
                    </>
                  )}
                </button>
              </div>

              {uploadState === 'success' && uploadedId && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 rounded-lg px-2.5 py-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="break-all">
                    上传成功，记录编号：<code className="font-mono font-semibold">{uploadedId}</code>
                  </span>
                </div>
              )}

              {uploadState === 'error' && uploadError && (
                <div className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-lg px-2.5 py-1.5">
                  <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="break-words">{uploadError}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Log List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3 space-y-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <Info className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                暂无匹配的运行日志
              </p>
              <p className="text-xs text-slate-400">
                发生异常或关键操作时，系统会自动在此处脱敏记录
              </p>
            </div>
          ) : (
            filteredLogs.map((entry) => {
              const meta = LEVEL_META[entry.level];
              const Icon = meta.icon;
              const isExpanded = expandedId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    className="w-full px-3 py-2.5 text-left flex items-start gap-2.5 hover:bg-slate-100/70 dark:hover:bg-slate-800/80 transition"
                  >
                    <span className="mt-0.5 text-slate-400 shrink-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${meta.badgeClass}`}
                        >
                          <Icon className="w-3 h-3" />
                          {meta.label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {entry.module}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums ml-auto">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 break-words line-clamp-2">
                        {entry.message}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        {formatRouteDisplay(entry.route)}
                      </p>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-3.5 pb-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2 text-[11px] bg-white dark:bg-slate-900/80">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                        <span className="font-mono">
                          {new Date(entry.timestamp).toLocaleString()} · {entry.platform} · v{entry.appVersion}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyOne(entry)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium transition"
                        >
                          <Copy className="w-3 h-3" />
                          <span>复制此条</span>
                        </button>
                      </div>

                      <div className="text-slate-700 dark:text-slate-200 break-words whitespace-pre-wrap bg-slate-50 dark:bg-slate-800/70 rounded-lg p-2.5 font-mono">
                        {entry.message}
                      </div>

                      {entry.stack && (
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500 mb-1">
                            错误堆栈 (Stack Trace)
                          </div>
                          <pre className="text-[10px] leading-relaxed text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/50 rounded-lg p-2.5 overflow-x-auto whitespace-pre-wrap break-all max-h-52">
                            {entry.stack}
                          </pre>
                        </div>
                      )}

                      {entry.componentStack && (
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500 mb-1">
                            组件栈 (Component Stack)
                          </div>
                          <pre className="text-[10px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800/80 rounded-lg p-2.5 overflow-x-auto whitespace-pre-wrap break-all max-h-40">
                            {entry.componentStack}
                          </pre>
                        </div>
                      )}

                      {entry.meta && Object.keys(entry.meta).length > 0 && (
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500 mb-1">
                            附加信息
                          </div>
                          <pre className="text-[10px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2 overflow-x-auto whitespace-pre-wrap break-all max-h-32">
                            {JSON.stringify(entry.meta, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default AppLogsModal;
