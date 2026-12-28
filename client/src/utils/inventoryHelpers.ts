// client/src/utils/inventoryHelpers.ts
// 背包页面纯函数工具（分类归一化、筛选、统计、时间格式化与操作元信息）

export type InventoryTab =
  | 'all'
  | 'avatarFrame'
  | 'relationshipCard'
  | 'badge'
  | 'receivedGifts'
  | 'sentGifts';

export type InventoryRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface InventoryFilterableItem {
  itemName: string;
  description?: string | null;
  itemType: string;
}

export interface InventoryActionableItem {
  itemType: string;
  isEquipped: boolean;
  isCosmeticConsumable?: boolean;
}

export type InventoryPrimaryActionKind =
  | 'consume'
  | 'equip'
  | 'unequip'
  | 'badge_passive';

export function normalizeInventoryItemType(type: string): string {
  if (type === 'avatar_frame' || type === 'avatarFrame') return 'avatarFrame';
  if (type === 'relationship_card' || type === 'relationshipCard') {
    return 'relationshipCard';
  }
  return type;
}

export function normalizeInventoryRarity(rarity?: string | null): InventoryRarity {
  switch (rarity) {
    case 'legendary':
    case 'epic':
    case 'rare':
    case 'common':
      return rarity;
    default:
      return 'common';
  }
}

export function extractFrameNameFromUrl(url: unknown): string | null {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const frameObj = url as { image?: unknown; name?: unknown };
    urlStr =
      typeof frameObj.image === 'string'
        ? frameObj.image
        : typeof frameObj.name === 'string'
          ? frameObj.name
          : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
}

export function filterInventoryItems<T extends InventoryFilterableItem>(
  items: T[],
  searchTerm: string,
  activeTab: InventoryTab
): T[] {
  const query = searchTerm.trim().toLowerCase();
  return items.filter((item) => {
    const matchesSearch =
      !query ||
      item.itemName.toLowerCase().includes(query) ||
      Boolean(item.description && item.description.toLowerCase().includes(query));
    const normType = normalizeInventoryItemType(item.itemType);
    const matchesTab = activeTab === 'all' || normType === activeTab;
    return matchesSearch && matchesTab;
  });
}

export function countInventoryByTab<T extends { itemType: string }>(
  items: T[],
  receivedGiftCount: number,
  sentGiftCount: number
): Record<InventoryTab, number> {
  let avatarFrame = 0;
  let relationshipCard = 0;
  let badge = 0;

  for (const item of items) {
    const normType = normalizeInventoryItemType(item.itemType);
    if (normType === 'avatarFrame') avatarFrame += 1;
    else if (normType === 'relationshipCard') relationshipCard += 1;
    else if (normType === 'badge') badge += 1;
  }

  return {
    all: items.length,
    avatarFrame,
    relationshipCard,
    badge,
    receivedGifts: receivedGiftCount,
    sentGifts: sentGiftCount,
  };
}

export function resolveInventoryPrimaryAction(item: InventoryActionableItem): {
  kind: InventoryPrimaryActionKind;
  label: string;
  disabled: boolean;
} {
  if (item.isCosmeticConsumable) {
    return { kind: 'consume', label: '去使用', disabled: false };
  }
  const normType = normalizeInventoryItemType(item.itemType);
  if (normType === 'badge') {
    return { kind: 'badge_passive', label: '已佩戴', disabled: true };
  }
  if (item.isEquipped) {
    return { kind: 'unequip', label: '卸下', disabled: false };
  }
  return { kind: 'equip', label: '装备', disabled: false };
}

export function formatInventoryTimestamp(timeStr: string): string {
  const d = new Date(timeStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function resolvePersonaCategoryLabel(category?: string | null): string {
  if (category === 'original') return '原创角色';
  if (category === 'ai') return 'AI 角色';
  return '角色';
}
