import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterEligibleRoomOwnerPersonas,
  pickDefaultRoomOwnerPersonaId,
  resolveForegroundPersonaName,
  resolveRoomOwnerPersonaInfo,
  resolveForegroundPostAuthor,
  resolveSelfSpeakerHintName,
} from './personaIdentityHelpers';

test('filterEligibleRoomOwnerPersonas excludes AI and unapproved personas', () => {
  const input = [
    { _id: 'p-pending', name: '待审角色', status: 'pending', category: 'public' },
    { _id: 'p-ai', name: 'AI 伴侣', status: 'approved', category: 'ai' },
    { _id: 'p-public', name: '苏晓', status: 'approved', category: 'public' },
    { _id: 'p-oc', name: '林夜', status: 'approved', category: 'original' },
  ];

  const eligible = filterEligibleRoomOwnerPersonas(input);
  assert.deepEqual(
    eligible.map((p) => p._id),
    ['p-public', 'p-oc']
  );
});

test('pickDefaultRoomOwnerPersonaId prefers valid selected/current persona else falls back to first eligible', () => {
  const input = [
    { _id: 'p-ai', name: 'AI', status: 'approved', category: 'ai' },
    { _id: 'p-1', name: '云澈', status: 'approved', category: 'public' },
    { _id: 'p-2', name: '沈墨', status: 'approved', category: 'original' },
  ];

  assert.equal(pickDefaultRoomOwnerPersonaId(input, 'p-2'), 'p-2');
  assert.equal(pickDefaultRoomOwnerPersonaId(input, 'p-ai'), 'p-1');
  assert.equal(pickDefaultRoomOwnerPersonaId(input, 'missing'), 'p-1');
  assert.equal(pickDefaultRoomOwnerPersonaId([input[0]], 'p-ai'), '');
});

test('resolveRoomOwnerPersonaInfo strictly ignores account profiles and resolves persona identity', () => {
  const rowWithLeakedProfile = {
    id: 'room-1',
    profiles: { id: 'u1', username: 'secret_account_user', display_name: '真实账号昵称' },
    creator: { username: 'secret_creator', display_name: '真实创建者' },
    room_members: [
      {
        id: 'm1',
        role: 'owner',
        user_id: 'u1',
        persona_id: 'persona-99',
        profiles: { username: 'member_account', display_name: '成员账号名' },
        personas: {
          id: 'persona-99',
          name: '白露',
          display_name: '月下白露',
          avatar_url: 'https://cdn.example.com/bailu.png',
        },
      },
    ],
    settings: {
      creatorPersonaId: 'persona-fallback',
      creatorPersonaName: '旧角色',
    },
  };

  const resolved = resolveRoomOwnerPersonaInfo(rowWithLeakedProfile, '星海群主');
  assert.equal(resolved.creatorPersonaId, 'persona-99');
  assert.equal(resolved.creatorName, '月下白露');
  assert.equal(resolved.creatorAvatar, 'https://cdn.example.com/bailu.png');
});

test('resolveRoomOwnerPersonaInfo uses settings persona or generic fallback when member persona is missing, never profile', () => {
  const legacyRow = {
    id: 'room-2',
    profiles: { username: 'real_user_login', display_name: '真实账号名' },
    room_members: [
      {
        id: 'm2',
        role: 'owner',
        user_id: 'u1',
        persona_id: null,
        profiles: { username: 'real_user_login', display_name: '真实账号名' },
        personas: null,
      },
    ],
    settings: {
      creatorPersonaId: 'persona-saved',
      creatorPersonaName: '雾眠',
      creatorPersonaAvatar: 'https://cdn.example.com/wumian.png',
    },
  };

  const fromSettings = resolveRoomOwnerPersonaInfo(legacyRow, '星海群主');
  assert.equal(fromSettings.creatorPersonaId, 'persona-saved');
  assert.equal(fromSettings.creatorName, '雾眠');
  assert.equal(fromSettings.creatorAvatar, 'https://cdn.example.com/wumian.png');

  const noPersonaAtAll = resolveRoomOwnerPersonaInfo(
    {
      id: 'room-3',
      profiles: { username: 'secret_login', display_name: '私密显示名' },
      room_members: [],
    },
    '星海群主'
  );
  assert.equal(noPersonaAtAll.creatorName, '星海群主');
  assert.notEqual(noPersonaAtAll.creatorName, 'secret_login');
  assert.notEqual(noPersonaAtAll.creatorName, '私密显示名');
});

test('resolveForegroundPostAuthor never leaks profile display_name or username', () => {
  const postRowWithPersona = {
    id: 'post-1',
    user_id: 'user-1',
    persona_id: 'p-1',
    profiles: { id: 'user-1', username: 'acc_name', display_name: '账号显示名' },
    personas: { id: 'p-1', name: '星野', display_name: '星野·夜', avatar_url: 'https://cdn.example.com/p1.png' },
  };
  const resolved = resolveForegroundPostAuthor(postRowWithPersona);
  assert.equal(resolved.name, '星野·夜');
  assert.equal(resolved.avatar, 'https://cdn.example.com/p1.png');

  const postRowWithoutPersona = {
    id: 'post-2',
    user_id: 'user-1',
    profiles: { id: 'user-1', username: 'acc_name', display_name: '账号显示名' },
    personas: null,
  };
  const fallback = resolveForegroundPostAuthor(postRowWithoutPersona);
  assert.equal(fallback.name, '旅人');
  assert.equal(fallback.avatar, undefined);
});

test('resolveForegroundPersonaName and resolveSelfSpeakerHintName avoid account identifiers', () => {
  assert.equal(resolveForegroundPersonaName({ name: '青璃', displayName: '晴空青璃' }), '晴空青璃');
  assert.equal(resolveForegroundPersonaName({ name: '青璃', displayName: ' ' }), '青璃');
  assert.equal(resolveForegroundPersonaName(null, '旅人'), '旅人');
  assert.equal(resolveSelfSpeakerHintName({ name: '青璃', displayName: '晴空青璃' }), '晴空青璃 · 本人');
  assert.equal(resolveSelfSpeakerHintName(null), '已隐藏账号名');
});
