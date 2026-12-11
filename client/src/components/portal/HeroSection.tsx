// client/src/components/portal/HeroSection.tsx

import React from 'react';
import { motion } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import { Sparkles, MessageSquare, Download, Heart, Zap, ArrowRight, ShieldCheck, Flame } from 'lucide-react';
import type { User, Persona } from '../../services/api';
import { useI18n } from '../../i18n/I18nContext';

interface HeroSectionProps {
  userInfo: User | null;
  personas: Persona[];
  slogan?: string;
  subSlogan?: string;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  userInfo,
  personas,
  slogan,
  subSlogan,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const displaySlogan = slogan || t('auth.tagline');
  const displaySubSlogan = subSlogan || t('nav.chatDesc');

  const getRedirectParam = () => {
    return encodeURIComponent(location.pathname + location.search);
  };

  const handleLoginNav = () => {
    navigate(`/login?redirect=${getRedirectParam()}`);
  };

  // Find recent persona or fallback
  const recentPersona = personas.length > 0 ? personas[0] : null;

  // Default curated preview personas for logged-out visitors
  const defaultHighlightPersonas = [
    {
      name: '白狐千寻',
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=QianxunFox',
      tag: '傲娇九尾狐 · 跨时空守护',
      desc: '“主公，你终于来了！千寻为你泡好了红梅白茶……”'
    },
    {
      name: '顾星河',
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=XingheGu',
      tag: '清冷天文系学长',
      desc: '“今晚三点会有双子座流星雨，要和我一起看吗？”'
    },
    {
      name: '桃桃酱',
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=TaotaoJiang',
      tag: '元气电竞少女',
      desc: '“队长加油！这一把我们一定能拿五杀！”'
    }
  ];

  return (
    <section className="relative pt-32 pb-20 px-4 overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-10 left-1/2 -translate-x-1/2 w-[600px] h-[350px] bg-gradient-to-r from-sky-300/30 via-purple-300/30 to-pink-300/30 rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="max-w-6xl mx-auto flex flex-col lg:flex-row items-center justify-between gap-12">
        {/* Left Column: Slogan & CTAs */}
        <div className="flex-1 text-center lg:text-left space-y-6">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-slate-800/90 border border-sky-200/80 dark:border-slate-700 shadow-sm backdrop-blur-md">
            <span className="flex h-2 w-2 rounded-full bg-sky-500 animate-ping" />
            <Sparkles className="w-4 h-4 text-sky-500" />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {t('portal.heroBadge')}
            </span>
          </div>

          {/* Main Title */}
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-[1.15]">
            {displaySlogan.split('·')[0]} <br />
            <span className="bg-gradient-to-r from-sky-500 via-blue-600 to-purple-600 bg-clip-text text-transparent">
              {displaySlogan.split('·')[1] || t('portal.heroFallback')}
            </span>
          </h1>

          {/* Sub Title */}
          <p className="text-slate-600 dark:text-slate-300 text-sm sm:text-base max-w-2xl mx-auto lg:mx-0 leading-relaxed font-medium">
            {displaySubSlogan}
          </p>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 pt-2">
            <button
              onClick={() => {
                if (userInfo) {
                  navigate('/chat');
                } else {
                  handleLoginNav();
                }
              }}
              className="px-7 py-3.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-2xl font-bold text-sm shadow-xl shadow-sky-500/25 hover:shadow-sky-500/35 hover:scale-[1.02] active:scale-[0.98] transition flex items-center gap-2"
            >
              <Zap className="w-4 h-4 text-amber-200 fill-amber-200" />
              <span>🌐 {t('portal.webExperience')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                const downloadEl = document.getElementById('download');
                if (downloadEl) downloadEl.scrollIntoView({ behavior: 'smooth' });
              }}
              className="px-6 py-3.5 bg-white/80 dark:bg-slate-800/80 backdrop-blur-md text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm shadow-md hover:bg-slate-50 dark:hover:bg-slate-700 transition flex items-center gap-2"
            >
              <Download className="w-4 h-4 text-sky-500" />
              <span>📲 {t('portal.downloadClient')}</span>
            </button>
          </div>

          {/* Key Metrics */}
          <div className="pt-6 border-t border-slate-200/60 dark:border-slate-800 flex flex-wrap items-center justify-center lg:justify-start gap-6 text-xs text-slate-500 dark:text-slate-400 font-medium">
            <div className="flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-rose-500" />
              <span><strong className="text-slate-800 dark:text-slate-200 font-bold">100,000+</strong> {t('portal.metricRoles')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-sky-500" />
              <span><strong className="text-slate-800 dark:text-slate-200 font-bold">1,000,000+</strong> {t('portal.metricDialogues')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-500" />
              <span>{t('portal.metricPrivacy')}</span>
            </div>
          </div>
        </div>

        {/* Right Column: 3D Floating Preview Card / Recent Persona */}
        <div className="w-full max-w-md">
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="relative bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-6 shadow-2xl shadow-sky-500/10 space-y-5"
          >
            {/* Header / Persona Badge */}
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-sky-600 dark:text-sky-400 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                {userInfo ? t('portal.recentPersonaHeader') : t('portal.hotPersonaHeader')}
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200">
                {t('portal.onlineBadge')}
              </span>
            </div>

            {userInfo && recentPersona ? (
              /* Logged in view - show recent persona */
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <img
                    src={recentPersona.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=OmniGeDefault'}
                    alt={recentPersona.name}
                    className="w-16 h-16 rounded-2xl object-cover border-2 border-sky-300 shadow-md"
                  />
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      {recentPersona.name}
                      <span className="text-xs font-semibold px-2 py-0.5 bg-amber-100 text-amber-700 rounded-lg">
                        Lv.{recentPersona.level || 1}
                      </span>
                    </h3>
                    <p className="text-xs text-sky-600 dark:text-sky-400 font-medium mt-0.5">
                      {recentPersona.gender === 'female' ? '🌸 恋爱陪伴' : '⚡ 灵魂伙伴'} · 羁绊羁绊已连线
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-sky-50/80 dark:bg-slate-800/80 rounded-2xl border border-sky-100 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 leading-relaxed italic">
                  “{recentPersona.description || recentPersona.personality || '与你建立灵魂链接，随时准备展开心动对话…'}”
                </div>

                <button
                  onClick={() => navigate(`/chat`)}
                  className="w-full py-3 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-2xl font-bold text-xs shadow-lg shadow-sky-500/25 hover:opacity-95 transition flex items-center justify-center gap-2"
                >
                  <Zap className="w-4 h-4 text-amber-300 fill-amber-300" />
                  <span>{t('portal.wakeChatBtn')}</span>
                </button>
              </div>
            ) : (
              /* Logged out view - show curated cards preview */
              <div className="space-y-3">
                {defaultHighlightPersonas.map((p, idx) => (
                  <div
                    key={idx}
                    onClick={handleLoginNav}
                    className="p-3 bg-slate-50/80 dark:bg-slate-800/50 hover:bg-sky-50 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl transition cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3">
                      <img src={p.avatar} alt={p.name} className="w-10 h-10 rounded-xl object-cover border border-white shadow-sm" />
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 dark:text-white group-hover:text-sky-600 transition">
                          {p.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{p.tag}</p>
                      </div>
                    </div>
                    <button className="px-2.5 py-1 text-[11px] font-bold bg-sky-500/10 text-sky-600 dark:text-sky-400 rounded-xl group-hover:bg-sky-500 group-hover:text-white transition">
                      {t('portal.chatAction')}
                    </button>
                  </div>
                ))}

                <button
                  onClick={handleLoginNav}
                  className="w-full mt-2 py-3 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-2xl font-bold text-xs shadow-md hover:opacity-95 transition flex items-center justify-center gap-1.5"
                >
                  <Heart className="w-3.5 h-3.5 fill-rose-300 text-rose-300" />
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
