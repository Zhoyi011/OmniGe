import { UAParser } from 'ua-parser-js';

export interface EnvDetectionResult {
  isWebView: boolean;
  isAndroidWebView: boolean;
  isAndroid: boolean;
  isIOS: boolean;
  browserName: string;
  osName: string;
  uaString: string;
}

/**
 * 静默解析并侦测当前用户的运行环境
 */
export const detectEnvironment = (): EnvDetectionResult => {
  const parser = new UAParser();
  const result = parser.getResult();
  const ua = navigator.userAgent || '';
  
  const isAndroid = result.os.name === 'Android' || /Android/i.test(ua);
  const isIOS = result.os.name === 'iOS' || /iPhone|iPad|iPod/i.test(ua);
  
  // WebView 侦测规则：
  // 1. 安卓 WebView：User-Agent 包含 "wv"、"Version/4.0" 等关键字，或者包含 "Crosswalk" 且在安卓系统下
  const isAndroidWebView = isAndroid && (
    /wv/i.test(ua) || 
    /Version\/[0-9.]+/i.test(ua) ||
    ua.includes('; wv)')
  );
  
  // iOS WebView：包含 "AppleWebKit" 但不包含 "Safari" 或者是 Capacitor 壳环境
  const isIOSWebView = isIOS && (
    (/AppleWebKit/i.test(ua) && !/Safari/i.test(ua)) ||
    ('Capacitor' in window || (window as unknown as { Capacitor?: unknown }).Capacitor !== undefined)
  );

  const isWebView = isAndroidWebView || isIOSWebView;

  console.log('🤖 [UA Detector] 静默环境侦测已运行:', {
    isWebView,
    isAndroidWebView,
    isAndroid,
    isIOS,
    browserName: result.browser.name || 'Unknown',
    osName: result.os.name || 'Unknown',
    uaString: ua
  });
  
  return {
    isWebView,
    isAndroidWebView,
    isAndroid,
    isIOS,
    browserName: result.browser.name || 'Unknown',
    osName: result.os.name || 'Unknown',
    uaString: ua
  };
};

export const isAndroidOrEmulatorEnv = (): boolean => {
  const env = detectEnvironment();
  const isCapacitor = typeof window !== 'undefined' && (
    (('Capacitor' in window || (window as unknown as { Capacitor?: unknown }).Capacitor !== undefined) &&
     (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform &&
     (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor.getPlatform() !== 'web') ||
    window.location.protocol === 'file:'
  );

  return env.isAndroid || env.isAndroidWebView || isCapacitor;
};

/**
 * 策略选择分支：
 * 将“是否推荐隐藏 Google 登录或投屏按钮”等策略决策留给调用者，在此输出推荐决策。
 */
export const getEnvPolicy = () => {
  const env = detectEnvironment();
  const isAndroidOrEmulator = isAndroidOrEmulatorEnv();
  
  return {
    ...env,
    isAndroidOrEmulator,
    // 如果是 WebView，推荐使用替代的通话/投屏交互（部分 WebView 对 WebRTC/getDisplayMedia 支持不完整）
    recommendRestrictScreenShare: env.isAndroidWebView || env.isWebView,
  };
};
