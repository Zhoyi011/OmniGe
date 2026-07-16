// RP-CHATv1.0-main/client/public/sw.js

const CACHE_NAME = 'wanwuge-pwa-cache-v1.1.0';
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
          if (cache !== CACHE_NAME) {
            console.log('[Service Worker] Deleting old cache:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Stale-While-Revalidate strategy for same-origin static assets
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Skip APIs, socket.io, and non-GET requests
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/socket.io') ||
    event.request.method !== 'GET'
  ) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        // Fetch new version in background, update cache, but return stale cache immediately
        fetch(event.request).then((networkResponse) => {
          if (networkResponse.status === 200) {
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, networkResponse));
          }
        }).catch(() => {/* Ignore network update failure if offline */});
        
        return cachedResponse;
      }

      // No cached match: fetch from network
      return fetch(event.request).then((networkResponse) => {
        // Dynamically cache static files
        if (
          networkResponse.status === 200 &&
          (event.request.destination === 'style' ||
           event.request.destination === 'script' ||
           event.request.destination === 'image' ||
           event.request.destination === 'font')
        ) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
        }
        return networkResponse;
      }).catch(() => {
        // Fallback to offline index for page navigation requests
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
