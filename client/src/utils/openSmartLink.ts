// client/src/utils/openSmartLink.ts
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import toast from 'react-hot-toast';

/**
 * 智能外链浏览器 (In-App Smart Link Browser)
 * - Android APK 原生端: 调起 Chrome Custom Tabs 并配置暗黑沉浸式顶栏
 * - Web / PWA 端: 降级使用 window.open(url, '_blank')，避免 iframe 嵌套跨域安全报错
 */
export async function openSmartLink(url: string, title?: string): Promise<void> {
  if (!url) return;

  // 格式化 URL 补全 http/https
  let formattedUrl = url.trim();
  if (!/^https?:\/\//i.test(formattedUrl)) {
    formattedUrl = `https://${formattedUrl}`;
  }

  try {
    if (Capacitor.isNativePlatform()) {
      // 📱 Android Native WebView / Capacitor 环境
      await Browser.open({
        url: formattedUrl,
        windowName: '_self',
        toolbarColor: '#0f172a' // 深色主题匹配万物阁风格
      });
    } else {
      // 🌐 Web / PWA 环境
      const newWin = window.open(formattedUrl, '_blank', 'noopener,noreferrer');
      if (!newWin) {
        toast.error('浏览器拦截了弹窗，请允许弹窗后重试');
      }
    }
  } catch (err) {
    console.error('⚠️ [SmartLink] 无法打开外部链接:', err);
    // 降级使用基础 a 标签触发
    const link = document.createElement('a');
    link.href = formattedUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  }
}
