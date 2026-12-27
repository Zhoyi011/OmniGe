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

function normalizeBuildVersion(raw?: string): string {
  const cleaned = String(raw || '').trim().replace(/^v/i, '').trim();
  return cleaned || '1.0.0';
}

function computeSemverCode(version: string): number {
  const core = normalizeBuildVersion(version).split('+')[0].split('-')[0].split('.');
  const major = Number.parseInt(core[0] || '0', 10) || 0;
  const minor = Number.parseInt(core[1] || '0', 10) || 0;
  const patch = Number.parseInt(core[2] || '0', 10) || 0;
  return major * 10000 + minor * 100 + patch;
}

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, path.resolve(__dirname, '..'), 'VITE_');
  const clientEnv = loadEnv(mode, __dirname, 'VITE_');

  for (const [key, value] of Object.entries(rootEnv)) {
    if (process.env[key] === undefined && clientEnv[key] === undefined && value !== '') {
      process.env[key] = value;
    }
  }

  const appVersion = normalizeBuildVersion(
    process.env.VITE_APP_VERSION ||
      clientEnv.VITE_APP_VERSION ||
      rootEnv.VITE_APP_VERSION ||
      process.env.RELEASE_VERSION ||
      clientPkg.version ||
      '1.0.0'
  );
  const appReleaseNotes = String(
    process.env.VITE_RELEASE_NOTES ||
      clientEnv.VITE_RELEASE_NOTES ||
      rootEnv.VITE_RELEASE_NOTES ||
      process.env.RELEASE_NOTES ||
      ''
  ).trim();
  const appDevNote = String(
    process.env.VITE_DEV_NOTE ||
      clientEnv.VITE_DEV_NOTE ||
      rootEnv.VITE_DEV_NOTE ||
      process.env.RELEASE_DEV_NOTE ||
      ''
  ).trim();
  const appForceUpdate = ['1', 'true', 'yes'].includes(
    String(
      process.env.VITE_FORCE_UPDATE ||
        clientEnv.VITE_FORCE_UPDATE ||
        rootEnv.VITE_FORCE_UPDATE ||
        process.env.RELEASE_FORCE_UPDATE ||
        ''
    )
      .trim()
      .toLowerCase()
  );
  const appBuiltAt = new Date().toISOString();
  const appBuildId = `${appVersion}-${Date.now().toString(36)}`;
  const versionManifestPayload = JSON.stringify(
    {
      version: appVersion,
      versionCode: computeSemverCode(appVersion),
      tag: `v${appVersion}`,
      buildId: appBuildId,
      builtAt: appBuiltAt,
      publishedAt: appBuiltAt,
      releaseNotes: appReleaseNotes,
      devNote: appDevNote,
      forceUpdate: appForceUpdate,
    },
    null,
    2
  ) + '\n';

  const viteCacheDir = fs.existsSync(path.resolve(__dirname, 'node_modules'))
    ? path.resolve(__dirname, 'node_modules/.vite')
    : path.resolve(__dirname, '../node_modules/.vite');

  const versionManifestPlugin = {
    name: 'omnige-version-manifest',
    configureServer(server: { middlewares: { use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; end: (b: string) => void; statusCode: number }, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const reqPath = (req.url || '').split('?')[0];
        if (reqPath === '/version.json') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.end(versionManifestPayload);
          return;
        }
        next();
      });
    },
    generateBundle(this: { emitFile: (asset: { type: 'asset'; fileName: string; source: string }) => void }) {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: versionManifestPayload,
      });
    },
  };

  return {
    base: '/',
    cacheDir: viteCacheDir,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
      __APP_BUILD_TIME__: JSON.stringify(appBuiltAt),
      __APP_RELEASE_NOTES__: JSON.stringify(appReleaseNotes),
      __APP_DEV_NOTE__: JSON.stringify(appDevNote),
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 2000,
      modulePreload: {
        resolveDependencies: (_filename, deps) =>
          deps.filter(
            (dep) =>
              !/(?:^|\/)(?:rtc-vendor|qrcode-vendor|tour-vendor|widgets-vendor)-/.test(
                dep
              )
          ),
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            // 将 Vite 预加载运行时工具固定放入基础核心包，避免被 Rollup 塞进懒加载重包
            if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) {
              return 'react-vendor';
            }
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/](?:react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) {
              return 'react-vendor';
            }
            if (id.includes('@supabase/')) {
              return 'supabase-vendor';
            }
            if (/[\\/]node_modules[\\/]framer-motion[\\/]/.test(id)) {
              return 'motion-vendor';
            }
            if (/[\\/]node_modules[\\/]agora-rtc-sdk-ng[\\/]/.test(id)) {
              return 'rtc-vendor';
            }
            if (/[\\/]node_modules[\\/](?:html5-qrcode|qrcode\.react)[\\/]/.test(id)) {
              return 'qrcode-vendor';
            }
            if (/[\\/]node_modules[\\/](?:react-joyride|react-floater|popper\.js)[\\/]/.test(id)) {
              return 'tour-vendor';
            }
            if (id.includes('@tanstack/')) {
              return 'query-vendor';
            }
            if (/[\\/]node_modules[\\/](?:opencc-js|markdown-it|bad-words)[\\/]/.test(id)) {
              return 'text-vendor';
            }
            if (/[\\/]node_modules[\\/](?:emoji-picker-react|react-datepicker|swiper)[\\/]/.test(id)) {
              return 'widgets-vendor';
            }
            if (
              /[\\/]node_modules[\\/](?:lucide-react|react-hot-toast)[\\/]/.test(id) ||
              id.includes('@radix-ui/')
            ) {
              return 'ui-vendor';
            }
            return undefined;
          },
        },
      },
    },
    plugins: [
      react(),
      versionManifestPlugin,
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icons/favicon.png',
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
          theme_color: '#0f172a',
          background_color: '#0f172a',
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
          globIgnores: [
            'assets/rtc-vendor-*.js',
            'assets/text-vendor-*.js',
            'assets/qrcode-vendor-*.js',
            'assets/widgets-vendor-*.js',
            'assets/tour-vendor-*.js',
            'screenshot/**',
          ],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          importScripts: ['/sw-notifications.js'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/healthz$/, /^\/_ah\//, /^\/version\.json$/],
          runtimeCaching: [
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname === '/version.json',
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin &&
                /^\/assets\/(?:rtc|text|qrcode|widgets|tour)-vendor-.*\.js$/.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'lazy-vendor-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/screenshot/'),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'portal-screenshots-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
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
      proxy: (() => {
        const rawTarget = (
          process.env.VITE_SUPABASE_URL ||
          clientEnv.VITE_SUPABASE_URL ||
          rootEnv.VITE_SUPABASE_URL ||
          ''
        )
          .trim()
          .replace(/\/+$/, '');
        if (!rawTarget) return undefined;
        try {
          const parsed = new URL(rawTarget);
          if (parsed.protocol !== 'https:' || parsed.hostname === 'localhost') {
            return undefined;
          }
          return {
            '/api/supabase-functions/ai-proxy': {
              target: parsed.origin,
              changeOrigin: true,
              secure: true,
              rewrite: () => '/functions/v1/ai-proxy',
              timeout: 55_000,
              proxyTimeout: 55_000,
              configure: (proxy) => {
                proxy.on('proxyReq', (proxyReq) => {
                  proxyReq.removeHeader('origin');
                  proxyReq.removeHeader('referer');
                });
              },
            },
          };
        } catch {
          return undefined;
        }
      })(),
    },
    publicDir: 'public',
  };
});