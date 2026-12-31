import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ROOM_PERSONAS_PER_ACCOUNT,
  DEFAULT_UNIFIED_VOLUME,
  resolveEffectiveVolume,
  applyPersonalVolumeChange,
  resetToUnifiedVolume,
  canPerformRoomAction,
  getNextQueueTrackIndex,
  reorderQueueItems,
  checkSingleRoomConflict,
  addOrKeepPersonaInRoom,
  removeSinglePersonaFromRoom,
  resolveVoicePersonaSwitch,
  canExitSingleVoicePersona,
  sanitizePlaylistForUi,
  buildMusicCardMetadata,
  clampSeekTime,
  computeAuthoritativePlaybackTime,
  shouldCorrectPlaybackDrift,
  shouldAcceptIncomingPavilionState,
  classifyYouTubePlayerError,
  type ActivePersonaEntry,
  type VoiceSeatLayoutSnapshot,
} from './musicPavilionHelpers.ts';

function makePersona(userId: string, personaId: string, name = personaId): ActivePersonaEntry {
  return {
    userId,
    personaId,
    name,
    displayName: name,
    avatar: '',
  };
}

describe('unified vs personal volume', () => {
  it('follows unified volume by default and uses moderate default', () => {
    assert.equal(DEFAULT_UNIFIED_VOLUME, 0.45);
    assert.equal(
      resolveEffectiveVolume({
        unifiedVolume: 0.55,
        personalVolume: 0.2,
        isPersonalOverride: false,
      }),
      0.55
    );
  });

  it('prevents unified volume from overriding once user adjusts personal volume', () => {
    const pref = applyPersonalVolumeChange(0.28);
    assert.equal(pref.isPersonalOverride, true);
    assert.equal(pref.personalVolume, 0.28);

    const effAfterHostChange = resolveEffectiveVolume({
      unifiedVolume: 0.9,
      personalVolume: pref.personalVolume,
      isPersonalOverride: pref.isPersonalOverride,
    });
    assert.equal(effAfterHostChange, 0.28);

    const reset = resetToUnifiedVolume(0.6);
    assert.equal(reset.isPersonalOverride, false);
    assert.equal(
      resolveEffectiveVolume({
        unifiedVolume: 0.6,
        personalVolume: reset.personalVolume,
        isPersonalOverride: reset.isPersonalOverride,
      }),
      0.6
    );
  });

  it('returns 0 when muted regardless of override', () => {
    assert.equal(
      resolveEffectiveVolume({
        unifiedVolume: 0.8,
        personalVolume: 0.7,
        isPersonalOverride: true,
        isMuted: true,
      }),
      0
    );
  });
});

describe('room permissions and queue loops', () => {
  it('enforces host_only, host_and_admin, and everyone modes', () => {
    assert.equal(canPerformRoomAction({ isCreator: true, isAdmin: false, mode: 'host_only' }), true);
    assert.equal(canPerformRoomAction({ isCreator: false, isAdmin: true, mode: 'host_only' }), false);
    assert.equal(canPerformRoomAction({ isCreator: false, isAdmin: true, mode: 'host_and_admin' }), true);
    assert.equal(canPerformRoomAction({ isCreator: false, isAdmin: false, mode: 'host_and_admin' }), false);
    assert.equal(canPerformRoomAction({ isCreator: false, isAdmin: false, mode: 'everyone' }), true);
  });

  it('handles list and single loop modes cleanly', () => {
    assert.equal(
      getNextQueueTrackIndex({ currentIndex: 1, queueLength: 3, loopMode: 'single', direction: 'auto' }),
      1
    );
    assert.equal(
      getNextQueueTrackIndex({ currentIndex: 1, queueLength: 3, loopMode: 'single', direction: 'next' }),
      2
    );
    assert.equal(
      getNextQueueTrackIndex({ currentIndex: 2, queueLength: 3, loopMode: 'list', direction: 'auto' }),
      0
    );
    assert.equal(
      getNextQueueTrackIndex({ currentIndex: 0, queueLength: 3, loopMode: 'list', direction: 'prev' }),
      2
    );
  });

  it('reorders queue items without losing entries', () => {
    assert.deepEqual(reorderQueueItems(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
    assert.deepEqual(reorderQueueItems(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  });
});

describe('single-room conflict and 4-persona limit', () => {
  it('detects conflicts across voice room and music pavilion', () => {
    const voice = { type: 'voice_room' as const, roomId: 'v1', roomName: '星海房' };
    const pavilion = { type: 'music_pavilion' as const, roomId: 'm1', roomName: '乐音阁' };
    assert.equal(checkSingleRoomConflict(null, pavilion).hasConflict, false);
    assert.equal(checkSingleRoomConflict(voice, voice).hasConflict, false);
    assert.equal(checkSingleRoomConflict(voice, pavilion).hasConflict, true);
  });

  it('keeps previous personas and caps each account at 4 personas per room', () => {
    let list: ActivePersonaEntry[] = [];
    for (let i = 1; i <= MAX_ROOM_PERSONAS_PER_ACCOUNT; i++) {
      const res = addOrKeepPersonaInRoom(list, makePersona('u1', `p${i}`));
      assert.equal(res.ok, true);
      list = res.next;
    }
    assert.equal(list.length, 4);

    // 5th distinct persona blocked
    const blocked = addOrKeepPersonaInRoom(list, makePersona('u1', 'p5'));
    assert.equal(blocked.ok, false);
    assert.equal(blocked.next.length, 4);

    // Another account can still join
    const other = addOrKeepPersonaInRoom(list, makePersona('u2', 'q1'));
    assert.equal(other.ok, true);
    assert.equal(other.next.length, 5);

    // Switching to an already-joined persona keeps all 4
    const switchExisting = addOrKeepPersonaInRoom(other.next, makePersona('u1', 'p2', '新名字'));
    assert.equal(switchExisting.ok, true);
    assert.equal(switchExisting.next.filter((p) => p.userId === 'u1').length, 4);
  });

  it('removes only the long-pressed persona and preserves others', () => {
    const list = [
      makePersona('u1', 'p1'),
      makePersona('u1', 'p2'),
      makePersona('u1', 'p3'),
      makePersona('u2', 'q1'),
    ];
    const next = removeSinglePersonaFromRoom(list, 'u1', 'p2');
    assert.deepEqual(
      next.map((p) => p.personaId),
      ['p1', 'p3', 'q1']
    );
  });
});

describe('starlight voice room seat protection', () => {
  const baseLayout: VoiceSeatLayoutSnapshot = {
    hostSeat: { personaId: 'host-p1', userId: 'host-u1', muted: false },
    intimacySeat: null,
    seats: [
      { index: 0, personaId: 'guest-p1', userId: 'guest-u1', muted: false },
      { index: 1, personaId: null, userId: null, muted: true },
    ],
  };

  it('keeps existing seat and unmuted state when guest adds or switches persona', () => {
    const res = resolveVoicePersonaSwitch({
      layout: baseLayout,
      userId: 'guest-u1',
      isCreator: false,
      nextPersonaId: 'guest-p2',
    });
    assert.equal(res.action, 'keep_existing_seat');
    assert.equal(res.shouldMuteExistingSeat, false);
    assert.equal(res.occupiedSeatIndex, 0);
  });

  it('keeps host seat intact when creator switches speaking persona without auto-swapping', () => {
    const res = resolveVoicePersonaSwitch({
      layout: baseLayout,
      userId: 'host-u1',
      isCreator: true,
      nextPersonaId: 'host-p2',
    });
    assert.equal(res.action, 'keep_existing_seat');
    assert.equal(res.shouldLeaveHostSeat, false);
    assert.equal(res.shouldMuteExistingSeat, false);
    assert.equal(res.occupiedSeatIndex, -1);
  });

  it('blocks creator from exiting the persona occupying host seat directly', () => {
    const blocked = canExitSingleVoicePersona({
      layout: baseLayout,
      userId: 'host-u1',
      personaId: 'host-p1',
      isCreator: true,
    });
    assert.equal(blocked.allowed, false);

    const allowedOther = canExitSingleVoicePersona({
      layout: baseLayout,
      userId: 'host-u1',
      personaId: 'host-p2',
      isCreator: true,
    });
    assert.equal(allowedOther.allowed, true);
    assert.equal(allowedOther.releaseSeatIndex, null);
  });
});

describe('private playlist and music card de-identification', () => {
  it('strips all account identity fields from playlist projections', () => {
    const sanitized = sanitizePlaylistForUi({
      id: 'pl-1',
      title: '深夜雨声',
      user_id: 'secret-uuid',
      username: 'secret-user',
      displayName: '真实昵称',
      email: 'secret@example.com',
      tracks: [
        {
          id: 't1',
          title: 'Song A',
          artist: 'Artist A',
          coverUrl: '',
          videoUrl: 'https://www.youtube.com/watch?v=abc123',
          platform: 'youtube',
          ownerEmail: 'leak@example.com',
        },
      ],
      updated_at: '2026-12-20T00:00:00Z',
    });
    assert.deepEqual(Object.keys(sanitized).sort(), ['id', 'title', 'tracks', 'updatedAt']);
    assert.equal('user_id' in sanitized, false);
    assert.equal('email' in sanitized, false);
    assert.equal('username' in sanitized, false);
    assert.equal('displayName' in sanitized, false);
    assert.equal('ownerEmail' in sanitized.tracks[0], false);

    const card = buildMusicCardMetadata(sanitized.tracks[0]);
    assert.deepEqual(Object.keys(card), ['track']);
  });

  it('encodes room routes and strips unsafe URL schemes from tracks', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    assert.equal(mod.getRoomRoute('music_pavilion', 'room 1/a?b'), '/music-pavilion/room%201%2Fa%3Fb');
    assert.equal(mod.getRoomRoute('voice_room', 'vr#1'), '/voice-room/vr%231');

    assert.equal(mod.sanitizeMediaUrl('javascript:alert(1)'), '');
    assert.equal(mod.sanitizeMediaUrl('data:text/html,<script>'), '');
    assert.equal(mod.sanitizeMediaUrl('//evil.example/x.mp3'), '');
    assert.equal(mod.sanitizeMediaUrl('https://cdn.example.com/song.mp3'), 'https://cdn.example.com/song.mp3');
    assert.equal(mod.sanitizeMediaUrl('/media/song.mp3'), '/media/song.mp3');

    const cleaned = mod.normalizePavilionTrack({
      id: 't-sec',
      title: '测试曲目',
      artist: '艺人',
      coverUrl: 'javascript:alert(1)',
      videoUrl: '//evil.example/bad.mp3',
      platform: 'direct',
    });
    assert.ok(cleaned);
    assert.equal(cleaned.coverUrl, '');
    assert.equal(cleaned.videoUrl, '');

    assert.equal(
      mod.normalizePavilionTrack({
        title: '',
        videoUrl: 'javascript:alert(1)',
      }),
      null
    );
  });
});

describe('unified progress bar sync and error recovery helpers', () => {
  it('clamps seek times within non-negative bounds and optional duration', () => {
    assert.equal(clampSeekTime(-12, 180), 0);
    assert.equal(clampSeekTime(42.349, 180), 42.35);
    assert.equal(clampSeekTime(260, 180), 180);
    assert.equal(clampSeekTime(NaN, 180), 0);
    assert.equal(clampSeekTime(95.4, 0), 95.4);
  });

  it('computes authoritative playback time for both paused and playing states', () => {
    assert.equal(
      computeAuthoritativePlaybackTime({
        baseTime: 30,
        updatedAt: 1_000,
        isPlaying: false,
        nowMs: 11_000,
        maxDuration: 200,
      }),
      30
    );
    assert.equal(
      computeAuthoritativePlaybackTime({
        baseTime: 30,
        updatedAt: 1_000,
        isPlaying: true,
        nowMs: 6_500,
        maxDuration: 200,
      }),
      35.5
    );
    assert.equal(
      computeAuthoritativePlaybackTime({
        baseTime: 195,
        updatedAt: 1_000,
        isPlaying: true,
        nowMs: 15_000,
        maxDuration: 200,
      }),
      200
    );
  });

  it('applies drift thresholds and skips correction while scrubbing or seek-locked', () => {
    assert.equal(
      shouldCorrectPlaybackDrift({
        localTime: 10,
        targetTime: 11.5,
        isPlaying: true,
      }).shouldSeek,
      false
    );
    assert.equal(
      shouldCorrectPlaybackDrift({
        localTime: 10,
        targetTime: 12.8,
        isPlaying: true,
      }).shouldSeek,
      false
    );
    assert.equal(
      shouldCorrectPlaybackDrift({
        localTime: 10,
        targetTime: 13.6,
        isPlaying: true,
      }).shouldSeek,
      true
    );
    assert.equal(
      shouldCorrectPlaybackDrift({
        localTime: 10,
        targetTime: 10.9,
        isPlaying: false,
      }).shouldSeek,
      true
    );
    assert.equal(
      shouldCorrectPlaybackDrift({
        localTime: 10,
        targetTime: 40,
        isPlaying: true,
        isScrubbing: true,
      }).shouldSeek,
      false
    );
    assert.equal(
      shouldCorrectPlaybackDrift({
        localTime: 10,
        targetTime: 40,
        isPlaying: true,
        seekLocked: true,
      }).shouldSeek,
      false
    );
  });

  it('guards against stale Realtime snapshots within the same room', () => {
    assert.equal(
      shouldAcceptIncomingPavilionState({ currentUpdatedAt: 2000, incomingUpdatedAt: 1999 }),
      false
    );
    assert.equal(
      shouldAcceptIncomingPavilionState({ currentUpdatedAt: 2000, incomingUpdatedAt: 2000 }),
      true
    );
    assert.equal(
      shouldAcceptIncomingPavilionState({ currentUpdatedAt: 2000, incomingUpdatedAt: 2001 }),
      true
    );
    assert.equal(
      shouldAcceptIncomingPavilionState({
        currentUpdatedAt: 2000,
        incomingUpdatedAt: 500,
        sameRoom: false,
      }),
      true
    );
    assert.equal(
      shouldAcceptIncomingPavilionState({ currentUpdatedAt: 0, incomingUpdatedAt: 100 }),
      true
    );
    assert.equal(
      shouldAcceptIncomingPavilionState({ currentUpdatedAt: 2000, incomingUpdatedAt: 0 }),
      false
    );
  });

  it('classifies YouTube player error codes into actionable Chinese messages', () => {
    assert.equal(classifyYouTubePlayerError(2).unplayable, true);
    assert.equal(classifyYouTubePlayerError(5).unplayable, true);
    assert.equal(classifyYouTubePlayerError(100).unplayable, true);
    assert.match(classifyYouTubePlayerError(101).message, /禁止站外嵌入/);
    assert.match(classifyYouTubePlayerError(150).message, /禁止站外嵌入/);
    assert.equal(classifyYouTubePlayerError(999).unplayable, false);
  });
});

describe('floating minimized room card bounds and exit filtering', () => {
  it('clamps card using actual width and safe areas instead of clipping left edge', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    const mobileViewport = { width: 390, height: 844, safeTop: 44, safeBottom: 34, safeLeft: 0, safeRight: 0 };
    const clamped = mod.clampFloatingRoomPos({ right: 999, bottom: 999 }, mobileViewport);
    assert.equal(clamped.right, 390 - 324 - 12);
    assert.equal(clamped.bottom, 844 - 76 - 12 - 44);

    const low = mod.clampFloatingRoomPos({ right: -50, bottom: -10 }, mobileViewport);
    assert.equal(low.right, 12);
    assert.equal(low.bottom, 12 + 34);
  });

  it('snaps card to nearest left or right safe edge', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    const vp = { width: 1280, height: 720, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 };
    const rightSnap = mod.snapFloatingRoomPosToEdge({ right: 120, bottom: 100 }, vp);
    assert.equal(rightSnap.snappedEdge, 'right');
    assert.equal(rightSnap.right, 12);

    const leftSnap = mod.snapFloatingRoomPosToEdge({ right: 780, bottom: 100 }, vp);
    assert.equal(leftSnap.snappedEdge, 'left');
    assert.equal(leftSnap.right, 1280 - 324 - 12);
  });

  it('normalizes encoded routes and keeps minimized card visible outside room route', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    assert.equal(mod.normalizeRoomPathname('/music-pavilion/room%201/'), '/music-pavilion/room 1');
    assert.equal(
      mod.shouldShowMinimizedRoomCard({
        hasRoom: true,
        isMinimized: true,
        isPipMode: false,
        currentPathname: '/music-pavilion/room 1/',
        roomRoute: '/music-pavilion/room%201',
      }),
      false
    );
    assert.equal(
      mod.shouldShowMinimizedRoomCard({
        hasRoom: true,
        isMinimized: true,
        isPipMode: false,
        currentPathname: '/chat',
        roomRoute: '/music-pavilion/room%201',
      }),
      true
    );
  });

  it('filters exited accounts and closed rooms reliably', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    const list = [makePersona('u1', 'p1'), makePersona('u1', 'p2'), makePersona('u2', 'q1')];
    assert.equal(mod.isAccountPresentInRoom(list, 'u1'), true);
    const remaining = mod.stripAccountFromActivePersonas(list, 'u1');
    assert.equal(mod.isAccountPresentInRoom(remaining, 'u1'), false);
    assert.deepEqual(remaining.map((p) => p.personaId), ['q1']);

    const rooms = [{ _id: 'r1' }, { _id: 'r2' }, { _id: 'r3' }];
    assert.deepEqual(mod.filterRoomsExcludingIds(rooms, ['r2']).map((r) => r._id), ['r1', 'r3']);
    assert.equal(mod.isRoomNotFoundOrClosedError(new Error('该语音房已关闭')), true);
    assert.equal(mod.isRoomNotFoundOrClosedError(new Error('network timeout')), false);
  });

  it('compensates client/server clock skew and avoids drift seeks while buffering', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    const offset = mod.estimateClockOffsetFromRtt({
      serverTsMs: 100_000,
      sentAtMs: 105_000,
      receivedAtMs: 105_200,
      previousOffsetMs: null,
    });
    assert.equal(offset, 5100);
    // Client clock is +5.1s ahead of server; 20s after playbackUpdatedAt=100_000,
    // client local clock reads 125_100 -> authoritative time must remain ~20s (not 25.1s!)
    const t = mod.computeAuthoritativePlaybackTime({
      baseTime: 0,
      updatedAt: 100_000,
      isPlaying: true,
      nowMs: 125_100,
      clockOffsetMs: offset ?? 0,
    });
    assert.equal(t, 20);

    assert.equal(mod.shouldSkipAutoDriftSeek({ force: false, readyState: 2, seeking: false }), true);
    assert.equal(mod.shouldSkipAutoDriftSeek({ force: false, readyState: 4, seeking: true }), true);
    assert.equal(mod.shouldSkipAutoDriftSeek({ force: false, readyState: 4, seeking: false }), false);
    assert.equal(mod.shouldSkipAutoDriftSeek({ force: true, readyState: 1, seeking: true }), false);
  });

  it('keeps playback anchor invariant across member joins and volume updates and orders stateVersion', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    const anchorA = mod.getPavilionPlaybackAnchorKey({
      currentIndex: 0,
      trackVideoUrl: 'https://cdn.example/song.mp3',
      isPlaying: true,
      baseTime: 12.5,
      playbackUpdatedAt: 50_000,
      updatedAt: 50_000,
    });
    const anchorAfterJoinOrVolume = mod.getPavilionPlaybackAnchorKey({
      currentIndex: 0,
      trackVideoUrl: 'https://cdn.example/song.mp3',
      isPlaying: true,
      baseTime: 12.5,
      playbackUpdatedAt: 50_000,
      updatedAt: 99_999,
    });
    assert.equal(anchorA, anchorAfterJoinOrVolume);

    const anchorAfterSeek = mod.getPavilionPlaybackAnchorKey({
      currentIndex: 0,
      trackVideoUrl: 'https://cdn.example/song.mp3',
      isPlaying: true,
      baseTime: 48.0,
      playbackUpdatedAt: 101_000,
      updatedAt: 101_000,
    });
    assert.notEqual(anchorA, anchorAfterSeek);

    assert.equal(
      mod.shouldAcceptIncomingPavilionState({
        currentUpdatedAt: 2000,
        incomingUpdatedAt: 3000,
        currentVersion: 5,
        incomingVersion: 4,
      }),
      false
    );
    assert.equal(
      mod.shouldAcceptIncomingPavilionState({
        currentUpdatedAt: 2000,
        incomingUpdatedAt: 2001,
        currentVersion: 5,
        incomingVersion: 6,
      }),
      true
    );
  });

  it('smooths minor backward progress jitter while preserving seeks and resets', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    assert.equal(
      mod.smoothPlaybackTimeTick({ previousTime: 42.5, incomingTime: 41.9, isPlaying: true, duration: 180 }),
      42.5
    );
    assert.equal(
      mod.smoothPlaybackTimeTick({ previousTime: 42.5, incomingTime: 43.2, isPlaying: true, duration: 180 }),
      43.2
    );
    assert.equal(
      mod.smoothPlaybackTimeTick({ previousTime: 42.5, incomingTime: 25.0, isPlaying: true, duration: 180 }),
      25.0
    );
    assert.equal(
      mod.smoothPlaybackTimeTick({ previousTime: 179.0, incomingTime: 0.2, isPlaying: true, duration: 180 }),
      0.2
    );
    assert.equal(
      mod.smoothPlaybackTimeTick({ previousTime: 42.5, incomingTime: 41.9, isPlaying: false, duration: 180 }),
      41.9
    );
  });

  it('triggers fallback auto-advance near track end once per token', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    assert.equal(
      mod.shouldTriggerFallbackAutoAdvance({
        isPlaying: true,
        currentTime: 179.5,
        duration: 180,
        currentToken: '0:1000',
        lastAdvanceToken: '',
      }),
      true
    );
    assert.equal(
      mod.shouldTriggerFallbackAutoAdvance({
        isPlaying: true,
        currentTime: 179.5,
        duration: 180,
        currentToken: '0:1000',
        lastAdvanceToken: '0:1000',
      }),
      false
    );
    assert.equal(
      mod.shouldTriggerFallbackAutoAdvance({
        isPlaying: false,
        currentTime: 180,
        duration: 180,
        currentToken: '0:1000',
        lastAdvanceToken: '',
      }),
      false
    );
    assert.equal(
      mod.shouldTriggerFallbackAutoAdvance({
        isPlaying: true,
        currentTime: 170,
        duration: 180,
        currentToken: '0:1000',
        lastAdvanceToken: '',
      }),
      false
    );
  });

  it('prevents stale join_persona and no-op RPC responses from poisoning server clock offset', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    // Already-joined persona returns unchanged version and stale updatedAt 32s behind -> MUST reject
    assert.equal(
      mod.shouldCalibrateClockFromAction({
        action: 'join_persona',
        previousUpdatedAt: 100_000,
        nextUpdatedAt: 100_000,
        previousVersion: 5,
        nextVersion: 5,
        sentAtMs: 132_000,
        receivedAtMs: 132_150,
      }),
      false
    );
    // First-time join_persona with missing previous snapshot and unchanged version -> MUST reject if version didn't advance
    assert.equal(
      mod.shouldCalibrateClockFromAction({
        action: 'join_persona',
        previousUpdatedAt: 0,
        nextUpdatedAt: 100_000,
        previousVersion: 5,
        nextVersion: 5,
        sentAtMs: 132_000,
        receivedAtMs: 132_150,
      }),
      false
    );
    // Real join_persona that increments version & updatedAt -> accept
    assert.equal(
      mod.shouldCalibrateClockFromAction({
        action: 'join_persona',
        previousUpdatedAt: 100_000,
        nextUpdatedAt: 132_080,
        previousVersion: 5,
        nextVersion: 6,
        sentAtMs: 132_000,
        receivedAtMs: 132_160,
      }),
      true
    );
    // init_state and close_room never calibrate
    assert.equal(
      mod.shouldCalibrateClockFromAction({
        action: 'init_state',
        previousUpdatedAt: 0,
        nextUpdatedAt: 132_000,
        previousVersion: 0,
        nextVersion: 1,
        sentAtMs: 132_000,
        receivedAtMs: 132_100,
      }),
      false
    );
    // No-op seek/reorder with unchanged version/ts rejected
    assert.equal(
      mod.shouldCalibrateClockFromAction({
        action: 'queue_reorder',
        previousUpdatedAt: 100_000,
        nextUpdatedAt: 100_000,
        previousVersion: 8,
        nextVersion: 8,
        sentAtMs: 140_000,
        receivedAtMs: 140_120,
      }),
      false
    );
    // Absurd >15m skew rejected
    assert.equal(
      mod.shouldCalibrateClockFromAction({
        action: 'update_playback',
        previousUpdatedAt: 100_000,
        nextUpdatedAt: 1_200_000,
        previousVersion: 8,
        nextVersion: 9,
        sentAtMs: 100_000,
        receivedAtMs: 100_120,
      }),
      false
    );
  });

  it('validates live playback beacons with host priority and zero-clock-skew extrapolation', async () => {
    const mod = await import('./musicPavilionHelpers.ts');
    const hostBeacon = {
      roomId: 'r1',
      senderId: 'host',
      isFromHost: true,
      currentIndex: 1,
      trackId: 't-1',
      isPlaying: true,
      positionSec: 41.2,
      playbackUpdatedAt: 100_000,
      stateVersion: 10,
      receivedAtMs: 200_000,
    };
    const guestBeacon = {
      ...hostBeacon,
      senderId: 'guest',
      isFromHost: false,
      positionSec: 9.0,
      receivedAtMs: 202_000,
    };

    assert.equal(
      mod.shouldAcceptPlaybackBeacon({
        beacon: hostBeacon,
        roomId: 'r1',
        currentIndex: 1,
        trackId: 't-1',
        isPlaying: true,
        playbackUpdatedAt: 100_000,
        stateVersion: 10,
        existingBeacon: null,
        nowMs: 200_100,
      }),
      true
    );

    // Guest beacon cannot override a recent host beacon
    assert.equal(
      mod.shouldAcceptPlaybackBeacon({
        beacon: guestBeacon,
        roomId: 'r1',
        currentIndex: 1,
        trackId: 't-1',
        isPlaying: true,
        playbackUpdatedAt: 100_000,
        stateVersion: 10,
        existingBeacon: hostBeacon,
        nowMs: 202_000,
      }),
      false
    );

    // Extrapolation uses receiver local time only (eliminates 0:09 vs 0:41 skew!)
    const resolved = mod.resolvePreferredSyncTarget({
      roomId: 'r1',
      currentIndex: 1,
      trackId: 't-1',
      baseTime: 0,
      playbackUpdatedAt: 100_000,
      stateVersion: 10,
      isPlaying: true,
      nowMs: 203_000,
      maxDuration: 180,
      clockOffsetMs: 32_000, // even if offset were poisoned, beacon keeps accurate position
      beacon: hostBeacon,
    });
    assert.equal(resolved.source, 'beacon');
    assert.equal(resolved.targetTime, 44.2);

    // Expired beacon falls back cleanly to server state
    const expired = mod.resolvePreferredSyncTarget({
      roomId: 'r1',
      currentIndex: 1,
      trackId: 't-1',
      baseTime: 10,
      playbackUpdatedAt: 100_000,
      stateVersion: 10,
      isPlaying: true,
      nowMs: 230_000,
      maxDuration: 180,
      clockOffsetMs: 100_000,
      beacon: hostBeacon,
    });
    assert.equal(expired.source, 'server_state');
    assert.equal(expired.targetTime, 40);

    // Formats MM:SS and H:MM:SS cleanly
    assert.equal(mod.formatSyncTimeLabel(0), '00:00');
    assert.equal(mod.formatSyncTimeLabel(41.8), '00:41');
    assert.equal(mod.formatSyncTimeLabel(83), '01:23');
    assert.equal(mod.formatSyncTimeLabel(3725), '1:02:05');
  });
});
