import React, { useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Cropper, { type CropperProps, type MediaSize, type Size } from 'react-easy-crop';
import {
  ArrowLeft,
  RotateCcw,
  RotateCw,
  RefreshCw,
  Check,
  ZoomIn,
  ZoomOut,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Sparkles,
  Type,
  Plus,
  Trash2,
  ImagePlus,
  Download,
  Maximize2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  buildCssFilterString,
  DEFAULT_FILTERS,
  FILTER_PRESET_MAP,
  renderCroppedImage,
  type FilterPresetId,
  type ImageFilterOptions,
  type TextStickerItem,
} from '../utils/cropImage';
import { useCropDraft, type CropPresetKey } from '../contexts/CropDraftContext';

interface Point {
  x: number;
  y: number;
}

interface Area {
  width: number;
  height: number;
  x: number;
  y: number;
}

const EasyCropper = Cropper as unknown as React.ComponentType<
  Partial<CropperProps> & {
    image?: string;
    crop: Point;
    zoom: number;
    minZoom?: number;
    maxZoom?: number;
    restrictPosition?: boolean;
    objectFit?: 'contain' | 'cover' | 'horizontal-cover' | 'vertical-cover';
    rotation?: number;
    aspect?: number;
    cropShape?: 'rect' | 'round';
    showGrid?: boolean;
    onCropChange: (location: Point) => void;
    onZoomChange?: (zoom: number) => void;
    onMediaLoaded?: (mediaSize: MediaSize) => void;
    onCropSizeChange?: (cropSize: Size) => void;
    onCropComplete?: (croppedArea: Area, croppedAreaPixels: Area) => void;
  }
>;

interface PresetOption {
  key: CropPresetKey;
  label: string;
  aspect: number;
  shape: 'round' | 'rect';
  mimeType: 'image/jpeg' | 'image/png';
}

const CROP_PRESETS: PresetOption[] = [
  { key: 'avatar', label: '1:1 头像', aspect: 1, shape: 'round', mimeType: 'image/jpeg' },
  { key: 'emoji', label: '1:1 表情包 PNG', aspect: 1, shape: 'rect', mimeType: 'image/png' },
  { key: 'portrait', label: '3:4 立绘', aspect: 3 / 4, shape: 'rect', mimeType: 'image/jpeg' },
  { key: 'cover', label: '16:9 封面', aspect: 16 / 9, shape: 'rect', mimeType: 'image/jpeg' },
  { key: 'free', label: '4:3 自由', aspect: 4 / 3, shape: 'rect', mimeType: 'image/png' },
];

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const STICKER_COLORS = ['#ffffff', '#0ea5e9', '#f43f5e', '#f59e0b', '#10b981', '#0f172a'];

const isValidSize = (
  size?: { width: number; height: number } | null
): size is { width: number; height: number } =>
  Boolean(
    size &&
      Number.isFinite(size.width) &&
      Number.isFinite(size.height) &&
      size.width > 0 &&
      size.height > 0
  );

const clampZoom = (val: number): number => {
  if (!Number.isFinite(val) || val <= 0) return 1;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(val.toFixed(2))));
};

const CropStudioPage: React.FC = () => {
  const navigate = useNavigate();
  const { pendingJob, cancelCropJob, finishCropJob } = useCropDraft();

  const [customImageSrc, setCustomImageSrc] = useState<string>('');
  const localImageSrc = customImageSrc || pendingJob?.imageSrc || '';
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const isAvatarTask =
    pendingJob?.cropShape === 'round' || pendingJob?.defaultPreset === 'avatar';

  const initialPreset = useMemo<PresetOption>(() => {
    if (pendingJob?.defaultPreset) {
      return CROP_PRESETS.find((p) => p.key === pendingJob.defaultPreset) || CROP_PRESETS[0];
    }
    if (pendingJob?.cropShape === 'round') return CROP_PRESETS[0];
    if (pendingJob?.aspect === 1) return CROP_PRESETS[1];
    if (pendingJob?.aspect && Math.abs(pendingJob.aspect - 16 / 9) < 0.05) return CROP_PRESETS[3];
    if (pendingJob?.aspect && Math.abs(pendingJob.aspect - 3 / 4) < 0.05) return CROP_PRESETS[2];
    return CROP_PRESETS[0];
  }, [pendingJob]);

  const [selectedPreset, setSelectedPreset] = useState<CropPresetKey>(initialPreset.key);
  const [showMoreRatios, setShowMoreRatios] = useState(false);
  const [activeToolTab, setActiveToolTab] = useState<'transform' | 'filter' | 'sticker'>('transform');

  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [baseRotation, setBaseRotation] = useState(0);
  const [fineRotation, setFineRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

  const [mediaSize, setMediaSize] = useState<MediaSize | null>(null);
  const [cropSize, setCropSize] = useState<Size | null>(null);
  const mediaSizeRef = useRef<MediaSize | null>(null);
  const cropSizeRef = useRef<Size | null>(null);
  const autoFittedSrcRef = useRef<string | null>(null);

  const [filters, setFilters] = useState<ImageFilterOptions>({ ...DEFAULT_FILTERS });
  const [stickers, setStickers] = useState<TextStickerItem[]>([]);
  const [stickerText, setStickerText] = useState('');
  const [stickerColor, setStickerColor] = useState('#ffffff');
  const [stickerFontSize, setStickerFontSize] = useState(32);
  const [activeStickerId, setActiveStickerId] = useState<string | null>(null);

  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const draggingStickerRef = useRef<string | null>(null);

  const activePreset = useMemo(
    () => CROP_PRESETS.find((p) => p.key === selectedPreset) || initialPreset,
    [selectedPreset, initialPreset]
  );

  const totalRotation = (baseRotation + fineRotation + 360) % 360;
  const liveCssFilter = useMemo(() => buildCssFilterString(filters), [filters]);

  const fitZoom = useMemo(() => {
    if (!isValidSize(mediaSize) || !isValidSize(cropSize)) {
      return 1;
    }
    const quarterTurn = Math.abs(totalRotation % 180) === 90;
    const effectiveW = quarterTurn ? mediaSize.height : mediaSize.width;
    const effectiveH = quarterTurn ? mediaSize.width : mediaSize.height;
    if (!Number.isFinite(effectiveW) || !Number.isFinite(effectiveH) || effectiveW <= 0 || effectiveH <= 0) {
      return 1;
    }
    const ratio = Math.min(cropSize.width / effectiveW, cropSize.height / effectiveH);
    if (!Number.isFinite(ratio) || ratio <= 0) return 1;
    return clampZoom(Math.min(1, ratio));
  }, [mediaSize, cropSize, totalRotation]);

  const applyAutoFitIfNeeded = useCallback(
    (nextMedia: MediaSize | null, nextCrop: Size | null) => {
      if (!localImageSrc || !isValidSize(nextMedia) || !isValidSize(nextCrop)) return;
      if (autoFittedSrcRef.current === localImageSrc) return;
      const ratio = Math.min(nextCrop.width / nextMedia.width, nextCrop.height / nextMedia.height);
      if (!Number.isFinite(ratio) || ratio <= 0) return;
      autoFittedSrcRef.current = localImageSrc;
      const computed = clampZoom(Math.min(1, ratio));
      setZoom((prev) => (prev === computed ? prev : computed));
      setCrop((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
    },
    [localImageSrc]
  );

  const handleMediaLoaded = useCallback(
    (size: MediaSize) => {
      if (!isValidSize(size)) return;
      mediaSizeRef.current = size;
      setMediaSize(size);
      applyAutoFitIfNeeded(size, cropSizeRef.current);
    },
    [applyAutoFitIfNeeded]
  );

  const handleCropSizeChange = useCallback(
    (size: Size) => {
      if (!isValidSize(size)) return;
      cropSizeRef.current = size;
      setCropSize(size);
      applyAutoFitIfNeeded(mediaSizeRef.current, size);
    },
    [applyAutoFitIfNeeded]
  );

  const handleCropChange = useCallback((nextCrop: Point) => {
    if (!nextCrop || !Number.isFinite(nextCrop.x) || !Number.isFinite(nextCrop.y)) return;
    setCrop((prev) => (prev.x === nextCrop.x && prev.y === nextCrop.y ? prev : nextCrop));
  }, []);

  const handleZoomChange = useCallback((nextZoom: number) => {
    const safe = clampZoom(nextZoom);
    setZoom((prev) => (prev === safe ? prev : safe));
  }, []);

  const onCropCompleteHandler = useCallback((_croppedArea: Area, croppedAreaPixelsParam: Area) => {
    if (
      !croppedAreaPixelsParam ||
      !Number.isFinite(croppedAreaPixelsParam.x) ||
      !Number.isFinite(croppedAreaPixelsParam.y) ||
      !Number.isFinite(croppedAreaPixelsParam.width) ||
      !Number.isFinite(croppedAreaPixelsParam.height) ||
      croppedAreaPixelsParam.width <= 0 ||
      croppedAreaPixelsParam.height <= 0
    ) {
      return;
    }
    setCroppedAreaPixels(croppedAreaPixelsParam);
  }, []);

  const handleBack = () => {
    const returnTo = cancelCropJob();
    if (returnTo) {
      navigate(returnTo, { replace: true });
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/chat', { replace: true });
    }
  };

  const handlePickLocalFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        autoFittedSrcRef.current = null;
        mediaSizeRef.current = null;
        setCustomImageSrc(reader.result);
        setCrop({ x: 0, y: 0 });
        setZoom(1);
      }
    };
    reader.readAsDataURL(file);
    if (replaceInputRef.current) replaceInputRef.current.value = '';
  };

  const handleFitComplete = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(fitZoom);
  };

  const handleReset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(fitZoom);
    setBaseRotation(0);
    setFineRotation(0);
    setFlipH(false);
    setFlipV(false);
    setFilters({ ...DEFAULT_FILTERS });
    setStickers([]);
    setActiveStickerId(null);
  };

  const handleAddSticker = () => {
    const clean = stickerText.trim();
    if (!clean) {
      toast.error('请先输入贴纸文字');
      return;
    }
    const newItem: TextStickerItem = {
      id: `stk-${Date.now()}`,
      text: clean,
      x: 50,
      y: 78,
      color: stickerColor,
      strokeColor: stickerColor === '#0f172a' ? '#ffffff' : '#0f172a',
      fontSize: stickerFontSize,
      bold: true,
    };
    setStickers((prev) => [...prev, newItem]);
    setActiveStickerId(newItem.id);
    setStickerText('');
  };

  const handleRemoveSticker = (id: string) => {
    setStickers((prev) => prev.filter((s) => s.id !== id));
    if (activeStickerId === id) setActiveStickerId(null);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingStickerRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const xPct = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(10, Math.min(90, ((e.clientY - rect.top) / rect.height) * 100));
    const targetId = draggingStickerRef.current;
    setStickers((prev) => prev.map((s) => (s.id === targetId ? { ...s, x: xPct, y: yPct } : s)));
  };

  const handleStagePointerUp = () => {
    draggingStickerRef.current = null;
  };

  const handleConfirm = async () => {
    if (!localImageSrc || !croppedAreaPixels) {
      toast.error('请先选择图片并调整裁剪范围');
      return;
    }
    setIsSaving(true);
    try {
      const result = await renderCroppedImage({
        imageSrc: localImageSrc,
        pixelCrop: croppedAreaPixels,
        rotation: totalRotation,
        flip: { horizontal: flipH, vertical: flipV },
        filters,
        stickers,
        mimeType: activePreset.mimeType,
        quality: activePreset.mimeType === 'image/png' ? 1 : 0.92,
        maxOutputSize: activePreset.key === 'emoji' ? 512 : 1024,
        circularMask: false,
      });

      if (pendingJob) {
        const finished = finishCropJob({
          dataUrl: result.dataUrl,
          blob: result.blob,
          width: result.width,
          height: result.height,
          mimeType: result.mimeType,
        });
        toast.success('图片剪裁完成');
        navigate(finished?.returnTo || '/chat', { replace: true });
      } else {
        const link = document.createElement('a');
        link.href = result.dataUrl;
        link.download = `omnige-crop-${Date.now()}.${result.mimeType === 'image/png' ? 'png' : 'jpg'}`;
        link.click();
        toast.success('已导出图片到本地');
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '图片处理失败，请重试');
    } finally {
      setIsSaving(false);
    }
  };

  const transformCss = `${flipH ? 'scaleX(-1)' : ''} ${flipV ? 'scaleY(-1)' : ''}`.trim();

  const displayedPresets = useMemo(() => {
    if (!isAvatarTask || showMoreRatios) return CROP_PRESETS;
    const primary = CROP_PRESETS[0];
    if (selectedPreset === primary.key) return [primary];
    const active = CROP_PRESETS.find((p) => p.key === selectedPreset);
    return active ? [primary, active] : [primary];
  }, [isAvatarTask, showMoreRatios, selectedPreset]);

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] w-full flex flex-col lg:overflow-hidden overflow-x-hidden bg-gradient-to-br from-slate-50 via-sky-50/40 to-cyan-50/30 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100">
      {/* 顶部栏 */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)] bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-sky-100/80 dark:border-slate-800 z-20">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-13 sm:h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              className="min-w-[40px] min-h-[40px] -ml-1 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800 transition shrink-0"
              aria-label="返回上一页"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Crop className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {pendingJob?.title || '图片剪裁与工坊'}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                支持双指/滚轮缩放、自由旋转与适配完整构图
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => replaceInputRef.current?.click()}
              className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-sky-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <ImagePlus className="w-4 h-4 text-sky-500 shrink-0" />
              <span className="sm:hidden">换图</span>
              <span className="hidden sm:inline">换一张图</span>
            </button>

            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSaving || !localImageSrc}
              className="min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-xs sm:text-sm font-bold shadow-md shadow-sky-500/20 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition"
            >
              {pendingJob ? <Check className="w-4 h-4 shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
              <span>{isSaving ? '处理中...' : pendingJob ? '确认并应用' : '导出图片'}</span>
            </button>

            <input
              ref={replaceInputRef}
              type="file"
              accept="image/*"
              onChange={handlePickLocalFile}
              className="hidden"
            />
          </div>
        </div>
      </header>

      {/* 主工作区 */}
      {!localImageSrc ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md w-full bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-sky-100 dark:border-slate-800 rounded-3xl p-8 shadow-xl space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shadow-lg shadow-sky-500/20">
              <ImagePlus className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">选择需要处理的图片</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              支持自由缩放旋转、海盐系滤镜调色与自定义表情配字
            </p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={handleBack}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                返回上一页
              </button>
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-bold shadow-md hover:brightness-105 transition"
              >
                选择本地图片
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* 左侧 / 上方：画布裁剪舞台 */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-950 relative">
            {/* 精简比例选择栏 */}
            <div className="shrink-0 px-3 sm:px-4 py-2 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {displayedPresets.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => setSelectedPreset(preset.key)}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      selectedPreset === preset.key
                        ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                        : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}

                {isAvatarTask && (
                  <button
                    type="button"
                    onClick={() => setShowMoreRatios((prev) => !prev)}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1 whitespace-nowrap transition"
                  >
                    <span>{showMoreRatios ? '收起比例' : '更多比例'}</span>
                    {showMoreRatios ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>

              <span className="text-[11px] text-slate-400 font-medium whitespace-nowrap hidden sm:inline">
                {activePreset.shape === 'round' ? '圆形头像预览' : '矩形画幅预览'} · 可拖拽 / 双指缩放
              </span>
            </div>

            {/* 核心裁剪画布：释放垂直空间 */}
            <div
              ref={stageRef}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerLeave={handleStagePointerUp}
              className="flex-1 min-h-[340px] sm:min-h-[420px] w-full relative overflow-hidden bg-slate-950 select-none"
            >
              <div
                className="w-full h-full"
                style={{
                  filter: liveCssFilter,
                  transform: transformCss || undefined,
                }}
              >
                <EasyCropper
                  image={localImageSrc}
                  crop={crop}
                  zoom={Number.isFinite(zoom) ? zoom : 1}
                  minZoom={MIN_ZOOM}
                  maxZoom={MAX_ZOOM}
                  restrictPosition={false}
                  objectFit="contain"
                  rotation={Number.isFinite(totalRotation) ? totalRotation : 0}
                  aspect={activePreset.aspect}
                  cropShape={activePreset.shape}
                  showGrid={true}
                  onCropChange={handleCropChange}
                  onZoomChange={handleZoomChange}
                  onMediaLoaded={handleMediaLoaded}
                  onCropSizeChange={handleCropSizeChange}
                  onCropComplete={onCropCompleteHandler}
                />
              </div>

              {stickers.map((stk) => (
                <div
                  key={stk.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingStickerRef.current = stk.id;
                    setActiveStickerId(stk.id);
                  }}
                  style={{
                    left: `${stk.x}%`,
                    top: `${stk.y}%`,
                    color: stk.color,
                    fontSize: `${Math.max(14, Math.round(stk.fontSize * 0.72))}px`,
                    textShadow: `0 1px 3px ${stk.strokeColor}, 0 -1px 3px ${stk.strokeColor}, 1px 0 3px ${stk.strokeColor}, -1px 0 3px ${stk.strokeColor}`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing font-bold whitespace-nowrap px-2 py-0.5 rounded-lg z-20 ${
                    activeStickerId === stk.id ? 'ring-2 ring-sky-400 bg-black/25' : ''
                  }`}
                >
                  {stk.text}
                </div>
              ))}
            </div>
          </div>

          {/* 右侧 / 下方：紧凑单栏控制面板（无重复底部提交栏） */}
          <aside className="shrink-0 lg:w-[390px] xl:w-[420px] border-t lg:border-t-0 lg:border-l border-sky-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl flex flex-col">
            {/* 顶部紧凑功能页签 */}
            <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-sky-100/80 dark:border-slate-800 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveToolTab('transform')}
                className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
                  activeToolTab === 'transform'
                    ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Crop className="w-3.5 h-3.5 shrink-0" />
                <span>缩放旋转</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveToolTab('filter')}
                className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
                  activeToolTab === 'filter'
                    ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>滤镜调色</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveToolTab('sticker')}
                className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
                  activeToolTab === 'sticker'
                    ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span>贴纸 ({stickers.length})</span>
              </button>
            </div>

            {/* 控件内容区 */}
            <div className="flex-1 min-h-0 lg:overflow-y-auto px-3 sm:px-4 py-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] space-y-3">
              {activeToolTab === 'transform' && (
                <>
                  {/* 缩放控制卡片 */}
                  <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-sky-100/80 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        缩放比例
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleFitComplete}
                          className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-slate-700 border border-sky-200 dark:border-slate-600 text-[11px] font-semibold text-sky-600 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-600 flex items-center gap-1 whitespace-nowrap transition"
                          title="将整张图片完整放入裁剪框内"
                        >
                          <Maximize2 className="w-3 h-3 shrink-0" />
                          <span>适配完整</span>
                        </button>
                        <span className="font-mono tabular-nums text-xs font-bold text-sky-600 dark:text-sky-400 min-w-[44px] text-right">
                          {(Number.isFinite(zoom) ? zoom : 1).toFixed(2)}x
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setZoom((z) => clampZoom(z - 0.1))}
                        disabled={!Number.isFinite(zoom) || zoom <= MIN_ZOOM}
                        aria-label="缩小图片"
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-600 disabled:opacity-40 shrink-0 transition"
                      >
                        <ZoomOut className="w-4 h-4" />
                      </button>

                      <input
                        type="range"
                        min={MIN_ZOOM}
                        max={MAX_ZOOM}
                        step={0.05}
                        value={Number.isFinite(zoom) ? zoom : 1}
                        onChange={(e) => setZoom(clampZoom(Number(e.target.value)))}
                        aria-label="缩放滑块"
                        className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-sky-500"
                      />

                      <button
                        type="button"
                        onClick={() => setZoom((z) => clampZoom(z + 0.1))}
                        disabled={zoom >= MAX_ZOOM}
                        aria-label="放大图片"
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-600 disabled:opacity-40 shrink-0 transition"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 旋转与翻转控制卡片 */}
                  <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-sky-100/80 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        旋转与方向
                      </span>
                      <span className="font-mono tabular-nums text-xs font-bold text-slate-600 dark:text-slate-300">
                        当前 {totalRotation}°
                      </span>
                    </div>

                    {/* 90° 左右旋转按钮 */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBaseRotation((prev) => (prev - 90 + 360) % 360)}
                        className="min-h-[40px] px-2.5 rounded-xl bg-white dark:bg-slate-700/90 border border-slate-200 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 hover:bg-sky-50 dark:hover:bg-slate-700 whitespace-nowrap transition"
                      >
                        <RotateCcw className="w-4 h-4 text-sky-500 shrink-0" />
                        <span>向左 90°</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBaseRotation((prev) => (prev + 90) % 360)}
                        className="min-h-[40px] px-2.5 rounded-xl bg-white dark:bg-slate-700/90 border border-slate-200 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 hover:bg-sky-50 dark:hover:bg-slate-700 whitespace-nowrap transition"
                      >
                        <RotateCw className="w-4 h-4 text-sky-500 shrink-0" />
                        <span>向右 90°</span>
                      </button>
                    </div>

                    {/* 微调滑块 */}
                    <div className="flex items-center gap-2.5 pt-0.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                        微调
                      </span>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={fineRotation}
                        onChange={(e) => setFineRotation(Number(e.target.value))}
                        aria-label="角度微调滑块"
                        className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-sky-500"
                      />
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 w-10 text-right shrink-0">
                        {fineRotation > 0 ? `+${fineRotation}°` : `${fineRotation}°`}
                      </span>
                    </div>

                    {/* 翻转与重置 */}
                    <div className="grid grid-cols-3 gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setFlipH((prev) => !prev)}
                        className={`min-h-[40px] px-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition ${
                          flipH
                            ? 'bg-sky-500 text-white border-sky-500'
                            : 'bg-white dark:bg-slate-700/90 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5 shrink-0" />
                        <span>水平翻转</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFlipV((prev) => !prev)}
                        className={`min-h-[40px] px-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition ${
                          flipV
                            ? 'bg-sky-500 text-white border-sky-500'
                            : 'bg-white dark:bg-slate-700/90 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <FlipVertical2 className="w-3.5 h-3.5 shrink-0" />
                        <span>垂直翻转</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleReset}
                        className="min-h-[40px] px-2 rounded-xl bg-white dark:bg-slate-700/90 border border-slate-200 dark:border-slate-600 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap transition"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        <span>重置</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {activeToolTab === 'filter' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(Object.keys(FILTER_PRESET_MAP) as FilterPresetId[]).map((presetKey) => (
                      <button
                        key={presetKey}
                        type="button"
                        onClick={() => setFilters((prev) => ({ ...prev, preset: presetKey }))}
                        className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition ${
                          filters.preset === presetKey
                            ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {FILTER_PRESET_MAP[presetKey].label}
                      </button>
                    ))}
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-sky-100/80 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400 w-9 shrink-0">亮度</span>
                      <input
                        type="range"
                        min={60}
                        max={140}
                        value={filters.brightness}
                        onChange={(e) => setFilters((prev) => ({ ...prev, brightness: Number(e.target.value) }))}
                        className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                      />
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 w-10 text-right shrink-0">
                        {filters.brightness}%
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400 w-9 shrink-0">对比</span>
                      <input
                        type="range"
                        min={60}
                        max={140}
                        value={filters.contrast}
                        onChange={(e) => setFilters((prev) => ({ ...prev, contrast: Number(e.target.value) }))}
                        className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                      />
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 w-10 text-right shrink-0">
                        {filters.contrast}%
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400 w-9 shrink-0">饱和</span>
                      <input
                        type="range"
                        min={0}
                        max={180}
                        value={filters.saturate}
                        onChange={(e) => setFilters((prev) => ({ ...prev, saturate: Number(e.target.value) }))}
                        className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                      />
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 w-10 text-right shrink-0">
                        {filters.saturate}%
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {activeToolTab === 'sticker' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={stickerText}
                      onChange={(e) => setStickerText(e.target.value)}
                      maxLength={24}
                      placeholder="输入表情包配字或水印..."
                      className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                    />
                    <button
                      type="button"
                      onClick={handleAddSticker}
                      className="min-h-[42px] px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      <span>添加</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-slate-500 mr-1">颜色</span>
                      {STICKER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setStickerColor(c)}
                          className={`w-7 h-7 rounded-full border-2 transition ${
                            stickerColor === c ? 'border-sky-500 scale-110' : 'border-slate-300 dark:border-slate-600'
                          }`}
                          style={{ backgroundColor: c }}
                          aria-label={`选择贴纸颜色 ${c}`}
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-2 flex-1 min-w-[130px]">
                      <span className="text-xs text-slate-500 shrink-0">字号</span>
                      <input
                        type="range"
                        min={18}
                        max={64}
                        value={stickerFontSize}
                        onChange={(e) => setStickerFontSize(Number(e.target.value))}
                        className="flex-1 min-w-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                      />
                    </div>
                  </div>

                  {stickers.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      {stickers.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-xs"
                        >
                          <span className="truncate max-w-[140px]">{s.text}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSticker(s.id)}
                            className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            title="移除贴纸"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                      <p className="w-full text-[11px] text-slate-400">可直接在画面上拖拽文字调整位置</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

export default CropStudioPage;
