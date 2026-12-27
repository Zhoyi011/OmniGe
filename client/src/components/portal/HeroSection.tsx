// client/src/components/portal/HeroSection.tsx

import React from 'react';
import { motion } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Sparkles,
  MessageSquare,
  Download,
  Heart,
  Zap,
  ArrowRight,
  ShieldCheck,
  Users,
  Drama,
  User as UserIcon,
} from 'lucide-react';
import type { User, Persona } from '../../services/api';
import { useI18n } from '../../i18n/i18nContextShared';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { createCardMountMotionProps } from '../../utils/cardMotion';

export interface HeroFeaturedPersona {
  id: string;
  source: 'persona' | 'ai';
  name: string;
  avatar: string;
  subtitle: string;
}

interface HeroSectionProps {
  userInfo: User | null;
  personas: Persona[];
  version?: string;
  heroBadge?: string;
  slogan?: string;
  subSlogan?: string;
  featuredPersonas?: HeroFeaturedPersona[];
  loadingFeatured?: boolean;
  stats?: {
    users: number;
    personas: number;
    rooms: number;
  } | null;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  userInfo,
  personas,
  version,
  heroBadge,
  slogan,
  subSlogan,
  featuredPersonas = [],
  loadingFeatured = false,
  stats = null,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();

  const displayBadge = heroBadge || '万物阁 OmniGe · 双模式 AI 对戏与社交宇宙';
  const displaySlogan = slogan || '一面入戏扮演 · 一面真实同行';
  const displaySubSlogan =
    subSlogan ||
    '随时在「角色说」与「本人说」之间丝滑切换，与海量性格鲜明的 AI 伙伴及同好共创沉浸对白、语音房共演与墨香阁联动故事。';

  const getRedirectParam = () => {
    return encodeURIComponent(location.pathname + location.search);
  };

  const handleLoginNav = () => {
    navigate(`/login?redirect=${getRedirectParam()}`);
  };

  const recentPersona = personas.length > 0 ? personas[0] : null;
  const sloganParts = displaySlogan.split('·').map((s) => s.trim()).filter(Boolean);
  const sloganTop = sloganParts[0] || displaySlogan;
  const sloganBottom = sloganParts.slice(1).join(' · ') || '一面真实同行';

  return (
    <section className="relative pt-28 sm:pt-32 pb-16 sm:pb-20 px-4 overflow-x-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-10 left-1/2 -translate-x-1/2 w-[560px] h-[320px] bg-gradient-to-r from-sky-300/25 via-blue-300/20 to-indigo-300/25 dark:from-sky-900/20 dark:via-blue-900/15 dark:to-indigo-900/20 rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="max-w-6xl mx-auto flex flex-col lg:flex-row items-center justify-between gap-12">
        {/* Left Column: Brand Positioning & CTAs */}
        <div className="flex-1 min-w-0 text-center lg:text-left space-y-6">
          <div className="inline-flex items-center justify-center lg:justify-start flex-wrap gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 tracking-wide">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{displayBadge}</span>
            {version && (
              <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300 tabular-nums whitespace-nowrap opacity-90">
                · {version}
              </span>
            )}
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.15] [text-wrap:balance]">
            {sloganTop} <br />
            <span className="bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 dark:from-sky-400 dark:via-blue-400 dark:to-indigo-400 bg-clip-text text-transparent">
              {sloganBottom}
            </span>
          </h1>

          <p className="text-slate-600 dark:text-slate-300 text-sm sm:text-base max-w-2xl mx-auto lg:mx-0 leading-relaxed font-medium">
            {displaySubSlogan}
          </p>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3.5 pt-2">
            <button
              type="button"
              onClick={() => {
                if (userInfo) {
                  navigate('/chat');
                } else {
                  handleLoginNav();
                }
              }}
              className="min-h-[44px] px-6 py-3 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-sm shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.98] transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span>{userInfo ? t('portal.enterChat') : t('portal.webExperience')}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                const downloadEl = document.getElementById('download');
                if (downloadEl) downloadEl.scrollIntoView({ behavior: 'smooth' });
              }}
              className="min-h-[44px] px-5 py-3 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 rounded-xl font-semibold text-sm shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>{t('portal.downloadClient')}</span>
            </button>
          </div>

          {/* Live Platform Metrics / Highlights */}
          <div className="pt-6 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-2.5 text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums">
            <div className="flex items-center gap-1.5">
              <Drama className="w-4 h-4 text-sky-500 shrink-0" />
              {stats ? (
                <span>
                  已汇聚 <strong className="text-slate-800 dark:text-slate-200 font-bold">{stats.personas}</strong> 个角色灵魂
                </span>
              ) : (
                <span>角色说 · 沉浸语C对戏</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-500 shrink-0" />
              {stats ? (
                <span>
                  <strong className="text-slate-800 dark:text-slate-200 font-bold">{stats.users}</strong> 位注册旅人 ·{' '}
                  <strong className="text-slate-800 dark:text-slate-200 font-bold">{stats.rooms}</strong> 间活跃聊天室
                </span>
              ) : (
                <span>本人说 · 真实同好社交</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>AFK 一键防窥 · 多端数据云同步</span>
            </div>
          </div>
        </div>

        {/* Right Column: Live Role Preview Card */}
        <div className="w-full max-w-md">
          <motion.div
            {...createCardMountMotionProps({ y: 18, scale: 0.96, duration: 0.45 })}
            className="relative bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {userInfo && recentPersona
                    ? t('portal.recentPersonaHeader')
                    : '实时开放角色档案'}
                </span>
              </span>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {userInfo ? '羁绊已同步' : '公开档案'}
              </span>
            </div>

            {userInfo && recentPersona ? (
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <img
                    src={recentPersona.avatar || DEFAULT_AVATAR_URL}
                    alt={recentPersona.displayName || recentPersona.name}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-2xl object-cover border border-sky-200 dark:border-slate-700 bg-sky-50 dark:bg-slate-800 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                        {recentPersona.displayName || recentPersona.name}
                      </h3>
                      <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                        Lv.{recentPersona.level || 1}
                      </span>
                    </div>
                    <p className="text-xs text-sky-600 dark:text-sky-400 font-medium mt-0.5 flex items-center gap-1.5">
                      <span>{recentPersona.category === 'original' ? '原创角色' : '公开角色'}</span>
                      <span aria-hidden="true">·</span>
                      <span>支持角色说 / 本人说</span>
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50/90 dark:bg-slate-800/70 rounded-2xl border border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  “{recentPersona.description || '随时携带你的专属角色进入大厅或 1v1 演绎对戏。'}”
                </div>

                <button
                  type="button"
                  onClick={() => navigate('/chat')}
                  className="w-full min-h-[42px] py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-xs shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>{t('portal.wakeChatBtn')}</span>
                </button>
              </div>
            ) : loadingFeatured ? (
              <div className="space-y-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 rounded-2xl bg-slate-100/90 dark:bg-slate-800/70 animate-pulse"
                  />
                ))}
              </div>
            ) : featuredPersonas.length > 0 ? (
              <div className="space-y-3">
                {featuredPersonas.slice(0, 3).map((p, idx) => (
                  <motion.button
                    type="button"
                    key={`${p.source}-${p.id}`}
                    {...createCardMountMotionProps({
                      index: idx,
                      step: 0.06,
                      baseDelay: 0.08,
                      y: 10,
                      scale: 0.98,
                      duration: 0.34,
                    })}
                    onClick={() => {
                      if (userInfo) {
                        navigate(`/private-chat/${p.id}`);
                      } else {
                        handleLoginNav();
                      }
                    }}
                    className="w-full text-left p-3 bg-slate-50/90 dark:bg-slate-800/60 hover:bg-sky-50/80 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 rounded-2xl transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={p.avatar || DEFAULT_AVATAR_URL}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-slate-800 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors truncate">
                          {p.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {p.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 text-[11px] font-semibold bg-sky-500/10 text-sky-600 dark:text-sky-400 rounded-xl group-hover:bg-sky-500 group-hover:text-white transition-colors whitespace-nowrap shrink-0">
                      {p.source === 'ai' ? 'AI 对戏' : t('portal.chatAction')}
                    </span>
                  </motion.button>
                ))}

                <button
                  type="button"
                  onClick={userInfo ? () => navigate('/chat') : handleLoginNav}
                  className="w-full min-h-[42px] mt-1 py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-xs shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Heart className="w-3.5 h-3.5 fill-rose-200 text-rose-200 shrink-0" />
                  <span>{userInfo ? '进入星海大厅探索更多' : t('portal.loginUnlockBtn')}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                    <Drama className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>角色说 · 沉浸语C演绎</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    创建你的原创 OC 或公开形象，使用 *动作* / 【心理】展开多人群戏或 1v1 私聊。
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                    <UserIcon className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>本人说 · 一键切换真实身份</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    对戏间隙随时切回本人发言讨论剧情，互不混淆，兼容音乐与链接预览分享。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLoginNav}
                  className="w-full min-h-[42px] py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-xs shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Zap className="w-4 h-4 shrink-0" />
                  <span>{t('portal.loginUnlockBtn')}</span>
                </button>
              </div>
            )}
          </motion.div>
        </div>
      </div>
    </section>
  );
};
