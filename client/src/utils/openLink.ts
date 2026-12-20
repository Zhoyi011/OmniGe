// client/src/utils/openLink.ts
import toast from 'react-hot-toast';
import { isCapacitorApp, isTauriDesktop } from './platform';
import { resolveCapacitorPlugin } from './capacitorBridge';
import {
  buildSafeNavigationUrl,
  openExternalUrlSafely,
  triggerSafeAnchorOpen,
} from '../constants/externalLinks';

/**
 * 统一超链接打开逻辑（自动适配 Web / Capacitor / Tauri V2，并校验可信自定义协议白名单）
 */
export async function openLink(url: string): Promise<void> {
  if (!url) return;

  const validated = buildSafeNavigationUrl(url);
  if (!validated) {
    console.warn('[openLink] Blocked unsafe or unsupported URL scheme:', url);
    return;
  }

  const { url: targetUrl, isCustomScheme } = validated;

  if (isTauriDesktop()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(targetUrl);
      return;
    } catch (err) {
      console.warn('[openLink] Tauri opener fallback:', err);
    }
  }

  if (isCapacitorApp()) {
    if (isCustomScheme) {
      try {
        window.location.href = targetUrl;
      } catch (err) {
        console.warn('[openLink] Capacitor custom scheme launch failed:', err);
      }
      return;
    }
    try {
      const Browser = await resolveCapacitorPlugin<{
        open: (options: { url: string }) => Promise<void>;
      }>({
        pluginName: 'Browser',
        scope: '@capacitor',
        packageName: 'browser',
        exportKey: 'Browser',
      });
      if (Browser) {
        await Browser.open({ url: targetUrl });
        return;
      }
    } catch (err) {
      console.warn('[openLink] Capacitor Browser fallback to window.open:', err);
    }
  }

  if (isCustomScheme) {
    const link = document.createElement('a');
    link.href = targetUrl;
    link.rel = 'noopener noreferrer';
    link.click();
    return;
  }

  const result = openExternalUrlSafely(targetUrl, undefined, triggerSafeAnchorOpen);
  if (result.blocked) {
    toast.error('浏览器拦截了新窗口，请允许弹窗或长按复制链接手动打开');
  }
}
