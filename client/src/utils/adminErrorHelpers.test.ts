import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDetailedAdminError,
  extractSupabaseErrorInfo,
  resolvePersonaReviewerDisplay,
} from './adminErrorHelpers.ts';

test('extractSupabaseErrorInfo extracts message, code, details, and hint from plain PostgrestError objects', () => {
  const info = extractSupabaseErrorInfo(
    {
      code: 'PGRST203',
      message: 'Could not choose the best candidate function between rpc_admin_update_user',
      details: 'Overload ambiguity',
      hint: 'Pass explicit null parameters',
    },
    '更新角色等级失败'
  );

  assert.equal(info.code, 'PGRST203');
  assert.match(info.message, /Could not choose the best candidate/);
  assert.match(info.debugSummary, /\[PGRST203\]/);
  assert.match(info.debugSummary, /Overload ambiguity/);

  const wrapped = buildDetailedAdminError(
    { code: '42501', message: '权限不足（当前账号身份：admin）' },
    '更新角色等级失败'
  );
  assert.ok(wrapped instanceof Error);
  assert.equal(wrapped.message, '权限不足（当前账号身份：admin） (42501)');
});

test('extractSupabaseErrorInfo handles nullish or empty values cleanly with fallback message', () => {
  const info = extractSupabaseErrorInfo(null, '更新角色等级失败');
  assert.equal(info.message, '更新角色等级失败');
  assert.equal(info.code, undefined);
});

test('resolvePersonaReviewerDisplay formats linked reviewer profile accurately', () => {
  const result = resolvePersonaReviewerDisplay({
    status: 'approved',
    reviewedBy: '11111111-1111-1111-1111-111111111111',
    reviewedAt: '2026-12-23T09:00:00.000Z',
    reviewer: {
      _id: '11111111-1111-1111-1111-111111111111',
      username: 'star_admin',
      displayName: '星海管理员',
      avatar: 'https://example.com/avatar.png',
    },
  });

  assert.equal(result.statusLabel, '已通过');
  assert.equal(result.reviewerName, '星海管理员');
  assert.equal(result.reviewerHandle, '@star_admin');
  assert.equal(result.reviewerAvatar, 'https://example.com/avatar.png');
  assert.equal(result.isFallbackRecord, false);
  assert.notEqual(result.reviewedTimeLabel, '未记录时间');
});

test('resolvePersonaReviewerDisplay gracefully falls back for legacy unrecorded or deleted reviewers', () => {
  const legacy = resolvePersonaReviewerDisplay({
    status: 'rejected',
    reviewedBy: null,
    reviewedAt: null,
    reviewer: null,
  });
  assert.equal(legacy.statusLabel, '已拒绝');
  assert.equal(legacy.reviewerName, '历史审核（未记录审核人）');
  assert.equal(legacy.isFallbackRecord, true);
  assert.equal(legacy.reviewedTimeLabel, '未记录时间');

  const deletedAccount = resolvePersonaReviewerDisplay({
    status: 'approved',
    reviewedBy: 'abcdef12-3456-7890-abcd-ef1234567890',
    reviewedAt: '2026-12-20T08:30:00.000Z',
    reviewer: null,
  });
  assert.equal(deletedAccount.statusLabel, '已通过');
  assert.match(deletedAccount.reviewerName, /已注销或无档案管理员/);
  assert.match(deletedAccount.reviewerName, /abcdef12/);
  assert.equal(deletedAccount.isFallbackRecord, true);
});
