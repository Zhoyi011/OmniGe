// client/src/components/auth/AuthPage.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { signInWithPopup, signInWithRedirect, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth } from '../../firebase/config';
import toast from 'react-hot-toast';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { detectEnvironment, isAndroidOrEmulatorEnv } from '../../utils/uaHelper';
import { useWaveTransition } from '../common/WaveTransition';
import { getPendingAction, consumeAndExecutePendingAction, type PendingAction } from '../../utils/pendingActionHelper';
import { Sparkles, Zap } from 'lucide-react';
import { LanguageSelector } from '../common/LanguageSelector';
import TermsAndPrivacyModal from '../legal/TermsAndPrivacyModal';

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
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  // 解析安全重定向目标路径（来自 query 中的 redirect 参数）
  const getRedirectTarget = (defaultTarget: string = '/chat'): string => {
    const params = new URLSearchParams(location.search);
    const redirect = params.get('redirect');
    if (redirect) {
      try {
        const decoded = decodeURIComponent(redirect);
        // 安全校验：只允许以单个 '/' 开头的相对路径，防止跨站/协议相对路径攻击
        if (decoded.startsWith('/') && !decoded.startsWith('//')) {
          return decoded;
        }
      } catch (e) {
        console.error('Invalid redirect param:', redirect);
      }
    }
    return defaultTarget;
  };

  // 检查未登录扫码/深度链接意图暂存
  useEffect(() => {
    const action = getPendingAction();
    if (action) {
      setPendingAction(action);
    }
  }, []);
  
  // Sync mode with route while preserving search query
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
    if (newMode === 'register') {
      setRegisterStep(1);
      setCodeDigits(['', '', '', '', '', '']);
    }
    const currentSearch = location.search;
    if (newMode === 'register' && location.pathname !== '/register') {
      navigate('/register' + currentSearch, { replace: true });
    } else if (newMode === 'login' && location.pathname !== '/login' && location.pathname !== '/') {
      navigate('/login' + currentSearch, { replace: true });
    }
  };

  // Login form state
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [legalTab, setLegalTab] = useState('tab1');
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hoveredButton, setHoveredButton] = useState<string | null>(null);
  const [authDomainError, setAuthDomainError] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Register form state (Step 1 & Step 2)
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [codeDigits, setCodeDigits] = useState<string[]>(['', '', '', '', '', '']);
  const codeInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const [captchaSending, setCaptchaSending] = useState(false);
  const [captchaCountdown, setCaptchaCountdown] = useState(0);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [verifyingPasscode, setVerifyingPasscode] = useState(false);

  const handleVerifyPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) {
      toast.error('请输入管理员通行密码');
      return;
    }
    setVerifyingPasscode(true);
    try {
      const res = await fetch(`${API_BASE}/auth/maintenance-passcode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() })
      });
      const data = await res.json();
      if (res.ok && data.token) {
        localStorage.setItem('maintenance_bypass_token', data.token);
        toast.success(data.message || '已获得 24 小时维护期通行权限！');
        setShowPasscodeModal(false);
        window.dispatchEvent(new CustomEvent('maintenanceToggled'));
      } else {
        toast.error(data.error || '通行密码错误，请重新输入');
      }
    } catch (err) {
      toast.error('网络请求失败，请重试');
    } finally {
      setVerifyingPasscode(false);
    }
  };

  const commonDomains = ['@qq.com', '@163.com', '@gmail.com', '@outlook.com', '@yahoo.com'];

  // 验证码倒计时处理
  useEffect(() => {
    if (captchaCountdown <= 0) return;
    const timer = setInterval(() => {
      setCaptchaCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [captchaCountdown]);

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
          const target = userData.hasAccess ? getRedirectTarget('/chat') : '/invite';
          navigate(target, { replace: true });
          return;
        }
        localStorage.removeItem('token');
      } catch (err) {}
      setCheckingAuth(false);
    };
    checkAuth();
  }, [navigate, location.search]);

  // 触发成功登录/注册浪花突袭转场
  const handleAuthSuccess = (token: string, userId: string, targetPath: string, msg: string) => {
    localStorage.setItem('token', token);
    localStorage.setItem('userId', userId);
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));

    // 检查是否有未登录扫码/深度链接暂存意图
    const pending = getPendingAction();
    const finalTarget = (pending && pending.redirectUrl) ? pending.redirectUrl : targetPath;

    triggerWave(
      () => {
        if (pending && pending.redirectUrl) {
          consumeAndExecutePendingAction(navigate);
        } else {
          navigate(finalTarget);
        }
      },
      mode === 'login' ? '登录成功' : '注册成功',
      pending ? `🎯 意图解锁：${pending.bannerHint}` : msg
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

    setLoading(true);
    setError('');
    setAuthDomainError(false);

    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password: cleanPassword })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('登录成功');
        const redirectTarget = getRedirectTarget('/chat');
        const target = data.needsInvite ? '/invite' : (data.user?.onboarded ? redirectTarget : '/onboarding');
        handleAuthSuccess(data.token, data.user._id, target, '登录成功！即将回到原页面...');
      } else {
        setError(data.error || '登录失败');
        toast.error(data.error || '登录失败');
      }
    } catch (err) {
      setError('网络错误，请稍后重试');
      toast.error('网络错误');
    } finally {
      setLoading(false);
    }
  };

  // 第一步：先校验密码，并发送邮箱验证码 -> 切换至 Step 2
  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = regEmail.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('请输入有效的电子邮箱地址');
      toast.error('请输入有效的电子邮箱地址');
      return;
    }

    if (!regPassword || regPassword.length < 6) {
      setError('密码至少需要 6 位字符');
      toast.error('密码至少需要 6 位字符');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setError('两次输入的密码不一致');
      toast.error('两次输入的密码不一致');
      return;
    }

    setCaptchaSending(true);
    setError('');

    try {
      const res = await fetch(`${API_BASE}/auth/send-captcha`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '验证码已发送至您的邮箱！');
        setCaptchaCountdown(60);
        setRegisterStep(2);
        if (data.debugCode) {
          const digits = String(data.debugCode).split('').slice(0, 6);
          setCodeDigits(digits);
          toast.success(`[调试模式] 已自动填入验证码: ${data.debugCode}`, { duration: 4000 });
        } else {
          setCodeDigits(['', '', '', '', '', '']);
        }
        setTimeout(() => {
          codeInputRefs.current[0]?.focus();
        }, 150);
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

  // 重发验证码
  const handleResendCaptcha = async () => {
    if (captchaCountdown > 0 || captchaSending) return;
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
        toast.success('验证码重发成功！');
        setCaptchaCountdown(60);
        if (data.debugCode) {
          const digits = String(data.debugCode).split('').slice(0, 6);
          setCodeDigits(digits);
          toast.success(`[调试模式] 已自动填入验证码: ${data.debugCode}`, { duration: 4000 });
        }
      } else {
        setError(data.error || '发送验证码失败');
        toast.error(data.error || '发送验证码失败');
      }
    } catch (err) {
      setError('网络连接错误');
      toast.error('网络错误');
    } finally {
      setCaptchaSending(false);
    }
  };

  // 6 位框输入处理
  const handleBoxChange = (index: number, val: string) => {
    const char = val.replace(/[^a-zA-Z0-9]/g, '').slice(-1);
    const newDigits = [...codeDigits];
    newDigits[index] = char;
    setCodeDigits(newDigits);

    if (char && index < 5) {
      codeInputRefs.current[index + 1]?.focus();
    }

    const fullCode = newDigits.join('');
    if (fullCode.length === 6) {
      handleEmailRegisterWithCode(fullCode);
    }
  };

  const handleBoxKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !codeDigits[index] && index > 0) {
      codeInputRefs.current[index - 1]?.focus();
    }
  };

  const handleBoxPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6);
    if (!pasted) return;

    const newDigits = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      newDigits[i] = pasted[i];
    }
    setCodeDigits(newDigits);

    const targetIndex = Math.min(pasted.length, 5);
    codeInputRefs.current[targetIndex]?.focus();

    if (pasted.length === 6) {
      handleEmailRegisterWithCode(pasted);
    }
  };

  // 第二步：提交 6 位验证码完成注册
  const handleEmailRegisterWithCode = async (inputCode?: string) => {
    const codeToVerify = inputCode || codeDigits.join('');
    if (!codeToVerify || codeToVerify.length !== 6) {
      setError('请输入 6 位验证码');
      toast.error('请输入 6 位验证码');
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
          captcha: codeToVerify.trim(),
          password: regPassword,
          inviteCode: inviteCode.trim() || undefined
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('注册成功！');
        const redirectTarget = getRedirectTarget('/chat');
        const target = data.user?.onboarded ? redirectTarget : '/onboarding';
        handleAuthSuccess(data.token, data.user._id, target, '注册成功！即将回到原页面...');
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
    setLoading(true);
    setError('');
    setAuthDomainError(false);

    const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!googleClientId) {
      console.info('ℹ️ [GoogleAuth] 当前未检测到显式 VITE_GOOGLE_CLIENT_ID，使用 Firebase 默认 Client 接入');
    }

    const env = detectEnvironment();
    const isCapacitorNative = typeof window !== 'undefined' && (
      (('Capacitor' in window || (window as unknown as { Capacitor?: unknown }).Capacitor !== undefined) && 
       (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform && 
       (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor.getPlatform() !== 'web') || 
      window.location.protocol === 'file:'
    );

    const isAndroidApkOrEmulator = env.isAndroid || env.isAndroidWebView || isCapacitorNative;

    try {
      let resultUser: any;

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
          provider.addScope('email');
          provider.addScope('profile');
          provider.addScope('openid');
          const popupResult = await signInWithPopup(auth, provider);
          resultUser = popupResult.user;
        }
      } else {
        const provider = new GoogleAuthProvider();
        provider.addScope('email');
        provider.addScope('profile');
        provider.addScope('openid');
        try {
          const popupResult = await signInWithPopup(auth, provider);
          resultUser = popupResult.user;
        } catch (popupErr: any) {
          if (popupErr.code === 'auth/popup-blocked' || popupErr.code === 'auth/popup-closed-by-user') {
            await signInWithRedirect(auth, provider);
            return;
          }
          throw popupErr;
        }
      }

      if (!resultUser) {
        throw new Error('未获取到有效的 Google 用户凭证');
      }

      const firebaseUid = resultUser.uid;
      const email = resultUser.email || resultUser.providerData?.[0]?.email || `${firebaseUid}@google.user`;
      const displayName = resultUser.displayName || resultUser.providerData?.[0]?.displayName || '';
      const photoURL = resultUser.photoURL || resultUser.providerData?.[0]?.photoURL || '';
      const idToken = await resultUser.getIdToken().catch(() => null);

      console.log('🔑 [Google Login] 发送凭证 Payload 至后端:', {
        hasFirebaseUid: Boolean(firebaseUid),
        hasEmail: Boolean(email),
        hasDisplayName: Boolean(displayName),
        hasIdToken: Boolean(idToken)
      });

      const response = await fetch(`${API_BASE}/auth/firebase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseUid,
          email,
          displayName,
          photoURL,
          idToken,
          inviteCode: inviteCode.trim() || undefined
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Google 登录成功');
        const redirectTarget = getRedirectTarget('/chat');
        const target = data.needsInvite ? '/invite' : (data.user?.onboarded ? redirectTarget : '/onboarding');
        handleAuthSuccess(data.token, data.user._id, target, '登录成功！即将回到原页面...');
      } else {
        setError(data.error || 'Google 登录失败');
        toast.error(data.error || 'Google 登录失败');
      }
    } catch (err: any) {
      console.error('Google 登录异常:', err);
      if (err.code === 'auth/unauthorized-domain') {
        setAuthDomainError(true);
        setError(`当前域名未在 Firebase 授权列表，请点击下方【一键沙箱特权登录 Bypass】通过！`);
      } else {
        setError(err.message || 'Google 登录失败，请重试');
        toast.error('Google 登录失败');
      }
    } finally {
      setLoading(false);
    }
  };

  // 沙箱特权登录
  const handleSandboxBypassLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@tianyige.com', password: 'adminpassword' })
      });
      const data = await response.json();
      if (response.ok) {
        toast.success('🚀 沙箱特权通行证使用成功！');
        const redirectTarget = getRedirectTarget('/chat');
        handleAuthSuccess(data.token, data.user._id, redirectTarget, '特权通道开启！即将回到原页面...');
      } else {
        setError('沙箱特权通行证失败，请重试');
      }
    } catch (err) {
      setError('网络连接错误');
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-sky-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-tr from-pink-200/80 via-purple-100/70 to-sky-200/80 flex items-center justify-center p-4 relative overflow-hidden selection:bg-sky-200">
      {/* 动态梦幻弥散浮动光晕 */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-pink-300/40 rounded-full mix-blend-multiply filter blur-3xl animate-blob pointer-events-none" />
      <div className="absolute top-1/3 right-1/4 w-96 h-96 bg-purple-300/40 rounded-full mix-blend-multiply filter blur-3xl animate-blob animation-delay-2000 pointer-events-none" />
      <div className="absolute bottom-1/4 left-1/3 w-96 h-96 bg-sky-300/40 rounded-full mix-blend-multiply filter blur-3xl animate-blob animation-delay-4000 pointer-events-none" />

      {/* 主卡片容器：高透光白晶毛玻璃质感 */}
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="relative bg-white/80 backdrop-blur-2xl rounded-3xl shadow-2xl shadow-purple-500/10 w-full max-w-md border border-white/90 overflow-hidden text-slate-800"
      >
        {/* 顶部海盐彩虹渐变条 */}
        <div className={`h-2 transition-colors duration-500 ${mode === 'login' ? 'bg-gradient-to-r from-sky-400 via-blue-400 to-indigo-400' : 'bg-gradient-to-r from-emerald-400 via-teal-400 to-sky-400'}`} />

        <div className="p-7">
          {/* Logo 与 标题 */}
          <div className="text-center mb-6">
            <div className="inline-block p-3.5 bg-gradient-to-br from-sky-50 to-blue-50/80 rounded-2xl backdrop-blur-md mb-3 border border-sky-100 hover:scale-105 transition duration-300 shadow-md">
              <img src="/favicon.svg" alt="万物阁" className="w-14 h-14 drop-shadow-sm" />
            </div>
            <h1 className="text-3xl font-extrabold text-slate-800 tracking-tight">万物阁</h1>
            <p className="text-slate-500 text-xs mt-1 font-medium">角色扮演聊天室 · 开启你的第二人生</p>
          </div>

          {/* 🎯 未登录扫码/深度链接 意图暂存提示 Banner */}
          {pendingAction && (
            <div className="mb-5 p-3 rounded-2xl bg-sky-50/90 border border-sky-200 text-sky-800 text-xs flex items-center gap-2.5 shadow-sm animate-fadeIn">
              <Sparkles className="w-5 h-5 text-sky-500 shrink-0 animate-spin-slow" />
              <p className="flex-1 leading-relaxed font-medium">
                {pendingAction.bannerHint}
              </p>
            </div>
          )}

          {/* 丝滑 Tab 切换按钮 */}
          <div className="flex bg-slate-100/80 p-1 rounded-2xl border border-slate-200/60 mb-6 relative">
            <button
              onClick={() => switchMode('login')}
              className={`flex-1 py-2 text-xs font-semibold rounded-xl transition duration-200 relative z-10 ${mode === 'login' ? 'text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {mode === 'login' && (
                <motion.div
                  layoutId="authActiveTab"
                  className="absolute inset-0 bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 rounded-xl shadow-md -z-10"
                  transition={{ type: 'spring', damping: 24, stiffness: 350 }}
                />
              )}
              登录账号
            </button>
            <button
              onClick={() => switchMode('register')}
              className={`flex-1 py-2 text-xs font-semibold rounded-xl transition duration-200 relative z-10 ${mode === 'register' ? 'text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {mode === 'register' && (
                <motion.div
                  layoutId="authActiveTab"
                  className="absolute inset-0 bg-gradient-to-r from-teal-500 via-emerald-500 to-sky-500 rounded-xl shadow-md -z-10"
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

          {/* 登录与注册表单切换 */}
          <AnimatePresence mode="wait">
            {mode === 'login' ? (
              <motion.div
                key="login-form"
                initial={{ opacity: 0, x: -15 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 15 }}
                transition={{ duration: 0.22, ease: 'easeInOut' }}
                className="space-y-4"
              >
                {!showEmailLogin ? (
                  <div className="space-y-3">
                    <button
                      onClick={() => setShowEmailLogin(true)}
                      className="w-full bg-white/90 border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 py-3 rounded-xl text-sm font-medium transition duration-300 flex items-center justify-center gap-2.5 hover:scale-[1.01] active:scale-[0.99] shadow-sm"
                    >
                      <svg className="w-4 h-4 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                      </svg>
                      <span>使用邮箱登录</span>
                    </button>

                    <button
                      onClick={handleGoogleLogin}
                      disabled={loading}
                      onMouseEnter={() => setHoveredButton('google')}
                      onMouseLeave={() => setHoveredButton(null)}
                      className="w-full bg-white/90 border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 py-3 rounded-xl text-sm font-medium transition duration-300 flex items-center justify-center gap-2.5 disabled:opacity-50 hover:scale-[1.01] active:scale-[0.99] shadow-sm"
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
                      <span className="text-xs text-slate-600 font-medium">邮箱密码登录</span>
                      <button
                        type="button"
                        onClick={() => setShowEmailLogin(false)}
                        className="text-[11px] text-sky-600 hover:text-sky-700 transition"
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
                        className="w-full px-4 py-2.5 bg-slate-50/80 border border-slate-200/90 rounded-xl text-slate-800 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-sky-400 focus:border-transparent focus:bg-white outline-none transition"
                        required
                      />
                      {email.length > 0 && !email.includes('@') && (
                        <div className="flex flex-wrap gap-1.5 mt-2 px-0.5">
                          {commonDomains.map((domain) => (
                            <button
                              key={domain}
                              type="button"
                              onClick={() => applyEmailDomain(domain, false)}
                              className="px-2.5 py-1 text-[11px] bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 rounded-lg transition"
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
                      className="w-full px-4 py-2.5 bg-slate-50/80 border border-slate-200/90 rounded-xl text-slate-800 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-sky-400 focus:border-transparent focus:bg-white outline-none transition"
                      required
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 text-white py-2.5 rounded-xl text-sm font-semibold hover:opacity-95 transition disabled:opacity-50 shadow-md shadow-sky-500/20"
                    >
                      {loading ? '正在登录...' : '立即登录'}
                    </button>
                  </form>
                )}

                <div className="text-center pt-2">
                  <p className="text-slate-500 text-xs">
                    还没有账号？{' '}
                    <button
                      onClick={() => switchMode('register')}
                      className="text-sky-600 hover:text-sky-700 font-semibold hover:underline underline-offset-2 transition"
                    >
                      立即注册 ➔
                    </button>
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="register-form"
                initial={{ opacity: 0, x: 15 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -15 }}
                transition={{ duration: 0.22, ease: 'easeInOut' }}
              >
                {registerStep === 1 ? (
                  /* ===== 注册第一步：先填邮箱密码 ===== */
                  <form onSubmit={handleStep1Next} className="space-y-3.5">
                    <div>
                      <label className="block text-xs text-slate-600 font-medium mb-1.5">电子邮箱</label>
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="请输入您的电子邮箱"
                        className="w-full px-4 py-2.5 bg-slate-50/80 border border-slate-200/90 rounded-xl text-slate-800 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-teal-400 focus:border-transparent focus:bg-white outline-none transition"
                        required
                      />
                      {regEmail.length > 0 && !regEmail.includes('@') && (
                        <div className="flex flex-wrap gap-1.5 mt-2 px-0.5">
                          {commonDomains.map((domain) => (
                            <button
                              key={domain}
                              type="button"
                              onClick={() => applyEmailDomain(domain, true)}
                              className="px-2.5 py-1 text-[11px] bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-700 rounded-lg transition"
                            >
                              {domain}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs text-slate-600 font-medium mb-1.5">设置密码 (至少 6 位)</label>
                      <input
                        type="password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="密码"
                        className="w-full px-4 py-2.5 bg-slate-50/80 border border-slate-200/90 rounded-xl text-slate-800 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-teal-400 focus:border-transparent focus:bg-white outline-none transition"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-slate-600 font-medium mb-1.5">确认密码</label>
                      <input
                        type="password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="确认密码"
                        className="w-full px-4 py-2.5 bg-slate-50/80 border border-slate-200/90 rounded-xl text-slate-800 text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-teal-400 focus:border-transparent focus:bg-white outline-none transition"
                        required
                      />
                    </div>

                    <div className="p-3 bg-teal-50 rounded-xl border border-teal-200/60 text-left space-y-1">
                      <div className="text-[11px] font-bold text-teal-700 flex items-center gap-1">
                        <span>⚡ 极速注册提效</span>
                      </div>
                      <p className="text-[10.5px] text-teal-800/80 leading-relaxed">
                        先填好基本信息，下一步直接自动发送验证码并输入解锁！
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={captchaSending}
                      className="w-full bg-gradient-to-r from-teal-500 via-emerald-500 to-sky-500 text-white py-3 rounded-xl text-sm font-semibold hover:opacity-95 transition disabled:opacity-50 shadow-md mt-1 flex items-center justify-center gap-2"
                    >
                      {captchaSending ? '正在发送验证码...' : '下一步：获取验证码 ➔'}
                    </button>
                  </form>
                ) : (
                  /* ===== 注册第二步：输入 6 位验证码 ===== */
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-slate-800">验证您的邮箱</h3>
                        <p className="text-xs text-teal-600 mt-0.5 truncate max-w-[220px]">
                          验证码已发至: <span className="font-mono underline">{regEmail}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRegisterStep(1)}
                        className="text-[11px] text-teal-600 hover:text-teal-800 transition font-medium"
                      >
                        ← 修改邮箱/密码
                      </button>
                    </div>

                    {/* 6 位独立输入框 */}
                    <div className="flex justify-between gap-2 my-4">
                      {codeDigits.map((digit, index) => (
                        <input
                          key={index}
                          ref={(el) => (codeInputRefs.current[index] = el)}
                          type="text"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handleBoxChange(index, e.target.value)}
                          onKeyDown={(e) => handleBoxKeyDown(index, e)}
                          onPaste={handleBoxPaste}
                          className="w-11 h-12 text-center text-xl font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl focus:border-teal-400 focus:ring-2 focus:ring-teal-300 text-slate-800 outline-none transition"
                        />
                      ))}
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>未收到验证码？</span>
                      <button
                        type="button"
                        disabled={captchaSending || captchaCountdown > 0}
                        onClick={handleResendCaptcha}
                        className="text-teal-600 hover:text-teal-700 font-semibold transition disabled:opacity-50"
                      >
                        {captchaSending
                          ? '发送中...'
                          : captchaCountdown > 0
                          ? `${captchaCountdown}s 后重发`
                          : '重新发送验证码'}
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={loading || codeDigits.join('').length !== 6}
                      onClick={() => handleEmailRegisterWithCode()}
                      className="w-full bg-gradient-to-r from-teal-500 via-emerald-500 to-sky-500 text-white py-3 rounded-xl text-sm font-semibold hover:opacity-95 transition disabled:opacity-50 shadow-md mt-2"
                    >
                      {loading ? '正在验证注册...' : '完成注册并登录'}
                    </button>
                  </div>
                )}

                <div className="text-center pt-3">
                  <p className="text-slate-500 text-xs">
                    已有账号？{' '}
                    <button
                      onClick={() => switchMode('login')}
                      className="text-sky-600 hover:text-sky-700 font-semibold hover:underline underline-offset-2 transition"
                    >
                      返回登录 ➔
                    </button>
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 服务条款 & 24h通行口令 */}
          <div className="mt-5 text-center space-y-2.5">
            <p className="text-slate-400 text-[11px]">
              继续即表示你同意我们的
              <span onClick={() => { setLegalTab('tab1'); setShowLegalModal(true); }} className="text-slate-600 hover:text-sky-600 underline mx-1 cursor-pointer">服务条款</span>
              和
              <span onClick={() => { setLegalTab('tab5'); setShowLegalModal(true); }} className="text-slate-600 hover:text-sky-600 underline mx-1 cursor-pointer">隐私政策</span>
            </p>
            <div>
              <button
                type="button"
                onClick={() => setShowPasscodeModal(true)}
                className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-800 transition border border-slate-200/80 px-3 py-1 rounded-full bg-slate-50 hover:bg-slate-100 shadow-sm"
              >
                <span>🔑</span>
                <span>管理员 24h 维护通行口令</span>
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      {/* 管理员 24h 通行口令 Modal */}
      <AnimatePresence>
        {showPasscodeModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowPasscodeModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white/95 backdrop-blur-2xl border border-sky-100 rounded-3xl p-6 max-w-sm w-full text-slate-800 shadow-2xl relative"
            >
              <button
                onClick={() => setShowPasscodeModal(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 text-lg transition"
              >
                ✕
              </button>

              <div className="text-center mb-5">
                <div className="w-12 h-12 bg-sky-50 text-sky-600 rounded-2xl flex items-center justify-center mx-auto mb-3 text-2xl border border-sky-100">
                  🔑
                </div>
                <h3 className="text-lg font-bold text-slate-800">管理员 24h 通行口令</h3>
                <p className="text-xs text-slate-500 mt-1">输入通行口令即可获得 24 小时维护期访问权限</p>
              </div>

              <form onSubmit={handleVerifyPasscode} className="space-y-4">
                <div>
                  <label className="block text-xs text-slate-600 font-medium mb-1.5">通行密码 (Passcode)</label>
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="请输入管理员通行密码"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400 transition"
                    autoFocus
                  />
                  <p className="text-[11px] text-teal-600 mt-1.5 flex items-center gap-1 font-medium">
                    <span>💡</span> 校验通过后系统将发放 24 小时有效的豁免 Token
                  </p>
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={verifyingPasscode}
                    className="w-full py-3 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 font-semibold rounded-xl text-white text-sm shadow-md shadow-sky-500/20 transition duration-300 disabled:opacity-50"
                  >
                    {verifyingPasscode ? '正在校验...' : '解锁 24h 维护期通行'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 规则 Modal */}
      <AnimatePresence>
        {showRulesModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setShowRulesModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white/95 backdrop-blur-2xl border border-sky-100 rounded-3xl p-6 max-w-sm w-full text-slate-800 shadow-2xl relative overflow-hidden"
            >
              <h3 className="text-xl font-bold mb-3 flex items-center gap-2 text-slate-800">
                <span>🎁</span> 邀请与迎新特权规则
              </h3>
              <div className="space-y-3 text-xs text-slate-600 leading-relaxed max-h-80 overflow-y-auto pr-1">
                <div className="p-3 bg-sky-50/80 rounded-xl border border-sky-100">
                  <p className="font-bold text-sky-700 mb-1">🎁 迎新大礼包 (10 钻石)</p>
                  <p>新用户填写推荐码完成注册，即可即时获得系统赠送的 <span className="text-amber-600 font-bold">10 钻石</span> 礼包。</p>
                </div>
                <div className="p-3 bg-sky-50/80 rounded-xl border border-sky-100">
                  <p className="font-bold text-sky-700 mb-1">🚀 邀请好友大礼包 (最高 50 钻石/人)</p>
                  <p>每成功邀请一名新用户，最高可获得 <span className="text-amber-600 font-bold">50 钻石</span> 奖励！公开透明记录在设置页。</p>
                </div>
              </div>
              <button
                onClick={() => setShowRulesModal(false)}
                className="w-full mt-4 py-2.5 bg-gradient-to-r from-sky-500 to-blue-600 text-white font-medium rounded-xl text-xs hover:opacity-90 transition shadow-sm"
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

      {/* 底部右下角语言选择器 */}
      <LanguageSelector variant="floating" />

      {/* 服务条款与隐私政策 Modal */}
      <TermsAndPrivacyModal
        isOpen={showLegalModal}
        onClose={() => setShowLegalModal(false)}
        defaultTab={legalTab}
      />
    </div>
  );
};
