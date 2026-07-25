// client/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const serverUrl = process.env.VITE_SERVER_URL || "";

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: ['es2017', 'chrome60'], // 🔒 增强旧版 Android WebView 兼容性，防止因为新语法导致 JavaScript 崩溃从而白屏
  },
  define: {
    'import.meta.env.VITE_SERVER_URL': JSON.stringify(serverUrl),
    'import.meta.env.VITE_API_BASE': JSON.stringify(process.env.VITE_API_BASE || '/api')
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: 'all',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        secure: false
      },
      '/socket.io': {
        target: 'http://127.0.0.1:3001',
        ws: true,
        changeOrigin: true,
        secure: false
      }
    }
  },
  // 确保 public 目录下的文件可以被正确访问
  publicDir: 'RP-CHATv1.0-main/client/public',
});