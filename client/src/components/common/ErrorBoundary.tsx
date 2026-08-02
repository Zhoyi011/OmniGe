// client/src/components/common/ErrorBoundary.tsx
import React, { Component, ErrorInfo, ReactNode } from 'react';
import MaintenancePage from './MaintenancePage';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  isLoopBlocked: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    isLoopBlocked: false
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    // 检查刷新死循环频次 (5秒内超过3次)
    const now = Date.now();
    const reloadHistoryRaw = sessionStorage.getItem('app_error_reloads');
    let reloadHistory: number[] = reloadHistoryRaw ? JSON.parse(reloadHistoryRaw) : [];

    // 过滤5秒内的记录
    reloadHistory = reloadHistory.filter(t => now - t < 5000);
    reloadHistory.push(now);
    sessionStorage.setItem('app_error_reloads', JSON.stringify(reloadHistory));

    const isLoopBlocked = reloadHistory.length >= 3;

    return {
      hasError: true,
      error,
      isLoopBlocked
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('💥 [ErrorBoundary] 捕获页面组件渲染崩溃:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReset = () => {
    sessionStorage.removeItem('app_error_reloads');
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      isLoopBlocked: false
    });
    window.location.reload();
  };

  private handleClearCache = () => {
    sessionStorage.clear();
    localStorage.clear();
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center">
          <div className="w-20 h-20 bg-rose-500/20 rounded-3xl border border-rose-500/40 flex items-center justify-center mb-6 shadow-xl">
            <span className="text-4xl">🛡️</span>
          </div>

          <h2 className="text-2xl font-bold mb-3">系统防护中 & 渲染异常隔离</h2>

          <p className="text-slate-300 max-w-md mb-6 text-sm leading-relaxed">
            {this.state.isLoopBlocked
              ? '检测到多次连续刷新报错！系统已自动阻断死循环重绘，保护您的浏览器与系统资源。'
              : '系统检测到页面组件临时状态异常，已为您隔离并防止白屏死循环。'}
          </p>

          {this.state.error && (
            <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4 mb-6 max-w-lg w-full text-left overflow-x-auto text-xs font-mono text-rose-300">
              <p className="font-bold text-slate-200 mb-1">异常信息:</p>
              <p>{this.state.error.toString()}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-3 justify-center">
            <button
              onClick={this.handleReset}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-xl shadow-lg transition duration-200 text-sm flex items-center gap-2"
            >
              <span>重新加载页面</span>
            </button>
            <button
              onClick={this.handleClearCache}
              className="px-5 py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium rounded-xl border border-slate-600 transition duration-200 text-sm"
            >
              清除本地缓存并重试
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
