// supabase/functions/sync-changelog/index.ts
// Supabase Edge Function：接收更新摘要 → 严格脱敏 → AI 美化为中文 → 写入 changelogs 表 + 推送 Discord Embed
// 部署命令：supabase functions deploy sync-changelog --no-verify-jwt
// 必需 Secrets：
//   CHANGELOG_SYNC_SECRET          （自定义调用密钥，与 GitHub Actions Secrets 保持一致）
//   DISCORD_CHANGELOG_WEBHOOK_URL  （Discord #・更新日志 频道 Webhook URL）
//   GEMINI_API_KEY 或 GEMINI_API_KEYS（用于 AI 美化中文说明；未配置或超时时自动走脱敏本地回退）
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY（Supabase 平台自动注入）

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type ChangelogCategory = 'feat' | 'improve' | 'fix' | 'perf' | 'style' | 'docs' | 'manual';

interface PolishedEntry {
  title: string;
  category: ChangelogCategory;
  bullets: string[];
  content: string;
  aiPolished: boolean;
}

interface IncomingRequestBody {
  commits?: unknown[];
  title?: string;
  content?: string;
  version?: string;
  category?: string;
  dedupKey?: string;
  source?: string;
  skipAi?: boolean;
  skipDiscord?: boolean;
}

const CATEGORY_META: Record<ChangelogCategory, { label: string; emoji: string; color: number }> = {
  feat: { label: '新功能', emoji: '✨', color: 0x10b981 },
  improve: { label: '优化', emoji: '🚀', color: 0x0ea5e9 },
  fix: { label: '修复', emoji: '🛠️', color: 0xf43f5e },
  perf: { label: '性能', emoji: '⚡', color: 0xf59e0b },
  style: { label: '界面', emoji: '🎨', color: 0x8b5cf6 },
  docs: { label: '说明', emoji: '📝', color: 0x3b82f6 },
  manual: { label: '公告', emoji: '📢', color: 0xec4899 },
};

const DISCORD_EMBED_FOOTER = '万物阁OmniGe · 官方更新动态';
const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'; //请勿更改模型
const AI_TIMEOUT_MS = 20_000;
const MAX_COMMIT_INPUT_COUNT = 25;
const MAX_BULLET_COUNT = 10;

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
  return (
    origin.startsWith('https://') ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    origin === 'capacitor://localhost' ||
    origin === 'ionic://localhost' ||
    origin === 'tauri://localhost'
  );
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-changelog-secret',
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
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function sha256Opaque(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < 16; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `evt_${hex}`;
}

function normalizeCategory(raw?: string | null): ChangelogCategory {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'feat' || val === 'feature' || val === '新功能') return 'feat';
  if (val === 'fix' || val === 'bugfix' || val === 'hotfix' || val === '修复') return 'fix';
  if (val === 'perf' || val === 'performance' || val === '性能') return 'perf';
  if (val === 'style' || val === 'ui' || val === '界面') return 'style';
  if (val === 'docs' || val === 'doc' || val === '说明' || val === '文档') return 'docs';
  if (val === 'manual' || val === 'notice' || val === 'announcement' || val === '公告') {
    return 'manual';
  }
  return 'improve';
}

function stripSensitiveRepoInfo(input: string): string {
  if (!input) return '';
  let text = String(input);
  text = text.replace(
    /\[([^\]]*)\]\((https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|gist\.github\.com)[^)]*)\)/gi,
    '$1'
  );
  text = text.replace(
    /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|gist\.github\.com|api\.github\.com)\/[^\s"'<>）)]*/gi,
    ''
  );
  text = text.replace(/\bgit@[a-z0-9.-]+:[^\s"'<>]+/gi, '');
  text = text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '');
  text = text.replace(/\b(?:commit|sha)\s*[:=#]?\s*[a-f0-9]{7,40}\b/gi, '');
  text = text.replace(/\b[a-f0-9]{40}\b/gi, '');
  text = text.replace(/\b(?:co-authored-by|signed-off-by)\s*:[^\n]*/gi, '');
  text = text.replace(/(?:仓库|repo|repository)\s*[:：]\s*[a-z0-9_.-]+\/[a-z0-9_.-]+/gi, '');
  // 额外清理推送文本中的任意外链 URL，避免自动生成预览卡片或暴露外部地址
  text = text.replace(/https?:\/\/[^\s"'<>）)]+/gi, '');
  text = text.replace(/\(\s*\)|\[\s*\]|（\s*）/g, '');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

function sanitizeVersion(raw?: string | null): string | undefined {
  const cleaned = stripSensitiveRepoInfo(String(raw || ''))
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 32);
  if (!cleaned || /^[a-f0-9]{7,40}$/i.test(cleaned)) return undefined;
  return cleaned;
}

function extractCommitMessages(rawCommits: unknown[]): string[] {
  const out: string[] = [];
  for (const item of rawCommits.slice(0, MAX_COMMIT_INPUT_COUNT)) {
    let msg = '';
    if (typeof item === 'string') {
      msg = item;
    } else if (item && typeof item === 'object' && 'message' in item) {
      // 显式仅读取 message 字段，丢弃 url / html_url / sha / author / repository 等全部敏感字段
      msg = String((item as { message?: unknown }).message || '');
    }
    const clean = stripSensitiveRepoInfo(msg);
    if (!clean) continue;
    const firstLine = clean.split(/\r?\n/)[0]?.trim() || '';
    if (!firstLine || /^merge\b/i.test(firstLine)) continue;
    out.push(firstLine.slice(0, 220));
  }
  return out;
}

function humanizeFallbackBullet(rawText: string, prefix?: string): string {
  let s = rawText.trim();
  if (!s) return '优化了整体使用体验与系统稳定性';

  // 若已经是中文为主且较清晰，直接返回
  const cjkCount = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const asciiLetters = (s.match(/[a-zA-Z]/g) || []).length;
  if (cjkCount >= 4 && cjkCount >= asciiLetters * 0.4) {
    return s.slice(0, 160);
  }

  // 常见英文动作短语转自然中文
  s = s.replace(/\bintegrate\b/gi, '接入');
  s = s.replace(/\badd\b/gi, '新增');
  s = s.replace(/\bupdate\b/gi, '更新');
  s = s.replace(/\bimprove\b/gi, '优化');
  s = s.replace(/\bfix\b/gi, '修复');
  s = s.replace(/\bremove\b/gi, '移除');
  s = s.replace(/\bclean\s*up\b/gi, '清理');
  s = s.replace(/\bmusic playback provider\b/gi, '音乐播放支持');
  s = s.replace(/\bhistory sync\b/gi, '历史记录同步');
  s = s.replace(/\bpush notification\b/gi, '消息推送');
  s = s.replace(/\s{2,}/g, ' ').trim();

  const p = (prefix || '').toLowerCase();
  if (p === 'feat' && !/^新增|^接入|^上线/.test(s)) return `新增：${s}`.slice(0, 160);
  if (p === 'fix' && !/^修复/.test(s)) return `修复：${s}`.slice(0, 160);
  if ((p === 'perf' || p === 'style' || p === 'refactor') && !/^优化|^更新|^清理/.test(s)) {
    return `优化：${s}`.slice(0, 160);
  }
  return s.slice(0, 160);
}

function buildFallbackEntry(
  lines: string[],
  options?: { title?: string; category?: string; version?: string; isManual?: boolean }
): PolishedEntry {
  const seen = new Set<string>();
  const bullets: string[] = [];
  let inferredCategory: ChangelogCategory = options?.category
    ? normalizeCategory(options.category)
    : options?.isManual
    ? 'manual'
    : 'improve';

  const prefixes: string[] = [];
  for (const line of lines) {
    const clean = stripSensitiveRepoInfo(line);
    if (!clean) continue;
    const match = clean.match(
      /^(feat|fix|perf|style|refactor|docs|chore|ci|build|test)(?:\([^)]*\))?!?:\s*(.+)$/i
    );
    const rawBody = (match ? match[2] : clean).replace(/^[•\-*·\s]+/, '').trim();
    if (!rawBody) continue;
    const prefix = match ? match[1].toLowerCase() : undefined;
    if (prefix) prefixes.push(prefix);

    const bullet = humanizeFallbackBullet(rawBody, prefix);
    const key = bullet.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    bullets.push(bullet);
    if (bullets.length >= MAX_BULLET_COUNT) break;
  }

  if (!options?.category && !options?.isManual && prefixes.length > 0) {
    if (prefixes.includes('feat')) inferredCategory = 'feat';
    else if (prefixes.includes('fix')) inferredCategory = 'fix';
    else if (prefixes.includes('perf')) inferredCategory = 'perf';
    else if (prefixes.includes('style')) inferredCategory = 'style';
    else if (prefixes.includes('docs')) inferredCategory = 'docs';
  }

  const finalBullets = bullets.length > 0 ? bullets : ['优化了整体使用体验与系统稳定性'];
  const defaultTitleMap: Record<ChangelogCategory, string> = {
    feat: '新功能上线与体验升级',
    improve: '功能体验优化与常规更新',
    fix: '问题修复与稳定性优化',
    perf: '性能与响应速度优化',
    style: '界面视觉与交互优化',
    docs: '使用说明与内容更新',
    manual: '万物阁系统公告',
  };

  const cleanManualTitle = stripSensitiveRepoInfo(options?.title || '').slice(0, 60);
  const title = cleanManualTitle
    ? cleanManualTitle
    : finalBullets.length === 1 && /[\u4e00-\u9fa5]/.test(finalBullets[0]) && finalBullets[0].length <= 36
    ? finalBullets[0]
    : options?.version
    ? `版本 ${options.version} 更新`
    : defaultTitleMap[inferredCategory];

  return {
    title,
    category: inferredCategory,
    bullets: finalBullets,
    content: finalBullets.map((b) => `• ${b}`).join('\n'),
    aiPolished: false,
  };
}

function getGeminiApiKey(): string {
  const pool = [
    ...(Deno.env.get('GEMINI_API_KEYS') || '').split(','),
    Deno.env.get('GEMINI_API_KEY') || '',
  ]
    .map((k) => k.trim())
    .filter((k) => k.length > 10);
  if (pool.length === 0) return '';
  return pool[Math.floor(Math.random() * pool.length)];
}

async function polishWithGemini(
  sourceLines: string[],
  options: { title?: string; category?: string; version?: string; isManual: boolean }
): Promise<PolishedEntry | null> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    console.warn('[sync-changelog] GEMINI_API_KEY / GEMINI_API_KEYS 未配置');
    return null;
  }

  const model = (Deno.env.get('GEMINI_CHANGELOG_MODEL') || DEFAULT_GEMINI_MODEL).trim();
  const promptInput = options.title
    ? `标题草稿：${stripSensitiveRepoInfo(options.title)}\n变更说明：\n${sourceLines.map((l) => `- ${l}`).join('\n')}`
    : `本次变更摘要：\n${sourceLines.map((l) => `- ${l}`).join('\n')}`;

  const systemText = [
    '你是「万物阁OmniGe」的中文更新日志编辑。',
    '请将输入的英文或技术化更新摘要润色为面向普通用户的清晰、简洁、自然的简体中文更新日志。',
    '严格要求：',
    '1. 只输出合法 JSON，格式严格为：{"title":"简短中文标题（不超过22字）","category":"feat|improve|fix|perf|style|docs|manual","bullets":["要点1","要点2"]}',
    '2. 绝对禁止出现任何链接、URL、仓库名、分支名、commit SHA、作者名、邮箱、代码文件路径或生硬的代码术语。',
    '3. bullets 数量控制在 1～6 条，每条简明扼要说明用户可感知的改进。',
    '4. 分类含义：feat=新功能，improve=优化，fix=修复，perf=性能，style=界面，docs=说明，manual=公告。',
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents: [{ role: 'user', parts: [{ text: promptInput }] }],
          generationConfig: {
            temperature: 0.35,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(
        `[sync-changelog] Gemini 请求失败 HTTP ${res.status} (model=${model}):`,
        errText.slice(0, 400)
      );
      return null;
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!rawText) {
      console.error('[sync-changelog] Gemini 返回内容为空');
      return null;
    }

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error('[sync-changelog] Gemini 未返回合法 JSON:', rawText.slice(0, 300));
      return null;
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      title?: unknown;
      category?: unknown;
      bullets?: unknown;
    };

    const title = stripSensitiveRepoInfo(String(parsed.title || '')).slice(0, 60);
    const category = options.category
      ? normalizeCategory(options.category)
      : normalizeCategory(String(parsed.category || (options.isManual ? 'manual' : 'improve')));
    const rawBullets = Array.isArray(parsed.bullets) ? parsed.bullets : [];
    const bullets = rawBullets
      .map((item) => stripSensitiveRepoInfo(String(item || '')))
      .map((item) => item.replace(/^[•\-*·\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, MAX_BULLET_COUNT);

    if (!title || bullets.length === 0) {
      console.error('[sync-changelog] Gemini 润色结果缺少标题或要点');
      return null;
    }

    return {
      title,
      category,
      bullets,
      content: bullets.map((b) => `• ${b}`).join('\n'),
      aiPolished: true,
    };
  } catch (err) {
    console.error('[sync-changelog] Gemini 调用异常:', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isValidDiscordWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const hostOk =
      parsed.hostname === 'discord.com' ||
      parsed.hostname === 'discordapp.com' ||
      parsed.hostname === 'ptb.discord.com' ||
      parsed.hostname === 'canary.discord.com';
    return hostOk && parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}

async function sendDiscordEmbed(entry: PolishedEntry, version?: string): Promise<boolean> {
  const webhookUrl = (Deno.env.get('DISCORD_CHANGELOG_WEBHOOK_URL') || '').trim();
  if (!webhookUrl || !isValidDiscordWebhookUrl(webhookUrl)) {
    console.warn('[sync-changelog] DISCORD_CHANGELOG_WEBHOOK_URL 未配置或格式无效');
    return false;
  }

  const meta = CATEGORY_META[entry.category] || CATEGORY_META.improve;
  const safeTitle = stripSensitiveRepoInfo(entry.title).slice(0, 200);
  const safeDesc = entry.bullets
    .map((b) => `• ${stripSensitiveRepoInfo(b)}`)
    .filter((b) => b.length > 2)
    .join('\n')
    .slice(0, 3800);

  const fields: Array<{ name: string; value: string; inline: boolean }> = [
    { name: '分类', value: `${meta.emoji} ${meta.label}`, inline: true },
  ];
  if (version) {
    fields.push({ name: '版本', value: `v${version.replace(/^v/i, '')}`, inline: true });
  }

  const payload = {
    username: '万物阁更新日志',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `${meta.emoji} ${safeTitle}`,
        description: safeDesc || '体验优化与常规更新。',
        color: meta.color,
        fields,
        footer: { text: DISCORD_EMBED_FOOTER },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[sync-changelog] Discord 推送失败 HTTP ${res.status}:`, errText.slice(0, 300));
    }
    return res.ok;
  } catch (err) {
    console.error('[sync-changelog] Discord 推送异常:', err);
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonRes(req, { error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonRes(req, { error: 'Server configuration missing' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 鉴权：允许自定义 Secret Header（GitHub Actions）或管理员 JWT（后台手动发布）
  const expectedSecret = (Deno.env.get('CHANGELOG_SYNC_SECRET') || '').trim();
  const headerSecret = (req.headers.get('x-changelog-secret') || '').trim();
  const authHeader = (req.headers.get('Authorization') || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  let authorized = false;
  let authSource: 'webhook' | 'admin' = 'webhook';

  if (expectedSecret && headerSecret && timingSafeEqualStr(headerSecret, expectedSecret)) {
    authorized = true;
    authSource = 'webhook';
  } else if (expectedSecret && bearerToken && timingSafeEqualStr(bearerToken, expectedSecret)) {
    authorized = true;
    authSource = 'webhook';
  } else if (bearerToken) {
    const { data: userData, error: userErr } = await adminClient.auth.getUser(bearerToken);
    if (!userErr && userData?.user?.id) {
      const uid = userData.user.id;
      const { data: isAdminRpc } = await adminClient.rpc('is_app_admin', { p_user_id: uid });
      if (isAdminRpc === true) {
        authorized = true;
        authSource = 'admin';
      } else {
        const { data: profile } = await adminClient
          .from('profiles')
          .select('role')
          .eq('id', uid)
          .maybeSingle();
        const role = String(profile?.role || '').toLowerCase();
        if (role === 'admin' || role === 'super_admin' || role === 'owner') {
          authorized = true;
          authSource = 'admin';
        }
      }
    }
  }

  if (!authorized) {
    return jsonRes(req, { error: 'Unauthorized' }, 401);
  }

  let body: IncomingRequestBody;
  try {
    body = (await req.json()) as IncomingRequestBody;
  } catch {
    return jsonRes(req, { error: 'Invalid JSON payload' }, 400);
  }

  const isManual =
    authSource === 'admin' && body.source !== 'auto' && !Array.isArray(body.commits);
  const version = sanitizeVersion(body.version);
  const rawLines = Array.isArray(body.commits)
    ? extractCommitMessages(body.commits)
    : stripSensitiveRepoInfo(String(body.content || ''))
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

  const rawTitle = stripSensitiveRepoInfo(String(body.title || '')).slice(0, 80);

  if (rawLines.length === 0 && !rawTitle) {
    return jsonRes(req, { ok: true, skipped: true, reason: 'No public update notes found' });
  }

  // 计算不可反查的幂等去重键（防止重复推送到 changelogs 和 Discord）
  const rawDedupSeed =
    typeof body.dedupKey === 'string' && body.dedupKey.trim()
      ? body.dedupKey.trim()
      : `${isManual ? 'manual' : 'auto'}::${version || ''}::${rawTitle}::${rawLines.join('|')}`;
  const dedupKey = await sha256Opaque(rawDedupSeed);

  const { data: existingRow } = await adminClient
    .from('changelogs')
    .select('id, title, commit_type, discord_synced_at')
    .eq('dedup_key', dedupKey)
    .maybeSingle();

  if (existingRow) {
    return jsonRes(req, {
      ok: true,
      duplicate: true,
      id: existingRow.id,
      discordSynced: Boolean(existingRow.discord_synced_at),
    });
  }

  // AI 美化 + 严格二次脱敏（失败或未配置时自动降级为安全的本地脱敏摘要）
  let entry: PolishedEntry | null = null;
  if (!body.skipAi) {
    entry = await polishWithGemini(rawLines.length > 0 ? rawLines : [rawTitle], {
      title: rawTitle || undefined,
      category: body.category,
      version,
      isManual,
    });
  }
  if (!entry) {
    entry = buildFallbackEntry(rawLines.length > 0 ? rawLines : [rawTitle], {
      title: rawTitle || undefined,
      category: body.category,
      version,
      isManual,
    });
  }

  const { data: inserted, error: insertError } = await adminClient
    .from('changelogs')
    .insert({
      type: isManual ? 'notice' : 'release',
      title: entry.title,
      content: entry.content,
      bullets: entry.bullets,
      commit_type: entry.category,
      version: version || null,
      source: isManual ? 'admin' : 'auto',
      ai_polished: entry.aiPolished,
      dedup_key: dedupKey,
      author: '万物阁团队',
    })
    .select('id, title, content, bullets, commit_type, version, ai_polished, created_at')
    .single();

  if (insertError) {
    console.error('[sync-changelog] 写入 changelogs 失败:', insertError);
    return jsonRes(req, { error: 'Failed to store changelog entry' }, 500);
  }

  let discordSynced = false;
  if (!body.skipDiscord) {
    discordSynced = await sendDiscordEmbed(entry, version);
    if (discordSynced && inserted?.id) {
      await adminClient
        .from('changelogs')
        .update({ discord_synced_at: new Date().toISOString() })
        .eq('id', inserted.id);
    }
  }

  return jsonRes(req, {
    ok: true,
    duplicate: false,
    discordSynced,
    aiPolished: entry.aiPolished,
    entry: inserted,
  });
});