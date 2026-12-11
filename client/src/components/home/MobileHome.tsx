import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData } from '../../contexts/AppDataContext';
import { shopApi, type Persona } from '../../services/api';
import AvatarFrame from '../common/AvatarFrame';
import SmartBackButton from '../common/SmartBackButton';
import {
  Compass, Star, ChevronRight, RefreshCw, Mail, ShieldAlert, ExternalLink
} from 'lucide-react';
import toast from 'react-hot-toast';
import { MOXIANGGE_META, MOXIANGGE_URL, openMoXiangGe } from '../../constants/externalLinks';
import { useI18n } from '../../i18n/I18nContext';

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
  const { t } = useI18n();
  const {
    userInfo,
    personas,
    currentPersona,
    switchPersona,
    refreshAll
  } = useAppData();

  const [userAvatarFrame, setUserAvatarFrame] = useState<string | null>(null);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<string>('');

  const loadEquippedFrame = async () => {
    try {
      const equippedRes = await shopApi.getMyEquipped();
      if (equippedRes && equippedRes.avatarFrame) {
        setUserAvatarFrame(equippedRes.avatarFrame.image || equippedRes.avatarFrame.name);
      } else {
        setUserAvatarFrame(null);
      }
    } catch (err) {
      console.error('获取装备头像框失败:', err);
    }
  };

  useEffect(() => {
    loadEquippedFrame();

    const handlePersonaChange = () => {
      loadEquippedFrame();
      refreshAll();
    };
    window.addEventListener('personaChanged', handlePersonaChange);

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
      name: t('nav.personaTitle'), 
      icon: '🎭', 
      path: '/persona', 
      color: 'from-violet-500/20 to-purple-500/10 border-violet-500/30 text-violet-400', 
      desc: t('home.menuPersonaDesc') 
    },
    { 
      name: t('nav.shopTitle'), 
      icon: '🛒', 
      path: '/shop', 
      color: 'from-pink-500/20 to-rose-500/10 border-pink-500/30 text-pink-400', 
      desc: t('home.menuShopDesc') 
    },
    { 
      name: t('nav.inventoryTitle'), 
      icon: '🎒', 
      path: '/inventory', 
      color: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-400', 
      desc: t('home.menuInventoryDesc') 
    },
    {
      name: t('nav.moxiangge'),
      icon: '✍️',
      path: MOXIANGGE_URL,
      color: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
      desc: t('home.menuMoxiangDesc'),
      external: true,
      badge: MOXIANGGE_META.shortBadge,
    },
    {
      name: t('nav.settingsTitle'),
      icon: '⚙️',
      path: '/settings',
      color: 'from-zinc-500/20 to-zinc-600/10 border-zinc-500/30 text-zinc-300',
      desc: t('home.menuSettingsDesc')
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
    <div className="min-h-[100dvh] bg-gray-50 dark:bg-zinc-950 text-gray-800 dark:text-zinc-200 pb-12 flex flex-col font-sans select-none overflow-x-hidden">
      
      {/* 1. 顶部通栏导航 */}
      <div className="sticky top-0 z-30 bg-white/95 dark:bg-zinc-900/90 backdrop-blur-md border-b border-gray-200 dark:border-zinc-850 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <SmartBackButton
            id="home-back-btn"
            fallback="/chat"
            variant="surface"
            className="!rounded-2xl"
            title={t('common.back')}
            ariaLabel={t('common.back')}
          />
          <div>
            <h1 className="text-base font-extrabold text-gray-900 dark:text-zinc-100 flex items-center gap-2">
              <span>{t('home.title')}</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/10 dark:bg-blue-500/15 text-blue-500 dark:text-blue-400 font-bold border border-blue-500/20">
                {currentTime || '--:--'}
              </span>
            </h1>
            <p className="text-[10px] text-gray-400 dark:text-zinc-500">{t('home.subtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {/* 反馈中心 */}
          <button
            onClick={() => navigate('/feedback')}
            className="p-2 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-xl text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-100 transition border border-gray-200 dark:border-zinc-800 flex items-center justify-center"
            title={t('nav.feedback')}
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
                      {t('home.hostLabel')}
                    </span>
                    <h3 className="font-extrabold text-sm text-gray-800 dark:text-zinc-100 truncate" title={userInfo?.username}>
                      {userInfo?.username || t('common.userFallback')}
                    </h3>
                  </div>
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 truncate mt-1 flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-600 flex-shrink-0" />
                    <span className="font-mono">{userInfo?.email || t('settings.unbound')}</span>
                  </p>
                </div>
              </div>

              {/* 账号统计简报 */}
              <div className="grid grid-cols-2 gap-2 bg-gray-50 dark:bg-zinc-950/60 rounded-2xl p-3.5 border border-gray-200 dark:border-zinc-900">
                <div className="text-center">
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-bold">{t('home.personaCount')}</p>
                  <p className="font-black text-base text-sky-500 mt-1">{personas.length}</p>
                </div>
                <div className="text-center border-l border-gray-200 dark:border-zinc-850/80">
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-bold">{t('home.levelLabel')}</p>
                  <p className="font-black text-base text-purple-500 mt-1">Lv.{currentPersona?.level || 1}</p>
                </div>
              </div>
            </div>

          </div>

          {/* ==================== 模块二：灵魂契约（当前及快速切换化身） ==================== */}
          <div className="flex flex-col gap-5 h-full">
            
            <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-850 rounded-3xl p-5 shadow-lg flex flex-col gap-4 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-radial-gradient from-purple-500/10 to-transparent pointer-events-none" />
              
              <div className="flex items-center justify-between border-b border-gray-200 dark:border-zinc-850/60 pb-3">
                <h2 className="font-extrabold text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-purple-500 dark:text-purple-400" />
                  <span>{t('home.activeSoul')}</span>
                </h2>
                <button
                  onClick={() => navigate('/persona')}
                  className="text-[10px] text-purple-600 dark:text-purple-400 hover:text-purple-500 dark:hover:text-purple-300 font-extrabold transition flex items-center gap-0.5"
                >
                  <span>{t('nav.personaTitle')}</span>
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
                      <span>{t('home.soulProgress')}</span>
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
                      "{currentPersona.signature || t('friends.noSignature')}"
                    </p>
                  </div>

                  {/* 快捷灵魂切换列表 */}
                  {personas.length > 1 && (
                    <div className="space-y-2 pt-1 border-t border-gray-200 dark:border-zinc-850/60">
                      <p className="text-[10px] text-gray-400 dark:text-zinc-500 font-bold">{t('home.quickSwitchSoul')}</p>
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
                    {t('home.viewSoulProfile')}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
                  <div className="w-14 h-14 bg-gray-100 dark:bg-zinc-950 rounded-full flex items-center justify-center text-gray-400 dark:text-zinc-600 text-xl border border-gray-200 dark:border-zinc-850 border-dashed animate-pulse">
                    🎭
                  </div>
                  <div>
                    <p className="text-xs font-bold text-gray-500 dark:text-zinc-400">{t('home.noActiveSoul')}</p>
                    <p className="text-[10px] text-gray-400 dark:text-zinc-600 mt-1 leading-normal max-w-[200px]">
                      {t('home.noActiveSoulHint')}
                    </p>
                  </div>
                  <button
                    onClick={() => navigate('/persona')}
                    className="mt-1 text-[11px] px-5 py-2 bg-purple-600 hover:bg-purple-500 text-white font-black rounded-xl transition active:scale-95 shadow"
                  >
                    {t('home.pickPersonaBtn')}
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
                <span>{t('home.shortcutsTitle')}</span>
              </h2>

              {/* 快捷通道双列网格 */}
              <div className="grid grid-cols-2 gap-3">
                {menuItems.map((item) => (
                  <button
                    key={item.name}
                    onClick={() => (item.external ? openMoXiangGe() : navigate(item.path))}
                    className="group bg-gray-50/50 dark:bg-zinc-950/50 hover:bg-gray-100 dark:hover:bg-zinc-850/80 p-3 rounded-2xl border border-gray-200/80 dark:border-zinc-850/60 hover:border-gray-300 dark:hover:border-zinc-700/60 text-left transition duration-200 active:scale-[0.97] flex flex-col gap-1 select-none"
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className="text-xl group-hover:scale-110 transition-transform duration-300">
                        {item.icon}
                      </div>
                      {item.external && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[9px] font-bold border border-amber-500/20">
                          {item.badge}
                          <ExternalLink className="w-2.5 h-2.5" />
                        </span>
                      )}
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
                  {t('common.appName')} V1.0.0
                </p>
                <div className="flex items-center justify-center gap-4 text-[9px] text-gray-400 dark:text-zinc-600">
                  <span className="flex items-center gap-1 cursor-pointer hover:text-gray-600 dark:hover:text-zinc-400" onClick={() => navigate('/feedback')}>
                    <ShieldAlert className="w-3 h-3 text-red-500/50" /> {t('home.reportIssue')}
                  </span>
                  <span className="flex items-center gap-1 cursor-pointer hover:text-gray-600 dark:hover:text-zinc-400" onClick={() => navigate('/changelog')}>
                    <Compass className="w-3 h-3" /> {t('home.timelineLink')}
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
