import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompressionLadder,
  computeBlobFingerprint,
  computeScaledDimensions,
  estimateDataUrlBinaryBytes,
  isAllowedRasterMime,
  isSafeDisplayImageSrc,
  isSafeRasterDataUrl,
  MAX_MODERATION_BASE64_BYTES,
} from './imageCompressionHelpers';

test('isAllowedRasterMime and isSafeRasterDataUrl reject SVG and accept raster formats', () => {
  assert.equal(isAllowedRasterMime('image/webp'), true);
  assert.equal(isAllowedRasterMime('image/JPEG'), true);
  assert.equal(isAllowedRasterMime('image/png'), true);
  assert.equal(isAllowedRasterMime('image/gif'), true);
  assert.equal(isAllowedRasterMime('image/svg+xml'), false);
  assert.equal(isAllowedRasterMime('text/html'), false);

  assert.equal(isSafeRasterDataUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4'), true);
  assert.equal(isSafeRasterDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeRasterDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isSafeRasterDataUrl('javascript:alert(1)'), false);
});

test('isSafeDisplayImageSrc permits https and safe raster DataURLs while blocking dangerous schemes', () => {
  assert.equal(isSafeDisplayImageSrc('https://res.cloudinary.com/demo/image/upload/a.webp'), true);
  assert.equal(isSafeDisplayImageSrc('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeDisplayImageSrc('/assets/logo.png'), true);
  assert.equal(isSafeDisplayImageSrc('//evil.example/x.png'), false);
  assert.equal(isSafeDisplayImageSrc('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeDisplayImageSrc('javascript:alert(1)'), false);
});

test('estimateDataUrlBinaryBytes computes decoded byte size accurately', () => {
  const oneByte = 'data:image/webp;base64,QQ==';
  const threeBytes = 'data:image/webp;base64,QUJD';
  assert.equal(estimateDataUrlBinaryBytes(oneByte), 1);
  assert.equal(estimateDataUrlBinaryBytes(threeBytes), 3);
  assert.equal(MAX_MODERATION_BASE64_BYTES, 512000);
});

test('computeScaledDimensions preserves aspect ratio within maxEdge', () => {
  assert.deepEqual(computeScaledDimensions(2560, 1280, 1280), { width: 1280, height: 640 });
  assert.deepEqual(computeScaledDimensions(800, 600, 1280), { width: 800, height: 600 });
  assert.deepEqual(computeScaledDimensions(1080, 1920, 960), { width: 540, height: 960 });
});

test('buildCompressionLadder prioritizes WebP steps before JPEG fallback', () => {
  const steps = buildCompressionLadder(2400, 1600);
  assert.ok(steps.length > 5);
  assert.equal(steps[0].mimeType, 'image/webp');
  assert.equal(steps[steps.length - 1].mimeType, 'image/jpeg');
});

test('computeBlobFingerprint produces stable deterministic hash for identical bytes', async () => {
  const a = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const b = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const c = new Uint8Array([1, 2, 3, 4, 5, 7]);
  const fpA = await computeBlobFingerprint(a, 'image/png', a.length);
  const fpB = await computeBlobFingerprint(b, 'image/png', b.length);
  const fpC = await computeBlobFingerprint(c, 'image/png', c.length);
  assert.equal(fpA, fpB);
  assert.notEqual(fpA, fpC);
});
