// client/src/utils/openSmartLink.ts
import toast from 'react-hot-toast';
import { isCapacitorApp, isTauriDesktop } from './platform';
import { resolveCapacitorPlugin } from './capacitorBridge';

/**
 * 智能外链浏览器 (Web / PWA / Capacitor / Tauri V2)
 */
export async function openSmartLink(url: string): Promise<void> {
  if (!url) return;

  let formattedUrl = url.trim();
  if (!/^https?:\/\//i.test(formattedUrl)) {
    formattedUrl = `https://${formattedUrl}`;
  }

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

  try {
    const newWin = window.open(formattedUrl, '_blank', 'noopener,noreferrer');
    if (!newWin) {
      toast.error('浏览器拦截了弹窗，请允许弹窗后重试');
    }
  } catch (err) {
    console.error('⚠️ [SmartLink] 无法打开外部链接:', err);
    const link = document.createElement('a');
    link.href = formattedUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  }
}
