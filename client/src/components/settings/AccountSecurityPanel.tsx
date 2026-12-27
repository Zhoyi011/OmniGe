// client/src/components/settings/AccountSecurityPanel.tsx
// 账号安全中心：多身份绑定/解绑（含 iframe 破框兼容与防锁死保护）+ 密码设置/修改

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import {
  getUserAuthIdentities,
  isSupabaseConfigured,
  linkOAuthIdentity,
  SUPABASE_AUTH_STORAGE_KEY,
  unlinkOAuthIdentity,
  updateAccountCredentials,
  type SupportedOAuthProvider,
  type UserIdentity,
} from '../../lib/supabase';
import {
  countLoginMethods,
  evaluateUnlinkEligibility,
  normalizeAuthIdentity,
  SUPPORTED_OAUTH_PROVIDERS,
  validatePasswordPair,
} from '../../utils/authSecurity';
import { useAppData } from '../../contexts/appDataContextShared';
import { openSmartLink } from '../../utils/openSmartLink';

const POST_AUTH_REDIRECT_KEY = 'omnige_post_auth_redirect';

interface AccountSecurityPanelProps {
  currentEmail?: string;
}

const ProviderBadgeIcon: React.FC<{ provider: string }> = ({ provider }) => {
  if (provider === 'google') {
    return (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
        />
      </svg>
    );
  }
  if (provider === 'github') {
    return (
      <svg className="w-4 h-4 shrink-0 text-slate-800 dark:text-slate-100" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 0.5C5.37 0.5 0 5.87 0 12.5c0 5.31 3.44 9.81 8.21 11.4.6.11.82-.26.82-.58 0-.29-.01-1.04-.02-2.05-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49 1 .11-.78.42-1.31.76-1.61-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.49 5.92.43.37.82 1.1.82 2.22 0 1.61-.01 2.9-.01 3.29 0 .32.22.7.82.58A12.01 12.01 0 0 0 24 12.5C24 5.87 18.63 0.5 12 0.5z" />
      </svg>
    );
  }
  if (provider === 'discord') {
    return (
      <svg className="w-4 h-4 shrink-0 text-[#5865F2]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.49 0c-.17-.39-.41-.87-.62-1.25a.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.04-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.08.08 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.08.08 0 0 1 .08.01c.12.1.24.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.37 1.22 2a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42z" />
      </svg>
    );
  }
  return <Mail className="w-4 h-4 shrink-0 text-sky-500" />;
};

const PROVIDER_DISPLAY_NAMES: Record<SupportedOAuthProvider, string> = {
  google: 'Google',
  github: 'GitHub',
  discord: 'Discord',
};

export const AccountSecurityPanel: React.FC<AccountSecurityPanelProps> = ({ currentEmail }) => {
  const { refreshUserInfo } = useAppData();

  const [identities, setIdentities] = useState<UserIdentity[]>([]);
  const [loadingIdentities, setLoadingIdentities] = useState(true);
  const [linkingProvider, setLinkingProvider] = useState<SupportedOAuthProvider | null>(null);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [pendingPopupLink, setPendingPopupLink] = useState<{
    provider: SupportedOAuthProvider;
    url?: string;
    popupBlocked?: boolean;
  } | null>(null);

  const [bindEmail, setBindEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingCredentials, setSavingCredentials] = useState(false);

  const loadIdentities = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoadingIdentities(false);
      return;
    }
    try {
      setLoadingIdentities(true);
      const list = await getUserAuthIdentities();
      setIdentities(list);
    } catch (err: unknown) {
      console.error('获取绑定身份失败:', err);
    } finally {
      setLoadingIdentities(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadIdentities();
      }
    });
    return () => {
      active = false;
    };
  }, [loadIdentities]);

  useEffect(() => {
    if (!pendingPopupLink) return;

    const handleSync = () => {
      void loadIdentities();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadIdentities();
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SUPABASE_AUTH_STORAGE_KEY) {
        void loadIdentities();
      }
    };

    window.addEventListener('focus', handleSync);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('storage', handleStorage);
    const timer = window.setInterval(() => {
      void loadIdentities();
    }, 2000);

    return () => {
      window.removeEventListener('focus', handleSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('storage', handleStorage);
      window.clearInterval(timer);
    };
  }, [loadIdentities, pendingPopupLink]);

  // 若绑定新身份成功出现在列表中，自动清除弹窗等待提示
  useEffect(() => {
    if (!pendingPopupLink) return undefined;
    const isNowBound = identities.some(
      (item) => String(item.provider).toLowerCase() === pendingPopupLink.provider
    );
    if (!isNowBound) return undefined;
    let active = true;
    const providerName = PROVIDER_DISPLAY_NAMES[pendingPopupLink.provider];
    void Promise.resolve().then(() => {
      if (!active) return;
      toast.success(`已成功绑定 ${providerName} 账号`);
      setPendingPopupLink(null);
      void refreshUserInfo();
    });
    return () => {
      active = false;
    };
  }, [identities, pendingPopupLink, refreshUserInfo]);

  const normalizedIdentities = useMemo(
    () => identities.map((item) => ({ raw: item, view: normalizeAuthIdentity(item) })),
    [identities]
  );

  const totalLoginMethods = useMemo(() => countLoginMethods(identities), [identities]);
  const hasEmailIdentity = useMemo(
    () => identities.some((item) => String(item.provider).toLowerCase() === 'email'),
    [identities]
  );

  const handleLinkProvider = async (provider: SupportedOAuthProvider) => {
    setLinkingProvider(provider);
    setPendingPopupLink(null);
    try {
      try {
        sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, '/settings');
      } catch {
        // ignore storage errors
      }
      const res = await linkOAuthIdentity(provider);
      if (res.mode === 'popup') {
        setPendingPopupLink({
          provider,
          url: res.url,
        });
        setLinkingProvider(null);
        toast.success('已在新标签页打开账号绑定授权，完成后将自动刷新');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '发起账号绑定失败';
      toast.error(msg);
      setLinkingProvider(null);
    }
  };

  const handleUnlinkProvider = async (identity: UserIdentity) => {
    const check = evaluateUnlinkEligibility(identities, identity);
    if (!check.allowed) {
      toast.error(check.reason || '当前不满足安全解绑条件');
      return;
    }

    const targetId = String(identity.identity_id || identity.id);
    setUnlinkingId(targetId);
    try {
      await unlinkOAuthIdentity(identity);
      toast.success(`已解绑 ${identity.provider} 登录方式`);
      await loadIdentities();
      await refreshUserInfo();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '解绑身份失败';
      toast.error(msg);
    } finally {
      setUnlinkingId(null);
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePasswordPair(newPassword, confirmPassword);
    if (!check.valid) {
      toast.error(check.error || '密码格式无效');
      return;
    }

    const emailToUpdate =
      !currentEmail && bindEmail.trim() ? bindEmail.trim().toLowerCase() : undefined;

    if (!hasEmailIdentity && !currentEmail && !emailToUpdate) {
      toast.error('纯第三方账号补充设置密码时，请填写要绑定的邮箱地址');
      return;
    }

    setSavingCredentials(true);
    try {
      await updateAccountCredentials({
        password: newPassword,
        email: emailToUpdate,
      });
      setNewPassword('');
      setConfirmPassword('');
      setBindEmail('');
      toast.success(
        emailToUpdate
          ? '邮箱与登录密码已更新；若收到确认邮件请点击激活'
          : '登录密码已成功更新'
      );
      await Promise.all([loadIdentities(), refreshUserInfo()]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '更新密码失败，请稍后重试';
      toast.error(msg);
    } finally {
      setSavingCredentials(false);
    }
  };

  return (
    <div className="bg-white/95 dark:bg-gray-800/95 backdrop-blur-xl rounded-2xl shadow p-6 border border-slate-100 dark:border-gray-700/70 space-y-6">
      {/* 标题与当前登录方式统计 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-sky-500" />
            <span>账号安全与登录方式管理</span>
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            管理第三方快捷登录绑定与邮箱密码凭证，开启多重护航防止账号丢失
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-medium ${
              totalLoginMethods >= 2
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
            }`}
          >
            已绑定 {totalLoginMethods} 种方式
          </span>
          <button
            type="button"
            onClick={() => void loadIdentities()}
            disabled={loadingIdentities}
            className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500 hover:bg-slate-100 dark:hover:bg-gray-700 transition"
            title="刷新绑定状态"
          >
            <RefreshCw className={`w-4 h-4 ${loadingIdentities ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 防锁死提示 */}
      {!loadingIdentities && totalLoginMethods < 2 && (
        <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <span>
            当前仅存在 <strong>1 种</strong> 登录方式。为防止误解绑导致无法登录，至少保留 2 种有效登录方式后才允许解绑第三方账号。
          </span>
        </div>
      )}

      {/* iframe 破框绑定提示 */}
      {pendingPopupLink && (
        <div className="p-3.5 rounded-xl bg-sky-50/95 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/50 text-xs text-sky-900 dark:text-sky-100 space-y-2">
          <p className="font-semibold flex items-center gap-1.5">
            <ExternalLink className="w-4 h-4 text-sky-500 shrink-0" />
            <span>
              已在新标签页打开 {PROVIDER_DISPLAY_NAMES[pendingPopupLink.provider]} 绑定授权（若未自动弹出可点击下方按钮）
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {pendingPopupLink.url && (
              <button
                type="button"
                onClick={() => {
                  void openSmartLink(pendingPopupLink.url);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500 text-white font-medium hover:bg-sky-600 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>打开授权页</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadIdentities()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-gray-800 border border-sky-200 dark:border-sky-700 text-sky-700 dark:text-sky-300 font-medium hover:bg-sky-100/50 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>立即刷新绑定状态</span>
            </button>
          </div>
        </div>
      )}

      {/* 已绑定 & 可绑定渠道列表 */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-gray-400 flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5" />
          <span>多身份渠道绑定</span>
        </h3>

        {loadingIdentities ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在读取已绑定的登录身份...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 邮箱密码身份卡片 */}
            {(() => {
              const emailEntry = normalizedIdentities.find((n) => n.view.provider === 'email');
              return (
                <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900/50 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 flex items-center justify-center shadow-sm">
                      <ProviderBadgeIcon provider="email" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                          邮箱密码
                        </span>
                        {emailEntry && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        {emailEntry
                          ? emailEntry.view.accountHint
                          : currentEmail
                          ? `${currentEmail}（尚未设置独立密码）`
                          : '尚未设置邮箱与密码'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium shrink-0 ${
                      emailEntry
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                        : 'bg-slate-200/70 text-slate-600 dark:bg-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {emailEntry ? '已启用' : '待补充'}
                  </span>
                </div>
              );
            })()}

            {/* 第三方 OAuth 渠道卡片 */}
            {SUPPORTED_OAUTH_PROVIDERS.map((provider) => {
              const bound = normalizedIdentities.find((n) => n.view.provider === provider);
              const unlinkCheck = bound
                ? evaluateUnlinkEligibility(identities, bound.raw)
                : { allowed: false, reason: '' };
              const isLinking = linkingProvider === provider;
              const isUnlinking =
                bound !== undefined &&
                unlinkingId === String(bound.raw.identity_id || bound.raw.id);

              return (
                <div
                  key={provider}
                  className="p-3.5 rounded-xl border border-slate-200/80 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900/50 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 flex items-center justify-center shadow-sm">
                      <ProviderBadgeIcon provider={provider} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                          {PROVIDER_DISPLAY_NAMES[provider]}
                        </span>
                        {bound && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        {bound ? bound.view.accountHint : '未绑定该第三方账号'}
                      </p>
                    </div>
                  </div>

                  {bound ? (
                    <button
                      type="button"
                      onClick={() => void handleUnlinkProvider(bound.raw)}
                      disabled={isUnlinking || !unlinkCheck.allowed}
                      title={unlinkCheck.allowed ? '点击解绑此登录方式' : unlinkCheck.reason}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition shrink-0 ${
                        unlinkCheck.allowed
                          ? 'bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:hover:bg-rose-900/40 dark:text-rose-300'
                          : 'bg-slate-200/70 text-slate-400 dark:bg-gray-700 dark:text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      {isUnlinking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Unlink className="w-3.5 h-3.5" />
                      )}
                      <span>{unlinkCheck.allowed ? '解绑' : '受保护'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleLinkProvider(provider)}
                      disabled={isLinking || linkingProvider !== null}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-xs font-medium hover:opacity-95 transition shadow-sm disabled:opacity-50 shrink-0"
                    >
                      {isLinking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isLinking ? '跳转中...' : '绑定'}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 修改密码 / 补充绑定邮箱密码 */}
      <form
        onSubmit={handleSaveCredentials}
        className="pt-5 border-t border-slate-100 dark:border-gray-700/80 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-indigo-500" />
            <span>{hasEmailIdentity ? '修改登录密码' : '补充设置邮箱与密码'}</span>
          </h3>
          <span className="text-[11px] text-gray-400 dark:text-gray-500">
            {hasEmailIdentity
              ? '更新后可直接使用邮箱 + 新密码登录'
              : '设置后即可开启邮箱登录并支持解绑第三方'}
          </span>
        </div>

        {!currentEmail && (
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="email"
              value={bindEmail}
              onChange={(e) => setBindEmail(e.target.value)}
              placeholder="输入要绑定的常用邮箱地址"
              autoComplete="email"
              className="w-full pl-10 pr-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
              required
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="新密码（至少 6 位）"
              autoComplete="new-password"
              minLength={6}
              maxLength={72}
              className="w-full pl-10 pr-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
              required
            />
          </div>

          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="确认新密码"
              autoComplete="new-password"
              minLength={6}
              maxLength={72}
              className="w-full pl-10 pr-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
              required
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingCredentials || !newPassword || !confirmPassword}
            className="px-4 py-2 bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-sm font-medium rounded-xl hover:opacity-95 transition shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {savingCredentials && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{savingCredentials ? '正在保存...' : hasEmailIdentity ? '更新登录密码' : '绑定并设置密码'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default AccountSecurityPanel;
