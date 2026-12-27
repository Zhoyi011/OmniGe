// client/src/utils/personaNumber.ts
// 全局唯一的角色编号判定与格式化工具
// 核心规则：原创角色（含原创 AI 角色）不显示编号；非原创角色（公开角色 / 基于公开角色的 AI）按既有规则显示 #N

export interface PersonaNumberInput {
  name?: string | null;
  displayName?: string | null;
  category?: 'public' | 'original' | 'ai' | string | null;
  roleMode?: 'normal' | 'oc' | string | null;
  role_mode?: 'normal' | 'oc' | string | null;
  aiOrigin?: 'public' | 'original' | string | null;
  ai_origin?: 'public' | 'original' | string | null;
  isAi?: boolean | null;
  instanceNumber?: number | string | null;
  instance_number?: number | string | null;
  sameNameNumber?: number | string | null;
  same_name_number?: number | string | null;
}

/**
 * 判断某角色是否为原创角色（原创角色与原创来源 AI 均免编号）。
 */
export function isOriginalPersona(input?: PersonaNumberInput | null): boolean {
  if (!input) return false;
  const rawCategory = String(input.category || '').trim().toLowerCase();
  const rawRoleMode = String(input.roleMode ?? input.role_mode ?? '').trim().toLowerCase();
  const rawAiOrigin = String(input.aiOrigin ?? input.ai_origin ?? '').trim().toLowerCase();
  const isAi = Boolean(input.isAi || rawCategory === 'ai');

  if (rawCategory === 'original') return true;
  if (rawRoleMode === 'oc' && !isAi) return true;
  if (isAi) {
    // AI 角色仅当 aiOrigin === 'public' 时才属于非原创（带编号），其余均按原创免编号处理
    if (rawAiOrigin === 'public') return false;
    if (rawAiOrigin === 'original') return true;
    // 若未明确标注 aiOrigin 但也没有公开编号，默认免编号避免误伤原创 AI
    return true;
  }
  return rawRoleMode === 'oc';
}

/**
 * 解析角色应该显示的正整数编号；若为原创角色或无有效编号则返回 null。
 */
export function resolvePersonaNumber(input?: PersonaNumberInput | null): number | null {
  if (!input) return null;
  if (isOriginalPersona(input)) return null;

  const raw =
    input.instanceNumber ??
    input.instance_number ??
    input.sameNameNumber ??
    input.same_name_number ??
    null;

  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

/**
 * 返回应显示在文本中的编号后缀，如 "#2"；原创角色或无编号返回 ""。
 */
export function formatPersonaNumberBadge(input?: PersonaNumberInput | null): string {
  const num = resolvePersonaNumber(input);
  return num ? `#${num}` : '';
}

/**
 * 是否应显示编号（等价于 resolvePersonaNumber(input) !== null）。
 */
export function shouldShowPersonaNumber(input?: PersonaNumberInput | null): boolean {
  return resolvePersonaNumber(input) !== null;
}

function cleanPersonaLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  return lower === 'null' || lower === 'undefined' ? '' : trimmed;
}

/**
 * 格式化带编号的角色显示名（防重复叠加 #N；原创角色绝不追加编号）。
 * 例如：
 * - 非原创 { name: '白昼', category: 'public', instanceNumber: 2 } -> '白昼 #2'
 * - 非原创 { name: '白昼 #2', category: 'public', instanceNumber: 2 } -> '白昼 #2'
 * - 原创 { name: '阿星', category: 'original', instanceNumber: 3 } -> '阿星'
 * - 公开 AI { name: '未明', category: 'ai', aiOrigin: 'public', instanceNumber: 1 } -> '未明 #1'
 * - 原创 AI { name: '小雾', category: 'ai', aiOrigin: 'original', instanceNumber: 4 } -> '小雾'
 */
export function formatPersonaNameWithNumber(
  input?: PersonaNumberInput | null,
  fallbackName = '旅人'
): string {
  const safeFallback = cleanPersonaLabel(fallbackName) || '旅人';
  const baseName =
    cleanPersonaLabel(input?.displayName) || cleanPersonaLabel(input?.name) || safeFallback;
  const num = resolvePersonaNumber(input);
  if (!num) return baseName;
  // 避免重复拼接 #N
  if (new RegExp(`#${num}(?:$|\\s)`).test(baseName)) {
    return baseName;
  }
  return `${baseName} #${num}`;
}

/**
 * 从 Supabase metadata/persona 对象安全组装 PersonaNumberInput 并格式化名称。
 */
export function formatMessageSenderWithNumber(params: {
  persona?: PersonaNumberInput | null;
  metadata?: Record<string, unknown> | null;
  isAiReply?: boolean;
  fallbackName?: string;
}): string {
  const p = params.persona || null;
  const meta = params.metadata && typeof params.metadata === 'object' ? params.metadata : {};
  const isAi = Boolean(params.isAiReply || meta.isAiReply || p?.isAi || p?.category === 'ai');

  const merged: PersonaNumberInput = {
    name: cleanPersonaLabel(p?.name) || (isAi ? cleanPersonaLabel(meta.aiPersonaName) : '') || cleanPersonaLabel(meta.personaName) || null,
    displayName:
      cleanPersonaLabel(p?.displayName) ||
      (isAi ? cleanPersonaLabel(meta.aiPersonaName) : '') ||
      cleanPersonaLabel(meta.personaDisplayName) ||
      cleanPersonaLabel(meta.personaName) ||
      null,
    category: isAi
      ? 'ai'
      : p?.category ?? (typeof meta.personaCategory === 'string' ? meta.personaCategory : null),
    roleMode:
      p?.roleMode ??
      p?.role_mode ??
      (typeof meta.personaRoleMode === 'string' ? meta.personaRoleMode : null),
    aiOrigin:
      p?.aiOrigin ??
      p?.ai_origin ??
      (typeof meta.personaAiOrigin === 'string' ? meta.personaAiOrigin : null),
    isAi,
    instanceNumber:
      p?.instanceNumber ??
      p?.instance_number ??
      (typeof meta.personaInstanceNumber === 'number' || typeof meta.personaInstanceNumber === 'string'
        ? meta.personaInstanceNumber
        : null),
    sameNameNumber: p?.sameNameNumber ?? p?.same_name_number ?? null,
  };

  return formatPersonaNameWithNumber(
    merged,
    cleanPersonaLabel(params.fallbackName) || (isAi ? 'AI 伙伴' : '旅人')
  );
}
