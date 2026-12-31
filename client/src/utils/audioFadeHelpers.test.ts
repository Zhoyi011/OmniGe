import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampAudioFadeSeconds,
  computeFadeOutMultiplier,
  computeFadeVolumeAtProgress,
  supportsProgrammaticVolumeFade,
} from './audioFadeHelpers';

describe('audioFadeHelpers', () => {
  it('clamps fade seconds strictly within 0-12s in 0.5s steps', () => {
    assert.equal(clampAudioFadeSeconds(-3), 0);
    assert.equal(clampAudioFadeSeconds(0), 0);
    assert.equal(clampAudioFadeSeconds(1.2), 1);
    assert.equal(clampAudioFadeSeconds(2.3), 2.5);
    assert.equal(clampAudioFadeSeconds(12), 12);
    assert.equal(clampAudioFadeSeconds(99), 12);
    assert.equal(clampAudioFadeSeconds(Number.NaN), 0);
  });

  it('computes smooth eased volume ramp', () => {
    assert.equal(computeFadeVolumeAtProgress(0, 0.8, 0), 0);
    assert.ok(Math.abs(computeFadeVolumeAtProgress(0, 0.8, 0.5) - 0.4) < 0.001);
    assert.equal(computeFadeVolumeAtProgress(0, 0.8, 1), 0.8);
    assert.equal(computeFadeVolumeAtProgress(0.8, 0, 0), 0.8);
    assert.equal(computeFadeVolumeAtProgress(0.8, 0, 1), 0);
  });

  it('computes end-of-track fade out multiplier', () => {
    assert.equal(computeFadeOutMultiplier(2, 0), 1);
    assert.equal(computeFadeOutMultiplier(10, 4), 1);
    assert.ok(Math.abs(computeFadeOutMultiplier(2, 4) - 0.5) < 0.001);
    assert.equal(computeFadeOutMultiplier(0, 4), 0);
    assert.equal(computeFadeOutMultiplier(-1, 4), 0);
  });

  it('reports fade capability per source kind', () => {
    assert.equal(supportsProgrammaticVolumeFade('audio'), true);
    assert.equal(supportsProgrammaticVolumeFade('youtube'), true);
    assert.equal(supportsProgrammaticVolumeFade('bilibili'), false);
    assert.equal(supportsProgrammaticVolumeFade('spotify'), false);
    assert.equal(supportsProgrammaticVolumeFade('external'), false);
    assert.equal(supportsProgrammaticVolumeFade(null), false);
  });
});
