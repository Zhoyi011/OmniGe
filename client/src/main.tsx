// client/src/main.tsx
// 🚀 全局 PWA 安装事件监听
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  (window as Window & { deferredPrompt?: Event }).deferredPrompt = e;
  window.dispatchEvent(new CustomEvent('pwa-installable'));
});

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import '@fortawesome/fontawesome-free/css/all.min.css';
import App from './App.tsx';
import ErrorBoundary from './components/common/ErrorBoundary';
import { I18nProvider } from './i18n/I18nContext';
import { initGlobalClientLogListeners } from './services/clientLogService';
import { initEarlyAuthAndDeepLinkLifecycle } from './services/authLifecycleService';

initGlobalClientLogListeners();
initEarlyAuthAndDeepLinkLifecycle();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
      staleTime: 1000 * 60 * 5,
    },
  },
});

const html = document.documentElement;
html.classList.remove('dark');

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