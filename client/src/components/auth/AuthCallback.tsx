// client/src/components/auth/AuthCallback.tsx
// 处理 Supabase OAuth / 邮件确认回调，并衔接深度链接待办意图与 WaveTransition 转场

import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Loader2, ArrowLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  clearPostAuthRedirect,
  isSupabaseConfigured,
  parseOAuthCallbackParams,
  readPostAuthRedirect,
  resolvePostAuthDestination,
  supabase,
} from '../../lib/supabase';
import { consumeAndExecutePendingAction, getPendingAction } from '../../utils/pendingActionHelper';
import { useWaveTransition } from '../common/WaveTransition';

const callbackExchangeCache = new Map<string, Promise<boolean>>();

async function resolveCallbackSession(params: ReturnType<typeof parseOAuthCallbackParams>): Promise<boolean> {
  const existing = await supabase.auth.getSession();
  if (existing.data.session) return true;

  if (params.code) {
    const key = `code:${params.code}`;
    let pending = callbackExchangeCache.get(key);
    if (!pending) {
      pending = supabase.auth
        .exchangeCodeForSession(params.code)
        .then(({ data, error }) => {
          if (error) throw error;
          return Boolean(data.session);
        });
      callbackExchangeCache.set(key, pending);
    }
    return pending;
  }

  if (params.tokenHash && params.type === 'recovery') {
    const key = `otp:${params.tokenHash}`;
    let pending = callbackExchangeCache.get(key);
    if (!pending) {
      pending = supabase.auth
        .verifyOtp({ token_hash: params.tokenHash, type: 'recovery' })
        .then(({ data, error }) => {
          if (error) throw error;
          return Boolean(data.session);
        });
      callbackExchangeCache.set(key, pending);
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

export const AuthCallback: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { triggerWave } = useWaveTransition();

  const [status, setStatus] = useState<'processing' | 'success' | 'error'>('processing');
  const [message, setMessage] = useState('正在校验您的星海通行证...');

  useEffect(() => {
    let active = true;
    let navTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let unsubscribe: (() => void) | undefined;

    const completeNavigation = (isRecovery = false) => {
      if (!active) return;
      if (isRecovery) {
        setStatus('success');
        setMessage('已验证重置身份，正在前往设置新密码...');
        navTimer = window.setTimeout(() => {
          if (active) {
            navigate('/auth/reset-password', { replace: true });
          }
        }, 250);
        return;
      }

      setStatus('success');
      setMessage('身份验证成功，正在进入万物阁...');
      window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));

      const savedRedirect = readPostAuthRedirect();
      clearPostAuthRedirect();

      const pending = getPendingAction();
      const targetPath = resolvePostAuthDestination({
        pendingRedirect: pending?.redirectUrl,
        storedRedirect: savedRedirect,
        fallback: '/chat',
      });

      navTimer = window.setTimeout(() => {
        if (!active) return;
        triggerWave(
          () => {
            if (pending && pending.redirectUrl) {
              consumeAndExecutePendingAction((p) => navigate(p, { replace: true }));
            } else {
              navigate(targetPath, { replace: true });
            }
          },
          '欢迎回到万物阁',
          pending ? `意图解锁：${pending.bannerHint}` : 'Supabase 会话已建立 ✨'
        );
      }, 350);
    };

    const runCallback = async () => {
      if (!isSupabaseConfigured) {
        if (active) {
          setStatus('error');
          setMessage('Supabase 尚未完成配置，无法处理认证回调。');
        }
        return;
      }

      try {
        const params = parseOAuthCallbackParams(
          location.search || window.location.search,
          location.hash || window.location.hash
        );
        const isRecoveryFlow = params.type === 'recovery';

        if (params.error) {
          throw new Error(params.errorDescription || params.error);
        }

        const resolved = await resolveCallbackSession(params);
        if (!active) return;
        if (resolved) {
          completeNavigation(isRecoveryFlow);
          return;
        }

        // 兜底监听一次 Auth 状态变化（防止浏览器异步 URL 解析竞争）
        const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
          if (session) {
            listener.subscription.unsubscribe();
            completeNavigation(event === 'PASSWORD_RECOVERY' || isRecoveryFlow);
          }
        });
        unsubscribe = () => listener.subscription.unsubscribe();

        fallbackTimer = window.setTimeout(async () => {
          listener.subscription.unsubscribe();
          if (!active) return;
          const retry = await supabase.auth.getSession();
          if (!active) return;
          if (retry.data.session) {
            completeNavigation(isRecoveryFlow);
          } else {
            setStatus('error');
            setMessage('未检测到有效的登录凭据或授权已过期，请重新登录。');
          }
        }, 2500);
      } catch (err: unknown) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '认证回调处理失败';
        toast.error(msg);
        setStatus('error');
        setMessage(msg);
      }
    };

    void runCallback();

    return () => {
      active = false;
      if (navTimer !== undefined) window.clearTimeout(navTimer);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      if (unsubscribe) unsubscribe();
    };
  }, [location.hash, location.search, navigate, triggerWave]);

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-gradient-to-tr from-pink-200/80 via-purple-100/70 to-sky-200/80 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4 relative overflow-hidden"
    >
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35 }}
        className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl rounded-3xl shadow-2xl w-full max-w-sm border border-white/90 dark:border-slate-700/80 overflow-hidden text-slate-800 dark:text-slate-100"
      >
        <div className="h-2 bg-gradient-to-r from-sky-400 via-blue-400 to-indigo-400" />
        <div className="p-8 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-sky-50 dark:bg-slate-800 border border-sky-100 dark:border-slate-700 mb-5 shadow-sm">
            {status === 'processing' && (
              <Loader2 className="w-8 h-8 text-sky-500 animate-spin" />
            )}
            {status === 'success' && (
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
            )}
            {status === 'error' && (
              <AlertCircle className="w-8 h-8 text-rose-500" />
            )}
          </div>

          <h1
            className="text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2"
            style={{ fontFamily: 'var(--font-family-base)' }}
          >
            {status === 'processing'
              ? '正在同步登录态'
              : status === 'success'
              ? '验证成功'
              : '授权未能完成'}
          </h1>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">{message}</p>

          {status === 'error' && (
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-sm font-semibold shadow-md hover:opacity-95 transition flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>返回登录页重试</span>
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default AuthCallback;
