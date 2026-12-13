// client/src/services/friendApi.ts
// 角色好友关系与好友动态流 Supabase 原生接口

import { OFFICIAL_WEIMING_PERSONA_ID, resolvePersonaAvatar } from '../constants/assets';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { SpeechStyleConfig } from '../types/ai';

export { OFFICIAL_WEIMING_PERSONA_ID };

export interface FriendPersona {
  id: string;
  userId?: string;
  name: string;
  displayName?: string;
  avatar?: string;
  avatarFrame?: string | null;
  equipped?: {
    avatarFrame?: {
      name?: string;
      image?: string;
    } | string | null;
  } | null;
  category?: 'public' | 'original' | 'ai';
  roleMode?: 'normal' | 'oc';
  aiOrigin?: 'public' | 'original' | null;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
  linkedAiPersonaId?: string | null;
  speechStyleConfig?: SpeechStyleConfig;
  isPublic?: boolean;
  isDefaultPinnedAi?: boolean;
  signature?: string;
  friendCode?: string;
  lastUsedAt?: string;
  createdAt?: string;
}

export interface Friend {
  id: string;
  myPersonaId?: string;
  friend: FriendPersona;
  createdAt: string;
}

export type RequestPersona = FriendPersona;

export interface FriendRequest {
  id: string;
  toPersonaId?: string;
  fromPersona: RequestPersona;
  message: string;
  createdAt: string;
}

export interface SearchPersonaResult extends FriendPersona {
  isFriend: boolean;
  requestStatus: 'sent' | 'received' | null;
  pendingRequestId?: string;
}

export interface FeedPost {
  _id: string;
  content: string;
  images?: string[];
  personaId?: {
    _id: string;
    name: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string | null;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
    equipped?: {
      avatarFrame?: {
        name?: string;
        image?: string;
      } | null;
    } | null;
  };
  likeCount: number;
  commentCount: number;
  isLiked?: boolean;
  createdAt: string;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export async function getCurrentPersonaContext(requireAuth = true) {
  if (!isSupabaseConfigured) {
    if (requireAuth) throw new Error('Supabase 未配置');
    return { userId: null, activePersonaId: null, myPersonaIds: [] as string[] };
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    if (requireAuth) throw new Error('请先登录');
    return { userId: null, activePersonaId: null, myPersonaIds: [] as string[] };
  }

  const [{ data: profile }, { data: personas, error: personaErr }] = await Promise.all([
    supabase.from('profiles').select('active_persona_id').eq('id', user.id).maybeSingle(),
    supabase
      .from('personas')
      .select('id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }),
  ]);

  if (personaErr) throw personaErr;

  const myIds = (personas || []).map((p: any) => String(p.id));
  const savedLocal = (() => {
    try {
      return localStorage.getItem('lastUsedPersonaId');
    } catch {
      return null;
    }
  })();

  const activeId =
    (profile?.active_persona_id && myIds.includes(profile.active_persona_id)
      ? profile.active_persona_id
      : null) ||
    (savedLocal && myIds.includes(savedLocal) ? savedLocal : null) ||
    myIds[0] ||
    null;

  return { userId: user.id, activePersonaId: activeId, myPersonaIds: myIds };
}

function mapFriendPersona(p: Record<string, any>): FriendPersona {
  const rawFrame =
    p.equipped && typeof p.equipped === 'object'
      ? p.equipped.avatarFrame
      : p.avatar_frame || null;
  const roleMode: 'normal' | 'oc' = p.role_mode === 'oc' ? 'oc' : 'normal';
  const category: 'public' | 'original' | 'ai' =
    p.category === 'ai' || p.category === 'original' || p.category === 'public'
      ? p.category
      : roleMode === 'oc'
      ? 'original'
      : 'public';
  const aiOrigin: 'public' | 'original' | null =
    category === 'ai' ? (p.ai_origin === 'public' ? 'public' : 'original') : null;
  const isOriginal =
    category === 'original' || (category === 'ai' && aiOrigin === 'original');
  const rawNum = p.instance_number ?? p.same_name_number;
  const instanceNumber = !isOriginal && rawNum != null ? Number(rawNum) : null;

  return {
    id: String(p.id),
    userId: p.user_id ? String(p.user_id) : undefined,
    name: String(p.name || '旅人'),
    displayName: String(p.display_name || p.name || '旅人'),
    avatar: resolvePersonaAvatar({
      id: p.id ? String(p.id) : null,
      linkedId: p.linked_ai_persona_id ? String(p.linked_ai_persona_id) : null,
      name: p.name ? String(p.name) : null,
      category,
      avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
    }),
    avatarFrame:
      typeof rawFrame === 'string'
        ? rawFrame
        : rawFrame && typeof rawFrame === 'object'
        ? rawFrame.image || rawFrame.name || null
        : null,
    equipped:
      rawFrame
        ? {
            avatarFrame:
              typeof rawFrame === 'string'
                ? { name: rawFrame, image: rawFrame }
                : rawFrame,
          }
        : null,
    category,
    roleMode,
    aiOrigin,
    instanceNumber,
    sameNameNumber: instanceNumber,
    linkedAiPersonaId: p.linked_ai_persona_id ? String(p.linked_ai_persona_id) : null,
    speechStyleConfig:
      p.speech_style_config && typeof p.speech_style_config === 'object'
        ? (p.speech_style_config as SpeechStyleConfig)
        : undefined,
    isPublic: p.is_public !== false,
    isDefaultPinnedAi: String(p.id) === OFFICIAL_WEIMING_PERSONA_ID,
    signature: String(p.signature || p.description || ''),
    friendCode: p.friend_code || undefined,
    lastUsedAt: p.last_used_at || undefined,
    createdAt: p.created_at || undefined,
  };
}

export const friendApi = {
  getFriends: async (): Promise<ApiResponse<Friend[]>> => {
    const { userId, activePersonaId, myPersonaIds } = await getCurrentPersonaContext(false);
    if (!userId) return { success: true, data: [] };

    const seenFriendIds = new Set<string>();
    const list: Friend[] = [];

    if (myPersonaIds.length > 0) {
      const idList = myPersonaIds.join(',');
      const { data, error } = await supabase
        .from('friendships')
        .select(
          'id, persona_id, friend_persona_id, status, created_at, requester:personas!friendships_persona_id_fkey(*), recipient:personas!friendships_friend_persona_id_fkey(*)'
        )
        .eq('status', 'accepted')
        .or(`persona_id.in.(${idList}),friend_persona_id.in.(${idList})`)
        .order('created_at', { ascending: false });

      if (error) throw error;

      for (const row of (data || []) as any[]) {
        const isRequesterMine = myPersonaIds.includes(String(row.persona_id));
        const rawOther = isRequesterMine ? row.recipient : row.requester;
        const other = Array.isArray(rawOther) ? rawOther[0] : rawOther;
        if (!other || seenFriendIds.has(String(other.id))) continue;
        seenFriendIds.add(String(other.id));
        list.push({
          id: String(row.id),
          myPersonaId: isRequesterMine ? String(row.persona_id) : String(row.friend_persona_id),
          friend: mapFriendPersona(other as Record<string, any>),
          createdAt: String(row.created_at),
        });
      }
    }

    // 合并官方常驻 AI 伙伴「未明」与用户自创 AI 角色进入私聊/好友列表
    const { data: aiRows } = await supabase
      .from('personas')
      .select('*')
      .eq('status', 'approved')
      .eq('category', 'ai')
      .or(`id.eq.${OFFICIAL_WEIMING_PERSONA_ID},user_id.eq.${userId}`)
      .order('created_at', { ascending: true });

    const aiPinnedList: Friend[] = [];
    for (const row of (aiRows || []) as Record<string, any>[]) {
      const pid = String(row.id);
      if (seenFriendIds.has(pid)) continue;
      // 如果当前激活角色刚好就是这个 AI 角色卡本身，不展示自己和自己私聊
      if (activePersonaId && pid === String(activePersonaId)) continue;
      seenFriendIds.add(pid);
      aiPinnedList.push({
        id: `ai-contact-${pid}`,
        myPersonaId: activePersonaId || myPersonaIds[0] || undefined,
        friend: mapFriendPersona(row),
        createdAt: String(row.created_at || new Date().toISOString()),
      });
    }

    // 「未明」置顶在前，方便直接发起 AI 私聊
    aiPinnedList.sort((a, b) => {
      if (a.friend.id === OFFICIAL_WEIMING_PERSONA_ID) return -1;
      if (b.friend.id === OFFICIAL_WEIMING_PERSONA_ID) return 1;
      return 0;
    });

    return { success: true, data: [...aiPinnedList, ...list] };
  },

  getRequests: async (): Promise<ApiResponse<FriendRequest[]>> => {
    const { userId, myPersonaIds } = await getCurrentPersonaContext(false);
    if (!userId || myPersonaIds.length === 0) return { success: true, data: [] };

    const { data, error } = await supabase
      .from('friendships')
      .select(
        'id, persona_id, friend_persona_id, request_message, created_at, requester:personas!friendships_persona_id_fkey(*)'
      )
      .eq('status', 'pending')
      .in('friend_persona_id', myPersonaIds)
      .order('created_at', { ascending: false });

    if (error) throw error;
    const list: FriendRequest[] = (data || [])
      .filter((row: any) => row.requester)
      .map((row: any) => ({
        id: String(row.id),
        toPersonaId: row.friend_persona_id ? String(row.friend_persona_id) : undefined,
        fromPersona: mapFriendPersona(row.requester as Record<string, any>),
        message: String(row.request_message || '').trim() || '请求添加为角色好友',
        createdAt: String(row.created_at),
      }));

    return { success: true, data: list };
  },

  sendRequest: async (
    toPersonaId: string,
    message?: string,
    fromPersonaId?: string
  ): Promise<ApiResponse<null>> => {
    const { userId, activePersonaId, myPersonaIds } = await getCurrentPersonaContext(true);
    if (!userId) throw new Error('请先登录');

    const resolvedFromId =
      fromPersonaId && myPersonaIds.includes(fromPersonaId)
        ? fromPersonaId
        : activePersonaId;

    if (!resolvedFromId) {
      throw new Error('请先创建一个角色后再添加好友');
    }

    const { data: targetPersona } = await supabase
      .from('personas')
      .select('id, category, is_public, user_id')
      .eq('id', toPersonaId)
      .maybeSingle();

    const isAutoAcceptAi =
      targetPersona?.category === 'ai' &&
      (targetPersona.is_public !== false || String(targetPersona.user_id || '') === userId);

    if (resolvedFromId === toPersonaId || (!isAutoAcceptAi && myPersonaIds.includes(toPersonaId))) {
      throw new Error('不能添加自己的角色为好友');
    }

    const { data: existingRows, error: checkErr } = await supabase
      .from('friendships')
      .select('id, persona_id, friend_persona_id, status')
      .or(
        `and(persona_id.eq.${resolvedFromId},friend_persona_id.eq.${toPersonaId}),and(persona_id.eq.${toPersonaId},friend_persona_id.eq.${resolvedFromId})`
      );

    if (checkErr) throw checkErr;

    const existing = (existingRows || [])[0] as any;
    if (existing) {
      if (existing.status === 'accepted') {
        throw new Error('你们已经是好友了');
      }
      if (existing.status === 'pending') {
        if (String(existing.persona_id) === String(toPersonaId)) {
          throw new Error('对方已向你发送好友申请，请在申请列表中直接同意');
        }
        throw new Error('好友申请已发送，请等待对方确认');
      }
      if (existing.status === 'blocked') {
        throw new Error('当前无法向该角色发送好友申请');
      }
    }

    const { error } = await supabase.from('friendships').insert({
      user_id: userId,
      persona_id: resolvedFromId,
      friend_persona_id: toPersonaId,
      status: isAutoAcceptAi ? 'accepted' : 'pending',
      request_message: (message || '').trim(),
    });
    if (error) throw error;

    return {
      success: true,
      data: null,
      message: isAutoAcceptAi ? '已添加 AI 角色为好友，可立即发起私聊 ✨' : '好友申请已发送 ✨',
    };
  },

  handleRequest: async (
    requestId: string,
    action: 'accept' | 'reject'
  ): Promise<ApiResponse<null>> => {
    if (action === 'accept') {
      const { error } = await supabase
        .from('friendships')
        .update({ status: 'accepted', updated_at: new Date().toISOString() })
        .eq('id', requestId);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('friendships').delete().eq('id', requestId);
      if (error) throw error;
    }

    return {
      success: true,
      data: null,
      message: action === 'accept' ? '已同意好友申请 ✨' : '已忽略好友申请',
    };
  },

  deleteFriend: async (friendPersonaId: string): Promise<ApiResponse<null>> => {
    const { myPersonaIds } = await getCurrentPersonaContext(true);
    if (myPersonaIds.length === 0) return { success: true, data: null };

    const idList = myPersonaIds.join(',');
    const { error } = await supabase
      .from('friendships')
      .delete()
      .or(
        `and(persona_id.in.(${idList}),friend_persona_id.eq.${friendPersonaId}),and(friend_persona_id.in.(${idList}),persona_id.eq.${friendPersonaId})`
      );
    if (error) throw error;

    return {
      success: true,
      data: null,
      message: '已解除好友关系',
    };
  },

  searchPersonas: async (q: string): Promise<ApiResponse<SearchPersonaResult[]>> => {
    const queryText = q.trim();
    if (!queryText) return { success: true, data: [] };

    const { myPersonaIds } = await getCurrentPersonaContext(true);

    const { data: rows, error } = await supabase
      .from('personas')
      .select('*')
      .eq('status', 'approved')
      .or(
        `name.ilike.%${queryText}%,display_name.ilike.%${queryText}%,friend_code.ilike.%${queryText}%`
      )
      .order('created_at', { ascending: false })
      .limit(24);

    if (error) throw error;

    const friendSet = new Set<string>();
    const sentSet = new Set<string>();
    const receivedMap = new Map<string, string>();

    if (myPersonaIds.length > 0) {
      const idList = myPersonaIds.join(',');
      const { data: rels } = await supabase
        .from('friendships')
        .select('id, persona_id, friend_persona_id, status')
        .in('status', ['accepted', 'pending'])
        .or(`persona_id.in.(${idList}),friend_persona_id.in.(${idList})`);

      for (const rel of (rels || []) as any[]) {
        const reqId = String(rel.persona_id);
        const recId = String(rel.friend_persona_id);
        const isMineReq = myPersonaIds.includes(reqId);
        const otherId = isMineReq ? recId : reqId;

        if (rel.status === 'accepted') {
          friendSet.add(otherId);
        } else if (rel.status === 'pending') {
          if (isMineReq) {
            sentSet.add(otherId);
          } else {
            receivedMap.set(otherId, String(rel.id));
          }
        }
      }
    }

    const results: SearchPersonaResult[] = (rows || [])
      .filter((r: any) => !myPersonaIds.includes(String(r.id)) && r.is_public !== false)
      .map((r: any) => {
        const pid = String(r.id);
        const isFriend = friendSet.has(pid) || pid === OFFICIAL_WEIMING_PERSONA_ID;
        const pendingRequestId = receivedMap.get(pid);
        const requestStatus: 'sent' | 'received' | null = isFriend
          ? null
          : pendingRequestId
          ? 'received'
          : sentSet.has(pid)
          ? 'sent'
          : null;

        return {
          ...mapFriendPersona(r),
          isFriend,
          requestStatus,
          pendingRequestId,
        };
      });

    return { success: true, data: results };
  },

  getFriendFeed: async (limit = 30): Promise<ApiResponse<FeedPost[]>> => {
    const { userId } = await getCurrentPersonaContext(false);
    const friendRes = await friendApi.getFriends();
    const friendIds = friendRes.data.map((f) => f.friend.id);

    let builder = supabase
      .from('posts')
      .select(
        '*, personas(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped), post_likes(user_id)'
      )
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (friendIds.length > 0) {
      builder = builder.in('persona_id', friendIds);
    }

    const { data, error } = await builder;
    if (error) throw error;

    const posts: FeedPost[] = (data || []).map((row: any) => {
      const likes = Array.isArray(row.post_likes) ? row.post_likes : [];
      const persona = row.personas;
      const frame = persona?.equipped?.avatarFrame;
      const pCategory =
        persona?.category === 'ai' || persona?.category === 'original' || persona?.category === 'public'
          ? persona.category
          : persona?.role_mode === 'oc'
          ? 'original'
          : 'public';
      const pAiOrigin =
        pCategory === 'ai' ? (persona?.ai_origin === 'public' ? 'public' : 'original') : null;
      const isOrig = pCategory === 'original' || (pCategory === 'ai' && pAiOrigin === 'original');
      const rawNum = persona?.instance_number ?? persona?.same_name_number;
      const pNum = !isOrig && rawNum != null ? Number(rawNum) : null;

      return {
        _id: String(row.id),
        content: String(row.content || ''),
        images: Array.isArray(row.images) ? row.images : [],
        personaId: persona
          ? {
              _id: String(persona.id),
              name: String(persona.name || '旅人'),
              displayName: String(persona.display_name || persona.name || '旅人'),
              avatar: resolvePersonaAvatar({
                id: persona.id ? String(persona.id) : null,
                linkedId: persona.linked_ai_persona_id ? String(persona.linked_ai_persona_id) : null,
                name: persona.name ? String(persona.name) : null,
                category: pCategory,
                isAi: pCategory === 'ai',
                avatarUrl: persona.avatar_url ? String(persona.avatar_url) : null,
              }),
              avatarFrame:
                typeof frame === 'string'
                  ? frame
                  : frame && typeof frame === 'object'
                  ? frame.image || frame.name || null
                  : null,
              category: pCategory,
              roleMode: persona.role_mode === 'oc' ? 'oc' : 'normal',
              aiOrigin: pAiOrigin,
              instanceNumber: pNum,
              sameNameNumber: pNum,
              equipped: frame
                ? {
                    avatarFrame:
                      typeof frame === 'string'
                        ? { name: frame, image: frame }
                        : frame,
                  }
                : null,
            }
          : undefined,
        likeCount: Number(row.likes_count ?? likes.length ?? 0),
        commentCount: Number(row.comments_count ?? 0),
        isLiked: userId ? likes.some((l: any) => String(l.user_id) === userId) : false,
        createdAt: String(row.created_at),
      };
    });

    return { success: true, data: posts };
  },
};

export default friendApi;