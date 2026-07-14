// client/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_API_BASE': JSON.stringify('/api')
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        secure: false,
        headers: {
          Origin: 'https://rp-chat-v1-0.vercel.app',
          Referer: 'https://rp-chat-v1-0.vercel.app/'
        }
      },
      '/socket.io': {
        target: 'http://127.0.0.1:3001',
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
  publicDir: 'public',
});