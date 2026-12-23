// client/src/components/chat/CodeBundleCard.tsx
// 聊天气泡内轻量化「前端代码卡片」：默认零 iframe 开销、按需源码高亮、严格沙箱运行、单活协调与滚出销毁

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Maximize2,
  Monitor,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Tablet,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { copyTextWithPermission } from '../../utils/clipboard';
import {
  CODE_SANDBOX_ATTR,
  buildSandboxedHtml,
  formatCodeBytes,
  getRiskCategoryLabel,
  highlightCodeLine,
  sanitizeCodeFilename,
  scanCodeBundle,
  type CodeBundlePayload,
  type CodeFileKind,
  type CodeHighlightToken,
} from '../../utils/codeSandboxHelpers';

interface CodeBundleCardProps {
  bundle: CodeBundlePayload;
  instanceId: string;
  roomKey?: string;
}

// 聊天室内全局单活沙箱协调器：同时最多允许 1 个运行中的沙箱 iframe
let currentActiveSandboxId: string | null = null;
const sandboxSubscribers = new Set<(activeId: string | null) => void>();

function claimActiveSandbox(id: string) {
  currentActiveSandboxId = id;
  sandboxSubscribers.forEach((fn) => fn(currentActiveSandboxId));
}

function releaseActiveSandbox(id: string) {
  if (currentActiveSandboxId === id) {
    currentActiveSandboxId = null;
    sandboxSubscribers.forEach((fn) => fn(null));
  }
}

const KIND_BADGE_CLASS: Record<CodeFileKind, string> = {
  html: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200/80 dark:border-orange-800/60',
  css: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/60',
  js: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60',
};

const TOKEN_CLASS: Record<CodeHighlightToken['type'], string> = {
  plain: 'text-slate-100',
  comment: 'text-slate-400 italic',
  string: 'text-emerald-300',
  keyword: 'text-sky-300 font-semibold',
  tag: 'text-rose-300',
  attr: 'text-amber-200',
  number: 'text-violet-300',
};

type PreviewViewportMode = 'desktop' | 'tablet' | 'mobile';

function triggerBlobDownload(filename: string, content: string, mime: string): boolean {
  try {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeCodeFilename(filename);
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // 延长回收延迟，避免 iOS Safari / 安卓 WebView 下载管理器尚未读取 Blob 即失效
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
}

const CodeBundleCard: React.FC<CodeBundleCardProps> = ({
  bundle,
  instanceId,
  roomKey = '',
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [showSource, setShowSource] = useState(false);
  const [showRiskDetails, setShowRiskDetails] = useState(false);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewportMode, setViewportMode] = useState<PreviewViewportMode>('desktop');
  const [sandboxKey, setSandboxKey] = useState(0);
  const [sandboxSrcDoc, setSandboxSrcDoc] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 渲染前强制重新执行静态扫描
  const scanResult = useMemo(() => scanCodeBundle(bundle.files), [bundle.files]);
  const hasHtmlFile = useMemo(
    () => bundle.files.some((f) => f.kind === 'html'),
    [bundle.files]
  );
  const fileKinds = useMemo(() => {
    const set = new Set<CodeFileKind>();
    bundle.files.forEach((f) => set.add(f.kind));
    return Array.from(set);
  }, [bundle.files]);

  const safeActiveIndex =
    activeFileIndex >= 0 && activeFileIndex < bundle.files.length ? activeFileIndex : 0;
  const activeFile = bundle.files[safeActiveIndex];

  const stopAndDestroySandbox = useCallback(() => {
    setIsRunning(false);
    setIsFullscreen(false);
    setSandboxSrcDoc('');
    releaseActiveSandbox(instanceId);
  }, [instanceId]);

  // 订阅单活协调器：有其他卡片开始运行时立即销毁本卡片的 iframe
  useEffect(() => {
    const listener = (activeId: string | null) => {
      if (activeId !== instanceId) {
        setIsRunning((prev) => {
          if (prev) {
            setIsFullscreen(false);
            setSandboxSrcDoc('');
          }
          return false;
        });
      }
    };
    sandboxSubscribers.add(listener);
    return () => {
      sandboxSubscribers.delete(listener);
      releaseActiveSandbox(instanceId);
    };
  }, [instanceId]);

  // 切换房间时立即销毁 iframe
  const prevRoomKeyRef = useRef(roomKey);
  useEffect(() => {
    if (prevRoomKeyRef.current !== roomKey) {
      prevRoomKeyRef.current = roomKey;
      stopAndDestroySandbox();
    }
  }, [roomKey, stopAndDestroySandbox]);

  // 卡片滚出可视区时自动销毁内联沙箱（全屏预览时除外）
  useEffect(() => {
    if (!isRunning || isFullscreen || typeof IntersectionObserver === 'undefined') return;
    const el = cardRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry && !entry.isIntersecting) {
          stopAndDestroySandbox();
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isFullscreen, isRunning, stopAndDestroySandbox]);

  // 全屏预览支持 Esc 关闭并锁定底层滚动（兼容桌面 / Tauri / 移动端）
  useEffect(() => {
    if (!isFullscreen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        stopAndDestroySandbox();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, stopAndDestroySandbox]);

  const handleRun = () => {
    if (!scanResult.safe) {
      setShowRiskDetails(true);
      toast.error('该代码未通过安全检测，已禁止运行');
      return;
    }
    if (isRunning) {
      stopAndDestroySandbox();
      return;
    }
    const built = buildSandboxedHtml(bundle.files);
    claimActiveSandbox(instanceId);
    setSandboxSrcDoc(built.html);
    setSandboxKey((k) => k + 1);
    setIsRunning(true);
    if (built.usedFallbackContainer) {
      toast('未检测到 HTML 文件，已在空白沙箱容器中预览');
    }
  };

  const handleRefresh = () => {
    if (!scanResult.safe || !isRunning) return;
    const built = buildSandboxedHtml(bundle.files);
    setSandboxSrcDoc(built.html);
    setSandboxKey((k) => k + 1);
  };

  const handleCopy = async () => {
    const targetText =
      showSource && activeFile
        ? activeFile.content
        : bundle.files.map((f) => `/* === ${f.name} === */\n${f.content}`).join('\n\n');
    const ok = await copyTextWithPermission(targetText);
    if (ok) {
      const key = showSource && activeFile ? activeFile.name : 'all';
      setCopiedKey(key);
      toast.success(showSource && activeFile ? `已复制 ${activeFile.name}` : '已复制全部代码');
      window.setTimeout(() => setCopiedKey(null), 1500);
    } else {
      toast.error('当前环境不支持自动复制，请展开源码手动复制');
    }
  };

  const handleDownload = () => {
    if (showSource && activeFile) {
      const mime =
        activeFile.kind === 'html'
          ? 'text/html'
          : activeFile.kind === 'css'
            ? 'text/css'
            : 'text/javascript';
      const ok = triggerBlobDownload(activeFile.name, activeFile.content, mime);
      if (!ok) {
        toast.error('当前客户端不支持直接下载，请点击「复制」保存源码');
      }
      return;
    }
    const built = buildSandboxedHtml(bundle.files);
    const outName = bundle.title.toLowerCase().endsWith('.html') || bundle.title.toLowerCase().endsWith('.htm')
      ? bundle.title
      : `${bundle.title}.html`;
    const ok = triggerBlobDownload(outName, built.html, 'text/html');
    if (ok) {
      toast.success(`已导出拼装预览文件：${outName}`);
    } else {
      toast.error('当前客户端不支持直接下载，请点击「复制」保存源码');
    }
  };

  // 按需计算语法高亮行（默认未展开源码时零开销）
  const activeLines = useMemo(() => {
    if (!showSource || !activeFile) return [];
    const rawLines = activeFile.content.split(/\r?\n/);
    return rawLines.slice(0, 600);
  }, [activeFile, showSource]);

  const totalLineCount = useMemo(() => {
    if (!showSource || !activeFile) return 0;
    return activeFile.content.split(/\r?\n/).length;
  }, [activeFile, showSource]);

  const previewWidthClass =
    viewportMode === 'mobile'
      ? 'w-[390px] max-w-full'
      : viewportMode === 'tablet'
        ? 'w-[768px] max-w-full'
        : 'w-full';

  return (
    <div
      ref={cardRef}
      className="w-[min(320px,100%)] sm:w-[380px] max-w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 shadow-sm overflow-hidden text-left"
    >
      {/* 头部摘要区（轻量，无 iframe，无源码 DOM） */}
      <div className="px-3.5 py-3 flex items-start gap-2.5 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-700/60">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            scanResult.safe
              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white'
              : 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300'
          }`}
        >
          <Code2 className="w-5 h-5" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
              {bundle.title}
            </p>
            <span className="text-[10px] font-medium text-slate-400 shrink-0">
              {formatCodeBytes(bundle.totalSize)}
            </span>
          </div>

          <div className="flex items-center flex-wrap gap-1 mt-1.5">
            {fileKinds.map((kind) => (
              <span
                key={kind}
                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border leading-none ${KIND_BADGE_CLASS[kind]}`}
              >
                {kind}
              </span>
            ))}
            <span className="text-[10px] text-slate-500 dark:text-slate-400 ml-0.5">
              {bundle.files.length} 个文件
            </span>
            {scanResult.safe ? (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 ml-auto">
                <ShieldCheck className="w-3 h-3" />
                安全
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setShowRiskDetails((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400 ml-auto hover:underline"
              >
                <ShieldAlert className="w-3 h-3" />
                已拦截 ({scanResult.findings.length})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 文件名标签预览（仅文件名，不包含源码） */}
      <div className="px-3 py-2 flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
        {bundle.files.map((f, idx) => (
          <button
            key={`${f.name}-${idx}`}
            type="button"
            onClick={() => {
              setActiveFileIndex(idx);
              setShowSource(true);
            }}
            className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition max-w-full truncate"
            title={`点击查看 ${f.name}`}
          >
            {f.name}
          </button>
        ))}
      </div>

      {/* 安全警示区 */}
      {!scanResult.safe && (
        <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200/70 dark:border-rose-900/60 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              检测到高危模式，已禁用沙箱运行
            </span>
            <button
              type="button"
              onClick={() => setShowRiskDetails((v) => !v)}
              className="text-[10px] text-rose-600 dark:text-rose-400 flex items-center gap-0.5 shrink-0"
            >
              {showRiskDetails ? '收起' : '详情'}
              {showRiskDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
          {showRiskDetails && (
            <div className="max-h-32 overflow-y-auto space-y-1 pr-0.5">
              {scanResult.findings.map((finding, idx) => (
                <div
                  key={`${finding.file}-${finding.line}-${idx}`}
                  className="text-[10px] rounded bg-white/80 dark:bg-slate-900/80 px-2 py-1 text-rose-800 dark:text-rose-200"
                >
                  <span className="font-semibold">
                    {finding.file}:L{finding.line}
                  </span>{' '}
                  · {getRiskCategoryLabel(finding.category)} — {finding.label}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 操作栏 */}
      <div className="px-2.5 py-2 flex items-center flex-wrap gap-1.5 bg-white dark:bg-slate-900">
        <button
          type="button"
          onClick={handleRun}
          disabled={!scanResult.safe}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition ${
            !scanResult.safe
              ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
              : isRunning
                ? 'bg-rose-500 text-white hover:bg-rose-600'
                : 'bg-emerald-500 text-white hover:bg-emerald-600'
          }`}
          title={
            !scanResult.safe
              ? '代码未通过安全扫描，已禁止运行'
              : !hasHtmlFile
                ? '在空白沙箱容器中预览 CSS / JS'
                : '在隔离沙箱中运行预览'
          }
        >
          {isRunning ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
          <span>{isRunning ? '停止' : '运行'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSource((v) => !v)}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 border transition ${
            showSource
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <Code2 className="w-3 h-3" />
          <span>{showSource ? '收起源码' : '查看源码'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1 transition"
          title="复制代码"
        >
          {copiedKey ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
          <span>复制</span>
        </button>

        <button
          type="button"
          onClick={handleDownload}
          className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1 transition"
          title={showSource ? '下载当前文件' : '下载拼装后的单文件 HTML'}
        >
          <Download className="w-3 h-3" />
          <span>下载</span>
        </button>
      </div>

      {/* 按需展开的源码查看器 */}
      {showSource && activeFile && (
        <div className="border-t border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100">
          {bundle.files.length > 1 && (
            <div className="flex items-center gap-1 px-2 pt-2 overflow-x-auto scrollbar-none border-b border-slate-800">
              {bundle.files.map((file, idx) => (
                <button
                  key={`${file.name}-${idx}`}
                  type="button"
                  onClick={() => setActiveFileIndex(idx)}
                  className={`px-2.5 py-1.5 text-[11px] font-mono rounded-t-lg whitespace-nowrap transition shrink-0 ${
                    idx === safeActiveIndex
                      ? 'bg-slate-900 text-emerald-300 border-t border-x border-slate-700'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {file.name}
                </button>
              ))}
            </div>
          )}
          <div className="max-h-72 overflow-auto p-3 font-mono text-[11px] leading-relaxed">
            <pre className="m-0 min-w-max">
              {activeLines.map((line, lineIdx) => {
                const tokens =
                  line.length > 500
                    ? [{ type: 'plain' as const, text: line }]
                    : highlightCodeLine(line, activeFile.kind);
                return (
                  <div key={lineIdx} className="flex">
                    <span className="w-8 pr-2.5 text-right select-none text-slate-600 shrink-0">
                      {lineIdx + 1}
                    </span>
                    <span className="whitespace-pre">
                      {tokens.map((tok, tIdx) => (
                        <span key={tIdx} className={TOKEN_CLASS[tok.type]}>
                          {tok.text}
                        </span>
                      ))}
                    </span>
                  </div>
                );
              })}
            </pre>
            {totalLineCount > activeLines.length && (
              <div className="mt-2 pt-2 border-t border-slate-800 text-[10px] text-slate-400">
                仅显示前 {activeLines.length} 行（共 {totalLineCount} 行），可点击「下载」查看完整文件。
              </div>
            )}
          </div>
        </div>
      )}

      {/* 内联沙箱预览区（仅在点击「运行」且非全屏时创建 iframe） */}
      {isRunning && !isFullscreen && scanResult.safe && sandboxSrcDoc && (
        <div className="border-t border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950">
          <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-slate-200/70 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300">
            <span className="font-medium truncate flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-500 shrink-0" />
              隔离沙箱运行中
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleRefresh}
                className="p-1 rounded hover:bg-slate-300/70 dark:hover:bg-slate-700 transition"
                title="刷新沙箱"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                className="p-1 rounded hover:bg-slate-300/70 dark:hover:bg-slate-700 transition"
                title="全屏预览"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={stopAndDestroySandbox}
                className="p-1 rounded hover:bg-rose-200/80 hover:text-rose-700 dark:hover:bg-rose-900/50 transition"
                title="关闭并销毁沙箱"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="w-full h-[280px] sm:h-[320px] bg-white">
            <iframe
              key={sandboxKey}
              title={`前端代码沙箱预览 - ${bundle.title}`}
              sandbox={CODE_SANDBOX_ATTR}
              referrerPolicy="no-referrer"
              srcDoc={sandboxSrcDoc}
              className="w-full h-full border-0 bg-white block"
            />
          </div>
        </div>
      )}

      {/* 全屏自适应沙箱预览弹窗 */}
      {isRunning &&
        isFullscreen &&
        scanResult.safe &&
        sandboxSrcDoc &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex flex-col bg-slate-950/90 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={`全屏沙箱预览 - ${bundle.title}`}
          >
            <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-[max(0.625rem,env(safe-area-inset-top,0px))] pb-2.5 bg-slate-900 border-b border-slate-800 text-slate-100 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs sm:text-sm font-semibold truncate">{bundle.title}</span>
                <span className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800/70">
                  严格沙箱隔离
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div className="hidden sm:flex items-center p-0.5 rounded-lg bg-slate-800 border border-slate-700">
                  <button
                    type="button"
                    onClick={() => setViewportMode('mobile')}
                    className={`p-1.5 rounded-md transition ${
                      viewportMode === 'mobile' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                    title="手机视口 (390px)"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewportMode('tablet')}
                    className={`p-1.5 rounded-md transition ${
                      viewportMode === 'tablet' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                    title="平板视口 (768px)"
                  >
                    <Tablet className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewportMode('desktop')}
                    className={`p-1.5 rounded-md transition ${
                      viewportMode === 'desktop' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                    title="桌面自适应"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleRefresh}
                  className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1 transition"
                  title="刷新沙箱"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">刷新</span>
                </button>
                <button
                  type="button"
                  onClick={stopAndDestroySandbox}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1 transition"
                  title="关闭并销毁沙箱"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>关闭</span>
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] overflow-auto">
              <div
                className={`${previewWidthClass} h-full bg-white rounded-xl overflow-hidden shadow-2xl border border-slate-700 transition-all`}
              >
                <iframe
                  key={`fs-${sandboxKey}`}
                  title={`全屏沙箱预览 - ${bundle.title}`}
                  sandbox={CODE_SANDBOX_ATTR}
                  referrerPolicy="no-referrer"
                  srcDoc={sandboxSrcDoc}
                  className="w-full h-full border-0 bg-white block"
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default CodeBundleCard;
