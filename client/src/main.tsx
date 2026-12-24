// client/src/main.tsx
// 🚀 全局 PWA 安装事件监听
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  (window as unknown as { deferredPrompt?: Event }).deferredPrompt = e;
  window.dispatchEvent(new CustomEvent('pwa-installable'));
});

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import App from './App.tsx';
import ErrorBoundary from './components/common/ErrorBoundary';
import { I18nProvider } from './i18n/I18nContext';
import { initGlobalClientLogListeners } from './services/clientLogService';
import { initEarlyAuthAndDeepLinkLifecycle } from './services/authLifecycleService';
import { resolveViewportSize } from './utils/viewportHelpers';

initGlobalClientLogListeners();
initEarlyAuthAndDeepLinkLifecycle();

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  let lastAppHeight = 0;
  let rafId = 0;
  const applyAppHeight = () => {
    rafId = 0;
    const size = resolveViewportSize({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      visualWidth: window.visualViewport?.width,
      visualHeight: window.visualViewport?.height,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
    });
    if (size.height > 0 && size.height !== lastAppHeight) {
      lastAppHeight = size.height;
      document.documentElement.style.setProperty('--app-height', `${size.height}px`);
    }
  };
  const scheduleAppHeight = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(applyAppHeight);
  };
  applyAppHeight();
  window.addEventListener('resize', scheduleAppHeight, { passive: true });
  window.addEventListener('orientationchange', scheduleAppHeight, { passive: true });
  window.visualViewport?.addEventListener('resize', scheduleAppHeight, { passive: true });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
      staleTime: 1000 * 60 * 5,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <App />
        </I18nProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>
);

(window as Window & { __reactMounted?: boolean }).__reactMounted = true;