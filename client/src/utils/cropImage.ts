// client/src/utils/cropImage.ts

export interface PixelCropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlipOptions {
  horizontal: boolean;
  vertical: boolean;
}

export type FilterPresetId = 'none' | 'seasalt' | 'warm' | 'vivid' | 'mono' | 'dream';

export interface ImageFilterOptions {
  preset: FilterPresetId;
  brightness: number; // 50 - 150
  contrast: number; // 50 - 150
  saturate: number; // 0 - 200
}

export interface TextStickerItem {
  id: string;
  text: string;
  x: number; // 0 - 100 percentage of cropped width
  y: number; // 0 - 100 percentage of cropped height
  color: string;
  strokeColor: string;
  fontSize: number; // px relative to 400px base canvas
  bold?: boolean;
}

export interface CroppedImageResult {
  dataUrl: string;
  blob: Blob;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
}

export interface RenderCroppedOptions {
  imageSrc: string;
  pixelCrop: PixelCropArea;
  rotation?: number;
  flip?: FlipOptions;
  filters?: ImageFilterOptions;
  stickers?: TextStickerItem[];
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  quality?: number;
  maxOutputSize?: number;
  circularMask?: boolean;
}

export const DEFAULT_FILTERS: ImageFilterOptions = {
  preset: 'none',
  brightness: 100,
  contrast: 100,
  saturate: 100,
};

export const FILTER_PRESET_MAP: Record<FilterPresetId, { label: string; extraCss: string }> = {
  none: { label: '原图', extraCss: '' },
  seasalt: { label: '海盐', extraCss: 'hue-rotate(-8deg) brightness(1.04) saturate(1.08)' },
  warm: { label: '暖阳', extraCss: 'sepia(0.18) brightness(1.04) saturate(1.12)' },
  vivid: { label: '鲜艳', extraCss: 'contrast(1.12) saturate(1.32)' },
  mono: { label: '黑白', extraCss: 'grayscale(1) contrast(1.08)' },
  dream: { label: '梦境', extraCss: 'brightness(1.06) contrast(0.95) saturate(1.2) hue-rotate(10deg)' },
};

export function buildCssFilterString(filters: ImageFilterOptions = DEFAULT_FILTERS): string {
  const base = `brightness(${filters.brightness / 100}) contrast(${filters.contrast / 100}) saturate(${filters.saturate / 100})`;
  const preset = FILTER_PRESET_MAP[filters.preset]?.extraCss || '';
  return [base, preset].filter(Boolean).join(' ');
}

export const getRadianAngle = (degreeValue: number): number => {
  return (degreeValue * Math.PI) / 180;
};

export const rotateSize = (width: number, height: number, rotation: number) => {
  const rotRad = getRadianAngle(rotation);
  return {
    width: Math.abs(Math.cos(rotRad) * width) + Math.abs(Math.sin(rotRad) * height),
    height: Math.abs(Math.sin(rotRad) * width) + Math.abs(Math.cos(rotRad) * height),
  };
};

function createImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', (error) => reject(error));
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      image.setAttribute('crossOrigin', 'anonymous');
    }
    image.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('导出图片 Blob 失败'));
        }
      },
      mimeType,
      quality
    );
  });
}

export async function renderCroppedImage({
  imageSrc,
  pixelCrop,
  rotation = 0,
  flip = { horizontal: false, vertical: false },
  filters = DEFAULT_FILTERS,
  stickers = [],
  mimeType = 'image/jpeg',
  quality = 0.92,
  maxOutputSize = 1024,
  circularMask = false,
}: RenderCroppedOptions): Promise<CroppedImageResult> {
  const image = await createImage(imageSrc);
  const stageCanvas = document.createElement('canvas');
  const stageCtx = stageCanvas.getContext('2d');
  if (!stageCtx) {
    throw new Error('无法初始化画布上下文');
  }

  const rotRad = getRadianAngle(rotation);
  const { width: bBoxWidth, height: bBoxHeight } = rotateSize(image.width, image.height, rotation);

  stageCanvas.width = Math.max(1, Math.round(bBoxWidth));
  stageCanvas.height = Math.max(1, Math.round(bBoxHeight));

  stageCtx.filter = buildCssFilterString(filters);
  stageCtx.translate(stageCanvas.width / 2, stageCanvas.height / 2);
  stageCtx.rotate(rotRad);
  stageCtx.scale(flip.horizontal ? -1 : 1, flip.vertical ? -1 : 1);
  stageCtx.translate(-image.width / 2, -image.height / 2);
  stageCtx.drawImage(image, 0, 0);

  const safeW = Math.max(1, Math.round(pixelCrop.width));
  const safeH = Math.max(1, Math.round(pixelCrop.height));
  const scaleDown = Math.min(1, maxOutputSize / Math.max(safeW, safeH));
  const outW = Math.max(1, Math.round(safeW * scaleDown));
  const outH = Math.max(1, Math.round(safeH * scaleDown));

  const outCanvas = document.createElement('canvas');
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('无法初始化导出画布');
  }

  outCanvas.width = outW;
  outCanvas.height = outH;

  if (mimeType === 'image/jpeg') {
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, outW, outH);
  }

  if (circularMask && mimeType === 'image/png') {
    outCtx.save();
    outCtx.beginPath();
    outCtx.arc(outW / 2, outH / 2, Math.min(outW, outH) / 2, 0, Math.PI * 2);
    outCtx.closePath();
    outCtx.clip();
  }

  const srcX = pixelCrop.x;
  const srcY = pixelCrop.y;
  const srcW = Math.max(1, pixelCrop.width);
  const srcH = Math.max(1, pixelCrop.height);

  const intersectX1 = Math.max(0, srcX);
  const intersectY1 = Math.max(0, srcY);
  const intersectX2 = Math.min(stageCanvas.width, srcX + srcW);
  const intersectY2 = Math.min(stageCanvas.height, srcY + srcH);

  const clipW = Math.max(0, intersectX2 - intersectX1);
  const clipH = Math.max(0, intersectY2 - intersectY1);

  if (clipW > 0 && clipH > 0) {
    const dstX = ((intersectX1 - srcX) / srcW) * outW;
    const dstY = ((intersectY1 - srcY) / srcH) * outH;
    const dstW = (clipW / srcW) * outW;
    const dstH = (clipH / srcH) * outH;

    outCtx.drawImage(
      stageCanvas,
      intersectX1,
      intersectY1,
      clipW,
      clipH,
      dstX,
      dstY,
      dstW,
      dstH
    );
  }

  if (circularMask && mimeType === 'image/png') {
    outCtx.restore();
  }

  // 绘制文字贴纸
  if (stickers.length > 0) {
    const scaleRatio = Math.min(outW, outH) / 400;
    for (const sticker of stickers) {
      if (!sticker.text.trim()) continue;
      const fontPx = Math.max(14, Math.round(sticker.fontSize * scaleRatio));
      const posX = (sticker.x / 100) * outW;
      const posY = (sticker.y / 100) * outH;
      outCtx.save();
      outCtx.font = `${sticker.bold !== false ? '700' : '500'} ${fontPx}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      outCtx.textAlign = 'center';
      outCtx.textBaseline = 'middle';
      outCtx.lineJoin = 'round';
      outCtx.lineWidth = Math.max(2, Math.round(fontPx * 0.14));
      outCtx.strokeStyle = sticker.strokeColor || '#0f172a';
      outCtx.strokeText(sticker.text, posX, posY);
      outCtx.fillStyle = sticker.color || '#ffffff';
      outCtx.fillText(sticker.text, posX, posY);
      outCtx.restore();
    }
  }

  const dataUrl = outCanvas.toDataURL(mimeType, quality);
  const blob = await canvasToBlob(outCanvas, mimeType, quality);

  return {
    dataUrl,
    blob,
    width: outW,
    height: outH,
    mimeType,
  };
}

export async function getCroppedImg(
  imageSrc: string,
  pixelCrop: PixelCropArea,
  rotation = 0,
  flip: FlipOptions = { horizontal: false, vertical: false }
): Promise<string> {
  const result = await renderCroppedImage({
    imageSrc,
    pixelCrop,
    rotation,
    flip,
  });
  return result.dataUrl;
}
