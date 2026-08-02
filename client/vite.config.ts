// client/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiBaseUrl = process.env.VITE_API_BASE_URL || "https://rp-chatv1-0.onrender.com/api";

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(apiBaseUrl),
    'import.meta.env.VITE_API_BASE': JSON.stringify(apiBaseUrl)
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true
  },
  // 确保 public 目录下的文件可以被正确访问
  publicDir: 'public',
});