// client/src/services/shopApi.ts
import { request } from './api';

export interface ShopItem {
  _id: string;
  name: string;
  type: 'avatarFrame' | 'ring' | 'relationshipCard' | 'badge' | string;
  price: number;
  currency: 'diamonds' | 'coins';
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  image: string;
  previewImage?: string;
  description: string;
  isLimited?: boolean;
  isGiftable?: boolean;
  guardValue?: number;
}

export interface InventoryItem {
  _id: string;
  itemId: string;
  itemType: string;
  name?: string;
  itemName: string;
  description: string;
  quantity: number;
  equipped?: boolean;
  isEquipped: boolean;
  itemImage: string;
  shopItem?: ShopItem;
}

export interface GiftRecord {
  _id: string;
  fromPersonaId?: {
    _id: string;
    name: string;
    displayName: string;
    avatar: string;
    avatarFrame?: string;
  };
  toPersonaId?: {
    _id: string;
    name: string;
    displayName: string;
    avatar: string;
    avatarFrame?: string;
  };
  itemId?: {
    _id: string;
    name: string;
    image: string;
  };
  itemName: string;
  itemType: string;
  diamondCost: number;
  guardValue: number;
  message: string;
  createdAt: string;
}

export interface BuyResult {
  success: boolean;
  message: string;
  diamonds: number;
  paidDiamonds: number;
  freeDiamonds: number;
  coins: number;
}

export interface EquipResult {
  success: boolean;
  message: string;
  equippedItems?: Record<string, string>;
  inventory?: any[];
}

export interface UnequipResult {
  success: boolean;
  message: string;
  equippedItems?: Record<string, string>;
  inventory?: any[];
}

export interface GiftResult {
  success: boolean;
  message: string;
  guardValue: number;
  data: GiftRecord;
}

export interface PaginatedGifts {
  gifts: GiftRecord[];
  total: number;
  page: number;
  totalPages: number;
}

export const shopApi = {
  /**
   * 获取商城商品列表
   */
  getItems: (type?: string, signal?: AbortSignal) => {
    const url = type ? `/shop/items?type=${type}` : '/shop/items';
    return request<ShopItem[]>(url, { signal });
  },

  /**
   * 获取单个商品详情
   */
  getItemById: (itemId: string, signal?: AbortSignal) =>
    request<ShopItem>(`/shop/items/${itemId}`, { signal }),

  /**
   * 购买商品
   */
  buy: (itemId: string) =>
    request<BuyResult>('/shop/buy', {
      method: 'POST',
      body: JSON.stringify({ itemId }),
    }),

  /**
   * 装备物品
   */
  equip: (data: { itemId?: string; inventoryId?: string; personaId?: string }) =>
    request<EquipResult>('/shop/equip', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * 卸下装备
   */
  unequip: (data: { itemType?: string; inventoryId?: string; itemId?: string; personaId?: string }) =>
    request<UnequipResult>('/shop/unequip', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * 获取我的背包列表
   */
  getMyItems: (signal?: AbortSignal) =>
    request<InventoryItem[]>('/shop/my-items', { signal }),

  /**
   * 获取我的已装备物品
   */
  getMyEquipped: (signal?: AbortSignal) =>
    request<Record<string, ShopItem>>('/shop/my-equipped', { signal }),

  /**
   * 赠送礼物
   */
  gift: (data: { toPersonaId: string; itemId: string; message?: string }) =>
    request<GiftResult>('/shop/gift', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * 获取收到的礼物
   */
  getReceivedGifts: (page = 1, limit = 20, signal?: AbortSignal) =>
    request<PaginatedGifts>(`/shop/gifts/received?page=${page}&limit=${limit}`, { signal }),

  /**
   * 获取送出的礼物
   */
  getSentGifts: (page = 1, limit = 20, signal?: AbortSignal) =>
    request<PaginatedGifts>(`/shop/gifts/sent?page=${page}&limit=${limit}`, { signal }),
};
