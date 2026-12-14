// client/src/components/home/MobileHome.tsx
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Backpack,
  ChevronRight,
  Compass,
  Drama,
  ExternalLink,
  Mail,
  MessageSquare,
  PenTool,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/AppDataContext';
import { shopApi, type Persona } from '../../services/api';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { MOXIANGGE_URL, openMoXiangGe } from '../../constants/externalLinks';
import { useI18n } from '../../i18n/I18nContext';
import { getRoleDisplayMeta } from '../../utils/userStatus';
import AvatarFrame from '../common/AvatarFrame';
import SmartBackButton from '../common/SmartBackButton';
import { RoleIdentityBadges } from '../common/RoleBadge';

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object' && url !== null) {
    const obj = url as { image?: string; name?: string };
    urlStr = obj.image || obj.name || '';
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
  const { userInfo, personas, currentPersona, switchPersona, refreshAll } = useAppData();

  const [userAvatarFrame, setUserAvatarFrame] = useState<string | null>(null);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<string>(() =>
    new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    let active = true;
    const syncEquippedFrame = async () => {
      try {
        const equippedRes = await shopApi.getMyEquipped();
        if (!active) return;
        if (equippedRes?.avatarFrame) {
          setUserAvatarFrame(equippedRes.avatarFrame.image || equippedRes.avatarFrame.name);
        } else {
          setUserAvatarFrame(null);
        }
      } catch {
        // ignore avatar frame fetch failure
      }
    };

    void syncEquippedFrame();

    const handlePersonaChange = () => {
      void syncEquippedFrame();
      refreshAll();
    };
    window.addEventListener('personaChanged', handlePersonaChange);

    const timer = window.setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    }, 60000);

    return () => {
      active = false;
      window.removeEventListener('personaChanged', handlePersonaChange);
      window.clearInterval(timer);
    };
  }, [refreshAll]);

  const roleMeta = getRoleDisplayMeta(userInfo?.role);

  const menuItems: Array<{
    name: string;
    desc: string;
    path: string;
    icon: React.ComponentType<{ className?: string }>;
    iconTone: string;
    external?: boolean;
  }> = [
    {
      name: t('nav.chat', '聊天大厅'),
      desc: '回到频道与好友展开实时对话',
      path: '/chat',
      icon: MessageSquare,
      iconTone: 'bg-sky-100/90 text-sky-600 dark:bg-sky-900/50 dark:text-sky-300',
    },
    {
      name: t('nav.personaTitle'),
      desc: t('home.menuPersonaDesc'),
      path: '/persona',
      icon: Drama,
      iconTone: 'bg-cyan-100/90 text-cyan-600 dark:bg-cyan-900/50 dark:text-cyan-300',
    },
    {
      name: t('nav.shopTitle'),
      desc: t('home.menuShopDesc'),
      path: '/shop',
      icon: ShoppingBag,
      iconTone: 'bg-indigo-100/90 text-indigo-600 dark:bg-indigo-900/50 dark:text-indigo-300',
    },
    {
      name: t('nav.inventoryTitle'),
      desc: t('home.menuInventoryDesc'),
      path: '/inventory',
      icon: Backpack,
      iconTone: 'bg-teal-100/90 text-teal-600 dark:bg-teal-900/50 dark:text-teal-300',
    },
    {
      name: t('nav.moxiangge'),
      desc: t('home.menuMoxiangDesc'),
      path: MOXIANGGE_URL,
      icon: PenTool,
      iconTone: 'bg-blue-100/90 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300',
      external: true,
    },
    {
      name: t('nav.settingsTitle'),
      desc: t('home.menuSettingsDesc'),
      path: '/settings',
      icon: SettingsIcon,
      iconTone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    },
  ];

  const handleQuickSwitch = async (persona: Persona) => {
    if (persona._id === currentPersona?._id) return;
    if (persona.status && persona.status !== 'approved') {
      toast.error('该角色正在审核或未通过，暂不可切换出场');
      return;
    }
    setSwitchingId(persona._id);
    const success = await switchPersona(persona);
    if (success) {
      toast.success(`已切换当前角色为「${persona.displayName || persona.name}」`);
    } else {
      toast.error('切换角色失败，请稍后重试');
    }
    setSwitchingId(null);
  };

  const approvedPersonas = personas.filter((p) => !p.status || p.status === 'approved');
  const activeExp = Number(currentPersona?.exp ?? 0);
  const expPercent = Math.min(100, Math.max(0, (activeExp / 100) * 100));

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-sky-50 via-white to-cyan-50/70 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100 pb-12 flex flex-col font-sans overflow-x-hidden">
      {/* 清新蓝白玻璃顶部通栏 */}
      <header className="sticky top-0 z-30 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-sky-100/90 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SmartBackButton
              id="home-back-btn"
              fallback="/chat"
              variant="surface"
              className="!rounded-2xl"
              title={t('common.back')}
              ariaLabel={t('common.back')}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                  {t('home.title')}
                </h1>
                <span className="text-xs font-mono tabular-nums text-sky-600 dark:text-sky-400">
                  {currentTime || '--:--'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t('home.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-sky-50/90 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-100 dark:border-slate-700 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
              title={t('nav.settingsTitle')}
            >
              <SettingsIcon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('nav.settingsTitle')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/feedback')}
              className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl bg-white/90 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 border border-sky-100 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
              title={t('nav.feedback')}
              id="feedback-navigation"
            >
              <ShieldAlert className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* 主体：响应式玻璃卡片网格（Mobile 1列, Tablet 2列, Desktop 3列） */}
      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-5 sm:py-6 flex-1">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5 items-start">
          {/* 模块一：个人账号档案卡 */}
          <section className="lg:col-span-4 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-sky-100/90 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-[0_12px_36px_-18px_rgba(14,165,233,0.28)] flex flex-col gap-5 relative overflow-hidden">
            <div className="absolute -top-14 -right-14 w-36 h-36 rounded-full bg-sky-200/40 dark:bg-sky-500/10 blur-2xl pointer-events-none" />

            <div className="flex items-center justify-between gap-2 relative">
              <span className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                {t('home.hostLabel')}
              </span>
              <span className={`text-xs font-semibold ${roleMeta.textClass}`}>
                {roleMeta.label}
              </span>
            </div>

            <div className="flex items-center gap-4 relative">
              <div className="shrink-0">
                <AvatarFrame
                  avatarUrl={userInfo?.avatar || DEFAULT_AVATAR_URL}
                  frameName={getFrameNameFromUrl(userAvatarFrame)}
                  size="lg"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
                  title={userInfo?.displayName || userInfo?.username}
                >
                  {userInfo?.displayName || userInfo?.username || t('common.userFallback')}
                </h2>
                {userInfo?.username && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                    @{userInfo.username}
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-1.5 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="font-mono truncate">{userInfo?.email || t('settings.unbound')}</span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 border-t border-sky-100/90 dark:border-slate-800 pt-4 relative">
              <div className="pr-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t('home.personaCount')}
                </div>
                <div className="text-xl font-bold text-sky-600 dark:text-sky-400 font-mono tabular-nums mt-0.5">
                  {personas.length}
                </div>
              </div>
              <div className="pl-4 border-l border-sky-100/90 dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t('home.levelLabel')}
                </div>
                <div className="text-xl font-bold text-cyan-600 dark:text-cyan-400 font-mono tabular-nums mt-0.5">
                  Lv.{currentPersona?.level || 1}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-50/90 dark:bg-slate-800/80 hover:bg-sky-100 dark:hover:bg-slate-800 border border-sky-200/70 dark:border-slate-700 text-sky-700 dark:text-sky-300 text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>管理个人头像与资料</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </section>

          {/* 模块二：当前出场角色卡片 */}
          <section className="lg:col-span-4 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-sky-100/90 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-[0_12px_36px_-18px_rgba(14,165,233,0.28)] flex flex-col gap-4 relative overflow-hidden">
            <div className="absolute -bottom-16 -right-12 w-36 h-36 rounded-full bg-cyan-200/35 dark:bg-cyan-500/10 blur-2xl pointer-events-none" />

            <div className="flex items-center justify-between border-b border-sky-100/90 dark:border-slate-800 pb-3 relative">
              <h2 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-sky-500" />
                <span>{t('home.activeSoul')}</span>
              </h2>
              <button
                type="button"
                onClick={() => navigate('/persona')}
                className="text-xs text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 font-semibold flex items-center gap-0.5 cursor-pointer"
              >
                <span>{t('nav.personaTitle')}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {currentPersona ? (
              <div className="flex flex-col gap-4 relative">
                <div className="flex items-center gap-3.5">
                  <div className="shrink-0">
                    <AvatarFrame
                      avatarUrl={currentPersona.avatar || DEFAULT_AVATAR_URL}
                      frameName={getFrameNameFromUrl(
                        currentPersona.avatarFrame || currentPersona.equipped?.avatarFrame
                      )}
                      size="lg"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                        {currentPersona.displayName || currentPersona.name}
                      </h3>
                      <span className="text-xs font-mono font-semibold text-sky-600 dark:text-sky-400">
                        Lv.{currentPersona.level || 1}
                      </span>
                    </div>
                    <RoleIdentityBadges
                      category={currentPersona.category}
                      roleMode={currentPersona.roleMode}
                      aiOrigin={currentPersona.aiOrigin}
                      instanceNumber={currentPersona.instanceNumber}
                      sameNameNumber={currentPersona.sameNameNumber}
                      size="sm"
                    />
                  </div>
                </div>

                {/* 成长进度条 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>{t('home.soulProgress')}</span>
                    <span className="font-mono tabular-nums">{activeExp} / 100 XP</span>
                  </div>
                  <div className="w-full h-2 bg-sky-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 to-cyan-500 rounded-full transition-all duration-300"
                      style={{ width: `${expPercent}%` }}
                    />
                  </div>
                </div>

                {/* 个性签名 */}
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2 py-2 border-y border-sky-100/80 dark:border-slate-800">
                  {currentPersona.signature || currentPersona.description || t('friends.noSignature')}
                </p>

                {/* 快捷切换列表 */}
                {approvedPersonas.length > 1 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {t('home.quickSwitchSoul')}
                    </div>
                    <div className="flex gap-2.5 overflow-x-auto py-1 scrollbar-none">
                      {approvedPersonas.map((p) => {
                        const isActive = p._id === currentPersona._id;
                        return (
                          <button
                            key={p._id}
                            type="button"
                            onClick={() => void handleQuickSwitch(p)}
                            disabled={switchingId === p._id || isActive}
                            className={`shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition relative overflow-visible cursor-pointer ${
                              isActive
                                ? 'ring-2 ring-sky-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900'
                                : 'opacity-85 hover:opacity-100'
                            }`}
                            title={p.displayName || p.name}
                          >
                            <AvatarFrame
                              avatarUrl={p.avatar || DEFAULT_AVATAR_URL}
                              frameName={getFrameNameFromUrl(p.avatarFrame || p.equipped?.avatarFrame)}
                              size="sm"
                            />
                            {switchingId === p._id && (
                              <div className="absolute inset-0 bg-slate-950/40 rounded-full flex items-center justify-center">
                                <RefreshCw className="w-3.5 h-3.5 text-white animate-spin" />
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => navigate(`/persona/${currentPersona._id}`)}
                  className="w-full min-h-[44px] py-2.5 px-4 bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white font-semibold rounded-2xl text-xs sm:text-sm shadow-sm shadow-sky-500/20 transition cursor-pointer"
                >
                  {t('home.viewSoulProfile')}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center gap-3 relative">
                <div className="w-14 h-14 bg-sky-50 dark:bg-slate-800 rounded-2xl flex items-center justify-center text-sky-500 border border-sky-200/80 dark:border-slate-700">
                  <Drama className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {t('home.noActiveSoul')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-[230px]">
                    {t('home.noActiveSoulHint')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/persona')}
                  className="min-h-[44px] px-5 py-2.5 bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-xs font-semibold rounded-2xl transition shadow-sm cursor-pointer"
                >
                  {t('home.pickPersonaBtn')}
                </button>
              </div>
            )}
          </section>

          {/* 模块三：常用功能入口与社区链接 */}
          <section className="md:col-span-2 lg:col-span-4 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-sky-100/90 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-[0_12px_36px_-18px_rgba(14,165,233,0.28)] flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-sky-100/90 dark:border-slate-800 pb-3">
              <h2 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-sky-500" />
                <span>{t('home.shortcutsTitle')}</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-2 gap-3">
              {menuItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => (item.external ? openMoXiangGe() : navigate(item.path))}
                    className="group min-h-[84px] p-3.5 rounded-2xl bg-sky-50/50 dark:bg-slate-800/60 hover:bg-sky-50 dark:hover:bg-slate-800 border border-sky-100/80 dark:border-slate-700/70 hover:border-sky-300 dark:hover:border-sky-700 text-left transition flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${item.iconTone}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      {item.external && (
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-500 transition" />
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {item.name}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        {item.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-sky-100/90 dark:border-slate-800 pt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>{t('common.appName')}</span>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => navigate('/feedback')}
                  className="inline-flex items-center gap-1 hover:text-sky-600 dark:hover:text-sky-400 transition cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{t('home.reportIssue')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/changelog')}
                  className="inline-flex items-center gap-1 hover:text-sky-600 dark:hover:text-sky-400 transition cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>{t('home.timelineLink')}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

export default MobileHome;
