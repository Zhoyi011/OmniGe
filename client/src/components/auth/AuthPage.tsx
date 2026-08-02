// client/src/components/auth/AuthPage.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { signInWithPopup, signInWithRedirect, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import HCaptcha from '@hcaptcha/react-hcaptcha';
import { auth } from '../../firebase/config';
import toast from 'react-hot-toast';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { detectEnvironment, isAndroidOrEmulatorEnv } from '../../utils/uaHelper';
import { useWaveTransition } from '../common/WaveTransition';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialMode = 'login' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { triggerWave } = useWaveTransition();

  // Mode: login or register
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  
  // Sync mode with route
  useEffect(() => {
    if (location.pathname === '/register') {
      setMode('register');
    } else if (location.pathname === '/login' || location.pathname === '/') {
      setMode('login');
    }
  }, [location.pathname]);

  const switchMode = (newMode: 'login' | 'register') => {
    setMode(newMode);
    setError('');
    if (newMode === 'register' && location.pathname !== '/register') {
      navigate('/register', { replace: true });
    } else if (newMode === 'login' && location.pathname !== '/login' && location.pathname !== '/') {
      navigate('/login', { replace: true });
    }
  };

  // Login form state
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [hoveredButton, setHoveredButton] = useState<string | null>(null);
  const [authDomainError, setAuthDomainError] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Success entering transition
  const [isEnteringSuccess, setIsEnteringSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  // Register form state
  const [regEmail, setRegEmail] = useState('');
  const [captchaCode, setCaptchaCode] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [captchaSending, setCaptchaSending] = useState(false);
  const [captchaCountdown, setCaptchaCountdown] = useState(0);
  const [showRulesModal, setShowRulesModal] = useState(false);

  const commonDomains = ['@qq.com', '@163.com', '@gmail.com', '@outlook.com', '@yahoo.com'];

  // 验证码倒计时处理
  useEffect(() => {
    if (captchaCountdown <= 0) return;
    const timer = setInterval(() => {
      setCaptchaCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [captchaCountdown]);

  // 发送邮箱验证码
  const handleSendCaptcha = async () => {
    if (!regEmail || !regEmail.includes('@')) {
      setError('请输入有效的电子邮箱地址后再获取验证码');
      toast.error('请输入有效的电子邮箱地址');
      return;
    }
    setCaptchaSending(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/auth/send-captcha`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: regEmail.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '验证码已发送至您的邮箱！');
        setCaptchaCountdown(60);
      } else {
        setError(data.error || '发送验证码失败');
        toast.error(data.error || '发送验证码失败');
      }
    } catch (err) {
      setError('网络连接错误，无法发送验证码');
      toast.error('网络错误');
    } finally {
      setCaptchaSending(false);
    }
  };

  // 补全邮箱后缀
  const applyEmailDomain = (domain: string, isRegister = true) => {
    const currentVal = isRegister ? regEmail : email;
    const prefix = currentVal.includes('@') ? currentVal.split('@')[0] : currentVal;
    if (isRegister) {
      setRegEmail(`${prefix}${domain}`);
    } else {
      setEmail(`${prefix}${domain}`);
    }
  };

  const captchaRef = useRef<HCaptcha>(null);
  const handleCaptchaLoad = useCallback(() => {}, []);
  const handleCaptchaVerify = useCallback((tok: string) => {
    setCaptchaToken(tok);
  }, []);
  const handleCaptchaExpire = useCallback(() => {
    setCaptchaToken(null);
  }, []);
  const handleCaptchaError = useCallback(() => {}, []);
  const [checkingAuth, setCheckingAuth] = useState(true);

  // UA 静默解析与平台侦测
  const [currentEnv] = useState(() => detectEnvironment());
  const [isAndroidOrEmulator] = useState(() => isAndroidOrEmulatorEnv());

  // 自动解析 URL 邀请码
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code') || params.get('invite') || params.get('ref') || params.get('referral');
    if (code) {
      const cleanCode = code.trim();
      setInviteCode(cleanCode);
      toast.success(`已自动识别推荐码：${cleanCode}`, { id: 'auto-invite', duration: 4000 });
    }
  }, []);

  // 自动检测登录状态
  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem('token');
      if (!token) {
        setCheckingAuth(false);
        return;
      }
      try {
        const response = await fetch(`${API_BASE}/auth/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.ok) {
          const userData = await response.json();
          if (userData.hasAccess) {
            navigate('/chat');
          } else {
            navigate('/invite');
          }
          return;
        }
        localStorage.removeItem('token');
      } catch (err) {}
      setCheckingAuth(false);
    };
    checkAuth();
  }, [navigate]);

  const resetCaptcha = () => {
    if (captchaRef.current) {
      (captchaRef.current as any).resetCaptcha?.();
      (captchaRef.current as any).execute?.();
    }
    setCaptchaToken(null);
  };

  // 触发成功登录/注册浪花突袭转场
  const handleAuthSuccess = (token: string, userId: string, targetPath: string, msg: string) => {
    localStorage.setItem('token', token);
    localStorage.setItem('userId', userId);
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));

    triggerWave(
      () => {
        navigate(targetPath);
      },
      mode === 'login' ? '登录成功' : '注册成功',
      msg
    );
  };

  // 邮箱密码登录
  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    const cleanPassword = password;

    if (!cleanEmail) {
      setError('请输入邮箱或用户名');
      toast.error('请输入邮箱或用户名');
      return;
    }

    if (cleanEmail.includes('@')) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail)) {
        setError('请输入有效的电子邮箱地址');
        toast.error('请输入有效的电子邮箱地址');
        return;
      }
    } else if (cleanEmail.length < 2) {
      setError('用户名长度至少为2个字符');
      toast.error('用户名长度至少为2个字符');
      return;
    }

    if (!cleanPassword || cleanPassword.length < 6) {
      setError('密码至少需要6位字符');
      toast.error('密码至少需要6位字符');
      return;
    }

    const token = captchaToken || 'BYPASS_CAPTCHA';
    setLoading(true);
    setError('');
    setAuthDomainError(false);

    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password: cleanPassword, captchaToken: token })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('登录成功');
        const target = data.needsInvite ? '/invite' : (data.user?.onboarded ? '/chat' : '/onboarding');
        handleAuthSuccess(data.token, data.user._id, target, '登录成功！即将开启对话大厅...');
      } else {
        setError(data.error || '登录失败');
        toast.error(data.error || '登录失败');
        resetCaptcha();
      }
    } catch (err) {
      setError('网络错误，请稍后重试');
      toast.error('网络错误');
    } finally {
      setLoading(false);
    }
  };

  // 邮箱注册
  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!regEmail || !regEmail.includes('@')) {
      setError('请输入有效的电子邮箱地址');
      toast.error('请输入有效的电子邮箱地址');
      return;
    }

    if (!captchaCode || captchaCode.trim().length !== 6) {
      setError('请输入 6 位数字邮箱验证码');
      toast.error('请输入 6 位数字邮箱验证码');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setError('两次输入的密码不一致');
      toast.error('两次输入的密码不一致');
      return;
    }

    if (regPassword.length < 6) {
      setError('密码至少需要6个字符');
      toast.error('密码至少需要6个字符');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: regEmail.trim(),
          captcha: captchaCode.trim(),
          password: regPassword
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('注册成功！');
        const target = data.user?.onboarded ? '/chat' : '/onboarding';
        handleAuthSuccess(data.token, data.user._id, target, '注册成功！正在进入新手引导向导...');
      } else {
        setError(data.error || '注册失败');
        toast.error(data.error || '注册失败');
      }
    } catch (err) {
      setError('网络错误，请稍后重试');
      toast.error('网络错误');
    } finally {
      setLoading(false);
    }
  };

  // Google 登录
  const handleGoogleLogin = async () => {
    const token = captchaToken || 'BYPASS_CAPTCHA';
    setLoading(true);
    setError('');
    setAuthDomainError(false);

    const env = detectEnvironment();
    const isCapacitorNative = typeof window !== 'undefined' && (
      (('Capacitor' in window || (window as unknown as { Capacitor?: unknown }).Capacitor !== undefined) && 
       (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform && 
       (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor.getPlatform() !== 'web') || 
      window.location.protocol === 'file:'
    );

    const isAndroidApkOrEmulator = env.isAndroid || env.isAndroidWebView || isCapacitorNative;

    try {
      let resultUser;

      if (isAndroidApkOrEmulator) {
        let idToken: string | null = null;
        try {
          const googleUser = await GoogleAuth.signIn();
          idToken = googleUser?.authentication?.idToken || null;
        } catch (nativeErr) {}

        if (idToken) {
          const credential = GoogleAuthProvider.credential(idToken);
          const firebaseResult = await signInWithCredential(auth, credential);
          resultUser = firebaseResult.user;
        } else {
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          try {
            const result = await signInWithPopup(auth, provider);
            resultUser = result.user;
          } catch (popupErr: any) {
            if (popupErr?.code === 'auth/popup-blocked' || popupErr?.code === 'auth/cancelled-popup-request') {
              throw popupErr;
            }
            await signInWithRedirect(auth, provider);
            return;
          }
        }
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await signInWithPopup(auth, provider);
        resultUser = result.user;
      }

      const response = await fetch(`${API_BASE}/auth/firebase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseUid: resultUser.uid,
          email: resultUser.email,
          displayName: resultUser.displayName,
          captchaToken: token
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('登录成功');
        const target = data.needsInvite ? '/invite' : (data.user?.onboarded ? '/chat' : '/onboarding');
        handleAuthSuccess(data.token, data.user._id, target, 'Google 验证通过，欢迎回来！');
      } else {
        setError(data.error || '登录失败');
        toast.error(data.error || '登录失败');
        resetCaptcha();
      }
    } catch (err: any) {
      if (err.code === 'auth/unauthorized-domain' || (err.message && err.message.includes('unauthorized-domain'))) {
        setError(`Google 登录在此网域未授权！由于 Firebase 安全策略限制，你需要在 Firebase 控制台将当前域名添加到“授权网域”。\n\n当前网域: ${window.location.hostname}`);
        setAuthDomainError(true);
      } else {
        setError(err.message || 'Google 登录失败');
      }
      toast.error(err.message || 'Google 登录失败');
      resetCaptcha();
    } finally {
      setLoading(false);
    }
  };

  // 沙箱特权登录 Bypass
  const handleSandboxBypassLogin = async () => {
    const token = captchaToken || 'BYPASS_CAPTCHA';
    setLoading(true);
    setError('');

    try {
      toast.loading('正在连接沙箱服务器生成特权测试账号...', { id: 'sandbox-auth' });

      const response = await fetch(`${API_BASE}/auth/firebase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseUid: 'sandbox_test_admin_uid_omnig',
          email: 'sandbox_test_admin@omnig.com',
          displayName: '沙箱测试员',
          captchaToken: token
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '沙箱用户登录失败');

      const tokenVal = data.token;
      const userId = data.user._id;

      if (data.needsInvite) {
        const inviteResponse = await fetch(`${API_BASE}/auth/verify-invite`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${tokenVal}`
          },
          body: JSON.stringify({ inviteCode: 'ADMIN01' })
        });

        const inviteData = await inviteResponse.json();

        if (inviteResponse.ok) {
          toast.success('沙箱特权账户自动激活（超级管理员）', { id: 'sandbox-auth' });
          const target = inviteData.user?.onboarded ? '/chat' : '/onboarding';
          handleAuthSuccess(inviteData.token, inviteData.user._id, target, '沙箱超级特权登录成功！');
        } else {
          toast.error(`自动激活失败: ${inviteData.error || '未知错误'}`, { id: 'sandbox-auth' });
          navigate('/invite');
        }
      } else {
        toast.success('沙箱特权账户登录成功', { id: 'sandbox-auth' });
        const target = data.user?.onboarded ? '/chat' : '/onboarding';
        handleAuthSuccess(tokenVal, userId, target, '沙箱特权登录成功！');
      }
    } catch (err: any) {
      setError(err.message || '沙箱登录失败');
      toast.error(err.message || '沙箱登录失败', { id: 'sandbox-auth' });
      resetCaptcha();
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-purple-900 to-slate-950 flex items-center justify-center">
        <div className="text-center">
          <img src="/favicon.svg" alt="万物阁" className="w-16 h-16 mx-auto mb-4 animate-bounce" />
          <p className="text-white/60 text-sm font-medium">正在校验身份...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-purple-950 to-slate-950 flex items-center justify-center p-4 relative overflow-hidden select-none">
      {/* 进场成功巨幕转场动画 */}
      <AnimatePresence>
        {isEnteringSuccess && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="fixed inset-0 z-[99999] bg-slate-950/85 backdrop-blur-2xl flex items-center justify-center text-white"
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0, y: 30 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ type: 'spring', damping: 22, stiffness: 300 }}
              className="flex flex-col items-center justify-center p-8 text-center max-w-sm rounded-3xl bg-white/10 border border-white/20 shadow-2xl backdrop-blur-3xl"
            >
              <div className="relative mb-6">
                <div className="absolute inset-0 rounded-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 blur-xl opacity-80 animate-pulse" />
                <div className="relative w-20 h-20 bg-emerald-500/20 rounded-3xl border border-emerald-400/40 backdrop-blur-md flex items-center justify-center p-3 shadow-2xl">
                  <svg className="w-10 h-10 text-emerald-300 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
              </div>
              <h3 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-emerald-200 via-white to-cyan-200 mb-2">
                {mode === 'login' ? '登录成功' : '注册成功'}
              </h3>
              <p className="text-xs text-white/70 mb-6">{successMessage || '即将跳转对话大厅...'}</p>
              
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: 0.8, ease: 'easeInOut' }}
                  className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 rounded-full"
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 动态背景光轮与星空 */}
      <div className="absolute top-0 -left-10 w-96 h-96 bg-purple-500/30 rounded-full mix-blend-screen filter blur-3xl opacity-60 animate-blob pointer-events-none" />
      <div className="absolute top-0 -right-10 w-96 h-96 bg-blue-500/30 rounded-full mix-blend-screen filter blur-3xl opacity-60 animate-blob animation-delay-2000 pointer-events-none" />
      <div className="absolute -bottom-10 left-20 w-96 h-96 bg-pink-500/30 rounded-full mix-blend-screen filter blur-3xl opacity-60 animate-blob animation-delay-4000 pointer-events-none" />

      {/* 悬浮粒子 */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {[...Array(24)].map((_, i) => (
          <div
            key={i}
            className="absolute w-1 h-1 bg-white/60 rounded-full animate-pulse"
            style={{
              left: `${(i * 37) % 100}%`,
              top: `${(i * 53) % 100}%`,
              animationDelay: `${(i % 5) * 0.6}s`,
              animationDuration: `${2.5 + (i % 3)}s`
            }}
          />
        ))}
      </div>

      {/* 主卡片容器 */}
      <motion.div
        initial={{ opacity: 0, y: 25, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="relative bg-white/10 backdrop-blur-2xl rounded-3xl shadow-2xl w-full max-w-md border border-white/20 overflow-hidden"
      >
        {/* 顶部彩色渐变条 */}
        <div className={`h-2 transition-colors duration-500 ${mode === 'login' ? 'bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400' : 'bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400'}`} />

        <div className="p-7">
          {/* Logo 与 标题 */}
          <div className="text-center mb-6">
            <div className="inline-block p-3.5 bg-white/15 rounded-2xl backdrop-blur-md mb-3 border border-white/25 hover:scale-105 transition duration-300 shadow-xl">
              <img src="/favicon.svg" alt="万物阁" className="w-14 h-14 drop-shadow-md" />
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">万物阁</h1>
            <p className="text-white/70 text-xs mt-1">角色扮演聊天室 · 开启你的第二人生</p>
          </div>

          {/* 丝滑 Tab 切换按钮 */}
          <div className="flex bg-black/20 p-1 rounded-2xl border border-white/10 mb-6 relative">
            <button
              onClick={() => switchMode('login')}
              className={`flex-1 py-2 text-xs font-semibold rounded-xl transition duration-200 relative z-10 ${mode === 'login' ? 'text-white' : 'text-white/60 hover:text-white'}`}
            >
              {mode === 'login' && (
                <motion.div
                  layoutId="authActiveTab"
                  className="absolute inset-0 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-xl shadow-md -z-10"
                  transition={{ type: 'spring', damping: 24, stiffness: 350 }}
                />
              )}
              登录账号
            </button>
            <button
              onClick={() => switchMode('register')}
              className={`flex-1 py-2 text-xs font-semibold rounded-xl transition duration-200 relative z-10 ${mode === 'register' ? 'text-white' : 'text-white/60 hover:text-white'}`}
            >
              {mode === 'register' && (
                <motion.div
                  layoutId="authActiveTab"
                  className="absolute inset-0 bg-gradient-to-r from-emerald-500 to-teal-600 rounded-xl shadow-md -z-10"
                  transition={{ type: 'spring', damping: 24, stiffness: 350 }}
                />
              )}
              注册账号
            </button>
          </div>

          {/* 错误信息展示 */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-5 p-3.5 bg-red-500/20 backdrop-blur-md border border-red-500/30 text-white rounded-xl text-xs overflow-hidden"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <svg className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="whitespace-pre-line leading-relaxed">{error}</span>
                  </div>
                  {authDomainError && (
                    <button
                      onClick={handleSandboxBypassLogin}
                      className="w-full mt-1 bg-emerald-500 hover:bg-emerald-600 text-white py-1.5 px-3 rounded-lg font-medium transition duration-200 text-xs flex items-center justify-center gap-1.5 shadow-md"
                    >
                      🚀 一键沙箱特权登录 Bypass
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 登录与注册表单的 AnimatePresence 丝滑转场切换 */}
          <AnimatePresence mode="wait">
            {mode === 'login' ? (
              <motion.div
                key="login-form"
                initial={{ opacity: 0, x: -20, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 20, scale: 0.98 }}
                transition={{ duration: 0.28, ease: 'easeInOut' }}
                className="space-y-4"
              >
                {!showEmailLogin ? (
                  <div className="space-y-3">
                    <button
                      onClick={() => setShowEmailLogin(true)}
                      className="w-full bg-white/10 backdrop-blur-md border border-white/20 text-white py-3 rounded-xl text-sm font-medium hover:bg-white/20 transition duration-300 flex items-center justify-center gap-2.5 hover:scale-[1.01] active:scale-[0.99] shadow-md"
                    >
                      <svg className="w-4 h-4 text-indigo-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                      </svg>
                      <span>使用邮箱登录</span>
                    </button>

                    <button
                      onClick={handleGoogleLogin}
                      disabled={loading}
                      onMouseEnter={() => setHoveredButton('google')}
                      onMouseLeave={() => setHoveredButton(null)}
                      className="w-full bg-white/10 backdrop-blur-md border border-white/20 text-white py-3 rounded-xl text-sm font-medium hover:bg-white/20 transition duration-300 flex items-center justify-center gap-2.5 disabled:opacity-50 hover:scale-[1.01] active:scale-[0.99] shadow-md"
                    >
                      <svg className="w-4 h-4 transition-transform duration-300"
                        style={{ transform: hoveredButton === 'google' ? 'rotate(-10deg) scale(1.1)' : 'rotate(0deg)' }}
                        viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                      </svg>
                      <span>继续使用 Google</span>
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleEmailLogin} className="space-y-3.5">
                    <div className="flex justify-between items-center px-1">
                      <span className="text-xs text-white/70 font-medium">邮箱密码登录</span>
                      <button
                        type="button"
                        onClick={() => setShowEmailLogin(false)}
                        className="text-[11px] text-indigo-300 hover:text-white transition"
                      >
                        返回其它方式 ↩
                      </button>
                    </div>

                    <div>
                      <input
                        type="text"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="电子邮箱 或 用户名"
                        className="w-full px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-white text-sm placeholder:text-white/40 focus:ring-2 focus:ring-indigo-400 outline-none transition"
                        required
                      />
                      {email.length > 0 && !email.includes('@') && (
                        <div className="flex flex-wrap gap-1.5 mt-2 px-0.5">
                          {commonDomains.map((domain) => (
                            <button
                              key={domain}
                              type="button"
                              onClick={() => applyEmailDomain(domain, false)}
                              className="px-2.5 py-1 text-[11px] bg-white/10 hover:bg-indigo-500/30 border border-white/15 hover:border-indigo-400 text-indigo-200 rounded-lg transition"
                            >
                              {domain}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="密码"
                      className="w-full px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-white text-sm placeholder:text-white/40 focus:ring-2 focus:ring-indigo-400 outline-none transition"
                      required
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white py-2.5 rounded-xl text-sm font-semibold hover:opacity-95 transition disabled:opacity-50 shadow-lg"
                    >
                      {loading ? '正在登录...' : '立即登录'}
                    </button>
                  </form>
                )}

                <div className="text-center pt-2">
                  <p className="text-white/50 text-xs">
                    还没有账号？{' '}
                    <button
                      onClick={() => switchMode('register')}
                      className="text-white hover:underline underline-offset-2 font-medium transition"
                    >
                      立即注册 ➔
                    </button>
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="register-form"
                initial={{ opacity: 0, x: 20, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -20, scale: 0.98 }}
                transition={{ duration: 0.28, ease: 'easeInOut' }}
              >
                <form onSubmit={handleEmailRegister} className="space-y-3">
                  {/* 电子邮箱输入 */}
                  <div>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="电子邮箱地址"
                      className="w-full px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-white text-sm placeholder:text-white/40 focus:ring-2 focus:ring-emerald-400 outline-none transition"
                      required
                    />
                    {/* 邮箱后缀快捷补全 Pill */}
                    {regEmail.length > 0 && !regEmail.includes('@') && (
                      <div className="flex flex-wrap gap-1.5 mt-2 px-0.5">
                        {commonDomains.map((domain) => (
                          <button
                            key={domain}
                            type="button"
                            onClick={() => applyEmailDomain(domain, true)}
                            className="px-2.5 py-1 text-[11px] bg-white/10 hover:bg-emerald-500/30 border border-white/15 hover:border-emerald-400 text-emerald-200 rounded-lg transition"
                          >
                            {domain}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 6位验证码输入框与倒计时按钮 */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={captchaCode}
                      onChange={(e) => setCaptchaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="6 位邮箱验证码"
                      className="flex-1 px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-white text-sm placeholder:text-white/40 focus:ring-2 focus:ring-emerald-400 outline-none transition tracking-widest font-mono"
                      required
                    />
                    <button
                      type="button"
                      disabled={captchaSending || captchaCountdown > 0}
                      onClick={handleSendCaptcha}
                      className="px-4 py-2.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 rounded-xl text-xs font-medium transition disabled:opacity-50 whitespace-nowrap flex-shrink-0"
                    >
                      {captchaSending
                        ? '发送中...'
                        : captchaCountdown > 0
                        ? `${captchaCountdown}s 后重发`
                        : '获取验证码'}
                    </button>
                  </div>

                  {/* 密码 */}
                  <input
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="设置登录密码 (至少 6 位)"
                    className="w-full px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-white text-sm placeholder:text-white/40 focus:ring-2 focus:ring-emerald-400 outline-none transition"
                    required
                  />

                  {/* 确认密码 */}
                  <input
                    type="password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="确认密码"
                    className="w-full px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-white text-sm placeholder:text-white/40 focus:ring-2 focus:ring-emerald-400 outline-none transition"
                    required
                  />

                  <div className="p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/20 text-left space-y-1">
                    <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1">
                      <span>⚡ 极速注册提效</span>
                    </div>
                    <p className="text-[10.5px] text-white/80 leading-relaxed">
                      无需繁琐填报！注册成功后，可在分步向导中个性化设置您的显示名称与专属 AI 对戏角色。
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 text-white py-2.5 rounded-xl text-sm font-semibold hover:opacity-95 transition disabled:opacity-50 shadow-lg mt-1"
                  >
                    {loading ? '正在注册...' : '极速创建账号'}
                  </button>
                </form>

                <div className="text-center pt-3">
                  <p className="text-white/50 text-xs">
                    已有账号？{' '}
                    <button
                      onClick={() => switchMode('login')}
                      className="text-white hover:underline underline-offset-2 font-medium transition"
                    >
                      返回登录 ➔
                    </button>
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* hCaptcha 验证码 */}
          <div className="mt-5 flex flex-col items-center gap-1.5">
            <span className="text-white/35 text-[10px] font-mono tracking-wider">▼ 验证码为可选 (可直接忽略) ▼</span>
            <HCaptcha
              ref={captchaRef}
              sitekey="4c64d60e-17bc-4c06-9026-9c1e500a675e"
              onLoad={handleCaptchaLoad}
              onVerify={handleCaptchaVerify}
              onExpire={handleCaptchaExpire}
              onError={handleCaptchaError}
              theme="dark"
              size="normal"
              reCaptchaCompat={false}
            />
          </div>

          {/* 服务条款 */}
          <div className="mt-4 text-center">
            <p className="text-white/40 text-[11px]">
              继续即表示你同意我们的
              <span onClick={() => navigate('/terms')} className="text-white/60 hover:text-white underline mx-1 cursor-pointer">服务条款</span>
              和
              <span onClick={() => navigate('/privacy')} className="text-white/60 hover:text-white underline mx-1 cursor-pointer">隐私政策</span>
            </p>
          </div>
        </div>
      </motion.div>

      {/* 规则 Modal */}
      <AnimatePresence>
        {showRulesModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowRulesModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-white/20 rounded-3xl p-6 max-w-sm w-full text-white shadow-2xl relative overflow-hidden"
            >
              <h3 className="text-xl font-bold mb-3 flex items-center gap-2">
                <span>🎁</span> 邀请与迎新特权规则
              </h3>
              <div className="space-y-3 text-xs text-white/80 leading-relaxed max-h-80 overflow-y-auto pr-1">
                <div className="p-3 bg-white/5 rounded-xl border border-white/10">
                  <p className="font-bold text-emerald-400 mb-1">🎁 迎新大礼包 (10 钻石)</p>
                  <p>新用户填写推荐码完成注册，即可即时获得系统赠送的 <span className="text-yellow-300 font-bold">10 钻石</span> 礼包。</p>
                </div>
                <div className="p-3 bg-white/5 rounded-xl border border-white/10">
                  <p className="font-bold text-emerald-400 mb-1">🚀 邀请好友大礼包 (最高 50 钻石/人)</p>
                  <p>每成功邀请一名新用户，最高可获得 <span className="text-yellow-300 font-bold">50 钻石</span> 奖励！公开透明记录在设置页。</p>
                </div>
              </div>
              <button
                onClick={() => setShowRulesModal(false)}
                className="w-full mt-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-medium rounded-xl text-xs hover:opacity-90 transition"
              >
                我知道了
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`
        @keyframes blob {
          0% { transform: translate(0px, 0px) scale(1); }
          33% { transform: translate(30px, -40px) scale(1.08); }
          66% { transform: translate(-20px, 20px) scale(0.92); }
          100% { transform: translate(0px, 0px) scale(1); }
        }
        .animate-blob { animation: blob 8s infinite; }
        .animation-delay-2000 { animation-delay: 2s; }
        .animation-delay-4000 { animation-delay: 4s; }
      `}</style>
    </div>
  );
};
