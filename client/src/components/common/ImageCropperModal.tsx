// client/src/components/common/ImageCropperModal.tsx
import React, { useState, useCallback, useMemo, useRef } from 'react';
import Cropper, { type CropperProps } from 'react-easy-crop';
import {
  RotateCw,
  RefreshCw,
  X,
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
} from 'lucide-react';
import {
  buildCssFilterString,
  DEFAULT_FILTERS,
  FILTER_PRESET_MAP,
  renderCroppedImage,
  type FilterPresetId,
  type ImageFilterOptions,
  type TextStickerItem,
} from '../../utils/cropImage';
import toast from 'react-hot-toast';

const EasyCropper = Cropper as unknown as React.ComponentType<
  Partial<CropperProps> & {
    image?: string;
    crop: Point;
    zoom: number;
    rotation?: number;
    aspect?: number;
    cropShape?: 'rect' | 'round';
    showGrid?: boolean;
    onCropChange: (location: Point) => void;
    onZoomChange?: (zoom: number) => void;
    onCropComplete?: (croppedArea: Area, croppedAreaPixels: Area) => void;
  }
>;

export interface Point {
  x: number;
  y: number;
}

export interface Area {
  width: number;
  height: number;
  x: number;
  y: number;
}

export type CropPresetKey = 'avatar' | 'emoji' | 'portrait' | 'cover' | 'free';

interface PresetOption {
  key: CropPresetKey;
  label: string;
  aspect: number | undefined;
  shape: 'round' | 'rect';
  mimeType: 'image/jpeg' | 'image/png';
}

const CROP_PRESETS: PresetOption[] = [
  { key: 'avatar', label: '1:1 头像', aspect: 1, shape: 'round', mimeType: 'image/jpeg' },
  { key: 'emoji', label: '1:1 表情包 PNG', aspect: 1, shape: 'rect', mimeType: 'image/png' },
  { key: 'portrait', label: '3:4 立绘', aspect: 3 / 4, shape: 'rect', mimeType: 'image/jpeg' },
  { key: 'cover', label: '16:9 封面', aspect: 16 / 9, shape: 'rect', mimeType: 'image/jpeg' },
  { key: 'free', label: '自由比例', aspect: 4 / 3, shape: 'rect', mimeType: 'image/png' },
];

const STICKER_COLORS = ['#ffffff', '#0ea5e9', '#f43f5e', '#f59e0b', '#10b981', '#0f172a'];

interface Props {
  isOpen: boolean;
  imageSrc: string;
  aspect?: number;
  cropShape?: 'rect' | 'round';
  defaultPreset?: CropPresetKey;
  title?: string;
  onCropComplete: (
    croppedBase64: string,
    blob?: Blob,
    meta?: { width: number; height: number; mimeType: string }
  ) => void;
  onCancel: () => void;
}

export const ImageCropperModal: React.FC<Props> = ({
  isOpen,
  imageSrc,
  aspect,
  cropShape,
  defaultPreset,
  title = '图片剪裁与贴纸工坊',
  onCropComplete,
  onCancel,
}) => {
  const initialPreset = useMemo<PresetOption>(() => {
    if (defaultPreset) {
      return CROP_PRESETS.find((p) => p.key === defaultPreset) || CROP_PRESETS[0];
    }
    if (cropShape === 'round') return CROP_PRESETS[0];
    if (aspect === 1) return CROP_PRESETS[1];
    if (aspect && Math.abs(aspect - 16 / 9) < 0.05) return CROP_PRESETS[3];
    if (aspect && Math.abs(aspect - 3 / 4) < 0.05) return CROP_PRESETS[2];
    return CROP_PRESETS[0];
  }, [aspect, cropShape, defaultPreset]);

  const [selectedPreset, setSelectedPreset] = useState<CropPresetKey>(initialPreset.key);
  const [activeToolTab, setActiveToolTab] = useState<'transform' | 'filter' | 'sticker'>('transform');

  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [baseRotation, setBaseRotation] = useState(0);
  const [fineRotation, setFineRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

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

  const onCropCompleteHandler = useCallback((_croppedArea: Area, croppedAreaPixelsParam: Area) => {
    setCroppedAreaPixels(croppedAreaPixelsParam);
  }, []);

  const handleRotate90 = () => {
    setBaseRotation((prev) => (prev + 90) % 360);
  };

  const handleReset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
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
    if (!croppedAreaPixels) {
      toast.error('请选择有效的裁剪区域');
      return;
    }
    setIsSaving(true);
    try {
      const result = await renderCroppedImage({
        imageSrc,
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

      onCropComplete(result.dataUrl, result.blob, {
        width: result.width,
        height: result.height,
        mimeType: result.mimeType,
      });
      toast.success('图片处理完成');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '图片处理失败，请重试');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen || !imageSrc) return null;

  const transformCss = `${flipH ? 'scaleX(-1)' : ''} ${flipV ? 'scaleY(-1)' : ''}`.trim();

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-2xl max-h-[94dvh] bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t sm:border border-sky-100 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col text-slate-800 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-sky-100/80 dark:border-slate-800 bg-gradient-to-r from-sky-50/80 to-cyan-50/70 dark:from-slate-900 dark:to-slate-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shrink-0">
              <Crop className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {activePreset.mimeType === 'image/png' ? '透明 PNG 导出 · 适配头像与表情包' : '高清导出 · 适配跨平台使用'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-sky-100/60 dark:hover:bg-slate-800 transition shrink-0"
            aria-label="关闭裁剪窗"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 预设比例选择条 */}
        <div className="shrink-0 px-4 py-2 bg-sky-50/50 dark:bg-slate-950/60 border-b border-sky-100/80 dark:border-slate-800 flex items-center gap-2 overflow-x-auto [scrollbar-width:none]">
          {CROP_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => setSelectedPreset(preset.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                selectedPreset === preset.key
                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-sky-100 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* 主画布裁剪区 */}
        <div
          ref={stageRef}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerLeave={handleStagePointerUp}
          className="relative w-full h-[250px] sm:h-[320px] bg-slate-950 overflow-hidden select-none shrink-0"
        >
          <div
            className="w-full h-full"
            style={{
              filter: liveCssFilter,
              transform: transformCss || undefined,
            }}
          >
            <EasyCropper
              image={imageSrc}
              crop={crop}
              zoom={zoom}
              rotation={totalRotation}
              aspect={activePreset.aspect}
              cropShape={activePreset.shape}
              showGrid={true}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={onCropCompleteHandler}
            />
          </div>

          {/* 可拖拽文字贴纸层 */}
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
                activeStickerId === stk.id ? 'ring-2 ring-sky-400 bg-black/20' : ''
              }`}
            >
              {stk.text}
            </div>
          ))}
        </div>

        {/* 工具模式切换栏 */}
        <div className="shrink-0 px-4 py-2 border-t border-b border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveToolTab('transform')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              activeToolTab === 'transform'
                ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>缩放旋转</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveToolTab('filter')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              activeToolTab === 'filter'
                ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>滤镜调色</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveToolTab('sticker')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              activeToolTab === 'sticker'
                ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>文字贴纸 ({stickers.length})</span>
          </button>
        </div>

        {/* 工具面板内容 */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/60 space-y-3">
          {activeToolTab === 'transform' && (
            <>
              <div className="flex items-center gap-3">
                <ZoomOut className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-sky-500"
                />
                <ZoomIn className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="text-[11px] font-mono text-slate-500 w-11 text-right">
                  {zoom.toFixed(1)}x
                </span>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0 w-10">微调</span>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={fineRotation}
                  onChange={(e) => setFineRotation(Number(e.target.value))}
                  className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-sky-500"
                />
                <span className="text-[11px] font-mono text-slate-500 w-11 text-right">
                  {fineRotation > 0 ? `+${fineRotation}°` : `${fineRotation}°`}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleRotate90}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-sky-50 dark:hover:bg-slate-700 transition"
                >
                  <RotateCw className="w-3.5 h-3.5 text-sky-500" />
                  <span>旋转 90°</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFlipH((prev) => !prev)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition ${
                    flipH
                      ? 'bg-sky-500 text-white border-sky-500'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  <span>水平翻转</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFlipV((prev) => !prev)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition ${
                    flipV
                      ? 'bg-sky-500 text-white border-sky-500'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  <span>垂直翻转</span>
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 transition ml-auto"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>全部还原</span>
                </button>
              </div>
            </>
          )}

          {activeToolTab === 'filter' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {(Object.keys(FILTER_PRESET_MAP) as FilterPresetId[]).map((presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, preset: presetKey }))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                      filters.preset === presetKey
                        ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {FILTER_PRESET_MAP[presetKey].label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500 w-9 shrink-0">亮度</span>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={filters.brightness}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, brightness: Number(e.target.value) }))
                    }
                    className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500 w-9 shrink-0">对比</span>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={filters.contrast}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, contrast: Number(e.target.value) }))
                    }
                    className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500 w-9 shrink-0">饱和</span>
                  <input
                    type="range"
                    min={0}
                    max={180}
                    value={filters.saturate}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, saturate: Number(e.target.value) }))
                    }
                    className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                  />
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
                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
                <button
                  type="button"
                  onClick={handleAddSticker}
                  className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加文字</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 mr-1">颜色</span>
                  {STICKER_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setStickerColor(c)}
                      className={`w-6 h-6 rounded-full border-2 transition ${
                        stickerColor === c ? 'border-sky-500 scale-110' : 'border-slate-300 dark:border-slate-600'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-1 max-w-[180px]">
                  <span className="text-[11px] text-slate-500 shrink-0">字号</span>
                  <input
                    type="range"
                    min={18}
                    max={64}
                    value={stickerFontSize}
                    onChange={(e) => setStickerFontSize(Number(e.target.value))}
                    className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg accent-sky-500"
                  />
                </div>
              </div>

              {stickers.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  {stickers.map((s) => (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-xs"
                    >
                      <span className="truncate max-w-[120px]">{s.text}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSticker(s.id)}
                        className="text-rose-500 hover:text-rose-600"
                        title="移除贴纸"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <span className="text-[11px] text-slate-400">可直接在上方画面中拖动文字位置</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 底部保存取消栏 */}
        <div className="shrink-0 p-4 bg-white dark:bg-slate-900 border-t border-sky-100/80 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <X className="w-4 h-4" />
            <span>取消</span>
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSaving}
            className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-xs font-bold shadow-md shadow-sky-500/20 flex items-center gap-1.5 disabled:opacity-50 transition"
          >
            <Check className="w-4 h-4" />
            <span>{isSaving ? '生成中...' : '确认导出'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
