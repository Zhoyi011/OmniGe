// client/src/utils/usernameHelpers.ts
// 用户名格式规范、归一化、登录账号识别与错误文案映射（与数据库约束和 Edge Function 保持一致）

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
export const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,20}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INVALID_CHAR_REGEX = /[^a-zA-Z0-9._-]/g;
const CHINESE_CHAR_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/;
const WHITESPACE_REGEX = /\s/;

export interface UsernameValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export interface InvalidUsernameInputCheck {
  hasInvalid: boolean;
  sanitized: string;
  reason?: string;
}

export type LoginIdentifierResult =
  | { kind: 'empty'; value: ''; error: string }
  | { kind: 'email'; value: string }
  | { kind: 'username'; value: string }
  | { kind: 'invalid'; value: string; error: string };

/**
 * 归一化用户名（去首尾空白并转小写，用于唯一性比对与登录查询）
 */
export function normalizeUsername(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

/**
 * 检测并过滤实时输入中的非法字符（用于阻止输入中文、空格或不支持的符号）
 */
export function filterUsernameInput(raw: string): InvalidUsernameInputCheck {
  const input = String(raw || '');
  const hasInvalid = /[^a-zA-Z0-9._-]/.test(input);
  const sanitized = input.replace(INVALID_CHAR_REGEX, '').slice(0, USERNAME_MAX_LENGTH);

  if (!hasInvalid) {
    return { hasInvalid: false, sanitized };
  }

  let reason = '仅允许英文字母（a-z, A-Z）、数字（0-9）以及 . _ - 符号';
  if (CHINESE_CHAR_REGEX.test(input)) {
    reason = '用户名不支持中文，仅允许英文字母、数字及 . _ - 符号';
  } else if (WHITESPACE_REGEX.test(input)) {
    reason = '用户名不支持空格，仅允许英文字母、数字及 . _ - 符号';
  }

  return { hasInvalid: true, sanitized, reason };
}

/**
 * 严格校验用户名格式（3-20 位，仅限英文字母、数字及 . _ -）
 */
export function validateUsername(raw: string): UsernameValidationResult {
  const trimmed = String(raw || '').trim();
  const normalized = trimmed.toLowerCase();

  if (!trimmed) {
    return {
      valid: false,
      normalized,
      error: '请输入用户名',
    };
  }
  if (CHINESE_CHAR_REGEX.test(trimmed)) {
    return {
      valid: false,
      normalized,
      error: '用户名不支持中文，仅允许英文字母、数字及 . _ - 符号',
    };
  }
  if (WHITESPACE_REGEX.test(trimmed)) {
    return {
      valid: false,
      normalized,
      error: '用户名不支持空格，仅允许英文字母、数字及 . _ - 符号',
    };
  }
  if (/[^a-zA-Z0-9._-]/.test(trimmed)) {
    return {
      valid: false,
      normalized,
      error: '用户名仅允许英文字母（a-z, A-Z）、数字（0-9）以及 . _ - 符号',
    };
  }
  if (trimmed.length < USERNAME_MIN_LENGTH) {
    return {
      valid: false,
      normalized,
      error: `用户名长度至少为 ${USERNAME_MIN_LENGTH} 位`,
    };
  }
  if (trimmed.length > USERNAME_MAX_LENGTH) {
    return {
      valid: false,
      normalized,
      error: `用户名长度最多为 ${USERNAME_MAX_LENGTH} 位`,
    };
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return {
      valid: false,
      normalized,
      error: '用户名格式不正确，请使用 3-20 位英文字母、数字或 . _ -',
    };
  }

  return { valid: true, normalized };
}

/**
 * 判断输入是否为邮箱格式
 */
export function isEmailIdentifier(raw: string): boolean {
  return EMAIL_REGEX.test(String(raw || '').trim());
}

/**
 * 自动识别登录输入框内容为「邮箱」或「用户名」
 */
export function classifyLoginIdentifier(raw: string): LoginIdentifierResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { kind: 'empty', value: '', error: '请输入邮箱地址或用户名' };
  }
  if (trimmed.includes('@')) {
    if (!EMAIL_REGEX.test(trimmed)) {
      return { kind: 'invalid', value: trimmed, error: '请输入有效的邮箱地址或用户名' };
    }
    return { kind: 'email', value: trimmed.toLowerCase() };
  }
  const usernameCheck = validateUsername(trimmed);
  if (!usernameCheck.valid) {
    return {
      kind: 'invalid',
      value: trimmed,
      error: usernameCheck.error || '请输入有效的邮箱地址或用户名',
    };
  }
  return { kind: 'username', value: usernameCheck.normalized };
}

/**
 * 将数据库约束错误映射为用户友好的提示文案
 */
export function mapUsernameDbError(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const rec = err as { code?: string; message?: string; details?: string };
  const code = String(rec.code || '');
  const msg = `${rec.message || ''} ${rec.details || ''}`.toLowerCase();

  if (
    code === '23505' ||
    msg.includes('idx_profiles_username_lower_unique') ||
    msg.includes('profiles_username_key') ||
    (msg.includes('duplicate key') && msg.includes('username'))
  ) {
    return '该用户名已被占用，请更换其他用户名';
  }
  if (
    code === '23514' &&
    (msg.includes('chk_profiles_username_format') || msg.includes('username'))
  ) {
    return '用户名仅允许 3-20 位英文字母、数字以及 . _ - 符号';
  }
  return null;
}

/**
 * 从邮箱前缀安全生成符合规范的默认用户名（仅当注册未填写用户名时用于兼容回退）
 */
export function deriveFallbackUsernameFromEmail(email: string): string {
  const prefix = String(email || '')
    .split('@')[0]
    .replace(INVALID_CHAR_REGEX, '')
    .slice(0, USERNAME_MAX_LENGTH);
  if (prefix.length >= USERNAME_MIN_LENGTH) {
    return prefix;
  }
  const padded = `${prefix || 'user'}_${Math.random().toString(36).slice(2, 6)}`;
  return padded.replace(INVALID_CHAR_REGEX, '').slice(0, USERNAME_MAX_LENGTH);
}
