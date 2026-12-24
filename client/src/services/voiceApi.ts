// client/src/services/voiceApi.ts
// 语音房 API（Supabase + Edge Function voice-token，零 any）

import {
  getFastAuthUser,
  getSupabaseKeepaliveCredentials,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import { mapDbVoiceRoom } from './mappers';

export interface VoiceRoomStatePreview {
  watchParty?: {
    enabled?: boolean;
    videoId?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface VoiceRoom {
  _id: string;
  name: string;
  description: string;
  category: 'chat' | 'music' | 'game' | 'study' | 'rp';
  creatorId: string;
  creatorPersonaId?: string;
  creatorName: string;
  creatorAvatar: string;
  creatorAvatarFrame?: string;
  isPublic: boolean;
  isActive: boolean;
  memberCount: number;
  state?: VoiceRoomStatePreview;
  createdAt: string;
}

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 服务未配置，请检查环境变量');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('请先登录后再继续操作');
  }
  return user;
}

export const voiceApi = {
  getRooms: async (): Promise<VoiceRoom[]> => {
    await requireAuthUser();
    const { data, error } = await supabase
      .from('voice_rooms')
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .eq('is_active', true)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => mapDbVoiceRoom(row as Record<string, unknown>));
  },

  createRoom: async (data: {
    name: string;
    description?: string;
    category?: string;
    isPublic?: boolean;
    personaId?: string;
    watchControlMode?: 'host_only' | 'host_and_admin' | 'host_admin_speaker';
  }): Promise<VoiceRoom> => {
    const user = await requireAuthUser();
    let creatorPersonaId = data.personaId || null;
    if (!creatorPersonaId) {
      // 动态导入避免与 ./api 形成模块初始化循环依赖
      const { roomApi } = await import('./api');
      const { activePersona } = await roomApi
        .getActivePersona()
        .catch(() => ({ activePersona: null }));
      creatorPersonaId = activePersona?.personaId?._id || null;
    }

    const { data: row, error } = await supabase
      .from('voice_rooms')
      .insert({
        name: data.name.trim(),
        description: (data.description || '').trim(),
        category: data.category || 'chat',
        creator_user_id: user.id,
        creator_persona_id: creatorPersonaId,
        is_public: data.isPublic ?? true,
        is_active: true,
      })
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .single();
    if (error) throw error;

    const mapped = mapDbVoiceRoom(row as Record<string, unknown>);
    try {
      await supabase.rpc('rpc_voice_room_action', {
        p_room_id: mapped._id,
        p_action: 'init_state',
        p_payload: {},
      });
    } catch {
      // ignore optional init_state failure
    }

    if (data.watchControlMode && data.watchControlMode !== 'host_only') {
      try {
        await supabase.rpc('rpc_voice_room_action', {
          p_room_id: mapped._id,
          p_action: 'set_watch_control_mode',
          p_payload: { controlMode: data.watchControlMode },
        });
      } catch {
        // ignore optional watch_control_mode failure
      }
    }

    return mapped;
  },

  getRoomDetails: async (roomId: string): Promise<VoiceRoom> => {
    await requireAuthUser();
    const { data, error } = await supabase
      .from('voice_rooms')
      .select('*, personas:creator_persona_id(id, name, display_name, avatar_url, equipped)')
      .eq('id', roomId)
      .single();
    if (error) throw error;
    return mapDbVoiceRoom(data as Record<string, unknown>);
  },

  closeRoom: async (roomId: string) => {
    const user = await requireAuthUser();
    const { error } = await supabase.rpc('rpc_voice_room_action', {
      p_room_id: roomId,
      p_action: 'close_room',
      p_payload: {},
    });
    if (error) {
      const msg = String(error.message || '');
      const alreadyGone =
        msg.includes('不存在') || msg.includes('已关闭') || error.code === 'PGRST116';
      if (!alreadyGone) {
        throw error;
      }
    }
    // 兼容未执行新 SQL 迁移的旧库：额外按 creator_user_id 兜底直接删除该房间记录（如已由 RPC 删除则 0 行命中，幂等安全）
    await supabase
      .from('voice_rooms')
      .delete()
      .eq('id', roomId)
      .eq('creator_user_id', user.id)
      .then(() => undefined, () => undefined);
    return { message: '语音房已销毁' };
  },

  closeRoomKeepalive: (roomId: string, creatorUserId?: string) => {
    if (!roomId || typeof fetch !== 'function') return;
    const creds = getSupabaseKeepaliveCredentials();
    if (!creds.configured || !creds.accessToken) return;

    const headers: Record<string, string> = {
      apikey: creds.key,
      Authorization: `Bearer ${creds.accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    };

    const baseUrl = creds.url.trim().replace(/\/+$/, '');
    try {
      void fetch(`${baseUrl}/rest/v1/rpc/rpc_voice_room_action`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_room_id: roomId,
          p_action: 'close_room',
          p_payload: {},
        }),
        keepalive: true,
      }).catch(() => {});

      const creatorFilter = creatorUserId
        ? `&creator_user_id=eq.${encodeURIComponent(creatorUserId)}`
        : '';
      void fetch(
        `${baseUrl}/rest/v1/voice_rooms?id=eq.${encodeURIComponent(roomId)}${creatorFilter}`,
        {
          method: 'DELETE',
          headers,
          keepalive: true,
        }
      ).catch(() => {});
    } catch {
      // ignore unload fetch failures
    }
  },

  getConfig: async (roomId?: string, uid?: number) => {
    await requireAuthUser();
    const { data, error } = await supabase.functions.invoke('voice-token', {
      body: { roomId, uid },
    });
    if (error) {
      return {
        configured: false,
        appId: '',
        token: null as string | null,
        tokenMode: 'error',
        message: error.message || '获取语音配置失败',
      };
    }
    return {
      configured: Boolean(data?.configured && data?.appId),
      appId: String(data?.appId || ''),
      token: (data?.token as string | null) ?? null,
      tokenMode: String(data?.tokenMode || 'unconfigured'),
      message: typeof data?.message === 'string' ? data.message : undefined,
    };
  },
};
