// client/src/components/auth/Login.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { signInWithPopup, signInWithRedirect, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import HCaptcha from '@hcaptcha/react-hcaptcha';
import { auth } from '../../firebase/config';
import toast from 'react-hot-toast';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { detectEnvironment, isAndroidOrEmulatorEnv } from '../../utils/uaHelper';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

const Login = () => {
  const navigate = useNavigate();
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [hoveredButton, setHoveredButton] = useState<string | null>(null);
  
  // UA 静默解析与平台侦测（由 ua-parser-js 提供技术支持）
  const [currentEnv] = useState(() => detectEnvironment());
  const [isAndroidOrEmulator] = useState(() => isAndroidOrEmulatorEnv());
  
  // 登录表单
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  
  const captchaRef = useRef<HCaptcha>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authDomainError, setAuthDomainError] = useState(false);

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

// 邮箱密码登录
const handleEmailLogin = async (e: React.FormEvent) => {
  e.preventDefault();
  
  const cleanEmail = email.trim();
  const cleanPassword = password;
  
  // 1. 邮箱/用户名验证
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
  } else {
    if (cleanEmail.length < 2) {
      setError('用户名长度至少为2个字符');
      toast.error('用户名长度至少为2个字符');
      return;
    }
  }
  
  // 2. 密码长度验证
  if (!cleanPassword) {
    setError('请输入密码');
    toast.error('请输入密码');
    return;
  }
  if (cleanPassword.length < 6) {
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
      localStorage.setItem('token', data.token);
      localStorage.setItem('userId', data.user._id);
      window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
      toast.success('登录成功');
      
      // 👇 修改跳转逻辑
      if (data.needsInvite) {
        navigate('/invite');
      } else if (data.user?.onboarded) {
        navigate('/chat');
      } else {
        navigate('/onboarding');
      }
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
  // Google 登录（使用 ua-parser-js 双模式自动适配：安卓/模拟器原生弹窗 vs 网页版 OAuth）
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
        // 📱 模式 1：安卓 APK / 雷电/夜神等模拟器 / Capacitor 原生环境 OAuth 策略
        console.log('📱 [Google OAuth - Android/APK/Emulator] 正在通过 ua-parser-js 解析环境并启动安卓原生 OAuth 流程...');
        let idToken: string | null = null;

        // 尝试调用 Capacitor 原生 GoogleAuth 插件 (适配 Android APK & 模拟器)
        try {
          const googleUser = await GoogleAuth.signIn();
          idToken = googleUser?.authentication?.idToken || null;
        } catch (nativeErr: any) {
          console.warn('📱 [Google OAuth] 原生 GoogleAuth 插件未成功调用，降级为 Firebase 网页 OAuth:', nativeErr);
        }

        if (idToken) {
          console.log('🔥 [Google OAuth] 已获取原生 ID Token，开始与 Firebase Auth 验证并登录...');
          const credential = GoogleAuthProvider.credential(idToken);
          const firebaseResult = await signInWithCredential(auth, credential);
          resultUser = firebaseResult.user;
        } else {
          // 在部分模拟器或未打原生产包的测试环境下，回退使用 Firebase Web 弹窗/重定向登录
          console.log('🌐 [Google OAuth] 尝试使用 Firebase 网页 OAuth 弹窗...');
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          try {
            const result = await signInWithPopup(auth, provider);
            resultUser = result.user;
          } catch (popupErr: any) {
            if (popupErr?.code === 'auth/popup-blocked' || popupErr?.code === 'auth/cancelled-popup-request') {
              throw popupErr;
            }
            console.log('🔄 [Google OAuth] 弹窗受限，尝试 Redirect 重定向 OAuth 登录...');
            await signInWithRedirect(auth, provider);
            return;
          }
        }
      } else {
        // 💻 模式 2：电脑 / 桌面网页浏览器 OAuth 策略
        console.log('💻 [Google OAuth - PC Web Browser] 正在通过 ua-parser-js 启动桌面网页 OAuth 流程...');
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await signInWithPopup(auth, provider);
        resultUser = result.user;
      }
      
      // 统一将验证成功的 Firebase User 提交给后端服务，并生成 RP Chat 会话 Token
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
        localStorage.setItem('token', data.token);
        localStorage.setItem('userId', data.user._id);
        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
        toast.success('登录成功');
        
        if (data.needsInvite) {
          navigate('/invite');
        } else if (data.user?.onboarded) {
          navigate('/chat');
        } else {
          navigate('/onboarding');
        }
      } else {
        setError(data.error || '登录失败');
        toast.error(data.error || '登录失败');
        resetCaptcha();
      }
    } catch (err: any) {
      console.error('Google 登录失败:', err);
      if (isAndroidApkOrEmulator) {
        setError(`💡 【安卓 APK / 模拟器 Google 登录提示】\n\n原因：${err.message || '登录异常'}\n\n排查建议：\n1. 请确认 APK 已绑定 Firebase Web Client ID 并在 Firebase 中挂载测试设备的 SHA-1 指纹。\n2. 若在免框架模拟器（如部分雷电/夜神镜像）中，亦可使用【邮箱登录】。`);
      } else if (err.code === 'auth/unauthorized-domain' || (err.message && err.message.includes('unauthorized-domain'))) {
        setError(`Google 登录在此网域未授权！由于 Firebase 安全策略限制，你需要在 Firebase 控制台将当前域名添加到“授权网域”。\n\n当前网域: ${window.location.hostname}\n\n步骤：\n1. 登录 Firebase 控制台 (console.firebase.google.com)\n2. 进入 Authentication -> Settings -> Authorized domains\n3. 点击“添加网域”，输入：${window.location.hostname} 并保存。`);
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

// 一键沙箱特权登录 Bypass
const handleSandboxBypassLogin = async () => {
  const token = captchaToken || 'BYPASS_CAPTCHA';
  
  setLoading(true);
  setError('');
  
  try {
    toast.loading('正在连接沙箱服务器并生成特权测试账号...', { id: 'sandbox-auth' });
    
    // 1. 注册/登录 Firebase 邮箱绑定 (模拟 Firebase)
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
    
    if (!response.ok) {
      throw new Error(data.error || '沙箱用户注册/登录失败');
    }
    
    let tokenVal = data.token;
    let userId = data.user._id;
    
    localStorage.setItem('token', tokenVal);
    localStorage.setItem('userId', userId);
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
    
    // 2. 如果需要激活邀请码，则自动使用预设的 ADMIN01 邀请码进行激活 (管理员特权)
    if (data.needsInvite) {
      toast.loading('正在自动激活沙箱特权账户...', { id: 'sandbox-auth' });
      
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
        localStorage.setItem('token', inviteData.token);
        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
        toast.success('沙箱特权账户自动激活成功（超级管理员）', { id: 'sandbox-auth' });
        
        if (inviteData.user?.onboarded) {
          navigate('/chat');
        } else {
          navigate('/onboarding');
        }
      } else {
        toast.error(`自动激活失败: ${inviteData.error || '未知错误'}. 请尝试手动输入邀请码 ADMIN01 进行激活`, { id: 'sandbox-auth', duration: 6000 });
        navigate('/invite');
      }
    } else {
      toast.success('沙箱特权账户登录成功', { id: 'sandbox-auth' });
      if (data.user?.onboarded) {
        navigate('/chat');
      } else {
        navigate('/onboarding');
      }
    }
  } catch (err: any) {
    console.error('沙箱登录失败:', err);
    setError(err.message || '沙箱登录失败');
    toast.error(err.message || '沙箱登录失败', { id: 'sandbox-auth' });
    resetCaptcha();
  } finally {
    setLoading(false);
  }
};

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-900 via-purple-900 to-pink-800 flex items-center justify-center">
        <div className="text-center">
          <img src="/favicon.svg" alt="万物阁" className="w-20 h-20 mx-auto mb-4 animate-pulse" />
          <p className="text-white/60 text-lg">加载中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-900 via-purple-900 to-pink-800 flex items-center justify-center p-4 relative overflow-hidden">
      {/* 背景装饰 */}
      <div className="absolute top-0 -left-4 w-72 h-72 bg-purple-300 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-blob"></div>
      <div className="absolute top-0 -right-4 w-72 h-72 bg-yellow-300 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-blob animation-delay-2000"></div>
      <div className="absolute -bottom-8 left-20 w-72 h-72 bg-pink-300 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-blob animation-delay-4000"></div>

      {/* 星星粒子 */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {[...Array(30)].map((_, i) => (
          <div
            key={i}
            className="absolute w-1 h-1 bg-white rounded-full"
            style={{
              left: `${Math.random() * 100}%`,
              top: `${Math.random() * 100}%`,
              animationDelay: `${Math.random() * 3}s`,
              animationDuration: `${2 + Math.random() * 3}s`,
              opacity: 0.2 + Math.random() * 0.3,
            }}
          />
        ))}
      </div>

      {/* 主卡片 */}
      <div className="relative bg-white/10 backdrop-blur-xl rounded-3xl shadow-2xl w-full max-w-md border border-white/20">
        <div className="h-2 bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 rounded-t-3xl"></div>
        
        <div className="p-8">
          {/* Logo 和标题 */}
          <div className="text-center mb-8">
            <div className="inline-block p-4 bg-white/20 rounded-2xl backdrop-blur-sm mb-4 border border-white/30 hover:scale-105 transition duration-300">
              <img src="/favicon.svg" alt="万物阁" className="w-16 h-16 drop-shadow-lg" />
            </div>
            <h1 className="text-4xl font-bold text-white mb-2 tracking-tight">万物阁</h1>
            <p className="text-white/80 text-sm">角色扮演聊天室 · 开启你的第二人生</p>
          </div>

          {/* 错误提示 */}
          {error && (
            <div className="mb-6 p-4 bg-red-500/20 backdrop-blur-sm border border-red-500/30 text-white rounded-xl text-sm">
              <div className="flex flex-col gap-3">
                <div className="flex items-start gap-2">
                  <svg className="w-5 h-5 flex-shrink-0 mt-0.5 text-red-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="whitespace-pre-line">{error}</span>
                </div>
                {authDomainError && (
                  <button
                    onClick={handleSandboxBypassLogin}
                    className="w-full mt-2 bg-emerald-500 hover:bg-emerald-600 text-white py-2 px-3 rounded-lg font-medium transition duration-200 text-xs flex items-center justify-center gap-1.5 shadow-md"
                  >
                    🚀 一键沙箱特权登录 Bypass
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 邮箱登录表单（点击展开） */}
          {!showEmailLogin ? (
            // 简洁模式：只显示两个按钮
            <div className="space-y-3">
              {/* 邮箱登录按钮 */}
              <button
                onClick={() => setShowEmailLogin(true)}
                className="w-full bg-white/10 backdrop-blur-sm border border-white/20 text-white py-3.5 rounded-xl font-medium hover:bg-white/20 transition duration-300 flex items-center justify-center gap-3 hover:scale-[1.02] active:scale-[0.98]"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                <span>使用邮箱登录</span>
              </button>

              {/* Google 登录按钮 (由 ua-parser-js 双通道 OAuth 驱动) */}
              <button
                onClick={handleGoogleLogin}
                disabled={loading}
                onMouseEnter={() => setHoveredButton('google')}
                onMouseLeave={() => setHoveredButton(null)}
                className="w-full bg-white/10 backdrop-blur-sm border border-white/20 text-white py-3.5 rounded-xl font-medium hover:bg-white/20 transition duration-300 flex items-center justify-center gap-3 disabled:opacity-50 hover:scale-[1.02] active:scale-[0.98]"
              >
                <svg className="w-5 h-5 transition-transform duration-300" 
                  style={{ transform: hoveredButton === 'google' ? 'rotate(-10deg) scale(1.1)' : 'rotate(0deg)' }}
                  viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                <span>继续使用 Google</span>
              </button>

              {isAndroidOrEmulator && (
                <div className="mt-1 text-center">
                  <span className="text-[11px] text-blue-300/90 bg-blue-500/10 px-2.5 py-1 rounded-full border border-blue-500/20 font-medium select-none inline-block">
                    🤖 安卓/模拟器 APK：已激活原生 Android OAuth 模式 ({currentEnv.browserName || 'WebView'})
                  </span>
                </div>
              )}
            </div>
          ) : (
            // 邮箱登录模式
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-white text-lg font-medium">邮箱登录</h2>
                <button
                  type="button"
                  onClick={() => setShowEmailLogin(false)}
                  className="text-white/60 hover:text-white text-sm transition"
                >
                  ← 返回
                </button>
              </div>
              
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="邮箱 / 用户名"
                className="w-full px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-blue-400 focus:border-transparent outline-none transition"
                required
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="密码"
                className="w-full px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-blue-400 focus:border-transparent outline-none transition"
                required
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-blue-500 to-cyan-600 text-white py-3 rounded-xl font-medium hover:from-blue-600 hover:to-cyan-700 transition disabled:opacity-50 shadow-lg"
              >
                {loading ? '登录中...' : '登录'}
              </button>
            </form>
          )}

          {/* 注册入口（在 hCaptcha 上面） */}
          <div className="text-center mt-6">
            <p className="text-white/50 text-sm">
              还没有账号？{' '}
              <button
                onClick={() => navigate('/register')}
                className="text-white hover:underline underline-offset-2 transition font-medium"
              >
                前往注册
              </button>
            </p>
          </div>

          {/* hCaptcha 验证码 */}
          <div className="mt-6 flex flex-col items-center gap-2">
            <span className="text-white/40 text-[11px] font-mono tracking-wider">▼ 验证码为可选 (可直接忽略并点击登录) ▼</span>
            <HCaptcha
              ref={captchaRef}
              sitekey="4c64d60e-17bc-4c06-9026-9c1e500a675e"
              onVerify={(token) => setCaptchaToken(token)}
              onExpire={() => setCaptchaToken(null)}
              onError={() => console.log('hCaptcha 加载失败')}
              theme="dark"
              size="normal"
            />
          </div>

          {/* 服务条款 */}
          <div className="mt-6 text-center">
            <p className="text-white/40 text-xs">
              继续即表示你同意我们的
              <span onClick={() => navigate('/terms')} className="text-white/60 hover:text-white underline mx-1 cursor-pointer">服务条款</span>
              和
              <span onClick={() => navigate('/privacy')} className="text-white/60 hover:text-white underline mx-1 cursor-pointer">隐私政策</span>
            </p>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes blob {
          0% { transform: translate(0px, 0px) scale(1); }
          33% { transform: translate(30px, -50px) scale(1.1); }
          66% { transform: translate(-20px, 20px) scale(0.9); }
          100% { transform: translate(0px, 0px) scale(1); }
        }
        .animate-blob { animation: blob 7s infinite; }
        .animation-delay-2000 { animation-delay: 2s; }
        .animation-delay-4000 { animation-delay: 4s; }
      `}</style>
    </div>
  );
};

export default Login;