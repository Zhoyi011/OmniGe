// client/src/components/common/ErrorBoundary.tsx
import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  ArrowLeft,
  Home,
  RotateCcw,
  RefreshCw,
  Trash2,
  Upload,
  CheckCircle2,
  XCircle,
  Copy,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  getClientLogs,
  recordClientLog,
  uploadClientLogBundle,
} from '../../services/clientLogService';
import {
  MAX_CLIENT_LOG_ENTRIES,
  redactSensitiveText,
} from '../../services/clientLogHelpers';
import {
  commitSmartBack,
  resolveCrashRecoveryTarget,
  resolveSmartBackTarget,
} from '../../utils/navigationHistory';
import { hasLocalAuthSession } from '../../services/identitySnapshot';
import { copyTextWithPermission } from '../../utils/clipboard';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  isLoopBlocked: boolean;
  recoveryTarget: string;
  recoveryIsPredecessor: boolean;
  showStack: boolean;
  uploadStatus: UploadStatus;
  uploadRecordId: string;
  uploadError: string;
  copied: boolean;
}

function detectStoredAuthSession(): boolean {
  if (typeof window === 'undefined') return false;
  if (hasLocalAuthSession()) return true;
  try {
    const authToken = window.localStorage.getItem('authToken');
    if (authToken && authToken.trim().length > 10) return true;
  } catch {
    return false;
  }
  return false;
}

function getCurrentRouterLocation(): { pathname: string; search: string; usesHash: boolean } {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '', usesHash: false };
  }
  const hash = window.location.hash || '';
  if (hash.startsWith('#/')) {
    const raw = hash.slice(1);
    const qIdx = raw.indexOf('?');
    return {
      pathname: qIdx >= 0 ? raw.slice(0, qIdx) : raw,
      search: qIdx >= 0 ? raw.slice(qIdx) : '',
      usesHash: true,
    };
  }
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
    usesHash: false,
  };
}

export class ErrorBoundary extends Component<Props, State> {
  private copiedTimer: number | null = null;

  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    isLoopBlocked: false,
    recoveryTarget: '/',
    recoveryIsPredecessor: false,
    showStack: false,
    uploadStatus: 'idle',
    uploadRecordId: '',
    uploadError: '',
    copied: false,
  };

  public componentWillUnmount() {
    if (this.copiedTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.copiedTimer);
      this.copiedTimer = null;
    }
  }

  public static getDerivedStateFromError(error: Error): Partial<State> {
    const now = Date.now();
    let reloadHistory: number[] = [];
    try {
      const reloadHistoryRaw = sessionStorage.getItem('app_error_reloads');
      reloadHistory = reloadHistoryRaw ? JSON.parse(reloadHistoryRaw) : [];
      if (!Array.isArray(reloadHistory)) reloadHistory = [];
    } catch {
      reloadHistory = [];
    }

    // 过滤 5 秒内的连续崩溃记录
    reloadHistory = reloadHistory.filter((t) => typeof t === 'number' && now - t < 5000);
    reloadHistory.push(now);
    try {
      sessionStorage.setItem('app_error_reloads', JSON.stringify(reloadHistory));
    } catch {
      // ignore storage errors
    }

    const isLoopBlocked = reloadHistory.length >= 3;
    const loc = getCurrentRouterLocation();
    const resolution = resolveCrashRecoveryTarget(
      loc.pathname,
      loc.search,
      detectStoredAuthSession()
    );

    return {
      hasError: true,
      error,
      isLoopBlocked,
      recoveryTarget: resolution.target,
      recoveryIsPredecessor: resolution.isPredecessor,
      uploadStatus: 'idle',
      uploadRecordId: '',
      uploadError: '',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('💥 [ErrorBoundary] 捕获页面组件渲染崩溃:', error, errorInfo);
    recordClientLog({
      level: 'error',
      module: 'ErrorBoundary',
      message: `${error.name || 'Error'}: ${error.message || '组件渲染异常'}`,
      stack: error.stack,
      componentStack: errorInfo?.componentStack || undefined,
      meta: {
        recoveryTarget: this.state.recoveryTarget,
        isLoopBlocked: this.state.isLoopBlocked,
      },
      immediatePersist: true,
    });
    this.setState({ errorInfo });
  }

  private clearReloadCounter = () => {
    try {
      sessionStorage.removeItem('app_error_reloads');
    } catch {
      // ignore
    }
  };

  private resetBoundaryState = () => {
    this.clearReloadCounter();
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      isLoopBlocked: false,
      showStack: false,
      uploadStatus: 'idle',
      uploadRecordId: '',
      uploadError: '',
      copied: false,
    });
  };

  private navigateInAppWithoutReload = (target: string) => {
    const loc = getCurrentRouterLocation();
    if (loc.usesHash) {
      window.location.hash = `#${target.startsWith('/') ? target : `/${target}`}`;
    } else {
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    this.resetBoundaryState();
  };

  private handlePrimaryBack = () => {
    const isAuthed = detectStoredAuthSession();
    const loc = getCurrentRouterLocation();
    const target = this.state.recoveryTarget || (isAuthed ? '/chat' : '/');
    if (this.state.recoveryIsPredecessor) {
      const smartRes = resolveSmartBackTarget(loc.pathname, loc.search, isAuthed, target);
      if (smartRes.target === target) {
        commitSmartBack(smartRes);
      } else {
        commitSmartBack({ target, strategy: 'fallback' });
      }
    } else {
      commitSmartBack({ target, strategy: 'fallback' });
    }
    recordClientLog({
      level: 'info',
      module: 'ErrorBoundary',
      message: `用户触发防崩溃回退 -> ${target} (predecessor=${this.state.recoveryIsPredecessor}, maxLogs=${MAX_CLIENT_LOG_ENTRIES})`,
    });
    this.navigateInAppWithoutReload(target);
  };

  private handleRetryRender = () => {
    this.resetBoundaryState();
  };

  private handleFullReload = () => {
    this.clearReloadCounter();
    window.location.reload();
  };

  private handleClearCache = () => {
    try {
      sessionStorage.clear();
      localStorage.clear();
    } catch {
      // ignore
    }
    window.location.href = '/';
  };

  private handleCopyError = async () => {
    const errText = this.state.error
      ? `${this.state.error.name}: ${this.state.error.message}\n${this.state.error.stack || ''}`
      : '未知渲染异常';
    const compStack = this.state.errorInfo?.componentStack || '';
    const payload = redactSensitiveText(
      [
        '=== 万物阁 OmniGe 渲染异常 ===',
        `路由: ${window.location.pathname}${window.location.search}${window.location.hash}`,
        errText,
        compStack ? `\n组件栈:\n${compStack}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
    const ok = await copyTextWithPermission(payload);
    if (ok) {
      if (this.copiedTimer !== null) {
        window.clearTimeout(this.copiedTimer);
      }
      this.setState({ copied: true });
      this.copiedTimer = window.setTimeout(() => {
        this.copiedTimer = null;
        this.setState({ copied: false });
      }, 2500);
    }
  };

  private handleUploadErrorLogs = async () => {
    if (this.state.uploadStatus === 'uploading') return;
    this.setState({
      uploadStatus: 'uploading',
      uploadError: '',
      uploadRecordId: '',
    });
    try {
      const err = this.state.error;
      const res = await uploadClientLogBundle({
        summary: err
          ? `[ErrorBoundary] ${err.name || 'Error'}: ${err.message || '组件渲染异常'}`
          : '[ErrorBoundary] 页面渲染异常隔离',
        triggerLevel: 'error',
        errorName: err?.name || 'Error',
        errorStack: err?.stack || '',
        componentStack: this.state.errorInfo?.componentStack || '',
        entries: getClientLogs(),
      });
      this.setState({
        uploadStatus: 'success',
        uploadRecordId: res.id,
      });
    } catch (uploadErr) {
      this.setState({
        uploadStatus: 'error',
        uploadError: uploadErr instanceof Error ? uploadErr.message : '上传失败，请稍后重试',
      });
    }
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const {
        error,
        errorInfo,
        isLoopBlocked,
        recoveryIsPredecessor,
        recoveryTarget,
        showStack,
        uploadStatus,
        uploadRecordId,
        uploadError,
        copied,
      } = this.state;

      const primaryLabel = recoveryIsPredecessor ? '返回上一页' : '返回首页';

      return (
        <div className="min-h-[100dvh] bg-slate-950 text-white flex flex-col items-center justify-center p-5 sm:p-6 text-center">
          <div className="w-full max-w-xl bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
            <div className="w-16 h-16 bg-rose-500/15 rounded-2xl border border-rose-500/35 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8 text-rose-400" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                系统防护中 & 渲染异常隔离
              </h2>
              <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
                {isLoopBlocked
                  ? '检测到多次连续渲染报错，已自动阻断重绘死循环以保护您的设备资源。'
                  : '页面局部状态发生异常，系统已将其隔离。您可以优先返回上一页继续使用，无需整页刷新。'}
              </p>
            </div>

            {/* 主要恢复动作：优先非整页刷新回退 */}
            <div className="flex flex-wrap gap-2.5 justify-center">
              <button
                type="button"
                onClick={this.handlePrimaryBack}
                className="min-h-[42px] px-5 py-2.5 bg-sky-600 hover:bg-sky-500 text-white font-semibold rounded-xl shadow-lg transition text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                {recoveryIsPredecessor ? (
                  <ArrowLeft className="w-4 h-4" />
                ) : (
                  <Home className="w-4 h-4" />
                )}
                <span>{primaryLabel}</span>
              </button>

              <button
                type="button"
                onClick={this.handleUploadErrorLogs}
                disabled={uploadStatus === 'uploading' || uploadStatus === 'success'}
                className="min-h-[42px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-70 text-white font-semibold rounded-xl shadow-md transition text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                {uploadStatus === 'uploading' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>正在上传日志...</span>
                  </>
                ) : uploadStatus === 'success' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>日志已上传</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>{uploadStatus === 'error' ? '重试上传日志' : '一键上传错误日志'}</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-slate-400">
              目标路径：<code className="font-mono text-slate-300">{recoveryTarget}</code>
            </p>

            {/* 上报结果提示 */}
            {uploadStatus === 'success' && uploadRecordId && (
              <div className="rounded-xl bg-emerald-950/60 border border-emerald-700/60 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center justify-center gap-2 break-all">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  已自动打包异常堆栈与近期运行日志，记录编号：
                  <code className="font-mono font-semibold ml-1">{uploadRecordId}</code>
                </span>
              </div>
            )}

            {uploadStatus === 'error' && uploadError && (
              <div className="rounded-xl bg-rose-950/60 border border-rose-800/60 px-3.5 py-2.5 text-xs text-rose-200 flex items-start justify-center gap-2 text-left">
                <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="break-words">{uploadError}</span>
              </div>
            )}

            {/* 异常摘要与可展开堆栈 */}
            {error && (
              <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3.5 text-left space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-mono text-rose-300 break-words flex-1 min-w-0">
                    <span className="font-bold text-slate-200 mr-1.5">异常信息:</span>
                    {redactSensitiveText(error.toString())}
                  </div>
                  <button
                    type="button"
                    onClick={() => void this.handleCopyError()}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copied ? '已复制' : '复制'}</span>
                  </button>
                </div>

                {(error.stack || errorInfo?.componentStack) && (
                  <div>
                    <button
                      type="button"
                      onClick={() => this.setState({ showStack: !showStack })}
                      className="text-[11px] text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {showStack ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      <span>{showStack ? '收起错误堆栈' : '查看错误堆栈详情'}</span>
                    </button>

                    {showStack && (
                      <pre className="mt-2 p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[10px] leading-relaxed text-slate-300 overflow-x-auto whitespace-pre-wrap break-all max-h-48">
                        {redactSensitiveText(
                          [error.stack, errorInfo?.componentStack].filter(Boolean).join('\n\n')
                        )}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 次级兜底恢复操作 */}
            <div className="flex flex-wrap gap-2 justify-center pt-1 border-t border-slate-800/80">
              {!isLoopBlocked && (
                <button
                  type="button"
                  onClick={this.handleRetryRender}
                  className="min-h-[36px] px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium rounded-xl text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重试渲染当前页</span>
                </button>
              )}
              <button
                type="button"
                onClick={this.handleFullReload}
                className="min-h-[36px] px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium rounded-xl text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重新加载页面</span>
              </button>
              <button
                type="button"
                onClick={this.handleClearCache}
                className="min-h-[36px] px-3.5 py-1.5 bg-slate-800/60 hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 border border-slate-700 hover:border-rose-800/60 font-medium rounded-xl text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>清除本地缓存并重试</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
