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

  it('resolves account mic target across host, intimacy, and regular seats', async () => {
    const mod = await import('./voiceRoomHelpers.ts');

    assert.deepEqual(
      mod.resolveAccountMicTarget({
        userId: 'u1',
        hostSeat: null,
        intimacySeat: null,
        seats: [{ userId: 'u2', persona: { _id: 'p2' }, muted: false }],
      }),
      { isOnSeat: false, targetMuted: true, isMutedByHost: false }
    );

    assert.deepEqual(
      mod.resolveAccountMicTarget({
        userId: 'u1',
        seats: [{ userId: 'u1', persona: { _id: 'p1' }, muted: false, isMutedByHost: true }],
      }),
      { isOnSeat: true, targetMuted: true, isMutedByHost: true }
    );

    assert.deepEqual(
      mod.resolveAccountMicTarget({
        userId: 'u1',
        hostSeat: { userId: 'u1', persona: { _id: 'p1' }, muted: false },
      }),
      { isOnSeat: true, targetMuted: false, isMutedByHost: false }
    );

    assert.deepEqual(
      mod.resolveAccountMicTarget({
        userId: 'u1',
        intimacySeat: { userId: 'u1', persona: { _id: 'p1' }, muted: true },
      }),
      { isOnSeat: true, targetMuted: true, isMutedByHost: false }
    );

    assert.deepEqual(
      mod.resolveAccountMicTarget({ userId: '', seats: [] }),
      { isOnSeat: false, targetMuted: true, isMutedByHost: false }
    );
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

describe('voiceRoomHelpers - seat exclusivity & mute control', () => {
  it('blocks host and already-seated users from applying for intimacy seat', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    assert.equal(
      mod.canApplyIntimacySeat({
        userId: 'host-1',
        isCreator: true,
        hostSeatUserId: 'host-1',
        intimacySeatEnabled: true,
        intimacySeatUserId: null,
        seats: [],
        applicants: [],
      }).allowed,
      false
    );
    assert.equal(
      mod.canApplyIntimacySeat({
        userId: 'guest-1',
        isCreator: false,
        hostSeatUserId: 'host-1',
        intimacySeatEnabled: true,
        intimacySeatUserId: null,
        seats: [{ userId: 'guest-1', persona: { _id: 'p1' } }],
        applicants: [],
      }).allowed,
      false
    );
    assert.equal(
      mod.canApplyIntimacySeat({
        userId: 'guest-2',
        isCreator: false,
        hostSeatUserId: 'host-1',
        intimacySeatEnabled: true,
        intimacySeatUserId: null,
        seats: [],
        applicants: [{ userId: 'guest-2', personaId: 'p2' }],
        currentPersonaId: 'p2',
      }).allowed,
      false
    );
    assert.equal(
      mod.canApplyIntimacySeat({
        userId: 'guest-3',
        isCreator: false,
        hostSeatUserId: 'host-1',
        intimacySeatEnabled: true,
        intimacySeatUserId: null,
        seats: [],
        applicants: [],
        currentPersonaId: 'p3',
      }).allowed,
      true
    );
  });

  it('blocks host and intimacy occupant from sitting on regular seats', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    assert.equal(
      mod.canSitRegularSeat({
        userId: 'host-1',
        isCreator: true,
        hostSeatUserId: 'host-1',
        intimacySeatUserId: null,
        seats: [],
      }).allowed,
      false
    );
    assert.equal(
      mod.canSitRegularSeat({
        userId: 'guest-1',
        isCreator: false,
        hostSeatUserId: 'host-1',
        intimacySeatUserId: 'guest-1',
        seats: [],
      }).allowed,
      false
    );
    assert.equal(
      mod.canSitRegularSeat({
        userId: 'guest-2',
        isCreator: false,
        hostSeatUserId: 'host-1',
        intimacySeatUserId: 'guest-1',
        seats: [],
      }).allowed,
      true
    );
  });

  it('enforces seat mute ownership and host-mute lock', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    assert.equal(
      mod.canControlSeatMute({ userId: 'u1', seatOwnerUserId: 'u2', targetMuted: false }).allowed,
      false
    );
    assert.equal(
      mod.canControlSeatMute({
        userId: 'u1',
        seatOwnerUserId: 'u1',
        targetMuted: false,
        isMutedByHost: true,
      }).allowed,
      false
    );
    assert.equal(
      mod.canControlSeatMute({
        userId: 'u1',
        seatOwnerUserId: 'u1',
        targetMuted: true,
        isMutedByHost: true,
      }).allowed,
      true
    );
    assert.equal(
      mod.canControlSeatMute({
        userId: 'u1',
        seatOwnerUserId: 'u1',
        targetMuted: false,
        isMutedByHost: false,
      }).allowed,
      true
    );
  });
});

describe('voiceRoomHelpers - watch party drift calibration', () => {
  it('applies threshold and cooldown before auto-seeking', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    const smallDrift = mod.evaluateWatchPartySync({
      localTime: 100,
      targetTime: 101.5,
      nowMs: 10000,
      lastAutoSeekAtMs: 0,
    });
    assert.equal(smallDrift.shouldSeek, false);

    const cooledBlocked = mod.evaluateWatchPartySync({
      localTime: 100,
      targetTime: 104,
      nowMs: 3000,
      lastAutoSeekAtMs: 1000,
    });
    assert.equal(cooledBlocked.shouldSeek, false);

    const shouldSeek = mod.evaluateWatchPartySync({
      localTime: 100,
      targetTime: 104,
      nowMs: 6000,
      lastAutoSeekAtMs: 1000,
    });
    assert.equal(shouldSeek.shouldSeek, true);
  });
});

describe('voiceRoomHelpers - realtime lifecycle & minimized card guards', () => {
  it('only allows attaching realtime callbacks on a closed channel', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    assert.equal(mod.canAttachRealtimeCallbacks('closed'), true);
    assert.equal(mod.canAttachRealtimeCallbacks(undefined), true);
    assert.equal(mod.canAttachRealtimeCallbacks('joining'), false);
    assert.equal(mod.canAttachRealtimeCallbacks('joined'), false);
    assert.equal(mod.canAttachRealtimeCallbacks('leaving'), false);
    assert.equal(mod.canAttachRealtimeCallbacks('errored'), false);
  });

  it('reuses healthy subscription for same room and creator without tearing down', async () => {
    const mod = await import('./voiceRoomHelpers.ts');
    assert.equal(
      mod.shouldReuseVoiceRoomSubscription({
        existingRoomId: 'r1',
        incomingRoomId: 'r1',
        existingCreatorId: 'u1',
        incomingCreatorId: 'u1',
        channelState: 'joined',
        isExited: false,
      }),
      true
    );
    assert.equal(
      mod.shouldReuseVoiceRoomSubscription({
        existingRoomId: 'r1',
        incomingRoomId: 'r1',
        existingCreatorId: 'u1',
        incomingCreatorId: 'u1',
        channelState: 'joining',
        isExited: false,
      }),
      true
    );
    assert.equal(
      mod.shouldReuseVoiceRoomSubscription({
        existingRoomId: 'r1',
        incomingRoomId: 'r1',
        existingCreatorId: 'u1',
        incomingCreatorId: 'u1',
        channelState: 'closed',
        isExited: false,
      }),
      false
    );
    assert.equal(
      mod.shouldReuseVoiceRoomSubscription({
        existingRoomId: 'r1',
        incomingRoomId: 'r1',
        existingCreatorId: 'u1',
        incomingCreatorId: 'u1',
        channelState: 'errored',
        isExited: false,
      }),
      false
    );
    assert.equal(
      mod.shouldReuseVoiceRoomSubscription({
        existingRoomId: 'r1',
        incomingRoomId: 'r1',
        existingCreatorId: 'u1',
        incomingCreatorId: 'u1',
        channelState: 'joined',
        isExited: true,
      }),
      false
    );
    assert.equal(
      mod.shouldReuseVoiceRoomSubscription({
        existingRoomId: 'r1',
        incomingRoomId: 'r2',
        existingCreatorId: 'u1',
        incomingCreatorId: 'u1',
        channelState: 'joined',
        isExited: false,
      }),
      false
    );
  });

  it('derives accurate minimized voice card controls across all seat and mute states', async () => {
    const mod = await import('./voiceRoomHelpers.ts');

    const offSeat = mod.getMinimizedVoiceCardControls({
      isOnSeat: false,
      isMuted: true,
      isMutedByHost: false,
      isRemoteMuted: false,
    });
    assert.equal(offSeat.statusLabel, '后台收听中');
    assert.equal(offSeat.micLabel, '未上麦');
    assert.equal(offSeat.micDisabled, true);
    assert.equal(offSeat.micTone, 'off_seat');
    assert.equal(offSeat.speakerLabel, '静音');

    const mutedOnSeat = mod.getMinimizedVoiceCardControls({
      isOnSeat: true,
      isMuted: true,
      isMutedByHost: false,
      isRemoteMuted: false,
    });
    assert.equal(mutedOnSeat.statusLabel, '麦上静音');
    assert.equal(mutedOnSeat.micLabel, '开麦');
    assert.equal(mutedOnSeat.micDisabled, false);
    assert.equal(mutedOnSeat.micTone, 'muted');

    const liveOnSeat = mod.getMinimizedVoiceCardControls({
      isOnSeat: true,
      isMuted: false,
      isMutedByHost: false,
      isRemoteMuted: false,
    });
    assert.equal(liveOnSeat.statusLabel, '连麦发言中');
    assert.equal(liveOnSeat.micLabel, '关麦');
    assert.equal(liveOnSeat.micDisabled, false);
    assert.equal(liveOnSeat.micTone, 'live');

    const hostMuted = mod.getMinimizedVoiceCardControls({
      isOnSeat: true,
      isMuted: false,
      isMutedByHost: true,
      isRemoteMuted: true,
    });
    assert.equal(hostMuted.statusLabel, '已静音收听');
    assert.equal(hostMuted.micLabel, '禁言中');
    assert.equal(hostMuted.micTone, 'muted_host');
    assert.equal(hostMuted.speakerLabel, '恢复声音');
    assert.equal(hostMuted.isRemoteMuted, true);
  });
});

describe('voiceRoomHelpers - host seat auth, single-mic cap & unified roster', () => {
  it('enforces strict same-account single-mic limit with persona name hint', async () => {
    const mod = await import('./voiceRoomHelpers.ts');

    const dupRegular = mod.canSitRegularSeat({
      userId: 'guest-1',
      isCreator: false,
      hostSeatUserId: 'host-1',
      intimacySeatUserId: null,
      seats: [{ userId: 'guest-1', persona: { _id: 'gp1', displayName: '白露' } }],
    });
    assert.equal(dupRegular.allowed, false);
    assert.ok(dupRegular.reason?.includes('白露'));
    assert.ok(dupRegular.reason?.includes('同账号最多同时 1 个角色上麦'));

    const creatorNoSeat = mod.canSitRegularSeat({
      userId: 'host-1',
      isCreator: true,
      hostSeatUserId: null,
      intimacySeatUserId: null,
      seats: [],
    });
    assert.equal(creatorNoSeat.allowed, false);
    assert.ok(creatorNoSeat.reason?.includes('房主主麦'));

    const creatorWithHostSeat = mod.canSitRegularSeat({
      userId: 'host-1',
      isCreator: true,
      hostSeatUserId: 'host-1',
      hostSeatPersonaName: '未明',
      intimacySeatUserId: null,
      seats: [],
    });
    assert.equal(creatorWithHostSeat.allowed, false);
    assert.ok(creatorWithHostSeat.reason?.includes('未明'));
  });

  it('guards host main mic against non-creators and duplicate seats', async () => {
    const mod = await import('./voiceRoomHelpers.ts');

    const nonCreator = mod.canSitHostSeat({
      userId: 'guest-1',
      isCreator: false,
      hostSeatUserId: null,
      seats: [],
      currentPersonaId: 'gp1',
    });
    assert.equal(nonCreator.allowed, false);
    assert.equal(nonCreator.code, 'not_creator');

    const creatorEmpty = mod.canSitHostSeat({
      userId: 'host-1',
      isCreator: true,
      hostSeatUserId: null,
      seats: [],
      currentPersonaId: 'hp1',
    });
    assert.equal(creatorEmpty.allowed, true);

    const creatorOtherPersonaSeated = mod.canSitHostSeat({
      userId: 'host-1',
      isCreator: true,
      hostSeatUserId: 'host-1',
      hostSeatPersonaId: 'hp1',
      hostSeatPersonaName: '未明',
      seats: [],
      currentPersonaId: 'hp2',
    });
    assert.equal(creatorOtherPersonaSeated.allowed, false);
    assert.equal(creatorOtherPersonaSeated.code, 'host_occupied_other');
    assert.ok(creatorOtherPersonaSeated.reason?.includes('未明'));

    const creatorSamePersona = mod.canSitHostSeat({
      userId: 'host-1',
      isCreator: true,
      hostSeatUserId: 'host-1',
      hostSeatPersonaId: 'hp1',
      seats: [],
      currentPersonaId: 'hp1',
    });
    assert.equal(creatorSamePersona.allowed, true);

    const creatorOnRegularSeat = mod.canSitHostSeat({
      userId: 'host-1',
      isCreator: true,
      hostSeatUserId: null,
      seats: [{ userId: 'host-1', persona: { _id: 'hp2' } }],
      currentPersonaId: 'hp1',
    });
    assert.equal(creatorOnRegularSeat.allowed, false);
    assert.equal(creatorOnRegularSeat.code, 'other_seat_occupied');
  });

  it('deduplicates accounts vs personas and derives unified roster sorting', async () => {
    const mod = await import('./voiceRoomHelpers.ts');

    const summary = mod.computeVoiceRoomRoster({
      creatorId: 'host-u1',
      currentUserId: 'host-u1',
      admins: ['guest-p1'],
      hostSeat: {
        userId: 'host-u1',
        muted: false,
        persona: { _id: 'host-p1', displayName: '未明', name: '未明' },
      },
      seats: [
        {
          index: 0,
          userId: 'guest-u1',
          muted: true,
          persona: { _id: 'guest-p1', displayName: '清风', name: '清风' },
        },
      ],
      activePersonas: [
        { userId: 'host-u1', personaId: 'host-p1', displayName: '未明' },
        { userId: 'host-u1', personaId: 'host-p2', displayName: '星岚' },
        { userId: 'guest-u1', personaId: 'guest-p1', displayName: '清风' },
      ],
      members: [
        { userId: 'host-u1', _id: 'host-p2', displayName: '星岚' },
        { userId: 'listener-u2', _id: 'listener-p1', displayName: '晚照' },
      ],
    });

    assert.equal(summary.uniqueAccountCount, 3);
    assert.equal(summary.totalPersonaCount, 4);
    assert.equal(summary.myAccountPersonaCount, 2);
    assert.equal(summary.myActiveSeat?.index, -1);
    assert.equal(summary.myActiveSeat?.personaId, 'host-p1');
    assert.equal(summary.rosterPersonas[0]?.personaId, 'host-p1');
    assert.equal(summary.rosterPersonas[0]?.seatLabel, '房主主麦');
    assert.equal(summary.rosterPersonas[1]?.personaId, 'host-p2');
    assert.equal(summary.rosterPersonas[2]?.personaId, 'guest-p1');
    assert.equal(summary.rosterPersonas[2]?.seatLabel, '1号麦');
    assert.equal(summary.rosterPersonas[2]?.isAdmin, true);
    assert.equal(summary.rosterPersonas[3]?.personaId, 'listener-p1');
  });

  it('enforces host mute state on intimacy seats in hardware mic target and mute control checks', async () => {
    const mod = await import('./voiceRoomHelpers.ts');

    const target = mod.resolveAccountMicTarget({
      userId: 'guest-u1',
      hostSeat: null,
      intimacySeat: {
        userId: 'guest-u1',
        persona: { _id: 'gp1', displayName: '白露' },
        muted: false,
        isMutedByHost: true,
      },
      seats: [],
    });

    assert.equal(target.isOnSeat, true);
    assert.equal(target.targetMuted, true);
    assert.equal(target.isMutedByHost, true);

    const unmuteBlocked = mod.canControlSeatMute({
      userId: 'guest-u1',
      seatOwnerUserId: 'guest-u1',
      targetMuted: false,
      isMutedByHost: true,
    });
    assert.equal(unmuteBlocked.allowed, false);
  });
});
