// client/src/utils/patActions.ts
// 纯逻辑模块：拍一拍预设动作、自订动作（上限 50 条）校验、增删改排序、模板渲染

export const MAX_CUSTOM_PAT_ACTIONS = 50;
export const MAX_PAT_NAME_LENGTH = 16;
export const MAX_PAT_TEMPLATE_LENGTH = 80;

export interface PatActionItem {
  id: string;
  icon: string;
  name: string;
  /** 支持占位符 {actor}（发起方）与 {target}（对方），也可使用旧版 “你” / “对方” 语义 */
  pattern: string;
  isCustom?: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export const PAT_EMOJI_OPTIONS: readonly string[] = [
  '👋', '🤗', '✨', '💫', '🫧', '🍵', '🌸', '🐾',
  '🎧', '💌', '🫶', '☕', '🌙', '⭐', '🔥', '🎉',
  '😆', '🥺', '🫡', '🤍', '🪶', '🍃', '🔔', '💐',
];

export const DEFAULT_PAT_ACTIONS: readonly PatActionItem[] = [
  { id: 'preset-head', icon: '👋', name: '轻拍头顶', pattern: '{actor} 轻轻拍了拍 {target} 的头', isCustom: false, sortOrder: 0 },
  { id: 'preset-shoulder', icon: '🤝', name: '拍拍肩膀', pattern: '{actor} 拍了拍 {target} 的肩膀', isCustom: false, sortOrder: 1 },
  { id: 'preset-poke', icon: '👉', name: '戳一戳', pattern: '{actor} 偷偷戳了戳 {target} 的脸颊', isCustom: false, sortOrder: 2 },
  { id: 'preset-hug', icon: '🤗', name: '抱抱', pattern: '{actor} 给了 {target} 一个温暖的抱抱', isCustom: false, sortOrder: 3 },
  { id: 'preset-tea', icon: '🍵', name: '递杯热茶', pattern: '{actor} 笑着给 {target} 递了一杯热茶', isCustom: false, sortOrder: 4 },
  { id: 'preset-star', icon: '✨', name: '撒点星光', pattern: '{actor} 朝 {target} 撒了一把星光', isCustom: false, sortOrder: 5 },
  { id: 'preset-nudge', icon: '🔔', name: '摇摇铃铛', pattern: '{actor} 在 {target} 耳边轻摇了摇铃铛', isCustom: false, sortOrder: 6 },
  { id: 'preset-paw', icon: '🐾', name: '蹭一下', pattern: '{actor} 像小猫一样轻轻蹭了蹭 {target}', isCustom: false, sortOrder: 7 },
  { id: 'preset-flower', icon: '🌸', name: '送朵小花', pattern: '{actor} 顺手别了一朵小花在 {target} 耳后', isCustom: false, sortOrder: 8 },
  { id: 'preset-cheer', icon: '🎉', name: '击掌鼓气', pattern: '{actor} 和 {target} 击了个掌，干劲满满', isCustom: false, sortOrder: 9 },
  { id: 'preset-blanket', icon: '🌙', name: '盖好被角', pattern: '{actor} 替 {target} 轻轻掖了掖被角', isCustom: false, sortOrder: 10 },
  { id: 'preset-wave', icon: '🫶', name: '隔空比心', pattern: '{actor} 对着 {target} 隔空比了个心', isCustom: false, sortOrder: 11 },
];

export interface PatValidationResult {
  ok: boolean;
  error?: string;
}

export function normalizePatOrder(items: readonly PatActionItem[]): PatActionItem[] {
  return [...items]
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((item, idx) => ({
      ...item,
      isCustom: true,
      sortOrder: idx,
    }));
}

export function validatePatActionInput(input: {
  name: string;
  pattern: string;
  icon?: string;
}): PatValidationResult {
  const name = input.name.trim();
  const pattern = input.pattern.trim();
  if (!name) {
    return { ok: false, error: '请输入动作名称' };
  }
  if (name.length > MAX_PAT_NAME_LENGTH) {
    return { ok: false, error: `动作名称不能超过 ${MAX_PAT_NAME_LENGTH} 个字` };
  }
  if (!pattern) {
    return { ok: false, error: '请输入动作句式模板' };
  }
  if (pattern.length > MAX_PAT_TEMPLATE_LENGTH) {
    return { ok: false, error: `动作句式不能超过 ${MAX_PAT_TEMPLATE_LENGTH} 个字` };
  }
  return { ok: true };
}

const PAT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 解析拍一拍发起方名称：
 * 仅使用角色名/显式安全名称，严禁回退至账号 username 或邮箱地址。
 */
export function resolveSafePatActorName(params: {
  explicitActorName?: string | null;
  personaName?: string | null;
  blockedAccountNames?: Array<string | null | undefined>;
  fallback?: string;
}): string {
  const safeFallback = (params.fallback || '你').trim() || '你';
  const blockedSet = new Set(
    (params.blockedAccountNames || [])
      .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
      .filter(Boolean)
  );

  for (const candidate of [params.explicitActorName, params.personaName]) {
    if (typeof candidate !== 'string') continue;
    const cleaned = candidate.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (lower === 'null' || lower === 'undefined') continue;
    if (PAT_EMAIL_PATTERN.test(cleaned)) continue;
    if (blockedSet.has(lower)) continue;
    return cleaned;
  }

  return safeFallback;
}

/**
 * 将模板中的占位符替换为实际发起方与目标方名称。
 * 兼容 {actor}/{target}、{我}/{对方}，若未包含任何占位符则自动拼接为 "{actor} {pattern} {target}"。
 */
export function renderPatText(
  pattern: string,
  actorName: string,
  targetName: string
): string {
  const actor = (actorName || '你').trim() || '你';
  const target = (targetName || '对方').trim() || '对方';
  const raw = (pattern || '{actor} 拍了拍 {target}').trim();

  const hasActorToken = /\{(actor|sender|me|发起方|我)\}/i.test(raw);
  const hasTargetToken = /\{(target|receiver|other|对方|目标)\}/i.test(raw);

  if (hasActorToken || hasTargetToken) {
    return raw
      .replace(/\{(actor|sender|me|发起方|我)\}/gi, actor)
      .replace(/\{(target|receiver|other|对方|目标)\}/gi, target)
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  return `${actor} ${raw} ${target}`.replace(/\s{2,}/g, ' ').trim();
}

export function sanitizeCustomPatActions(raw: unknown): PatActionItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: PatActionItem[] = [];

  for (let i = 0; i < raw.length && valid.length < MAX_CUSTOM_PAT_ACTIONS; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name = String(obj.name || '').trim().slice(0, MAX_PAT_NAME_LENGTH);
    const pattern = String(obj.pattern || '').trim().slice(0, MAX_PAT_TEMPLATE_LENGTH);
    if (!name || !pattern) continue;

    let id = String(obj.id || '').trim();
    if (!id || seen.has(id)) {
      id = `custom-pat-${i}-${name}`;
    }
    seen.add(id);

    const icon = String(obj.icon || '✨').trim().slice(0, 8) || '✨';
    const sortOrder = Number.isFinite(Number(obj.sortOrder)) ? Number(obj.sortOrder) : i;
    valid.push({
      id,
      icon,
      name,
      pattern,
      isCustom: true,
      sortOrder,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    });
  }

  return normalizePatOrder(valid);
}

export function addCustomPatAction(
  existing: readonly PatActionItem[],
  draft: { icon?: string; name: string; pattern: string },
  idFactory: () => string = () =>
    `pat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
  nowIso: string = new Date().toISOString()
): { ok: true; items: PatActionItem[]; created: PatActionItem } | { ok: false; error: string } {
  if (existing.length >= MAX_CUSTOM_PAT_ACTIONS) {
    return {
      ok: false,
      error: `自订拍一拍动作最多只能保存 ${MAX_CUSTOM_PAT_ACTIONS} 条，请先删除旧词条后再新增`,
    };
  }
  const check = validatePatActionInput(draft);
  if (!check.ok) {
    return { ok: false, error: check.error || '输入内容无效' };
  }

  const created: PatActionItem = {
    id: idFactory(),
    icon: (draft.icon || '✨').trim() || '✨',
    name: draft.name.trim(),
    pattern: draft.pattern.trim(),
    isCustom: true,
    sortOrder: existing.length,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    items: normalizePatOrder([...existing, created]),
    created,
  };
}

export function updateCustomPatAction(
  existing: readonly PatActionItem[],
  id: string,
  draft: { icon?: string; name: string; pattern: string },
  nowIso: string = new Date().toISOString()
): { ok: true; items: PatActionItem[]; updated: PatActionItem } | { ok: false; error: string } {
  const idx = existing.findIndex((item) => item.id === id);
  if (idx === -1) {
    return { ok: false, error: '未找到要编辑的动作' };
  }
  const check = validatePatActionInput(draft);
  if (!check.ok) {
    return { ok: false, error: check.error || '输入内容无效' };
  }

  const updated: PatActionItem = {
    ...existing[idx],
    icon: (draft.icon || existing[idx].icon || '✨').trim() || '✨',
    name: draft.name.trim(),
    pattern: draft.pattern.trim(),
    isCustom: true,
    updatedAt: nowIso,
  };
  const next = [...existing];
  next[idx] = updated;
  return { ok: true, items: normalizePatOrder(next), updated };
}

function reindexPatOrder(items: readonly PatActionItem[]): PatActionItem[] {
  return items.map((item, idx) => ({
    ...item,
    isCustom: true,
    sortOrder: idx,
  }));
}

export function deleteCustomPatAction(
  existing: readonly PatActionItem[],
  id: string
): PatActionItem[] {
  return reindexPatOrder(normalizePatOrder(existing).filter((item) => item.id !== id));
}

export function moveCustomPatAction(
  existing: readonly PatActionItem[],
  id: string,
  direction: 'up' | 'down'
): PatActionItem[] {
  const ordered = normalizePatOrder(existing);
  const idx = ordered.findIndex((item) => item.id === id);
  if (idx === -1) return ordered;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= ordered.length) return ordered;

  const swapped = [...ordered];
  const [moved] = swapped.splice(idx, 1);
  swapped.splice(targetIdx, 0, moved);
  return reindexPatOrder(swapped);
}

/** 根据发起方与目标方信息，构造给 AI 角色的拍一拍提示文本（用于触发 AI 自然回应） */
export function buildAiPatPrompt(params: {
  actorName: string;
  targetName: string;
  patText: string;
}): string {
  return `（动作互动：${params.patText}。${params.actorName} 刚才在群里拍了拍你，请以「${params.targetName}」的身份自然、简短地回应一下这个动作互动。）`;
}
