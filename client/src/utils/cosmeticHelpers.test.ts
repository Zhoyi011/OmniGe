import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FRAME_CALIBRATION,
  applyEquippedSlotToPersonaMap,
  buildGrantAccountsPaginationMeta,
  canAccessCosmeticsAdmin,
  canonicalizeFrameUrlKey,
  computeFrameRenderMetrics,
  filterGrantAccounts,
  formatCosmeticsError,
  formatGrantAccountLabel,
  getCosmeticAssetUrl,
  isManagedCosmeticAssetUrl,
  isManagedCosmeticReference,
  isMissingCosmeticsTableOrRpcError,
  isMissingRpcFunctionError,
  normalizeCalibration,
  parseFrameInput,
  pickFrameTierForPixels,
  sanitizeGrantAccountSearchTerm,
  shouldSuppressUnmatchedFrameFallback,
} from './cosmeticHelpers';

test('normalizeCalibration clamps out-of-range values and falls back cleanly', () => {
  assert.deepEqual(normalizeCalibration(null), DEFAULT_FRAME_CALIBRATION);
  const clamped = normalizeCalibration({
    offsetX: 99,
    offsetY: -80,
    scale: 5,
    avatarScale: 0.1,
  });
  assert.equal(clamped.offsetX, 30);
  assert.equal(clamped.offsetY, -30);
  assert.equal(clamped.scale, 2);
  assert.equal(clamped.avatarScale, 0.4);
});

test('getCosmeticAssetUrl converges Cloudinary assets to fixed tiers with cache version', () => {
  const raw =
    'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/omnige/cosmetics/frame.png?w=999&q=50';
  const sm = getCosmeticAssetUrl(raw, 'sm', 3);
  assert.equal(
    sm,
    'https://res.cloudinary.com/dz8luzlsg/image/upload/w_128,h_128,c_limit,f_auto,q_auto/v1784024102/omnige/cosmetics/frame.png?v=3'
  );
  // Idempotent when called again with another tier
  const lg = getCosmeticAssetUrl(sm, 'lg', 4);
  assert.equal(
    lg,
    'https://res.cloudinary.com/dz8luzlsg/image/upload/w_512,h_512,c_limit,f_auto,q_auto/v1784024102/omnige/cosmetics/frame.png?v=4'
  );
  const original = getCosmeticAssetUrl(lg, 'original', 5);
  assert.equal(
    original,
    'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/omnige/cosmetics/frame.png?v=5'
  );
  assert.equal(pickFrameTierForPixels(36), 'sm');
  assert.equal(pickFrameTierForPixels(64), 'md');
  assert.equal(pickFrameTierForPixels(128), 'lg');
});

test('canonicalizeFrameUrlKey ignores transform tier and version query', () => {
  const a =
    'https://res.cloudinary.com/dz8luzlsg/image/upload/w_128,h_128,c_limit,f_auto,q_auto/v123/frame.png?v=2';
  const b = 'https://res.cloudinary.com/dz8luzlsg/image/upload/v123/frame.png?v=9';
  assert.equal(canonicalizeFrameUrlKey(a), canonicalizeFrameUrlKey(b));
});

test('computeFrameRenderMetrics scales proportionally across avatar sizes', () => {
  const sm = computeFrameRenderMetrics(36, { offsetX: 10, offsetY: -5, scale: 1.25, avatarScale: 0.7 });
  const lg = computeFrameRenderMetrics(72, { offsetX: 10, offsetY: -5, scale: 1.25, avatarScale: 0.7 });
  assert.equal(lg.frameSize, sm.frameSize * 2);
  assert.equal(lg.avatarSize, sm.avatarSize * 2);
  assert.equal(lg.frameOffsetXPx, sm.frameOffsetXPx * 2);
  assert.equal(lg.frameOffsetYPx, sm.frameOffsetYPx * 2);
});

test('parseFrameInput handles legacy strings and structured objects', () => {
  assert.deepEqual(parseFrameInput('cat_svf77h'), { id: null, rawValue: 'cat_svf77h' });
  assert.deepEqual(parseFrameInput({ frameId: 'abc', image: 'https://example.com/f.png' }), {
    id: 'abc',
    rawValue: 'https://example.com/f.png',
  });
  assert.deepEqual(parseFrameInput(null), { id: null, rawValue: null });
});

test('canAccessCosmeticsAdmin restricts access to admin and above', () => {
  assert.equal(canAccessCosmeticsAdmin('owner'), true);
  assert.equal(canAccessCosmeticsAdmin('super_admin'), true);
  assert.equal(canAccessCosmeticsAdmin('admin'), true);
  assert.equal(canAccessCosmeticsAdmin('user'), false);
  assert.equal(canAccessCosmeticsAdmin(undefined), false);
});

test('applyEquippedSlotToPersonaMap updates and unequips slots mutually exclusively', () => {
  const equipped = applyEquippedSlotToPersonaMap({}, 'frame', {
    id: 'f1',
    slot: 'frame',
    name: '星环',
    description: '',
    category: 'purchasable',
    rarity: 'rare',
    levelTier: 1,
    priceDiamonds: null,
    imageUrl: 'https://example.com/f1.png',
    assetVersion: 1,
    calibration: DEFAULT_FRAME_CALIBRATION,
    isActive: true,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  });
  assert.equal(equipped.avatarFrame, 'https://example.com/f1.png');
  assert.equal(equipped.avatarFrameId, 'f1');

  const cleared = applyEquippedSlotToPersonaMap(equipped, 'frame', null);
  assert.equal(cleared.avatarFrame, undefined);
  assert.equal(cleared.avatarFrameId, undefined);
  assert.equal(cleared.avatarFrameUrl, undefined);
});

test('filterGrantAccounts and formatGrantAccountLabel match nickname, username, email, and UUID', () => {
  const accounts = [
    { id: '11111111-1111-1111-1111-111111111111', nickname: '星海旅人', username: 'star_one', email: 'a@example.com' },
    { id: '22222222-2222-2222-2222-222222222222', nickname: '云间听风', username: 'wind_two', email: 'b@example.com' },
  ];
  assert.equal(filterGrantAccounts(accounts, 'star_one').length, 1);
  assert.equal(filterGrantAccounts(accounts, '云间').length, 1);
  assert.equal(filterGrantAccounts(accounts, 'b@example').length, 1);
  assert.equal(filterGrantAccounts(accounts, '11111111').length, 1);
  assert.equal(filterGrantAccounts(accounts, 'notfound').length, 0);
  assert.equal(formatGrantAccountLabel(accounts[0]), '星海旅人 (11111111…)');
});

test('isMissingCosmeticsTableOrRpcError and formatCosmeticsError distinguish schema cache, missing column, operator, and business errors', () => {
  // 缺列（42703）与运算符不匹配（42883 operator）绝不能误判为“未创建装扮表”
  const missingColErr = { code: '42703', message: 'column "content" of relation "notifications" does not exist' };
  assert.equal(isMissingCosmeticsTableOrRpcError(missingColErr), false);
  const colMsg = formatCosmeticsError(missingColErr, '失败');
  assert.ok(colMsg.includes('42703') && colMsg.includes('content') && !colMsg.includes('数据库缺少装扮相关数据表'));

  const opErr = { code: '42883', message: 'operator does not exist: uuid = text' };
  assert.equal(isMissingCosmeticsTableOrRpcError(opErr), false);
  assert.equal(isMissingRpcFunctionError(opErr), false);
  assert.ok(formatCosmeticsError(opErr, '失败').includes('运算符'));

  // PGRST202 应提示刷新 Schema Cache 并透出原始 code/message/hint
  const pgrst202 = {
    code: 'PGRST202',
    message: 'Could not find the function public.rpc_grant_cosmetic_to_account(p_allow_duplicate, p_cosmetic_id, p_note, p_target_user_id) in the schema cache',
    hint: 'Perhaps you meant to call another function',
  };
  assert.equal(isMissingCosmeticsTableOrRpcError(pgrst202), true);
  assert.equal(isMissingRpcFunctionError(pgrst202), true);
  const msg202 = formatCosmeticsError(pgrst202, '失败');
  assert.ok(msg202.includes('PGRST202') && msg202.includes('reload schema') && msg202.includes('Perhaps you meant'));

  // 非装扮表 42P01 应透出真实表名而非误报未创建装扮表
  const otherTable = { code: '42P01', message: 'relation "public.notifications" does not exist' };
  assert.equal(isMissingCosmeticsTableOrRpcError(otherTable), true);
  const msgOther = formatCosmeticsError(otherTable, '失败');
  assert.ok(msgOther.includes('依赖的数据表') && msgOther.includes('notifications'));

  // 装扮表 42P01 才提示 20261238/20261239 并带原始错误
  const cosTable = { code: '42P01', message: 'relation "public.user_cosmetic_items" does not exist' };
  const msgCos = formatCosmeticsError(cosTable, '失败');
  assert.ok(msgCos.includes('20261238') && msgCos.includes('20261239') && msgCos.includes('42P01'));

  // 业务异常 P0001 直接展示友好提示
  assert.equal(
    formatCosmeticsError({ code: 'P0001', message: '目标账号不存在' }, '失败'),
    '目标账号不存在'
  );

  // 权限不足 42501 与参数格式 22P02
  assert.ok(formatCosmeticsError({ code: '42501', message: 'permission denied for function rpc_grant_cosmetic_to_account' }, '失败').includes('42501'));
  assert.ok(formatCosmeticsError({ code: '22P02', message: 'invalid input syntax for type uuid' }, '失败').includes('22P02'));
});

test('shouldSuppressUnmatchedFrameFallback silences deactivated/deleted managed cosmetics and UUIDs', () => {
  const managedUrl = 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/omnige/cosmetics/star-ring.png';
  const legacyUrl = 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/IMG_2659_qfxcil.png';
  const sampleUuid = '11111111-2222-4333-8444-555555555555';

  assert.equal(isManagedCosmeticAssetUrl(managedUrl), true);
  assert.equal(isManagedCosmeticAssetUrl(legacyUrl), false);
  assert.equal(isManagedCosmeticReference({ id: null, rawValue: sampleUuid }), true);
  assert.equal(isManagedCosmeticReference({ id: sampleUuid, rawValue: null }), true);
  assert.equal(isManagedCosmeticReference({ id: null, rawValue: 'cat_svf77h' }), false);

  // Pure UUID never generates /frames/<uuid>.png even before catalog load completes
  assert.equal(
    shouldSuppressUnmatchedFrameFallback({
      parsed: { id: null, rawValue: sampleUuid },
      hasLoaded: false,
    }),
    true
  );

  // Managed cosmetic URL suppresses fallback once catalog hasLoaded (deactivated/deleted)
  assert.equal(
    shouldSuppressUnmatchedFrameFallback({
      parsed: { id: null, rawValue: managedUrl },
      hasLoaded: false,
    }),
    false
  );
  assert.equal(
    shouldSuppressUnmatchedFrameFallback({
      parsed: { id: null, rawValue: managedUrl },
      hasLoaded: true,
    }),
    true
  );

  // Legacy frame key remains allowed even after catalog hasLoaded
  assert.equal(
    shouldSuppressUnmatchedFrameFallback({
      parsed: { id: null, rawValue: 'cat_svf77h' },
      hasLoaded: true,
    }),
    false
  );
});

test('sanitizeGrantAccountSearchTerm and buildGrantAccountsPaginationMeta normalize search and paging safely', () => {
  assert.equal(
    sanitizeGrantAccountSearchTerm(' star,one(admin)%_:* '),
    'staroneadmin\\%\\_'
  );
  assert.equal(sanitizeGrantAccountSearchTerm('  Alice  '), 'Alice');

  const firstPage = buildGrantAccountsPaginationMeta({ page: 1, pageSize: 10, total: 25 });
  assert.deepEqual(firstPage, {
    page: 1,
    pageSize: 10,
    total: 25,
    totalPages: 3,
    hasPrev: false,
    hasNext: true,
  });

  const clampedPage = buildGrantAccountsPaginationMeta({ page: 99, pageSize: 10, total: 25 });
  assert.deepEqual(clampedPage, {
    page: 3,
    pageSize: 10,
    total: 25,
    totalPages: 3,
    hasPrev: true,
    hasNext: false,
  });

  const empty = buildGrantAccountsPaginationMeta({ page: 0, pageSize: 10, total: 0 });
  assert.deepEqual(empty, {
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
    hasPrev: false,
    hasNext: false,
  });
});


