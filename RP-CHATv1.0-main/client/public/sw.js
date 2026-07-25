// RP-CHATv1.0-main/client/public/sw.js

const CACHE_NAME = 'wanwuge-pwa-cache-v1.1.0';
const IMAGE_CACHE_NAME = 'wanwuge-image-cache-v1';
let isDataSaverMode = false;

// 监听主线程 Data Saver 状态更新消息
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SET_DATA_SAVER') {
    isDataSaverMode = !!event.data.enabled;
    console.log(`[Service Worker] Data Saver Mode set to: ${isDataSaverMode}`);
  }
});

const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.json'
];

// Install Event - Pre-cache core assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('[Service Worker] Precaching core assets...');
        return cache.addAll(ASSETS_TO_CACHE).catch(err => {
          console.warn('[Service Worker] Pre-cache failed (some files may be compiled-only):', err);
        });
      })
      .then(() => self.skipWaiting())
  );
});

// Activate Event - Clean up old cache storages
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME && cache !== IMAGE_CACHE_NAME) {
            console.log('[Service Worker] Deleting old cache:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Dynamic caching & Aggressive Image Cache for Data Saver
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Skip Socket.IO, non-GET requests, or write operations
  if (url.pathname.startsWith('/socket.io') || event.request.method !== 'GET') {
    return;
  }

  const isImageRequest = 
    event.request.destination === 'image' || 
    /\.(png|jpg|jpeg|gif|webp|svg|ico)(\?.*)?$/i.test(url.pathname) ||
    url.pathname.includes('/uploads/');

  // 🖼️ 激进图片缓存策略 (Aggressive Image Caching for Data Saver Mode)
  if (isImageRequest) {
    event.respondWith(
      caches.open(IMAGE_CACHE_NAME).then((cache) => {
        return cache.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            // 省流量模式或已缓存：直接命中返回本地缓存，避免重复消耗移动网络流量
            return cachedResponse;
          }
          return fetch(event.request).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(event.request, networkResponse.clone());
            }
            return networkResponse;
          }).catch(() => {
            // 离线占位图降级
            return new Response('', { status: 404, statusText: 'Image Not Found' });
          });
        });
      })
    );
    return;
  }

  // Skip dynamic API requests
  if (url.pathname.startsWith('/api')) {
    return;
  }

  // 常规静态资源 Stale-While-Revalidate 策略
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        fetch(event.request).then((networkResponse) => {
          if (networkResponse.status === 200) {
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, networkResponse));
          }
        }).catch(() => {});
        return cachedResponse;
      }

      return fetch(event.request).then((networkResponse) => {
        if (
          networkResponse.status === 200 &&
          (event.request.destination === 'style' ||
           event.request.destination === 'script' ||
           event.request.destination === 'font')
        ) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
        }
        return networkResponse;
      }).catch(() => {
        if (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html')) {
          return caches.match('/');
        }
      });
    })
  );
});

// System Notification Click Event Handler
self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  const data = event.notification.data || {};
  const roomId = data.roomId;
  
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      for (const client of clientList) {
        if (client.url && client.url.includes(self.location.origin)) {
          if (roomId) {
            client.postMessage({ type: 'NOTIFICATION_ROOM_CLICK', roomId: roomId });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        const url = roomId ? `/?roomId=${roomId}` : '/';
        return self.clients.openWindow(url);
      }
    })
  );
});
