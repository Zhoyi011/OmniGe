import assert from 'node:assert/strict';
import test from 'node:test';

import {
  aggregateIncomingPrivateMessages,
  buildDmRealtimeToastCopy,
  buildMailboxNotificationToastCopy,
  classifyMailboxCategory,
  computeMailboxCategoryStats,
  computeTotalMailboxUnreadCount,
  createRealtimeToastDedupeTracker,
  extractMailboxTargetRoute,
  filterAndSortMailboxItems,
  formatMailboxBadgeLabel,
  formatMailboxRelativeTime,
  mapFriendRequestToMailItem,
  mapNotificationRowToMailItem,
  mapPendingRoomAiMemberToMailItem,
  mapPendingRoomMemberToMailItem,
  mergeAndDedupeMailboxItems,
} from './mailboxHelpers.ts';

test('classifyMailboxCategory maps all OmniGe business events to the right bucket', () => {
  assert.equal(classifyMailboxCategory('friend_request'), 'friends');
  assert.equal(classifyMailboxCategory('friend_accepted'), 'friends');
  assert.equal(classifyMailboxCategory('persona_approved'), 'review_security');
  assert.equal(classifyMailboxCategory('persona_rejected'), 'review_security');
  assert.equal(classifyMailboxCategory('persona_appeal'), 'review_security');
  assert.equal(classifyMailboxCategory('persona_deleted'), 'review_security');
  assert.equal(classifyMailboxCategory('moderation_warning'), 'review_security');
  assert.equal(classifyMailboxCategory('room_join_request'), 'community');
  assert.equal(classifyMailboxCategory('room_ai_join_request'), 'community');
  assert.equal(classifyMailboxCategory('room_join_approved'), 'community');
  assert.equal(classifyMailboxCategory('room_join_rejected'), 'community');
  assert.equal(classifyMailboxCategory('private_message'), 'social_dm');
  assert.equal(classifyMailboxCategory('comment'), 'social_dm');
  assert.equal(classifyMailboxCategory('system', '全站维护公告', '今晚 23:00 例行升级'), 'system');
  // Legacy system rows for persona review still get categorized cleanly
  assert.equal(
    classifyMailboxCategory('system', '', '你提交的角色「星夜」已通过审核，现可切换出场。'),
    'review_security'
  );
});

test('extractMailboxTargetRoute sanitizes external URLs and resolves entity routes', () => {
  assert.equal(extractMailboxTargetRoute('system', { url: 'https://evil.example/phish' }), null);
  assert.equal(extractMailboxTargetRoute('system', { url: '//evil.example/x' }), null);
  assert.equal(extractMailboxTargetRoute('room_join_request', { roomId: 'room-1' }), '/room/room-1/pending');
  assert.equal(extractMailboxTargetRoute('room_join_approved', { roomId: 'room-2' }), '/chat/room-2');
  assert.equal(extractMailboxTargetRoute('friend_accepted', { fromPersonaId: 'p-1' }), '/private-chat/p-1');
  assert.equal(extractMailboxTargetRoute('persona_appeal', { personaId: 'p-9' }), '/persona/p-9');
  assert.equal(extractMailboxTargetRoute('persona_review', {}), '/admin');
});

test('mergeAndDedupeMailboxItems removes duplicate notification when live pending request exists', () => {
  const liveFriend = mapFriendRequestToMailItem(
    {
      id: 'f-100',
      fromPersona: { id: 'p-alice', name: 'Alice' },
      toPersonaId: 'p-me',
      message: '交个朋友吧',
      createdAt: '2026-12-24T12:00:00Z',
    },
    new Map([['p-me', '我的角色']])
  )!;

  const dupNotif = mapNotificationRowToMailItem({
    id: 'n-100',
    type: 'friend_request',
    title: '收到新的好友申请',
    message: 'Alice 请求加好友',
    is_read: false,
    created_at: '2026-12-24T12:00:00Z',
    metadata: { friendshipId: 'f-100' },
  })!;

  const roomJoin = mapPendingRoomMemberToMailItem({
    id: 'rm-1',
    room_id: 'r-1',
    room_name: '星海酒馆',
    user_id: 'u-2',
    application_message: '求通过',
    joined_at: '2026-12-24T13:00:00Z',
    personas: { id: 'p-bob', name: 'Bob' },
  })!;

  const dupRoomNotif = mapNotificationRowToMailItem({
    id: 'n-rm-1',
    type: 'room_join_request',
    title: '入群申请',
    message: 'Bob 申请加入',
    is_read: false,
    created_at: '2026-12-24T13:00:00Z',
    metadata: { memberId: 'rm-1', roomId: 'r-1' },
  })!;

  const merged = mergeAndDedupeMailboxItems([liveFriend, dupNotif, roomJoin, dupRoomNotif], {
    dismissedIds: new Set([liveFriend.id, dupNotif.id]),
  });

  // Live pending requests must not be hidden by dismissedIds and must dedupe matching notifications
  assert.equal(merged.length, 2);
  assert.deepEqual(
    merged.map((m) => m.id),
    [roomJoin.id, liveFriend.id]
  );
});

test('aggregateIncomingPrivateMessages groups by dm_key and counts unread incoming only', () => {
  const items = aggregateIncomingPrivateMessages(
    [
      {
        id: 'm1',
        dm_key: 'a:b',
        sender_user_id: 'u-other',
        receiver_user_id: 'u-me',
        sender_persona_id: 'p-other',
        content: '第一条未读',
        is_read: false,
        created_at: '2026-12-24T10:00:00Z',
        sender_persona: { id: 'p-other', display_name: '林夏' },
      },
      {
        id: 'm2',
        dm_key: 'a:b',
        sender_user_id: 'u-other',
        receiver_user_id: 'u-me',
        sender_persona_id: 'p-other',
        content: '第二条未读',
        is_read: false,
        created_at: '2026-12-24T10:05:00Z',
        sender_persona: { id: 'p-other', display_name: '林夏' },
      },
      {
        id: 'm3',
        dm_key: 'a:b',
        sender_user_id: 'u-me',
        receiver_user_id: 'u-other',
        sender_persona_id: 'p-me',
        content: '我自己发的',
        is_read: false,
        created_at: '2026-12-24T10:06:00Z',
      },
    ],
    { currentUserId: 'u-me' }
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].category, 'social_dm');
  assert.equal(items[0].isRead, false);
  assert.equal(items[0].title, '林夏 发来 2 条新私聊');
  assert.equal(items[0].summary, '第二条未读');
  assert.equal(items[0].targetRoute, '/private-chat/p-other');
});

test('computeMailboxCategoryStats, filterAndSortMailboxItems, and AI join mapping work accurately', () => {
  const aiJoin = mapPendingRoomAiMemberToMailItem({
    id: 'rai-1',
    room_id: 'r-9',
    room_name: '赛博咖啡馆',
    ai_persona_id: 'ai-7',
    added_by_user_id: 'u-7',
    application_message: '邀来共演',
    created_at: '2026-12-24T14:00:00Z',
    ai_personas: { id: 'ai-7', name: '未名' },
  })!;

  const modWarn = mapNotificationRowToMailItem({
    id: 'mw-1',
    type: 'moderation_warning',
    title: '内容安全处置警告',
    message: '配图已自动撤回',
    is_read: true,
    created_at: '2026-12-24T15:00:00Z',
  })!;

  const stats = computeMailboxCategoryStats([aiJoin, modWarn]);
  assert.equal(stats.total.all, 2);
  assert.equal(stats.unread.all, 1);
  assert.equal(stats.unread.community, 1);
  assert.equal(stats.total.review_security, 1);
  assert.equal(stats.unread.review_security, 0);

  const unreadFirst = filterAndSortMailboxItems([modWarn, aiJoin], {
    category: 'all',
    onlyUnread: false,
    searchQuery: '',
    sortBy: 'unread_first',
  });
  assert.equal(unreadFirst[0].id, aiJoin.id);

  const searched = filterAndSortMailboxItems([modWarn, aiJoin], {
    category: 'all',
    onlyUnread: false,
    searchQuery: '未名',
    sortBy: 'newest',
  });
  assert.deepEqual(
    searched.map((i) => i.id),
    [aiJoin.id]
  );
});

test('formatMailboxRelativeTime formats recent timestamps cleanly', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(formatMailboxRelativeTime('2026-12-24T11:59:30Z', now), '刚刚');
  assert.equal(formatMailboxRelativeTime('2026-12-24T11:45:00Z', now), '15 分钟前');
  assert.equal(formatMailboxRelativeTime('2026-12-24T09:00:00Z', now), '3 小时前');
  assert.equal(formatMailboxRelativeTime('2026-12-22T12:00:00Z', now), '2 天前');
});

test('computeTotalMailboxUnreadCount and formatMailboxBadgeLabel clamp values safely', () => {
  assert.equal(
    computeTotalMailboxUnreadCount({
      unreadNotificationCount: 3,
      friendRequestCount: 2,
      totalDmUnread: 4,
    }),
    9
  );
  assert.equal(
    computeTotalMailboxUnreadCount({
      unreadNotificationCount: -2,
      friendRequestCount: Number.NaN,
      totalDmUnread: 1.9,
    }),
    1
  );
  assert.equal(formatMailboxBadgeLabel(0), '');
  assert.equal(formatMailboxBadgeLabel(5), '5');
  assert.equal(formatMailboxBadgeLabel(99), '99');
  assert.equal(formatMailboxBadgeLabel(120), '99+');
});

test('realtime toast copy builders and dedupe tracker prevent duplicate alerts', () => {
  const friendNotifToast = buildMailboxNotificationToastCopy({
    id: 'n-1',
    type: 'friend_request',
    message: '【林夏】请求添加好友',
    metadata: { friendshipId: 'f-99' },
  });
  assert.equal(friendNotifToast.dedupeKey, 'friend_req:f-99');
  assert.equal(friendNotifToast.kind, 'friend');

  const warnToast = buildMailboxNotificationToastCopy({
    id: 'n-2',
    type: 'moderation_warning',
    title: '内容安全处置警告',
    message: '配图已移除',
  });
  assert.equal(warnToast.kind, 'warning');
  assert.equal(warnToast.title, '内容安全处置警告');

  const dmToast = buildDmRealtimeToastCopy({
    messageId: 'dm-42',
    senderPersonaId: 'p-1',
    senderName: '林夏',
    isAudio: true,
  });
  assert.equal(dmToast.dedupeKey, 'dm:dm-42');
  assert.equal(dmToast.body, '[语音消息]');
  assert.equal(dmToast.actionLabel, '回复');

  const deduper = createRealtimeToastDedupeTracker(5000);
  assert.equal(deduper.shouldEmit('friend_req:f-99', 1000), true);
  assert.equal(deduper.shouldEmit('friend_req:f-99', 2500), false);
  assert.equal(deduper.shouldEmit('friend_req:f-99', 7000), true);
});

test('cosmetic grant, deactivate, and delete notifications map to mailbox cleanly', () => {
  const granted = mapNotificationRowToMailItem({
    id: 'cg-1',
    type: 'cosmetic_granted',
    title: '收到新头像框 · 星海银环',
    message: '已发放到你的账号背包',
    is_read: false,
    created_at: '2026-12-28T10:00:00Z',
    metadata: { cosmeticName: '星海银环', slot: 'frame', imageUrl: 'https://example.com/frame.png' },
  })!;
  assert.equal(granted.category, 'system');
  assert.equal(granted.sender.name, '万物阁装扮中心');
  assert.equal(granted.targetRoute, '/inventory');
  assert.equal(granted.actions[0]?.label, '前往背包使用');
  assert.equal(granted.actions[0]?.variant, 'primary');

  const deactivated = mapNotificationRowToMailItem({
    id: 'cd-1',
    type: 'cosmetic_deactivated',
    message: '头像框已暂时停用',
    is_read: false,
    created_at: '2026-12-28T11:00:00Z',
  })!;
  assert.equal(deactivated.targetRoute, '/persona');
  assert.equal(deactivated.actions[0]?.label, '查看角色');
  assert.equal(
    buildMailboxNotificationToastCopy({ id: 'cd-1', type: 'cosmetic_deactivated', message: '停用' }).kind,
    'warning'
  );

  const deleted = mapNotificationRowToMailItem({
    id: 'cx-1',
    type: 'cosmetic_deleted',
    message: '头像框已下架',
    is_read: false,
    created_at: '2026-12-28T12:00:00Z',
  })!;
  assert.equal(deleted.targetRoute, '/inventory');
  assert.equal(deleted.actions[0]?.label, '查看背包');
  assert.equal(
    buildMailboxNotificationToastCopy({ id: 'cx-1', type: 'cosmetic_deleted', message: '删除' }).kind,
    'warning'
  );
});

