import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeInventoryItemType,
  normalizeInventoryRarity,
  extractFrameNameFromUrl,
  filterInventoryItems,
  countInventoryByTab,
  resolveInventoryPrimaryAction,
  formatInventoryTimestamp,
  resolvePersonaCategoryLabel,
} from './inventoryHelpers.ts';

test('normalizeInventoryItemType unifies snake_case and camelCase types', () => {
  assert.equal(normalizeInventoryItemType('avatar_frame'), 'avatarFrame');
  assert.equal(normalizeInventoryItemType('avatarFrame'), 'avatarFrame');
  assert.equal(normalizeInventoryItemType('relationship_card'), 'relationshipCard');
  assert.equal(normalizeInventoryItemType('relationshipCard'), 'relationshipCard');
  assert.equal(normalizeInventoryItemType('badge'), 'badge');
});

test('normalizeInventoryRarity falls back safely to common', () => {
  assert.equal(normalizeInventoryRarity('legendary'), 'legendary');
  assert.equal(normalizeInventoryRarity('epic'), 'epic');
  assert.equal(normalizeInventoryRarity('rare'), 'rare');
  assert.equal(normalizeInventoryRarity('common'), 'common');
  assert.equal(normalizeInventoryRarity('unknown'), 'common');
  assert.equal(normalizeInventoryRarity(null), 'common');
});

test('extractFrameNameFromUrl handles strings, objects, URLs, and invalid values', () => {
  assert.equal(extractFrameNameFromUrl(null), null);
  assert.equal(extractFrameNameFromUrl('Sakura'), 'sakura');
  assert.equal(
    extractFrameNameFromUrl('https://res.cloudinary.com/demo/image/upload/frame.png'),
    'https://res.cloudinary.com/demo/image/upload/frame.png'
  );
  assert.equal(extractFrameNameFromUrl({ image: '/frames/star.png' }), '/frames/star.png');
  assert.equal(extractFrameNameFromUrl({ name: 'Cat' }), 'cat');
  assert.equal(extractFrameNameFromUrl({}), null);
});

test('filterInventoryItems filters by tab and trimmed case-insensitive search', () => {
  const items = [
    { itemName: '海盐星河框', description: '清新头像框', itemType: 'avatar_frame' },
    { itemName: '羁绊契约卡', description: '双人结伴', itemType: 'relationshipCard' },
    { itemName: '元老徽章', description: '纪念荣誉', itemType: 'badge' },
  ];

  assert.equal(filterInventoryItems(items, '', 'all').length, 3);
  assert.equal(filterInventoryItems(items, '', 'avatarFrame').length, 1);
  assert.equal(filterInventoryItems(items, '  星河 ', 'all').length, 1);
  assert.equal(filterInventoryItems(items, '纪念', 'badge').length, 1);
  assert.equal(filterInventoryItems(items, '不存在', 'all').length, 0);
});

test('countInventoryByTab aggregates normalized item counts and gift counts', () => {
  const items = [
    { itemType: 'avatar_frame' },
    { itemType: 'avatarFrame' },
    { itemType: 'relationship_card' },
    { itemType: 'badge' },
  ];
  assert.deepEqual(countInventoryByTab(items, 5, 2), {
    all: 4,
    avatarFrame: 2,
    relationshipCard: 1,
    badge: 1,
    receivedGifts: 5,
    sentGifts: 2,
  });
});

test('resolveInventoryPrimaryAction picks right action label and disabled flag', () => {
  assert.deepEqual(
    resolveInventoryPrimaryAction({
      itemType: 'avatarFrame',
      isEquipped: false,
      isCosmeticConsumable: true,
    }),
    { kind: 'consume', label: '去使用', disabled: false }
  );
  assert.deepEqual(
    resolveInventoryPrimaryAction({ itemType: 'avatarFrame', isEquipped: true }),
    { kind: 'unequip', label: '卸下', disabled: false }
  );
  assert.deepEqual(
    resolveInventoryPrimaryAction({ itemType: 'relationshipCard', isEquipped: false }),
    { kind: 'equip', label: '装备', disabled: false }
  );
  assert.deepEqual(
    resolveInventoryPrimaryAction({ itemType: 'badge', isEquipped: true }),
    { kind: 'badge_passive', label: '已佩戴', disabled: true }
  );
});

test('formatInventoryTimestamp and resolvePersonaCategoryLabel handle edge cases', () => {
  assert.equal(formatInventoryTimestamp('invalid-date'), '');
  assert.match(formatInventoryTimestamp('2026-12-28T04:05:00.000Z'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(resolvePersonaCategoryLabel('original'), '原创角色');
  assert.equal(resolvePersonaCategoryLabel('ai'), 'AI 角色');
  assert.equal(resolvePersonaCategoryLabel('public'), '角色');
  assert.equal(resolvePersonaCategoryLabel(undefined), '角色');
});
