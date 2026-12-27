import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateFriendRequestPair,
  resolvePersonaPairRelationship,
  expandFriendshipPerspectives,
  filterIncomingFriendRequests,
  resolvePersonaProfileFriendAction,
  resolvePersonaCardIdentityButton,
  classifyFriendErrorMessage,
  hasValidSessionAccessToken,
  isFriendshipPermissionDeniedError,
} from './friendRelationshipHelpers';

test('validateFriendRequestPair allows different personas even on the same account and only blocks self', () => {
  // 同账号下两个不同角色 ID 应该允许
  assert.deepEqual(
    validateFriendRequestPair({
      isAuthenticated: true,
      fromPersonaId: 'persona-a',
      toPersonaId: 'persona-b',
      targetExists: true,
    }),
    { ok: true }
  );

  // 同角色加自己必须拦截
  const selfRes = validateFriendRequestPair({
    isAuthenticated: true,
    fromPersonaId: 'persona-a',
    toPersonaId: 'persona-a',
    targetExists: true,
  });
  assert.equal(selfRes.ok, false);
  assert.equal(selfRes.code, 'self_persona');

  // 未登录兜底
  const unauthRes = validateFriendRequestPair({
    isAuthenticated: false,
    fromPersonaId: 'persona-a',
    toPersonaId: 'persona-b',
  });
  assert.equal(unauthRes.ok, false);
  assert.equal(unauthRes.code, 'unauthenticated');

  // 缺失当前使用角色兜底
  const missingFrom = validateFriendRequestPair({
    isAuthenticated: true,
    fromPersonaId: '',
    toPersonaId: 'persona-b',
  });
  assert.equal(missingFrom.ok, false);
  assert.equal(missingFrom.code, 'missing_active_persona');

  // 缺失目标角色兜底
  const missingTarget = validateFriendRequestPair({
    isAuthenticated: true,
    fromPersonaId: 'persona-a',
    toPersonaId: 'persona-b',
    targetExists: false,
  });
  assert.equal(missingTarget.ok, false);
  assert.equal(missingTarget.code, 'missing_target_persona');
});

test('resolvePersonaPairRelationship evaluates strictly by (activePersonaId, targetPersonaId)', () => {
  const rows = [
    { id: 'f-ab', persona_id: 'p-a', friend_persona_id: 'p-b', status: 'accepted' },
    { id: 'f-bc', persona_id: 'p-b', friend_persona_id: 'p-c', status: 'pending' },
  ];

  // 同角色才是 self
  assert.equal(
    resolvePersonaPairRelationship({ activePersonaId: 'p-a', targetPersonaId: 'p-a', rows }).status,
    'self'
  );

  // A <-> B 双向均识别为 friend（哪怕两者同账号）
  assert.deepEqual(
    resolvePersonaPairRelationship({ activePersonaId: 'p-a', targetPersonaId: 'p-b', rows }),
    { status: 'friend', matchedMyPersonaId: 'p-a', friendshipId: 'f-ab', isAiAuto: false }
  );
  assert.deepEqual(
    resolvePersonaPairRelationship({ activePersonaId: 'p-b', targetPersonaId: 'p-a', rows }),
    { status: 'friend', matchedMyPersonaId: 'p-b', friendshipId: 'f-ab', isAiAuto: false }
  );

  // 切换为第三方角色 C 时，A 与 B 的好友关系绝不能串到 C 身上
  assert.deepEqual(
    resolvePersonaPairRelationship({ activePersonaId: 'p-c', targetPersonaId: 'p-a', rows }),
    { status: 'none', isAiAuto: false }
  );

  // B -> C 的待处理申请：B 视角是 sent，C 视角是 received
  assert.deepEqual(
    resolvePersonaPairRelationship({ activePersonaId: 'p-b', targetPersonaId: 'p-c', rows }),
    { status: 'sent', matchedMyPersonaId: 'p-b', outgoingRequestId: 'f-bc', isAiAuto: false }
  );
  assert.deepEqual(
    resolvePersonaPairRelationship({ activePersonaId: 'p-c', targetPersonaId: 'p-b', rows }),
    { status: 'received', matchedMyPersonaId: 'p-c', incomingRequestId: 'f-bc', isAiAuto: false }
  );

  // AI 自动关联伙伴
  assert.deepEqual(
    resolvePersonaPairRelationship({
      activePersonaId: 'p-a',
      targetPersonaId: 'p-ai',
      targetIsAiAuto: true,
      rows: [],
    }),
    { status: 'friend', matchedMyPersonaId: 'p-a', isAiAuto: true }
  );
});

test('resolvePersonaPairRelationship returns none cleanly after removal so re-apply works', () => {
  const afterRemoveRows: [] = [];
  assert.deepEqual(
    resolvePersonaPairRelationship({
      activePersonaId: 'p-a',
      targetPersonaId: 'p-b',
      rows: afterRemoveRows,
    }),
    { status: 'none', isAiAuto: false }
  );
});

test('expandFriendshipPerspectives exposes both directions for same-account pairs cleanly', () => {
  const pA = { id: 'p-a', name: '甲' };
  const pB = { id: 'p-b', name: '乙' };
  const pExt = { id: 'p-ext', name: '丙' };
  const rows = [
    { id: 'r1', persona_id: 'p-a', friend_persona_id: 'p-b', created_at: '2026-01-01', requester: pA, recipient: pB },
    { id: 'r2', persona_id: 'p-ext', friend_persona_id: 'p-a', created_at: '2026-01-02', requester: pExt, recipient: pA },
  ];

  // 视角 A：看到 B 和 外部好友 丙
  const viewA = expandFriendshipPerspectives({
    rows,
    myPersonaIds: ['p-a', 'p-b'],
    activePersonaId: 'p-a',
  });
  assert.equal(viewA.length, 2);
  assert.equal(viewA[0].myPersonaId, 'p-a');
  assert.equal(viewA[0].otherPersonaId, 'p-b');
  assert.equal(viewA[1].myPersonaId, 'p-a');
  assert.equal(viewA[1].otherPersonaId, 'p-ext');

  // 视角 B：同样看到 A（不会被全局去重吞掉！）
  const viewB = expandFriendshipPerspectives({
    rows,
    myPersonaIds: ['p-a', 'p-b'],
    activePersonaId: 'p-b',
  });
  assert.equal(viewB[0].myPersonaId, 'p-b');
  assert.equal(viewB[0].otherPersonaId, 'p-a');

  // 第三方视角 C：对称保留 (A->B) 与 (B->A) 两条
  const viewC = expandFriendshipPerspectives({
    rows,
    myPersonaIds: ['p-a', 'p-b', 'p-c'],
    activePersonaId: 'p-c',
  });
  assert.equal(viewC.filter((e) => e.friendshipId === 'r1').length, 2);
});

test('filterIncomingFriendRequests retains same-account cross-persona requests and drops only self-to-self/invalid', () => {
  const input = [
    { id: 'req-same-account', toPersonaId: 'p-b', fromPersona: { id: 'p-a' } },
    { id: 'req-self', toPersonaId: 'p-a', fromPersona: { id: 'p-a' } },
    { id: 'req-missing-from', toPersonaId: 'p-b', fromPersona: null },
    { id: 'req-external', toPersonaId: 'p-a', fromPersona: { id: 'p-ext' } },
  ];
  const kept = filterIncomingFriendRequests(input);
  assert.deepEqual(
    kept.map((r) => r.id),
    ['req-same-account', 'req-external']
  );
});

test('resolvePersonaProfileFriendAction covers hidden, login, need_persona, ai_auto, and full lifecycle', () => {
  // 同一角色自身隐藏
  assert.equal(
    resolvePersonaProfileFriendAction({
      isAuthenticated: true,
      activePersonaId: 'p-a',
      targetPersonaId: 'p-a',
      relationship: { status: 'self' },
    }).visible,
    false
  );

  // 未登录
  const unauth = resolvePersonaProfileFriendAction({
    isAuthenticated: false,
    activePersonaId: null,
    targetPersonaId: 'p-b',
    relationship: { status: 'none' },
  });
  assert.equal(unauth.mode, 'login_required');

  // 已登录无使用中角色
  const noPersona = resolvePersonaProfileFriendAction({
    isAuthenticated: true,
    activePersonaId: null,
    targetPersonaId: 'p-b',
    relationship: { status: 'none' },
  });
  assert.equal(noPersona.mode, 'need_persona');

  // AI 自动伙伴只读展示
  const aiAuto = resolvePersonaProfileFriendAction({
    isAuthenticated: true,
    activePersonaId: 'p-a',
    targetPersonaId: 'p-ai',
    relationship: { status: 'friend', isAiAuto: true },
  });
  assert.equal(aiAuto.mode, 'ai_auto');
  assert.equal(aiAuto.disabled, true);

  // none -> send
  assert.equal(
    resolvePersonaProfileFriendAction({
      isAuthenticated: true,
      activePersonaId: 'p-a',
      targetPersonaId: 'p-b',
      relationship: { status: 'none' },
    }).action,
    'send'
  );

  // sent -> cancel
  assert.equal(
    resolvePersonaProfileFriendAction({
      isAuthenticated: true,
      activePersonaId: 'p-a',
      targetPersonaId: 'p-b',
      relationship: { status: 'sent', outgoingRequestId: 'r1' },
    }).action,
    'cancel'
  );

  // received -> accept
  assert.equal(
    resolvePersonaProfileFriendAction({
      isAuthenticated: true,
      activePersonaId: 'p-a',
      targetPersonaId: 'p-b',
      relationship: { status: 'received', incomingRequestId: 'r2' },
    }).action,
    'accept'
  );

  // friend -> remove
  assert.equal(
    resolvePersonaProfileFriendAction({
      isAuthenticated: true,
      activePersonaId: 'p-a',
      targetPersonaId: 'p-b',
      relationship: { status: 'friend', friendshipId: 'f1' },
    }).action,
    'remove'
  );
});

test('resolvePersonaCardIdentityButton separates own active vs own other vs foreign persona', () => {
  assert.deepEqual(resolvePersonaCardIdentityButton({ isOwnerPersona: false, isActivePersona: false }), {
    visible: false,
    mode: 'hidden',
    label: '',
  });
  assert.deepEqual(resolvePersonaCardIdentityButton({ isOwnerPersona: true, isActivePersona: true }), {
    visible: true,
    mode: 'mine_active',
    label: '我的角色',
  });
  assert.deepEqual(resolvePersonaCardIdentityButton({ isOwnerPersona: true, isActivePersona: false }), {
    visible: true,
    mode: 'switch_to_this',
    label: '切换为TA',
  });
});

test('classifyFriendErrorMessage sanitizes duplicate, network, and 42501 permission denied errors', () => {
  assert.match(classifyFriendErrorMessage(new Error('duplicate key value violates unique constraint (23505)')), /已存在相同/);
  assert.match(classifyFriendErrorMessage(new Error('Failed to fetch')), /网络/);
  assert.equal(classifyFriendErrorMessage(null, '默认错误'), '默认错误');

  const pg42501 = {
    code: '42501',
    details: null,
    hint: 'Grant the required privileges to the current role with: GRANT SELECT ON public.friendships TO anon;',
    message: 'permission denied for table friendships',
  };
  const sanitized = classifyFriendErrorMessage(pg42501, '查询好友关系失败');
  assert.equal(sanitized, '登录状态已失效或权限不足，请重新登录后再试');
  assert.doesNotMatch(sanitized, /GRANT SELECT/i);
  assert.doesNotMatch(sanitized, /anon/i);
});

test('hasValidSessionAccessToken requires both non-empty user.id and access_token', () => {
  assert.equal(hasValidSessionAccessToken(null), false);
  assert.equal(hasValidSessionAccessToken({ user: { id: 'u1' }, access_token: '' }), false);
  assert.equal(hasValidSessionAccessToken({ user: { id: 'u1' }, access_token: '   ' }), false);
  assert.equal(hasValidSessionAccessToken({ user: null, access_token: 'jwt-token' }), false);
  assert.equal(hasValidSessionAccessToken({ user: { id: ' ' }, access_token: 'jwt-token' }), false);
  assert.equal(hasValidSessionAccessToken({ user: { id: 'u1' }, access_token: 'jwt-token' }), true);
});

test('isFriendshipPermissionDeniedError detects 42501 objects, messages, and serialized JSON', () => {
  assert.equal(
    isFriendshipPermissionDeniedError({
      code: '42501',
      details: null,
      hint: 'Grant the required privileges to the current role with: GRANT SELECT ON public.friendships TO anon;',
      message: 'permission denied for table friendships',
    }),
    true
  );
  assert.equal(
    isFriendshipPermissionDeniedError(
      '{"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.friendships TO anon;","message":"permission denied for table friendships"}'
    ),
    true
  );
  assert.equal(isFriendshipPermissionDeniedError(new Error('permission denied for table friendships')), true);
  assert.equal(isFriendshipPermissionDeniedError(new Error('network timeout')), false);
});

