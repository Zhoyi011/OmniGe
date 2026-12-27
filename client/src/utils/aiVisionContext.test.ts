import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractVisionContextFromMessages,
  formatMessageContentForAiContext,
  isTrustedHttpsImageUrl,
  parseStructuredImageFromMessage,
} from './aiVisionContext';

test('isTrustedHttpsImageUrl rejects http, localhost, and invalid URLs', () => {
  assert.equal(isTrustedHttpsImageUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg'), true);
  assert.equal(isTrustedHttpsImageUrl('http://res.cloudinary.com/demo/sample.jpg'), false);
  assert.equal(isTrustedHttpsImageUrl('https://localhost/secret.png'), false);
  assert.equal(isTrustedHttpsImageUrl('https://127.0.0.1/img.png'), false);
  assert.equal(isTrustedHttpsImageUrl('not-a-url'), false);
});

test('blocked, recalled, pending, and warning images never leak raw URLs to vision model', () => {
  const candidates = [
    {
      id: 'blocked-1',
      type: 'image',
      moderationStatus: 'blocked',
      metadata: { imageUrl: 'https://res.cloudinary.com/demo/image/upload/blocked.jpg' },
    },
    {
      id: 'recalled-2',
      type: 'image',
      isRecalled: true,
      moderationStatus: 'safe',
      metadata: { imageUrl: 'https://res.cloudinary.com/demo/image/upload/recalled.jpg' },
    },
    {
      id: 'pending-3',
      type: 'image',
      moderationStatus: 'pending',
      metadata: { imageUrl: 'https://res.cloudinary.com/demo/image/upload/pending.jpg' },
    },
    {
      id: 'warning-4',
      type: 'image',
      moderationStatus: 'warning',
      moderationMeta: { reason: '疑似血腥画面' },
      metadata: { imageUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4' },
    },
    {
      id: 'blocked-allowed-5',
      type: 'image',
      moderationStatus: 'blocked',
      moderationMeta: { highSensitiveAllowed: true, reason: '成人敏感内容' },
      metadata: {
        imageUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
        highSensitiveAllowed: true,
      },
    },
  ];

  const { visionImages, messageDescriptions } = extractVisionContextFromMessages(candidates);
  assert.equal(visionImages.length, 0);

  const blockedText = messageDescriptions.get('blocked-1') || '';
  assert.ok(blockedText.includes('已被系统移除并撤回'));
  assert.equal(blockedText.includes('blocked.jpg'), false);

  const highSensText = messageDescriptions.get('blocked-allowed-5') || '';
  assert.ok(highSensText.includes('高敏感内容已做隔离遮罩处理'));
  assert.equal(highSensText.includes('data:image'), false);

  const parsedBlocked = parseStructuredImageFromMessage(candidates[0]);
  assert.equal(parsedBlocked.url, '');
  assert.equal(parsedBlocked.status, 'blocked');

  const pendingText = messageDescriptions.get('pending-3') || '';
  assert.ok(pendingText.includes('安全检测中'));

  const warningText = messageDescriptions.get('warning-4') || '';
  assert.ok(warningText.includes('敏感内容提示遮罩状态'));
  assert.ok(warningText.includes('疑似血腥画面'));
});

test('safe image extraction prioritizes quoted reply target image and deduplicates by URL', () => {
  const olderQuotedImg = 'https://res.cloudinary.com/demo/image/upload/quoted.jpg';
  const newerImg1 = 'https://res.cloudinary.com/demo/image/upload/recent1.jpg';
  const newerImg2 = 'https://res.cloudinary.com/demo/image/upload/recent2.jpg';
  const newerImg3 = 'https://res.cloudinary.com/demo/image/upload/recent3.jpg';

  const result = extractVisionContextFromMessages(
    [
      {
        id: 'm1',
        type: 'image',
        moderationStatus: 'safe',
        speakerLabel: '小云',
        isReplyTarget: true,
        metadata: { imageUrl: olderQuotedImg },
      },
      {
        id: 'm2',
        content: JSON.stringify({
          type: 'image',
          imageUrl: newerImg1,
          moderationStatus: 'safe',
        }),
        speakerLabel: '用户',
      },
      {
        id: 'm3',
        type: 'image',
        moderationStatus: 'safe',
        speakerLabel: '小云',
        metadata: { imageUrl: newerImg2 },
      },
      {
        id: 'm4',
        type: 'image',
        moderationStatus: 'safe',
        speakerLabel: '路人',
        metadata: { imageUrl: newerImg3 },
      },
      {
        id: 'm5',
        type: 'image',
        moderationStatus: 'safe',
        speakerLabel: '路人',
        metadata: { imageUrl: newerImg3 }, // duplicate URL
      },
    ],
    { maxImages: 3 }
  );

  assert.equal(result.visionImages.length, 3);
  assert.equal(result.visionImages[0].url, olderQuotedImg);
  assert.ok(result.visionImages[0].label?.includes('被引用回复的图片'));
  assert.equal(result.visionImages[1].url, newerImg3);
  assert.equal(result.visionImages[2].url, newerImg2);
});

test('formatMessageContentForAiContext summarizes music, gift, and redpacket cards cleanly', () => {
  const musicDesc = formatMessageContentForAiContext({
    content: JSON.stringify({
      type: 'music',
      title: '稻香',
      artist: '周杰伦',
    }),
  });
  assert.equal(musicDesc, '[音乐分享卡片：《稻香》 - 周杰伦]');

  const giftDesc = formatMessageContentForAiContext({
    content: JSON.stringify({ type: 'gift', itemName: '星空糖果' }),
  });
  assert.equal(giftDesc, '[礼物卡片：星空糖果]');
});
