// client/src/services/shopApi.ts
// 万物阁商城、个人背包与礼物系统（基于 Supabase 表与防并发 RPC）

import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { statsApi } from './statsApi';

export interface ShopItem {
  _id: string;
  name: string;
  type: 'avatarFrame' | 'ring' | 'relationshipCard' | 'badge' | 'bubbleStyle' | 'chatBackground' | 'profileEffect' | 'gift' | string;
  price: number;
  currency: 'diamonds' | 'coins';
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  image: string;
  previewImage?: string;
  description: string;
  code?: string;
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
  code?: string;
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
  inventory?: InventoryItem[];
}

export interface UnequipResult {
  success: boolean;
  message: string;
  equippedItems?: Record<string, string>;
  inventory?: InventoryItem[];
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

const DB_TO_UI_TYPE: Record<string, string> = {
  avatar_frame: 'avatarFrame',
  bubble_style: 'bubbleStyle',
  chat_background: 'chatBackground',
  profile_effect: 'profileEffect',
  relationship_card: 'relationshipCard',
  theme: 'chatBackground',
  badge: 'badge',
  gift: 'gift',
  consumable: 'consumable',
};

const UI_TO_DB_CATEGORY: Record<string, string> = {
  avatarFrame: 'avatar_frame',
  bubbleStyle: 'bubble_style',
  chatBackground: 'chat_background',
  profileEffect: 'profile_effect',
  relationshipCard: 'relationship_card',
  badge: 'badge',
  gift: 'gift',
  consumable: 'consumable',
};

type GiftRecordRow = {
  id?: unknown;
  diamond_value?: number | string | null;
  message?: unknown;
  created_at?: unknown;
  target_persona?: {
    id?: unknown;
    name?: unknown;
    display_name?: unknown;
    avatar_url?: string | null;
  } | null;
  shop_items?: {
    id?: unknown;
    name?: unknown;
    image_url?: string | null;
    category?: unknown;
  } | null;
};

function mapDbGiftRecord(row: GiftRecordRow): GiftRecord {
  return {
    _id: String(row.id),
    toPersonaId: row.target_persona
      ? {
          _id: String(row.target_persona.id),
          name: String(row.target_persona.name),
          displayName: String(row.target_persona.display_name || row.target_persona.name),
          avatar: row.target_persona.avatar_url || DEFAULT_AVATAR_URL,
        }
      : undefined,
    itemId: row.shop_items
      ? {
          _id: String(row.shop_items.id),
          name: String(row.shop_items.name),
          image: row.shop_items.image_url || '',
        }
      : undefined,
    itemName: String(row.shop_items?.name || '星辰礼物'),
    itemType: String(row.shop_items?.category || 'gift'),
    diamondCost: Number(row.diamond_value ?? 0),
    guardValue: Number(row.diamond_value ?? 0),
    message: String(row.message || ''),
    createdAt: String(row.created_at),
  };
}

function mapDbShopItem(row: Record<string, unknown>): ShopItem {
  const meta =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as Record<string, unknown>)
      : {};
  const categoryKey = typeof row.category === 'string' ? row.category : '';
  const uiType = DB_TO_UI_TYPE[categoryKey] || categoryKey || 'badge';
  const code = typeof meta.code === 'string' && meta.code ? meta.code : String(row.id);
  const imageUrl = typeof row.image_url === 'string' && row.image_url ? row.image_url : '';

  return {
    _id: String(row.id),
    name: String(row.name || '神秘饰品'),
    type: uiType,
    price: Number(row.price_diamonds ?? 0),
    currency: 'diamonds',
    rarity: (meta.rarity as ShopItem['rarity']) || 'rare',
    image: imageUrl || code,
    previewImage: imageUrl || undefined,
    description: String(row.description || ''),
    code,
    isLimited: Boolean(meta.isLimited),
    isGiftable: uiType === 'gift' || Boolean(meta.isGiftable),
    guardValue: Number(meta.charm ?? row.price_diamonds ?? 0),
  };
}

function mapDbInventoryItem(row: Record<string, unknown>): InventoryItem {
  const itemRow =
    row.shop_items && typeof row.shop_items === 'object'
      ? (row.shop_items as Record<string, unknown>)
      : null;
  const shopItem = itemRow ? mapDbShopItem(itemRow) : undefined;
  const itemType = shopItem?.type || 'badge';

  return {
    _id: String(row.id),
    itemId: String(row.item_id),
    itemType,
    name: shopItem?.name || '未知道具',
    itemName: shopItem?.name || '未知道具',
    description: shopItem?.description || '',
    quantity: Number(row.quantity ?? 1),
    equipped: Boolean(row.equipped),
    isEquipped: Boolean(row.equipped),
    itemImage: shopItem?.image || '',
    code: shopItem?.code,
    shopItem,
  };
}

export const shopApi = {
  getItems: async (type?: string): Promise<ShopItem[]> => {
    if (!isSupabaseConfigured) return [];
    let query = supabase
      .from('shop_items')
      .select('*')
      .eq('is_available', true)
      .order('price_diamonds', { ascending: true });

    if (type && type !== 'all') {
      const dbCat = UI_TO_DB_CATEGORY[type] || type;
      query = query.eq('category', dbCat);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data || [])
      .map((row) => mapDbShopItem(row as Record<string, unknown>))
      .filter((item) => item.type !== 'ring');
  },

  getItemById: async (itemId: string): Promise<ShopItem> => {
    const { data, error } = await supabase
      .from('shop_items')
      .select('*')
      .eq('id', itemId)
      .single();
    if (error) throw error;
    return mapDbShopItem(data as Record<string, unknown>);
  },

  buy: async (itemId: string, quantity = 1): Promise<BuyResult> => {
    const { data, error } = await supabase.rpc('rpc_purchase_shop_item', {
      p_item_id: itemId,
      p_quantity: quantity,
    });
    if (error) throw error;

    const wallet = ((data as { wallet?: unknown } | null)?.wallet || {}) as Record<string, unknown>;
    const freeDiamonds = Number(wallet.freeDiamonds ?? 0);
    const paidDiamonds = Number(wallet.paidDiamonds ?? 0);
    const totalDiamonds = Number(wallet.totalDiamonds ?? freeDiamonds + paidDiamonds);

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'user' } }));

    return {
      success: true,
      message: '购买成功，道具已放入背包 ✨',
      diamonds: totalDiamonds,
      paidDiamonds,
      freeDiamonds,
      coins: 0,
    };
  },

  equip: async (itemId: string, personaId?: string): Promise<EquipResult> => {
    const { data, error } = await supabase.rpc('rpc_equip_inventory_item', {
      p_item_id: itemId,
      p_equip: true,
      p_persona_id: personaId || null,
    });
    if (error) throw error;

    const inventory = await shopApi.getMyItems();
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));

    return {
      success: true,
      message: '已装备至当前角色与账号 ✨',
      equippedItems: (data?.equippedItems as Record<string, string>) || {},
      inventory,
    };
  },

  unequip: async (itemId: string, personaId?: string): Promise<UnequipResult> => {
    const { data, error } = await supabase.rpc('rpc_equip_inventory_item', {
      p_item_id: itemId,
      p_equip: false,
      p_persona_id: personaId || null,
    });
    if (error) throw error;

    const inventory = await shopApi.getMyItems();
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));

    return {
      success: true,
      message: '已卸下道具',
      equippedItems: (data?.equippedItems as Record<string, string>) || {},
      inventory,
    };
  },

  getMyItems: async (): Promise<InventoryItem[]> => {
    if (!isSupabaseConfigured) return [];
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];

    const { data, error } = await supabase
      .from('user_inventory')
      .select('*, shop_items(*)')
      .eq('user_id', user.id)
      .gt('quantity', 0)
      .order('acquired_at', { ascending: false });

    if (error) throw error;
    return (data || []).map((row) => mapDbInventoryItem(row as Record<string, unknown>));
  },

  getMyEquipped: async (): Promise<Record<string, ShopItem>> => {
    const items = await shopApi.getMyItems();
    const map: Record<string, ShopItem> = {};
    for (const inv of items) {
      if (inv.isEquipped && inv.shopItem) {
        map[inv.itemType] = inv.shopItem;
      }
    }
    return map;
  },

  gift: async (payload: {
    toPersonaId: string;
    itemId: string;
    message?: string;
    quantity?: number;
    fromPersonaId?: string;
  }): Promise<GiftResult> => {
    const { data, error } = await supabase.rpc('rpc_send_gift', {
      p_target_persona_id: payload.toPersonaId,
      p_item_id: payload.itemId,
      p_quantity: payload.quantity || 1,
      p_message: payload.message || '',
    });
    if (error) throw error;

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'user' } }));

    const diamondCost = Number(data?.wallet?.spent ?? 0);
    const giftRecordId = typeof data?.giftRecordId === 'string' ? data.giftRecordId : '';

    if (giftRecordId) {
      let senderPersonaId = payload.fromPersonaId?.trim() || '';
      if (!senderPersonaId) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('active_persona_id')
            .eq('id', user.id)
            .maybeSingle();
          senderPersonaId =
            typeof profile?.active_persona_id === 'string' ? profile.active_persona_id : '';
        }
      }
      if (senderPersonaId) {
        statsApi.settleGiftExp({
          senderPersonaId,
          targetPersonaId: payload.toPersonaId,
          giftRecordId,
          diamondCost,
        });
      }
    }

    return {
      success: true,
      message: '礼物已成功送达 ✨',
      guardValue: Number(data?.guardianValue ?? 0),
      data: {
        _id: giftRecordId || `gift-${Date.now()}`,
        itemName: payload.itemId,
        itemType: 'gift',
        diamondCost,
        guardValue: Number(data?.guardianValue ?? 0),
        message: payload.message || '',
        createdAt: new Date().toISOString(),
      },
    };
  },

  getReceivedGifts: async (page = 1, limit = 20): Promise<PaginatedGifts> => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { gifts: [], total: 0, page, totalPages: 1 };

    const { data: myPersonas } = await supabase
      .from('personas')
      .select('id')
      .eq('user_id', user.id);
    const ids = (myPersonas || []).map((p: { id: string }) => p.id);
    if (ids.length === 0) return { gifts: [], total: 0, page, totalPages: 1 };

    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const { data, count, error } = await supabase
      .from('gift_records')
      .select(
        '*, shop_items(id, name, image_url, category), target_persona:personas!gift_records_target_persona_id_fkey(id, name, display_name, avatar_url)',
        { count: 'exact' }
      )
      .in('target_persona_id', ids)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) throw error;
    const total = count || 0;
    const gifts: GiftRecord[] = ((data || []) as unknown as GiftRecordRow[]).map(mapDbGiftRecord);

    return {
      gifts,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  },

  getSentGifts: async (page = 1, limit = 20): Promise<PaginatedGifts> => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { gifts: [], total: 0, page, totalPages: 1 };

    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const { data, count, error } = await supabase
      .from('gift_records')
      .select(
        '*, shop_items(id, name, image_url, category), target_persona:personas!gift_records_target_persona_id_fkey(id, name, display_name, avatar_url)',
        { count: 'exact' }
      )
      .eq('sender_user_id', user.id)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) throw error;
    const total = count || 0;
    const gifts: GiftRecord[] = ((data || []) as unknown as GiftRecordRow[]).map(mapDbGiftRecord);

    return {
      gifts,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  },
};
