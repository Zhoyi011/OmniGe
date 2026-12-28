// supabase/functions/auth-username/index.ts
// Supabase Edge Function：用户名登录（服务端反查邮箱并代为验证密码，绝不向前端暴露邮箱）与用户名查重
// 部署命令：supabase functions deploy auth-username --no-verify-jwt
// 也可通过 supabase/config.toml 中的 [functions.auth-username] verify_jwt = false 自动关闭网关 JWT 校验
// 说明：
//   - action: 'login' -> 校验用户名格式、频率限制、反查邮箱并调用 signInWithPassword；
//     仅当用户名不存在或密码确实不匹配时返回 HTTP 401 + code: 'INVALID_CREDENTIALS'；
//     网关/密钥/服务端异常返回 500/502 + 明确 code，绝不伪装成「账号或密码错误」。
//   - action: 'check-availability' -> 校验用户名格式与唯一性（忽略大小写），带 IP 限流。

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,20}$/;
const UNIFIED_LOGIN_ERROR = '账号或密码错误';

const LOGIN_IP_MAX_ATTEMPTS = 25;
const LOGIN_USER_MAX_ATTEMPTS = 10;
const LOGIN_WINDOW_SECONDS = 300;
const LOGIN_LOCK_SECONDS = 300;

const CHECK_IP_MAX_ATTEMPTS = 40;
const CHECK_WINDOW_SECONDS = 60;
const CHECK_LOCK_SECONDS = 60;

// 内存兜底限流（当数据库限流 RPC 尚未执行迁移时生效）
const memoryRateBuckets = new Map<string, { count: number; windowStart: number; lockedUntil: number }>();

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
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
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
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function isUsableApiKey(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 16) return false;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return false;
  return true;
}

/**
 * 与前端 client/src/lib/supabaseKey.ts 对齐：
 * 支持 JSON 字典（含嵌套 { key / apiKey }）、JSON 数组、纯字符串与逗号分隔格式，
 * 并拒绝返回原始 JSON 字符串以便安全回退到其他环境变量。
 */
function parsePublishableKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('{')) {
    try {
      const dict = JSON.parse(trimmed) as Record<string, unknown>;
      if (dict && typeof dict === 'object') {
        if (typeof dict.default === 'string' && isUsableApiKey(dict.default)) {
          return dict.default.trim();
        }
        for (const v of Object.values(dict)) {
          if (typeof v === 'string' && isUsableApiKey(v)) return v.trim();
          if (v && typeof v === 'object') {
            const nested = v as Record<string, unknown>;
            if (typeof nested.key === 'string' && isUsableApiKey(nested.key)) {
              return nested.key.trim();
            }
            if (typeof nested.apiKey === 'string' && isUsableApiKey(nested.apiKey)) {
              return nested.apiKey.trim();
            }
          }
        }
      }
      return '';
    } catch {
      return '';
    }
  }

  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as unknown[];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === 'string' && isUsableApiKey(item)) return item.trim();
        }
      }
      return '';
    } catch {
      return '';
    }
  }

  const candidate = trimmed
    .split(',')
    .map((s) => s.trim())
    .find((s) => isUsableApiKey(s));
  return candidate || '';
}

function resolveServerClientApiKey(): { key: string; source: string } {
  const fromPublishableMap = parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '');
  if (fromPublishableMap) return { key: fromPublishableMap, source: 'SUPABASE_PUBLISHABLE_KEYS' };

  const fromPublishable = parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '');
  if (fromPublishable) return { key: fromPublishable, source: 'SUPABASE_PUBLISHABLE_KEY' };

  const fromAnon = parsePublishableKey(Deno.env.get('SUPABASE_ANON_KEY') ?? '');
  if (fromAnon) return { key: fromAnon, source: 'SUPABASE_ANON_KEY' };

  return { key: '', source: 'missing' };
}

function isInvalidCredentialsAuthError(error: {
  message?: string;
  code?: string;
  status?: number;
}): boolean {
  const code = String(error.code || '').toLowerCase();
  const msg = String(error.message || '').toLowerCase();
  if (code === 'invalid_credentials') return true;
  if (msg.includes('invalid login credentials') || msg.includes('invalid_credentials')) return true;
  return false;
}

function isApiKeyOrConfigAuthError(error: {
  message?: string;
  code?: string;
  status?: number;
}): boolean {
  const msg = String(error.message || '').toLowerCase();
  return (
    msg.includes('invalid api key') ||
    msg.includes('no api key') ||
    msg.includes('apikey') ||
    msg.includes('invalid jwt') ||
    msg.includes('jwt expired') ||
    msg.includes('bad_jwt')
  );
}

function extractClientIp(req: Request): string {
  const cfIp = (req.headers.get('cf-connecting-ip') || '').trim();
  if (cfIp) return cfIp;
  const xff = (req.headers.get('x-forwarded-for') || '').trim();
  if (xff) return xff.split(',')[0].trim();
  const realIp = (req.headers.get('x-real-ip') || '').trim();
  if (realIp) return realIp;
  return 'unknown';
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function checkMemoryRateLimit(bucketKey: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const row = memoryRateBuckets.get(bucketKey);
  if (!row) return { allowed: true, retryAfter: 0 };
  if (row.lockedUntil > now) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((row.lockedUntil - now) / 1000)) };
  }
  return { allowed: true, retryAfter: 0 };
}

function bumpMemoryRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
  lockSeconds: number
): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const row = memoryRateBuckets.get(bucketKey);
  if (!row || row.windowStart + windowSeconds * 1000 <= now) {
    const next = { count: 1, windowStart: now, lockedUntil: 0 };
    if (1 >= maxAttempts) {
      next.lockedUntil = now + lockSeconds * 1000;
      memoryRateBuckets.set(bucketKey, next);
      return { allowed: false, retryAfter: lockSeconds };
    }
    memoryRateBuckets.set(bucketKey, next);
    return { allowed: true, retryAfter: 0 };
  }
  if (row.lockedUntil > now) {
    row.count += 1;
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((row.lockedUntil - now) / 1000)) };
  }
  row.count += 1;
  if (row.count >= maxAttempts) {
    row.lockedUntil = now + lockSeconds * 1000;
    return { allowed: false, retryAfter: lockSeconds };
  }
  return { allowed: true, retryAfter: 0 };
}

async function rateLimitCheck(
  adminClient: ReturnType<typeof createClient>,
  bucketKey: string
): Promise<{ allowed: boolean; retryAfter: number }> {
  try {
    const { data, error } = await adminClient.rpc('rpc_auth_rate_limit_check', {
      p_bucket_key: bucketKey,
    });
    if (!error && data && typeof data === 'object') {
      const rec = data as { allowed?: boolean; retry_after?: number };
      return { allowed: rec.allowed !== false, retryAfter: Number(rec.retry_after || 0) };
    }
  } catch {
    // fallback to memory limiter
  }
  return checkMemoryRateLimit(bucketKey);
}

async function rateLimitBump(
  adminClient: ReturnType<typeof createClient>,
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
  lockSeconds: number
): Promise<{ allowed: boolean; retryAfter: number }> {
  try {
    const { data, error } = await adminClient.rpc('rpc_auth_rate_limit_bump', {
      p_bucket_key: bucketKey,
      p_max_attempts: maxAttempts,
      p_window_seconds: windowSeconds,
      p_lock_seconds: lockSeconds,
    });
    if (!error && data && typeof data === 'object') {
      const rec = data as { allowed?: boolean; retry_after?: number };
      return { allowed: rec.allowed !== false, retryAfter: Number(rec.retry_after || 0) };
    }
  } catch {
    // fallback to memory limiter
  }
  return bumpMemoryRateLimit(bucketKey, maxAttempts, windowSeconds, lockSeconds);
}

async function rateLimitReset(
  adminClient: ReturnType<typeof createClient>,
  bucketKey: string
): Promise<void> {
  memoryRateBuckets.delete(bucketKey);
  try {
    await adminClient.rpc('rpc_auth_rate_limit_reset', { p_bucket_key: bucketKey });
  } catch {
    // ignore if migration pending
  }
}

function escapeLikePattern(raw: string): string {
  // username 允许 `_`，必须在 LIKE/ILIKE 查询中转义通配符以免匹配到他人账号
  return raw.replace(/[\\%_]/g, '\\$&');
}

async function resolveEmailByUsername(
  adminClient: ReturnType<typeof createClient>,
  normalizedUsername: string
): Promise<{ email: string | null; lookupError?: boolean }> {
  // 1. 优先走数据库 RPC（同时 JOIN public.profiles 与 auth.users，忽略大小写并去首尾空格）
  const rpcRes = await adminClient.rpc('rpc_resolve_login_email_by_username', {
    p_username: normalizedUsername,
  });
  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
    const row = rpcRes.data[0] as { email?: string };
    if (typeof row?.email === 'string' && row.email.trim()) {
      return { email: row.email.trim().toLowerCase() };
    }
  } else if (rpcRes.error) {
    console.warn('[auth-username] rpc_resolve_login_email_by_username failed, falling back:', {
      code: rpcRes.error.code,
      message: rpcRes.error.message,
    });
  }

  // 2. 兼容 RPC 尚未部署的过渡期：查 public.profiles（转义通配符并二次小写精确比对）
  const { data: candidates, error: profErr } = await adminClient
    .from('profiles')
    .select('id, username, email')
    .ilike('username', escapeLikePattern(normalizedUsername))
    .limit(5);

  if (profErr) {
    console.error('[auth-username] profiles lookup error:', {
      code: profErr.code,
      message: profErr.message,
    });
    return { email: null, lookupError: true };
  }
  if (!Array.isArray(candidates)) {
    return { email: null };
  }

  const exact = candidates.find(
    (c) => typeof c?.username === 'string' && c.username.trim().toLowerCase() === normalizedUsername
  );
  if (!exact?.id) {
    return { email: null };
  }

  // 优先读取 auth.users 的真实认证邮箱
  const { data: authData, error: authErr } = await adminClient.auth.admin.getUserById(String(exact.id));
  if (!authErr && authData?.user?.email) {
    return { email: authData.user.email.trim().toLowerCase() };
  }
  if (authErr) {
    console.warn('[auth-username] auth.admin.getUserById failed, checking profiles.email:', {
      status: authErr.status,
      message: authErr.message,
    });
  }

  // 兜底：若 profiles.email 存在，允许用于发起密码校验（仍需通过真实密码认证）
  if (typeof exact.email === 'string' && exact.email.trim().includes('@')) {
    return { email: exact.email.trim().toLowerCase() };
  }

  return { email: null, lookupError: Boolean(authErr) };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonRes(req, { success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  const { key: clientApiKey, source: clientApiKeySource } = resolveServerClientApiKey();

  if (!supabaseUrl || !serviceRoleKey || !clientApiKey) {
    console.error('[auth-username] missing server env:', {
      hasUrl: Boolean(supabaseUrl),
      hasServiceRoleKey: Boolean(serviceRoleKey),
      clientApiKeySource,
    });
    return jsonRes(
      req,
      { success: false, code: 'SERVER_CONFIG_ERROR', error: '登录服务环境配置缺失，请检查服务端密钥' },
      500
    );
  }

  let body: { action?: string; username?: string; password?: string };
  try {
    body = (await req.json()) as { action?: string; username?: string; password?: string };
  } catch {
    return jsonRes(req, { success: false, code: 'BAD_REQUEST', error: '请求参数格式不正确' }, 400);
  }

  const action = String(body?.action || '').trim();
  const rawUsername = typeof body?.username === 'string' ? body.username.trim() : '';
  const normalizedUsername = rawUsername.toLowerCase();

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ipHash = (await sha256Hex(extractClientIp(req))).slice(0, 24);

  if (action === 'check-availability') {
    const checkBucket = `check_ip:${ipHash}`;
    const checkLimit = await rateLimitBump(
      adminClient,
      checkBucket,
      CHECK_IP_MAX_ATTEMPTS,
      CHECK_WINDOW_SECONDS,
      CHECK_LOCK_SECONDS
    );
    if (!checkLimit.allowed) {
      return jsonRes(
        req,
        {
          success: false,
          code: 'RATE_LIMITED',
          valid: false,
          available: false,
          error: `请求过于频繁，请在 ${checkLimit.retryAfter} 秒后重试`,
        },
        429
      );
    }

    if (!USERNAME_REGEX.test(rawUsername)) {
      return jsonRes(req, {
        success: true,
        valid: false,
        available: false,
        error: '用户名仅允许 3-20 位英文字母、数字以及 . _ - 符号',
      });
    }

    let excludeUserId: string | null = null;
    const authHeader = req.headers.get('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const callerClient = createClient(supabaseUrl, clientApiKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: userData } = await callerClient.auth.getUser();
        if (userData?.user?.id) excludeUserId = userData.user.id;
      } catch {
        // ignore invalid/expired token when checking availability
      }
    }

    const rpcRes = await adminClient.rpc('rpc_check_username_available', {
      p_username: rawUsername,
      p_exclude_user_id: excludeUserId,
    });

    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
      const rec = rpcRes.data as { valid?: boolean; available?: boolean; error?: string };
      return jsonRes(req, {
        success: true,
        valid: Boolean(rec.valid),
        available: Boolean(rec.available),
        ...(rec.error ? { error: rec.error } : {}),
      });
    }

    const { data: rows, error: rowsErr } = await adminClient
      .from('profiles')
      .select('id, username')
      .ilike('username', escapeLikePattern(normalizedUsername))
      .limit(5);
    if (rowsErr) {
      console.error('[auth-username] check-availability profiles error:', {
        code: rowsErr.code,
        message: rowsErr.message,
      });
      return jsonRes(
        req,
        { success: false, code: 'SERVER_QUERY_ERROR', valid: true, available: false, error: '用户名查重暂不可用' },
        502
      );
    }

    const taken = Array.isArray(rows)
      ? rows.some(
          (r) =>
            typeof r?.username === 'string' &&
            r.username.trim().toLowerCase() === normalizedUsername &&
            (!excludeUserId || String(r.id) !== excludeUserId)
        )
      : false;

    return jsonRes(req, {
      success: true,
      valid: true,
      available: !taken,
      ...(taken ? { error: '该用户名已被占用，请更换其他用户名' } : {}),
    });
  }

  if (action === 'login') {
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!USERNAME_REGEX.test(rawUsername) || password.length < 6 || password.length > 256) {
      return jsonRes(
        req,
        { success: false, code: 'INVALID_CREDENTIALS', error: UNIFIED_LOGIN_ERROR },
        401
      );
    }

    const userHash = (await sha256Hex(normalizedUsername)).slice(0, 24);
    const ipBucket = `login_ip:${ipHash}`;
    const userBucket = `login_user:${userHash}`;

    const [ipStatus, userStatus] = await Promise.all([
      rateLimitCheck(adminClient, ipBucket),
      rateLimitCheck(adminClient, userBucket),
    ]);
    if (!ipStatus.allowed || !userStatus.allowed) {
      const retryAfter = Math.max(ipStatus.retryAfter, userStatus.retryAfter, 1);
      return jsonRes(
        req,
        {
          success: false,
          code: 'RATE_LIMITED',
          error: `尝试次数过多，请在 ${retryAfter} 秒后重试`,
        },
        429
      );
    }

    const resolved = await resolveEmailByUsername(adminClient, normalizedUsername);
    if (resolved.lookupError) {
      return jsonRes(
        req,
        { success: false, code: 'AUTH_LOOKUP_ERROR', error: '登录服务查询异常，请稍后重试或改用邮箱登录' },
        502
      );
    }
    if (!resolved.email) {
      console.info('[auth-username] login user not found:', { hasApikeyHeader: Boolean(req.headers.get('apikey')) });
      // 对不存在的用户名同样计入限流并返回统一的 401，防止账号枚举
      await Promise.all([
        rateLimitBump(adminClient, ipBucket, LOGIN_IP_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS, LOGIN_LOCK_SECONDS),
        rateLimitBump(adminClient, userBucket, LOGIN_USER_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS, LOGIN_LOCK_SECONDS),
      ]);
      return jsonRes(
        req,
        { success: false, code: 'INVALID_CREDENTIALS', error: UNIFIED_LOGIN_ERROR },
        401
      );
    }

    const authClient = createClient(supabaseUrl, clientApiKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await authClient.auth.signInWithPassword({
      email: resolved.email,
      password,
    });

    if (error) {
      if (isApiKeyOrConfigAuthError(error)) {
        console.error('[auth-username] signInWithPassword API key/config error:', {
          status: error.status,
          code: error.code,
          message: error.message,
          clientApiKeySource,
        });
        return jsonRes(
          req,
          { success: false, code: 'SERVER_CONFIG_ERROR', error: '登录服务密钥配置异常，请检查服务端环境变量' },
          500
        );
      }

      if (!isInvalidCredentialsAuthError(error) && (error.status ?? 0) >= 500) {
        console.error('[auth-username] signInWithPassword upstream error:', {
          status: error.status,
          code: error.code,
          message: error.message,
        });
        return jsonRes(
          req,
          { success: false, code: 'AUTH_UPSTREAM_ERROR', error: '认证服务暂时不可用，请稍后重试' },
          502
        );
      }

      // 区分「未验证邮箱」与「密码错误」：避免误判，若非凭证错误则透出明确日志
      const errCode = String(error.code || '').toLowerCase();
      const errMessage = String(error.message || '').toLowerCase();
      if (errCode === 'email_not_confirmed' || errMessage.includes('email not confirmed')) {
        console.info('[auth-username] login blocked: email not confirmed');
        return jsonRes(
          req,
          {
            success: false,
            code: 'EMAIL_NOT_CONFIRMED',
            error: '账号邮箱尚未完成验证，请通过邮箱验证码完成激活后再登录',
          },
          403
        );
      }

      console.info('[auth-username] login invalid credentials:', {
        status: error.status,
        code: error.code,
      });
      await Promise.all([
        rateLimitBump(adminClient, ipBucket, LOGIN_IP_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS, LOGIN_LOCK_SECONDS),
        rateLimitBump(adminClient, userBucket, LOGIN_USER_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS, LOGIN_LOCK_SECONDS),
      ]);
      return jsonRes(
        req,
        { success: false, code: 'INVALID_CREDENTIALS', error: UNIFIED_LOGIN_ERROR },
        401
      );
    }

    if (!data?.session?.access_token || !data?.session?.refresh_token) {
      console.error('[auth-username] signInWithPassword returned empty session');
      return jsonRes(
        req,
        { success: false, code: 'AUTH_UPSTREAM_ERROR', error: '登录会话创建失败，请稍后重试' },
        502
      );
    }

    // 登录成功后清理用户名失败计数
    await rateLimitReset(adminClient, userBucket);

    return jsonRes(req, {
      success: true,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
      user: data.user,
    });
  }

  return jsonRes(req, { success: false, code: 'BAD_REQUEST', error: 'Unsupported action' }, 400);
});
