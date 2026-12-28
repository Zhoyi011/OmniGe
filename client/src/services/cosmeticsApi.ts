// client/src/services/cosmeticsApi.ts
// 装扮系统云端接口（头像框首期上线，预留戒指等槽位）
// 若数据库迁移尚未执行，列表查询静默回退为空数组，不破坏现有页面

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  CosmeticCategory,
  CosmeticInventorySource,
  CosmeticItem,
  CosmeticRarity,
  CosmeticSavePayload,
  CosmeticSlot,
  PersonaCosmeticUnlock,
  PersonaEquippedCosmetic,
  UserCosmeticItem,
} from '../types/cosmetics';
import {
  formatCosmeticsError,
  isMissingCosmeticsTableOrRpcError,
  isMissingRpcFunctionError,
  normalizeCalibration,
} from '../utils/cosmeticHelpers';

export const COSMETICS_UPDATED_EVENT = 'omnige:cosmetics-updated';

export const isMissingTableOrRpcError = isMissingCosmeticsTableOrRpcError;
export { formatCosmeticsError };

function asSlot(raw: unknown): CosmeticSlot {
  if (raw === 'frame' || raw === 'ring' || raw === 'bubble' || raw === 'effect' || raw === 'badge') {
    return raw;
  }
  return 'frame';
}

function asCategory(raw: unknown): CosmeticCategory {
  if (raw === 'purchasable' || raw === 'limited' || raw === 'event' || raw === 'system') {
    return raw;
  }
  return 'purchasable';
}

function asRarity(raw: unknown): CosmeticRarity {
  if (raw === 'common' || raw === 'rare' || raw === 'epic' || raw === 'legendary') {
    return raw;
  }
  return 'rare';
}

export function mapDbCosmetic(row: Record<string, unknown>): CosmeticItem {
  const calRaw =
    row.calibration && typeof row.calibration === 'object'
      ? (row.calibration as Record<string, unknown>)
      : null;

  const parsedPrice =
    row.price_diamonds === null || row.price_diamonds === undefined || row.price_diamonds === ''
      ? null
      : Number(row.price_diamonds);

  return {
    id: String(row.id),
    slug: typeof row.slug === 'string' && row.slug ? row.slug : null,
    slot: asSlot(row.slot),
    name: String(row.name || '未命名装扮'),
    description: String(row.description || ''),
    category: asCategory(row.category),
    rarity: asRarity(row.rarity),
    levelTier: Math.max(1, Math.min(10, Number(row.level_tier ?? 1) || 1)),
    priceDiamonds: parsedPrice !== null && Number.isFinite(parsedPrice) ? parsedPrice : null,
    imageUrl: String(row.image_url || ''),
    cloudinaryPublicId:
      typeof row.cloudinary_public_id === 'string' && row.cloudinary_public_id
        ? row.cloudinary_public_id
        : null,
    assetVersion: Math.max(1, Number(row.asset_version ?? 1) || 1),
    calibration: normalizeCalibration({
      offsetX: calRaw ? Number(calRaw.offsetX) : undefined,
      offsetY: calRaw ? Number(calRaw.offsetY) : undefined,
      scale: calRaw ? Number(calRaw.scale) : undefined,
      avatarScale: calRaw ? Number(calRaw.avatarScale) : undefined,
    }),
    isActive: row.is_active !== false,
    sortOrder: Number(row.sort_order ?? 0) || 0,
    createdBy: typeof row.created_by === 'string' ? row.created_by : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

function mapDbUnlock(row: Record<string, unknown>): PersonaCosmeticUnlock {
  const cosmeticRow =
    row.cosmetics && typeof row.cosmetics === 'object'
      ? (row.cosmetics as Record<string, unknown>)
      : null;
  const sourceRaw = row.source;
  const source =
    sourceRaw === 'admin_grant' ||
    sourceRaw === 'legacy_sync' ||
    sourceRaw === 'event' ||
    sourceRaw === 'item_consume'
      ? sourceRaw
      : 'item_consume';

  return {
    id: String(row.id),
    personaId: String(row.persona_id),
    cosmeticId: String(row.cosmetic_id),
    slot: asSlot(row.slot),
    unlockedBy: typeof row.unlocked_by === 'string' ? row.unlocked_by : null,
    source,
    unlockedAt: String(row.unlocked_at || new Date().toISOString()),
    cosmetic: cosmeticRow ? mapDbCosmetic(cosmeticRow) : null,
  };
}

function mapDbEquipped(row: Record<string, unknown>): PersonaEquippedCosmetic {
  const cosmeticRow =
    row.cosmetics && typeof row.cosmetics === 'object'
      ? (row.cosmetics as Record<string, unknown>)
      : null;
  return {
    personaId: String(row.persona_id),
    slot: asSlot(row.slot),
    cosmeticId: String(row.cosmetic_id),
    equippedAt: String(row.equipped_at || new Date().toISOString()),
    cosmetic: cosmeticRow ? mapDbCosmetic(cosmeticRow) : null,
  };
}

function asInventorySource(raw: unknown): CosmeticInventorySource {
  if (
    raw === 'admin_grant' ||
    raw === 'shop_purchase' ||
    raw === 'gift' ||
    raw === 'event' ||
    raw === 'system'
  ) {
    return raw;
  }
  return 'admin_grant';
}

function mapDbUserCosmeticItem(row: Record<string, unknown>): UserCosmeticItem {
  const cosmeticRow =
    row.cosmetics && typeof row.cosmetics === 'object'
      ? (row.cosmetics as Record<string, unknown>)
      : null;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    cosmeticId: String(row.cosmetic_id),
    slot: asSlot(row.slot),
    quantity: Math.max(0, Number(row.quantity ?? 0) || 0),
    source: asInventorySource(row.source),
    grantedBy: typeof row.granted_by === 'string' ? row.granted_by : null,
    note: String(row.note || ''),
    acquiredAt: String(row.acquired_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.acquired_at || new Date().toISOString()),
    consumedAt: typeof row.consumed_at === 'string' ? row.consumed_at : null,
    cosmetic: cosmeticRow ? mapDbCosmetic(cosmeticRow) : null,
  };
}

export function notifyCosmeticsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(COSMETICS_UPDATED_EVENT));
  }
}

export const cosmeticsApi = {
  /** 公开读取所有装扮元数据（用于全局渲染校验停用回退与获取最新全局校准参数） */
  listCatalog: async (includeInactive = false): Promise<CosmeticItem[]> => {
    if (!isSupabaseConfigured) return [];
    let query = supabase
      .from('cosmetics')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (!includeInactive) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableOrRpcError(error)) return [];
      throw error;
    }
    return (data || []).map((row) => mapDbCosmetic(row as Record<string, unknown>));
  },

  /** 管理员读取全部装扮（含停用项） */
  listAllForAdmin: async (): Promise<CosmeticItem[]> => cosmeticsApi.listCatalog(true),

  /** 管理员新增或编辑装扮；若更换图片则自动递增 asset_version 刷新缓存 */
  saveCosmetic: async (payload: CosmeticSavePayload, previousImageUrl?: string): Promise<CosmeticItem> => {
    const cleanName = payload.name.trim();
    if (!cleanName) throw new Error('装扮名称不能为空');
    if (!payload.imageUrl.trim()) throw new Error('请先上传装扮图片');

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const imageChanged =
      Boolean(payload.id) &&
      typeof previousImageUrl === 'string' &&
      previousImageUrl.trim() !== payload.imageUrl.trim();
    const baseVersion = Math.max(1, payload.assetVersion ?? 1);
    const nextVersion = imageChanged ? baseVersion + 1 : baseVersion;

    const record: Record<string, unknown> = {
      slug: payload.slug?.trim() || null,
      slot: payload.slot,
      name: cleanName,
      description: payload.description.trim(),
      category: payload.category,
      rarity: payload.rarity,
      level_tier: Math.max(1, Math.min(10, Math.round(payload.levelTier || 1))),
      price_diamonds:
        payload.priceDiamonds === null || !Number.isFinite(payload.priceDiamonds)
          ? null
          : Math.max(0, Math.round(payload.priceDiamonds)),
      image_url: payload.imageUrl.trim(),
      cloudinary_public_id: payload.cloudinaryPublicId?.trim() || null,
      asset_version: nextVersion,
      calibration: normalizeCalibration(payload.calibration),
      is_active: payload.isActive,
      sort_order: Math.round(payload.sortOrder ?? 0),
    };

    if (payload.id) {
      const { data, error } = await supabase
        .from('cosmetics')
        .update(record)
        .eq('id', payload.id)
        .select('*')
        .single();
      if (error) throw error;
      notifyCosmeticsUpdated();
      return mapDbCosmetic(data as Record<string, unknown>);
    }

    const { data, error } = await supabase
      .from('cosmetics')
      .insert({
        ...record,
        created_by: user?.id || null,
      })
      .select('*')
      .single();
    if (error) throw error;
    notifyCosmeticsUpdated();
    return mapDbCosmetic(data as Record<string, unknown>);
  },

  toggleCosmeticActive: async (
    id: string,
    isActive: boolean,
    reason?: string
  ): Promise<{ item: CosmeticItem; notifiedCount: number }> => {
    const rpcRes = await supabase.rpc('rpc_set_cosmetic_active', {
      p_cosmetic_id: id,
      p_is_active: isActive,
      p_reason: (reason || '').trim(),
    });

    if (rpcRes.error) {
      if (!isMissingRpcFunctionError(rpcRes.error)) {
        throw rpcRes.error;
      }
      // 兼容旧版未执行 20261239 迁移时的直接更新回退
      const { data, error } = await supabase
        .from('cosmetics')
        .update({ is_active: isActive })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      notifyCosmeticsUpdated();
      window.dispatchEvent(new CustomEvent('personaChanged'));
      return { item: mapDbCosmetic(data as Record<string, unknown>), notifiedCount: 0 };
    }

    const payload = (rpcRes.data || {}) as {
      cosmetic?: Record<string, unknown>;
      notifiedCount?: number;
    };
    notifyCosmeticsUpdated();
    window.dispatchEvent(new CustomEvent('personaChanged'));
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    return {
      item: payload.cosmetic ? mapDbCosmetic(payload.cosmetic) : ({ id, isActive } as CosmeticItem),
      notifiedCount: Number(payload.notifiedCount ?? 0) || 0,
    };
  },

  deleteCosmetic: async (id: string, reason?: string): Promise<{ notifiedCount: number }> => {
    const rpcRes = await supabase.rpc('rpc_delete_cosmetic_with_notify', {
      p_cosmetic_id: id,
      p_reason: (reason || '').trim(),
    });

    if (rpcRes.error) {
      if (!isMissingRpcFunctionError(rpcRes.error)) {
        throw rpcRes.error;
      }
      const { error } = await supabase.from('cosmetics').delete().eq('id', id);
      if (error) throw error;
      notifyCosmeticsUpdated();
      window.dispatchEvent(new CustomEvent('personaChanged'));
      return { notifiedCount: 0 };
    }

    const payload = (rpcRes.data || {}) as { notifiedCount?: number };
    notifyCosmeticsUpdated();
    window.dispatchEvent(new CustomEvent('personaChanged'));
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    return { notifiedCount: Number(payload.notifiedCount ?? 0) || 0 };
  },

  /** 获取单个角色的已永久解锁装扮及当前佩戴项 */
  getPersonaCosmetics: async (
    personaId: string
  ): Promise<{
    unlocks: PersonaCosmeticUnlock[];
    equippedBySlot: Partial<Record<CosmeticSlot, PersonaEquippedCosmetic>>;
  }> => {
    if (!isSupabaseConfigured || !personaId) {
      return { unlocks: [], equippedBySlot: {} };
    }
    const [unlocksRes, equippedRes] = await Promise.all([
      supabase
        .from('persona_cosmetic_unlocks')
        .select('*, cosmetics(*)')
        .eq('persona_id', personaId)
        .order('unlocked_at', { ascending: false }),
      supabase
        .from('persona_equipped_cosmetics')
        .select('*, cosmetics(*)')
        .eq('persona_id', personaId),
    ]);

    if (unlocksRes.error && !isMissingTableOrRpcError(unlocksRes.error)) {
      throw unlocksRes.error;
    }
    if (equippedRes.error && !isMissingTableOrRpcError(equippedRes.error)) {
      throw equippedRes.error;
    }

    const unlocks = ((unlocksRes.data || []) as Record<string, unknown>[]).map(mapDbUnlock);
    const equippedBySlot: Partial<Record<CosmeticSlot, PersonaEquippedCosmetic>> = {};
    for (const row of (equippedRes.data || []) as Record<string, unknown>[]) {
      const mapped = mapDbEquipped(row);
      equippedBySlot[mapped.slot] = mapped;
    }
    return { unlocks, equippedBySlot };
  },

  /** 批量查询多个角色已解锁的装扮数（用于角色管理列表） */
  getPersonaUnlockCounts: async (personaIds: string[]): Promise<Record<string, number>> => {
    const cleanIds = personaIds.filter(Boolean);
    if (!isSupabaseConfigured || cleanIds.length === 0) return {};

    const { data, error } = await supabase
      .from('persona_cosmetic_unlocks')
      .select('persona_id, slot')
      .in('persona_id', cleanIds)
      .eq('slot', 'frame');

    if (error) {
      if (isMissingTableOrRpcError(error)) return {};
      throw error;
    }
    const counts: Record<string, number> = {};
    for (const row of (data || []) as Array<{ persona_id: string }>) {
      const pid = String(row.persona_id);
      counts[pid] = (counts[pid] || 0) + 1;
    }
    return counts;
  },

  /** 单选互斥切换或卸下角色装扮（cosmeticId 传 null 为卸下） */
  equipForPersona: async (
    personaId: string,
    slot: CosmeticSlot,
    cosmeticId: string | null
  ): Promise<{ success: boolean; equipped: Record<string, unknown> }> => {
    const { data, error } = await supabase.rpc('rpc_equip_persona_cosmetic', {
      p_persona_id: personaId,
      p_slot: slot,
      p_cosmetic_id: cosmeticId,
    });
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('personaChanged'));
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    const payload = (data || {}) as { success?: boolean; equipped?: Record<string, unknown> };
    return {
      success: payload.success !== false,
      equipped: payload.equipped || {},
    };
  },

  /** 消耗一次性道具为指定角色永久解锁装扮 */
  unlockForPersona: async (params: {
    personaId: string;
    cosmeticId: string;
    source?: 'item_consume' | 'admin_grant' | 'legacy_sync' | 'event';
    consumeInventoryItemId?: string | null;
  }): Promise<{ alreadyUnlocked: boolean }> => {
    const { data, error } = await supabase.rpc('rpc_unlock_cosmetic_for_persona', {
      p_persona_id: params.personaId,
      p_cosmetic_id: params.cosmeticId,
      p_source: params.source || 'item_consume',
      p_consume_inventory_item_id: params.consumeInventoryItemId || null,
    });
    if (error) throw error;
    return {
      alreadyUnlocked: Boolean((data as { alreadyUnlocked?: boolean } | null)?.alreadyUnlocked),
    };
  },

  /** 管理员向指定账号背包发放一次性装扮道具，并触发站内邮件通知 */
  grantToAccount: async (params: {
    userId: string;
    cosmeticId: string;
    note?: string;
    allowDuplicate?: boolean;
  }): Promise<{
    success: boolean;
    alreadyOwned: boolean;
    duplicateBlocked: boolean;
    quantity: number;
    message: string;
  }> => {
    const { data, error } = await supabase.rpc('rpc_grant_cosmetic_to_account', {
      p_target_user_id: params.userId,
      p_cosmetic_id: params.cosmeticId,
      p_note: (params.note || '').trim(),
      p_allow_duplicate: Boolean(params.allowDuplicate),
    });
    if (error) throw error;
    const payload = (data || {}) as {
      success?: boolean;
      alreadyOwned?: boolean;
      duplicateBlocked?: boolean;
      quantity?: number;
      message?: string;
    };
    return {
      success: Boolean(payload.success),
      alreadyOwned: Boolean(payload.alreadyOwned),
      duplicateBlocked: Boolean(payload.duplicateBlocked),
      quantity: Number(payload.quantity ?? 0) || 0,
      message: payload.message || '',
    };
  },

  /** 获取当前账号背包中未消耗完的装扮道具 */
  getMyInventoryItems: async (): Promise<UserCosmeticItem[]> => {
    if (!isSupabaseConfigured) return [];
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];

    const { data, error } = await supabase
      .from('user_cosmetic_items')
      .select('*, cosmetics(*)')
      .eq('user_id', user.id)
      .gt('quantity', 0)
      .order('acquired_at', { ascending: false });

    if (error) {
      if (isMissingTableOrRpcError(error)) return [];
      throw error;
    }
    return ((data || []) as Record<string, unknown>[]).map(mapDbUserCosmeticItem);
  },

  /** 在背包消耗 1 份一次性装扮道具，永久解锁到所选单个角色（不跨角色共享） */
  consumeItemForPersona: async (params: {
    userCosmeticItemId: string;
    personaId: string;
    autoEquip?: boolean;
  }): Promise<{
    success: boolean;
    alreadyUnlocked: boolean;
    remainingQuantity: number;
    message: string;
  }> => {
    const { data, error } = await supabase.rpc('rpc_consume_cosmetic_item_for_persona', {
      p_user_cosmetic_item_id: params.userCosmeticItemId,
      p_persona_id: params.personaId,
      p_auto_equip: Boolean(params.autoEquip),
    });
    if (error) throw error;
    const payload = (data || {}) as {
      success?: boolean;
      alreadyUnlocked?: boolean;
      remainingQuantity?: number;
      message?: string;
    };
    if (payload.success) {
      notifyCosmeticsUpdated();
      window.dispatchEvent(new CustomEvent('personaChanged'));
      window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    }
    return {
      success: Boolean(payload.success),
      alreadyUnlocked: Boolean(payload.alreadyUnlocked),
      remainingQuantity: Number(payload.remainingQuantity ?? 0) || 0,
      message: payload.message || '',
    };
  },

  /** 兼容保留：管理员直接发放装扮到指定角色 */
  grantToPersona: async (personaId: string, cosmeticId: string): Promise<{ alreadyUnlocked: boolean }> => {
    const { data, error } = await supabase.rpc('rpc_grant_cosmetic_to_persona', {
      p_persona_id: personaId,
      p_cosmetic_id: cosmeticId,
    });
    if (error) throw error;
    return {
      alreadyUnlocked: Boolean((data as { alreadyUnlocked?: boolean } | null)?.alreadyUnlocked),
    };
  },
};
