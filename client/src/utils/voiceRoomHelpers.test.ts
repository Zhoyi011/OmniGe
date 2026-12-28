// client/src/utils/voiceRoomHelpers.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MUSIC_CONTROL_MODE,
  DEFAULT_UNIFIED_VOLUME,
  buildCloseWatchPartyPatch,
  buildPausedSharedMusic,
  canUserRequestSong,
  clampVolume,
  computeDuckedVolume,
  extractVoiceRoomIdFromRoute,
  getOriginBackLabel,
  isEditableInputTarget,
  isSharedMusicActive,
  isWatchPartyActive,
  normalizeMusicControlMode,
  resolveEffectiveMicMuted,
  shouldCleanupGlobalMusicForRoom,
  shouldSuppressAutoPip,
} from './voiceRoomHelpers.ts';

describe('voiceRoomHelpers - song request permissions', () => {
  it('defaults invalid modes to host_and_admin', () => {
    assert.equal(normalizeMusicControlMode(undefined), DEFAULT_MUSIC_CONTROL_MODE);
    assert.equal(normalizeMusicControlMode('invalid'), 'host_and_admin');
    assert.equal(normalizeMusicControlMode('host_only'), 'host_only');
    assert.equal(normalizeMusicControlMode('everyone'), 'everyone');
  });

  it('enforces host_only, host_and_admin, and everyone strictly', () => {
    assert.equal(canUserRequestSong({ isCreator: true, isAdmin: false, mode: 'host_only' }), true);
    assert.equal(canUserRequestSong({ isCreator: false, isAdmin: true, mode: 'host_only' }), false);
    assert.equal(canUserRequestSong({ isCreator: false, isAdmin: false, mode: 'host_only' }), false);

    assert.equal(canUserRequestSong({ isCreator: false, isAdmin: true, mode: 'host_and_admin' }), true);
    assert.equal(canUserRequestSong({ isCreator: false, isAdmin: false, mode: 'host_and_admin' }), false);

    assert.equal(canUserRequestSong({ isCreator: false, isAdmin: false, mode: 'everyone' }), true);
  });
});

describe('voiceRoomHelpers - watch party & music mutual exclusion', () => {
  it('detects active states accurately', () => {
    assert.equal(isWatchPartyActive(null), false);
    assert.equal(isWatchPartyActive({ enabled: false, isPlaying: true }), false);
    assert.equal(isWatchPartyActive({ enabled: true, isPlaying: false }), true);

    assert.equal(isSharedMusicActive(null), false);
    assert.equal(isSharedMusicActive({ videoUrl: 'https://x', isPlaying: false }), false);
    assert.equal(isSharedMusicActive({ videoUrl: '', isPlaying: true }), false);
    assert.equal(isSharedMusicActive({ videoUrl: 'https://x', isPlaying: true }), true);
  });

  it('builds paused music and closed watch party payloads', () => {
    const music = { title: 'Song', isPlaying: true, updatedAt: 100 };
    const paused = buildPausedSharedMusic(music, 999);
    assert.equal(paused?.isPlaying, false);
    assert.equal(paused?.updatedAt, 999);
    assert.equal(buildPausedSharedMusic(null), null);

    const watchPatch = buildCloseWatchPartyPatch(1234);
    assert.deepEqual(watchPatch, { enabled: false, isPlaying: false, updatedAt: 1234 });
  });
});

describe('voiceRoomHelpers - unified volume & ducking', () => {
  it('clamps volume safely with moderate default', () => {
    assert.equal(DEFAULT_UNIFIED_VOLUME, 0.45);
    assert.equal(clampVolume(-0.2), 0);
    assert.equal(clampVolume(1.8), 1);
    assert.equal(clampVolume('0.625'), 0.63);
    assert.equal(clampVolume('bad', 0.4), 0.4);
  });

  it('computes ducked volume relative to user setting', () => {
    assert.equal(computeDuckedVolume(0.5, false, false), 0.5);
    assert.equal(computeDuckedVolume(0.5, true, false), 0.18);
    assert.equal(computeDuckedVolume(0.5, true, true), 0);
    assert.equal(computeDuckedVolume(0, true, false), 0);
  });
});

describe('voiceRoomHelpers - auto-PiP suppression & room nav', () => {
  it('detects editable targets and suppresses auto-PiP', () => {
    assert.equal(isEditableInputTarget({ tagName: 'INPUT', type: 'text' }), true);
    assert.equal(isEditableInputTarget({ tagName: 'INPUT', type: 'search' }), true);
    assert.equal(isEditableInputTarget({ tagName: 'TEXTAREA' }), true);
    assert.equal(isEditableInputTarget({ tagName: 'DIV', isContentEditable: true }), true);
    assert.equal(isEditableInputTarget({ tagName: 'INPUT', type: 'range' }), false);
    assert.equal(isEditableInputTarget({ tagName: 'BUTTON' }), false);

    assert.equal(shouldSuppressAutoPip({ isInputFocused: true, isKeyboardOpen: false }), true);
    assert.equal(shouldSuppressAutoPip({ isInputFocused: false, isKeyboardOpen: true }), true);
    assert.equal(shouldSuppressAutoPip({ isInputFocused: false, isKeyboardOpen: false }), false);
  });

  it('matches voice room cleanup route and return labels', () => {
    assert.equal(extractVoiceRoomIdFromRoute('/voice-room/abc-123'), 'abc-123');
    assert.equal(extractVoiceRoomIdFromRoute('/voice-room/abc-123?tab=chat'), 'abc-123');
    assert.equal(extractVoiceRoomIdFromRoute('/chat/room-1'), null);

    assert.equal(shouldCleanupGlobalMusicForRoom('/voice-room/abc-123', 'abc-123'), true);
    assert.equal(shouldCleanupGlobalMusicForRoom('/voice-room/abc-123', 'other'), false);
    assert.equal(shouldCleanupGlobalMusicForRoom('/chat/abc-123', 'abc-123'), false);

    assert.equal(getOriginBackLabel({ route: '/voice-room/abc-123', type: 'other' }), '回房');
    assert.equal(getOriginBackLabel({ route: '/private-chat/u1', type: 'private' }), '回私聊');
    assert.equal(getOriginBackLabel({ route: '/chat/g1', type: 'room' }), '回群');
  });
});

describe('voiceRoomHelpers - mic mute sync', () => {
  it('defaults to muted when off seat or host-muted', () => {
    assert.equal(resolveEffectiveMicMuted({ isOnSeat: false, seatMuted: false, isMutedByHost: false }), true);
    assert.equal(resolveEffectiveMicMuted({ isOnSeat: true, seatMuted: false, isMutedByHost: true }), true);
    assert.equal(resolveEffectiveMicMuted({ isOnSeat: true, seatMuted: true, isMutedByHost: false }), true);
    assert.equal(resolveEffectiveMicMuted({ isOnSeat: true, seatMuted: false, isMutedByHost: false }), false);
  });
});

describe('voiceRoomHelpers - music card & autoplay detection', () => {
  it('builds and extracts sanitized music card metadata', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    const built = mod.buildVoiceMusicCardMetadata({
      id: 'm1',
      title: '海盐晚风',
      artist: '星海',
      coverUrl: 'javascript:alert(1)',
      videoUrl: 'https://www.youtube.com/watch?v=abc',
      platform: 'youtube',
      duration: '03:45',
    });
    assert.equal(built.track.coverUrl, '');
    assert.equal(built.track.videoUrl, 'https://www.youtube.com/watch?v=abc');

    const extracted = mod.extractVoiceMusicCardTrack(built);
    assert.ok(extracted);
    assert.equal(extracted.title, '海盐晚风');
    assert.equal(extracted.duration, '03:45');
    assert.equal(mod.extractVoiceMusicCardTrack({}), null);
  });

  it('detects iOS and Chromium autoplay NotAllowedError variants', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    const domErr = new Error('play() failed because the user didn\'t interact with the document first.');
    domErr.name = 'NotAllowedError';
    assert.equal(mod.isAutoplayNotAllowedError(domErr), true);
    assert.equal(mod.isAutoplayNotAllowedError(new Error('Autoplay prevented')), true);
    assert.equal(mod.isAutoplayNotAllowedError(new Error('Network error')), false);
    assert.equal(mod.isAutoplayNotAllowedError(null), false);
  });

  it('computes shared music anchor key and filters no-op volume writes', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    const a = mod.getVoiceSharedMusicAnchorKey({
      track: { videoUrl: 'https://cdn.example/a.mp3' },
      isPlaying: true,
      baseTime: 10,
      updatedAt: 5000,
    });
    const b = mod.getVoiceSharedMusicAnchorKey({
      track: { videoUrl: 'https://cdn.example/a.mp3' },
      isPlaying: true,
      baseTime: 10,
      updatedAt: 5000,
    });
    assert.equal(a, b);
    assert.equal(mod.hasVolumeDelta(0.45, 0.45), false);
    assert.equal(mod.hasVolumeDelta(0.45, 0.452), false);
    assert.equal(mod.hasVolumeDelta(0.45, 0.25), true);
  });
});

