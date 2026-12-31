// client/src/utils/miniChatHelpers.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullChatRoute,
  buildMiniConversationList,
  buildMusicCardPayload,
  classifyMiniMessageKind,
  detectDocumentPictureInPictureSupport,
  formatMiniRelativeTime,
  formatPipWindowTitle,
  formatStructuredMiniPreview,
  formatUnreadBadgeText,
  getMiniConversationKey,
  isMiniChatSuppressedRoute,
  MINI_CHAT_PIP_DEFAULT_HEIGHT,
  MINI_CHAT_PIP_DEFAULT_WIDTH,
  resolveMiniRoomSenderIdentity,
  resolvePipWindowOptions,
  shouldShowMiniChatDock,
} from './miniChatHelpers';

test('isMiniChatSuppressedRoute and shouldShowMiniChatDock gate visibility cleanly', () => {
  assert.equal(isMiniChatSuppressedRoute('/chat'), true);
  assert.equal(isMiniChatSuppressedRoute('/chat/room-123'), true);
  assert.equal(isMiniChatSuppressedRoute('/private-chat/p-1'), true);
  assert.equal(isMiniChatSuppressedRoute('/login'), true);
  assert.equal(isMiniChatSuppressedRoute('/'), true);
  assert.equal(isMiniChatSuppressedRoute('/feed'), false);
  assert.equal(isMiniChatSuppressedRoute('/home'), false);
  assert.equal(isMiniChatSuppressedRoute('/persona'), false);
  assert.equal(isMiniChatSuppressedRoute('/shop'), false);

  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/feed',
      isDesktopOrTablet: true,
    }),
    true
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/feed',
      isDesktopOrTablet: false,
    }),
    false
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/chat/abc',
      isDesktopOrTablet: true,
    }),
    false
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: false,
      pathname: '/feed',
      isDesktopOrTablet: true,
    }),
    false
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/shop',
      isDesktopOrTablet: true,
      isPipMode: true,
    }),
    false
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/voice-room/vr-1',
      isDesktopOrTablet: true,
      isOpen: false,
      allowVoiceRoomWhenOpen: true,
    }),
    false
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/voice-room/vr-1',
      isDesktopOrTablet: false,
      isOpen: true,
      allowVoiceRoomWhenOpen: true,
    }),
    true
  );
  assert.equal(
    shouldShowMiniChatDock({
      isAuthenticated: true,
      pathname: '/music-pavilion/mp-1',
      isDesktopOrTablet: true,
      isOpen: true,
      allowVoiceRoomWhenOpen: true,
    }),
    false
  );
});

test('getMiniConversationKey and buildFullChatRoute return deterministic values', () => {
  assert.equal(getMiniConversationKey({ type: 'room', roomId: 'r-1' }), 'room:r-1');
  assert.equal(getMiniConversationKey({ type: 'dm', peerPersonaId: 'p-2' }), 'dm:p-2');
  assert.equal(buildFullChatRoute({ type: 'room', roomId: 'r-1' }), '/chat/r-1');
  assert.equal(buildFullChatRoute({ type: 'dm', peerPersonaId: 'p-2' }), '/private-chat/p-2');
});

test('buildMiniConversationList sorts unread first, computes exact chat unread total, and strips blocked usernames', () => {
  const result = buildMiniConversationList({
    rooms: [
      {
        _id: 'room-1',
        name: '测试群',
        createdAt: '2026-12-26T08:00:00Z',
        unreadCount: 0,
        lastMessage: {
          content: '早上好',
          senderName: 'pool she chan',
          createdAt: '2026-12-26T10:00:00Z',
        },
      },
      {
        _id: 'room-2',
        name: '夜谈茶馆',
        createdAt: '2026-12-26T08:00:00Z',
        unreadCount: 3,
        unreadMentionCount: 1,
        hasUnreadMention: true,
        lastMessage: {
          content: '@雨星 来看',
          senderName: '泉安',
          createdAt: '2026-12-26T09:30:00Z',
        },
      },
    ],
    friends: [
      {
        id: 'f-1',
        myPersonaId: 'my-p1',
        createdAt: '2026-12-25T00:00:00Z',
        friend: {
          id: 'peer-1',
          name: '白昼',
          category: 'public',
          instanceNumber: 2,
        },
      },
    ],
    dmUnreadByPersona: { 'peer-1': 2 },
    lastDmByPersona: {
      'peer-1': {
        content: '在吗',
        createdAt: '2026-12-26T09:50:00Z',
        isAction: false,
        isRecalled: false,
        isEmoji: false,
        isAudio: false,
        senderPersonaId: 'peer-1',
      },
    },
    blockedAccountNames: ['pool she chan'],
  });

  assert.equal(result.roomUnreadTotal, 3);
  assert.equal(result.dmUnreadTotal, 2);
  assert.equal(result.totalUnread, 5);
  assert.equal(result.items[0].key, 'dm:peer-1');
  assert.equal(result.items[0].title, '白昼 #2');
  assert.equal(result.items[1].key, 'room:room-2');
  assert.equal(result.items[1].hasUnreadMention, true);
  assert.equal(result.items[2].key, 'room:room-1');
  assert.equal(result.items[2].senderPrefix, undefined);
});

test('resolveMiniRoomSenderIdentity prefers active joined persona and falls back to self mode', () => {
  const identity1 = resolveMiniRoomSenderIdentity(
    [
      { _id: 'p1', name: '阿星', category: 'original' },
      { _id: 'p2', name: '白昼', category: 'public', instanceNumber: 2 },
    ],
    { _id: 'p2' }
  );
  assert.deepEqual(identity1, {
    speakMode: 'character',
    personaId: 'p2',
    label: '白昼 #2',
  });

  const identity2 = resolveMiniRoomSenderIdentity([], { _id: 'p2' });
  assert.deepEqual(identity2, {
    speakMode: 'self',
    personaId: null,
    label: '本色发言',
  });
});

test('formatMiniRelativeTime and formatUnreadBadgeText format cleanly', () => {
  const now = new Date('2026-12-26T12:00:00Z').getTime();
  assert.equal(formatMiniRelativeTime('2026-12-26T11:59:30Z', now), '刚刚');
  assert.equal(formatMiniRelativeTime('2026-12-26T11:45:00Z', now), '15分钟前');
  assert.equal(formatUnreadBadgeText(0), '');
  assert.equal(formatUnreadBadgeText(7), '7');
  assert.equal(formatUnreadBadgeText(128), '99+');
});

test('classifyMiniMessageKind and formatStructuredMiniPreview handle pat, music, gift, redpacket, image, and emoji', () => {
  assert.equal(classifyMiniMessageKind({ content: '泉安 戳了戳 雨星', isPat: true }), 'pat');
  assert.equal(classifyMiniMessageKind({ content: '系统通知', type: 'system' }), 'system');
  assert.equal(classifyMiniMessageKind({ content: '撤回了一条消息', isRecalled: true }), 'recalled');
  assert.equal(classifyMiniMessageKind({ content: '伸了个懒腰', isAction: true }), 'action');
  assert.equal(
    classifyMiniMessageKind({ content: '', isEmoji: true, emojiUrl: 'https://img.example/a.gif' }),
    'emoji'
  );
  assert.equal(
    classifyMiniMessageKind({ content: '', type: 'image', metadata: { imageUrl: 'https://img.example/p.jpg' } }),
    'image'
  );

  const musicPayload = buildMusicCardPayload({
    id: 'm1',
    title: '晴天',
    artist: '周杰伦',
    coverUrl: 'https://img.example/cover.jpg',
    videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    platform: 'youtube',
  });
  assert.equal(classifyMiniMessageKind({ content: musicPayload }), 'music');
  assert.equal(formatStructuredMiniPreview(musicPayload), '[音乐] 晴天');

  const giftPayload = JSON.stringify({ type: 'gift', itemName: '星愿花束' });
  assert.equal(classifyMiniMessageKind({ content: giftPayload }), 'gift');
  assert.equal(formatStructuredMiniPreview(giftPayload), '[礼物] 星愿花束');

  const redPacketPayload = JSON.stringify({ type: 'redpacket', redPacketId: 'rp-1' });
  assert.equal(classifyMiniMessageKind({ content: redPacketPayload }), 'redpacket');
  assert.equal(formatStructuredMiniPreview(redPacketPayload), '[红包]');
});

test('resolvePipWindowOptions, formatPipWindowTitle, and detectDocumentPictureInPictureSupport work reliably', () => {
  assert.deepEqual(resolvePipWindowOptions(), {
    width: MINI_CHAT_PIP_DEFAULT_WIDTH,
    height: MINI_CHAT_PIP_DEFAULT_HEIGHT,
  });
  assert.deepEqual(resolvePipWindowOptions({ width: 120, height: 1500 }), {
    width: 300,
    height: 900,
  });
  assert.deepEqual(resolvePipWindowOptions({ width: 412.6, height: 560.2 }), {
    width: 413,
    height: 560,
  });

  assert.equal(formatPipWindowTitle('测试群'), '测试群 · 快捷消息 · OmniGe');
  assert.equal(formatPipWindowTitle('  '), '快捷消息 · OmniGe');

  const g = globalThis as { window?: unknown };
  const prevWindow = g.window;
  try {
    g.window = undefined;
    assert.deepEqual(detectDocumentPictureInPictureSupport(), {
      supported: false,
      reason: 'no_window',
    });

    g.window = {};
    assert.deepEqual(detectDocumentPictureInPictureSupport(), {
      supported: false,
      reason: 'unsupported_browser',
    });

    g.window = {
      documentPictureInPicture: {
        requestWindow: async () => ({}),
      },
    };
    assert.deepEqual(detectDocumentPictureInPictureSupport(), { supported: true });
  } finally {
    if (prevWindow === undefined) {
      delete g.window;
    } else {
      g.window = prevWindow;
    }
  }
});
