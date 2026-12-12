// client/src/components/portal/FeaturesBento.tsx

import React from 'react';
import { motion } from 'framer-motion';
import {
  Drama,
  User as UserIcon,
  Bot,
  BookOpen,
  ShieldCheck,
  Sparkles,
  Zap,
  Lock,
  ExternalLink,
} from 'lucide-react';
import { openMoXiangGe } from '../../constants/externalLinks';

interface FeaturesBentoProps {
  characterModeTitle?: string;
  characterModeDesc?: string;
  selfModeTitle?: string;
  selfModeDesc?: string;
}

export const FeaturesBento: React.FC<FeaturesBentoProps> = ({
  characterModeTitle = '角色说 · 沉浸语C对戏',
  characterModeDesc = '佩戴专属角色马甲进入群聊或 1v1 对戏，搭配动作神态描写、*动作* 高亮与好感度记忆，随时 @AI 共演推进剧情。',
  selfModeTitle = '本人说 · 真实社交沟通',
  selfModeDesc = '一键卸下剧本以真实身份与好友或 AI 伙伴日常畅聊，清晰标记发言身份，打破二次元演绎与真实交友的边界。',
}) => {
  return (
    <section id="gameplay" className="py-16 sm:py-20 px-4 relative scroll-mt-24">
      <div className="max-w-6xl mx-auto space-y-10 sm:space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 tracking-wide">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>双模式玩法 · 品牌核心体验</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight [text-wrap:balance]">
            入戏与真实同频的双轨互动宇宙
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm sm:text-base max-w-2xl mx-auto font-medium leading-relaxed">
            一套聊天界面同时承载「角色演绎」与「本人交流」，兼顾群聊 @AI 共演、音乐链接同享与独立创作联动。
          </p>
        </div>

        {/* Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: 双模式核心玩法 (Large Col 2) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4 }}
            className="md:col-span-2 bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 sm:p-8 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-all duration-200 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
                  <Drama className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                    OmniGe 招牌机制
                  </p>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                    双模式即时切换：角色入戏 vs 本人畅聊
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="p-4 rounded-2xl bg-sky-50/75 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900/60 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <Drama className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>{characterModeTitle}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {characterModeDesc}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <UserIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>{selfModeTitle}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selfModeDesc}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-5 mt-6 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="text-slate-700 dark:text-slate-200 font-semibold">*动作* / 【心理】高亮</span>
              <span aria-hidden="true">·</span>
              <span>重生成与续写描写</span>
              <span aria-hidden="true">·</span>
              <span>同人 / 原创双身份徽章</span>
            </div>
          </motion.div>

          {/* Card 2: @AI 群聊共演 (Col 1) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, delay: 0.06 }}
            className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 sm:p-8 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-all duration-200 flex flex-col justify-between"
          >
            <div className="space-y-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20">
                <Bot className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                AI 群聊与私聊记忆
              </p>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                @AI 共演剧场与个性设定
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                在房间中拉入自定义 AI 伙伴实时接戏，支持 BYOK 个人密钥、外貌台词风格定制，以及 1v1 长期云端对话记录。
              </p>
            </div>
            <div className="pt-5 mt-5 border-t border-slate-200/70 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              支持群聊一键点名 <span className="text-sky-600 dark:text-sky-400 font-semibold">@AI 角色名</span> 接续剧情
            </div>
          </motion.div>

          {/* Card 3: 墨香阁联动 (Col 1) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, delay: 0.12 }}
            className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 sm:p-8 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-all duration-200 flex flex-col justify-between"
          >
            <div className="space-y-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-md shadow-teal-500/20">
                <BookOpen className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                独立文学创作旗舰站
              </p>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                墨香阁联动与世界观共创
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                对戏沉淀的长篇剧情与设定可直接对接墨香阁独立站点，搭配即时群聊语音与音视频分享，让故事突破边框限制。
              </p>
            </div>
            <div className="pt-5 mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openMoXiangGe()}
                className="min-h-[40px] px-4 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-900 dark:border-slate-700 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>访问墨香阁独立站</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </motion.div>

          {/* Card 4: 隐私守护与全端体验 (Large Col 2) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, delay: 0.18 }}
            className="md:col-span-2 bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 sm:p-8 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-all duration-200 flex flex-col justify-between"
          >
            <div className="space-y-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-sky-500/20">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                隐私守护 · 媒体同享
              </p>
              <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                海盐玻璃纯净界面 · 一键防窥 · 音视频卡片直发
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed max-w-2xl">
                群聊与私聊内建统一分享工作台，支持实时检索 YouTube / Bilibili 歌曲或粘贴任意外链生成安全预览卡片；配合 AFK 一键隐身防窥罩，让每一段对戏专注无扰。
              </p>
            </div>

            <div className="pt-5 mt-6 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                <Lock className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span>AFK 隐私防窥 · 链接安全检测</span>
              </span>
              <span className="text-slate-400 dark:text-slate-500">Web · PWA · Android · Desktop</span>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
