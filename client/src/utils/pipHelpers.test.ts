import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PIP_PREVIEW_DIMENSIONS,
  cyclePipTierPreference,
  getPipTierLabel,
  isTinyViewportForNativePip,
  resolveEffectivePipTier,
  resolvePipMinimalLyricLine,
  shouldSuppressPrivacyLockForPip,
} from './pipHelpers';

test('resolveEffectivePipTier adapts automatically by PiP window dimensions', () => {
  assert.equal(
    resolveEffectivePipTier({ preference: 'auto', width: 210, height: 118 }),
    'minimal'
  );
  assert.equal(
    resolveEffectivePipTier({ preference: 'auto', width: 280, height: 158 }),
    'compact'
  );
  assert.equal(
    resolveEffectivePipTier({ preference: 'auto', width: 352, height: 198 }),
    'full'
  );
});

test('resolveEffectivePipTier clamps unsafe manual overrides on ultra-tiny PiP windows', () => {
  assert.equal(
    resolveEffectivePipTier({ preference: 'full', width: 185, height: 104 }),
    'minimal'
  );
  assert.equal(
    resolveEffectivePipTier({ preference: 'compact', width: 185, height: 104 }),
    'minimal'
  );
  assert.equal(
    resolveEffectivePipTier({ preference: 'full', width: 230, height: 128 }),
    'compact'
  );
  assert.equal(
    resolveEffectivePipTier({ preference: 'minimal', width: 360, height: 210 }),
    'minimal'
  );
  assert.equal(
    resolveEffectivePipTier({ preference: 'full', width: 352, height: 198 }),
    'full'
  );
});

test('cyclePipTierPreference rotates cleanly through auto -> minimal -> compact -> full -> auto', () => {
  assert.equal(cyclePipTierPreference('auto'), 'minimal');
  assert.equal(cyclePipTierPreference('minimal'), 'compact');
  assert.equal(cyclePipTierPreference('compact'), 'full');
  assert.equal(cyclePipTierPreference('full'), 'auto');
});

test('getPipTierLabel and viewport classification return expected values', () => {
  assert.equal(getPipTierLabel('auto'), '自适应');
  assert.equal(getPipTierLabel('minimal'), '极简');
  assert.equal(getPipTierLabel('compact'), '紧凑');
  assert.equal(getPipTierLabel('full'), '完整');

  assert.equal(isTinyViewportForNativePip(280, 158), true);
  assert.equal(isTinyViewportForNativePip(390, 844), false);
  assert.equal(PIP_PREVIEW_DIMENSIONS.tiny.width < PIP_PREVIEW_DIMENSIONS.standard.width, true);
  assert.equal(PIP_PREVIEW_DIMENSIONS.standard.width < PIP_PREVIEW_DIMENSIONS.wide.width, true);
});

test('shouldSuppressPrivacyLockForPip suppresses privacy lock during PiP mode or tiny OS PiP viewport', () => {
  assert.equal(
    shouldSuppressPrivacyLockForPip({ isPipMode: true, viewportWidth: 1440, viewportHeight: 900 }),
    true
  );
  assert.equal(
    shouldSuppressPrivacyLockForPip({ isPipMode: false, viewportWidth: 280, viewportHeight: 158 }),
    true
  );
  assert.equal(
    shouldSuppressPrivacyLockForPip({ isPipMode: false, viewportWidth: 390, viewportHeight: 844 }),
    false
  );
});

test('resolvePipMinimalLyricLine extracts non-empty synced lyric line and hides empty/non-synced', () => {
  const lines = [
    { text: '   ' },
    { text: '  海风轻拂过\n你的发梢  ' },
    { text: '' },
  ];
  assert.equal(resolvePipMinimalLyricLine({ status: 'synced', lines, activeIndex: 1 }), '海风轻拂过 你的发梢');
  assert.equal(resolvePipMinimalLyricLine({ status: 'synced', lines, activeIndex: 0 }), '');
  assert.equal(resolvePipMinimalLyricLine({ status: 'synced', lines, activeIndex: 2 }), '');
  assert.equal(resolvePipMinimalLyricLine({ status: 'synced', lines, activeIndex: -1 }), '');
  assert.equal(resolvePipMinimalLyricLine({ status: 'static', lines, activeIndex: 1 }), '');
  assert.equal(resolvePipMinimalLyricLine({ status: 'empty', lines: [], activeIndex: 0 }), '');
});
