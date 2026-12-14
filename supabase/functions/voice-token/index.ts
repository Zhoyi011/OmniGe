// supabase/functions/voice-token/index.ts
// Supabase Edge Function：语音房鉴权与 Agora RTC Token 签发
// 部署命令：supabase functions deploy voice-token
// 密钥配置：supabase secrets set AGORA_APP_ID=xxx AGORA_APP_CERTIFICATE=xxx

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { RtcRole, RtcTokenBuilder } from 'npm:agora-token@2.0.5';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonRes(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonRes({ error: 'Missing Authorization header' }, 401);
    }

    const parsePublishableKey = (raw: string): string => {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('{')) {
        try {
          const dict = JSON.parse(trimmed) as Record<string, unknown>;
          if (typeof dict.default === 'string' && dict.default.trim()) return dict.default.trim();
          for (const v of Object.values(dict)) {
            if (typeof v === 'string' && v.trim()) return v.trim();
          }
        } catch {
          // ignore malformed json
        }
      }
      return trimmed.split(',').map((s) => s.trim()).find(Boolean) || '';
    };

    const supabaseClientKey =
      parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '') ||
      (Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim() ||
      (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      supabaseClientKey,
      { global: { headers: { Authorization: authHeader } } }
    );

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return jsonRes({ error: 'Unauthorized' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const roomId = typeof body?.roomId === 'string' ? body.roomId.trim() : '';
    const numericUid =
      typeof body?.uid === 'number' && Number.isFinite(body.uid) && body.uid > 0
        ? Math.floor(body.uid)
        : 0;

    if (roomId) {
      const { data: room, error: roomError } = await supabaseClient
        .from('voice_rooms')
        .select('id, is_active')
        .eq('id', roomId)
        .single();

      if (roomError || !room) {
        return jsonRes({ error: '语音房不存在' }, 404);
      }
      if (room.is_active === false) {
        return jsonRes({ error: '语音房已关闭' }, 410);
      }
    }

    const appId = (Deno.env.get('AGORA_APP_ID') ?? '').trim();
    const appCertificate = (Deno.env.get('AGORA_APP_CERTIFICATE') ?? '').trim();

    if (!appId) {
      return jsonRes({
        success: false,
        configured: false,
        roomId,
        userId: user.id,
        appId: '',
        token: null,
        tokenMode: 'unconfigured',
        message: '尚未配置声网 AGORA_APP_ID 环境变量',
      });
    }

    // 仅配置 AppID（测试项目未开启 App Certificate）时允许无证书连接
    if (!appCertificate) {
      return jsonRes({
        success: true,
        configured: true,
        roomId,
        userId: user.id,
        appId,
        token: null,
        tokenMode: 'app_id_only',
      });
    }

    const expireSeconds = 7200;
    const channelName = roomId || `omnige-lobby-${user.id}`;
    // 使用 PUBLISHER 权限签发，使同一连接在 audience/host 角色切换上麦时无需重新断开重连
    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      channelName,
      numericUid,
      RtcRole.PUBLISHER,
      expireSeconds,
      expireSeconds
    );

    return jsonRes({
      success: true,
      configured: true,
      roomId,
      userId: user.id,
      appId,
      token,
      tokenMode: 'certificate',
      expiresIn: expireSeconds,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return jsonRes({ error: message }, 500);
  }
});
