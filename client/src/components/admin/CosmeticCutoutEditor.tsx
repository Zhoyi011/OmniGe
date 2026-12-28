// client/src/components/admin/CosmeticCutoutEditor.tsx
// 智能抠图 + 手动精修编辑器（仅在打开时按需初始化离屏 Canvas，关闭后释放像素缓冲区）

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Hand,
  Loader2,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  applyBrushCircle,
  applyRegionMode,
  createHistoryStack,
  floodFillRegionMask,
  pushHistory,
  redoHistory,
  smartRemoveWhiteBackground,
  undoHistory,
  type HistoryStack,
} from '../../utils/canvasCutoutHelpers';

interface CosmeticCutoutEditorProps {
  isOpen: boolean;
  sourceUrl: string;
  onClose: () => void;
  onApplyBlob: (blob: Blob, previewDataUrl: string) => void;
}

type ToolMode = 'eraser' | 'wand' | 'pan';
type BrushOp = 'erase' | 'restore';
type PreviewBg = 'checker' | 'light' | 'dark';

const MAX_EDIT_DIMENSION = 1000;
const MAX_UNDO_STEPS = 12;

export const CosmeticCutoutEditor: React.FC<CosmeticCutoutEditorProps> = ({
  isOpen,
  sourceUrl,
  onClose,
  onApplyBlob,
}) => {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalPixelsRef = useRef<Uint8ClampedArray | null>(null);
  const fullImageRef = useRef<HTMLImageElement | null>(null);
  const workSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const historyRef = useRef<HistoryStack<Uint8ClampedArray> | null>(null);
  const isDrawingRef = useRef(false);
  const strokeDirtyRef = useRef(false);
  const lastPanPointRef = useRef<{ x: number; y: number } | null>(null);
  const draftStrokePixelsRef = useRef<Uint8ClampedArray | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tool, setTool] = useState<ToolMode>('eraser');
  const [brushOp, setBrushOp] = useState<BrushOp>('erase');
  const [brushSize, setBrushSize] = useState<number>(28);
  const [tolerance, setTolerance] = useState<number>(28);
  const [feather, setFeather] = useState<number>(35);
  const [previewBg, setPreviewBg] = useState<PreviewBg>('checker');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });
  const [smartPreviewActive, setSmartPreviewActive] = useState(false);
  const [smartStats, setSmartStats] = useState<{ removed: number; feathered: number } | null>(null);
  const [exporting, setExporting] = useState(false);

  const syncHistoryMeta = useCallback(() => {
    const stack = historyRef.current;
    setHistoryMeta({
      canUndo: Boolean(stack && stack.past.length > 0),
      canRedo: Boolean(stack && stack.future.length > 0),
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exporting, isOpen, onClose]);

  const renderPixelsToCanvas = useCallback((pixels: Uint8ClampedArray) => {
    const canvas = displayCanvasRef.current;
    const { width, height } = workSizeRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const imageData = new ImageData(new Uint8ClampedArray(pixels), width, height);
    ctx.putImageData(imageData, 0, 0);
  }, []);

  const cleanupBuffers = useCallback(() => {
    originalPixelsRef.current = null;
    historyRef.current = null;
    draftStrokePixelsRef.current = null;
    fullImageRef.current = null;
    workSizeRef.current = { width: 0, height: 0 };
    isDrawingRef.current = false;
    strokeDirtyRef.current = false;
  }, []);

  useEffect(() => {
    if (!isOpen || !sourceUrl) {
      cleanupBuffers();
      return;
    }

    let cancelled = false;
    const img = new Image();
    if (!sourceUrl.startsWith('data:') && !sourceUrl.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setLoadError(null);
      setSmartPreviewActive(false);
      setSmartStats(null);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      img.src = sourceUrl;
    });
    img.onload = () => {
      if (cancelled) return;
      try {
        const naturalW = img.naturalWidth || img.width || 1000;
        const naturalH = img.naturalHeight || img.height || 1000;
        const scale = Math.min(1, MAX_EDIT_DIMENSION / Math.max(naturalW, naturalH));
        const width = Math.max(1, Math.round(naturalW * scale));
        const height = Math.max(1, Math.round(naturalH * scale));

        const offscreen = document.createElement('canvas');
        offscreen.width = width;
        offscreen.height = height;
        const ctx = offscreen.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          throw new Error('当前环境无法创建 Canvas 绘图上下文');
        }
        ctx.drawImage(img, 0, 0, width, height);
        const rawData = ctx.getImageData(0, 0, width, height).data;
        const originalCopy = new Uint8ClampedArray(rawData);

        fullImageRef.current = img;
        originalPixelsRef.current = originalCopy;
        workSizeRef.current = { width, height };
        historyRef.current = createHistoryStack(new Uint8ClampedArray(originalCopy), MAX_UNDO_STEPS);

        renderPixelsToCanvas(originalCopy);
        syncHistoryMeta();
        setLoading(false);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? `图片读取失败（可能是跨域 CORS 限制）：${err.message}`
            : '无法读取图片像素数据'
        );
        setLoading(false);
      }
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError('无法加载该图片，请确认 Cloudinary 链接可访问且允许跨域');
      setLoading(false);
    };

    return () => {
      cancelled = true;
      cleanupBuffers();
    };
  }, [cleanupBuffers, isOpen, renderPixelsToCanvas, sourceUrl, syncHistoryMeta]);

  const handleRunSmartCutout = () => {
    const stack = historyRef.current;
    const orig = originalPixelsRef.current;
    const { width, height } = workSizeRef.current;
    if (!stack || !orig || width <= 0 || height <= 0) return;

    const result = smartRemoveWhiteBackground(orig, width, height, {
      tolerance,
      feather,
    });
    draftStrokePixelsRef.current = result.output;
    renderPixelsToCanvas(result.output);
    setSmartPreviewActive(true);
    setSmartStats({ removed: result.removedCount, feathered: result.featheredCount });
  };

  const handleAcceptSmartCutout = () => {
    const stack = historyRef.current;
    const draft = draftStrokePixelsRef.current;
    if (!stack || !draft) return;
    historyRef.current = pushHistory(stack, new Uint8ClampedArray(draft));
    draftStrokePixelsRef.current = null;
    setSmartPreviewActive(false);
    setSmartStats(null);
    syncHistoryMeta();
    toast.success('已采用智能抠图结果，可继续用橡皮或魔棒精修');
  };

  const handleKeepOriginalPreview = () => {
    const stack = historyRef.current;
    draftStrokePixelsRef.current = null;
    setSmartPreviewActive(false);
    setSmartStats(null);
    if (stack) {
      renderPixelsToCanvas(stack.present);
    }
  };

  const handleUndo = () => {
    const stack = historyRef.current;
    if (!stack || stack.past.length === 0) return;
    const next = undoHistory(stack);
    historyRef.current = next;
    renderPixelsToCanvas(next.present);
    syncHistoryMeta();
  };

  const handleRedo = () => {
    const stack = historyRef.current;
    if (!stack || stack.future.length === 0) return;
    const next = redoHistory(stack);
    historyRef.current = next;
    renderPixelsToCanvas(next.present);
    syncHistoryMeta();
  };

  const handleReset = () => {
    const orig = originalPixelsRef.current;
    const stack = historyRef.current;
    if (!orig || !stack) return;
    draftStrokePixelsRef.current = null;
    setSmartPreviewActive(false);
    setSmartStats(null);
    historyRef.current = pushHistory(stack, new Uint8ClampedArray(orig));
    renderPixelsToCanvas(orig);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    syncHistoryMeta();
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (loading || loadError || smartPreviewActive) return;

    if (tool === 'pan' || e.button === 1) {
      isDrawingRef.current = true;
      lastPanPointRef.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const pt = getCanvasPoint(e);
    const stack = historyRef.current;
    const orig = originalPixelsRef.current;
    const { width, height } = workSizeRef.current;
    if (!pt || !stack || !orig) return;

    if (tool === 'wand') {
      const sourceForMatch = brushOp === 'restore' ? orig : stack.present;
      const mask = floodFillRegionMask(sourceForMatch, width, height, pt.x, pt.y, tolerance);
      const nextBuf = new Uint8ClampedArray(stack.present);
      const changed = applyRegionMode(nextBuf, orig, mask, brushOp);
      if (changed > 0) {
        historyRef.current = pushHistory(stack, nextBuf);
        renderPixelsToCanvas(nextBuf);
        syncHistoryMeta();
      }
      return;
    }

    // 橡皮 / 还原笔刷
    isDrawingRef.current = true;
    strokeDirtyRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    const working = new Uint8ClampedArray(stack.present);
    const changed = applyBrushCircle(working, orig, width, height, pt.x, pt.y, brushSize / 2, brushOp);
    if (changed > 0) strokeDirtyRef.current = true;
    draftStrokePixelsRef.current = working;
    renderPixelsToCanvas(working);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;

    if (tool === 'pan' || !draftStrokePixelsRef.current) {
      const last = lastPanPointRef.current;
      if (last) {
        const dx = e.clientX - last.x;
        const dy = e.clientY - last.y;
        setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
        lastPanPointRef.current = { x: e.clientX, y: e.clientY };
      }
      return;
    }

    const pt = getCanvasPoint(e);
    const orig = originalPixelsRef.current;
    const { width, height } = workSizeRef.current;
    if (!pt || !orig || !draftStrokePixelsRef.current) return;

    const changed = applyBrushCircle(
      draftStrokePixelsRef.current,
      orig,
      width,
      height,
      pt.x,
      pt.y,
      brushSize / 2,
      brushOp
    );
    if (changed > 0) {
      strokeDirtyRef.current = true;
      renderPixelsToCanvas(draftStrokePixelsRef.current);
    }
  };

  const finishPointer = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPanPointRef.current = null;
    if (draftStrokePixelsRef.current && strokeDirtyRef.current && historyRef.current) {
      historyRef.current = pushHistory(historyRef.current, draftStrokePixelsRef.current);
      syncHistoryMeta();
    }
    draftStrokePixelsRef.current = null;
    strokeDirtyRef.current = false;
  };

  const handleExportPng = () => {
    const canvas = displayCanvasRef.current;
    const stack = historyRef.current;
    if (!canvas || !stack) return;
    if (smartPreviewActive) {
      toast.error('请先点击「采用抠图」或「保留原图」确认预览');
      return;
    }
    setExporting(true);
    try {
      const previewDataUrl = canvas.toDataURL('image/png');
      canvas.toBlob(
        (blob) => {
          setExporting(false);
          if (!blob) {
            toast.error('导出 PNG 失败，请重试');
            return;
          }
          onApplyBlob(blob, previewDataUrl);
        },
        'image/png',
        1
      );
    } catch {
      setExporting(false);
      toast.error('导出 PNG 失败');
    }
  };

  if (!isOpen) return null;

  const bgSurfaceClass =
    previewBg === 'dark'
      ? 'bg-slate-900'
      : previewBg === 'light'
      ? 'bg-white'
      : 'bg-[length:20px_20px] bg-[linear-gradient(45deg,#cbd5e1_25%,transparent_25%),linear-gradient(-45deg,#cbd5e1_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#cbd5e1_75%),linear-gradient(-45deg,transparent_75%,#cbd5e1_75%)] bg-[position:0_0,0_10px,10px_-10px,-10px_0] bg-slate-100';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cosmetic-cutout-editor-title"
      className="fixed inset-0 z-[10020] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
    >
      <div className="w-full max-w-5xl max-h-[94dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* 顶栏 */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3
              id="cosmetic-cutout-editor-title"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
              <span className="truncate">智能抠图与手动精修编辑器</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              外围连通识别保护内部白色高光 · 撤销栈上限 {MAX_UNDO_STEPS} 步 · 关闭后自动释放内存
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭编辑器"
            className="min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体区域 */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* 画布工作区 */}
          <div className={`relative flex-1 min-h-[300px] overflow-hidden flex items-center justify-center ${bgSurfaceClass}`}>
            {loading && (
              <div className="absolute inset-0 z-10 bg-white/80 dark:bg-slate-950/80 flex flex-col items-center justify-center gap-2 text-slate-600 dark:text-slate-300">
                <Loader2 className="w-6 h-6 animate-spin text-sky-500" />
                <span className="text-xs font-medium">正在初始化离屏像素画布...</span>
              </div>
            )}

            {loadError && (
              <div className="p-6 text-center max-w-sm bg-white/95 dark:bg-slate-900/95 rounded-2xl border border-rose-200 dark:border-rose-900/60 shadow-lg">
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{loadError}</p>
              </div>
            )}

            <canvas
              ref={displayCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishPointer}
              onPointerCancel={finishPointer}
              onPointerLeave={finishPointer}
              className={`max-w-[90%] max-h-[90%] touch-none select-none ${
                tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
              }`}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center center',
                imageRendering: zoom >= 2.5 ? 'pixelated' : 'auto',
              }}
            />

            {/* 智能抠图确认条（不静默覆盖原图） */}
            {smartPreviewActive && (
              <div className="absolute bottom-3 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-sky-200 dark:border-sky-800 rounded-2xl px-4 py-2.5 shadow-xl flex flex-wrap items-center justify-center gap-2.5">
                <span className="text-xs text-slate-700 dark:text-slate-200">
                  已预览外围白底移除
                  {smartStats
                    ? `（清理 ${smartStats.removed.toLocaleString()} px · 柔边 ${smartStats.feathered.toLocaleString()} px）`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={handleKeepOriginalPreview}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  保留原图
                </button>
                <button
                  type="button"
                  onClick={handleAcceptSmartCutout}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs font-semibold text-white cursor-pointer flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>采用抠图</span>
                </button>
              </div>
            )}
          </div>

          {/* 右侧工具面板 */}
          <div className="w-full lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900 p-4 space-y-4 overflow-y-auto">
            {/* 智能去除白底 */}
            <div className="rounded-2xl border border-sky-200/80 dark:border-sky-900/60 bg-white dark:bg-slate-800/80 p-3 space-y-2.5">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                <span>智能去除白色背景</span>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>颜色容差</span>
                  <span className="font-mono">{tolerance}</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={tolerance}
                  onChange={(e) => setTolerance(Number(e.target.value))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>边缘柔化过渡</span>
                  <span className="font-mono">{feather}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={feather}
                  onChange={(e) => setFeather(Number(e.target.value))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>
              <button
                type="button"
                disabled={loading || Boolean(loadError)}
                onClick={handleRunSmartCutout}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                生成智能抠图预览
              </button>
            </div>

            {/* 手动精修工具 */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">手动精修工具</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'eraser', label: '橡皮', icon: Eraser },
                    { id: 'wand', label: '魔棒', icon: Wand2 },
                    { id: 'pan', label: '平移', icon: Hand },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTool(item.id)}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                        active
                          ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-400 text-sky-700 dark:text-sky-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {tool !== 'pan' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBrushOp('erase')}
                    className={`min-h-[34px] rounded-xl text-xs font-semibold border cursor-pointer ${
                      brushOp === 'erase'
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    擦除模式
                  </button>
                  <button
                    type="button"
                    onClick={() => setBrushOp('restore')}
                    className={`min-h-[34px] rounded-xl text-xs font-semibold border cursor-pointer ${
                      brushOp === 'restore'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    还原模式
                  </button>
                </div>
              )}

              {tool === 'eraser' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>笔刷大小</span>
                    <span className="font-mono">{brushSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={120}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
              )}
            </div>

            {/* 视图背景与缩放 */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">检查背景与缩放</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'checker', label: '透明棋盘' },
                    { id: 'light', label: '浅色背景' },
                    { id: 'dark', label: '深色背景' },
                  ] as const
                ).map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => setPreviewBg(bg.id)}
                    className={`min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      previewBg === bg.id
                        ? 'bg-slate-900 text-white dark:bg-sky-600 border-transparent'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                  aria-label="缩小画布"
                  className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
                  aria-label="放大画布"
                  className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* 撤销重做与重置 */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={!historyMeta.canUndo}
                onClick={handleUndo}
                className="min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>撤销</span>
              </button>
              <button
                type="button"
                disabled={!historyMeta.canRedo}
                onClick={handleRedo}
                className="min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span>重做</span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>重置</span>
              </button>
            </div>
          </div>
        </div>

        {/* 底部操作条 */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={loading || Boolean(loadError) || exporting || smartPreviewActive}
            onClick={handleExportPng}
            className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>保存精修 PNG 并继续</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default CosmeticCutoutEditor;
