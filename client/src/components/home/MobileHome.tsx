import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppData } from '../../contexts/AppDataContext';
import { authApi, type User, type Persona } from '../../services/api';
import { weddingApi } from '../../services/weddingApi';
import DailyDiamond from '../diamond/DailyDiamond';
import AvatarFrame from '../common/AvatarFrame';
import { 
  ArrowLeft, Compass, Wallet, ShoppingCart, Briefcase, 
  Settings, Sparkles, Star, Heart, Award, ArrowUpRight, 
  ChevronRight, RefreshCw, Mail, UserCheck, ShieldAlert,
  Users, MessageSquare, Bell, HelpCircle
} from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const MobileHome: React.FC = () => {
  const navigate = useNavigate();
  const { 
    userInfo, 
    diamonds, 
    personas, 
    currentPersona, 
    friends, 
    unreadNotificationCount, 
    switchPersona,
    refreshAll
  } = useAppData();
  
  const [userAvatarFrame, setUserAvatarFrame] = useState<string | null>(null);
  const [loadingEquipped, setLoadingEquipped] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<string>('');
  const [myWedding, setMyWedding] = useState<any | null>(null);

  // 1. 加载并同步装备的头像框
  const loadEquippedFrame = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/shop/my-equipped`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const equippedRes = await response.json();
        if (equippedRes && equippedRes.avatarFrame) {
          setUserAvatarFrame(equippedRes.avatarFrame.image || equippedRes.avatarFrame.name);
        } else {
          setUserAvatarFrame(null);
        }
      }
    } catch (err) {
      console.error('获取装备头像框失败:', err);
    } finally {
      setLoadingEquipped(false);
    }
  };

  useEffect(() => {
    loadEquippedFrame();

    const checkWedding = async () => {
      try {
        const list = await weddingApi.getWeddingList();
        const currentUserId = userInfo?._id;
        if (currentUserId && list.length > 0) {
          const found = list.find(w => w.groom?._id === currentUserId || w.bride?._id === currentUserId);
          if (found) setMyWedding(found);
        }
      } catch (e) {
        console.error('获取婚礼失败:', e);
      }
    };
    checkWedding();
    
    // 监听角色变动事件
    const handlePersonaChange = () => {
      loadEquippedFrame();
      refreshAll();
    };
    window.addEventListener('personaChanged', handlePersonaChange);
    
    // 实时时钟
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const timer = setInterval(updateTime, 60000);

    return () => {
      window.removeEventListener('personaChanged', handlePersonaChange);
      clearInterval(timer);
    };
  }, []);

  const menuItems = [
    { 
      name: '角色管理', 
      icon: '🎭', 
      path: '/persona', 
      color: 'from-violet-500/20 to-purple-500/10 border-violet-500/30 text-violet-400', 
      desc: '重塑或唤醒灵魂化身' 
    },
    { 
      name: '万物商城', 
      icon: '🛒', 
      path: '/shop', 
      color: 'from-pink-500/20 to-rose-500/10 border-pink-500/30 text-pink-400', 
      desc: '购买绝版珍稀装扮头像框' 
    },
    { 
      name: '我的背包', 
      icon: '🎒', 
      path: '/inventory', 
      color: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-400', 
      desc: '管理并流转你已拥有的宝藏' 
    },
    { 
      name: '墨香阁', 
      icon: '✍️', 
      path: '/moxiangge', 
      color: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400', 
      desc: '协同写作与时空阁阅读' 
    },
    { 
      name: '充值中心', 
      icon: '💎', 
      path: '/wallet', 
      color: 'from-blue-500/20 to-cyan-500/10 border-blue-500/30 text-blue-400', 
      desc: '兑换及获取璀璨时空钻石' 
    },
    { 
      name: '系统设置', 
      icon: '⚙️', 
      path: '/settings', 
      color: 'from-zinc-500/20 to-zinc-600/10 border-zinc-500/30 text-zinc-300', 
      desc: '维护模式及安全设置' 
    },
  ];

  const handleQuickSwitch = async (persona: Persona) => {
    if (persona._id === currentPersona?._id) return;
    setSwitchingId(persona._id);
    const success = await switchPersona(persona);
    if (success) {
      toast.success(`灵魂契约：已唤醒 [${persona.displayName || persona.name}]`);
    } else {
      toast.error('唤醒角色失败');
    }
    setSwitchingId(null);
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-zinc-950 text-gray-800 dark:text-zinc-200 pb-12 flex flex-col font-sans select-none overflow-x-hidden">
      
      {/* 1. 顶部通栏导航 */}
      <div className="sticky top-0 z-30 bg-white/95 dark:bg-zinc-900/90 backdrop-blur-md border-b border-gray-200 dark:border-zinc-850 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/chat')}
            className="p-2 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-2xl text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-100 transition active:scale-95 border border-gray-200 dark:border-zinc-800"
            id="home-back-btn"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-base font-extrabold text-gray-900 dark:text-zinc-100 flex items-center gap-2">
              <span>时空阁楼</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/10 dark:bg-blue-500/15 text-blue-500 dark:text-blue-400 font-bold border border-blue-500/20">
                {currentTime || '--:--'}
              </span>
            </h1>
            <p className="text-[10px] text-gray-400 dark:text-zinc-500">万物大厅 • 全场景智能响应排版</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {/* 钻石数 */}
          <div className="bg-white dark:bg-zinc-900 px-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-zinc-800 flex items-center gap-2">
            <span className="text-sm select-none">💎</span>
            <span className="font-black text-xs text-amber-500">{diamonds}</span>
          </div>
          
          {/* 反馈中心 */}
          <button
            onClick={() => navigate('/feedback')}
            className="p-2 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-xl text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-100 transition border border-gray-200 dark:border-zinc-800 flex items-center justify-center"
            title="问题反馈"
            id="feedback-navigation"
          >
            <ShieldAlert className="w-4 h-4 text-gray-400 dark:text-zinc-400" />
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto w-full px-4 py-5 flex-1 flex flex-col gap-5">
        
        {/* 2. 响应式 Bento Grid 排版 (Mobile 1列, Tablet 2列, Desktop 3列) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-start">
          
          {/* ==================== 模块一：御主档案与时空签到 ==================== */}
          <div className="flex flex-col gap-5 h-full">
            
            {/* 御主卡片 */}
            <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-850 rounded-3xl p-5 shadow-lg relative overflow-hidden flex flex-col gap-4">
              <div className="absolute top-0 right-0 w-32 h-32 bg-radial-gradient from-blue-500/10 to-transparent pointer-events-none" />
              
              <div className="flex items-center gap-4">
                <div className="flex-shrink-0 relative w-16 h-16 flex items-center justify-center bg-gray-100 dark:bg-zinc-950 rounded-2xl border border-gray-200 dark:border-zinc-800 overflow-visible">
                  <AvatarFrame
                    avatarUrl={userInfo?.avatar || 'https://ui-avatars.com/api/?background=3b82f6&color=fff&size=128'}
                    frameName={getFrameNameFromUrl(userAvatarFrame)}
                    size="md"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[9px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-500 dark:text-blue-400 border border-blue-500/20 font-black">
                      宿主御主
                    </span>
                    <h3 className="font-extrabold text-sm text-gray-800 dark:text-zinc-100 truncate" title={userInfo?.username}>
                      {userInfo?.username || '星穹探索者'}
                    </h3>
                  </div>
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 truncate mt-1 flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-600 flex-shrink-0" />
                    <span className="font-mono">{userInfo?.email || '暂未绑定时空邮箱'}</span>
                  </p>
                </div>
              </div>

              {/* 财产简报面板 */}
              <div className="grid grid-cols-2 gap-2 bg-gray-50 dark:bg-zinc-950/60 rounded-2xl p-3.5 border border-gray-200 dark:border-zinc-900">
                <div className="text-center">
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-bold">璀璨钻石</p>
                  <p className="font-black text-base text-amber-500 mt-1 flex items-center justify-center gap-0.5">
                    <span>💎</span> {diamonds}
                  </p>
                </div>
                <div className="text-center border-l border-gray-200 dark:border-zinc-850/80">
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-bold">古币存量</p>
                  <p className="font-black text-base text-gray-500 dark:text-zinc-400 mt-1 flex items-center justify-center gap-0.5">
                    <span>🪙</span> {userInfo?.coins || 0}
                  </p>
                </div>
              </div>

              {/* 钱包充值快捷跳板 */}
              <button 
                onClick={() => navigate('/wallet')}
                className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 dark:bg-zinc-800 dark:hover:bg-zinc-750 border border-gray-200 dark:border-zinc-700/60 text-gray-750 dark:text-zinc-300 font-extrabold rounded-xl text-xs flex items-center justify-center gap-1 transition active:scale-[0.98]"
              >
                <span>前往金库充值</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-400" />
              </button>
            </div>

            {/* 💒 婚礼 / 💕 情侣小窝专属挂件 */}
            {myWedding ? (
              <div className="bg-gradient-to-r from-pink-900/80 via-rose-900/80 to-slate-900 border border-pink-500/40 rounded-3xl p-4 shadow-xl text-white flex items-center justify-between relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-pink-500/20 rounded-full blur-2xl pointer-events-none" />
                <div className="relative z-10">
                  <div className="flex items-center gap-1.5 text-pink-300 font-extrabold text-xs">
                    <Heart className="w-4 h-4 fill-pink-400 text-pink-400 animate-pulse" />
                    <span>💕 情侣小窝</span>
                  </div>
                  <p className="text-sm font-black text-pink-100 mt-1">{myWedding.weddingTitle || myWedding.title || '甜蜜婚礼'}</p>
                  <p className="text-[10px] text-pink-200/70 mt-0.5">连结已建立 · 点击返回教堂或专属小窝</p>
                </div>
                <button
                  onClick={() => navigate('/wedding')}
                  className="relative z-10 px-3.5 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 hover:scale-105 active:scale-95 text-white font-bold text-xs shadow-md transition"
                >
                  进入小窝
                </button>
              </div>
            ) : (
              <div className="bg-gradient-to-r from-pink-500/10 via-rose-500/10 to-amber-500/10 border border-pink-500/30 rounded-3xl p-4 shadow-md flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5 text-pink-500 dark:text-pink-300 font-extrabold text-xs">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>💒 世纪婚礼大厅</span>
                  </div>
                  <p className="text-xs font-bold text-gray-800 dark:text-zinc-200 mt-1">邂逅倾心羁绊，预约浪漫婚典</p>
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 mt-0.5">自定义誓言、选购婚戒与 AI 司仪开场</p>
                </div>
                <button
                  onClick={() => navigate('/wedding')}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-bold text-xs shadow-md hover:scale-105 transition active:scale-95 flex-shrink-0"
                >
                  预约婚礼
                </button>
              </div>
            )}

            {/* 签到卡片 */}
            <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-850 rounded-3xl p-1.5 shadow-lg relative">
              <DailyDiamond onClaimSuccess={refreshAll} />
            </div>

          </div>

          {/* ==================== 模块二：灵魂契约（当前及快速切换化身） ==================== */}
          <div className="flex flex-col gap-5 h-full">
            
            <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-850 rounded-3xl p-5 shadow-lg flex flex-col gap-4 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-radial-gradient from-purple-500/10 to-transparent pointer-events-none" />
              
              <div className="flex items-center justify-between border-b border-gray-200 dark:border-zinc-850/60 pb-3">
                <h2 className="font-extrabold text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-purple-500 dark:text-purple-400" />
                  <span>当前激活的灵魂</span>
                </h2>
                <button
                  onClick={() => navigate('/persona')}
                  className="text-[10px] text-purple-600 dark:text-purple-400 hover:text-purple-500 dark:hover:text-purple-300 font-extrabold transition flex items-center gap-0.5"
                >
                  <span>角色管理</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 核心化身卡片 */}
              {currentPersona ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex-shrink-0 relative w-16 h-16 flex items-center justify-center bg-gray-100 dark:bg-zinc-950 rounded-full border border-gray-200 dark:border-zinc-850">
                      <AvatarFrame
                        avatarUrl={currentPersona.avatar || ''}
                        frameName={getFrameNameFromUrl(currentPersona.avatarFrame || currentPersona.equipped?.avatarFrame)}
                        size="md"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/10 dark:bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/25 font-black">
                          LV.{currentPersona.level || 1}
                        </span>
                        <h3 className="font-extrabold text-sm text-gray-800 dark:text-zinc-100 truncate">
                          {currentPersona.displayName || currentPersona.name}
                        </h3>
                      </div>
                      <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-mono mt-1">
                        修持识别码: #{currentPersona.sameNameNumber || 1}
                      </p>
                    </div>
                  </div>

                  {/* 等级修持条 */}
                  <div className="bg-gray-50 dark:bg-zinc-950/40 rounded-2xl p-3.5 border border-gray-150 dark:border-zinc-900/60 flex flex-col gap-1.5">
                    <div className="flex justify-between text-[10px] text-gray-400 dark:text-zinc-500">
                      <span>灵魂修持进度</span>
                      <span className="font-mono text-[9px]">{(currentPersona as any).exp || 0} / 100 XP</span>
                    </div>
                    <div className="w-full h-1.5 bg-gray-200 dark:bg-zinc-850 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-gradient-to-r from-purple-500 to-pink-500"
                        style={{ width: `${Math.min(100, (((currentPersona as any).exp || 0) / 100) * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* 签名 */}
                  <div className="text-xs bg-gray-50/50 dark:bg-zinc-950/30 rounded-2xl p-3.5 border border-gray-150 dark:border-zinc-900/40 min-h-[50px] flex flex-col justify-center">
                    <p className="text-gray-500 dark:text-zinc-400 italic leading-relaxed text-center">
                      "{currentPersona.signature || '愿以此化身，游历太虚，遇诸天道友。可在设置页面自定义个性签名哦！'}"
                    </p>
                  </div>

                  {/* 快捷灵魂切换列表 */}
                  {personas.length > 1 && (
                    <div className="space-y-2 pt-1 border-t border-gray-200 dark:border-zinc-850/60">
                      <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-bold">快速切换唤醒灵魂：</p>
                      <div className="flex gap-2.5 overflow-x-auto py-1 scrollbar-none">
                        {personas.map((p) => {
                          const isActive = p._id === currentPersona._id;
                          return (
                            <button
                              key={p._id}
                              onClick={() => handleQuickSwitch(p)}
                              disabled={switchingId === p._id || isActive}
                              className={`flex-shrink-0 w-11 h-11 rounded-full flex items-center justify-center bg-gray-100 dark:bg-zinc-950 border transition relative overflow-visible ${
                                isActive 
                                  ? 'border-purple-500 ring-2 ring-purple-500/20' 
                                  : 'border-gray-200 dark:border-zinc-850 hover:border-gray-300 dark:hover:border-zinc-700'
                              }`}
                              title={p.displayName || p.name}
                            >
                              <AvatarFrame
                                avatarUrl={p.avatar || ''}
                                frameName={getFrameNameFromUrl(p.avatarFrame || p.equipped?.avatarFrame)}
                                size="sm"
                              />
                              {switchingId === p._id && (
                                <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center">
                                  <RefreshCw className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400 animate-spin" />
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 进入详情 */}
                  <button
                    onClick={() => navigate(`/persona/${currentPersona._id}`)}
                    className="w-full py-2.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:opacity-90 text-white font-extrabold rounded-xl text-xs shadow-md transition active:scale-[0.98]"
                  >
                    查看灵魂主页
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
                  <div className="w-14 h-14 bg-gray-100 dark:bg-zinc-950 rounded-full flex items-center justify-center text-gray-400 dark:text-zinc-600 text-xl border border-gray-200 dark:border-zinc-850 border-dashed animate-pulse">
                    🎭
                  </div>
                  <div>
                    <p className="text-xs font-bold text-gray-500 dark:text-zinc-400">暂无激活角色</p>
                    <p className="text-[10px] text-gray-400 dark:text-zinc-600 mt-1 leading-normal max-w-[200px]">
                      在大厅或房间中，您需要至少唤醒一个灵魂化身进行对话。
                    </p>
                  </div>
                  <button
                    onClick={() => navigate('/persona')}
                    className="mt-1 text-[11px] px-5 py-2 bg-purple-600 hover:bg-purple-500 text-white font-black rounded-xl transition active:scale-95 shadow"
                  >
                    立即去角色管理挑选
                  </button>
                </div>
              )}
            </div>

          </div>

          {/* ==================== 模块三：核心功能通道与问题反馈 ==================== */}
          <div className="flex flex-col gap-5 h-full md:col-span-2 lg:col-span-1">
            
            <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-850 rounded-3xl p-5 shadow-lg flex flex-col gap-4">
              <h2 className="font-extrabold text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1.5 border-b border-gray-200 dark:border-zinc-850/60 pb-3">
                <Star className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span>时空阁通道路标</span>
              </h2>

              {/* 快捷通道双列网格 */}
              <div className="grid grid-cols-2 gap-3">
                {menuItems.map((item) => (
                  <button
                    key={item.name}
                    onClick={() => navigate(item.path)}
                    className="group bg-gray-50/50 dark:bg-zinc-950/50 hover:bg-gray-100 dark:hover:bg-zinc-850/80 p-3 rounded-2xl border border-gray-200/80 dark:border-zinc-850/60 hover:border-gray-300 dark:hover:border-zinc-700/60 text-left transition duration-200 active:scale-[0.97] flex flex-col gap-1 select-none"
                  >
                    <div className="text-xl group-hover:scale-110 transition-transform duration-300">
                      {item.icon}
                    </div>
                    <p className="font-extrabold text-xs text-gray-700 dark:text-zinc-200 mt-1">
                      {item.name}
                    </p>
                    <p className="text-[9px] text-gray-400 dark:text-zinc-500 line-clamp-2 leading-tight mt-0.5">
                      {item.desc}
                    </p>
                  </button>
                ))}
              </div>

              {/* 关于以及反馈引导 */}
              <div className="text-center mt-2 border-t border-gray-200 dark:border-zinc-850/60 pt-3 flex flex-col gap-1.5">
                <p className="text-[10px] text-gray-400 dark:text-zinc-500 leading-normal font-medium">
                  万物阁阁楼 V1.0.0
                </p>
                <div className="flex items-center justify-center gap-4 text-[9px] text-gray-400 dark:text-zinc-600">
                  <span className="flex items-center gap-1 cursor-pointer hover:text-gray-600 dark:hover:text-zinc-400" onClick={() => navigate('/feedback')}>
                    <ShieldAlert className="w-3 h-3 text-red-500/50" /> 故障申报反馈
                  </span>
                  <span className="flex items-center gap-1 cursor-pointer hover:text-gray-600 dark:hover:text-zinc-400" onClick={() => navigate('/changelog')}>
                    <Compass className="w-3 h-3" /> 时空日志
                  </span>
                </div>
              </div>
            </div>

          </div>

        </div>
        
      </div>
    </div>
  );
};

export default MobileHome;
