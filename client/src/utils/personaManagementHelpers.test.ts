import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAppealChangesPreservingSignature,
  buildPersonaDeleteImpactSummary,
  canManagePersona,
  formatPersonaLabelWithNumber,
  isNumberedPersona,
  isPlatformSuperAdminOrOwner,
  stripSignatureFromAppealChanges,
} from './personaManagementHelpers.ts';

test('isPlatformSuperAdminOrOwner recognizes owner, super_admin, and superadmin only', () => {
  assert.equal(isPlatformSuperAdminOrOwner('owner'), true);
  assert.equal(isPlatformSuperAdminOrOwner('super_admin'), true);
  assert.equal(isPlatformSuperAdminOrOwner('superadmin'), true);
  assert.equal(isPlatformSuperAdminOrOwner('admin'), false);
  assert.equal(isPlatformSuperAdminOrOwner('user'), false);
  assert.equal(isPlatformSuperAdminOrOwner(null), false);
});

test('canManagePersona restricts edit/delete strictly to super_admin/owner or persona owner', () => {
  // super_admin / owner can manage any persona
  assert.equal(
    canManagePersona({ userRole: 'super_admin', currentUserId: 'u1', personaUserId: 'u2' }),
    true
  );
  assert.equal(
    canManagePersona({ userRole: 'owner', currentUserId: 'u1', personaUserId: 'u2' }),
    true
  );
  // persona creator can manage own persona
  assert.equal(
    canManagePersona({ userRole: 'user', currentUserId: 'u2', personaUserId: 'u2' }),
    true
  );
  // regular admin or other user CANNOT manage someone else's persona
  assert.equal(
    canManagePersona({ userRole: 'admin', currentUserId: 'u1', personaUserId: 'u2' }),
    false
  );
  assert.equal(
    canManagePersona({ userRole: 'user', currentUserId: 'u3', personaUserId: 'u2' }),
    false
  );
  // unauthenticated user denied
  assert.equal(
    canManagePersona({ userRole: 'owner', currentUserId: null, personaUserId: 'u2' }),
    false
  );
});

test('isNumberedPersona and formatPersonaLabelWithNumber identify numbered roles accurately', () => {
  const pub = { name: '白露', category: 'public' as const, instanceNumber: 3 };
  const pubAi = { name: '青鸾', category: 'ai' as const, aiOrigin: 'public' as const, instanceNumber: 12 };
  const oc = { name: '星野', category: 'original' as const, instanceNumber: null };

  assert.equal(isNumberedPersona(pub), true);
  assert.equal(formatPersonaLabelWithNumber(pub), '白露 #3');
  assert.equal(isNumberedPersona(pubAi), true);
  assert.equal(formatPersonaLabelWithNumber(pubAi), '青鸾 #12');
  assert.equal(isNumberedPersona(oc), false);
  assert.equal(formatPersonaLabelWithNumber(oc), '星野');
});

test('stripSignatureFromAppealChanges strips signature and readonly system fields', () => {
  const cleaned = stripSignatureFromAppealChanges({
    description: '修正后的背景设定',
    category: 'original',
    signature: '恶意覆盖个性签名',
    userId: 'attacker',
    status: 'approved',
    instanceNumber: 1,
    tags: ['修正'],
  });

  assert.deepEqual(cleaned, {
    description: '修正后的背景设定',
    category: 'original',
    tags: ['修正'],
  });
  assert.equal('signature' in cleaned, false);
});

test('applyAppealChangesPreservingSignature updates all allowed fields while keeping original signature intact', () => {
  const original = {
    _id: 'p1',
    name: '旧名',
    displayName: '旧展示名',
    description: '旧描述',
    bio: '旧简介',
    signature: '原主人独一无二的个性签名 ✨',
    title: '旧头衔',
    category: 'public' as const,
    roleMode: 'normal' as const,
    aiOrigin: null,
    tags: ['旧标签'],
    isPublic: true,
    speechStyleConfig: { occupation: '旧职业', speakingTone: '平淡' },
  };

  const merged = applyAppealChangesPreservingSignature(original, {
    name: '新名',
    displayName: '新展示名',
    description: '新描述（已修正原作设定）',
    bio: '新简介',
    title: '新头衔',
    category: 'ai',
    aiOrigin: 'public',
    signature: '试图改写的签名',
    tags: ['新标签A', '新标签B'],
    isPublic: false,
    speechStyleConfig: { occupation: '旅人' },
  });

  assert.equal(merged.name, '新名');
  assert.equal(merged.displayName, '新展示名');
  assert.equal(merged.description, '新描述（已修正原作设定）');
  assert.equal(merged.bio, '新简介');
  assert.equal(merged.title, '新头衔');
  assert.equal(merged.category, 'ai');
  assert.equal(merged.aiOrigin, 'public');
  assert.deepEqual(merged.tags, ['新标签A', '新标签B']);
  assert.equal(merged.isPublic, false);
  assert.deepEqual(merged.speechStyleConfig, { occupation: '旅人', speakingTone: '平淡' });
  // CRITICAL: original signature MUST stay unchanged!
  assert.equal(merged.signature, '原主人独一无二的个性签名 ✨');
});

test('buildPersonaDeleteImpactSummary mentions mailbox notice for numbered roles and group cleanup', () => {
  const numberedTips = buildPersonaDeleteImpactSummary({
    name: '白露',
    category: 'public',
    instanceNumber: 7,
  });
  assert.ok(numberedTips.some((t) => t.includes('邮件箱') && t.includes('白露 #7')));
  assert.ok(numberedTips.some((t) => t.includes('安全提示') && t.includes('痕迹')));
  assert.ok(numberedTips.some((t) => t.includes('当前角色已被删除')));
});
