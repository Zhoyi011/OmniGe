import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';

function loadServiceWorkerHarness() {
  const listeners = new Map<string, (event: unknown) => void>();
  const shownNotifications: Array<{ title: string; options: Record<string, unknown> }> = [];
  const openedUrls: string[] = [];
  const postedMessages: unknown[] = [];

  const swPath = path.resolve(process.cwd(), 'client/public/sw-notifications.js');
  const code = fs.readFileSync(swPath, 'utf8');

  let mockClients: Array<{ focus: () => Promise<void>; postMessage: (msg: unknown) => void }> = [];

  const sandbox = {
    URL,
    self: {
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners.set(type, handler);
      },
      registration: {
        showNotification: async (title: string, options: Record<string, unknown>) => {
          shownNotifications.push({ title, options });
        },
      },
      clients: {
        matchAll: async () => mockClients,
        openWindow: async (url: string) => {
          openedUrls.push(url);
        },
      },
    },
  };

  vm.runInNewContext(code, sandbox, { filename: 'sw-notifications.js' });

  return {
    shownNotifications,
    openedUrls,
    postedMessages,
    setClients(next: typeof mockClients) {
      mockClients = next;
    },
    async emitPush(payload: Record<string, unknown>) {
      const handler = listeners.get('push');
      assert.ok(handler, 'push listener should be registered');
      let pending: Promise<unknown> = Promise.resolve();
      handler({
        data: {
          json: () => payload,
          text: () => JSON.stringify(payload),
        },
        waitUntil: (p: Promise<unknown>) => {
          pending = p;
        },
      });
      await pending;
    },
    async emitClick(data: Record<string, unknown>) {
      const handler = listeners.get('notificationclick');
      assert.ok(handler, 'notificationclick listener should be registered');
      let pending: Promise<unknown> = Promise.resolve();
      handler({
        notification: {
          data,
          close: () => {},
        },
        waitUntil: (p: Promise<unknown>) => {
          pending = p;
        },
      });
      await pending;
    },
  };
}

describe('sw-notifications.js hardening', () => {
  it('sanitizes unsafe notification urls, icons, and badges on push', async () => {
    const h = loadServiceWorkerHarness();
    await h.emitPush({
      title: '测试通知',
      body: 'undefined: 你好',
      senderName: '白术',
      icon: 'javascript:alert(1)',
      badge: 'http://insecure.example/badge.png',
      url: '//evil.example/phish',
    });

    assert.equal(h.shownNotifications.length, 1);
    const { options } = h.shownNotifications[0];
    assert.equal(options.body, '白术: 你好');
    assert.equal(options.icon, '/icons/icon-192.png');
    assert.equal(options.badge, '/icons/badge-96x96.png');
    assert.equal((options.data as Record<string, unknown>).url, '/chat');
  });

  it('inserts mailbox=1 before hash fragment and blocks external openWindow redirects', async () => {
    const h = loadServiceWorkerHarness();
    await h.emitClick({ url: '/persona/p-1?tab=mail#inbox', openMailbox: true });
    assert.equal(h.openedUrls[0], '/persona/p-1?tab=mail&mailbox=1#inbox');

    await h.emitClick({ url: 'https://evil.example/login', openMailbox: false });
    assert.equal(h.openedUrls[1], '/chat');

    await h.emitClick({ url: '/chat/r-1?mailbox=1#top', openMailbox: true });
    assert.equal(h.openedUrls[2], '/chat/r-1?mailbox=1#top');

    h.setClients([
      {
        focus: async () => {},
        postMessage: (msg) => h.postedMessages.push(msg),
      },
    ]);
    await h.emitClick({ url: '/\\evil.example/bounce', openMailbox: false });
    assert.equal((h.postedMessages[0] as Record<string, unknown>).url, '/chat');
  });
});
