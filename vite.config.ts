// client/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_API_BASE': JSON.stringify('/api')
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: 'all',
    proxy: {
      '/api': {
        target: 'https://rp-chatv1-0.onrender.com',
        changeOrigin: true,
        secure: false,
        headers: {
          Origin: 'https://rp-chat-v1-0.vercel.app',
          Referer: 'https://rp-chat-v1-0.vercel.app/'
        }
      },
      '/socket.io': {
        target: 'https://rp-chatv1-0.onrender.com',
        ws: true,
        changeOrigin: true,
        secure: false,
        headers: {
          Origin: 'https://rp-chat-v1-0.vercel.app',
          Referer: 'https://rp-chat-v1-0.vercel.app/'
        }
      }
    }
  },
  // 确保 public 目录下的文件可以被正确访问
  publicDir: 'RP-CHATv1.0-main/client/public',
});