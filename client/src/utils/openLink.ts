// client/src/utils/openLink.ts
import { Browser } from '@capacitor/browser';

const isCapacitor = typeof window !== 'undefined' && (
  ('Capacitor' in window && (window as any).Capacitor?.getPlatform && (window as any).Capacitor.getPlatform() !== 'web') ||
  window.location.protocol === 'file:'
);

/**
 * 统一超链接打开逻辑，支持 Capacitor Browser 插件与普通 Web 浏览器环境
 * @param url 目标链接 URL 字符串
 */
export async function openLink(url: string): Promise<void> {
  if (!url) return;

  // 补全协议头防止无法识别
  let targetUrl = url.trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = 'https://' + targetUrl;
  }

  if (isCapacitor) {
    try {
      console.log('📱 [Capacitor Browser] 正在使用原生内置浏览器打开:', targetUrl);
      await Browser.open({ url: targetUrl });
    } catch (error) {
      console.error('📱 [Capacitor Browser] 原生插件调用失败，降级为 window.open:', error);
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  } else {
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }
}
