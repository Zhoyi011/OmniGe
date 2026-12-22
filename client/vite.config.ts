// client/vite.config.ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const clientPkg = JSON.parse(
  fs.readFileSync(new URL('./package.json', import.meta.url), 'utf-8')
) as { version?: string };

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, path.resolve(__dirname, '..'), 'VITE_');
  const clientEnv = loadEnv(mode, __dirname, 'VITE_');

  for (const [key, value] of Object.entries(rootEnv)) {
    if (process.env[key] === undefined && clientEnv[key] === undefined && value !== '') {
      process.env[key] = value;
    }
  }

  const viteCacheDir = fs.existsSync(path.resolve(__dirname, 'node_modules'))
    ? path.resolve(__dirname, 'node_modules/.vite')
    : path.resolve(__dirname, '../node_modules/.vite');

  return {
    base: '/',
    cacheDir: viteCacheDir,
    define: {
      __APP_VERSION__: JSON.stringify(clientPkg.version || '1.0.0'),
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/](?:react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) {
              return 'react-vendor';
            }
            if (id.includes('@supabase/')) {
              return 'supabase-vendor';
            }
            if (id.includes('framer-motion')) {
              return 'motion-vendor';
            }
            if (id.includes('three') || id.includes('@react-three/')) {
              return 'three-vendor';
            }
            if (id.includes('livekit-client') || id.includes('@livekit/') || id.includes('agora-rtc-sdk-ng')) {
              return 'rtc-vendor';
            }
            if (id.includes('firebase')) {
              return 'firebase-vendor';
            }
            if (id.includes('phaser')) {
              return 'phaser-vendor';
            }
            if (id.includes('emoji-picker-react') || id.includes('react-datepicker') || id.includes('swiper')) {
              return 'widgets-vendor';
            }
            if (id.includes('lucide-react') || id.includes('@radix-ui/') || id.includes('react-hot-toast')) {
              return 'ui-vendor';
            }
            return undefined;
          },
        },
      },
    },
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icons/favicon.svg',
          'icons/apple-touch-icon.png',
          'icons/icon-192.png',
          'icons/icon-512.png',
          'icons/pwa-maskable-512x512.png',
          'icons/badge-72x72.png',
          'icons/badge-96x96.png',
          'icons/ic_stat_notify_white.png',
        ],
        manifest: {
          id: '/',
          name: '万物阁 - 角色扮演聊天室',
          short_name: '万物阁',
          description: '沉浸式二次元 AI 角色扮演聊天与陪伴社区，遇见无限可能的自己。',
          theme_color: '#121212',
          background_color: '#121212',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          orientation: 'any',
          categories: ['social', 'entertainment'],
          icons: [
            {
              src: '/icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: '聊天大厅',
              short_name: '大厅',
              description: '前往万物阁聊天大厅',
              url: '/chat',
              icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          importScripts: ['/sw-notifications.js'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/healthz$/, /^\/_ah\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'cloudinary-images-cache',
                expiration: {
                  maxEntries: 250,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/res\.cloudinary\.com\/[^/]+\/(?:video|raw)\/upload\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ request, url }) =>
                url.hostname.includes('cloudinary.com') ||
                request.destination === 'video' ||
                request.destination === 'audio',
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
    ],
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      hmr: false,
    },
    publicDir: 'public',
  };
});