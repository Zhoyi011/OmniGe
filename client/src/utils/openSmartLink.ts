// client/src/utils/openSmartLink.ts
import toast from 'react-hot-toast';
import { isCapacitorApp, isTauriDesktop } from './platform';
import { resolveCapacitorPlugin } from './capacitorBridge';
import {
  buildSafeNavigationUrl,
  openExternalUrlSafely,
  triggerSafeAnchorOpen,
} from '../constants/externalLinks';

/**
 * 智能外链浏览器 (Web / PWA / Capacitor / Tauri V2，并校验可信自定义协议白名单)
 */
export async function openSmartLink(url: string): Promise<void> {
  if (!url) return;

  const validated = buildSafeNavigationUrl(url);
  if (!validated) {
    console.warn('⚠️ [SmartLink] 已拦截不安全或未列入白名单的链接协议:', url);
    toast.error('不支持或存在风险的链接协议');
    return;
  }

  const { url: formattedUrl, isCustomScheme } = validated;

  if (isTauriDesktop()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(formattedUrl);
      return;
    } catch (err) {
      console.warn('⚠️ [SmartLink] Tauri opener fallback:', err);
    }
  }

  if (isCapacitorApp()) {
    if (isCustomScheme) {
      try {
        window.location.href = formattedUrl;
      } catch (err) {
        console.warn('⚠️ [SmartLink] Capacitor custom scheme launch failed:', err);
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
        await Browser.open({ url: formattedUrl });
        return;
      }
    } catch (err) {
      console.warn('⚠️ [SmartLink] Capacitor Browser fallback:', err);
    }
  }

  if (isCustomScheme) {
    const link = document.createElement('a');
    link.href = formattedUrl;
    link.rel = 'noopener noreferrer';
    link.click();
    return;
  }

  const result = openExternalUrlSafely(formattedUrl, undefined, triggerSafeAnchorOpen);
  if (result.blocked) {
    toast.error('浏览器拦截了新窗口，请允许弹窗或长按复制链接手动打开');
  }
}
