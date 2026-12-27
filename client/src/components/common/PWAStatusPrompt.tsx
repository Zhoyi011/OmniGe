// client/src/components/common/PWAStatusPrompt.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Share, PlusSquare, WifiOff, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePWAInstall, useOnlineStatus } from '../../hooks/usePWAInstall';
import { isCapacitorApp, isTauriDesktop } from '../../utils/platform';
import { useI18n } from '../../i18n/i18nContextShared';

interface PWAInstallButtonProps {
  className?: string;
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  compact = false,
}) => {
  const { t } = useI18n();
  const { isInstallable, isInstalled, isIOS, isNativeContainer, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isNativeContainer) {
    return null;
  }

  const handleInstallClick = async () => {
    try {
      const accepted = await install();
      if (accepted) {
        toast.success(t('pwa.installAccepted', '已将「万物阁」安装至桌面，可随时独立窗口打开！'));
      }
    } catch (err) {
      console.error('[PWA] 安装弹窗触发失败:', err);
      toast.error(t('pwa.installFailed', '触发安装失败，请尝试浏览器菜单中的「添加到主屏幕」'));
    }
  };

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={handleInstallClick}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white font-semibold shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-95 transition whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-4 py-2.5 text-sm min-h-[42px]'
        } ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{t('settings.pwaInstallBtn', '立即安装「万物阁」')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold hover:bg-sky-100 dark:hover:bg-sky-900/50 transition whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-4 py-2.5 text-sm min-h-[42px]'
          } ${className}`}
        >
          <PlusSquare className="w-4 h-4 shrink-0" />
          <span>{t('pwa.installOnIOS', '添加到 iOS 主屏幕')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('pwa.iosGuideTitle', '添加到 iPhone / iPad 主屏幕')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-slate-600 dark:text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  {t('pwa.iosStep1', '点击 Safari 底部工具栏的')}{' '}
                  <Share className="w-4 h-4 inline text-sky-500 mx-0.5" />
                  <strong>{t('pwa.iosShare', '分享')}</strong>
                </li>
                <li>
                  {t('pwa.iosStep2', '向下滚动并选择')}{' '}
                  <PlusSquare className="w-4 h-4 inline text-sky-500 mx-0.5" />
                  <strong>{t('pwa.iosAddHome', '添加到主屏幕')}</strong>
                </li>
                <li>{t('pwa.iosStep3', '确认名称后点击右上角「添加」即可像原生 App 一样启动。')}</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              >
                {t('common.close', '我知道了')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useI18n();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-[90] flex items-center gap-2 rounded-xl bg-amber-500/95 backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-white shadow-lg border border-amber-300/40"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{t('pwa.offlineMode', '当前处于离线模式，正在使用本地缓存')}</span>
    </div>
  );
};

export const PWAUpdateManager: React.FC = () => {
  const { t } = useI18n();
  const [needRefresh, setNeedRefresh] = useState(false);
  const needRefreshRef = useRef(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadingRef = useRef(false);
  const lastCheckAtRef = useRef(0);

  useEffect(() => {
    needRefreshRef.current = needRefresh;
  }, [needRefresh]);

  useEffect(() => {
    // 仅在生产构建中启用 Service Worker，避免预览环境与原生容器受缓存干扰
    if (!import.meta.env.PROD) return;
    // 原生容器（Capacitor / Tauri）已内置静态资源，跳过浏览器 Service Worker 注册以免缓存干扰
    if (isCapacitorApp() || isTauriDesktop()) return;
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let cancelled = false;
    const performSafeReload = () => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    const handleControllerChange = () => {
      if (needRefreshRef.current || reloadingRef.current) {
        performSafeReload();
      }
    };
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    const checkWaitingUpdate = () => {
      const reg = registrationRef.current;
      if (!reg) return;
      const now = Date.now();
      if (now - lastCheckAtRef.current < 5 * 60 * 1000) return;
      lastCheckAtRef.current = now;
      void reg.update().catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkWaitingUpdate();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return;
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            needRefreshRef.current = true;
            setNeedRefresh(true);
            window.dispatchEvent(new CustomEvent('pwa-update-available'));
          },
          onOfflineReady() {
            window.dispatchEvent(new CustomEvent('pwa-offline-ready'));
          },
          onRegisteredSW(_swUrl, registration) {
            if (!registration) return;
            registrationRef.current = registration;
            if (registration.waiting) {
              needRefreshRef.current = true;
              setNeedRefresh(true);
              window.dispatchEvent(new CustomEvent('pwa-update-available'));
            }
          },
        });
        updateSWRef.current = updateSW;
      })
      .catch((err) => {
        console.warn('[PWA] Service Worker registration skipped:', err);
      });

    const handleForceUpdate = () => {
      needRefreshRef.current = false;
      setNeedRefresh(false);
      const reg = registrationRef.current;
      const hasWaiting = Boolean(reg?.waiting);
      if (updateSWRef.current && hasWaiting) {
        reloadingRef.current = true;
        void updateSWRef.current(true).catch(() => {
          reloadingRef.current = false;
          performSafeReload();
        });
        // 兜底：避免个别浏览器未触发 controllerchange 时一直停留在 loading
        window.setTimeout(() => {
          if (document.visibilityState === 'visible') {
            window.location.reload();
          }
        }, 3500);
        return;
      }
      performSafeReload();
    };
    window.addEventListener('pwa-apply-update', handleForceUpdate);

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pwa-apply-update', handleForceUpdate);
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[95] max-w-xs sm:max-w-sm rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white border border-sky-500/40 shadow-2xl backdrop-blur-xl p-4 flex items-start gap-3">
      <div className="p-2 rounded-xl bg-sky-500/20 text-sky-400 shrink-0">
        <RefreshCw className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-xs font-bold leading-snug">
          {t('pwa.newVersionTitle', '发现万物阁新版本')}
        </p>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          {t('pwa.newVersionDesc', '新版资源已就绪，点击立即刷新即可体验最新功能与修复。')}
        </p>
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(new CustomEvent('pwa-apply-update'));
            }}
            className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold transition"
          >
            {t('pwa.refreshNow', '立即更新')}
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-medium transition"
          >
            {t('common.later', '稍后')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const PWAStatusPrompt: React.FC = () => (
  <>
    <OfflineIndicator />
    <PWAUpdateManager />
  </>
);
