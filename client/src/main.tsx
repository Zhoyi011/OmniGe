// client/src/main.tsx
// 🚀 全局 PWA 安装事件监听
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  (window as any).deferredPrompt = e;
  window.dispatchEvent(new CustomEvent('pwa-installable'));
  console.log('📲 PWA beforeinstallprompt 事件已捕获，应用可安装');
});

try {
  const originalGetItem = localStorage.getItem;
  localStorage.getItem = function (key) {
    const val = originalGetItem.call(localStorage, key);
    if (key === 'token' && typeof val === 'string') {
      return val.replace(/[^A-Za-z0-9-_=.]/g, '');
    }
    return val;
  };

  const originalSetItem = localStorage.setItem;
  localStorage.setItem = function (key, value) {
    if (key === 'token' && typeof value === 'string') {
      value = value.replace(/[^A-Za-z0-9-_=.]/g, '');
    }
    originalSetItem.call(localStorage, key, value);
  };
} catch (e) {
  console.error('Failed to patch localStorage:', e);
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import '@fortawesome/fontawesome-free/css/all.min.css'  // ← 添加这行
import App from './App.tsx'
import ErrorBoundary from './components/common/ErrorBoundary'
import { I18nProvider } from './i18n/I18nContext'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 1000 * 60 * 5, // 5 分钟极速缓存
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
  </StrictMode>,
);

// 💚 标记 React 已成功运行，防止白屏自动降级系统误判
(window as any).__reactMounted = true;