// client/src/utils/authSecurity.ts
// 纯函数身份绑定防锁死校验与密码表单校验逻辑

export interface IdentityLike {
  id: string;
  identity_id?: string;
  provider: string;
  email?: string;
  identity_data?: Record<string, unknown>;
  created_at?: string;
  last_sign_in_at?: string;
}

export interface NormalizedIdentity {
  key: string;
  id: string;
  identityId: string;
  provider: string;
  displayLabel: string;
  accountHint: string;
  createdAt?: string;
}

export const SUPPORTED_OAUTH_PROVIDERS = ['google', 'github', 'discord'] as const;

const PROVIDER_LABELS: Record<string, string> = {
  email: '邮箱密码',
  google: 'Google',
  github: 'GitHub',
  discord: 'Discord',
};

export function normalizeAuthIdentity(identity: IdentityLike): NormalizedIdentity {
  const data = (identity.identity_data || {}) as Record<string, unknown>;
  const provider = String(identity.provider || '').toLowerCase();
  const accountHint =
    (typeof identity.email === 'string' && identity.email) ||
    (typeof data.email === 'string' && data.email) ||
    (typeof data.preferred_username === 'string' && data.preferred_username) ||
    (typeof data.user_name === 'string' && data.user_name) ||
    (typeof data.full_name === 'string' && data.full_name) ||
    (typeof data.name === 'string' && data.name) ||
    '已验证身份';

  const identityId = String(identity.identity_id || identity.id || provider);

  return {
    key: `${provider}:${identityId}`,
    id: String(identity.id || identityId),
    identityId,
    provider,
    displayLabel: PROVIDER_LABELS[provider] || provider,
    accountHint,
    createdAt: identity.created_at,
  };
}

/**
 * 统计有效登录方式数量（邮箱密码 + 各类第三方 OAuth 身份）
 */
export function countLoginMethods(identities: IdentityLike[]): number {
  const keys = new Set<string>();
  for (const item of identities) {
    if (!item || !item.provider) continue;
    const provider = String(item.provider).toLowerCase();
    const id = String(item.identity_id || item.id || provider);
    keys.add(`${provider}:${id}`);
  }
  return keys.size;
}

/**
 * 防锁死保护：必须至少保留 2 种有效登录方式才允许解绑第三方身份；
 * 同时不允许在此面板直接解绑基础邮箱密码身份
 */
export function evaluateUnlinkEligibility(
  identities: IdentityLike[],
  target: IdentityLike
): { allowed: boolean; reason?: string } {
  const provider = String(target.provider || '').toLowerCase();
  if (provider === 'email') {
    return {
      allowed: false,
      reason: '邮箱密码作为基础凭证不支持直接解绑，可随时通过安全设置修改密码',
    };
  }

  const totalMethods = countLoginMethods(identities);
  if (totalMethods < 2) {
    return {
      allowed: false,
      reason: '为防止账号锁死，至少需保留 2 种有效登录方式（请先绑定其他第三方或设置邮箱密码）',
    };
  }

  const targetKey = `${provider}:${String(target.identity_id || target.id || provider)}`;
  const remaining = identities.filter((item) => {
    const key = `${String(item.provider || '').toLowerCase()}:${String(
      item.identity_id || item.id || item.provider
    )}`;
    return key !== targetKey;
  });

  if (remaining.length < 1) {
    return {
      allowed: false,
      reason: '至少需保留 1 种可用登录方式，无法解绑最后凭证',
    };
  }

  return { allowed: true };
}

/**
 * 校验新密码与确认密码是否合法
 */
export function validatePasswordPair(
  newPassword: string,
  confirmPassword: string
): { valid: boolean; error?: string } {
  if (!newPassword || newPassword.length < 6) {
    return { valid: false, error: '新密码长度至少需要 6 位' };
  }
  if (newPassword.length > 72) {
    return { valid: false, error: '密码长度不能超过 72 位' };
  }
  if (newPassword !== confirmPassword) {
    return { valid: false, error: '两次输入的密码不一致，请重新核对' };
  }
  return { valid: true };
}
