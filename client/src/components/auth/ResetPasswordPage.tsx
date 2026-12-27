// client/src/components/auth/ResetPasswordPage.tsx
// 密码找回 / 重置新密码页面（适配 PKCE code、token_hash 与 Hash Recovery Token）

import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  parseOAuthCallbackParams,
  supabase,
  updateAccountCredentials,
} from '../../lib/supabase';
import { validatePasswordPair } from '../../utils/authSecurity';
import { useAppData } from '../../contexts/appDataContextShared';
import { useWaveTransition } from '../common/waveTransitionContext';

type RecoveryState = 'verifying' | 'ready' | 'success' | 'invalid';

const recoveryExchangeCache = new Map<string, Promise<boolean>>();

async function resolveRecoveryFromUrl(params: ReturnType<typeof parseOAuthCallbackParams>): Promise<boolean> {
  const existing = await supabase.auth.getSession();
  if (existing.data.session) {
    return true;
  }

  if (params.code) {
    const cacheKey = `code:${params.code}`;
    let pending = recoveryExchangeCache.get(cacheKey);
    if (!pending) {
      pending = supabase.auth
        .exchangeCodeForSession(params.code)
        .then(({ data, error }) => {
          if (error) throw error;
          return Boolean(data.session);
        });
      recoveryExchangeCache.set(cacheKey, pending);
    }
    return pending;
  }

  if (params.tokenHash) {
    const cacheKey = `otp:${params.tokenHash}`;
    let pending = recoveryExchangeCache.get(cacheKey);
    if (!pending) {
      pending = supabase.auth
        .verifyOtp({ token_hash: params.tokenHash, type: 'recovery' })
        .then(({ data, error }) => {
          if (error) throw error;
          return Boolean(data.session);
        });
      recoveryExchangeCache.set(cacheKey, pending);
    }
    return pending;
  }

  if (params.accessToken && params.refreshToken) {
    const { data, error } = await supabase.auth.setSession({
      access_token: params.accessToken,
      refresh_token: params.refreshToken,
    });
    if (error) throw error;
    return Boolean(data.session);
  }

  return false;
}

export const ResetPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshUserInfo } = useAppData();
  const { triggerWave } = useWaveTransition();

  const [recoveryState, setRecoveryState] = useState<RecoveryState>('verifying');
  const [errorMessage, setErrorMessage] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    let timeoutId: number | undefined;
    let unsubscribe: (() => void) | undefined;

    const verifyRecoverySession = async () => {
      if (!isSupabaseConfigured) {
        if (active) {
          setRecoveryState('invalid');
          setErrorMessage('Supabase 服务尚未配置，无法验证密码重置链接。');
        }
        return;
      }

      try {
        const params = parseOAuthCallbackParams(
          location.search || window.location.search,
          location.hash || window.location.hash
        );

        if (params.error) {
          throw new Error(params.errorDescription || params.error);
        }

        const resolved = await resolveRecoveryFromUrl(params);
        if (!active) return;

        if (resolved) {
          setRecoveryState('ready');
          return;
        }

        const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
          if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && session) {
            listener.subscription.unsubscribe();
            if (active) setRecoveryState('ready');
          }
        });
        unsubscribe = () => listener.subscription.unsubscribe();

        const hasUrlTokens = Boolean(
          params.code || params.tokenHash || (params.accessToken && params.refreshToken)
        );
        const waitMs = hasUrlTokens ? 2200 : 300;

        timeoutId = window.setTimeout(async () => {
          listener.subscription.unsubscribe();
          if (!active) return;
          const retry = await supabase.auth.getSession();
          if (!active) return;
          if (retry.data.session) {
            setRecoveryState('ready');
          } else {
            setRecoveryState('invalid');
            setErrorMessage('密码重置链接已失效或已使用，请返回登录页重新发送验证邮件。');
          }
        }, waitMs);
      } catch (err: unknown) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '重置链接校验失败，请重新发起找回密码。';
        setRecoveryState('invalid');
        setErrorMessage(msg);
      }
    };

    void verifyRecoverySession();

    return () => {
      active = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (unsubscribe) unsubscribe();
    };
  }, [location.hash, location.search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePasswordPair(newPassword, confirmPassword);
    if (!check.valid) {
      toast.error(check.error || '密码格式不符合要求');
      return;
    }

    setSubmitting(true);
    try {
      await updateAccountCredentials({ password: newPassword });
      setRecoveryState('success');
      toast.success('密码已更新成功，正在为您进入万物阁');
      await refreshUserInfo();
      setTimeout(() => {
        triggerWave(
          () => navigate('/chat', { replace: true }),
          '密码重置成功',
          '星海通行证安全凭证已更新 ✨'
        );
      }, 600);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '更新密码失败，请稍后重试';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-gradient-to-tr from-pink-200/80 via-purple-100/70 to-sky-200/80 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4 relative overflow-hidden selection:bg-sky-200"
    >
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-pink-300/40 dark:bg-pink-500/10 rounded-full mix-blend-multiply dark:mix-blend-normal filter blur-3xl animate-blob pointer-events-none" />
      <div className="absolute top-1/3 right-1/4 w-96 h-96 bg-purple-300/40 dark:bg-purple-500/10 rounded-full mix-blend-multiply dark:mix-blend-normal filter blur-3xl animate-blob animation-delay-2000 pointer-events-none" />
      <div className="absolute bottom-1/4 left-1/3 w-96 h-96 bg-sky-300/40 dark:bg-sky-500/10 rounded-full mix-blend-multiply dark:mix-blend-normal filter blur-3xl animate-blob animation-delay-4000 pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="relative bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl rounded-3xl shadow-2xl shadow-purple-500/10 w-full max-w-md border border-white/90 dark:border-slate-700/80 overflow-hidden text-slate-800 dark:text-slate-100"
      >
        <div className="h-2 bg-gradient-to-r from-sky-400 via-blue-400 to-indigo-400" />

        <div className="p-6 sm:p-8">
          <div className="text-center mb-6">
            <div className="inline-flex items-center justify-center w-14 h-14 bg-gradient-to-br from-sky-50 to-indigo-50 dark:from-slate-800 dark:to-slate-800 rounded-2xl border border-sky-100 dark:border-slate-700 mb-3 shadow-sm">
              {recoveryState === 'verifying' && (
                <Loader2 className="w-7 h-7 text-sky-500 animate-spin" />
              )}
              {recoveryState === 'ready' && <KeyRound className="w-7 h-7 text-sky-500" />}
              {recoveryState === 'success' && (
                <CheckCircle2 className="w-7 h-7 text-emerald-500" />
              )}
              {recoveryState === 'invalid' && <AlertCircle className="w-7 h-7 text-rose-500" />}
            </div>

            <h1
              className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 tracking-tight"
              style={{ fontFamily: 'var(--font-family-base)' }}
            >
              {recoveryState === 'verifying'
                ? '正在校验重置凭证'
                : recoveryState === 'ready'
                ? '设置新的登录密码'
                : recoveryState === 'success'
                ? '密码重置完成'
                : '重置链接无效'}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-1.5">
              {recoveryState === 'verifying'
                ? '请稍候，正在核对您的安全恢复会话...'
                : recoveryState === 'ready'
                ? '请为您的万物阁通行证设置不少于 6 位的新密码'
                : recoveryState === 'success'
                ? '正在安全跳转至万物阁大厅...'
                : errorMessage}
            </p>
          </div>

          {recoveryState === 'ready' && (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="输入新密码（至少 6 位）"
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={72}
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50/80 dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-sky-400 focus:border-transparent focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="再次确认新密码"
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={72}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50/80 dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-sky-400 focus:border-transparent focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 text-white py-3 rounded-xl text-sm font-semibold hover:opacity-95 transition flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>正在保存新密码...</span>
                  </>
                ) : (
                  <>
                    <span>确认修改并进入万物阁</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {recoveryState === 'invalid' && (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => navigate('/login', { replace: true })}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-sm font-semibold shadow-md hover:opacity-95 transition flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>返回登录页重新找回密码</span>
              </button>
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-slate-200/70 text-center">
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="text-slate-500 hover:text-slate-700 text-xs font-medium transition"
            >
              ← 返回账号登录页
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default ResetPasswordPage;
