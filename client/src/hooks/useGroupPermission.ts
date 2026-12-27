// client/src/hooks/useGroupPermission.ts
import { useState, useEffect, useCallback } from 'react';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { getFastAuthUser, isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAppData } from '../contexts/appDataContextShared';

export interface GroupMember {
  _id: string;
  userId?: string;
  personaId: {
    _id: string;
    name: string;
    displayName: string;
    avatar?: string;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number;
    globalNumber?: number;
  } | null;
  role: 'owner' | 'admin' | 'member';
  title: string;
  joinedAt: string;
}

export interface GroupPermission {
  isLoading: boolean;
  userRole: 'owner' | 'admin' | 'member' | null;
  isOwner: boolean;
  isAdmin: boolean;
  creatorName: string;
  members: GroupMember[];
  ownerInfo: GroupMember | null;
  currentPersonaId: string | null;
  refresh: () => Promise<void>;
}

export function useGroupPermission(roomId: string | undefined): GroupPermission {
  const { currentPersona, userInfo } = useAppData();
  const [isLoading, setIsLoading] = useState(true);
  const [userRole, setUserRole] = useState<'owner' | 'admin' | 'member' | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const activePersonaId = currentPersona?._id || null;
  const currentUserId = userInfo?._id;
  const [currentPersonaId, setCurrentPersonaId] = useState<string | null>(activePersonaId);

  const loadData = useCallback(async () => {
    if (!roomId || !isSupabaseConfigured) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const user = await getFastAuthUser();
      setCurrentPersonaId(activePersonaId);

      const { data: rows, error } = await supabase
        .from('room_members')
        .select(
          'id, user_id, persona_id, role, title, joined_at, status, personas(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number)'
        )
        .eq('room_id', roomId)
        .eq('status', 'active')
        .order('joined_at', { ascending: true });

      if (error) throw error;

      type RoomMemberPersonaRow = {
        id?: unknown;
        name?: unknown;
        display_name?: unknown;
        avatar_url?: string | null;
        category?: string | null;
        role_mode?: string | null;
        ai_origin?: string | null;
        instance_number?: number | string | null;
        same_name_number?: number | string | null;
      };
      type RoomMemberJoinRow = {
        id?: unknown;
        user_id?: unknown;
        role?: string | null;
        title?: unknown;
        joined_at?: unknown;
        personas?: RoomMemberPersonaRow | RoomMemberPersonaRow[] | null;
      };

      const mapped: GroupMember[] = ((rows || []) as unknown as RoomMemberJoinRow[]).map((row) => {
        const p = Array.isArray(row.personas) ? row.personas[0] || null : row.personas || null;
        const category: 'public' | 'original' | 'ai' =
          p?.category === 'ai' || p?.category === 'original' || p?.category === 'public'
            ? p.category
            : p?.role_mode === 'oc'
            ? 'original'
            : 'public';
        const aiOrigin: 'public' | 'original' | null =
          category === 'ai' ? (p?.ai_origin === 'public' ? 'public' : 'original') : null;
        const isOrig = category === 'original' || (category === 'ai' && aiOrigin === 'original');
        const instNum = isOrig ? null : (p?.instance_number ?? p?.same_name_number ?? 1);
        return {
          _id: String(row.id),
          userId: String(row.user_id),
          personaId: p
            ? {
                _id: String(p.id),
                name: String(p.name || '旅人'),
                displayName: String(p.display_name || p.name || '旅人'),
                avatar: p.avatar_url || DEFAULT_AVATAR_URL,
                category,
                roleMode: category === 'original' || p.role_mode === 'oc' ? 'oc' : 'normal',
                aiOrigin,
                instanceNumber: instNum != null ? Number(instNum) : null,
                sameNameNumber: instNum != null ? Number(instNum) : undefined,
              }
            : null,
          role: (row.role as GroupMember['role']) || 'member',
          title: String(row.title || ''),
          joinedAt: String(row.joined_at || new Date().toISOString()),
        };
      });

      setMembers(mapped);

      const uid = user?.id || currentUserId;
      const myRows = mapped.filter(
        (m) => (uid && m.userId === uid) || (!uid && activePersonaId && m.personaId?._id === activePersonaId)
      );
      const roleRank: Record<GroupMember['role'], number> = {
        owner: 3,
        admin: 2,
        member: 1,
      };
      myRows.sort((a, b) => (roleRank[b.role] || 0) - (roleRank[a.role] || 0));
      setUserRole(myRows[0]?.role || null);
    } catch (error) {
      console.error('加载群组权限失败:', error);
      setUserRole(null);
    } finally {
      setIsLoading(false);
    }
  }, [activePersonaId, roomId, currentUserId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadData();
      }
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const ownerInfo = members.find((m) => m.role === 'owner') || null;
  const creatorName =
    ownerInfo?.personaId?.displayName || ownerInfo?.personaId?.name || '群主';

  const refresh = useCallback(async () => {
    await loadData();
  }, [loadData]);

  return {
    isLoading,
    userRole,
    isOwner: userRole === 'owner',
    isAdmin: userRole === 'owner' || userRole === 'admin',
    creatorName,
    members,
    ownerInfo,
    currentPersonaId,
    refresh,
  };
}