import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { mediaCacheService } from './mediaCacheService.ts';

const SAMPLE_WEBP_DATA_URL =
  'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('mediaCacheService - memory fallback & policy isolation', () => {
  beforeEach(async () => {
    await mediaCacheService.clearAll();
  });

  it('stores and retrieves compressed entries and rejects unsafe SVG mime', async () => {
    await mediaCacheService.setCompressed({
      fingerprint: 'fp_safe_webp',
      precheckDataUrl: SAMPLE_WEBP_DATA_URL,
      storageDataUrl: SAMPLE_WEBP_DATA_URL,
      mimeType: 'image/webp',
      byteSize: 1024,
      width: 64,
      height: 64,
    });

    await mediaCacheService.setCompressed({
      fingerprint: 'fp_bad_svg',
      precheckDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      storageDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      mimeType: 'image/svg+xml',
      byteSize: 128,
      width: 32,
      height: 32,
    });

    const hit = await mediaCacheService.getCompressed('fp_safe_webp');
    assert.ok(hit);
    assert.equal(hit.mimeType, 'image/webp');
    assert.equal(await mediaCacheService.getCompressed('fp_bad_svg'), null);
  });

  it('enforces live group policy tightening, invalidation, and logout cleanup', async () => {
    await mediaCacheService.setMedia({
      sourceKey: 'https://cdn.example.com/high-sensitive.webp',
      dataUrl: SAMPLE_WEBP_DATA_URL,
      mimeType: 'image/webp',
      byteSize: 512,
      moderationStatus: 'blocked',
      isHighSensitive: true,
      roomId: 'room-1',
      targetId: 'msg-high-1',
      userId: 'user-a',
    });

    await mediaCacheService.setMedia({
      sourceKey: 'https://cdn.example.com/public-safe.png',
      dataUrl: SAMPLE_PNG_DATA_URL,
      mimeType: 'image/png',
      byteSize: 256,
      moderationStatus: 'safe',
      isHighSensitive: false,
      isPrivateOrPersonal: false,
      roomId: 'room-1',
      targetId: 'msg-safe-1',
    });

    await mediaCacheService.setMedia({
      sourceKey: 'https://cdn.example.com/dm-sensitive.png',
      dataUrl: SAMPLE_PNG_DATA_URL,
      mimeType: 'image/png',
      byteSize: 256,
      moderationStatus: 'warning',
      isPrivateOrPersonal: true,
      targetId: 'dm-1',
      userId: 'user-b',
    });

    // 允许敏感图时可读取；群策略收紧关闭时拒绝且自动清理
    const allowed = await mediaCacheService.getMedia(
      {
        sourceKey: 'https://cdn.example.com/high-sensitive.webp',
        roomId: 'room-1',
        targetId: 'msg-high-1',
      },
      { roomAllowsSensitive: true, liveStatus: 'blocked' }
    );
    assert.equal(allowed, SAMPLE_WEBP_DATA_URL);

    const tightened = await mediaCacheService.getMedia(
      {
        sourceKey: 'https://cdn.example.com/high-sensitive.webp',
        roomId: 'room-1',
        targetId: 'msg-high-1',
      },
      { roomAllowsSensitive: false, liveStatus: 'blocked' }
    );
    assert.equal(tightened, null);

    // 即使后续重新传入 allow=true，之前收紧触发的驱逐也已清理掉记录
    assert.equal(
      await mediaCacheService.getMedia(
        {
          sourceKey: 'https://cdn.example.com/high-sensitive.webp',
          roomId: 'room-1',
          targetId: 'msg-high-1',
        },
        { roomAllowsSensitive: true, liveStatus: 'blocked' }
      ),
      null
    );

    // 登出仅清敏感/私聊/个人缓存，保留公共安全图
    await mediaCacheService.clearSensitiveOrUserCache('user-b');
    assert.equal(
      await mediaCacheService.getMedia(
        { sourceKey: 'https://cdn.example.com/dm-sensitive.png', targetId: 'dm-1' },
        { currentUserId: 'user-b', liveStatus: 'warning' }
      ),
      null
    );
    assert.equal(
      await mediaCacheService.getMedia(
        {
          sourceKey: 'https://cdn.example.com/public-safe.png',
          roomId: 'room-1',
          targetId: 'msg-safe-1',
        },
        { liveStatus: 'safe' }
      ),
      SAMPLE_PNG_DATA_URL
    );

    const statsBeforeClear = await mediaCacheService.getStats();
    assert.equal(statsBeforeClear.storageEngine, 'memory');
    assert.equal(statsBeforeClear.mediaCount, 1);

    await mediaCacheService.invalidateByTarget('msg-safe-1');
    const statsAfterTarget = await mediaCacheService.getStats();
    assert.equal(statsAfterTarget.mediaCount, 0);
  });
});
