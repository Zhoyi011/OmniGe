// supabase/functions/moderate-media/index.ts
// Supabase Edge Function：敏感图片分级检测与处置（Sightengine nudity-2.1,gore-2.0 + Cloudinary SHA-1 destroy）
// 部署命令：supabase functions deploy moderate-media --no-verify-jwt=false
// 必需服务端 Secrets（严禁写入前端 VITE_）：
//   SIGHTENGINE_API_USER, SIGHTENGINE_API_SECRET
//   CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

function parsePublishableKey(raw: string): string {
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
}

type ModerationStatus = 'safe' | 'pending' | 'warning' | 'blocked';

interface IncomingMediaItem {
  id?: string;
  url?: string;
  publicId?: string;
  base64DataUrl?: string;
}

type TargetType = 'post' | 'message' | 'private_message' | 'ai_message';

interface RequestPayload {
  mode?: 'precheck' | 'postcheck';
  targetType: TargetType;
  targetId?: string;
  roomId?: string;
  items: IncomingMediaItem[];
}

interface SightengineResponse {
  status?: string;
  nudity?: {
    sexual_activity?: number;
    sexual_display?: number;
    erotica?: number;
    very_suggestive?: number;
    suggestive?: number;
    mildly_suggestive?: number;
    none?: number;
  };
  gore?: {
    prob?: number;
    classes?: Record<string, number>;
    here_classes?: Record<string, number>;
  };
  error?: { message?: string };
}

function jsonResponse(
  payload: unknown,
  status = 200,
  corsHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

const ALLOWED_RASTER_DATA_URL_RE = /^data:image\/(webp|jpeg|jpg|png|gif);base64,([A-Za-z0-9+/=]+)$/i;
const MAX_PRECHECK_BASE64_CHARS = 1_600_000; // ~1.2MB 二进制上限

function decodeSafeRasterDataUrl(
  rawDataUrl: unknown
): { blob: Blob; mimeType: string; ext: string } | null {
  if (typeof rawDataUrl !== 'string') return null;
  const trimmed = rawDataUrl.trim();
  if (!trimmed || trimmed.length > MAX_PRECHECK_BASE64_CHARS) return null;
  const match = trimmed.match(ALLOWED_RASTER_DATA_URL_RE);
  if (!match) return null;
  const subtype = match[1].toLowerCase();
  const mimeType = subtype === 'jpg' ? 'image/jpeg' : `image/${subtype}`;
  const ext = subtype === 'jpeg' ? 'jpg' : subtype;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (bytes.byteLength === 0 || bytes.byteLength > 1_200_000) return null;
    return {
      blob: new Blob([bytes], { type: mimeType }),
      mimeType,
      ext,
    };
  } catch {
    return null;
  }
}

function isAllowedCloudinaryUrl(rawUrl: string, expectedCloudName: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'res.cloudinary.com') return false;
    if (!expectedCloudName) return true;
    const prefix = `/${expectedCloudName}/`;
    return parsed.pathname.startsWith(prefix);
  } catch {
    return false;
  }
}

function isValidOmnigePublicId(publicId: string): boolean {
  if (!publicId || publicId.length > 256) return false;
  // 限制只允许销毁本站 omnige/ 目录前缀下的资源，防止越权删图
  if (!publicId.startsWith('omnige/')) return false;
  return /^[a-zA-Z0-9/_-]+$/.test(publicId) && !publicId.includes('..');
}

function extractCloudinaryPublicIdFromUrl(rawUrl: string, expectedCloudName: string): string {
  if (!isAllowedCloudinaryUrl(rawUrl, expectedCloudName)) return '';
  try {
    const parsed = new URL(rawUrl);
    const marker = '/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return '';
    let rest = parsed.pathname.slice(idx + marker.length);
    // 跳过可能存在的转换参数段，直接定位到版本号或 omnige/ 目录
    const omnigeIdx = rest.indexOf('omnige/');
    if (omnigeIdx === -1) return '';
    rest = rest.slice(omnigeIdx);
    const dotIdx = rest.lastIndexOf('.');
    if (dotIdx > 0) {
      rest = rest.slice(0, dotIdx);
    }
    const decoded = decodeURIComponent(rest);
    return isValidOmnigePublicId(decoded) ? decoded : '';
  } catch {
    return '';
  }
}

function extractOwnedPublicIds(
  targetRow: Record<string, unknown>,
  expectedCloudName: string
): Set<string> {
  const owned = new Set<string>();
  const addId = (val: unknown) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (isValidOmnigePublicId(trimmed)) owned.add(trimmed);
    }
  };
  const addUrl = (val: unknown) => {
    if (typeof val === 'string') {
      const pid = extractCloudinaryPublicIdFromUrl(val.trim(), expectedCloudName);
      if (pid) owned.add(pid);
    }
  };

  if (Array.isArray(targetRow.media_public_ids)) {
    for (const id of targetRow.media_public_ids) addId(id);
  }
  if (Array.isArray(targetRow.images)) {
    for (const url of targetRow.images) addUrl(url);
  }
  if (Array.isArray(targetRow.image_items)) {
    for (const item of targetRow.image_items) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        addId(rec.publicId);
        addId(rec.public_id);
        addUrl(rec.url);
      }
    }
  }
  if (targetRow.metadata && typeof targetRow.metadata === 'object') {
    const meta = targetRow.metadata as Record<string, unknown>;
    addId(meta.imagePublicId);
    addId(meta.image_public_id);
    addUrl(meta.imageUrl);
    addUrl(meta.image_url);
  }
  if (targetRow.moderation_meta && typeof targetRow.moderation_meta === 'object') {
    const modMeta = targetRow.moderation_meta as Record<string, unknown>;
    if (Array.isArray(modMeta.imageItems)) {
      for (const item of modMeta.imageItems) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          addId(rec.publicId);
          addUrl(rec.url);
        }
      }
    }
  }
  addUrl(targetRow.emoji_url);

  // 兼容旧版 ai_messages 将图片 JSON 存在 content 字段的场景
  if (typeof targetRow.content === 'string') {
    const trimmed = targetRow.content.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        addId(parsed.imagePublicId);
        addUrl(parsed.imageUrl);
      } catch {
        // ignore non-JSON content
      }
    }
  }

  return owned;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function evaluateSightengineDecision(payload: SightengineResponse): {
  status: ModerationStatus;
  reason?: string;
  scores: Record<string, unknown>;
} {
  const nudity = payload.nudity || {};
  const gore = payload.gore || {};
  const goreClasses = gore.classes || gore.here_classes || {};
  const scores = { nudity, gore };

  if ((nudity.sexual_activity ?? 0) >= 0.65) {
    return { status: 'blocked', reason: '检测到明确色情行为内容', scores };
  }
  if ((nudity.sexual_display ?? 0) >= 0.65) {
    return { status: 'blocked', reason: '检测到明确暴露/低俗内容', scores };
  }
  if ((nudity.erotica ?? 0) >= 0.75) {
    return { status: 'blocked', reason: '检测到明确成人 R18 内容', scores };
  }
  if ((goreClasses.body_organ ?? 0) >= 0.6) {
    return { status: 'blocked', reason: '检测到极度血腥/器官暴露内容', scores };
  }
  if ((goreClasses.very_bloody ?? 0) >= 0.7) {
    return { status: 'blocked', reason: '检测到重度血腥画面', scores };
  }
  if ((goreClasses.serious_injury ?? 0) >= 0.7) {
    return { status: 'blocked', reason: '检测到严重创伤/暴力画面', scores };
  }

  if ((nudity.very_suggestive ?? 0) >= 0.6 || (nudity.suggestive ?? 0) >= 0.7) {
    return { status: 'warning', reason: '可能包含令人不适或偏露骨的内容', scores };
  }
  if (
    (gore.prob ?? 0) >= 0.45 ||
    (goreClasses.slightly_bloody ?? 0) >= 0.55 ||
    (goreClasses.superficial_injury ?? 0) >= 0.6
  ) {
    return { status: 'warning', reason: '可能包含轻微血腥或伤口画面', scores };
  }

  return { status: 'safe', scores };
}

function aggregateStatus(statuses: ModerationStatus[]): ModerationStatus {
  if (statuses.includes('blocked')) return 'blocked';
  if (statuses.includes('warning')) return 'warning';
  if (statuses.includes('pending')) return 'pending';
  return 'safe';
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function destroyCloudinaryImage(
  publicId: string,
  cloudName: string,
  apiKey: string,
  apiSecret: string
): Promise<boolean> {
  if (!isValidOmnigePublicId(publicId) || !cloudName || !apiKey || !apiSecret) {
    console.warn('[moderate-media] skip cloudinary destroy due to invalid publicId or missing credentials:', {
      publicId,
      hasCloudName: Boolean(cloudName),
      hasApiKey: Boolean(apiKey),
      hasApiSecret: Boolean(apiSecret),
    });
    return false;
  }

  const timestamp = Math.floor(Date.now() / 1000);
  // 按 Cloudinary 规则严格按参数名字母顺序拼接后追加 api_secret 进行 SHA-1 签名
  const stringToSign = `invalidate=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = await sha1Hex(stringToSign);

  const form = new URLSearchParams();
  form.append('invalidate', 'true');
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));
  form.append('api_key', apiKey);
  form.append('signature', signature);

  const resp = await fetchWithTimeout(
    `https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`,
    {
      method: 'POST',
      body: form,
    },
    10000
  );
  if (!resp.ok) {
    console.error('[moderate-media] cloudinary destroy failed:', resp.status, await resp.text());
    return false;
  }
  const result = (await resp.json().catch(() => ({}))) as { result?: string };
  return result.result === 'ok' || result.result === 'not found';
}

async function resolveRoomAllowsSensitiveImages(
  adminClient: ReturnType<typeof createClient>,
  roomId: string,
  callerId: string
): Promise<{ validMember: boolean; allowSensitiveImages: boolean }> {
  const cleanRoomId = roomId.trim();
  if (!/^[0-9a-f-]{36}$/i.test(cleanRoomId)) {
    return { validMember: false, allowSensitiveImages: false };
  }

  const [{ data: roomRow }, { data: membershipRow }] = await Promise.all([
    adminClient
      .from('rooms')
      .select('id, creator_user_id, allow_sensitive_images')
      .eq('id', cleanRoomId)
      .maybeSingle(),
    adminClient
      .from('room_members')
      .select('id')
      .eq('room_id', cleanRoomId)
      .eq('user_id', callerId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle(),
  ]);

  if (!roomRow) {
    return { validMember: false, allowSensitiveImages: false };
  }

  const isMemberOrOwner = Boolean(
    membershipRow || String(roomRow.creator_user_id || '') === callerId
  );
  return {
    validMember: isMemberOrOwner,
    allowSensitiveImages: isMemberOrOwner && Boolean(roomRow.allow_sensitive_images),
  };
}

async function sendModerationWarningNotification(params: {
  adminClient: ReturnType<typeof createClient>;
  supabaseUrl: string;
  serviceRoleKey: string;
  ownerUserId: string;
  targetType: TargetType;
  targetId: string;
  blockedReason: string;
}): Promise<void> {
  const {
    adminClient,
    supabaseUrl,
    serviceRoleKey,
    ownerUserId,
    targetType,
    targetId,
    blockedReason,
  } = params;
  const sceneLabel =
    targetType === 'message'
      ? '群聊图片消息'
      : targetType === 'private_message'
      ? '好友私聊图片'
      : targetType === 'ai_message'
      ? 'AI 对话图片'
      : '动态配图';
  const warnMsg = `您发送的${sceneLabel}因「${blockedReason || '涉嫌严重违规'}」已被系统自动移除并撤回。请遵守万物阁社区规范，多次违规可能导致禁言或封禁。`;

  await adminClient.from('notifications').insert({
    user_id: ownerUserId,
    type: 'moderation_warning',
    title: '内容安全处置警告',
    message: warnMsg,
    content: warnMsg,
    metadata: {
      targetType,
      targetId,
      reason: blockedReason || '严重违规',
      severity: 'blocked',
    },
  });

  try {
    const pushUrl = `${supabaseUrl}/functions/v1/send-fcm-push`;
    await fetch(pushUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        targetUserIds: [ownerUserId],
        title: '内容安全处置警告',
        body: warnMsg.slice(0, 400),
        senderName: '万物阁安全中心',
        type: 'moderation_warning',
        openMailbox: true,
        url: '/chat?mailbox=1',
        tag: `mod-warn-${targetType}-${targetId}`,
        data: {
          targetType,
          targetId,
          severity: 'blocked',
        },
      }),
    });
  } catch {
    // 推送失败不阻断审核主流程
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  const respond = (payload: unknown, status = 200) => jsonResponse(payload, status, corsHeaders);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return respond({ success: false, error: 'Method Not Allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey =
    parsePublishableKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '') ||
    (Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '').trim() ||
    (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return respond({ success: false, error: 'Supabase environment not configured' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return respond({ success: false, error: 'Unauthorized' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user?.id) {
    return respond({ success: false, error: 'Unauthorized' }, 401);
  }
  const callerId = userData.user.id;

  let body: RequestPayload;
  try {
    body = (await req.json()) as RequestPayload;
  } catch {
    return respond({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const mode = body?.mode === 'precheck' ? 'precheck' : 'postcheck';
  const targetType = body?.targetType;
  const targetId = String(body?.targetId || '').trim();
  const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 9) : [];

  const validTargetTypes = new Set<TargetType>(['post', 'message', 'private_message', 'ai_message']);
  if (!validTargetTypes.has(targetType) || rawItems.length === 0) {
    return respond({ success: false, error: 'Invalid moderation payload' }, 400);
  }

  const sightengineUser = Deno.env.get('SIGHTENGINE_API_USER') || '';
  const sightengineSecret = Deno.env.get('SIGHTENGINE_API_SECRET') || '';
  const cloudName = Deno.env.get('CLOUDINARY_CLOUD_NAME') || 'dz8luzlsg';
  const cloudApiKey = Deno.env.get('CLOUDINARY_API_KEY') || '';
  const cloudApiSecret = Deno.env.get('CLOUDINARY_API_SECRET') || '';

  // ================= 模式 A：上传 Cloudinary 前二进制预审（零图床接触） =================
  if (mode === 'precheck') {
    let roomAllowsSensitive = false;
    const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
    if (targetType === 'message' && roomId) {
      const roomPolicy = await resolveRoomAllowsSensitiveImages(adminClient, roomId, callerId);
      roomAllowsSensitive = roomPolicy.allowSensitiveImages;
    }

    const decodedItems: Array<{ id?: string; blob: Blob; ext: string }> = [];
    for (let i = 0; i < rawItems.length; i += 1) {
      const raw = rawItems[i];
      const decoded = decodeSafeRasterDataUrl(raw?.base64DataUrl);
      if (!decoded) {
        return respond(
          { success: false, error: 'Unsupported or oversized raster image format for precheck' },
          400
        );
      }
      decodedItems.push({
        id: typeof raw?.id === 'string' ? raw.id : `item-${i}`,
        blob: decoded.blob,
        ext: decoded.ext,
      });
    }

    if (!sightengineUser || !sightengineSecret) {
      const safeItems = decodedItems.map((item) => ({
        id: item.id,
        url: '',
        status: 'safe' as ModerationStatus,
        storageAction: 'cloudinary' as const,
        highSensitiveAllowed: false,
        shouldRecall: false,
        skipWarningNotice: false,
        degraded: true,
      }));
      return respond({
        success: true,
        mode: 'precheck',
        overallStatus: 'safe',
        roomAllowsSensitive,
        degraded: true,
        recalled: false,
        skipWarningNotice: false,
        provider: 'none',
        items: safeItems,
      });
    }

    const precheckResults: Array<{
      id?: string;
      url: string;
      status: ModerationStatus;
      reason?: string;
      storageAction: 'cloudinary' | 'base64' | 'reject';
      highSensitiveAllowed: boolean;
      shouldRecall: boolean;
      skipWarningNotice: boolean;
      degraded?: boolean;
    }> = [];

    let hasBlockedReject = false;
    let firstBlockedReason = '';

    for (const item of decodedItems) {
      try {
        const form = new FormData();
        form.append('models', 'nudity-2.1,gore-2.0');
        form.append('api_user', sightengineUser);
        form.append('api_secret', sightengineSecret);
        form.append('media', item.blob, `precheck.${item.ext}`);

        const resp = await fetchWithTimeout(
          'https://api.sightengine.com/1.0/check.json',
          { method: 'POST', body: form },
          15000
        );
        const data = (await resp.json()) as SightengineResponse;

        if (!resp.ok || data.status !== 'success') {
          console.warn('[moderate-media] precheck sightengine non-success, degrading to safe:', data);
          precheckResults.push({
            id: item.id,
            url: '',
            status: 'safe',
            storageAction: 'cloudinary',
            highSensitiveAllowed: false,
            shouldRecall: false,
            skipWarningNotice: false,
            degraded: true,
          });
          continue;
        }

        const decision = evaluateSightengineDecision(data);
        const allowHighSensitiveInGroup =
          decision.status === 'blocked' && targetType === 'message' && roomAllowsSensitive;

        const storageAction: 'cloudinary' | 'base64' | 'reject' =
          decision.status === 'safe'
            ? 'cloudinary'
            : decision.status === 'warning' || allowHighSensitiveInGroup
            ? 'base64'
            : 'reject';

        const shouldRecall = storageAction === 'reject';
        if (shouldRecall) {
          hasBlockedReject = true;
          firstBlockedReason = firstBlockedReason || decision.reason || '涉嫌严重违规';
        }

        precheckResults.push({
          id: item.id,
          url: '',
          status: decision.status,
          reason: decision.reason,
          storageAction,
          highSensitiveAllowed: allowHighSensitiveInGroup,
          shouldRecall,
          skipWarningNotice: allowHighSensitiveInGroup,
          degraded: false,
        });

        try {
          await adminClient.from('moderation_logs').insert({
            target_type: targetType,
            target_id: targetId && /^[0-9a-f-]{36}$/i.test(targetId)
              ? targetId
              : crypto.randomUUID(),
            sender_user_id: callerId,
            provider: 'sightengine',
            decision: decision.status,
            reason: decision.reason || null,
            scores: decision.scores,
            cloudinary_public_id: null,
            cloudinary_deleted: false,
            degraded: false,
          });
        } catch {
          // ignore audit log errors when target_type check is legacy
        }
      } catch (err) {
        console.error('[moderate-media] precheck error, degrading to safe:', err);
        precheckResults.push({
          id: item.id,
          url: '',
          status: 'safe',
          storageAction: 'cloudinary',
          highSensitiveAllowed: false,
          shouldRecall: false,
          skipWarningNotice: false,
          degraded: true,
        });
      }
    }

    if (hasBlockedReject) {
      await sendModerationWarningNotification({
        adminClient,
        supabaseUrl,
        serviceRoleKey,
        ownerUserId: callerId,
        targetType,
        targetId: roomId || targetId || crypto.randomUUID(),
        blockedReason: firstBlockedReason,
      });
    }

    const overallStatus = aggregateStatus(precheckResults.map((r) => r.status));
    return respond({
      success: true,
      mode: 'precheck',
      overallStatus,
      roomAllowsSensitive,
      degraded: precheckResults.some((r) => r.degraded),
      recalled: hasBlockedReject,
      skipWarningNotice: !hasBlockedReject && precheckResults.some((r) => r.highSensitiveAllowed),
      provider: 'sightengine',
      items: precheckResults,
    });
  }

  // ================= 模式 B：兼容既有已落库记录的后置审核与清理 =================
  if (!targetId) {
    return respond({ success: false, error: 'Missing targetId for postcheck' }, 400);
  }

  // 校验目标记录存在性与调用者归属（作者本人或平台管理员）
  const table =
    targetType === 'post'
      ? 'posts'
      : targetType === 'private_message'
      ? 'private_messages'
      : targetType === 'ai_message'
      ? 'ai_messages'
      : 'messages';
  const { data: targetRow, error: targetErr } = await adminClient
    .from(table)
    .select('*')
    .eq('id', targetId)
    .maybeSingle();

  if (targetErr || !targetRow) {
    return respond({ success: false, error: 'Target record not found' }, 404);
  }

  const ownerUserId = String(targetRow.user_id || targetRow.sender_user_id || '');
  if (ownerUserId !== callerId) {
    const { data: prof } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', callerId)
      .maybeSingle();
    const isAdmin = prof && ['owner', 'super_admin', 'superadmin', 'admin'].includes(String(prof.role));
    if (!isAdmin) {
      return respond({ success: false, error: 'Forbidden' }, 403);
    }
  }

  let roomAllowsSensitivePostcheck = false;
  if (targetType === 'message' && typeof targetRow.room_id === 'string' && targetRow.room_id) {
    const policy = await resolveRoomAllowsSensitiveImages(
      adminClient,
      targetRow.room_id,
      ownerUserId || callerId
    );
    roomAllowsSensitivePostcheck = policy.allowSensitiveImages;
  }

  // 校验所有 URL 均来自允许的 Cloudinary 域名，且仅允许处置属于当前目标记录的资源 ID
  const ownedPublicIds = extractOwnedPublicIds(targetRow as Record<string, unknown>, cloudName);
  const sanitizedItems: Array<{ url: string; publicId?: string }> = [];
  for (const item of rawItems) {
    const itemUrl = typeof item?.url === 'string' ? item.url : '';
    if (!itemUrl || !isAllowedCloudinaryUrl(itemUrl, cloudName)) {
      return respond({ success: false, error: 'Unsupported media host' }, 400);
    }
    const candidateId = typeof item.publicId === 'string' ? item.publicId.trim() : '';
    const derivedId = extractCloudinaryPublicIdFromUrl(itemUrl, cloudName);
    const verifiedPublicId =
      candidateId && isValidOmnigePublicId(candidateId) && ownedPublicIds.has(candidateId)
        ? candidateId
        : derivedId && ownedPublicIds.has(derivedId)
        ? derivedId
        : '';
    if (candidateId && !verifiedPublicId) {
      console.warn('[moderate-media] rejected unowned publicId on target record:', {
        targetType,
        targetId,
      });
    }
    sanitizedItems.push({
      url: itemUrl,
      ...(verifiedPublicId ? { publicId: verifiedPublicId } : {}),
    });
  }

  const persistTargetModeration = async (
    status: ModerationStatus,
    meta: Record<string, unknown>,
    itemsPayload: Array<Record<string, unknown>>,
    shouldRecall: boolean
  ) => {
    if (targetType === 'post') {
      const keptUrls = itemsPayload
        .filter((r) => r.status !== 'blocked' && typeof r.url === 'string' && r.url)
        .map((r) => String(r.url));
      const hasTextContent = Boolean(String(targetRow.content || '').trim());
      const postUpdates: Record<string, unknown> = {
        images: keptUrls,
        image_items: itemsPayload,
        moderation_status: status,
        moderation_meta: meta,
      };
      if (shouldRecall && keptUrls.length === 0 && !hasTextContent) {
        postUpdates.is_deleted = true;
      }
      await adminClient.from('posts').update(postUpdates).eq('id', targetId);
      return;
    }

    const existingMetadata =
      targetRow.metadata && typeof targetRow.metadata === 'object'
        ? (targetRow.metadata as Record<string, unknown>)
        : {};
    const nextMetadata: Record<string, unknown> = {
      ...existingMetadata,
      moderationStatus: status,
      moderationReason: meta.reason || undefined,
      ...(shouldRecall ? { imageUrl: '', imagePublicId: '' } : {}),
    };

    if (targetType === 'message') {
      const msgUpdates: Record<string, unknown> = {
        moderation_status: status,
        moderation_meta: { ...meta, imageItems: itemsPayload },
      };
      if (shouldRecall) {
        msgUpdates.is_recalled = true;
        msgUpdates.content = '图片涉嫌严重违规，已被系统移除并撤回';
        msgUpdates.emoji_url = null;
      }
      await adminClient.from('messages').update(msgUpdates).eq('id', targetId);
      return;
    }

    if (targetType === 'private_message') {
      const fullUpdate: Record<string, unknown> = {
        moderation_status: status,
        moderation_meta: { ...meta, imageItems: itemsPayload },
        metadata: nextMetadata,
      };
      if (shouldRecall) {
        fullUpdate.is_recalled = true;
        fullUpdate.content = '图片涉嫌严重违规，已被系统移除并撤回';
      }
      const res = await adminClient.from('private_messages').update(fullUpdate).eq('id', targetId);
      if (res.error) {
        const legacyUpdate: Record<string, unknown> = {
          metadata: nextMetadata,
        };
        if (shouldRecall) {
          legacyUpdate.is_recalled = true;
          legacyUpdate.content = '图片涉嫌严重违规，已被系统移除并撤回';
        }
        await adminClient.from('private_messages').update(legacyUpdate).eq('id', targetId);
      }
      return;
    }

    // ai_message
    const aiUpdate: Record<string, unknown> = {
      moderation_status: status,
      moderation_meta: { ...meta, imageItems: itemsPayload },
      metadata: nextMetadata,
    };
    if (shouldRecall) {
      aiUpdate.content = '图片涉嫌严重违规，已被系统移除并撤回';
    }
    const aiRes = await adminClient.from('ai_messages').update(aiUpdate).eq('id', targetId);
    if (aiRes.error) {
      const firstUrl = typeof itemsPayload[0]?.url === 'string' ? itemsPayload[0].url : '';
      const encodedContent = shouldRecall
        ? '图片涉嫌严重违规，已被系统移除并撤回'
        : JSON.stringify({
            type: 'image',
            imageUrl: firstUrl,
            moderationStatus: status,
            reason: meta.reason || undefined,
            caption: typeof existingMetadata.caption === 'string' ? existingMetadata.caption : undefined,
          });
      await adminClient.from('ai_messages').update({ content: encodedContent }).eq('id', targetId);
    }
  };

  // 无 API Key 安全降级：标为 safe 正常显示并记录降级日志
  if (!sightengineUser || !sightengineSecret) {
    console.warn('[moderate-media] DEGRADED: SIGHTENGINE credentials missing; marking media safe', {
      targetType,
      targetId,
      itemCount: rawItems.length,
    });

    const safeItems = sanitizedItems.map((item) => ({
      url: item.url,
      publicId: item.publicId || '',
      status: 'safe' as ModerationStatus,
      degraded: true,
    }));

    const meta = {
      ...(targetRow.moderation_meta && typeof targetRow.moderation_meta === 'object'
        ? targetRow.moderation_meta
        : {}),
      provider: 'none',
      degraded: true,
      degradedReason: 'missing_credentials',
      checkedAt: new Date().toISOString(),
    };

    await persistTargetModeration('safe', meta, safeItems, false);

    try {
      await adminClient.from('moderation_logs').insert({
        target_type: targetType,
        target_id: targetId,
        sender_user_id: ownerUserId || null,
        provider: 'none',
        decision: 'safe',
        reason: 'missing_credentials',
        scores: {},
        degraded: true,
      });
    } catch {
      // 忽略尚未扩展 target_type 约束的旧库日志写入错误
    }

    return respond({
      success: true,
      mode: 'postcheck',
      overallStatus: 'safe',
      degraded: true,
      recalled: false,
      provider: 'none',
      items: safeItems,
    });
  }

  // 调用 Sightengine API 逐张检测
  const results: Array<{
    url: string;
    publicId?: string;
    status: ModerationStatus;
    reason?: string;
    cloudinaryDeleted?: boolean;
    highSensitiveAllowed?: boolean;
    degraded?: boolean;
  }> = [];

  let anyBlockedReject = false;
  let blockedReason = '';

  for (const item of sanitizedItems) {
    try {
      const apiUrl = new URL('https://api.sightengine.com/1.0/check.json');
      apiUrl.searchParams.set('models', 'nudity-2.1,gore-2.0');
      apiUrl.searchParams.set('url', item.url);
      apiUrl.searchParams.set('api_user', sightengineUser);
      apiUrl.searchParams.set('api_secret', sightengineSecret);

      const resp = await fetchWithTimeout(apiUrl.toString(), { method: 'GET' }, 10000);
      const data = (await resp.json()) as SightengineResponse;

      if (!resp.ok || data.status !== 'success') {
        console.warn('[moderate-media] sightengine returned non-success, degrading item to safe:', data);
        results.push({ url: item.url, publicId: item.publicId, status: 'safe', degraded: true });
        await adminClient.from('moderation_logs').insert({
          target_type: targetType,
          target_id: targetId,
          sender_user_id: ownerUserId || null,
          provider: 'sightengine',
          decision: 'safe',
          reason: data.error?.message || `http_${resp.status}`,
          scores: {},
          cloudinary_public_id: item.publicId || null,
          degraded: true,
        });
        continue;
      }

      const decision = evaluateSightengineDecision(data);
      let cloudinaryDeleted = false;
      const allowHighSensitive =
        decision.status === 'blocked' && targetType === 'message' && roomAllowsSensitivePostcheck;

      // 只要命中 blocked 或 warning（防止图床残存敏感图），均立即清理 Cloudinary 原资源
      if (decision.status === 'blocked' || decision.status === 'warning') {
        if (decision.status === 'blocked' && !allowHighSensitive) {
          anyBlockedReject = true;
          blockedReason = blockedReason || decision.reason || '图片涉嫌严重违规';
        }
        if (item.publicId && ownedPublicIds.has(item.publicId)) {
          cloudinaryDeleted = await destroyCloudinaryImage(
            item.publicId,
            cloudName,
            cloudApiKey,
            cloudApiSecret
          );
        }
      }

      results.push({
        url: decision.status === 'blocked' || cloudinaryDeleted ? '' : item.url,
        publicId: cloudinaryDeleted ? '' : item.publicId,
        status: decision.status,
        reason: decision.reason,
        cloudinaryDeleted,
        ...(allowHighSensitive ? { highSensitiveAllowed: true } : {}),
      });

      await adminClient.from('moderation_logs').insert({
        target_type: targetType,
        target_id: targetId,
        sender_user_id: ownerUserId || null,
        provider: 'sightengine',
        decision: decision.status,
        reason: decision.reason || null,
        scores: decision.scores,
        cloudinary_public_id: item.publicId || null,
        cloudinary_deleted: cloudinaryDeleted,
        degraded: false,
      });
    } catch (err) {
      console.error('[moderate-media] item check error, degrading to safe:', err);
      results.push({ url: item.url, publicId: item.publicId, status: 'safe', degraded: true });
    }
  }

  const overallStatus = aggregateStatus(results.map((r) => r.status));
  const checkedAt = new Date().toISOString();
  const recalled = anyBlockedReject;

  const updatedMeta = {
    ...(targetRow.moderation_meta && typeof targetRow.moderation_meta === 'object'
      ? targetRow.moderation_meta
      : {}),
    provider: 'sightengine',
    degraded: results.some((r) => r.degraded),
    reason: blockedReason || results.find((r) => r.reason)?.reason || undefined,
    ...(results.some((r) => r.highSensitiveAllowed) ? { highSensitiveAllowed: true } : {}),
    checkedAt,
  };

  await persistTargetModeration(overallStatus, updatedMeta, results, anyBlockedReject);

  const alreadyWarned = Boolean(
    targetRow.moderation_meta &&
      typeof targetRow.moderation_meta === 'object' &&
      (targetRow.moderation_meta as Record<string, unknown>).warnedAt
  );
  if (anyBlockedReject && ownerUserId && !alreadyWarned) {
    await sendModerationWarningNotification({
      adminClient,
      supabaseUrl,
      serviceRoleKey,
      ownerUserId,
      targetType,
      targetId,
      blockedReason,
    });

    await persistTargetModeration(
      overallStatus,
      { ...updatedMeta, warnedAt: checkedAt },
      results,
      anyBlockedReject
    );
  }

  return respond({
    success: true,
    mode: 'postcheck',
    overallStatus,
    roomAllowsSensitive: roomAllowsSensitivePostcheck,
    degraded: results.some((r) => r.degraded),
    recalled,
    skipWarningNotice: !anyBlockedReject && results.some((r) => r.highSensitiveAllowed),
    provider: 'sightengine',
    items: results,
  });
});
