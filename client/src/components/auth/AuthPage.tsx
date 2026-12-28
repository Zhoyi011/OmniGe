// client/src/components/auth/AuthPage.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { useWaveTransition } from '../common/waveTransitionContext';
import {
  getPendingAction,
  consumeAndExecutePendingAction,
  type PendingAction,
} from '../../utils/pendingActionHelper';
import {
  Sparkles,
  ArrowRight,
  Mail,
  Lock,
  User as UserIcon,
  Loader2,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  KeyRound,
  AlertTriangle,
  X,
  MailCheck,
  ShieldCheck,
} from 'lucide-react';
import { LanguageSelector } from '../common/LanguageSelector';
import TermsAndPrivacyModal from '../legal/TermsAndPrivacyModal';
import {
  checkUsernameAvailability,
  clearPostAuthRedirect,
  isSupabaseConfigured,
  readPostAuthRedirect,
  requestPasswordResetEmail,
  resendSignupVerificationOtp,
  resolvePostAuthDestination,
  sanitizeInternalRedirectPath,
  savePostAuthRedirect,
  signInWithIdentifierPassword,
  signInWithOAuthProvider,
  signUpWithEmailPassword,
  supabase,
  verifySignupEmailOtp,
  type SupportedOAuthProvider,
} from '../../lib/supabase';
import {
  classifyLoginIdentifier,
  filterUsernameInput,
  validateUsername,
} from '../../utils/usernameHelpers';
import {
  DEFAULT_OTP_RESEND_COOLDOWN_SECONDS,
  EmailNotConfirmedAuthError,
  classifyEmailOtpError,
  extractRateLimitCooldownSeconds,
  isEmailNotConfirmedError,
  normalizeEmailOtpToken,
  validateEmailOtpInput,
} from '../../utils/emailVerificationHelpers';
import {
  OAUTH_PENDING_TIMEOUT_MS,
  OAUTH_RESUME_GRACE_MS,
  OAUTH_START_TIMEOUT_MS,
  decideResumeRecoveryAction,
  isPendingOAuthFlowExpired,
  type PendingOAuthFlowState,
} from '../../lib/oauthFlowHelpers';
import {
  APP_RESUME_EVENT,
  AUTH_CALLBACK_STAGED_EVENT,
  clearPendingOAuthFlow,
  peekPendingAuthCallback,
  readPendingOAuthFlow,
  savePendingOAuthFlow,
} from '../../services/authLifecycleService';
import { recordClientLog } from '../../services/clientLogService';
import { useAppData } from '../../contexts/appDataContextShared';
import { useI18n } from '../../i18n/i18nContextShared';
import { hasLocalAuthSession } from '../../services/identitySnapshot';
import { openSmartLink } from '../../utils/openSmartLink';
import { createCardMountMotionProps, createSubCardMotionProps } from '../../utils/cardMotion';

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface AuthPageProps {
  initialMode?: 'login' | 'register';
}

const GitHubIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 0.5C5.37 0.5 0 5.87 0 12.5c0 5.31 3.44 9.81 8.21 11.4.6.11.82-.26.82-.58 0-.29-.01-1.04-.02-2.05-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49 1 .11-.78.42-1.31.76-1.61-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.49 5.92.43.37.82 1.1.82 2.22 0 1.61-.01 2.9-.01 3.29 0 .32.22.7.82.58A12.01 12.01 0 0 0 24 12.5C24 5.87 18.63 0.5 12 0.5z" />
  </svg>
);

const DiscordIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.49 0c-.17-.39-.41-.87-.62-1.25a.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.04-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.08.08 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.08.08 0 0 1 .08.01c.12.1.24.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.37 1.22 2a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42z" />
  </svg>
);

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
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

export const AuthPage: React.FC<AuthPageProps> = ({ initialMode = 'login' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { triggerWave } = useWaveTransition();
  const { isInitialized, isAuthenticated, refreshUserInfo } = useAppData();
  const { t } = useI18n();

  const [pendingAction] = useState<PendingAction | null>(() => getPendingAction());
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [legalTab, setLegalTab] = useState('tab1');

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot' | 'verify_otp'>(
    initialMode
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [usernameFormatError, setUsernameFormatError] = useState('');
  const [usernameCheckStatus, setUsernameCheckStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'skipped'
  >('idle');
  const [usernameCheckMsg, setUsernameCheckMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<SupportedOAuthProvider | null>(null);
  const [pendingAuthFlow, setPendingAuthFlow] = useState<PendingOAuthFlowState | null>(() =>
    readPendingOAuthFlow()
  );
  const [flowTimedOut, setFlowTimedOut] = useState<boolean>(() => {
    const existing = readPendingOAuthFlow();
    return existing ? isPendingOAuthFlowExpired(existing) : false;
  });
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [syncingSession, setSyncingSession] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpEmailSent, setOtpEmailSent] = useState(false);
  const [otpTriggeredByUsername, setOtpTriggeredByUsername] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const resumeGraceTimerRef = useRef<number | null>(null);
  const usernameCheckTimerRef = useRef<number | null>(null);
  const usernameCheckSeqRef = useRef(0);

  const getRedirectTarget = (defaultTarget = '/chat'): string => {
    const params = new URLSearchParams(location.search);
    const pending = getPendingAction();
    return resolvePostAuthDestination({
      pendingRedirect: pending?.redirectUrl,
      queryRedirect: params.get('redirect'),
      storedRedirect: readPostAuthRedirect(),
      fallback: defaultTarget,
    });
  };

  const activePendingFlow = isAuthenticated ? null : pendingAuthFlow;

  const clearResumeGraceTimer = () => {
    if (resumeGraceTimerRef.current !== null) {
      window.clearTimeout(resumeGraceTimerRef.current);
      resumeGraceTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearResumeGraceTimer();
      if (usernameCheckTimerRef.current !== null) {
        window.clearTimeout(usernameCheckTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isInitialized && isAuthenticated) {
      clearResumeGraceTimer();
      clearPendingOAuthFlow();
      const params = new URLSearchParams(location.search);
      const pending = getPendingAction();
      const target = resolvePostAuthDestination({
        pendingRedirect: pending?.redirectUrl,
        queryRedirect: params.get('redirect'),
        storedRedirect: readPostAuthRedirect(),
        fallback: '/chat',
      });
      clearPostAuthRedirect();
      if (pending && pending.redirectUrl) {
        consumeAndExecutePendingAction((p) => navigate(p, { replace: true }));
      } else {
        navigate(target, { replace: true });
      }
    }
  }, [isAuthenticated, isInitialized, location.search, navigate]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const rawRedirect = params.get('redirect');
    if (rawRedirect) {
      savePostAuthRedirect(sanitizeInternalRedirectPath(rawRedirect, ''));
    }
  }, [location.search]);

  // 有界轮询：等待弹窗或外部浏览器授权时同步会话，超过 OAUTH_PENDING_TIMEOUT_MS 自动停止并提示重试
  useEffect(() => {
    if (!activePendingFlow || flowTimedOut) return;

    const remainingMs = Math.max(
      0,
      OAUTH_PENDING_TIMEOUT_MS - (Date.now() - activePendingFlow.startedAt)
    );

    const markTimedOut = () => {
      setFlowTimedOut(true);
      setOauthLoading(null);
      recordClientLog({
        level: 'warn',
        module: 'authFlow',
        message: '等待第三方授权回跳超时',
        meta: { provider: activePendingFlow.provider, mode: activePendingFlow.mode },
      });
    };

    const pollTimer =
      remainingMs > 0
        ? window.setInterval(() => {
            if (isPendingOAuthFlowExpired(activePendingFlow)) {
              window.clearInterval(pollTimer);
              markTimedOut();
              return;
            }
            void refreshUserInfo();
          }, 1500)
        : undefined;

    const timeoutTimer = window.setTimeout(() => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      markTimedOut();
    }, remainingMs);

    return () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
    };
  }, [activePendingFlow, flowTimedOut, refreshUserInfo]);

  // 监听前后台恢复（Capacitor appStateChange + Web visibilitychange/focus）
  // 解决安卓模拟器 / FydeOS 用户在外部浏览器点返回未完成授权时按钮卡死或无反馈的问题
  useEffect(() => {
    const handleCallbackStaged = () => {
      // 回调已抵达，取消“疑似取消授权”宽限计时
      clearResumeGraceTimer();
      setResumeNotice(null);
    };

    const handleAppResume = () => {
      const currentFlow = readPendingOAuthFlow();
      if (!currentFlow) return;

      void (async () => {
        let hasSession = false;
        if (isSupabaseConfigured) {
          try {
            const { data } = await withTimeout(
              supabase.auth.getSession(),
              5000,
              '检查会话超时'
            );
            hasSession = Boolean(data.session);
          } catch {
            hasSession = false;
          }
        }

        const action = decideResumeRecoveryAction({
          flow: currentFlow,
          hasSession,
          hasPendingCallback: Boolean(peekPendingAuthCallback()),
        });

        if (action === 'authenticated') {
          clearResumeGraceTimer();
          clearPendingOAuthFlow();
          setPendingAuthFlow(null);
          setFlowTimedOut(false);
          setResumeNotice(null);
          setOauthLoading(null);
          recordClientLog({
            level: 'info',
            module: 'authFlow',
            message: '回到前台时检测到已建立登录会话',
            meta: { provider: currentFlow.provider },
          });
          await refreshUserInfo();
          return;
        }

        if (action === 'await-callback') {
          clearResumeGraceTimer();
          return;
        }

        if (action === 'timed-out') {
          clearResumeGraceTimer();
          setFlowTimedOut(true);
          setOauthLoading(null);
          return;
        }

        if (action === 'cancelled-or-returned') {
          // 留出宽限期给稍晚到达的 appUrlOpen Intent（FydeOS / 模拟器偶有 300~1200ms 延迟）
          clearResumeGraceTimer();
          resumeGraceTimerRef.current = window.setTimeout(() => {
            resumeGraceTimerRef.current = null;
            void (async () => {
              let lateSession = false;
              if (isSupabaseConfigured) {
                try {
                  const { data } = await withTimeout(
                    supabase.auth.getSession(),
                    4000,
                    '检查会话超时'
                  );
                  lateSession = Boolean(data.session);
                } catch {
                  lateSession = false;
                }
              }
              if (lateSession) {
                clearPendingOAuthFlow();
                setPendingAuthFlow(null);
                setFlowTimedOut(false);
                setOauthLoading(null);
                await refreshUserInfo();
                return;
              }
              if (peekPendingAuthCallback()) {
                return;
              }
              // 确认未收到回调且无会话：释放按钮、清理进行中标记并明确提示
              clearPendingOAuthFlow();
              setPendingAuthFlow(null);
              setFlowTimedOut(false);
              setOauthLoading(null);
              const notice = '未完成授权或已取消，可重新发起登录';
              setResumeNotice(notice);
              toast(notice);
              recordClientLog({
                level: 'info',
                module: 'authFlow',
                message: '从外部浏览器返回前台但未收到回调，已解锁登录按钮',
                meta: { provider: currentFlow.provider, mode: currentFlow.mode },
              });
            })();
          }, OAUTH_RESUME_GRACE_MS);
        }
      })();
    };

    window.addEventListener(AUTH_CALLBACK_STAGED_EVENT, handleCallbackStaged);
    window.addEventListener(APP_RESUME_EVENT, handleAppResume);
    return () => {
      window.removeEventListener(AUTH_CALLBACK_STAGED_EVENT, handleCallbackStaged);
      window.removeEventListener(APP_RESUME_EVENT, handleAppResume);
    };
  }, [refreshUserInfo]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setOtpCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [otpCooldown]);

  const handleRegisterUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const filtered = filterUsernameInput(e.target.value);
    const nextUsername = filtered.sanitized;
    setUsername(nextUsername);

    if (usernameCheckTimerRef.current !== null) {
      window.clearTimeout(usernameCheckTimerRef.current);
      usernameCheckTimerRef.current = null;
    }
    usernameCheckSeqRef.current += 1;
    const reqSeq = usernameCheckSeqRef.current;

    if (filtered.hasInvalid) {
      setUsernameFormatError(filtered.reason || '仅允许英文字母、数字及 . _ - 符号');
      setUsernameCheckStatus('idle');
      setUsernameCheckMsg('');
      return;
    }
    if (!nextUsername) {
      setUsernameFormatError('');
      setUsernameCheckStatus('idle');
      setUsernameCheckMsg('');
      return;
    }
    const validation = validateUsername(nextUsername);
    if (!validation.valid) {
      setUsernameFormatError(validation.error || '');
      setUsernameCheckStatus('idle');
      setUsernameCheckMsg('');
      return;
    }

    setUsernameFormatError('');
    setUsernameCheckStatus('checking');
    setUsernameCheckMsg('正在检查用户名是否可用...');
    usernameCheckTimerRef.current = window.setTimeout(() => {
      void checkUsernameAvailability(nextUsername).then((res) => {
        if (usernameCheckSeqRef.current !== reqSeq) return;
        if (res.checkSkipped) {
          setUsernameCheckStatus('skipped');
          setUsernameCheckMsg('');
          return;
        }
        if (!res.valid || !res.available) {
          setUsernameCheckStatus('taken');
          setUsernameCheckMsg(res.error || '该用户名已被占用，请更换其他用户名');
          return;
        }
        setUsernameCheckStatus('available');
        setUsernameCheckMsg('该用户名可以使用');
      });
    }, 350);
  };

  const navigateAfterAuth = (welcomeMessage: string) => {
    clearResumeGraceTimer();
    clearPendingOAuthFlow();
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
    const pending = getPendingAction();
    const finalTarget = getRedirectTarget('/chat');
    clearPostAuthRedirect();

    triggerWave(
      () => {
        if (pending && pending.redirectUrl) {
          consumeAndExecutePendingAction((p) => navigate(p, { replace: true }));
        } else {
          navigate(finalTarget, { replace: true });
        }
      },
      '进入万物阁',
      pending ? `意图解锁：${pending.bannerHint}` : welcomeMessage
    );
  };

  const handleOAuthLogin = async (provider: SupportedOAuthProvider) => {
    if (loading || oauthLoading !== null) return;
    if (!isSupabaseConfigured) {
      toast.error('Supabase 环境变量未配置，请先完善配置');
      return;
    }
    clearResumeGraceTimer();
    setResumeNotice(null);
    setFlowTimedOut(false);
    setOauthLoading(provider);
    setPendingAuthFlow(null);
    clearPendingOAuthFlow();

    try {
      const target = getRedirectTarget('/chat');
      savePostAuthRedirect(target);
      const result = await withTimeout(
        signInWithOAuthProvider(provider),
        OAUTH_START_TIMEOUT_MS,
        '发起授权请求超时，请检查网络或重试'
      );
      if (result.cancelled) {
        setOauthLoading(null);
        const notice = '未完成授权或已取消，可重新发起登录';
        setResumeNotice(notice);
        recordClientLog({
          level: 'info',
          module: 'authFlow',
          message: '用户取消第三方登录',
          meta: { provider },
        });
        return;
      }
      if (result.mode === 'native-token') {
        setOauthLoading(null);
        toast.success('登录成功，欢迎回到万物阁');
        navigateAfterAuth('欢迎回到万物阁 ✨');
        return;
      }
      if (result.mode === 'popup') {
        const flow: PendingOAuthFlowState = {
          provider,
          mode: 'popup',
          startedAt: Date.now(),
          url: result.url,
          popupBlocked: Boolean(result.popupBlocked),
        };
        savePendingOAuthFlow(flow);
        setPendingAuthFlow(flow);
        setOauthLoading(null);
        if (result.popupBlocked) {
          toast.error('浏览器拦截了授权弹窗，请点击页面中的按钮手动打开授权页');
        } else {
          toast.success('已在新标签页打开授权窗口，完成后将自动同步登录状态');
        }
        return;
      }
      if (result.mode === 'native') {
        const flow: PendingOAuthFlowState = {
          provider,
          mode: 'native',
          startedAt: Date.now(),
          url: result.url,
          popupBlocked: Boolean(result.popupBlocked),
        };
        savePendingOAuthFlow(flow);
        setPendingAuthFlow(flow);
        setOauthLoading(null);
        if (result.browserFallback || result.popupBlocked) {
          toast('已切换为系统外部浏览器打开授权页，完成后将自动返回万物阁');
        } else {
          toast.success('已打开授权页面，完成后将自动返回万物阁');
        }
      }
    } catch (err: unknown) {
      clearPendingOAuthFlow();
      setPendingAuthFlow(null);
      const msg = err instanceof Error ? err.message : '第三方登录发起失败';
      recordClientLog({
        level: 'warn',
        module: 'authFlow',
        message: `第三方登录发起失败 (${provider}): ${msg}`,
      });
      toast.error(msg);
      setOauthLoading(null);
    }
  };

  const handleCancelPendingOAuth = () => {
    clearResumeGraceTimer();
    clearPendingOAuthFlow();
    setPendingAuthFlow(null);
    setFlowTimedOut(false);
    setOauthLoading(null);
    setResumeNotice('已取消本次授权等待，可重新发起登录或改用邮箱密码登录');
    recordClientLog({
      level: 'info',
      module: 'authFlow',
      message: '用户手动取消等待授权状态',
    });
  };

  const handleManualSyncSession = async () => {
    setSyncingSession(true);
    try {
      await refreshUserInfo();
      if (isSupabaseConfigured) {
        const { data } = await supabase.auth.getSession();
        if (!data.session) {
          toast('暂未检测到已完成的登录态，请先在授权页完成验证');
        }
      }
    } finally {
      setSyncingSession(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resendCooldown > 0) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      toast.error('请输入有效的注册邮箱地址');
      return;
    }

    setLoading(true);
    try {
      await requestPasswordResetEmail(trimmedEmail);
      setResetEmailSent(true);
      setResendCooldown(60);
      toast.success('密码重置邮件已发送，请查收邮箱中的链接');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '发送重置邮件失败，请稍后重试';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const enterOtpVerificationMode = (options: {
    prefillEmail?: string;
    sentAlready?: boolean;
    fromUsername?: boolean;
  }) => {
    const cleanEmail = (options.prefillEmail || '').trim().toLowerCase();
    setOtpEmail(cleanEmail);
    setOtpCode('');
    setOtpEmailSent(Boolean(options.sentAlready));
    setOtpTriggeredByUsername(Boolean(options.fromUsername && !cleanEmail));
    setOtpCooldown(options.sentAlready ? DEFAULT_OTP_RESEND_COOLDOWN_SECONDS : 0);
    setAuthMode('verify_otp');
  };

  const formatOtpErrorMessage = (err: unknown): string => {
    const category = classifyEmailOtpError(err);
    if (category === 'rate_limited') {
      const seconds = extractRateLimitCooldownSeconds(err, DEFAULT_OTP_RESEND_COOLDOWN_SECONDS);
      setOtpCooldown((prev) => Math.max(prev, seconds));
      return t('auth.verifyOtpRateLimitError', { seconds });
    }
    if (category === 'invalid_or_expired') {
      return t('auth.verifyOtpInvalidError');
    }
    if (category === 'already_confirmed') {
      return t('auth.verifyOtpAlreadyConfirmed');
    }
    if (category === 'network') {
      return t('auth.verifyOtpNetworkError');
    }
    return err instanceof Error ? err.message : t('auth.verifyOtpInvalidError');
  };

  const handleSendSignupOtp = async () => {
    if (sendingOtp || verifyingOtp || otpCooldown > 0) return;
    const targetEmail = otpEmail.trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      toast.error(t('auth.verifyOtpEmailRequired'));
      return;
    }

    setSendingOtp(true);
    try {
      await resendSignupVerificationOtp(targetEmail);
      setOtpEmail(targetEmail);
      setOtpEmailSent(true);
      setOtpCooldown(DEFAULT_OTP_RESEND_COOLDOWN_SECONDS);
      toast.success(t('auth.verifyOtpSentToast'));
    } catch (err: unknown) {
      toast.error(formatOtpErrorMessage(err));
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyingOtp || sendingOtp) return;

    const validation = validateEmailOtpInput({ email: otpEmail, token: otpCode });
    if (!validation.valid) {
      if (validation.reason === 'empty_email' || validation.reason === 'invalid_email') {
        toast.error(t('auth.verifyOtpEmailRequired'));
      } else {
        toast.error(t('auth.verifyOtpCodeRequired'));
      }
      return;
    }

    setVerifyingOtp(true);
    try {
      await verifySignupEmailOtp(validation.normalizedEmail, validation.normalizedToken);
      toast.success(t('auth.verifyOtpSuccessToast'));
      navigateAfterAuth('欢迎回到万物阁 ✨');
    } catch (err: unknown) {
      toast.error(formatOtpErrorMessage(err));
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || oauthLoading !== null) return;
    const trimmedIdentifier = email.trim();

    if (authMode === 'login') {
      const classified = classifyLoginIdentifier(trimmedIdentifier);
      if (classified.kind === 'empty' || classified.kind === 'invalid') {
        toast.error(classified.error);
        return;
      }
      if (password.length < 6) {
        toast.error('密码长度至少为 6 位');
        return;
      }

      setLoading(true);
      try {
        await signInWithIdentifierPassword(trimmedIdentifier, password);
        toast.success('登录成功，欢迎回到万物阁');
        navigateAfterAuth('欢迎回到万物阁 ✨');
      } catch (err: unknown) {
        if (err instanceof EmailNotConfirmedAuthError || isEmailNotConfirmedError(err)) {
          const emailCandidate =
            err instanceof EmailNotConfirmedAuthError && err.email
              ? err.email
              : classified.kind === 'email'
                ? classified.value
                : '';
          toast.error(t('auth.emailNotConfirmedToast'));
          enterOtpVerificationMode({
            prefillEmail: emailCandidate,
            sentAlready: false,
            fromUsername: classified.kind === 'username',
          });
        } else {
          const msg = err instanceof Error ? err.message : '账号或密码错误';
          toast.error(msg);
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    // 注册模式：强制校验用户名规范与唯一性，并区分可自由填写的昵称
    const uCheck = validateUsername(username);
    if (!uCheck.valid) {
      setUsernameFormatError(uCheck.error || '请输入合法的用户名');
      toast.error(uCheck.error || '请输入合法的用户名');
      return;
    }
    if (usernameCheckStatus === 'taken') {
      toast.error(usernameCheckMsg || '该用户名已被占用，请更换其他用户名');
      return;
    }
    if (!trimmedIdentifier || !trimmedIdentifier.includes('@')) {
      toast.error('请输入有效的邮箱地址');
      return;
    }
    if (password.length < 6) {
      toast.error('密码长度至少为 6 位');
      return;
    }

    setLoading(true);
    try {
      const result = await signUpWithEmailPassword(
        trimmedIdentifier,
        password,
        username.trim(),
        displayName.trim()
      );
      if (result.session) {
        toast.success('注册并登录成功！');
        navigateAfterAuth('星海通行证已就绪 ✨');
      } else {
        toast.success(t('auth.registerVerifyOtpToast'));
        enterOtpVerificationMode({
          prefillEmail: trimmedIdentifier,
          sentAlready: true,
          fromUsername: false,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '注册失败，请检查填写信息';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const isBusy = loading || oauthLoading !== null || sendingOtp || verifyingOtp;

  if (isAuthenticated || (!isInitialized && hasLocalAuthSession())) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">正在进入万物阁...</p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex items-center justify-center p-4 relative overflow-x-hidden selection:bg-sky-500 selection:text-white transition-colors duration-300"
    >
      {/* 统一海盐天青弥散背景光晕 */}
      <div className="fixed top-0 left-1/4 w-[460px] h-[460px] bg-sky-200/35 dark:bg-sky-900/20 rounded-full blur-[120px] pointer-events-none" />
      <div className="fixed bottom-0 right-1/4 w-[500px] h-[500px] bg-indigo-200/30 dark:bg-indigo-950/25 rounded-full blur-[130px] pointer-events-none" />

      {/* 主卡片容器：统一毛玻璃白晶/深曜石卡片 */}
      <motion.div
        {...createCardMountMotionProps({ y: 16, scale: 0.96, duration: 0.42 })}
        className="relative z-10 bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl rounded-3xl shadow-sm w-full max-w-md border border-slate-200/80 dark:border-slate-800 overflow-hidden text-slate-800 dark:text-slate-100"
      >
        {/* 顶部统一渐变条 */}
        <div className="h-1.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600" />

        <div className="p-6 sm:p-7">
          {/* Logo 与 标题 */}
          <div className="text-center mb-5">
            <div className="inline-block p-3 bg-sky-50 dark:bg-slate-800 rounded-2xl mb-2.5 border border-sky-200/70 dark:border-slate-700 hover:scale-105 transition-transform duration-200 shadow-sm">
              <img src="/icons/favicon.png" alt={t('common.appName')} className="w-11 h-11" />
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {t('common.appName')}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-1 font-medium">
              {t('auth.tagline')}
            </p>
          </div>

          {/* 深度链接意图暂存提示 Banner */}
          <AnimatePresence>
            {pendingAction && (
              <motion.div
                key="pending-action-banner"
                {...createSubCardMotionProps({ y: 8, scale: 0.98, duration: 0.28 })}
                className="mb-4 p-3 rounded-2xl bg-sky-50/90 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/60 text-sky-800 dark:text-sky-200 text-xs flex items-center gap-2.5"
              >
                <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
                <p className="flex-1 leading-relaxed font-medium">{pendingAction.bannerHint}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* OAuth 第三方快捷登录 */}
          <div className="grid grid-cols-3 gap-2.5 mb-5">
            <button
              type="button"
              onClick={() => handleOAuthLogin('google')}
              disabled={isBusy}
              className="min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 hover:border-sky-300 dark:hover:border-sky-500/60 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-100 shadow-sm transition active:scale-[0.98] disabled:opacity-50 whitespace-nowrap"
            >
              {oauthLoading === 'google' ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
              ) : (
                <GoogleIcon className="w-4 h-4 shrink-0" />
              )}
              <span>Google</span>
            </button>

            <button
              type="button"
              onClick={() => handleOAuthLogin('github')}
              disabled={isBusy}
              className="min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 border border-slate-900 dark:border-slate-700 rounded-xl text-xs font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50 whitespace-nowrap"
            >
              {oauthLoading === 'github' ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : (
                <GitHubIcon className="w-4 h-4 shrink-0" />
              )}
              <span>GitHub</span>
            </button>

            <button
              type="button"
              onClick={() => handleOAuthLogin('discord')}
              disabled={isBusy}
              className="min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 bg-[#5865F2] hover:bg-[#4752C4] border border-[#5865F2] rounded-xl text-xs font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50 whitespace-nowrap"
            >
              {oauthLoading === 'discord' ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : (
                <DiscordIcon className="w-4 h-4 shrink-0" />
              )}
              <span>Discord</span>
            </button>
          </div>

          {/* 从外部浏览器取消/返回未完成授权提示 */}
          <AnimatePresence>
            {resumeNotice && !activePendingFlow && (
              <motion.div
                key="resume-notice-banner"
                {...createSubCardMotionProps({ y: 8, scale: 0.98, duration: 0.26 })}
                className="mb-4 p-3 rounded-2xl bg-amber-50/95 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60 text-amber-900 dark:text-amber-100 text-xs flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="flex-1 leading-relaxed font-medium">{resumeNotice}</p>
                <button
                  type="button"
                  onClick={() => setResumeNotice(null)}
                  aria-label="关闭提示"
                  className="text-amber-600/80 dark:text-amber-300/80 hover:text-amber-800 dark:hover:text-amber-100 transition p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 外部浏览器 / 弹窗授权等待、拦截兜底与超时恢复提示 */}
          <AnimatePresence>
            {activePendingFlow && (
              <motion.div
                key="pending-oauth-banner"
                {...createSubCardMotionProps({ y: 8, scale: 0.98, duration: 0.26 })}
                className={`mb-4 p-3.5 rounded-2xl border text-xs space-y-2 ${
                  flowTimedOut || activePendingFlow.popupBlocked
                    ? 'bg-amber-50/95 dark:bg-amber-950/55 border-amber-200/90 dark:border-amber-800/60 text-amber-900 dark:text-amber-100'
                    : 'bg-sky-50/95 dark:bg-sky-950/60 border-sky-200/80 dark:border-sky-800/60 text-sky-900 dark:text-sky-100'
                }`}
              >
              <p className="font-semibold flex items-center gap-1.5">
                {flowTimedOut || activePendingFlow.popupBlocked ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <ExternalLink className="w-4 h-4 text-sky-500 shrink-0" />
                )}
                <span>
                  {flowTimedOut
                    ? '等待授权回跳超时'
                    : activePendingFlow.popupBlocked
                    ? '浏览器可能拦截了授权弹窗'
                    : activePendingFlow.mode === 'native'
                    ? '正在等待外部浏览器授权返回'
                    : t('auth.oauthOpened')}
                </span>
              </p>
              <p
                className={`leading-relaxed ${
                  flowTimedOut || activePendingFlow.popupBlocked
                    ? 'text-amber-800/90 dark:text-amber-200/90'
                    : 'text-sky-700 dark:text-sky-300'
                }`}
              >
                {flowTimedOut
                  ? '未在预期时间内收到登录回调，您可以重新打开授权页、手动同步状态，或取消后改用其他方式登录。'
                  : activePendingFlow.popupBlocked
                  ? '请允许弹窗或点击下方按钮手动打开授权页，完成后返回本页面同步登录状态。'
                  : activePendingFlow.mode === 'native'
                  ? '请在浏览器中完成授权后自动返回万物阁；若直接返回未完成验证，可随时取消或重新发起。'
                  : t('auth.oauthPopupHint')}
              </p>
              <div className="flex flex-wrap gap-2 pt-0.5">
                {activePendingFlow.url && (
                  <button
                    type="button"
                    onClick={() => {
                      void openSmartLink(activePendingFlow.url);
                    }}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-white font-semibold transition ${
                      flowTimedOut || activePendingFlow.popupBlocked
                        ? 'bg-amber-500 hover:bg-amber-600'
                        : 'bg-sky-500 hover:bg-sky-600'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{t('auth.openAuthPage')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleManualSyncSession}
                  disabled={syncingSession}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingSession ? 'animate-spin' : ''}`} />
                  <span>{t('auth.syncAuthNow')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelPendingOAuth}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-transparent border border-slate-300/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold hover:bg-white/70 dark:hover:bg-slate-800 transition"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>取消</span>
                </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="relative flex items-center justify-center mb-4">
            <div className="w-full border-t border-slate-200/80 dark:border-slate-800" />
            <span className="px-3 bg-white dark:bg-slate-900 text-[11px] text-slate-400 dark:text-slate-500 font-medium whitespace-nowrap">
              {authMode === 'forgot'
                ? t('auth.forgotSubtitle')
                : authMode === 'verify_otp'
                  ? t('auth.verifyOtpSubtitle')
                  : t('auth.orEmailPass')}
            </span>
            <div className="w-full border-t border-slate-200/80 dark:border-slate-800" />
          </div>

          <AnimatePresence mode="wait" initial={false}>
          {authMode === 'forgot' ? (
            <motion.form
              key="auth-form-forgot"
              {...createSubCardMotionProps({ y: 8, scale: 0.985, duration: 0.24 })}
              onSubmit={handleForgotPassword}
              className="space-y-3"
            >
              <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <KeyRound className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                <span>{t('auth.forgotHint')}</span>
              </div>

              {resetEmailSent && (
                <div className="p-3 rounded-xl bg-emerald-50/95 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">{t('auth.resetSentTitle')}</p>
                    <p className="text-emerald-700 dark:text-emerald-300 mt-0.5">
                      {t('auth.resetSentDesc', { email: email.trim() })}
                    </p>
                  </div>
                </div>
              )}

              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.resetEmailPlaceholder')}
                  autoComplete="email"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-base sm:text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isBusy || resendCooldown > 0}
                className="w-full min-h-[44px] bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white py-3 rounded-xl text-sm font-semibold hover:opacity-95 transition flex items-center justify-center gap-2 shadow-md shadow-sky-500/20 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('auth.sendingReset')}</span>
                  </>
                ) : resendCooldown > 0 ? (
                  <span>{t('auth.resendCooldown', { seconds: resendCooldown })}</span>
                ) : (
                  <>
                    <span>{resetEmailSent ? t('auth.resendReset') : t('auth.sendReset')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setResetEmailSent(false);
                }}
                className="w-full min-h-[44px] text-xs text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 font-semibold py-2 transition"
              >
                {t('auth.backToLogin')}
              </button>
            </motion.form>
          ) : authMode === 'verify_otp' ? (
            <motion.form
              key="auth-form-verify-otp"
              {...createSubCardMotionProps({ y: 8, scale: 0.985, duration: 0.24 })}
              onSubmit={handleVerifySignupOtp}
              className="space-y-3"
            >
              <div className="p-3 rounded-xl bg-sky-50/90 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/60 text-xs text-sky-800 dark:text-sky-200 flex items-start gap-2.5 leading-relaxed">
                <MailCheck className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                <span>
                  {otpTriggeredByUsername && !otpEmail.trim()
                    ? t('auth.verifyOtpUsernameHint')
                    : t('auth.verifyOtpHint')}
                </span>
              </div>

              {otpEmailSent && otpEmail.trim() && (
                <div className="p-3 rounded-xl bg-emerald-50/95 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">{t('auth.verifyOtpSentTitle')}</p>
                    <p className="text-emerald-700 dark:text-emerald-300 mt-0.5 leading-relaxed">
                      {t('auth.verifyOtpSentDesc', { email: otpEmail.trim() })}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label className="sr-only" htmlFor="otp-verify-email">
                  {t('auth.verifyOtpEmailLabel')}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="otp-verify-email"
                    type="email"
                    value={otpEmail}
                    onChange={(e) => setOtpEmail(e.target.value)}
                    placeholder={t('auth.resetEmailPlaceholder')}
                    aria-label={t('auth.verifyOtpEmailLabel')}
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-base sm:text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="sr-only" htmlFor="otp-verify-code">
                  {t('auth.verifyOtpCodeLabel')}
                </label>
                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="otp-verify-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(normalizeEmailOtpToken(e.target.value))}
                    placeholder={t('auth.verifyOtpCodePlaceholder')}
                    aria-label={t('auth.verifyOtpCodeLabel')}
                    maxLength={12}
                    className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-base sm:text-sm tracking-widest font-mono placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="w-full min-h-[44px] bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white py-3 rounded-xl text-sm font-semibold hover:opacity-95 transition flex items-center justify-center gap-2 shadow-md shadow-sky-500/20 disabled:opacity-50"
              >
                {verifyingOtp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('auth.verifyOtpVerifying')}</span>
                  </>
                ) : (
                  <>
                    <span>{t('auth.verifyOtpSubmit')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleSendSignupOtp()}
                disabled={isBusy || otpCooldown > 0}
                className="w-full min-h-[44px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 py-2.5 px-4 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {sendingOtp ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                    <span>{t('auth.verifyOtpSending')}</span>
                  </>
                ) : otpCooldown > 0 ? (
                  <span>{t('auth.verifyOtpCooldown', { seconds: otpCooldown })}</span>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-sky-500" />
                    <span>
                      {otpEmailSent ? t('auth.verifyOtpResendBtn') : t('auth.verifyOtpSendBtn')}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                }}
                className="w-full min-h-[44px] text-xs text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 font-semibold py-2 transition"
              >
                {t('auth.backToLogin')}
              </button>
            </motion.form>
          ) : (
            <motion.div
              key="auth-form-standard"
              {...createSubCardMotionProps({ y: 8, scale: 0.985, duration: 0.24 })}
            >
              {/* 登录 / 注册模式切换 */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/90 dark:bg-slate-800/90 rounded-xl mb-4 border border-slate-200/70 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    authMode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {t('auth.login')}
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    authMode === 'register'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {t('auth.register')}
                </button>
              </div>

              {/* 登录 / 注册表单 */}
              <form onSubmit={handleEmailAuth} className="space-y-3">
                {authMode === 'register' && (
                  <>
                    <div className="space-y-1">
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={username}
                          onChange={handleRegisterUsernameChange}
                          placeholder={t('auth.usernamePlaceholder')}
                          autoComplete="username"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={20}
                          required
                          className={`w-full pl-10 pr-9 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border rounded-xl text-slate-800 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:bg-white dark:focus:bg-slate-800 outline-none transition ${
                            usernameFormatError || usernameCheckStatus === 'taken'
                              ? 'border-red-400 focus:ring-red-400/50 focus:border-red-500'
                              : usernameCheckStatus === 'available'
                              ? 'border-emerald-400 focus:ring-emerald-400/50 focus:border-emerald-500'
                              : 'border-slate-200/90 dark:border-slate-700 focus:ring-sky-500/60 focus:border-sky-500'
                          }`}
                        />
                        {usernameCheckStatus === 'checking' && (
                          <Loader2 className="w-4 h-4 text-sky-500 animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        )}
                        {usernameCheckStatus === 'available' && !usernameFormatError && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        )}
                      </div>
                      {usernameFormatError ? (
                        <p className="text-[11px] text-red-500 dark:text-red-400 px-1 leading-snug">
                          {usernameFormatError}
                        </p>
                      ) : usernameCheckStatus === 'taken' ? (
                        <p className="text-[11px] text-red-500 dark:text-red-400 px-1 leading-snug">
                          {usernameCheckMsg}
                        </p>
                      ) : usernameCheckStatus === 'available' ? (
                        <p className="text-[11px] text-emerald-600 dark:text-emerald-400 px-1 leading-snug">
                          {usernameCheckMsg}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 px-1 leading-snug">
                          {t('auth.usernameRuleHint')}
                        </p>
                      )}
                    </div>

                    <div className="relative">
                      <Sparkles className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={t('auth.nicknameOptional')}
                        maxLength={32}
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                      />
                    </div>
                  </>
                )}

                <div className="relative">
                  {authMode === 'login' && !email.includes('@') ? (
                    <UserIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  ) : (
                    <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  )}
                  <input
                    type={authMode === 'login' ? 'text' : 'email'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      authMode === 'login'
                        ? t('auth.identifierPlaceholder')
                        : t('auth.emailPlaceholder')
                    }
                    autoComplete={authMode === 'login' ? 'username' : 'email'}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                    required
                  />
                </div>

                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                    minLength={6}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition"
                    required
                  />
                </div>

                {authMode === 'login' && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        enterOtpVerificationMode({
                          prefillEmail: email.includes('@') ? email : '',
                          sentAlready: false,
                          fromUsername: false,
                        })
                      }
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 font-medium transition py-1"
                    >
                      {t('auth.verifyOtpEntryBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmailSent(false);
                        setAuthMode('forgot');
                      }}
                      className="text-xs text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 font-semibold transition py-1"
                    >
                      {t('auth.forgotPassword')}
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isBusy ||
                    (authMode === 'register' &&
                      (Boolean(usernameFormatError) ||
                        usernameCheckStatus === 'checking' ||
                        usernameCheckStatus === 'taken'))
                  }
                  className="w-full min-h-[44px] bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white py-3 rounded-xl text-sm font-semibold hover:opacity-95 transition flex items-center justify-center gap-2 shadow-md shadow-sky-500/20 active:scale-[0.99] disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{authMode === 'login' ? t('auth.loggingIn') : t('auth.registering')}</span>
                    </>
                  ) : (
                    <>
                      <span>{authMode === 'login' ? t('auth.loginBtn') : t('auth.registerBtn')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </motion.div>
          )}
          </AnimatePresence>

          {/* 返回主页 */}
          <div className="mt-4 pt-3.5 border-t border-slate-200/70 dark:border-slate-800">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 py-1.5 text-xs font-medium transition"
            >
              {t('auth.backToPortal')}
            </button>
          </div>

          {/* 服务条款与隐私政策 */}
          <div className="mt-3 text-center">
            <p className="text-slate-400 dark:text-slate-500 text-[11px]">
              {t('auth.termsPrefix')}
              <button
                type="button"
                onClick={() => {
                  setLegalTab('tab1');
                  setShowLegalModal(true);
                }}
                className="text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 underline mx-1 cursor-pointer"
              >
                {t('auth.termsLink')}
              </button>
              {t('auth.termsAnd')}
              <button
                type="button"
                onClick={() => {
                  setLegalTab('tab5');
                  setShowLegalModal(true);
                }}
                className="text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 underline mx-1 cursor-pointer"
              >
                {t('auth.privacyLink')}
              </button>
            </p>
          </div>
        </div>
      </motion.div>

      <LanguageSelector variant="floating" />

      <TermsAndPrivacyModal
        isOpen={showLegalModal}
        onClose={() => setShowLegalModal(false)}
        defaultTab={legalTab}
      />
    </div>
  );
};
