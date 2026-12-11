// client/src/services/cloudinaryUpload.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCloudinaryFormData,
  buildCloudinaryUploadUrl,
  dataUrlToBlob,
  validateImageBlob,
} from './cloudinaryUpload.ts';

describe('cloudinaryUpload helpers', () => {
  it('builds safe Cloudinary upload URLs and rejects invalid cloud names', () => {
    assert.equal(
      buildCloudinaryUploadUrl('dz8luzlsg'),
      'https://api.cloudinary.com/v1_1/dz8luzlsg/image/upload'
    );
    assert.throws(() => buildCloudinaryUploadUrl('../evil'), /非法/);
    assert.throws(() => buildCloudinaryUploadUrl(''), /非法/);
  });

  it('validates image MIME types and size limits per category', () => {
    assert.doesNotThrow(() =>
      validateImageBlob({ type: 'image/png', size: 1024 * 1024 }, 'avatars')
    );
    assert.doesNotThrow(() =>
      validateImageBlob({ type: 'image/gif', size: 4 * 1024 * 1024 }, 'emojis')
    );

    // Unsupported MIME (e.g. SVG XSS vector)
    assert.throws(
      () => validateImageBlob({ type: 'image/svg+xml', size: 512 }, 'avatars'),
      /不支持的图片格式/
    );
    // Empty file
    assert.throws(
      () => validateImageBlob({ type: 'image/png', size: 0 }, 'avatars'),
      /为空/
    );
    // Static emoji > 2MB
    assert.throws(
      () => validateImageBlob({ type: 'image/webp', size: 3 * 1024 * 1024 }, 'emojis'),
      /2MB/
    );
    // GIF emoji > 5MB
    assert.throws(
      () => validateImageBlob({ type: 'image/gif', size: 6 * 1024 * 1024 }, 'emojis'),
      /5MB/
    );
  });

  it('converts base64 DataURL into a valid Blob and rejects invalid payloads', () => {
    // 1x1 transparent PNG
    const oneByOnePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const blob = dataUrlToBlob(oneByOnePng);
    assert.equal(blob.type, 'image/png');
    assert.ok(blob.size > 0);

    assert.throws(() => dataUrlToBlob('https://example.com/foo.png'), /无效的 Base64/);
  });

  it('constructs FormData with upload_preset omnige and scoped folder', () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const form = buildCloudinaryFormData(blob, 'omnige', {
      folder: 'avatars',
      tags: ['omnige', 'user-avatar'],
      fileName: 'avatar.png',
    });

    assert.equal(form.get('upload_preset'), 'omnige');
    assert.equal(form.get('folder'), 'omnige/avatars');
    assert.equal(form.get('tags'), 'omnige,user-avatar');
    assert.ok(form.get('file') instanceof Blob);
  });
});
