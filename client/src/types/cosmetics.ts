// client/src/types/cosmetics.ts
// 装扮系统统一类型定义（首期上线 frame 头像框，预留 ring 戒指等扩展槽位）

export type CosmeticSlot = 'frame' | 'ring' | 'bubble' | 'effect' | 'badge';

export type CosmeticCategory = 'purchasable' | 'limited' | 'event' | 'system';

export type CosmeticRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type AvatarFrameSizeTier = 'sm' | 'md' | 'lg' | 'original';

export type CosmeticUnlockSource = 'item_consume' | 'admin_grant' | 'legacy_sync' | 'event';

export interface CosmeticCalibration {
  /** 头像框水平偏移（百分比，相对于容器宽度，-30 ~ +30） */
  offsetX: number;
  /** 头像框垂直偏移（百分比，相对于容器高度，-30 ~ +30） */
  offsetY: number;
  /** 头像框相对容器的缩放倍率（0.7 ~ 2.0） */
  scale: number;
  /** 内圆头像相对容器的占比倍率（0.4 ~ 1.1） */
  avatarScale: number;
}

export interface CosmeticItem {
  id: string;
  slug?: string | null;
  slot: CosmeticSlot;
  name: string;
  description: string;
  category: CosmeticCategory;
  rarity: CosmeticRarity;
  levelTier: number;
  /** 预留可选钻石定价字段（当前不强制接入货币扣款流程） */
  priceDiamonds: number | null;
  imageUrl: string;
  cloudinaryPublicId?: string | null;
  assetVersion: number;
  calibration: CosmeticCalibration;
  isActive: boolean;
  sortOrder: number;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonaCosmeticUnlock {
  id: string;
  personaId: string;
  cosmeticId: string;
  slot: CosmeticSlot;
  unlockedBy?: string | null;
  source: CosmeticUnlockSource;
  unlockedAt: string;
  cosmetic?: CosmeticItem | null;
}

export interface PersonaEquippedCosmetic {
  personaId: string;
  slot: CosmeticSlot;
  cosmeticId: string;
  equippedAt: string;
  cosmetic?: CosmeticItem | null;
}

export type CosmeticInventorySource =
  | 'admin_grant'
  | 'shop_purchase'
  | 'gift'
  | 'event'
  | 'system';

/** 账号级背包中的一次性装扮道具（消耗后永久解锁到所选单个角色） */
export interface UserCosmeticItem {
  id: string;
  userId: string;
  cosmeticId: string;
  slot: CosmeticSlot;
  quantity: number;
  source: CosmeticInventorySource;
  grantedBy?: string | null;
  note: string;
  acquiredAt: string;
  updatedAt: string;
  consumedAt?: string | null;
  cosmetic?: CosmeticItem | null;
}

export interface CosmeticSavePayload {
  id?: string;
  slug?: string | null;
  slot: CosmeticSlot;
  name: string;
  description: string;
  category: CosmeticCategory;
  rarity: CosmeticRarity;
  levelTier: number;
  priceDiamonds: number | null;
  imageUrl: string;
  cloudinaryPublicId?: string | null;
  assetVersion?: number;
  calibration: CosmeticCalibration;
  isActive: boolean;
  sortOrder?: number;
}

export const COSMETIC_SLOT_LABELS: Record<CosmeticSlot, string> = {
  frame: '头像框',
  ring: '戒指（预留）',
  bubble: '气泡（预留）',
  effect: '入场特效（预留）',
  badge: '徽章（预留）',
};

export const COSMETIC_CATEGORY_LABELS: Record<CosmeticCategory, string> = {
  purchasable: '可购买',
  limited: '限定',
  event: '活动',
  system: '系统',
};

export const COSMETIC_RARITY_LABELS: Record<CosmeticRarity, string> = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
};
