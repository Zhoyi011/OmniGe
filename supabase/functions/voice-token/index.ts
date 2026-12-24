// supabase/functions/voice-token/index.ts
// Supabase Edge Function：语音房鉴权与 Agora RTC Token 签发
// 部署命令：supabase functions deploy voice-token
// 密钥配置：supabase secrets set AGORA_APP_ID=xxx AGORA_APP_CERTIFICATE=xxx

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { RtcRole, RtcTokenBuilder } from 'npm:agora-token@2.0.5';

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://omnige.ai.studio',
  'https://moxiangge.ai.studio',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'tauri://localhost',
]);

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  const allowlistRaw = (Deno.env.get('ALLOWED_ORIGINS') ?? '').trim();
  if (allowlistRaw) {
    const allowed = allowlistRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return allowed.includes(origin);
  }
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      (hostname === 'omnige.ai.studio' ||
        hostname.endsWith('.omnige.ai.studio') ||
        hostname === 'moxiangge.ai.studio' ||
        hostname.endsWith('.run.app'))
    ) {
      return true;
    }
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonRes(req: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...buildCorsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonRes(req, { error: 'Missing Authorization header' }, 401);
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

    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const supabaseClientKey =
      parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '') ||
      (Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim() ||
      (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();

    if (!supabaseUrl || !supabaseClientKey) {
      return jsonRes(req, { error: 'Server Supabase configuration missing' }, 500);
    }

    const supabaseClient = createClient(
      supabaseUrl,
      supabaseClientKey,
      { global: { headers: { Authorization: authHeader } } }
    );

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return jsonRes(req, { error: 'Unauthorized' }, 401);
    }

    // 服务端维护模式校验：防止维护开启后绕过前端继续获取语音令牌
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const readClient = serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : supabaseClient;

    const { data: maintSetting } = await readClient
      .from('system_settings')
      .select('value')
      .eq('key', 'maintenance')
      .maybeSingle();

    const maintVal =
      maintSetting?.value && typeof maintSetting.value === 'object'
        ? (maintSetting.value as Record<string, unknown>)
        : null;

    if (maintVal?.enabled === true) {
      const allowAdmin =
        typeof maintVal.allow_admin_during_maintenance === 'boolean'
          ? maintVal.allow_admin_during_maintenance
          : typeof maintVal.exemptAdmin === 'boolean'
            ? maintVal.exemptAdmin
            : true;

      const { data: profile } = await readClient
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();

      const role = typeof profile?.role === 'string' ? profile.role.trim().toLowerCase() : 'user';
      const isPrivileged = role === 'owner' || role === 'super_admin' || role === 'superadmin';
      const isExemptAdmin = allowAdmin && role === 'admin';

      if (!isPrivileged && !isExemptAdmin) {
        return jsonRes(
          req,
          { code: 'MAINTENANCE_ACTIVE', error: '系统维护中，语音房已暂停接入' },
          503
        );
      }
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
        return jsonRes(req, { error: '语音房不存在' }, 404);
      }
      if (room.is_active === false) {
        return jsonRes(req, { error: '语音房已关闭' }, 410);
      }
    }

    const appId = (Deno.env.get('AGORA_APP_ID') ?? '').trim();
    const appCertificate = (Deno.env.get('AGORA_APP_CERTIFICATE') ?? '').trim();

    if (!appId) {
      return jsonRes(req, {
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
      return jsonRes(req, {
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

    return jsonRes(req, {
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
    return jsonRes(req, { error: message }, 500);
  }
});
