// supabase/functions/voice-token/index.ts
// Supabase Edge Function：语音房鉴权与房间访问令牌签发骨架
// 部署命令：supabase functions deploy voice-token
// 密钥配置：supabase secrets set AGORA_APP_ID=xxx AGORA_APP_CERTIFICATE=xxx

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const roomId = typeof body?.roomId === 'string' ? body.roomId.trim() : '';
    if (!roomId) {
      return new Response(JSON.stringify({ error: 'roomId is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const appId = Deno.env.get('AGORA_APP_ID') ?? '';
    return new Response(
      JSON.stringify({
        success: true,
        roomId,
        userId: user.id,
        appId,
        // 在接入正式 RTC Token Builder 后于服务端签发短期 Token
        token: null,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
