// client/src/components/onboarding/OnboardingPersona.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, ArrowLeft, Loader2, Check, Swords, Compass, Cpu, ShieldAlert, BadgeInfo } from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface OnboardingPersonaProps {
  onComplete: () => void;
}

interface PersonaTemplate {
  id: string;
  name: string;
  description: string;
  tags: string[];
  avatar: string;
  icon: React.ReactNode;
  bgClass: string;
}

const OnboardingPersona: React.FC<OnboardingPersonaProps> = ({ onComplete }) => {
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<'selection' | 'create' | 'waiting'>('selection');
  
  // 自定义角色表单
  const [personaName, setPersonaName] = useState('');
  const [personaDesc, setPersonaDesc] = useState('');
  
  // 审核等待状态
  const [pendingPersonaId, setPendingPersonaId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [waitingStatus, setWaitingStatus] = useState('初始化灵魂核心...');

  // 预设模板
  const templates: PersonaTemplate[] = [
    {
      id: 'lilith',
      name: '莉莉丝',
      description: '拥有强大魔力却极度傲娇的异世界魔王。看似冷酷无情，实际上面对温柔的人会不知所措。',
      tags: ['傲娇', '魔王', '异世界', '御姐'],
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Lilith',
      icon: <Swords className="w-5 h-5 text-rose-400 animate-pulse" />,
      bgClass: 'from-rose-500/10 via-pink-500/5 to-transparent border-rose-500/20'
    },
    {
      id: 'linxiu',
      name: '林修',
      description: '游历世间的冷酷剑圣。少言寡语，唯有手中的长剑与正义是他的信条。内心深处有一段温柔的过往。',
      tags: ['冷酷', '剑圣', '侠客', '高冷'],
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=LinXiu',
      icon: <Compass className="w-5 h-5 text-sky-400 animate-pulse" />,
      bgClass: 'from-sky-500/10 via-indigo-500/5 to-transparent border-sky-500/20'
    },
    {
      id: 'alice',
      name: '爱丽丝',
      description: '对人类情感充满好奇的机械少女。说话带着微微的电子音，努力想要学习如何微笑和爱人。',
      tags: ['三无', '机械娘', '科幻', '治愈'],
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Alice',
      icon: <Cpu className="w-5 h-5 text-emerald-400 animate-pulse" />,
      bgClass: 'from-emerald-500/10 via-teal-500/5 to-transparent border-emerald-500/20'
    }
  ];

  // 1. 选择预设模板并直接激活
  const handleAdoptTemplate = async (templateId: string) => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/persona/adopt-template`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ templateId })
      });
      
      const data = await res.json();
      if (res.ok) {
        toast.success(`已成功召唤并绑定角色：${data.persona.name}！`);
        onComplete();
      } else {
        toast.error(data.error || '选择角色失败');
      }
    } catch (error) {
      console.error('召唤角色失败:', error);
      toast.error('召唤角色失败，请检查网络');
    } finally {
      setLoading(false);
    }
  };

  // 2. 自定义角色创建 (创建为 pending 状态，然后进入等待审查页面)
  const handleCreateCustom = async () => {
    if (!personaName.trim()) {
      toast.error('请填写角色名称');
      return;
    }
    
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/persona/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          name: personaName.trim(),
          description: personaDesc.trim() || '一个神秘的探险者。',
          tags: ['自定义', '萌新']
        })
      });
      
      const data = await res.json();
      if (res.ok && data.persona) {
        setPendingPersonaId(data.persona._id);
        setView('waiting');
      } else {
        toast.error(data.error || '申请创建失败');
      }
    } catch (error) {
      console.error('申请角色失败:', error);
      toast.error('创建申请失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  // 3. 审核等待模拟与自动触发
  useEffect(() => {
    if (view !== 'waiting' || !pendingPersonaId) return;

    let progressTimer: NodeJS.Timeout;
    const steps = [
      { p: 15, msg: '编织背景故事背景与因果链接...' },
      { p: 40, msg: '分配宇宙角色编号与灵魂烙印...' },
      { p: 65, msg: '正在进行世界观和谐度审查与量子校准...' },
      { p: 85, msg: '绑定万物阁专属通道与聊天契约...' },
      { p: 100, msg: '生成完成！灵魂核心绑定成功！' }
    ];

    const interval = setInterval(() => {
      setProgress((prev) => {
        const next = prev + 1;
        const currentStep = steps.find(s => next <= s.p) || steps[steps.length - 1];
        setWaitingStatus(currentStep.msg);
        
        if (next >= 100) {
          clearInterval(interval);
          // 调用自动审批与激活接口
          setTimeout(async () => {
            try {
              const token = localStorage.getItem('token');
              const res = await fetch(`${API_BASE}/persona/onboarding-auto-approve/${pendingPersonaId}`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${token}`
                }
              });
              if (res.ok) {
                toast.success('恭喜！您的角色已完成注入并激活成功！');
                onComplete();
              } else {
                const data = await res.json();
                toast.error(data.error || '角色审核激活失败');
                setView('selection');
              }
            } catch (err) {
              toast.error('网络同步失败，请检查网络');
              setView('selection');
            }
          }, 800);
          return 100;
        }
        return next;
      });
    }, 80);

    return () => {
      clearInterval(interval);
    };
  }, [view, pendingPersonaId, onComplete]);

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 selection:bg-indigo-500/30">
      <AnimatePresence mode="wait">
        
        {/* 1. 角色选择与激活 */}
        {view === 'selection' && (
          <motion.div
            key="selection"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.3 }}
            className="w-full max-w-2xl bg-slate-900/60 border border-slate-800/80 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl"
          >
            <div className="text-center mb-8">
              <span className="px-3 py-1 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 rounded-full text-xs font-semibold tracking-wider uppercase mb-3 inline-block">
                Final Step · 终极协议
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-100 tracking-tight flex items-center justify-center gap-2">
                <Sparkles className="w-6 h-6 text-indigo-400" />
                绑定你的万物之躯
              </h1>
              <p className="text-slate-400 text-sm mt-2 max-w-md mx-auto">
                角色是你在万物阁探索与聊天的唯一化身。完成这一步，即可正式跨入星域！
              </p>
            </div>

            {/* 模板网格 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
              {templates.map((tpl) => (
                <motion.div
                  key={tpl.id}
                  whileHover={{ y: -4, scale: 1.02 }}
                  className={`relative overflow-hidden rounded-2xl border bg-slate-900/40 p-5 flex flex-col justify-between transition-all ${tpl.bgClass}`}
                >
                  <div>
                    {/* 头部图标与标签 */}
                    <div className="flex items-center justify-between mb-4">
                      <div className="p-2 bg-slate-950/40 rounded-xl border border-white/5">
                        {tpl.icon}
                      </div>
                      <span className="px-2 py-0.5 bg-slate-950/40 text-[10px] text-indigo-300 rounded-md border border-indigo-500/10">
                        免审核 · 瞬时绑定
                      </span>
                    </div>

                    {/* 头像 */}
                    <div className="w-14 h-14 rounded-2xl overflow-hidden mb-3 border border-slate-700/50 bg-slate-950/20">
                      <img src={tpl.avatar} alt={tpl.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </div>

                    <h3 className="text-base font-bold text-slate-100">{tpl.name}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed mt-1.5 min-h-[4.5rem]">
                      {tpl.description}
                    </p>
                  </div>

                  {/* 标签 & 按钮 */}
                  <div className="mt-4">
                    <div className="flex flex-wrap gap-1.5 mb-4">
                      {tpl.tags.map((tag, i) => (
                        <span key={i} className="text-[10px] px-1.5 py-0.5 bg-slate-950/50 text-slate-400 rounded">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    <button
                      disabled={loading}
                      onClick={() => handleAdoptTemplate(tpl.id)}
                      className="w-full py-2 bg-slate-100 hover:bg-white text-slate-950 font-semibold rounded-xl text-xs transition duration-200 shadow-md flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        '绑定并激活'
                      )}
                    </button>
                  </div>
                </motion.div>
              ))}
            </div>

            {/* 分割线 */}
            <div className="relative flex py-4 items-center mb-6">
              <div className="flex-grow border-t border-slate-800"></div>
              <span className="flex-shrink mx-4 text-xs text-slate-500 font-medium">或者</span>
              <div className="flex-grow border-t border-slate-800"></div>
            </div>

            {/* 创造自定义角色按钮 */}
            <div className="text-center">
              <button
                onClick={() => setView('create')}
                className="inline-flex items-center gap-2 px-6 py-3.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-2xl text-sm transition duration-200 shadow-lg shadow-indigo-600/10 hover:shadow-indigo-600/20 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-indigo-200 animate-pulse" />
                创造专属自定义角色 (需要审核等待)
              </button>
              <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 mt-3">
                <BadgeInfo className="w-3.5 h-3.5" />
                <span>自定义角色需要经过系统 5-8 秒的安全度与灵魂匹配度极速智能审核。</span>
              </div>
            </div>
          </motion.div>
        )}

        {/* 2. 创建自定义表单 */}
        {view === 'create' && (
          <motion.div
            key="create"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="w-full max-w-md bg-slate-900/80 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center gap-3 mb-6">
              <button
                onClick={() => setView('selection')}
                className="p-2 bg-slate-950/40 hover:bg-slate-950/80 text-slate-400 hover:text-slate-200 border border-slate-800/80 rounded-xl transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <h2 className="text-xl font-bold text-slate-100">创造你的灵魂化身</h2>
                <p className="text-xs text-slate-400 mt-0.5">定制你在万物阁中的外观和人格设定</p>
              </div>
            </div>

            <div className="space-y-5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                  角色姓名 <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={personaName}
                  onChange={(e) => setPersonaName(e.target.value)}
                  placeholder="给自己起一个闪亮的角色名字"
                  className="w-full px-4 py-3 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                  角色生平设定 / 签名介绍
                </label>
                <textarea
                  maxLength={150}
                  value={personaDesc}
                  onChange={(e) => setPersonaDesc(e.target.value)}
                  placeholder="描述你的性格、种族、门派或性格设定，这将展示给所有人..."
                  rows={4}
                  className="w-full px-4 py-3 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition text-sm resize-none"
                />
                <div className="flex justify-end text-[10px] text-slate-500 mt-1">
                  {personaDesc.length}/150
                </div>
              </div>

              <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-amber-300/90 leading-relaxed">
                  <span className="font-bold block mb-0.5">安全与契约提示</span>
                  自定义角色在提交后，将进入时空能量流转进行「灵魂与世界观兼容审查」（通常仅需 5-8 秒即可完成校准）。请勿输入敏感词汇。
                </div>
              </div>

              <button
                disabled={loading || !personaName.trim()}
                onClick={handleCreateCustom}
                className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-sm transition duration-200 shadow-lg shadow-indigo-600/10 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在开辟灵台空间...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    开启灵魂构筑仪式
                  </>
                )}
              </button>
            </div>
          </motion.div>
        )}

        {/* 3. 极速审核等待界面 */}
        {view === 'waiting' && (
          <motion.div
            key="waiting"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-md bg-slate-900/80 border border-slate-800 rounded-3xl p-8 shadow-2xl backdrop-blur-xl text-center"
          >
            {/* 雷达/脉冲动画 */}
            <div className="relative w-28 h-28 mx-auto mb-8 flex items-center justify-center">
              <div className="absolute inset-0 border-4 border-indigo-500/10 rounded-full" />
              {/* 运动边框 */}
              <svg className="absolute inset-0 w-full h-full -rotate-90">
                <circle
                  cx="56"
                  cy="56"
                  r="52"
                  className="stroke-indigo-500 fill-none"
                  strokeWidth="4"
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - progress / 100)}
                  strokeLinecap="round"
                />
              </svg>
              <div className="text-2xl font-black text-indigo-400 font-mono">
                {progress}%
              </div>
            </div>

            <h2 className="text-lg font-bold text-slate-100 tracking-tight">
              时空枢纽校准中...
            </h2>
            <p className="text-sm text-slate-400 mt-2 min-h-[2.5rem] leading-relaxed max-w-xs mx-auto">
              {waitingStatus}
            </p>

            {/* 检查清单动画展示 */}
            <div className="mt-6 border-t border-slate-800/60 pt-5 text-left max-w-xs mx-auto space-y-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-300">
                <div className={`w-4 h-4 rounded-full flex items-center justify-center border transition-all ${progress >= 15 ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-700 text-transparent'}`}>
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </div>
                <span className={progress >= 15 ? 'text-slate-300 font-medium' : 'text-slate-500'}>灵力属性融合完成</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-300">
                <div className={`w-4 h-4 rounded-full flex items-center justify-center border transition-all ${progress >= 40 ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-700 text-transparent'}`}>
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </div>
                <span className={progress >= 40 ? 'text-slate-300 font-medium' : 'text-slate-500'}>安全合规星律审核通过</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-300">
                <div className={`w-4 h-4 rounded-full flex items-center justify-center border transition-all ${progress >= 85 ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-700 text-transparent'}`}>
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </div>
                <span className={progress >= 85 ? 'text-slate-300 font-medium' : 'text-slate-500'}>绑定「新手频道」契约成立</span>
              </div>
            </div>
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
};

export default OnboardingPersona;
