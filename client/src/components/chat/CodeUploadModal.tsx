// client/src/components/chat/CodeUploadModal.tsx
// 聊天室前端代码文件上传弹窗（HTML / CSS / JS 多文件联动上传 + 上传前静态安全扫描）

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  FileCode2,
  Loader2,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  MAX_CODE_FILES,
  MAX_CODE_FILE_BYTES,
  MAX_CODE_TOTAL_BYTES,
  formatCodeBytes,
  getCodeFileType,
  getRiskCategoryLabel,
  getUtf8ByteLength,
  sanitizeCodeFilename,
  scanCodeBundle,
  validateCodeFileSelection,
  type CodeBundleFile,
  type CodeFileKind,
  type SecurityScanResult,
} from '../../utils/codeSandboxHelpers';

interface CodeUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSend: (files: CodeBundleFile[], scan: SecurityScanResult) => Promise<void>;
}

const KIND_BADGE_CLASS: Record<CodeFileKind, string> = {
  html: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200/80 dark:border-orange-800/60',
  css: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/60',
  js: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60',
};

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.readAsText(file, 'utf-8');
  });
}

const CodeUploadModal: React.FC<CodeUploadModalProps> = ({ isOpen, onClose, onSend }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<CodeBundleFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);

  const totalSize = useMemo(
    () => files.reduce((sum, f) => sum + f.size, 0),
    [files]
  );

  const scanResult = useMemo(() => scanCodeBundle(files), [files]);

  const hasHtml = useMemo(() => files.some((f) => f.kind === 'html'), [files]);

  const resetAndClose = useCallback(() => {
    if (isSending) return;
    setFiles([]);
    setSelectionError(null);
    setIsDragging(false);
    onClose();
  }, [isSending, onClose]);

  useEffect(() => {
    if (!isOpen || isSending || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        resetAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSending, resetAndClose]);

  const ingestFileList = useCallback(
    async (incoming: FileList | File[]) => {
      const incomingArr = Array.from(incoming || []);
      if (incomingArr.length === 0) return;
      setSelectionError(null);

      // 合并校验（同名文件按新选文件覆盖）
      const previewMeta: Array<{ name: string; size: number }> = files.map((f) => ({
        name: f.name,
        size: f.size,
      }));

      for (const f of incomingArr) {
        const cleanName = sanitizeCodeFilename(f.name);
        const existingIdx = previewMeta.findIndex(
          (item) => item.name.toLowerCase() === cleanName.toLowerCase()
        );
        if (existingIdx >= 0) {
          previewMeta[existingIdx] = { name: cleanName, size: f.size };
        } else {
          previewMeta.push({ name: cleanName, size: f.size });
        }
      }

      const check = validateCodeFileSelection(previewMeta);
      if (!check.ok) {
        setSelectionError(check.error || '文件校验失败');
        toast.error(check.error || '文件校验失败');
        return;
      }

      setIsReading(true);
      try {
        const readEntries: CodeBundleFile[] = [];
        for (const f of incomingArr) {
          const cleanName = sanitizeCodeFilename(f.name);
          const kind = getCodeFileType(cleanName);
          if (!kind) {
            throw new Error(`不支持的文件类型「${f.name}」`);
          }
          if (f.size > MAX_CODE_FILE_BYTES) {
            throw new Error(`文件「${f.name}」超过单文件 1MB 上限`);
          }
          const content = await readFileAsText(f);
          const byteSize = Math.max(f.size, getUtf8ByteLength(content));
          if (byteSize > MAX_CODE_FILE_BYTES) {
            throw new Error(`文件「${f.name}」UTF-8 体积超过 1MB 上限`);
          }
          readEntries.push({
            name: cleanName,
            kind,
            size: byteSize,
            content,
          });
        }

        setFiles((prev) => {
          const next = [...prev];
          for (const entry of readEntries) {
            const idx = next.findIndex(
              (item) => item.name.toLowerCase() === entry.name.toLowerCase()
            );
            if (idx >= 0) next[idx] = entry;
            else next.push(entry);
          }
          return next.slice(0, MAX_CODE_FILES);
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '读取代码文件失败';
        setSelectionError(msg);
        toast.error(msg);
      } finally {
        setIsReading(false);
      }
    },
    [files]
  );

  const handleRemoveFile = (name: string) => {
    setFiles((prev) => prev.filter((f) => f.name !== name));
    setSelectionError(null);
  };

  const handleSubmit = async () => {
    if (files.length === 0 || isSending || isReading) return;
    const finalCheck = validateCodeFileSelection(files);
    if (!finalCheck.ok) {
      setSelectionError(finalCheck.error || '文件校验失败');
      toast.error(finalCheck.error || '文件校验失败');
      return;
    }

    const finalScan = scanCodeBundle(files);
    if (!finalScan.safe) {
      toast.error(`检测到 ${finalScan.findings.length} 项高危代码模式，已拦截上传`);
      return;
    }

    setIsSending(true);
    try {
      await onSend(files, finalScan);
      setFiles([]);
      setSelectionError(null);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发送代码文件失败');
    } finally {
      setIsSending(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const usagePct = Math.min(100, Math.round((totalSize / MAX_CODE_TOTAL_BYTES) * 100));

  return createPortal(
    <div
      className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-label="上传前端代码文件"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0">
              <Code2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                上传前端代码文件
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                支持 .html / .htm / .css / .js · 最多 5 个 · 单文件 1MB / 总计 5MB
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={isSending}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体滚动区 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* 文件选择/拖拽区 */}
          <input
            ref={inputRef}
            type="file"
            accept=".html,.htm,.css,.js,text/html,text/css,text/javascript,application/javascript"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) {
                void ingestFileList(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files) {
                void ingestFileList(e.dataTransfer.files);
              }
            }}
            disabled={isReading || isSending || files.length >= MAX_CODE_FILES}
            className={`w-full rounded-xl border-2 border-dashed px-4 py-5 flex flex-col items-center justify-center gap-1.5 text-center transition ${
              isDragging
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {isReading ? (
              <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
            ) : (
              <Upload className="w-6 h-6 text-emerald-500" />
            )}
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {files.length >= MAX_CODE_FILES
                ? `已达上限（${MAX_CODE_FILES} 个文件）`
                : '点击选择或拖拽代码文件到这里'}
            </span>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              可同时选择 index.html + style.css + app.js 合并为一条沙箱消息
            </span>
          </button>

          {/* 选择错误提示 */}
          {selectionError && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>{selectionError}</span>
            </div>
          )}

          {/* 已选文件列表 */}
          {files.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  已选择 {files.length} / {MAX_CODE_FILES} 个文件
                </span>
                <span>
                  {formatCodeBytes(totalSize)} / {formatCodeBytes(MAX_CODE_TOTAL_BYTES)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    usagePct > 85 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${usagePct}%` }}
                />
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                {files.map((file) => {
                  const fileIssues = scanResult.findings.filter((f) => f.file === file.name);
                  return (
                    <div
                      key={file.name}
                      className="flex items-center gap-2.5 px-3 py-2 bg-white dark:bg-slate-900"
                    >
                      <FileCode2
                        className={`w-4 h-4 shrink-0 ${
                          fileIssues.length > 0 ? 'text-rose-500' : 'text-slate-400'
                        }`}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                            {file.name}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${KIND_BADGE_CLASS[file.kind]}`}
                          >
                            {file.kind}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                          <span>{formatCodeBytes(file.size)}</span>
                          {fileIssues.length > 0 ? (
                            <span className="text-rose-600 dark:text-rose-400 font-medium">
                              命中 {fileIssues.length} 项风险
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                              <CheckCircle2 className="w-3 h-3" />
                              扫描通过
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(file.name)}
                        disabled={isSending}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition shrink-0"
                        title={`移除 ${file.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {!hasHtml && scanResult.safe && (
                <div className="text-[11px] text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 rounded-xl px-3 py-2">
                  提示：当前未包含 HTML 文件，发送后仍可查看源码，点击「运行」时会提供空白沙箱容器预览（建议搭配 index.html 使用）。
                </div>
              )}
            </div>
          )}

          {/* 安全扫描结果 */}
          {files.length > 0 && !scanResult.safe && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/35 p-3 space-y-2">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs font-bold">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  安全扫描拦截：发现 {scanResult.findings.length} 项高危模式，请移除或修改后再上传
                </span>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {scanResult.findings.map((finding, idx) => (
                  <div
                    key={`${finding.file}-${finding.line}-${finding.ruleId}-${idx}`}
                    className="rounded-lg bg-white/80 dark:bg-slate-900/80 border border-rose-200/70 dark:border-rose-900/60 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-rose-700 dark:text-rose-300 truncate">
                        {finding.file} : L{finding.line}
                      </span>
                      <span className="text-[10px] text-rose-500 shrink-0">
                        {getRiskCategoryLabel(finding.category)}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">{finding.label}</p>
                    <code className="block mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {finding.snippet}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          )}

          {files.length > 0 && scanResult.safe && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>静态安全扫描通过 · 运行时将强制启用无权限沙箱与严格 CSP 策略</span>
            </div>
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 shrink-0 safe-bottom">
          <button
            type="button"
            onClick={resetAndClose}
            disabled={isSending}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={files.length === 0 || !scanResult.safe || isReading || isSending}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-95 active:scale-95 transition flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {isSending ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>发送中...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>发送代码卡片</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default CodeUploadModal;
