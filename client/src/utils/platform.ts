// client/src/utils/platform.ts
// 统一跨平台运行时检测与公开 Web 域名解析工具

export const PUBLIC_WEB_ORIGIN = 'https://omnige.ai.studio';

export type RuntimePlatform = 'tauri' | 'capacitor' | 'pwa' | 'web';
export type OperatingSystem = 'windows' | 'linux' | 'macos' | 'android' | 'ios' | 'unknown';

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  if (win.__TAURI_INTERNALS__ || win.__TAURI__) {
    return true;
  }
  const { protocol, hostname } = window.location || {};
  return protocol === 'tauri:' || hostname === 'tauri.localhost';
}

export function isCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  };
  if (typeof win.Capacitor?.isNativePlatform === 'function') {
    try {
      if (win.Capacitor.isNativePlatform()) return true;
    } catch {
      // ignore runtime error
    }
  }
  const capPlatform =
    typeof win.Capacitor?.getPlatform === 'function' ? win.Capacitor.getPlatform() : undefined;
  if (capPlatform === 'android' || capPlatform === 'ios') return true;
  const protocol = window.location?.protocol;
  return protocol === 'capacitor:' || protocol === 'ionic:';
}

export function isPWAStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matchesDisplayMode =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const navigatorStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(matchesDisplayMode || navigatorStandalone);
}

export function getRuntimePlatform(): RuntimePlatform {
  if (isTauriDesktop()) return 'tauri';
  if (isCapacitorApp()) return 'capacitor';
  if (isPWAStandalone()) return 'pwa';
  return 'web';
}

export function getOS(): OperatingSystem {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent.toLowerCase();
  const navPlatform = (
    (navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    ''
  ).toLowerCase();

  if (/android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua) || (navPlatform.includes('mac') && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  if (navPlatform.includes('win') || ua.includes('windows')) return 'windows';
  if (navPlatform.includes('mac') || ua.includes('macintosh')) return 'macos';
  if (navPlatform.includes('linux') || ua.includes('linux')) return 'linux';
  return 'unknown';
}

/**
 * 获取当前环境用于分享与二维码的公开 Web Origin：
 * - 若运行在标准 Web / AI Studio Publish / 本地开发浏览器中，返回当前浏览器 origin
 * - 若运行在 Capacitor / Tauri 等原生容器协议中，返回标准化公开域名 https://omnige.ai.studio
 */
export function getPublicWebOrigin(): string {
  if (typeof window === 'undefined') return PUBLIC_WEB_ORIGIN;
  const { protocol, hostname, origin } = window.location;
  if (
    (protocol === 'http:' || protocol === 'https:') &&
    !isTauriDesktop() &&
    !isCapacitorApp() &&
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1'
  ) {
    return origin.replace(/\/+$/, '');
  }
  if ((protocol === 'http:' || protocol === 'https:') && (hostname === 'localhost' || hostname === '127.0.0.1') && !isCapacitorApp() && !isTauriDesktop()) {
    return origin.replace(/\/+$/, '');
  }
  return PUBLIC_WEB_ORIGIN;
}
