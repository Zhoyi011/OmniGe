import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateModerationStatus,
  evaluateSightengineDecision,
  normalizeModeratedImages,
} from './moderationService';

test('evaluateSightengineDecision returns safe for benign scores', () => {
  const decision = evaluateSightengineDecision({
    nudity: { sexual_activity: 0.01, sexual_display: 0.01, erotica: 0.02, very_suggestive: 0.1, suggestive: 0.1, none: 0.95 },
    gore: { prob: 0.01, classes: { body_organ: 0, very_bloody: 0, serious_injury: 0, slightly_bloody: 0.01 } },
  });
  assert.equal(decision.status, 'safe');
});

test('evaluateSightengineDecision flags suggestive or slightly bloody images as warning', () => {
  const nudityWarn = evaluateSightengineDecision({
    nudity: { very_suggestive: 0.68, suggestive: 0.72 },
  });
  assert.equal(nudityWarn.status, 'warning');
  assert.equal(nudityWarn.category, 'nudity');

  const goreWarn = evaluateSightengineDecision({
    gore: { prob: 0.5, here_classes: { slightly_bloody: 0.58 } },
  });
  assert.equal(goreWarn.status, 'warning');
  assert.equal(goreWarn.category, 'gore');
});

test('evaluateSightengineDecision blocks explicit R18 and severe gore images', () => {
  assert.equal(
    evaluateSightengineDecision({ nudity: { sexual_activity: 0.8 } }).status,
    'blocked'
  );
  assert.equal(
    evaluateSightengineDecision({ nudity: { erotica: 0.82 } }).status,
    'blocked'
  );
  assert.equal(
    evaluateSightengineDecision({ gore: { classes: { body_organ: 0.75 } } }).status,
    'blocked'
  );
  assert.equal(
    evaluateSightengineDecision({ gore: { classes: { very_bloody: 0.78 } } }).status,
    'blocked'
  );
});

test('aggregateModerationStatus follows strict severity precedence', () => {
  assert.equal(aggregateModerationStatus(['safe', 'safe']), 'safe');
  assert.equal(aggregateModerationStatus(['safe', 'pending']), 'pending');
  assert.equal(aggregateModerationStatus(['pending', 'warning']), 'warning');
  assert.equal(aggregateModerationStatus(['warning', 'blocked']), 'blocked');
});

test('normalizeModeratedImages preserves legacy URLs and strips blocked URLs', () => {
  const legacy = normalizeModeratedImages(['https://res.cloudinary.com/demo/image/upload/a.jpg'], []);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].status, 'safe');
  assert.equal(legacy[0].url, 'https://res.cloudinary.com/demo/image/upload/a.jpg');

  const moderated = normalizeModeratedImages([], [
    { url: 'https://res.cloudinary.com/demo/image/upload/bad.jpg', publicId: 'omnige/posts/bad', status: 'blocked', reason: '严重违规' },
    { url: 'https://res.cloudinary.com/demo/image/upload/ok.jpg', status: 'warning', reason: '偏敏感' },
  ]);
  assert.equal(moderated.length, 2);
  assert.equal(moderated[0].url, '');
  assert.equal(moderated[0].status, 'blocked');
  assert.equal(moderated[1].status, 'warning');
});
