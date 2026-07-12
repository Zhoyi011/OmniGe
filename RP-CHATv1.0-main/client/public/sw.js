// RP-CHATv1.0-main/client/public/sw.js

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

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
