// client/src/utils/canvasCutoutHelpers.ts
// 纯像素缓冲区抠图与精修工具（与 DOM 解耦，便于单元测试和离屏 Canvas 复用）

export interface SmartCutoutOptions {
  /** 颜色容差（0 ~ 120），数值越大移除的近白像素越宽 */
  tolerance: number;
  /** 柔边过渡宽度（0 ~ 100），控制边界半透明平滑羽化 */
  feather: number;
  /** 背景亮度阈值（默认 220，0 ~ 255） */
  whiteThreshold?: number;
}

export interface SmartCutoutResult {
  output: Uint8ClampedArray;
  removedCount: number;
  featheredCount: number;
}

export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
  maxEntries: number;
}

export function colorDistanceRgb(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function getLuminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * 智能去除白色背景：
 * - 仅从画布四条外围边缘连通扩展，严格保护内部白色高光、珠光与装饰细节
 * - 在边缘外扩带柔边羽化过渡，避免生硬锯齿
 */
export function smartRemoveWhiteBackground(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  options: SmartCutoutOptions
): SmartCutoutResult {
  const pixelCount = width * height;
  const output = new Uint8ClampedArray(source);
  if (pixelCount <= 0 || source.length < pixelCount * 4) {
    return { output, removedCount: 0, featheredCount: 0 };
  }

  const tolerance = Math.max(0, Math.min(180, options.tolerance));
  const feather = Math.max(0, Math.min(100, options.feather));
  const whiteThreshold = options.whiteThreshold ?? Math.max(150, 255 - tolerance * 0.85);
  const visited = new Uint8Array(pixelCount);
  const removedMask = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  let head = 0;
  let tail = 0;

  const isCandidateWhite = (idx: number): boolean => {
    const p = idx * 4;
    const a = source[p + 3];
    if (a === 0) return true;
    const r = source[p];
    const g = source[p + 1];
    const b = source[p + 2];
    const dist = colorDistanceRgb(r, g, b, 255, 255, 255);
    const lum = getLuminance(r, g, b);
    const maxChannel = Math.max(r, g, b);
    const minChannel = Math.min(r, g, b);
    const chroma = maxChannel - minChannel;
    return dist <= tolerance * 1.45 && lum >= whiteThreshold && chroma <= Math.max(24, tolerance * 0.9);
  };

  const enqueueIfBg = (x: number, y: number): void => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (!isCandidateWhite(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  // 从四条外围边缘入队，保证内部孤立白色高光不被误删
  for (let x = 0; x < width; x++) {
    enqueueIfBg(x, 0);
    if (height > 1) enqueueIfBg(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfBg(0, y);
    if (width > 1) enqueueIfBg(width - 1, y);
  }

  let removedCount = 0;
  while (head < tail) {
    const idx = queue[head++];
    removedMask[idx] = 1;
    const p = idx * 4;
    if (output[p + 3] > 0) {
      output[p + 3] = 0;
      removedCount++;
    }

    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) enqueueIfBg(x - 1, y);
    if (x + 1 < width) enqueueIfBg(x + 1, y);
    if (y > 0) enqueueIfBg(x, y - 1);
    if (y + 1 < height) enqueueIfBg(x, y + 1);
  }

  // 对紧邻被移除背景的 1px 边界执行柔边抗锯齿过渡
  let featheredCount = 0;
  if (feather > 0) {
    const featherStrength = feather / 100;
    const softDistLimit = Math.max(tolerance * 2.1, 45);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (removedMask[idx]) continue;

        let touchesRemoved = false;
        if (x > 0 && removedMask[idx - 1]) touchesRemoved = true;
        else if (x + 1 < width && removedMask[idx + 1]) touchesRemoved = true;
        else if (y > 0 && removedMask[idx - width]) touchesRemoved = true;
        else if (y + 1 < height && removedMask[idx + width]) touchesRemoved = true;

        if (!touchesRemoved) continue;
        const p = idx * 4;
        const origA = output[p + 3];
        if (origA === 0) continue;
        const dist = colorDistanceRgb(output[p], output[p + 1], output[p + 2], 255, 255, 255);
        if (dist < softDistLimit) {
          const ratio = Math.min(1, Math.max(0, dist / softDistLimit));
          const targetAlpha = Math.round(origA * (1 - featherStrength * (1 - ratio)));
          if (targetAlpha < origA) {
            output[p + 3] = targetAlpha;
            featheredCount++;
          }
        }
      }
    }
  }

  return { output, removedCount, featheredCount };
}

/**
 * 魔棒 / 相邻同色连通区域选择（4 邻域 BFS）
 */
export function floodFillRegionMask(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  tolerance: number
): Uint8Array {
  const pixelCount = width * height;
  const mask = new Uint8Array(pixelCount);
  if (
    pixelCount <= 0 ||
    seedX < 0 ||
    seedY < 0 ||
    seedX >= width ||
    seedY >= height ||
    source.length < pixelCount * 4
  ) {
    return mask;
  }

  const sx = Math.floor(seedX);
  const sy = Math.floor(seedY);
  const seedIdx = sy * width + sx;
  const sp = seedIdx * 4;
  const sr = source[sp];
  const sg = source[sp + 1];
  const sb = source[sp + 2];
  const sa = source[sp + 3];
  const maxDist = Math.max(0, Math.min(255, tolerance)) * 1.75;

  const queue = new Int32Array(pixelCount);
  let head = 0;
  let tail = 0;
  mask[seedIdx] = 1;
  queue[tail++] = seedIdx;

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    const tryVisit = (nx: number, ny: number): void => {
      const nIdx = ny * width + nx;
      if (mask[nIdx]) return;
      const np = nIdx * 4;
      const dr = source[np] - sr;
      const dg = source[np + 1] - sg;
      const db = source[np + 2] - sb;
      const da = source[np + 3] - sa;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db + da * da * 0.5);
      if (dist <= maxDist) {
        mask[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    };

    if (x > 0) tryVisit(x - 1, y);
    if (x + 1 < width) tryVisit(x + 1, y);
    if (y > 0) tryVisit(x, y - 1);
    if (y + 1 < height) tryVisit(x, y + 1);
  }

  return mask;
}

/**
 * 将连通区域遮罩应用到目标像素缓冲区（支持擦除 / 从原图还原两种模式）
 */
export function applyRegionMode(
  current: Uint8ClampedArray,
  original: Uint8ClampedArray,
  mask: Uint8Array,
  mode: 'erase' | 'restore'
): number {
  let changed = 0;
  const count = mask.length;
  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue;
    const p = i * 4;
    if (mode === 'erase') {
      if (current[p + 3] !== 0) {
        current[p + 3] = 0;
        changed++;
      }
    } else if (
      current[p] !== original[p] ||
      current[p + 1] !== original[p + 1] ||
      current[p + 2] !== original[p + 2] ||
      current[p + 3] !== original[p + 3]
    ) {
      current[p] = original[p];
      current[p + 1] = original[p + 1];
      current[p + 2] = original[p + 2];
      current[p + 3] = original[p + 3];
      changed++;
    }
  }
  return changed;
}

/**
 * 圆形软边笔刷操作（橡皮擦除 / 从原图还原）
 */
export function applyBrushCircle(
  current: Uint8ClampedArray,
  original: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  mode: 'erase' | 'restore',
  hardness = 0.72
): number {
  const r = Math.max(1, radius);
  const rSq = r * r;
  const innerR = r * Math.max(0.1, Math.min(0.98, hardness));
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));
  let changed = 0;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const distSq = dx * dx + dy * dy;
      if (distSq > rSq) continue;
      const dist = Math.sqrt(distSq);
      const strength = dist <= innerR ? 1 : Math.max(0, 1 - (dist - innerR) / (r - innerR));
      const p = (y * width + x) * 4;

      if (mode === 'erase') {
        const nextAlpha = Math.round(current[p + 3] * (1 - strength));
        if (nextAlpha !== current[p + 3]) {
          current[p + 3] = nextAlpha;
          changed++;
        }
      } else {
        const origA = original[p + 3];
        const nextAlpha = Math.round(current[p + 3] + (origA - current[p + 3]) * strength);
        if (nextAlpha !== current[p + 3] || current[p] !== original[p]) {
          current[p] = original[p];
          current[p + 1] = original[p + 1];
          current[p + 2] = original[p + 2];
          current[p + 3] = nextAlpha;
          changed++;
        }
      }
    }
  }

  return changed;
}

/** 有界 Undo/Redo 历史栈（防止大尺寸画布内存膨胀） */
export function createHistoryStack<T>(initial: T, maxEntries = 12): HistoryStack<T> {
  return {
    past: [],
    present: initial,
    future: [],
    maxEntries: Math.max(2, maxEntries),
  };
}

export function pushHistory<T>(stack: HistoryStack<T>, next: T): HistoryStack<T> {
  const past = [...stack.past, stack.present];
  if (past.length > stack.maxEntries) {
    past.splice(0, past.length - stack.maxEntries);
  }
  return {
    ...stack,
    past,
    present: next,
    future: [],
  };
}

export function undoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  return {
    ...stack,
    past: stack.past.slice(0, -1),
    present: previous,
    future: [stack.present, ...stack.future],
  };
}

export function redoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  return {
    ...stack,
    past: [...stack.past, stack.present],
    present: next,
    future: stack.future.slice(1),
  };
}
