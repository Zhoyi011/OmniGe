// client/src/utils/personaManagementHelpers.ts
// 角色管理权限判定、编号制识别、申诉字段清洗（严格保留 signature 个性签名）纯函数模块

export type PersonaCategory = 'public' | 'original' | 'ai';
export type PersonaAiOrigin = 'public' | 'original' | null;

export interface ManageablePersonaLike {
  _id?: string;
  userId?: string | null;
  name?: string;
  displayName?: string;
  description?: string;
  bio?: string;
  signature?: string;
  title?: string;
  avatar?: string;
  category?: PersonaCategory;
  roleMode?: 'normal' | 'oc';
  aiOrigin?: PersonaAiOrigin;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
  tags?: string[];
  isPublic?: boolean;
  speechStyleConfig?: object;
}

export interface PersonaAppealProposedChanges {
  name?: string;
  displayName?: string;
  description?: string;
  bio?: string;
  title?: string;
  avatar?: string;
  category?: PersonaCategory;
  aiOrigin?: PersonaAiOrigin;
  tags?: string[];
  isPublic?: boolean;
  speechStyleConfig?: Record<string, unknown>;
  /** 严禁写入数据库申诉同步的字段（仅供类型守卫与清洗） */
  signature?: string;
}

/** 判定平台角色是否为 super_admin / superadmin / owner */
export function isPlatformSuperAdminOrOwner(role?: string | null): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'owner' || normalized === 'super_admin' || normalized === 'superadmin';
}

/** 判定当前用户是否可编辑/删除指定角色（仅平台 super_admin/owner 或角色拥有者本人） */
export function canManagePersona(params: {
  userRole?: string | null;
  currentUserId?: string | null;
  personaUserId?: string | null;
}): boolean {
  if (!params.currentUserId) return false;
  if (isPlatformSuperAdminOrOwner(params.userRole)) return true;
  if (!params.personaUserId) return false;
  return String(params.currentUserId) === String(params.personaUserId);
}

/** 判定是否为编号制角色（公开角色 或 公开衍生 AI 角色，或携带有效实例编号） */
export function isNumberedPersona(persona?: ManageablePersonaLike | null): boolean {
  if (!persona) return false;
  if (persona.category === 'public') return true;
  if (persona.category === 'ai' && persona.aiOrigin === 'public') return true;
  if (typeof persona.instanceNumber === 'number' && persona.instanceNumber > 0) return true;
  return false;
}

/** 格式化包含编号的角色标签，用于弹窗提示与系统邮箱通知 */
export function formatPersonaLabelWithNumber(persona?: ManageablePersonaLike | null): string {
  const baseName = String(persona?.displayName || persona?.name || '未命名角色').trim() || '未命名角色';
  if (isNumberedPersona(persona)) {
    const num = persona?.instanceNumber ?? persona?.sameNameNumber;
    if (typeof num === 'number' && num > 0) {
      return `${baseName} #${num}`;
    }
  }
  return baseName;
}

/**
 * 严格从申诉建议修改对象中剔除 signature（个性签名）以及只读系统字段。
 * 确保申诉提交与管理员同意两条路径均绝不会覆盖原角色个性签名。
 */
export function stripSignatureFromAppealChanges(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const forbiddenKeys = new Set([
    'signature',
    'id',
    '_id',
    'user_id',
    'userId',
    'status',
    'instance_number',
    'instanceNumber',
    'same_name_number',
    'sameNameNumber',
    'guardian_value',
    'guardianValue',
    'level',
    'exp',
  ]);

  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw || {})) {
    if (forbiddenKeys.has(key)) continue;
    if (value === undefined) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

/**
 * 将审核通过的申诉变更应用到原角色对象（纯函数，用于预览与单元测试），
 * 强制保留原 signature（个性签名）字段不变。
 */
export function applyAppealChangesPreservingSignature<T extends ManageablePersonaLike>(
  original: T,
  proposed: Record<string, unknown>
): T {
  const sanitized = stripSignatureFromAppealChanges(proposed);
  const next: T = { ...original };

  if (typeof sanitized.name === 'string' && sanitized.name.trim()) {
    next.name = sanitized.name.trim();
  }
  if (typeof sanitized.displayName === 'string' && sanitized.displayName.trim()) {
    next.displayName = sanitized.displayName.trim();
  }
  if (typeof sanitized.display_name === 'string' && sanitized.display_name.trim()) {
    next.displayName = sanitized.display_name.trim();
  }
  if (typeof sanitized.description === 'string') {
    next.description = sanitized.description;
  }
  if (typeof sanitized.bio === 'string') {
    next.bio = sanitized.bio;
  }
  if (typeof sanitized.title === 'string') {
    next.title = sanitized.title;
  }
  if (typeof sanitized.avatar === 'string') {
    next.avatar = sanitized.avatar;
  }
  if (typeof sanitized.avatar_url === 'string') {
    next.avatar = sanitized.avatar_url;
  }
  if (
    sanitized.category === 'public' ||
    sanitized.category === 'original' ||
    sanitized.category === 'ai'
  ) {
    next.category = sanitized.category;
    next.roleMode = sanitized.category === 'original' ? 'oc' : 'normal';
    if (sanitized.category !== 'ai') {
      next.aiOrigin = null;
    }
  }
  if (next.category === 'ai') {
    const rawOrigin = sanitized.aiOrigin ?? sanitized.ai_origin;
    if (rawOrigin === 'public' || rawOrigin === 'original') {
      next.aiOrigin = rawOrigin;
    }
  }
  if (Array.isArray(sanitized.tags)) {
    next.tags = sanitized.tags.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof sanitized.isPublic === 'boolean') {
    next.isPublic = sanitized.isPublic;
  } else if (typeof sanitized.is_public === 'boolean') {
    next.isPublic = sanitized.is_public;
  }
  if (
    sanitized.speechStyleConfig &&
    typeof sanitized.speechStyleConfig === 'object' &&
    !Array.isArray(sanitized.speechStyleConfig)
  ) {
    next.speechStyleConfig = {
      ...(original.speechStyleConfig || {}),
      ...(sanitized.speechStyleConfig as Record<string, unknown>),
    };
  } else if (
    sanitized.speech_style_config &&
    typeof sanitized.speech_style_config === 'object' &&
    !Array.isArray(sanitized.speech_style_config)
  ) {
    next.speechStyleConfig = {
      ...(original.speechStyleConfig || {}),
      ...(sanitized.speech_style_config as Record<string, unknown>),
    };
  }

  // 强制保持原个性签名不变
  next.signature = original.signature;

  return next;
}

/** 构造删除二次确认框的影响提示条目 */
export function buildPersonaDeleteImpactSummary(persona?: ManageablePersonaLike | null): string[] {
  const label = formatPersonaLabelWithNumber(persona);
  const items: string[] = [];
  if (isNumberedPersona(persona)) {
    items.push(`「${label}」属于编号制角色，删除后将通过邮件箱向相关受影响用户发送通知。`);
  } else {
    items.push(`「${label}」将被永久移除且无法恢复。`);
  }
  items.push('若该角色存在于任何群聊中，系统会先在群聊内发布安全提示，随后彻底清理该角色在群聊中的全部成员与消息痕迹（不影响其他正常成员）。');
  items.push('删除后，通过旧链接访问该角色主页将统一显示「当前角色已被删除」。');
  return items;
}
