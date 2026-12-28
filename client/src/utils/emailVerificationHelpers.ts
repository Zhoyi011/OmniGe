// client/src/utils/emailVerificationHelpers.ts
// 邮箱未验证（Email not confirmed）识别、OTP 格式校验与错误分类纯函数

import { EMAIL_REGEX } from './usernameHelpers';

export const EMAIL_OTP_MIN_LENGTH = 6;
export const EMAIL_OTP_MAX_LENGTH = 12;
export const DEFAULT_OTP_RESEND_COOLDOWN_SECONDS = 60;

export interface EmailNotConfirmedAuthErrorOptions {
  email?: string;
  identifierKind?: 'email' | 'username';
  cause?: unknown;
}

/**
 * 标记账号邮箱尚未完成验证（Email not confirmed）的受控认证错误，
 * 供登录页与维护弹窗直接切入 OTP 自助确认闭环。
 */
export class EmailNotConfirmedAuthError extends Error {
  readonly code = 'EMAIL_NOT_CONFIRMED';
  readonly email?: string;
  readonly identifierKind?: 'email' | 'username';

  constructor(message: string, options: EmailNotConfirmedAuthErrorOptions = {}) {
    super(message);
    this.name = 'EmailNotConfirmedAuthError';
    if (options.email && options.email.trim()) {
      this.email = options.email.trim().toLowerCase();
    }
    if (options.identifierKind) {
      this.identifierKind = options.identifierKind;
    }
    if (options.cause !== undefined && 'cause' in Error.prototype) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

function readErrorFields(err: unknown): {
  status?: number;
  code: string;
  message: string;
} {
  if (typeof err === 'string') {
    return { code: '', message: err.trim().toLowerCase() };
  }
  if (!err || typeof err !== 'object') {
    return { code: '', message: '' };
  }
  const rec = err as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
    error?: unknown;
    msg?: unknown;
    error_description?: unknown;
  };
  const status = typeof rec.status === 'number' ? rec.status : undefined;
  const code = rec.code !== undefined && rec.code !== null ? String(rec.code).trim().toLowerCase() : '';
  const message = [rec.message, rec.error, rec.msg, rec.error_description]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .trim()
    .toLowerCase();
  return { status, code, message };
}

/**
 * 判断错误是否属于 Supabase / auth-username 返回的「邮箱尚未确认」
 */
export function isEmailNotConfirmedError(err: unknown): boolean {
  if (err instanceof EmailNotConfirmedAuthError) {
    return true;
  }
  const { code, message } = readErrorFields(err);
  if (code === 'email_not_confirmed') {
    return true;
  }
  if (
    message.includes('email not confirmed') ||
    message.includes('email_not_confirmed') ||
    message.includes('email address is not confirmed') ||
    message.includes('邮箱尚未完成验证') ||
    message.includes('信箱尚未完成驗證')
  ) {
    return true;
  }
  return false;
}

/**
 * 清洗邮箱验证码输入（去除空格与连字符并限制长度）
 */
export function normalizeEmailOtpToken(raw: string): string {
  return String(raw || '')
    .replace(/[\s-]+/g, '')
    .trim()
    .slice(0, EMAIL_OTP_MAX_LENGTH);
}

export interface EmailOtpValidationResult {
  valid: boolean;
  normalizedEmail: string;
  normalizedToken: string;
  reason?: 'empty_email' | 'invalid_email' | 'empty_token' | 'invalid_token';
}

/**
 * 校验邮箱 OTP 验证提交参数
 */
export function validateEmailOtpInput(params: {
  email: string;
  token: string;
}): EmailOtpValidationResult {
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  const normalizedToken = normalizeEmailOtpToken(params.token);

  if (!normalizedEmail) {
    return { valid: false, normalizedEmail, normalizedToken, reason: 'empty_email' };
  }
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    return { valid: false, normalizedEmail, normalizedToken, reason: 'invalid_email' };
  }
  if (!normalizedToken) {
    return { valid: false, normalizedEmail, normalizedToken, reason: 'empty_token' };
  }
  if (!/^[0-9A-Za-z]{6,12}$/.test(normalizedToken)) {
    return { valid: false, normalizedEmail, normalizedToken, reason: 'invalid_token' };
  }

  return { valid: true, normalizedEmail, normalizedToken };
}

export type EmailOtpErrorCategory =
  | 'invalid_or_expired'
  | 'rate_limited'
  | 'already_confirmed'
  | 'email_not_found'
  | 'network'
  | 'other';

/**
 * 将 Supabase verifyOtp / resend 返回错误映射为语义化类别，避免把原始英文报错透给用户
 */
export function classifyEmailOtpError(err: unknown): EmailOtpErrorCategory {
  const { status, code, message } = readErrorFields(err);

  if (
    status === 429 ||
    code.includes('rate_limit') ||
    code === 'over_email_send_rate_limit' ||
    message.includes('rate limit') ||
    message.includes('too many requests') ||
    message.includes('only request this after') ||
    message.includes('security purposes')
  ) {
    return 'rate_limited';
  }

  if (
    message.includes('already confirmed') ||
    code === 'email_already_confirmed'
  ) {
    return 'already_confirmed';
  }

  if (
    code === 'otp_expired' ||
    code === 'otp_disabled' ||
    code === 'invalid_otp' ||
    message.includes('token has expired') ||
    message.includes('expired or is invalid') ||
    message.includes('invalid or has expired') ||
    message.includes('has expired') ||
    message.includes('invalid otp') ||
    message.includes('invalid token') ||
    message.includes('invalid_token')
  ) {
    return 'invalid_or_expired';
  }

  if (code === 'user_not_found' || message.includes('user not found')) {
    return 'email_not_found';
  }

  if (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('offline')
  ) {
    return 'network';
  }

  return 'other';
}

/**
 * 从 Supabase 频控提示中解析冷却秒数（如 "after 48 seconds"）
 */
export function extractRateLimitCooldownSeconds(
  err: unknown,
  fallbackSeconds = DEFAULT_OTP_RESEND_COOLDOWN_SECONDS
): number {
  const { message } = readErrorFields(err);
  const match = message.match(/after\s+(\d+)\s*seconds?/i) || message.match(/(\d+)\s*秒/);
  if (!match) return fallbackSeconds;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallbackSeconds;
  return Math.min(300, Math.max(1, parsed));
}
