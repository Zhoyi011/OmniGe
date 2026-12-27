// client/src/services/guardianApi.ts
// 角色守护榜与守护记录 Supabase 接口

import type {
  GuardianRankingItem,
  GuardianListResponse,
  MySentGuardianResponse,
} from '../types/gift';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

type GuardianPersonaRow = {
  id?: unknown;
  user_id?: unknown;
  name?: unknown;
  display_name?: unknown;
  avatar_url?: string | null;
  category?: string | null;
  guardian_value?: number | string | null;
  equipped?: { avatarFrame?: string | null } | null;
};

type GiftSenderRelation = {
  id?: unknown;
  active_persona_id?: unknown;
};

type GiftTargetRelation = {
  id?: unknown;
  name?: unknown;
  display_name?: unknown;
  avatar_url?: string | null;
};

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

export const getGuardianRanking = async (limit = 50): Promise<{
  ranking: GuardianRankingItem[];
  total: number;
}> => {
  if (!isSupabaseConfigured) return { ranking: [], total: 0 };

  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(1, Math.floor(limit)), 100) : 50;

  const { data, error } = await supabase
    .from('personas')
    .select('id, name, display_name, avatar_url, guardian_value, equipped')
    .eq('status', 'approved')
    .gt('guardian_value', 0)
    .order('guardian_value', { ascending: false })
    .limit(safeLimit);

  if (error) throw error;

  const ranking: GuardianRankingItem[] = ((data || []) as unknown as GuardianPersonaRow[]).map((row) => ({
    _id: String(row.id),
    name: String(row.name),
    displayName: String(row.display_name || row.name),
    avatar: row.avatar_url || DEFAULT_AVATAR_URL,
    avatarFrame: row.equipped?.avatarFrame || undefined,
    guardianValue: Number(row.guardian_value ?? 0),
    giftCount: 0,
    topGuardians: [],
  }));

  return { ranking, total: ranking.length };
};

export const getPersonaGuardians = async (personaId?: string): Promise<GuardianListResponse> => {
  if (!isSupabaseConfigured || !personaId) {
    return { guardians: [], totalGuardValue: 0, totalGuardians: 0 };
  }

  const { data, error } = await supabase
    .from('gift_records')
    .select(
      'sender_user_id, diamond_value, created_at, sender:profiles!gift_records_sender_user_id_fkey(id, active_persona_id)'
    )
    .eq('target_persona_id', personaId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw error;

  type GiftRecordWithSenderRow = {
    sender_user_id?: unknown;
    diamond_value?: number | string | null;
    created_at?: unknown;
    sender?: GiftSenderRelation | GiftSenderRelation[] | null;
  };
  const giftRows = (data || []) as unknown as GiftRecordWithSenderRow[];

  const senderUserIds = Array.from(
    new Set(
      giftRows
        .map((r) => String(r.sender_user_id || ''))
        .filter(Boolean)
    )
  );

  const personaById = new Map<string, GuardianPersonaRow>();
  const firstPersonaByUser = new Map<string, GuardianPersonaRow>();
  if (senderUserIds.length > 0) {
    const { data: senderPersonas } = await supabase
      .from('personas')
      .select('id, user_id, name, display_name, avatar_url, category, equipped, status')
      .in('user_id', senderUserIds)
      .eq('status', 'approved')
      .order('created_at', { ascending: true });

    for (const p of (senderPersonas || []) as unknown as GuardianPersonaRow[]) {
      const pid = String(p.id);
      const uid = String(p.user_id);
      personaById.set(pid, p);
      if (!firstPersonaByUser.has(uid) || p.category !== 'ai') {
        if (!firstPersonaByUser.has(uid)) {
          firstPersonaByUser.set(uid, p);
        }
      }
    }
  }

  const grouped = new Map<
    string,
    {
      personaId: string;
      name: string;
      avatar: string;
      avatarFrame?: string;
      totalAmount: number;
      giftCount: number;
      lastGiftAt: string;
    }
  >();

  let totalGuardValue = 0;

  for (const row of giftRows) {
    const sender = unwrapRelation(row.sender);
    const senderUid = String(row.sender_user_id || '');
    const activePid = sender?.active_persona_id ? String(sender.active_persona_id) : '';
    const senderPersona =
      (activePid ? personaById.get(activePid) : null) ||
      firstPersonaByUser.get(senderUid) ||
      null;

    const key = senderPersona ? String(senderPersona.id) : `anon-${senderUid}`;
    const val = Number(row.diamond_value ?? 0);
    totalGuardValue += val;

    const existing = grouped.get(key);
    if (existing) {
      existing.totalAmount += val;
      existing.giftCount += 1;
    } else {
      grouped.set(key, {
        personaId: key,
        name: String(senderPersona?.display_name || senderPersona?.name || '神秘守护者'),
        avatar: senderPersona?.avatar_url || DEFAULT_AVATAR_URL,
        avatarFrame: senderPersona?.equipped?.avatarFrame || undefined,
        totalAmount: val,
        giftCount: 1,
        lastGiftAt: String(row.created_at),
      });
    }
  }

  const guardians = Array.from(grouped.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  return {
    guardians,
    totalGuardValue,
    totalGuardians: guardians.length,
  };
};

export const getMySentGuardian = async (): Promise<MySentGuardianResponse> => {
  if (!isSupabaseConfigured) {
    return { totalSent: 0, totalGifts: 0, sentList: [] };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { totalSent: 0, totalGifts: 0, sentList: [] };

  const { data, error } = await supabase
    .from('gift_records')
    .select(
      'target_persona_id, diamond_value, quantity, created_at, target:personas!gift_records_target_persona_id_fkey(id, name, display_name, avatar_url)'
    )
    .eq('sender_user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw error;

  type SentGiftRow = {
    target_persona_id?: unknown;
    diamond_value?: number | string | null;
    quantity?: number | string | null;
    created_at?: unknown;
    target?: GiftTargetRelation | GiftTargetRelation[] | null;
  };
  type SentListEntry = MySentGuardianResponse['sentList'][number];

  const grouped = new Map<string, SentListEntry>();
  let totalSent = 0;
  let totalGifts = 0;

  for (const row of (data || []) as unknown as SentGiftRow[]) {
    const val = Number(row.diamond_value ?? 0);
    const qty = Number(row.quantity ?? 1);
    totalSent += val;
    totalGifts += qty;
    const pid = String(row.target_persona_id);
    const target = unwrapRelation(row.target);

    const existing = grouped.get(pid);
    if (existing) {
      existing.totalAmount += val;
      existing.giftCount += qty;
    } else {
      grouped.set(pid, {
        personaId: pid,
        name: String(target?.display_name || target?.name || '角色'),
        avatar: target?.avatar_url || DEFAULT_AVATAR_URL,
        totalAmount: val,
        giftCount: qty,
        lastGiftAt: String(row.created_at),
      });
    }
  }

  return {
    totalSent,
    totalGifts,
    sentList: Array.from(grouped.values()),
  };
};