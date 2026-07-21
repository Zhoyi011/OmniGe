// client/src/components/auth/Register.tsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

const Register = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showRulesModal, setShowRulesModal] = useState(false);
  
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  // 自动检测并提取 URL 携带的邀请码/推荐码
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code') || params.get('invite') || params.get('ref') || params.get('referral');
    if (code) {
      const cleanCode = code.trim();
      setInviteCode(cleanCode);
      toast.success(`已自动识别并填写推荐码：${cleanCode}`, { id: 'auto-invite', duration: 4000 });
    }
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      toast.error('两次输入的密码不一致');
      return;
    }
    
    if (password.length < 6) {
      setError('密码至少需要6个字符');
      toast.error('密码至少需要6个字符');
      return;
    }
    
    if (username.length < 2) {
      setError('用户名至少需要2个字符');
      toast.error('用户名至少需要2个字符');
      return;
    }
    
    setLoading(true);
    setError('');
    
    try {
      const response = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          email,
          password,
          inviteCode
        })
      });
      
      const data = await response.json();
      
      if (response.ok) {
        localStorage.setItem('token', data.token);
        localStorage.setItem('userId', data.user._id);
        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
        toast.success('注册成功！');
        if (data.user?.onboarded) {
          navigate('/chat');
        } else {
          navigate('/onboarding');
        }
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-900 via-teal-900 to-cyan-800 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute top-0 -left-4 w-72 h-72 bg-emerald-300 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-blob"></div>
      <div className="absolute top-0 -right-4 w-72 h-72 bg-cyan-300 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-blob animation-delay-2000"></div>
      <div className="absolute -bottom-8 left-20 w-72 h-72 bg-teal-300 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-blob animation-delay-4000"></div>

      <div className="relative bg-white/10 backdrop-blur-xl rounded-3xl shadow-2xl w-full max-w-md border border-white/20">
        <div className="h-2 bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 rounded-t-3xl"></div>
        
        <div className="p-8">
          <button onClick={() => navigate('/')} className="mb-6 text-white/70 hover:text-white flex items-center gap-1 transition group">
            <svg className="w-5 h-5 group-hover:-translate-x-1 transition" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            <span>返回登录</span>
          </button>

          <div className="text-center mb-8">
            <div className="inline-block p-4 bg-white/20 rounded-2xl backdrop-blur-sm mb-4 border border-white/30 hover:scale-105 transition duration-300">
              <img src="/favicon.svg" alt="万物阁" className="w-14 h-14 drop-shadow-lg" />
            </div>
            <h1 className="text-3xl font-bold text-white mb-2">创建账号</h1>
            <p className="text-white/70 text-sm">加入 万物阁 社区</p>
          </div>

          {error && (
            <div className="mb-6 p-4 bg-red-500/20 backdrop-blur-sm border border-red-500/30 text-white rounded-xl text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-4">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="用户名"
              className="w-full px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none transition"
              required
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="电子邮箱"
              className="w-full px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none transition"
              required
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="密码 (至少6位)"
              className="w-full px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none transition"
              required
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="确认密码"
              className="w-full px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none transition"
              required
            />
            <div className="relative group">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base group-focus-within:scale-110 transition duration-200">🎁</span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="邀请码 / 推荐码 (选填)"
                className="w-full pl-10 pr-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder:text-white/50 focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none transition font-medium text-sm tracking-wider"
              />
            </div>

            <div className="flex justify-end px-1">
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className="text-[11px] font-medium text-emerald-300 hover:text-emerald-200 hover:underline flex items-center gap-1 transition"
              >
                <span>查看详细邀请奖励规则 🎁</span>
              </button>
            </div>
            
            {/* 极简精致的推荐规则说明，提升转化 */}
            <div className="p-3.5 bg-gradient-to-br from-emerald-500/15 to-teal-500/10 rounded-2xl border border-emerald-500/20 text-left space-y-1.5 shadow-sm">
              <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5 uppercase tracking-wide">
                <span>✨ 迎新特权礼遇</span>
              </div>
              <p className="text-[10.5px] text-white/80 leading-relaxed">
                填写推荐码注册，您可额外获得 <span className="text-yellow-300 font-extrabold font-mono">10 钻石</span> 迎新礼包，开启您的畅快聊书之旅。
              </p>
              <p className="text-[10.5px] text-white/70 leading-relaxed">
                注册成功后可在设置页生成您的专属链接。每成功邀请 1 名好友，您可最高获得 <span className="text-yellow-300 font-extrabold font-mono">50 钻石</span> 奖励！
              </p>
            </div>
            
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-medium hover:from-emerald-600 hover:to-teal-700 transition disabled:opacity-50 shadow-lg"
            >
              {loading ? '注册中...' : '注册'}
            </button>
          </form>

          {/* 已有账号 */}
          <div className="mt-6 text-center">
            <p className="text-white/60 text-sm">
              已有账号？{' '}
              <button onClick={() => navigate('/')} className="text-white font-medium hover:underline underline-offset-2 transition">
                立即登录
              </button>
            </p>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showRulesModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md"
            onClick={() => setShowRulesModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 15 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 15 }}
              transition={{ type: 'spring', duration: 0.4 }}
              className="w-full max-w-md bg-gradient-to-br from-slate-900 to-teal-950 border border-emerald-500/30 rounded-3xl p-6 shadow-2xl relative text-left"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button */}
              <button
                onClick={() => setShowRulesModal(false)}
                className="absolute top-4 right-4 text-white/50 hover:text-white bg-white/5 hover:bg-white/10 w-8 h-8 rounded-full flex items-center justify-center transition"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>

              <div className="flex items-center gap-2 mb-4">
                <span className="text-2xl">🎁</span>
                <h3 className="text-lg font-bold text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 to-cyan-300">
                  万物阁 · 推荐有礼规则说明
                </h3>
              </div>

              <div className="space-y-4 text-sm text-slate-200 leading-relaxed">
                <div className="p-3 bg-white/5 rounded-xl border border-white/10">
                  <p className="font-bold text-emerald-400 flex items-center gap-1.5 mb-1 text-[13px]">
                    <span>🎉</span> 受邀迎新礼 (10 钻石)
                  </p>
                  <p className="text-xs text-slate-300 pl-5">
                    新用户在注册时填写有效的推荐码，完成注册后即可即时获得系统赠送的 <span className="text-yellow-300 font-bold">10 钻石</span> 迎新体验礼包。
                  </p>
                </div>

                <div className="p-3 bg-white/5 rounded-xl border border-white/10">
                  <p className="font-bold text-emerald-400 flex items-center gap-1.5 mb-1 text-[13px]">
                    <span>🚀</span> 邀请大礼包 (最高 50 钻石/人)
                  </p>
                  <p className="text-xs text-slate-300 pl-5">
                    每成功邀请一名用户注册，您可最高获得 <span className="text-yellow-300 font-bold">50 钻石</span> 奖励！
                  </p>
                  <p className="text-[11px] text-slate-400 pl-5 mt-1">
                    * 邀请记录将实时显示在您的 [设置 ➔ 账户管理] 看板中，公开透明。
                  </p>
                </div>

                <div className="p-3 bg-white/5 rounded-xl border border-white/10">
                  <p className="font-bold text-emerald-400 flex items-center gap-1.5 mb-1 text-[13px]">
                    <span>💎</span> 钻石有何妙用？
                  </p>
                  <ul className="text-xs text-slate-300 pl-5 list-disc space-y-1">
                    <li>在商城购买稀有的角色皮肤配饰、个性挂件</li>
                    <li>开启多人高级语音群聊房间，邀请好友畅聊</li>
                    <li>体验高阶 AI 专属对话等高级社区特权</li>
                  </ul>
                </div>

                <div className="p-3 bg-gradient-to-br from-emerald-500/10 to-teal-500/5 rounded-xl border border-emerald-500/20 text-center">
                  <p className="text-xs text-emerald-300 font-semibold">
                    💡 登录成功后，前往 [个人设置] 即可复制您的专属链接！
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowRulesModal(false)}
                className="w-full mt-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-medium rounded-xl transition shadow-lg text-sm"
              >
                我知道了，立即注册
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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

export default Register;