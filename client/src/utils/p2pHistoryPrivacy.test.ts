import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FORBIDDEN_ANON_WIRE_KEYS,
  buildAnonymousBackfillPacket,
  buildAnonymousFallbackPersonaId,
  buildLocalAccountEventKey,
  buildOpaqueJoinEventId,
  createAnonymousNodeId,
  sanitizeMessageForAnonymousWire,
  toDayOnlyIso,
  validateIncomingBackfillPacket,
} from './p2pHistoryPrivacy.ts';

describe('p2pHistoryPrivacy - anonymous wire sanitization', () => {
  it('strips userId, personaId, senderAvatar, instance numbers, and device/account fields', () => {
    const raw = {
      id: 'msg-101',
      content: '你好，欢迎入群！',
      senderName: '清风',
      senderAvatar: 'https://cdn.example.com/users/uid-secret/avatar.png',
      personaId: 'persona-secret-99',
      userId: 'user-secret-42',
      fromUserId: 'sender-uid',
      fromName: '真实发送者',
      exportedBy: 'alice',
      deviceId: 'dev-123',
      senderCategory: 'original',
      senderRoleMode: 'oc',
      senderAiOrigin: 'original',
      senderInstanceNumber: 7,
      senderSameNameNumber: 3,
      speakMode: 'character',
      createdAt: '2026-12-01T10:20:30.000Z',
      mediaUrls: ['https://cdn.example.com/img.jpg', 'javascript:alert(1)'],
      isEmoji: false,
      isPat: true,
    };

    const clean = sanitizeMessageForAnonymousWire(raw);
    assert.ok(clean);
    assert.equal(clean.id, 'msg-101');
    assert.equal(clean.content, '你好，欢迎入群！');
    assert.equal(clean.senderName, '清风');
    assert.equal(clean.isPat, true);
    assert.deepEqual(clean.mediaUrls, ['https://cdn.example.com/img.jpg']);

    const record = clean as unknown as Record<string, unknown>;
    for (const forbidden of FORBIDDEN_ANON_WIRE_KEYS) {
      assert.equal(forbidden in record, false, `forbidden key leaked: ${forbidden}`);
    }
  });

  it('strips restricted mediaUrls, data URLs, and moderation metadata', () => {
    const warningMsg = sanitizeMessageForAnonymousWire({
      id: 'msg-warn',
      content: '敏感图',
      senderName: '清风',
      createdAt: '2026-12-27T01:00:00.000Z',
      moderationStatus: 'warning',
      moderationMeta: { reason: 'sensitive' },
      metadata: { privateNote: 'secret' },
      mediaUrls: ['data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='],
    });
    assert.ok(warningMsg);
    assert.equal(warningMsg.mediaUrls, undefined);
    assert.equal('moderationStatus' in (warningMsg as unknown as Record<string, unknown>), false);
    assert.equal('moderationMeta' in (warningMsg as unknown as Record<string, unknown>), false);
    assert.equal('metadata' in (warningMsg as unknown as Record<string, unknown>), false);

    const safeDataUrlOnly = sanitizeMessageForAnonymousWire({
      id: 'msg-dataurl',
      content: '图',
      senderName: '清风',
      createdAt: '2026-12-27T01:00:00.000Z',
      mediaUrls: ['data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'https://cdn.example.com/ok.webp'],
    });
    assert.ok(safeDataUrlOnly);
    assert.deepEqual(safeDataUrlOnly.mediaUrls, ['https://cdn.example.com/ok.webp']);
  });

  it('rejects temp optimistic messages and invalid ids', () => {
    assert.equal(sanitizeMessageForAnonymousWire({ id: 'temp_123', content: 'hi' }), null);
    assert.equal(sanitizeMessageForAnonymousWire({ id: '', content: 'hi' }), null);
    assert.equal(sanitizeMessageForAnonymousWire(null), null);
  });
});

describe('p2pHistoryPrivacy - single-shot backfill packet', () => {
  it('deduplicates messages, caps byte size, and omits sender identity', () => {
    const rawList = Array.from({ length: 150 }, (_, i) => ({
      id: `m-${i}`,
      content: `第 ${i} 条历史消息 ${'x'.repeat(20)}`,
      senderName: `角色${i % 3}`,
      userId: `uid-${i % 3}`,
      personaId: `pid-${i % 3}`,
      createdAt: new Date(1700000000000 + i * 1000).toISOString(),
    }));
    // 加入重复 ID 验证去重
    rawList.push({ ...rawList[149] });

    const eventId = buildOpaqueJoinEventId('room-abc', 'member-row-1');
    const packet = buildAnonymousBackfillPacket(rawList, eventId, {
      maxMessages: 40,
      maxBytes: 16 * 1024,
    });

    assert.ok(packet);
    assert.equal(packet.v, 2);
    assert.equal(packet.eventId, eventId);
    assert.ok(packet.messages.length > 0 && packet.messages.length <= 40);
    assert.equal(new Set(packet.messages.map((m) => m.id)).size, packet.messages.length);
    // 确保包含最新一条
    assert.equal(packet.messages[packet.messages.length - 1].id, 'm-149');
    // 确保不包含任何原主标识
    const serialized = JSON.stringify(packet);
    assert.equal(serialized.includes('uid-'), false);
    assert.equal(serialized.includes('pid-'), false);
    assert.equal(serialized.includes('member-row-1'), false);
    assert.equal(serialized.includes('room-abc'), false);
  });

  it('re-sanitizes incoming backfill packets defensively', () => {
    const dirtyIncoming = {
      v: 2,
      eventId: 'evt_1234',
      packetId: 'pkt_5678',
      fromUserId: 'evil-sender',
      messages: [
        {
          id: 'm-1',
          content: 'hi',
          senderName: '甲',
          userId: 'leak-user',
          personaId: 'leak-persona',
          senderAvatar: 'https://cdn.example.com/leak.png',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'm-1',
          content: 'dup',
          senderName: '甲',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    };

    const validated = validateIncomingBackfillPacket(dirtyIncoming);
    assert.ok(validated);
    assert.equal(validated.messages.length, 1);
    const msg = validated.messages[0] as unknown as Record<string, unknown>;
    assert.equal('userId' in msg, false);
    assert.equal('personaId' in msg, false);
    assert.equal('senderAvatar' in msg, false);
  });

  it('blocks protocol-relative, backslash, and control-char URLs and normalizes invalid createdAt', () => {
    const clean = sanitizeMessageForAnonymousWire({
      id: 'm-sec-1',
      content: 'test',
      senderName: '乙',
      createdAt: 'not-a-real-date',
      emojiUrl: '//evil.example/tracker.png',
      audioUrl: '/\\evil.example/audio.mp3',
      mediaUrls: [
        '//evil.example/a.jpg',
        'https://cdn.example.com/ok.png\r\nInjected',
        '/uploads/safe.webp',
        'https://cdn.example.com/valid.jpg',
      ],
    });
    assert.ok(clean);
    assert.equal(clean.emojiUrl, undefined);
    assert.equal(clean.audioUrl, undefined);
    assert.deepEqual(clean.mediaUrls, ['/uploads/safe.webp', 'https://cdn.example.com/valid.jpg']);
    assert.ok(Number.isFinite(Date.parse(clean.createdAt)));
  });

  it('enforces maxBytes cap on incoming backfill packets', () => {
    const oversizedIncoming = {
      v: 2,
      eventId: 'evt_big',
      packetId: 'pkt_big',
      messages: Array.from({ length: 30 }, (_, i) => ({
        id: `big-${i}`,
        content: 'A'.repeat(200),
        senderName: '甲',
        createdAt: '2026-12-01T00:00:00.000Z',
      })),
    };
    const validated = validateIncomingBackfillPacket(oversizedIncoming, { maxBytes: 2048 });
    assert.ok(validated);
    assert.ok(validated.messages.length > 0 && validated.messages.length < 30);
  });
});

describe('p2pHistoryPrivacy - opaque tokens and single-account dedup keys', () => {
  it('generates distinct ephemeral anon node IDs and hides account IDs in local dedup keys', () => {
    const n1 = createAnonymousNodeId();
    const n2 = createAnonymousNodeId();
    assert.notEqual(n1, n2);
    assert.match(n1, /^anon_[0-9a-f]{24}$/);

    const k1 = buildLocalAccountEventKey('room-1', 'evt_abcd', 'real-account-id-1');
    const k2 = buildLocalAccountEventKey('room-1', 'evt_abcd', 'real-account-id-1');
    const k3 = buildLocalAccountEventKey('room-1', 'evt_abcd', 'real-account-id-2');
    assert.equal(k1, k2);
    assert.notEqual(k1, k3);
    assert.equal(k1.includes('real-account-id'), false);
    assert.equal(k1.includes('room-1'), false);

    assert.equal(toDayOnlyIso('2026-12-21T08:15:30.123Z'), '2026-12-21');
    assert.equal(toDayOnlyIso(null), null);

    const anonPersonaId = buildAnonymousFallbackPersonaId('清风');
    assert.match(anonPersonaId, /^archived-anon-[0-9a-f]{16}$/);
  });
});
