// client/public/sw-notifications.js
// Service Worker 通知点击与页面聚焦跳转处理

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetUrl = typeof data.url === 'string' && data.url ? data.url : '/chat';
  const openMailbox = Boolean(data.openMailbox);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus().then(() => {
            client.postMessage({
              type: 'NOTIFICATION_CLICK',
              url: targetUrl,
              openMailbox,
              data,
            });
          });
        }
      }
      if (self.clients.openWindow) {
        const finalUrl = openMailbox
          ? `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}mailbox=1`
          : targetUrl;
        return self.clients.openWindow(finalUrl);
      }
      return undefined;
    })
  );
});
