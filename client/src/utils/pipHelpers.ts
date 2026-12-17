// client/src/utils/pipHelpers.ts
// Android/Web 画中画（Picture-in-Picture）自适应档位解析与偏好持久化工具

export type PipTier = 'minimal' | 'compact' | 'full';
export type PipTierPreference = 'auto' | PipTier;
export type PipPreviewSizePreset = 'tiny' | 'standard' | 'wide';

export const PIP_TIER_STORAGE_KEY = 'omnige_pip_tier_pref_v1';

export const PIP_PREVIEW_DIMENSIONS: Record<
  PipPreviewSizePreset,
  { width: number; height: number; label: string }
> = {
  tiny: { width: 210, height: 118, label: '极小' },
  standard: { width: 280, height: 158, label: '标准' },
  wide: { width: 352, height: 198, label: '宽屏' },
};

export function resolveEffectivePipTier(params: {
  preference: PipTierPreference;
  width: number;
  height: number;
}): PipTier {
  const safeW = Number.isFinite(params.width) && params.width > 0 ? params.width : 280;
  const safeH = Number.isFinite(params.height) && params.height > 0 ? params.height : 158;

  // 超小窗口（如 Android 极窄 PiP 默认尺寸）强制退化为 minimal，防止控件溢出或裁切
  if (safeW < 195 || safeH < 108) {
    return 'minimal';
  }

  if (params.preference !== 'auto') {
    if (params.preference === 'full' && (safeW < 250 || safeH < 140)) {
      return 'compact';
    }
    return params.preference;
  }

  if (safeW < 235 || safeH < 130) {
    return 'minimal';
  }
  if (safeW < 315 || safeH < 175) {
    return 'compact';
  }
  return 'full';
}

export function cyclePipTierPreference(current: PipTierPreference): PipTierPreference {
  switch (current) {
    case 'auto':
      return 'minimal';
    case 'minimal':
      return 'compact';
    case 'compact':
      return 'full';
    case 'full':
    default:
      return 'auto';
  }
}

export function getPipTierLabel(pref: PipTierPreference): string {
  switch (pref) {
    case 'minimal':
      return '极简';
    case 'compact':
      return '紧凑';
    case 'full':
      return '完整';
    case 'auto':
    default:
      return '自适应';
  }
}

export function isTinyViewportForNativePip(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width <= 480 && height <= 340;
}

export function isWebPipDebugEnabled(
  search?: string,
  envFlag?: string | boolean
): boolean {
  if (envFlag === true || envFlag === 'true' || envFlag === '1') {
    return true;
  }
  if (!search || typeof search !== 'string') {
    return false;
  }
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const value = (params.get('debugPip') || '').trim().toLowerCase();
    return value === '1' || value === 'true';
  } catch {
    return false;
  }
}

export interface PipCapabilityState {
  pipSupported: boolean;
  canUseNativePip: boolean;
  canUseWebPipPreview: boolean;
}

export function resolvePipCapability(params: {
  isNativePlatform: boolean;
  nativePluginSupported: boolean;
  webDebugEnabled?: boolean;
}): PipCapabilityState {
  const canUseNativePip = Boolean(params.isNativePlatform && params.nativePluginSupported);
  const canUseWebPipPreview = Boolean(!params.isNativePlatform && params.webDebugEnabled);
  return {
    pipSupported: canUseNativePip || canUseWebPipPreview,
    canUseNativePip,
    canUseWebPipPreview,
  };
}

export function resolvePipSurfaceState(params: {
  isNativePlatform: boolean;
  isNativePip: boolean;
  webPipPreviewActive: boolean;
  canUseWebPipPreview: boolean;
  viewportWidth: number;
  viewportHeight: number;
}): {
  isOsPipViewport: boolean;
  isPipSurfaceActive: boolean;
  isFullBleedPip: boolean;
} {
  const isOsPipViewport =
    Boolean(params.isNativePlatform) &&
    isTinyViewportForNativePip(params.viewportWidth, params.viewportHeight);
  const allowNativeSurface = Boolean(
    params.isNativePlatform && (params.isNativePip || isOsPipViewport)
  );
  const allowWebPreview = Boolean(
    !params.isNativePlatform && params.canUseWebPipPreview && params.webPipPreviewActive
  );
  return {
    isOsPipViewport,
    isPipSurfaceActive: allowNativeSurface || allowWebPreview,
    isFullBleedPip: allowNativeSurface,
  };
}

export function shouldSuppressPrivacyLockForPip(params: {
  isPipMode: boolean;
  viewportWidth: number;
  viewportHeight: number;
  isNativePlatform?: boolean;
}): boolean {
  return Boolean(
    params.isPipMode ||
      (params.isNativePlatform &&
        isTinyViewportForNativePip(params.viewportWidth, params.viewportHeight))
  );
}

export function resolvePipMinimalLyricLine(params: {
  status: string;
  lines: ReadonlyArray<{ text?: string | null }>;
  activeIndex: number;
}): string {
  if (params.status !== 'synced') return '';
  if (!Number.isInteger(params.activeIndex) || params.activeIndex < 0 || params.activeIndex >= params.lines.length) {
    return '';
  }
  const text = params.lines[params.activeIndex]?.text;
  if (typeof text !== 'string') return '';
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return trimmed;
}

export function loadPipTierPreference(): PipTierPreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(PIP_TIER_STORAGE_KEY);
    if (raw === 'minimal' || raw === 'compact' || raw === 'full' || raw === 'auto') {
      return raw;
    }
  } catch {
    // ignore storage read error
  }
  return 'auto';
}

export function persistPipTierPreference(pref: PipTierPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PIP_TIER_STORAGE_KEY, pref);
  } catch {
    // ignore storage write error
  }
}
