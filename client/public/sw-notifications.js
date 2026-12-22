// client/public/sw-notifications.js
// Service Worker 通知展示（统一图标与徽章路径）及点击跳转处理

const DEFAULT_SW_NOTIFICATION_ICON = '/icons/icon-192.png';
const DEFAULT_SW_NOTIFICATION_BADGE = '/icons/badge-96x96.png';

function sanitizeSwText(raw, fallback = '') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  return lower === 'null' || lower === 'undefined' ? fallback : trimmed;
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const extraData = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const title = sanitizeSwText(payload.title, '万物阁新消息');
  const senderFallback =
    sanitizeSwText(payload.senderName) ||
    sanitizeSwText(payload.sender_name) ||
    sanitizeSwText(extraData.senderName) ||
    sanitizeSwText(extraData.sender_name) ||
    '群成员';

  let body = sanitizeSwText(payload.body);
  const brokenColon = body.match(/^(?:null|undefined)\s*[:：]\s*(.*)$/i);
  const brokenSpace = body.match(/^(?:null|undefined)\s+(.+)$/i);
  if (brokenColon) {
    body = `${senderFallback}: ${brokenColon[1].trim() || '发来一条新消息'}`;
  } else if (brokenSpace) {
    body = `${senderFallback} ${brokenSpace[1].trim()}`;
  } else if (!body) {
    body = `${senderFallback}: 发来一条新消息`;
  }

  const icon = sanitizeSwText(payload.icon, DEFAULT_SW_NOTIFICATION_ICON);
  const badge = sanitizeSwText(payload.badge, DEFAULT_SW_NOTIFICATION_BADGE);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag: typeof payload.tag === 'string' && payload.tag.trim() ? payload.tag.trim() : undefined,
      data: {
        url: typeof payload.url === 'string' && payload.url ? payload.url : '/chat',
        openMailbox: Boolean(payload.openMailbox),
        ...extraData,
        senderName: senderFallback,
      },
    })
  );
});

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
