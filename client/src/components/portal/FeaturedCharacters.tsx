// client/src/components/portal/FeaturedCharacters.tsx

import React from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { Sparkles, MessageSquare, Bot, ArrowRight, Drama } from 'lucide-react';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { createCardScrollMotionProps } from '../../utils/cardMotion';

export interface LandingCharacterCard {
  id: string;
  source: 'persona' | 'ai';
  name: string;
  avatar: string;
  categoryLabel: string;
  description: string;
  personality?: string;
}

interface FeaturedCharactersProps {
  characters: LandingCharacterCard[];
  loading: boolean;
  isAuthenticated: boolean;
}

export const FeaturedCharacters: React.FC<FeaturedCharactersProps> = ({
  characters,
  loading,
  isAuthenticated,
}) => {
  const navigate = useNavigate();

  const handleInteract = (charId: string) => {
    if (isAuthenticated) {
      navigate(`/private-chat/${charId}`);
    } else {
      navigate(`/login?redirect=${encodeURIComponent(`/private-chat/${charId}`)}`);
    }
  };

  return (
    <section id="characters" className="py-16 sm:py-20 px-4 relative scroll-mt-24">
      <div className="max-w-6xl mx-auto space-y-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 tracking-wide">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>特色角色陈列 · 真实在库角色</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight [text-wrap:balance]">
              邂逅万物阁中的活跃灵魂
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm sm:text-base max-w-2xl font-medium leading-relaxed">
              以下均来自万物阁公开角色库与官方 AI 伙伴（支持管理后台自定义精选顺序），点击即可开启 1v1 对戏或前往大厅。
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate(isAuthenticated ? '/chat' : '/login?redirect=%2Fchat')}
            className="min-h-[42px] px-4 py-2 bg-white/90 dark:bg-slate-900/90 hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors self-start sm:self-auto whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>进入星海广场</span>
            <ArrowRight className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          </button>
        </div>

        {/* Characters Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-52 rounded-3xl bg-white/70 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : characters.length === 0 ? (
          <motion.div
            {...createCardScrollMotionProps({ index: 0, scale: 0.975, y: 16 })}
            className="rounded-3xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-4"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-50 dark:bg-sky-950/40 text-sky-500 flex items-center justify-center">
              <Drama className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                暂未配置公开特色角色
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                登录后可创建你的专属 OC 或公开角色，管理员亦可在管理后台的「Landing Page」模块挑选展示角色。
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(isAuthenticated ? '/chat' : '/login?redirect=%2Fchat')}
              className="min-h-[42px] px-5 py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>{isAuthenticated ? '创建或选择角色' : '登录创建我的第一个角色'}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </motion.div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {characters.map((char, index) => (
              <motion.div
                key={`${char.source}-${char.id}`}
                {...createCardScrollMotionProps({ index, step: 0.055, maxDelay: 0.28, duration: 0.38 })}
                className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-[border-color,box-shadow] duration-200 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start gap-3.5">
                    <img
                      src={char.avatar || DEFAULT_AVATAR_URL}
                      alt={char.name}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                        {char.name}
                      </h3>
                      <p className="text-xs font-semibold text-sky-600 dark:text-sky-400 mt-0.5 flex items-center gap-1.5">
                        {char.source === 'ai' && <Bot className="w-3.5 h-3.5 shrink-0" />}
                        <span className="truncate">{char.categoryLabel}</span>
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3 min-h-[3.25rem]">
                    {char.description || char.personality || '在万物阁等待与你的跨时空对话与共创。'}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 truncate">
                    {char.personality ? `性格 · ${char.personality}` : '点击发起对戏'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleInteract(char.id)}
                    className="min-h-[38px] px-3.5 py-1.5 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-500 text-sky-700 dark:text-sky-300 hover:text-white border border-sky-200/80 dark:border-sky-800/60 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span>发起对戏</span>
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
