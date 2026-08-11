// client/src/components/common/ImageCropperModal.tsx
import React, { useState, useCallback } from 'react';
import Cropper from 'react-easy-crop';
import { RotateCw, RefreshCw, X, Check, ZoomIn, ZoomOut, Crop } from 'lucide-react';
import { getCroppedImg } from '../../utils/cropImage';
import toast from 'react-hot-toast';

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

interface Props {
  isOpen: boolean;
  imageSrc: string;
  aspect?: number;
  cropShape?: 'rect' | 'round';
  title?: string;
  onCropComplete: (croppedBase64: string) => void;
  onCancel: () => void;
}

export const ImageCropperModal: React.FC<Props> = ({
  isOpen,
  imageSrc,
  aspect = 1,
  cropShape = 'rect',
  title = '自由裁剪图片',
  onCropComplete,
  onCancel,
}) => {
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const onCropChange = (location: Point) => {
    setCrop(location);
  };

  const onZoomChange = (newZoom: number) => {
    setZoom(newZoom);
  };

  const onCropCompleteHandler = useCallback((_croppedArea: Area, croppedAreaPixelsParam: Area) => {
    setCroppedAreaPixels(croppedAreaPixelsParam);
  }, []);

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  const handleReset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
  };

  const handleConfirm = async () => {
    if (!croppedAreaPixels) {
      toast.error('请选择有效的裁剪区域');
      return;
    }
    setIsSaving(true);
    try {
      const croppedImage = await getCroppedImg(imageSrc, croppedAreaPixels, rotation);
      onCropComplete(croppedImage);
      toast.success('✂️ 图片裁剪完成！');
    } catch (e: any) {
      console.error('Cropping error:', e);
      toast.error(e?.message || '图片裁剪失败，请重试');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen || !imageSrc) return null;

  return (
    <div 
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/60 backdrop-blur-md p-3 sm:p-6 animate-fadeIn"
      onClick={onCancel}
    >
      <div 
        className="w-full max-w-lg bg-white/90 backdrop-blur-2xl border border-sky-100 rounded-3xl overflow-hidden shadow-2xl shadow-sky-900/10 flex flex-col max-h-[90vh] text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/80">
          <div className="flex items-center gap-2 text-slate-800 font-bold text-sm">
            <Crop className="w-4 h-4 text-sky-500" />
            <span>{title}</span>
          </div>
          <button
            onClick={onCancel}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cropper Container */}
        <div className="relative w-full h-[320px] sm:h-[380px] bg-slate-900/10 overflow-hidden">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={aspect}
            cropShape={cropShape}
            showGrid={true}
            onCropChange={onCropChange}
            onZoomChange={onZoomChange}
            onCropComplete={onCropCompleteHandler}
          />
        </div>

        {/* Zoom Slider */}
        <div className="px-5 py-2.5 bg-slate-50/90 border-t border-slate-100 flex items-center gap-3">
          <ZoomOut className="w-4 h-4 text-slate-400" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-sky-500"
          />
          <ZoomIn className="w-4 h-4 text-slate-400" />
        </div>

        {/* Toolbar & Actions Bar */}
        <div className="p-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-2">
          {/* Controls */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleRotate}
              type="button"
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-sky-50 text-slate-700 hover:text-sky-600 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 cursor-pointer"
              title="旋转"
            >
              <RotateCw className="w-3.5 h-3.5 text-sky-500" />
              <span className="hidden sm:inline">旋转</span>
            </button>

            <button
              onClick={handleReset}
              type="button"
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 cursor-pointer"
              title="还原"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">还原</span>
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={onCancel}
              type="button"
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>取消</span>
            </button>

            <button
              onClick={handleConfirm}
              disabled={isSaving}
              type="button"
              className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-extrabold shadow-lg shadow-sky-500/20 transition flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{isSaving ? '处理中...' : '确认裁剪'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
