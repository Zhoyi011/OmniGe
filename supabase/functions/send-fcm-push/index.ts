// supabase/functions/send-fcm-push/index.ts
// Supabase Edge Function：使用 FCM HTTP v1 API 向目标用户的 Android 设备发送系统推送
// 部署命令：supabase functions deploy send-fcm-push（配合 supabase/config.toml verify_jwt = false，函数内部自行校验 JWT / service_role）
// 必需 Secrets：
//   FIREBASE_SERVICE_ACCOUNT_JSON（完整 Firebase Admin 服务账号 JSON）
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY（Supabase 平台自动注入）

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface PushPayloadRequest {
  targetUserIds?: string[];
  targetUserId?: string;
  title?: string;
  body?: string;
  senderName?: string;
  sender_name?: string;
  data?: Record<string, unknown>;
  roomId?: string;
  voiceRoomId?: string;
  musicPavilionRoomId?: string;
  senderPersonaId?: string;
  targetPersonaId?: string;
  messageId?: string;
  tag?: string;
  url?: string;
  type?: string;
  openMailbox?: boolean;
}

interface CachedAccessToken {
  accessToken: string;
  expiresAtMs: number;
  projectId: string;
}

let cachedOAuth: CachedAccessToken | null = null;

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
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  // 关键兼容：防止环境变量中的字面量 "\\n" 转义导致 RSA 私钥导入失败
  const normalized = pem.replace(/\\n/g, '\n');
  const stripped = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(stripped);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function parseServiceAccount(): ServiceAccount {
  const raw = (Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON') ?? '').trim();
  if (!raw) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON secret is not configured');
  }
  const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email, or private_key');
  }
  return {
    project_id: parsed.project_id.trim(),
    client_email: parsed.client_email.trim(),
    private_key: parsed.private_key.replace(/\\n/g, '\n'),
    token_uri: (parsed.token_uri || 'https://oauth2.googleapis.com/token').trim(),
  };
}

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const nowMs = Date.now();
  if (
    cachedOAuth &&
    cachedOAuth.projectId === sa.project_id &&
    nowMs < cachedOAuth.expiresAtMs - 5 * 60_000
  ) {
    return cachedOAuth.accessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsignedJwt = `${header}.${claimSet}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenResp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text().catch(() => '');
    throw new Error(`OAuth2 token exchange failed (${tokenResp.status}): ${errText.slice(0, 200)}`);
  }

  const tokenJson = (await tokenResp.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    throw new Error('OAuth2 token response missing access_token');
  }

  const expiresInSec =
    typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
      ? tokenJson.expires_in
      : 3600;

  cachedOAuth = {
    accessToken: tokenJson.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000,
    projectId: sa.project_id,
  };
  return tokenJson.access_token;
}

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function sanitizeInternalUrl(raw: unknown, fallback = '/chat'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  if (hasControlChars(trimmed)) return fallback;
  return trimmed.slice(0, 300);
}

interface ParsedFcmError {
  httpStatus: number;
  status: string;
  errorCodes: string[];
  message: string;
  primaryCode: string;
  isInvalidToken: boolean;
}

interface FcmErrorSummary {
  totalFailed: number;
  countsByCode: Record<string, number>;
  sample: string;
}

function redactFcmDiagnosticText(raw: string, tokenToMask?: string): string {
  let out = raw || '';
  if (tokenToMask && tokenToMask.length >= 8) {
    out = out.split(tokenToMask).join('[REDACTED_TOKEN]');
  }
  out = out
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, '[REDACTED_KEY]')
    .replace(/[A-Za-z0-9_-]{20,}:[A-Za-z0-9_-]{40,}/g, '[REDACTED_TOKEN]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/\s+/g, ' ')
    .trim();
  return out.slice(0, 240);
}

function isInvalidTokenError(
  httpStatus: number,
  statusStr: string,
  errorCodes: string[],
  message: string,
  redactedRaw: string
): boolean {
  if (httpStatus !== 400 && httpStatus !== 404) return false;
  const lowerMsg = message.toLowerCase();
  const lowerRaw = redactedRaw.toLowerCase();
  const explicitTokenMessage =
    lowerMsg.includes('not registered') ||
    lowerMsg.includes('requested entity was not found') ||
    lowerMsg.includes('invalid registration token') ||
    lowerMsg.includes('registration token is not a valid fcm') ||
    lowerRaw.includes('unregistered');

  // 仅在 HTTP 400/404 且明确属于无效/未注册 Token 时删除，禁止对泛化 INVALID_ARGUMENT 误删
  return (
    errorCodes.includes('UNREGISTERED') ||
    statusStr === 'UNREGISTERED' ||
    statusStr === 'NOT_FOUND' ||
    explicitTokenMessage
  );
}

function parseFcmErrorDetail(
  httpStatus: number,
  bodyText: string,
  tokenToMask?: string
): ParsedFcmError {
  let statusStr = '';
  let message = '';
  const errorCodes: string[] = [];

  try {
    const parsed = JSON.parse(bodyText) as {
      error?: {
        status?: string;
        message?: string;
        details?: Array<{ errorCode?: string; '@type'?: string }>;
      };
    };
    statusStr = String(parsed?.error?.status || '').trim().toUpperCase();
    message = redactFcmDiagnosticText(String(parsed?.error?.message || ''), tokenToMask);
    const details = Array.isArray(parsed?.error?.details) ? parsed.error.details : [];
    for (const d of details) {
      const code = typeof d?.errorCode === 'string' ? d.errorCode.trim().toUpperCase() : '';
      if (code && !errorCodes.includes(code)) {
        errorCodes.push(code);
      }
    }
  } catch {
    message = redactFcmDiagnosticText(bodyText, tokenToMask);
  }

  const redactedRaw = redactFcmDiagnosticText(bodyText, tokenToMask);
  const isInvalidToken = isInvalidTokenError(httpStatus, statusStr, errorCodes, message, redactedRaw);

  const primaryCode =
    errorCodes[0] ||
    statusStr ||
    (httpStatus > 0 ? `HTTP_${httpStatus}` : 'NETWORK_ERROR');

  return {
    httpStatus,
    status: statusStr || `HTTP_${httpStatus}`,
    errorCodes,
    message: message || `FCM request failed with status ${httpStatus}`,
    primaryCode,
    isInvalidToken,
  };
}

function summarizeFcmErrors(failures: ParsedFcmError[]): FcmErrorSummary {
  const countsByCode: Record<string, number> = {};
  let sample = '';
  for (const item of failures) {
    const code = item.primaryCode || 'UNKNOWN';
    countsByCode[code] = (countsByCode[code] || 0) + 1;
    if (!sample) {
      sample = `HTTP ${item.httpStatus} [${code}] ${item.message}`.slice(0, 220);
    }
  }
  return {
    totalFailed: failures.length,
    countsByCode,
    sample,
  };
}

function sanitizeText(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  return lower === 'null' || lower === 'undefined' ? fallback : trimmed;
}

function toStringDataMap(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string') {
      out[k] = v.slice(0, 512);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = String(v);
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonRes(req, { error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const publishableKey =
      (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim() ||
      (Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonRes(req, { error: 'Server Supabase configuration missing' }, 500);
    }

    const authHeader = (req.headers.get('Authorization') ?? '').trim();
    if (!authHeader.startsWith('Bearer ')) {
      return jsonRes(req, { error: 'Missing Authorization Bearer header' }, 401);
    }
    const bearerToken = authHeader.slice(7).trim();
    if (!bearerToken) {
      return jsonRes(req, { error: 'Empty bearer token' }, 401);
    }

    const isServiceCaller = timingSafeEqualStr(bearerToken, serviceRoleKey);
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let callerUserId: string | null = null;
    if (!isServiceCaller) {
      if (!publishableKey) {
        return jsonRes(req, { error: 'Server auth verification unavailable' }, 500);
      }
      const userClient = createClient(supabaseUrl, publishableKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const {
        data: { user },
        error: authError,
      } = await userClient.auth.getUser();
      if (authError || !user) {
        return jsonRes(req, { error: 'Unauthorized' }, 401);
      }
      callerUserId = user.id;
    }

    const body = (await req.json().catch(() => null)) as PushPayloadRequest | null;
    if (!body || typeof body !== 'object') {
      return jsonRes(req, { error: 'Invalid JSON body' }, 400);
    }

    const rawTargets = Array.isArray(body.targetUserIds)
      ? body.targetUserIds
      : body.targetUserId
        ? [body.targetUserId]
        : [];
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const targetUserIds = Array.from(
      new Set(
        rawTargets
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => uuidRegex.test(id))
      )
    );

    if (targetUserIds.length === 0) {
      return jsonRes(req, { error: 'targetUserIds must contain at least one valid UUID' }, 400);
    }

    const maxTargets = isServiceCaller ? 200 : 20;
    if (targetUserIds.length > maxTargets) {
      return jsonRes(req, { error: `Too many targets (max ${maxTargets})` }, 400);
    }

    const extraData =
      body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
    const title = sanitizeText(body.title, '万物阁新消息').slice(0, 120) || '万物阁新消息';
    let messageBody = sanitizeText(body.body, '点击查看详情').slice(0, 400) || '点击查看详情';
    const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
    const voiceRoomId = typeof body.voiceRoomId === 'string' ? body.voiceRoomId.trim() : '';
    const musicPavilionRoomId =
      typeof body.musicPavilionRoomId === 'string' ? body.musicPavilionRoomId.trim() : '';
    const senderPersonaId = typeof body.senderPersonaId === 'string' ? body.senderPersonaId.trim() : '';
    const targetPersonaId = typeof body.targetPersonaId === 'string' ? body.targetPersonaId.trim() : '';
    const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : '';
    const msgTypeRaw = typeof body.type === 'string' ? body.type.trim().slice(0, 40) : 'chat';
    const msgType = msgTypeRaw.toLowerCase() || 'chat';
    const isMailboxDefaultType =
      msgType === 'friend_request' ||
      msgType === 'friend_accepted' ||
      msgType === 'persona_review' ||
      msgType === 'persona_approved' ||
      msgType === 'persona_rejected' ||
      msgType === 'persona_appeal' ||
      msgType === 'system' ||
      msgType === 'moderation_warning' ||
      msgType === 'room_join_rejected';
    const openMailbox = Boolean(body.openMailbox) || isMailboxDefaultType;
    const defaultUrl = musicPavilionRoomId
      ? `/music-pavilion/${encodeURIComponent(musicPavilionRoomId)}`
      : voiceRoomId
        ? `/voice-room/${encodeURIComponent(voiceRoomId)}`
        : msgType === 'room_join_request' && roomId
          ? `/room/${encodeURIComponent(roomId)}/pending`
          : msgType === 'room_join_approved' && roomId
            ? `/chat/${encodeURIComponent(roomId)}`
            : senderPersonaId && (msgType === 'dm' || msgType === 'private')
              ? `/private-chat/${encodeURIComponent(senderPersonaId)}`
              : roomId && !isMailboxDefaultType
                ? `/chat/${encodeURIComponent(roomId)}`
                : openMailbox
                  ? '/chat?mailbox=1'
                  : '/chat';
    const safeUrl = sanitizeInternalUrl(body.url, defaultUrl);
    const tag =
      (typeof body.tag === 'string' ? body.tag.trim().slice(0, 120) : '') ||
      (msgType === 'room_join_request' && roomId
        ? `room-join-${roomId}`
        : msgType === 'room_join_approved' || msgType === 'room_join_rejected'
          ? `room-join-result-${roomId || messageId || 'notice'}`
          : msgType === 'friend_request' || msgType === 'friend_accepted'
            ? `friend-${senderPersonaId || messageId || 'notice'}`
            : msgType === 'persona_review' ||
                msgType === 'persona_approved' ||
                msgType === 'persona_rejected' ||
                msgType === 'persona_appeal'
              ? `persona-review-${targetPersonaId || messageId || 'notice'}`
              : msgType === 'system' || msgType === 'moderation_warning'
                ? `system-${messageId || 'notice'}`
                : roomId
                  ? `room-${roomId}`
                  : senderPersonaId
                    ? `dm-${senderPersonaId}`
                    : 'omnige-push');

    let resolvedSenderName =
      sanitizeText(body.senderName) ||
      sanitizeText(body.sender_name) ||
      sanitizeText(extraData.senderName) ||
      sanitizeText(extraData.sender_name);

    // 对普通已登录用户调用方做严格授权边界校验：防止向无关用户越权推送
    let authorizedTargetUserIds = targetUserIds;
    if (!isServiceCaller && callerUserId) {
      const isSelfOnly = targetUserIds.length === 1 && targetUserIds[0] === callerUserId;
      if (!isSelfOnly) {
        const allowedSet = new Set<string>();
        const externalTargetIds = targetUserIds.filter((id) => id !== callerUserId);
        if (targetUserIds.includes(callerUserId)) {
          allowedSet.add(callerUserId);
        }

        const isJoinRequestType = msgType === 'room_join_request';
        const isJoinDecisionType =
          msgType === 'room_join_approved' || msgType === 'room_join_rejected';
        const isFriendEventType =
          msgType === 'friend_request' || msgType === 'friend_accepted';
        const isAdminNoticeType =
          msgType === 'persona_review' ||
          msgType === 'persona_approved' ||
          msgType === 'persona_rejected' ||
          msgType === 'persona_appeal' ||
          msgType === 'system' ||
          msgType === 'moderation_warning';

        let cachedIsAppAdmin: boolean | null = null;
        const checkIsAppAdmin = async (): Promise<boolean> => {
          if (cachedIsAppAdmin !== null) return cachedIsAppAdmin;
          const { data: callerProf } = await adminClient
            .from('profiles')
            .select('role')
            .eq('id', callerUserId)
            .maybeSingle();
          const role = String(callerProf?.role || '').trim().toLowerCase();
          cachedIsAppAdmin = role === 'owner' || role === 'super_admin' || role === 'admin';
          return cachedIsAppAdmin;
        };

        // 0) 管理员/系统通知/角色审核与申诉通知：仅 owner / super_admin / admin 可跨用户推送
        if (isAdminNoticeType && externalTargetIds.length > 0) {
          if (await checkIsAppAdmin()) {
            for (const tid of externalTargetIds) {
              allowedSet.add(tid);
            }
          }
        }

        // 1) 群聊消息推送：调用者必须在群内且状态为 active，且仅允许推送给同群 active 目标用户
        if (
          !isJoinRequestType &&
          !isJoinDecisionType &&
          roomId &&
          uuidRegex.test(roomId) &&
          externalTargetIds.length > 0
        ) {
          const { data: callerMembership } = await adminClient
            .from('room_members')
            .select('user_id')
            .eq('room_id', roomId)
            .eq('user_id', callerUserId)
            .eq('status', 'active')
            .limit(1)
            .maybeSingle();

          if (callerMembership) {
            const { data: targetMemberships } = await adminClient
              .from('room_members')
              .select('user_id')
              .eq('room_id', roomId)
              .eq('status', 'active')
              .in('user_id', externalTargetIds);

            for (const row of targetMemberships || []) {
              if (row?.user_id) allowedSet.add(String(row.user_id));
            }
          }
        }

        // 1b) 入群申请通知（人类角色入群 / 成员申请邀请 AI 入群）：仅允许申请人推给群主与管理员
        if (isJoinRequestType && roomId && uuidRegex.test(roomId) && externalTargetIds.length > 0) {
          const [{ data: pendingMember }, { data: pendingAiMember }, { data: roomRow }] =
            await Promise.all([
              adminClient
                .from('room_members')
                .select('id')
                .eq('room_id', roomId)
                .eq('user_id', callerUserId)
                .eq('status', 'pending')
                .limit(1)
                .maybeSingle(),
              adminClient
                .from('room_ai_members')
                .select('id')
                .eq('room_id', roomId)
                .eq('added_by_user_id', callerUserId)
                .eq('status', 'pending')
                .limit(1)
                .maybeSingle(),
              adminClient
                .from('rooms')
                .select('creator_user_id')
                .eq('id', roomId)
                .maybeSingle(),
            ]);

          if (pendingMember || pendingAiMember) {
            const managerIds = new Set<string>();
            if (roomRow?.creator_user_id) {
              managerIds.add(String(roomRow.creator_user_id));
            }
            const { data: managerRows } = await adminClient
              .from('room_members')
              .select('user_id')
              .eq('room_id', roomId)
              .eq('status', 'active')
              .in('role', ['owner', 'admin']);
            for (const row of managerRows || []) {
              if (row?.user_id) managerIds.add(String(row.user_id));
            }
            for (const tid of externalTargetIds) {
              if (managerIds.has(tid)) allowedSet.add(tid);
            }
          }
        }

        // 1c) 入群审批结果通知：仅允许群主/管理员/应用管理员通知申请人
        if (isJoinDecisionType && roomId && uuidRegex.test(roomId) && externalTargetIds.length > 0) {
          const [{ data: roomRow }, { data: callerMgrRow }] = await Promise.all([
            adminClient.from('rooms').select('creator_user_id').eq('id', roomId).maybeSingle(),
            adminClient
              .from('room_members')
              .select('id')
              .eq('room_id', roomId)
              .eq('user_id', callerUserId)
              .eq('status', 'active')
              .in('role', ['owner', 'admin'])
              .limit(1)
              .maybeSingle(),
          ]);

          const isRoomManager =
            (roomRow?.creator_user_id && String(roomRow.creator_user_id) === callerUserId) ||
            Boolean(callerMgrRow) ||
            (await checkIsAppAdmin());

          if (isRoomManager) {
            if (msgType === 'room_join_approved') {
              const [{ data: activeTargets }, { data: activeAiAdders }] = await Promise.all([
                adminClient
                  .from('room_members')
                  .select('user_id')
                  .eq('room_id', roomId)
                  .eq('status', 'active')
                  .in('user_id', externalTargetIds),
                adminClient
                  .from('room_ai_members')
                  .select('added_by_user_id')
                  .eq('room_id', roomId)
                  .eq('status', 'active')
                  .in('added_by_user_id', externalTargetIds),
              ]);
              for (const row of activeTargets || []) {
                if (row?.user_id) allowedSet.add(String(row.user_id));
              }
              for (const row of activeAiAdders || []) {
                if (row?.added_by_user_id) allowedSet.add(String(row.added_by_user_id));
              }
            } else {
              // 拒绝人类入群申请会删除 pending 行，此处已确认调用者为本群管理员/群主
              for (const tid of externalTargetIds) {
                allowedSet.add(tid);
              }
            }
          }
        }

        // 1d) 好友申请 / 通过通知：必须存在真实 friendships 记录且调用者拥有 senderPersonaId
        const remainingBeforeFriend = externalTargetIds.filter((id) => !allowedSet.has(id));
        if (
          isFriendEventType &&
          senderPersonaId &&
          targetPersonaId &&
          uuidRegex.test(senderPersonaId) &&
          uuidRegex.test(targetPersonaId) &&
          remainingBeforeFriend.length > 0
        ) {
          const [{ data: ownPersona }, { data: peerPersona }] = await Promise.all([
            adminClient
              .from('personas')
              .select('id, user_id, name, display_name')
              .eq('id', senderPersonaId)
              .eq('user_id', callerUserId)
              .maybeSingle(),
            adminClient
              .from('personas')
              .select('id, user_id')
              .eq('id', targetPersonaId)
              .maybeSingle(),
          ]);

          if (
            ownPersona &&
            peerPersona?.user_id &&
            remainingBeforeFriend.includes(String(peerPersona.user_id))
          ) {
            if (!resolvedSenderName) {
              resolvedSenderName =
                sanitizeText(ownPersona.display_name) || sanitizeText(ownPersona.name);
            }
            const [{ data: outgoingRow }, { data: incomingRow }] = await Promise.all([
              adminClient
                .from('friendships')
                .select('id')
                .eq('persona_id', senderPersonaId)
                .eq('friend_persona_id', targetPersonaId)
                .in('status', ['pending', 'accepted'])
                .limit(1)
                .maybeSingle(),
              adminClient
                .from('friendships')
                .select('id')
                .eq('persona_id', targetPersonaId)
                .eq('friend_persona_id', senderPersonaId)
                .in('status', ['pending', 'accepted'])
                .limit(1)
                .maybeSingle(),
            ]);
            if (outgoingRow || incomingRow) {
              allowedSet.add(String(peerPersona.user_id));
            }
          }
        }

        // 2) 角色私聊推送：调用者必须拥有 senderPersonaId，且双方需存在好友关系、历史私聊或同群关系
        const remainingTargets = externalTargetIds.filter((id) => !allowedSet.has(id));
        if (
          !isFriendEventType &&
          !isAdminNoticeType &&
          !isJoinRequestType &&
          !isJoinDecisionType &&
          senderPersonaId &&
          uuidRegex.test(senderPersonaId) &&
          remainingTargets.length > 0
        ) {
          const { data: ownPersona } = await adminClient
            .from('personas')
            .select('id, user_id, name, display_name')
            .eq('id', senderPersonaId)
            .eq('user_id', callerUserId)
            .maybeSingle();

          if (ownPersona) {
            if (!resolvedSenderName) {
              resolvedSenderName =
                sanitizeText(ownPersona.display_name) || sanitizeText(ownPersona.name);
            }
            // 检查目标用户是否已有私聊往来（按 target ID 精确查询，避免 200 条上限误漏真实会话对象）
            const [{ data: sentDms }, { data: receivedDms }] = await Promise.all([
              adminClient
                .from('private_messages')
                .select('receiver_user_id')
                .eq('sender_user_id', callerUserId)
                .in('receiver_user_id', remainingTargets)
                .limit(remainingTargets.length * 2),
              adminClient
                .from('private_messages')
                .select('sender_user_id')
                .eq('receiver_user_id', callerUserId)
                .in('sender_user_id', remainingTargets)
                .limit(remainingTargets.length * 2),
            ]);

            const dmPeers = new Set<string>();
            for (const dm of sentDms || []) {
              if (dm?.receiver_user_id) dmPeers.add(String(dm.receiver_user_id));
            }
            for (const dm of receivedDms || []) {
              if (dm?.sender_user_id) dmPeers.add(String(dm.sender_user_id));
            }
            for (const tid of remainingTargets) {
              if (dmPeers.has(tid)) allowedSet.add(tid);
            }

            // 检查目标用户是否与 senderPersonaId 存在好友关系（accepted）
            const stillRemainingAfterDm = remainingTargets.filter((id) => !allowedSet.has(id));
            if (stillRemainingAfterDm.length > 0) {
              const { data: targetPersonas } = await adminClient
                .from('personas')
                .select('id, user_id')
                .in('user_id', stillRemainingAfterDm);

              const personaToUser = new Map<string, string>();
              const targetPersonaIds: string[] = [];
              for (const tp of targetPersonas || []) {
                if (tp?.id && tp?.user_id) {
                  const pid = String(tp.id);
                  personaToUser.set(pid, String(tp.user_id));
                  targetPersonaIds.push(pid);
                }
              }

              if (targetPersonaIds.length > 0) {
                const [{ data: outgoingFriends }, { data: incomingFriends }] = await Promise.all([
                  adminClient
                    .from('friendships')
                    .select('friend_persona_id')
                    .eq('persona_id', senderPersonaId)
                    .eq('status', 'accepted')
                    .in('friend_persona_id', targetPersonaIds),
                  adminClient
                    .from('friendships')
                    .select('persona_id')
                    .eq('friend_persona_id', senderPersonaId)
                    .eq('status', 'accepted')
                    .in('persona_id', targetPersonaIds),
                ]);

                for (const row of outgoingFriends || []) {
                  const uid = personaToUser.get(String(row.friend_persona_id));
                  if (uid) allowedSet.add(uid);
                }
                for (const row of incomingFriends || []) {
                  const uid = personaToUser.get(String(row.persona_id));
                  if (uid) allowedSet.add(uid);
                }
              }
            }

            // 检查双方是否同在任一聊天室
            const stillRemainingAfterFriends = remainingTargets.filter((id) => !allowedSet.has(id));
            if (stillRemainingAfterFriends.length > 0) {
              const { data: callerRooms } = await adminClient
                .from('room_members')
                .select('room_id')
                .eq('user_id', callerUserId)
                .limit(200);

              const callerRoomIds = Array.from(
                new Set((callerRooms || []).map((r) => String(r.room_id)).filter(Boolean))
              );
              if (callerRoomIds.length > 0) {
                const { data: sharedMembers } = await adminClient
                  .from('room_members')
                  .select('user_id')
                  .in('room_id', callerRoomIds)
                  .in('user_id', stillRemainingAfterFriends);

                for (const row of sharedMembers || []) {
                  if (row?.user_id) allowedSet.add(String(row.user_id));
                }
              }
            }
          }
        }

        authorizedTargetUserIds = targetUserIds.filter((id) => allowedSet.has(id));
        if (authorizedTargetUserIds.length === 0) {
          return jsonRes(
            req,
            { error: 'Caller is not authorized to push to specified targets' },
            403
          );
        }
      }
    }

    // 兜底查询发送角色名称，并防范旧版客户端意外携带账号 username / 邮箱或 "null: ..." / "undefined: ..." 文本前缀
    let personaFallbackName = '';
    if (senderPersonaId && uuidRegex.test(senderPersonaId)) {
      const { data: personaRow } = await adminClient
        .from('personas')
        .select('display_name, name')
        .eq('id', senderPersonaId)
        .maybeSingle();
      personaFallbackName =
        sanitizeText(personaRow?.display_name) || sanitizeText(personaRow?.name);
    }
    if (!resolvedSenderName && personaFallbackName) {
      resolvedSenderName = personaFallbackName;
    }

    const emailLikePattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const leakedAccountNames: string[] = [];
    const senderScopedTypes = new Set([
      'chat',
      'dm',
      'friend_request',
      'friend_accepted',
      'room_join_request',
    ]);
    if (!isServiceCaller && callerUserId && senderScopedTypes.has(msgType)) {
      const { data: callerProfile } = await adminClient
        .from('profiles')
        .select('username')
        .eq('id', callerUserId)
        .maybeSingle();
      const rawAccountUsername = sanitizeText(callerProfile?.username);
      if (
        rawAccountUsername &&
        rawAccountUsername.toLowerCase() !== personaFallbackName.toLowerCase()
      ) {
        leakedAccountNames.push(rawAccountUsername);
      }
    }

    const isLeakedSenderName = (name: string): boolean => {
      if (!name) return false;
      if (emailLikePattern.test(name)) return true;
      const lower = name.toLowerCase();
      return leakedAccountNames.some((u) => u.toLowerCase() === lower);
    };

    const previousSenderName = resolvedSenderName;
    if (isLeakedSenderName(resolvedSenderName)) {
      resolvedSenderName =
        personaFallbackName && !isLeakedSenderName(personaFallbackName)
          ? personaFallbackName
          : '';
    }

    const defaultFallbackName =
      msgType === 'chat'
        ? '群成员'
        : msgType === 'dm'
          ? '好友角色'
          : msgType === 'friend_request' || msgType === 'friend_accepted'
            ? '旅人'
            : '万物阁通知';
    const safeSenderName = resolvedSenderName || defaultFallbackName;

    const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isPatPayload =
      String(extraData.messageType || '').trim().toLowerCase() === 'pat' ||
      /\s(?:轻轻拍了拍|拍了拍|偷偷戳了戳|像小猫一样轻轻蹭了蹭|轻摇了摇铃铛|撒了一把星光|隔空比了个心|轻轻掖了掖被角|递了一杯热茶)\s/.test(messageBody);

    // 若旧版客户端把账号 username 拼在正文开头（例如 "username: 泉安 偷偷戳了戳..."），直接剥离或替换为安全称呼
    for (const leaked of [previousSenderName, ...leakedAccountNames]) {
      if (!leaked) continue;
      if (leaked === previousSenderName && !isLeakedSenderName(leaked)) continue;
      const leakedPrefixRe = new RegExp(`^${escapeRegExp(leaked)}\\s*[:：]\\s*(.*)$`, 'i');
      const m = messageBody.match(leakedPrefixRe);
      if (m) {
        const rest = m[1].trim();
        messageBody = isPatPayload && rest
          ? rest.slice(0, 400)
          : `${safeSenderName}: ${rest || '发来一条新消息'}`.slice(0, 400);
        break;
      }
      const leakedSpaceRe = new RegExp(`^${escapeRegExp(leaked)}\\s+(.+)$`, 'i');
      const sm = messageBody.match(leakedSpaceRe);
      if (sm && isPatPayload) {
        messageBody = `${safeSenderName} ${sm[1].trim()}`.slice(0, 400);
        break;
      }
    }

    // 拍一拍已是完整句子时，去除可能重复的 "发送者: " 前缀
    if (isPatPayload && safeSenderName) {
      const dupPatPrefixRe = new RegExp(`^${escapeRegExp(safeSenderName)}\\s*[:：]\\s*(.+)$`, 'i');
      const dm = messageBody.match(dupPatPrefixRe);
      if (dm && dm[1].trim()) {
        messageBody = dm[1].trim().slice(0, 400);
      }
    }

    const brokenColonPrefix = /^(?:null|undefined)\s*[:：]\s*(.*)$/i;
    const brokenSpacePrefix = /^(?:null|undefined)\s+(.+)$/i;
    const colonMatch = messageBody.match(brokenColonPrefix);
    if (colonMatch) {
      messageBody = `${safeSenderName}: ${colonMatch[1].trim() || '发来一条新消息'}`.slice(0, 400);
    } else {
      const spaceMatch = messageBody.match(brokenSpacePrefix);
      if (spaceMatch) {
        messageBody = `${safeSenderName} ${spaceMatch[1].trim()}`.slice(0, 400);
      }
    }

    // 查询目标用户有效的 Android 与 Web 推送 Token
    const { data: tokenRows, error: tokenErr } = await adminClient
      .from('push_tokens')
      .select('id, user_id, token, platform')
      .in('user_id', authorizedTargetUserIds)
      .in('platform', ['android', 'web'])
      .eq('is_active', true);

    if (tokenErr) {
      return jsonRes(req, { error: `Failed to query push tokens: ${tokenErr.message}` }, 500);
    }

    if (!tokenRows || tokenRows.length === 0) {
      return jsonRes(req, { success: true, sent: 0, failed: 0, removedInvalid: 0, reason: 'no_tokens' });
    }

    const sa = parseServiceAccount();
    const accessToken = await getGoogleAccessToken(sa);
    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;

    const dataMap = toStringDataMap({
      ...extraData,
      title,
      body: messageBody,
      isPat: isPatPayload ? '1' : '0',
      senderName: safeSenderName,
      url: safeUrl,
      type: msgType,
      tag,
      openMailbox: openMailbox ? '1' : '0',
      ...(roomId ? { roomId } : {}),
      ...(voiceRoomId ? { voiceRoomId } : {}),
      ...(musicPavilionRoomId ? { musicPavilionRoomId } : {}),
      ...(senderPersonaId ? { senderPersonaId } : {}),
      ...(targetPersonaId ? { targetPersonaId } : {}),
      ...(messageId ? { messageId } : {}),
    });

    console.info('[send-fcm-push] Dispatching FCM payload:', {
      projectId: sa.project_id,
      msgType,
      roomId: roomId || null,
      messageId: messageId || null,
      senderPersonaId: senderPersonaId || null,
      senderName: safeSenderName,
      title,
      bodyPreview: messageBody.slice(0, 120),
      targetUsers: authorizedTargetUserIds.length,
      tokenCount: tokenRows.length,
      platforms: Array.from(new Set(tokenRows.map((r) => String(r.platform || 'android')))),
      url: safeUrl,
      tag,
    });

    let sent = 0;
    let failed = 0;
    const staleTokenIds: string[] = [];
    const failureDetails: ParsedFcmError[] = [];

    const sendSinglePush = async (row: {
      id: string;
      user_id: string;
      token: string;
      platform?: string | null;
    }) => {
      const fcmBody = {
        message: {
          token: row.token,
          notification: {
            title,
            body: messageBody,
          },
          data: dataMap,
          android: {
            priority: 'HIGH',
            notification: {
              channel_id: 'omnige_chat_channel_v2',
              icon: 'ic_stat_notify_white',
              color: '#0EA5E9',
              tag,
              default_sound: true,
              visibility: 'PRIVATE',
            },
          },
          webpush: {
            notification: {
              title,
              body: messageBody,
              icon: '/icons/icon-192.png',
              badge: '/icons/badge-96x96.png',
              tag,
              data: dataMap,
            },
            fcm_options: {
              link: safeUrl,
            },
          },
        },
      };

      const resp = await fetch(fcmEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify(fcmBody),
      });

      if (resp.ok) {
        return {
          ok: true,
          staleId: null as string | null,
          errorDetail: null as ParsedFcmError | null,
        };
      }

      const errText = await resp.text().catch(() => '');
      const errorDetail = parseFcmErrorDetail(resp.status, errText, row.token);
      const logPayload = {
        projectId: sa.project_id,
        tokenRowId: row.id,
        platform: row.platform || 'android',
        httpStatus: errorDetail.httpStatus,
        errorStatus: errorDetail.status,
        errorCodes: errorDetail.errorCodes,
        message: errorDetail.message,
        willRemoveToken: errorDetail.isInvalidToken,
      };
      if (resp.status === 401 || resp.status === 403 || resp.status >= 500) {
        console.error('[send-fcm-push] FCM HTTP v1 fatal/upstream error:', logPayload);
      } else {
        console.warn('[send-fcm-push] FCM HTTP v1 delivery failed:', logPayload);
      }

      return {
        ok: false,
        staleId: errorDetail.isInvalidToken ? row.id : null,
        errorDetail,
      };
    };

    const BATCH_SIZE = 8;
    for (let i = 0; i < tokenRows.length; i += BATCH_SIZE) {
      const batch = tokenRows.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(batch.map((row) => sendSinglePush(row)));
      for (const item of settled) {
        if (item.status === 'fulfilled' && item.value.ok) {
          sent += 1;
        } else {
          failed += 1;
          if (item.status === 'fulfilled') {
            if (item.value.staleId) {
              staleTokenIds.push(item.value.staleId);
            }
            if (item.value.errorDetail) {
              failureDetails.push(item.value.errorDetail);
            }
          } else {
            const reasonMsg = redactFcmDiagnosticText(
              item.reason instanceof Error ? item.reason.message : String(item.reason || 'fetch failed')
            );
            console.error('[send-fcm-push] FCM fetch exception:', {
              projectId: sa.project_id,
              message: reasonMsg,
            });
            failureDetails.push({
              httpStatus: 0,
              status: 'NETWORK_ERROR',
              errorCodes: ['NETWORK_ERROR'],
              message: reasonMsg || 'FCM request threw network error',
              primaryCode: 'NETWORK_ERROR',
              isInvalidToken: false,
            });
          }
        }
      }
    }

    // 自动清理已失效/已卸载设备的 Token
    let removedInvalid = 0;
    if (staleTokenIds.length > 0) {
      const { error: delErr } = await adminClient
        .from('push_tokens')
        .delete()
        .in('id', staleTokenIds);
      if (!delErr) {
        removedInvalid = staleTokenIds.length;
      } else {
        console.warn('[send-fcm-push] Failed to remove stale tokens:', {
          projectId: sa.project_id,
          count: staleTokenIds.length,
          message: delErr.message,
        });
      }
    }

    const errorSummary = failureDetails.length > 0 ? summarizeFcmErrors(failureDetails) : undefined;
    if (errorSummary) {
      console.warn('[send-fcm-push] Batch completed with failures:', {
        projectId: sa.project_id,
        sent,
        failed,
        removedInvalid,
        totalTokens: tokenRows.length,
        errorSummary,
      });
    }

    return jsonRes(req, {
      success: true,
      sent,
      failed,
      removedInvalid,
      totalTokens: tokenRows.length,
      ...(errorSummary ? { errorSummary } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return jsonRes(req, { error: msg }, 500);
  }
});
