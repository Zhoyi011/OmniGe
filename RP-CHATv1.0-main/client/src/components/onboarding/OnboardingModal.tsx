// client/src/components/onboarding/OnboardingModal.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, Sparkles, Search, PlusCircle, Check, ArrowRight, X, Clock, ShieldCheck, Gift, Calendar, Award } from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface PersonaItem {
  _id: string;
  name: string;
  displayName?: string;
  description: string;
  avatar: string;
  tags?: string[];
  usageCount?: number;
  status?: string;
}

interface OnboardingModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onComplete?: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  onComplete
}) => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // Step 1: 基本信息
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [checkingUsername, setCheckingUsername] = useState(false);

  // Step 2: 角色选择 / 申请
  const [personaTab, setPersonaTab] = useState<'public' | 'create'>('public');
  const [publicPersonas, setPublicPersonas] = useState<PersonaItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPersonaId, setSelectedPersonaId] = useState<string | null>(null); // 拒绝预选，默认为 null
  const [loadingPersonas, setLoadingPersonas] = useState(false);

  // 自定义角色申请表单
  const [newPersonaName, setNewPersonaName] = useState('');
  const [newPersonaDesc, setNewPersonaDesc] = useState('');
  const [newPersonaAvatar, setNewPersonaAvatar] = useState('');
  const [newPersonaTags, setNewPersonaTags] = useState('');
  const [creatingPersona, setCreatingPersona] = useState(false);
  const [appliedPersona, setAppliedPersona] = useState<{
    _id: string;
    name: string;
    status: string;
    pendingAhead: number;
    queuePosition: number;
  } | null>(null);

  // Step 3: 邀请码
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // 获取当前用户信息填充默认值
  useEffect(() => {
    if (!isOpen) return;
    const fetchMe = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) return;
        const res = await fetch(`${API_BASE}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const user = await res.json();
          if (user.username && !user.username.startsWith('user_')) {
            setUsername(user.username);
          }
          if (user.displayName) {
            setDisplayName(user.displayName);
          }
        }
      } catch (e) {}
    };
    fetchMe();
  }, [isOpen]);

  // 加载热门角色列表
  useEffect(() => {
    if (!isOpen || currentStep !== 2) return;
    const fetchPublicPersonas = async () => {
      setLoadingPersonas(true);
      try {
        const url = `${API_BASE}/persona/public${searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : ''}`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          setPublicPersonas(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        console.error('获取热门角色失败:', err);
      } finally {
        setLoadingPersonas(false);
      }
    };
    fetchPublicPersonas();
  }, [isOpen, currentStep, searchQuery]);

  // 校验用户名
  const validateUsername = async (val: string) => {
    if (!val || val.length < 2) {
      setUsernameError('用户名至少需要 2 个字符');
      return false;
    }
    setCheckingUsername(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/user/check-username`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ username: val.trim() })
      });
      const data = await res.json();
      if (data.exists) {
        setUsernameError('该用户名已被占用');
        return false;
      }
      setUsernameError('');
      return true;
    } catch (e) {
      return true;
    } finally {
      setCheckingUsername(false);
    }
  };

  const handleStep1Next = async () => {
    if (username.trim()) {
      const valid = await validateUsername(username.trim());
      if (!valid) return;
    }
    setCurrentStep(2);
  };

  // 提交角色创建申请
  const handleApplyPersona = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPersonaName.trim()) {
      toast.error('请填写角色名称');
      return;
    }
    if (!newPersonaDesc.trim()) {
      toast.error('请填写角色描述');
      return;
    }
    setCreatingPersona(true);
    try {
      const token = localStorage.getItem('token');
      const tagsArray = newPersonaTags
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await fetch(`${API_BASE}/persona/apply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: newPersonaName.trim(),
          description: newPersonaDesc.trim(),
          avatar: newPersonaAvatar.trim() || undefined,
          tags: tagsArray.length > 0 ? tagsArray : ['自定义角色']
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success('角色申请提交成功！');
        const applied = {
          _id: data.persona._id,
          name: data.persona.name,
          status: data.persona.status || 'pending',
          pendingAhead: data.pendingAhead || 0,
          queuePosition: data.queuePosition || 1
        };
        setAppliedPersona(applied);
        setSelectedPersonaId(applied._id);
      } else {
        toast.error(data.error || '申请失败');
      }
    } catch (err) {
      toast.error('网络连接错误');
    } finally {
      setCreatingPersona(false);
    }
  };

  // 完成所有 Onboarding 提交
  const handleFinalSubmit = async (skipInviteCode = false) => {
    setSubmitting(true);
    try {
      const token = localStorage.getItem('token');
      const payload: Record<string, unknown> = {};
      if (username.trim()) payload.username = username.trim();
      if (displayName.trim()) payload.displayName = displayName.trim();
      if (birthday) payload.birthday = birthday;
      if (selectedPersonaId) payload.initialPersonaId = selectedPersonaId;
      if (!skipInviteCode && inviteCode.trim()) payload.inviteCode = inviteCode.trim();

      const res = await fetch(`${API_BASE}/auth/onboarding`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok) {
        toast.success('🎉 引导流程完成！欢迎来到万物阁');
        if (data.user) {
          localStorage.setItem('cached_user_info', JSON.stringify(data.user));
        }
        if (onComplete) {
          onComplete();
        } else if (onClose) {
          onClose();
        } else {
          window.location.href = '/chat';
        }
      } else {
        toast.error(data.error || '提交失败');
      }
    } catch (err) {
      toast.error('提交失败，请检查网络');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xl">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="w-full max-w-2xl bg-slate-900/90 border border-slate-700/60 rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-100 relative"
      >
        {/* 顶部标题栏与步骤进度条 */}
        <div className="p-6 border-b border-slate-800 bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Sparkles className="w-5 h-5 text-white animate-pulse" />
              </div>
              <div>
                <h2 className="text-xl font-bold bg-gradient-to-r from-white via-indigo-100 to-purple-200 bg-clip-text text-transparent">
                  欢迎开启万物阁之旅
                </h2>
                <p className="text-xs text-slate-400">仅需 3 步完成新身份初始化</p>
              </div>
            </div>

            {/* 右上角醒目的跳过按钮（仅在第 3 步显示） */}
            {currentStep === 3 && (
              <button
                type="button"
                onClick={() => handleFinalSubmit(true)}
                disabled={submitting}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-amber-300 font-semibold text-xs rounded-xl transition flex items-center gap-1.5 shadow-md hover:scale-105 active:scale-95"
              >
                <span>跳过邀请码</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 进度指示条 */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { num: 1, title: '基本资料' },
              { num: 2, title: '角色选角与申请' },
              { num: 3, title: '邀请码礼遇' }
            ].map((s) => {
              const isActive = currentStep === s.num;
              const isDone = currentStep > s.num;
              return (
                <div
                  key={s.num}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    isDone
                      ? 'bg-emerald-400 shadow-sm shadow-emerald-400/50'
                      : isActive
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-500 shadow-sm shadow-indigo-500/50'
                      : 'bg-slate-800'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* 内容区域 */}
        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-6 custom-scrollbar">
          {/* STEP 1: 基本资料 */}
          {currentStep === 1 && (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
              <div className="text-slate-300 text-sm">
                首先，请为您的御用身份设置基础档案信息：
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    唯一用户名 (系统登录与主页标识)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        setUsernameError('');
                      }}
                      onBlur={() => username.trim() && validateUsername(username.trim())}
                      placeholder="设置个性用户名 (例如：linxiu_2026)"
                      className="w-full px-4 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition"
                    />
                    {checkingUsername && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-indigo-400 animate-pulse">
                        校验中...
                      </span>
                    )}
                  </div>
                  {usernameError && <p className="mt-1 text-xs text-rose-400">{usernameError}</p>}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    显示昵称 (对外公开显示，选填)
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="例如：逍遥剑仙 (留空则同用户名)"
                    className="w-full px-4 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    生日日期 (用于星座解锁与专属生日贺卡，选填)
                  </label>
                  <div className="relative flex items-center">
                    <Calendar className="absolute left-3.5 w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={birthday}
                      onChange={(e) => setBirthday(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 flex justify-end">
                <button
                  type="button"
                  onClick={handleStep1Next}
                  className="px-6 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 text-white font-semibold text-sm rounded-xl hover:opacity-95 transition flex items-center gap-2 shadow-lg shadow-indigo-500/20"
                >
                  <span>下一步：选择角色</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}

          {/* STEP 2: 角色选角与申请 */}
          {currentStep === 2 && (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPersonaTab('public')}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
                      personaTab === 'public'
                        ? 'bg-indigo-600 text-white shadow-md'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    🔥 热门推荐角色
                  </button>
                  <button
                    type="button"
                    onClick={() => setPersonaTab('create')}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 ${
                      personaTab === 'create'
                        ? 'bg-emerald-600 text-white shadow-md'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>申请自定义角色</span>
                  </button>
                </div>
                {selectedPersonaId && (
                  <span className="text-xs text-emerald-400 font-medium flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> 已选择角色
                  </span>
                )}
              </div>

              {personaTab === 'public' ? (
                <div className="space-y-4">
                  <div className="relative">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索感兴趣的角色名称或标签..."
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-xs placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-indigo-500 transition"
                    />
                  </div>

                  {loadingPersonas ? (
                    <div className="py-12 text-center text-slate-400 text-xs">加载热门角色中...</div>
                  ) : publicPersonas.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 text-xs">
                      未检索到相关角色，欢迎切换至【申请自定义角色】亲自创建！
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-60 overflow-y-auto pr-1">
                      {publicPersonas.map((p) => {
                        const isSelected = selectedPersonaId === p._id;
                        return (
                          <div
                            key={p._id}
                            onClick={() => setSelectedPersonaId(p._id)}
                            className={`p-3 rounded-2xl border transition cursor-pointer flex gap-3 relative overflow-hidden ${
                              isSelected
                                ? 'bg-indigo-950/50 border-indigo-500 shadow-md shadow-indigo-500/20'
                                : 'bg-slate-800/60 border-slate-700/60 hover:border-slate-600 hover:bg-slate-800'
                            }`}
                          >
                            <img
                              src={p.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=' + p.name}
                              alt={p.name}
                              className="w-12 h-12 rounded-xl object-cover bg-slate-700 flex-shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <h4 className="text-xs font-bold text-white truncate">{p.displayName || p.name}</h4>
                              <p className="text-[11px] text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                                {p.description}
                              </p>
                            </div>
                            {isSelected && (
                              <div className="absolute top-2 right-2 w-5 h-5 bg-indigo-500 rounded-full flex items-center justify-center text-white">
                                <Check className="w-3.5 h-3.5" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleApplyPersona} className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-300 font-semibold mb-1">角色名称</label>
                    <input
                      type="text"
                      value={newPersonaName}
                      onChange={(e) => setNewPersonaName(e.target.value)}
                      placeholder="例如：苏清月"
                      className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 font-semibold mb-1">角色人设与性格描述</label>
                    <textarea
                      value={newPersonaDesc}
                      onChange={(e) => setNewPersonaDesc(e.target.value)}
                      placeholder="详细描述角色的外貌、性格特征、口头禅及背景故事..."
                      rows={3}
                      className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 font-semibold mb-1">头像图片 URL (可选)</label>
                    <input
                      type="text"
                      value={newPersonaAvatar}
                      onChange={(e) => setNewPersonaAvatar(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {appliedPersona ? (
                    <div className="p-3 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl space-y-2">
                      <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                        <Clock className="w-4 h-4 animate-spin" />
                        <span>角色申请已提交 (审核状态: pending)</span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        🎉 申请成功！当前为您安排审核队列：前面还有{' '}
                        <span className="text-amber-300 font-bold">{appliedPersona.pendingAhead}</span> 人在排队，您的排队序号为{' '}
                        <span className="text-emerald-300 font-bold">#{appliedPersona.queuePosition}</span>。
                      </p>
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={creatingPersona}
                      className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold text-xs rounded-xl hover:opacity-95 transition"
                    >
                      {creatingPersona ? '正在提交申请...' : '提交角色创建申请'}
                    </button>
                  )}
                </form>
              )}

              <div className="pt-4 flex justify-between items-center border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition"
                >
                  ↩ 上一步
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentStep(3)}
                  className="px-6 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 text-white font-semibold text-sm rounded-xl hover:opacity-95 transition flex items-center gap-2 shadow-lg shadow-indigo-500/20"
                >
                  <span>下一步：填写邀请码</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}

          {/* STEP 3: 填写 / 跳过邀请码 */}
          {currentStep === 3 && (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
              <div className="p-4 bg-gradient-to-br from-amber-500/10 via-purple-500/10 to-indigo-500/10 border border-amber-500/30 rounded-2xl text-left space-y-2">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-xs">
                  <Gift className="w-4 h-4" />
                  <span>迎新邀请码礼遇</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  若有好友分享给您的推荐码，请在此填写。成功绑定即可领取{' '}
                  <span className="text-yellow-300 font-bold">10 钻石</span> 迎新礼包！如无推荐码，可随时点击右上角【跳过邀请码】直接开启应用。
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  好友推荐码 / 邀请码 (选填)
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="例如：INVITE8888"
                  className="w-full px-4 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm placeholder:text-slate-500 tracking-wider uppercase focus:ring-2 focus:ring-amber-500 outline-none transition font-mono"
                />
              </div>

              <div className="pt-4 flex justify-between items-center border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition"
                >
                  ↩ 上一步
                </button>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleFinalSubmit(true)}
                    disabled={submitting}
                    className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-semibold rounded-xl transition"
                  >
                    跳过
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFinalSubmit(false)}
                    disabled={submitting}
                    className="px-6 py-2.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 text-white font-bold text-xs rounded-xl hover:opacity-95 transition shadow-lg shadow-emerald-500/20"
                  >
                    {submitting ? '正在开启...' : '完成引导，开启旅程 🚀'}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default OnboardingModal;
