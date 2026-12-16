// client/src/utils/openLink.ts
import { isCapacitorApp, isTauriDesktop } from './platform';
import { resolveCapacitorPlugin } from './capacitorBridge';

/**
 * 统一超链接打开逻辑（自动适配 Web / Capacitor / Tauri V2）
 */
export async function openLink(url: string): Promise<void> {
  if (!url) return;

  let targetUrl = url.trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = 'https://' + targetUrl;
  }

  if (isTauriDesktop()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(targetUrl);
      return;
    } catch (err) {
      console.warn('[openLink] Tauri opener fallback to window.open:', err);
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
        await Browser.open({ url: targetUrl });
        return;
      }
    } catch (err) {
      console.warn('[openLink] Capacitor Browser fallback to window.open:', err);
    }
  }

  window.open(targetUrl, '_blank', 'noopener,noreferrer');
}
