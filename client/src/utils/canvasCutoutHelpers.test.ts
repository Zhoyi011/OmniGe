import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBrushCircle,
  applyRegionMode,
  createHistoryStack,
  floodFillRegionMask,
  pushHistory,
  redoHistory,
  smartRemoveWhiteBackground,
  undoHistory,
} from './canvasCutoutHelpers';

function fillRect(
  buf: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: [number, number, number, number]
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = (y * width + x) * 4;
      buf[p] = rgba[0];
      buf[p + 1] = rgba[1];
      buf[p + 2] = rgba[2];
      buf[p + 3] = rgba[3];
    }
  }
}

test('smartRemoveWhiteBackground removes outer connected white while protecting interior white highlight', () => {
  const width = 7;
  const height = 7;
  const buf = new Uint8ClampedArray(width * height * 4);
  // 全白背景
  fillRect(buf, width, 0, 0, 6, 6, [255, 255, 255, 255]);
  // 中央蓝色边框环
  fillRect(buf, width, 1, 1, 5, 5, [30, 120, 220, 255]);
  // 边框内部孤立纯白高光（必须保留）
  fillRect(buf, width, 3, 3, 3, 3, [255, 255, 255, 255]);

  const result = smartRemoveWhiteBackground(buf, width, height, {
    tolerance: 25,
    feather: 30,
  });

  // 外围角落已被移除
  assert.equal(result.output[3], 0);
  // 内部白色高光必须完好保留
  const centerIdx = (3 * width + 3) * 4;
  assert.equal(result.output[centerIdx + 3], 255);
  assert.equal(result.output[centerIdx], 255);
  assert.ok(result.removedCount > 0);
});

test('floodFillRegionMask and applyRegionMode erase and restore connected pixels', () => {
  const width = 4;
  const height = 4;
  const orig = new Uint8ClampedArray(width * height * 4);
  fillRect(orig, width, 0, 0, 3, 3, [20, 100, 200, 255]);
  fillRect(orig, width, 0, 0, 1, 1, [240, 240, 240, 255]);

  const working = new Uint8ClampedArray(orig);
  const mask = floodFillRegionMask(working, width, height, 0, 0, 15);
  assert.equal(mask[0], 1);
  assert.equal(mask[1], 1);
  assert.equal(mask[4], 1);
  assert.equal(mask[5], 1);
  assert.equal(mask[2], 0);

  const erased = applyRegionMode(working, orig, mask, 'erase');
  assert.equal(erased, 4);
  assert.equal(working[3], 0);

  const restored = applyRegionMode(working, orig, mask, 'restore');
  assert.equal(restored, 4);
  assert.equal(working[3], 255);
});

test('applyBrushCircle erases and restores pixels within radius', () => {
  const width = 5;
  const height = 5;
  const orig = new Uint8ClampedArray(width * height * 4);
  fillRect(orig, width, 0, 0, 4, 4, [50, 150, 250, 255]);
  const working = new Uint8ClampedArray(orig);

  const erased = applyBrushCircle(working, orig, width, height, 2, 2, 1.5, 'erase', 1);
  assert.ok(erased >= 5);
  assert.equal(working[(2 * width + 2) * 4 + 3], 0);

  const restored = applyBrushCircle(working, orig, width, height, 2, 2, 1.5, 'restore', 1);
  assert.ok(restored >= 5);
  assert.equal(working[(2 * width + 2) * 4 + 3], 255);
});

test('bounded history stack caps past entries and supports undo/redo', () => {
  let stack = createHistoryStack('v0', 2);
  stack = pushHistory(stack, 'v1');
  stack = pushHistory(stack, 'v2');
  stack = pushHistory(stack, 'v3');
  assert.equal(stack.past.length, 2);
  assert.deepEqual(stack.past, ['v1', 'v2']);
  assert.equal(stack.present, 'v3');

  stack = undoHistory(stack);
  assert.equal(stack.present, 'v2');
  stack = redoHistory(stack);
  assert.equal(stack.present, 'v3');
});
