// client/src/components/admin/CosmeticCalibrator.tsx
// 装扮精细全局校准器：以 /icons/favicon.svg 为中心参考，叠加辅助圆与十字线，输出全局相对比例参数

import React, { useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { CosmeticCalibration } from '../../types/cosmetics';
import {
  CALIBRATION_LIMITS,
  DEFAULT_FRAME_CALIBRATION,
  computeFrameRenderMetrics,
  normalizeCalibration,
  roundTo,
} from '../../utils/cosmeticHelpers';

interface CosmeticCalibratorProps {
  imageUrl: string;
  assetVersion?: number;
  value: CosmeticCalibration;
  onChange: (next: CosmeticCalibration) => void;
}

const PREVIEW_SIZES = [
  { id: 'sm', label: '小 (36px)', px: 36 },
  { id: 'md', label: '中 (64px)', px: 64 },
  { id: 'lg', label: '大 (96px)', px: 96 },
  { id: 'xl', label: '特大 (128px)', px: 128 },
] as const;

const REFERENCE_AVATAR_URL = '/icons/favicon.svg';

export const CosmeticCalibrator: React.FC<CosmeticCalibratorProps> = ({
  imageUrl,
  assetVersion,
  value,
  onChange,
}) => {
  const [previewPx, setPreviewPx] = useState<number>(128);
  const [showGuides, setShowGuides] = useState(true);
  const [surface, setSurface] = useState<'checker' | 'light' | 'dark'>('checker');

  const cal = normalizeCalibration(value);
  const metrics = computeFrameRenderMetrics(previewPx, cal);
  const versionedUrl = imageUrl
    ? assetVersion && !imageUrl.startsWith('data:') && !imageUrl.startsWith('blob:')
      ? `${imageUrl}${imageUrl.includes('?') ? '&' : '?'}v=${assetVersion}`
      : imageUrl
    : '';

  const updateField = (key: keyof CosmeticCalibration, raw: number) => {
    const next = normalizeCalibration({
      ...cal,
      [key]: raw,
    });
    onChange(next);
  };

  const stepField = (key: keyof CosmeticCalibration, delta: number) => {
    updateField(key, roundTo(cal[key] + delta, 3));
  };

  const surfaceClass =
    surface === 'dark'
      ? 'bg-slate-900 border-slate-700'
      : surface === 'light'
      ? 'bg-white border-slate-200'
      : 'bg-[length:16px_16px] bg-[linear-gradient(45deg,#e2e8f0_25%,transparent_25%),linear-gradient(-45deg,#e2e8f0_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#e2e8f0_75%),linear-gradient(-45deg,transparent_75%,#e2e8f0_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0] bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

  const controls: Array<{
    key: keyof CosmeticCalibration;
    label: string;
    unit: string;
    min: number;
    max: number;
    step: number;
  }> = [
    {
      key: 'offsetX',
      label: '水平偏移 (X%)',
      unit: '%',
      ...CALIBRATION_LIMITS.offsetX,
    },
    {
      key: 'offsetY',
      label: '垂直偏移 (Y%)',
      unit: '%',
      ...CALIBRATION_LIMITS.offsetY,
    },
    {
      key: 'scale',
      label: '框体缩放 (Scale)',
      unit: '×',
      ...CALIBRATION_LIMITS.scale,
    },
    {
      key: 'avatarScale',
      label: '内圆头像占比',
      unit: '×',
      ...CALIBRATION_LIMITS.avatarScale,
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            精细全局校准器（以 favicon.svg 为中心参考）
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            参数按容器百分比/倍率保存，全端不同尺寸头像自动等比缩放对齐。
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_FRAME_CALIBRATION })}
          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>一键重置</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* 左侧实时预览画台 */}
        <div className="lg:col-span-5 space-y-3">
          <div
            className={`relative h-56 rounded-2xl border flex items-center justify-center overflow-hidden ${surfaceClass}`}
          >
            {/* 主预览容器 */}
            <div
              className="relative flex items-center justify-center shrink-0"
              style={{ width: previewPx, height: previewPx }}
            >
              {/* 中心参考头像：/icons/favicon.svg */}
              <img
                src={REFERENCE_AVATAR_URL}
                alt="参考头像 favicon.svg"
                className="rounded-full object-cover z-[1] select-none pointer-events-none"
                style={{ width: metrics.avatarSize, height: metrics.avatarSize }}
              />

              {/* 辅助参考圆与十字准星 */}
              {showGuides && (
                <>
                  <div
                    className="absolute rounded-full border border-dashed border-sky-500/80 z-[3] pointer-events-none"
                    style={{ width: metrics.avatarSize, height: metrics.avatarSize }}
                  />
                  <div className="absolute inset-x-0 top-1/2 h-px bg-sky-500/45 z-[3] pointer-events-none" />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-sky-500/45 z-[3] pointer-events-none" />
                  <div className="absolute w-2 h-2 rounded-full bg-rose-500/85 ring-2 ring-white/80 z-[4] pointer-events-none" />
                </>
              )}

              {/* 待校准头像框图层 */}
              {versionedUrl && (
                <img
                  src={versionedUrl}
                  alt="头像框预览"
                  crossOrigin={versionedUrl.includes('cloudinary.com') ? 'anonymous' : undefined}
                  className="absolute top-1/2 left-1/2 z-[2] object-contain pointer-events-none select-none max-w-none max-h-none"
                  style={{
                    width: metrics.frameSize,
                    height: metrics.frameSize,
                    transform: `translate(calc(-50% + ${metrics.frameOffsetXPx}px), calc(-50% + ${metrics.frameOffsetYPx}px))`,
                  }}
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
              {PREVIEW_SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setPreviewPx(s.px)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    previewPx === s.px
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowGuides((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  showGuides
                    ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                辅助线
              </button>
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
                {(
                  [
                    { id: 'checker', label: '棋盘' },
                    { id: 'light', label: '浅' },
                    { id: 'dark', label: '深' },
                  ] as const
                ).map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => setSurface(bg.id)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                      surface === bg.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 三档尺寸同步对照 */}
          <div className="flex items-center justify-around rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-800/60 py-3 px-2">
            {[36, 52, 72].map((px) => {
              const m = computeFrameRenderMetrics(px, cal);
              return (
                <div key={px} className="flex flex-col items-center gap-1.5">
                  <div
                    className="relative flex items-center justify-center shrink-0"
                    style={{ width: px, height: px }}
                  >
                    <img
                      src={REFERENCE_AVATAR_URL}
                      alt={`${px}px 参考`}
                      className="rounded-full object-cover z-[1] pointer-events-none"
                      style={{ width: m.avatarSize, height: m.avatarSize }}
                    />
                    {versionedUrl && (
                      <img
                        src={versionedUrl}
                        alt=""
                        crossOrigin={
                          versionedUrl.includes('cloudinary.com') ? 'anonymous' : undefined
                        }
                        className="absolute top-1/2 left-1/2 z-[2] object-contain pointer-events-none max-w-none max-h-none"
                        style={{
                          width: m.frameSize,
                          height: m.frameSize,
                          transform: `translate(calc(-50% + ${m.frameOffsetXPx}px), calc(-50% + ${m.frameOffsetYPx}px))`,
                        }}
                      />
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {px}px
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 右侧精细调节面板 */}
        <div className="lg:col-span-7 space-y-3.5">
          {controls.map((ctrl) => (
            <div
              key={ctrl.key}
              className="rounded-xl border border-slate-200/70 dark:border-slate-700/70 bg-white/85 dark:bg-slate-800/70 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {ctrl.label}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`减小 ${ctrl.label}`}
                    onClick={() => stepField(ctrl.key, -ctrl.step)}
                    className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    step={ctrl.step}
                    min={ctrl.min}
                    max={ctrl.max}
                    value={cal[ctrl.key]}
                    onChange={(e) => {
                      const num = Number.parseFloat(e.target.value);
                      if (Number.isFinite(num)) updateField(ctrl.key, num);
                    }}
                    className="w-20 h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-center text-slate-900 dark:text-white outline-none focus:border-sky-500"
                  />
                  <span className="text-[11px] font-mono text-slate-400 w-4">{ctrl.unit}</span>
                  <button
                    type="button"
                    aria-label={`增大 ${ctrl.label}`}
                    onClick={() => stepField(ctrl.key, ctrl.step)}
                    className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                step={ctrl.step}
                value={cal[ctrl.key]}
                onChange={(e) => updateField(ctrl.key, Number.parseFloat(e.target.value))}
                className="w-full accent-sky-600 cursor-pointer"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default CosmeticCalibrator;
