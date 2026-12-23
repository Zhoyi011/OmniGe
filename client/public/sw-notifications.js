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

function hasSwControlChars(str) {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function sanitizeSwInternalUrl(raw, fallback = '/chat') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  if (hasSwControlChars(trimmed)) return fallback;
  return trimmed.slice(0, 500);
}

function sanitizeSwAssetUrl(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || hasSwControlChars(trimmed)) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL falls back to bundled asset
  }
  return fallback;
}

function appendMailboxQuery(url) {
  const safeUrl = sanitizeSwInternalUrl(url, '/chat');
  const hashIdx = safeUrl.indexOf('#');
  const base = hashIdx >= 0 ? safeUrl.slice(0, hashIdx) : safeUrl;
  const hash = hashIdx >= 0 ? safeUrl.slice(hashIdx) : '';
  if (/[?&]mailbox=1(?:&|$)/.test(base)) {
    return `${base}${hash}`;
  }
  return `${base}${base.includes('?') ? '&' : '?'}mailbox=1${hash}`;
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

  const icon = sanitizeSwAssetUrl(payload.icon, DEFAULT_SW_NOTIFICATION_ICON);
  const badge = sanitizeSwAssetUrl(payload.badge, DEFAULT_SW_NOTIFICATION_BADGE);
  const safeUrl = sanitizeSwInternalUrl(payload.url || extraData.url, '/chat');

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag: typeof payload.tag === 'string' && payload.tag.trim() ? payload.tag.trim() : undefined,
      data: {
        ...extraData,
        url: safeUrl,
        openMailbox: Boolean(payload.openMailbox),
        senderName: senderFallback,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetUrl = sanitizeSwInternalUrl(data.url, '/chat');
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
              data: {
                ...data,
                url: targetUrl,
              },
            });
          });
        }
      }
      if (self.clients.openWindow) {
        const finalUrl = openMailbox ? appendMailboxQuery(targetUrl) : targetUrl;
        return self.clients.openWindow(finalUrl);
      }
      return undefined;
    })
  );
});
