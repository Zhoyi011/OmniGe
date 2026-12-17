import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PIP_PREVIEW_DIMENSIONS,
  cyclePipTierPreference,
  getPipTierLabel,
  isTinyViewportForNativePip,
  isWebPipDebugEnabled,
  resolveEffectivePipTier,
  resolvePipCapability,
  resolvePipMinimalLyricLine,
  resolvePipSurfaceState,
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

test('shouldSuppressPrivacyLockForPip suppresses privacy lock during PiP mode or tiny native OS PiP viewport only', () => {
  assert.equal(
    shouldSuppressPrivacyLockForPip({
      isPipMode: true,
      viewportWidth: 1440,
      viewportHeight: 900,
      isNativePlatform: false,
    }),
    true
  );
  assert.equal(
    shouldSuppressPrivacyLockForPip({
      isPipMode: false,
      viewportWidth: 280,
      viewportHeight: 158,
      isNativePlatform: true,
    }),
    true
  );
  assert.equal(
    shouldSuppressPrivacyLockForPip({
      isPipMode: false,
      viewportWidth: 280,
      viewportHeight: 158,
      isNativePlatform: false,
    }),
    false
  );
  assert.equal(
    shouldSuppressPrivacyLockForPip({
      isPipMode: false,
      viewportWidth: 390,
      viewportHeight: 844,
      isNativePlatform: true,
    }),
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

test('isWebPipDebugEnabled stays off by default and enables only with explicit flag', () => {
  assert.equal(isWebPipDebugEnabled('', undefined), false);
  assert.equal(isWebPipDebugEnabled('?room=123&tab=chat', 'false'), false);
  assert.equal(isWebPipDebugEnabled('?debugPip=0', undefined), false);
  assert.equal(isWebPipDebugEnabled('?debugPip=1', undefined), true);
  assert.equal(isWebPipDebugEnabled('?foo=bar&debugPip=true', undefined), true);
  assert.equal(isWebPipDebugEnabled('', 'true'), true);
  assert.equal(isWebPipDebugEnabled('', true), true);
});

test('resolvePipCapability gates PiP strictly to supported native Capacitor or explicit Web debug opt-in', () => {
  assert.deepEqual(
    resolvePipCapability({
      isNativePlatform: false,
      nativePluginSupported: false,
      webDebugEnabled: false,
    }),
    { pipSupported: false, canUseNativePip: false, canUseWebPipPreview: false }
  );

  // Even if something claimed plugin support on non-native web, stay disabled unless debug opt-in
  assert.deepEqual(
    resolvePipCapability({
      isNativePlatform: false,
      nativePluginSupported: true,
      webDebugEnabled: false,
    }),
    { pipSupported: false, canUseNativePip: false, canUseWebPipPreview: false }
  );

  // Android Capacitor with supported PiP
  assert.deepEqual(
    resolvePipCapability({
      isNativePlatform: true,
      nativePluginSupported: true,
      webDebugEnabled: true,
    }),
    { pipSupported: true, canUseNativePip: true, canUseWebPipPreview: false }
  );

  // Android Capacitor where native device/OS reports pipSupported = false
  assert.deepEqual(
    resolvePipCapability({
      isNativePlatform: true,
      nativePluginSupported: false,
      webDebugEnabled: true,
    }),
    { pipSupported: false, canUseNativePip: false, canUseWebPipPreview: false }
  );

  // Explicit Web debug opt-in
  assert.deepEqual(
    resolvePipCapability({
      isNativePlatform: false,
      nativePluginSupported: false,
      webDebugEnabled: true,
    }),
    { pipSupported: true, canUseNativePip: false, canUseWebPipPreview: true }
  );
});

test('resolvePipSurfaceState prevents PiP surface or preview toolbar on normal Web/PWA even at tiny viewports', () => {
  assert.deepEqual(
    resolvePipSurfaceState({
      isNativePlatform: false,
      isNativePip: false,
      webPipPreviewActive: true,
      canUseWebPipPreview: false,
      viewportWidth: 280,
      viewportHeight: 158,
    }),
    { isOsPipViewport: false, isPipSurfaceActive: false, isFullBleedPip: false }
  );

  // Android native OS PiP via pipModeChanged or tiny PiP window always uses full-bleed PiP without Web preview bar
  assert.deepEqual(
    resolvePipSurfaceState({
      isNativePlatform: true,
      isNativePip: true,
      webPipPreviewActive: true,
      canUseWebPipPreview: false,
      viewportWidth: 280,
      viewportHeight: 158,
    }),
    { isOsPipViewport: true, isPipSurfaceActive: true, isFullBleedPip: true }
  );

  assert.deepEqual(
    resolvePipSurfaceState({
      isNativePlatform: true,
      isNativePip: false,
      webPipPreviewActive: false,
      canUseWebPipPreview: false,
      viewportWidth: 280,
      viewportHeight: 158,
    }),
    { isOsPipViewport: true, isPipSurfaceActive: true, isFullBleedPip: true }
  );

  // Explicit Web debug preview renders non-full-bleed preview surface on Web
  assert.deepEqual(
    resolvePipSurfaceState({
      isNativePlatform: false,
      isNativePip: false,
      webPipPreviewActive: true,
      canUseWebPipPreview: true,
      viewportWidth: 1440,
      viewportHeight: 900,
    }),
    { isOsPipViewport: false, isPipSurfaceActive: true, isFullBleedPip: false }
  );
});
