// client/src/components/portal/FeaturesBento.tsx

import React from 'react';
import { motion } from 'framer-motion';
import { Cpu, Mail, BookOpen, ShieldCheck, Sparkles, Heart, Zap, Lock, ExternalLink } from 'lucide-react';
import { openMoXiangGe } from '../../constants/externalLinks';

export const FeaturesBento: React.FC = () => {
  return (
    <section id="features" className="py-20 px-4 relative">
      <div className="max-w-6xl mx-auto space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 text-xs font-bold border border-purple-200">
            <Sparkles className="w-3.5 h-3.5" />
            <span>核心价值 · 极致体验</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            全方位的 AI 陪伴与社交矩阵
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm max-w-xl mx-auto font-medium">
            告别冰冷的对话框，融入具有丰富记忆与情感温度的第二人生宇宙。
          </p>
        </div>

        {/* Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: 智能角色 (Large Col 2) */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="md:col-span-2 bg-gradient-to-br from-white/90 via-sky-50/60 to-indigo-50/50 dark:from-slate-900/90 dark:via-slate-800/80 dark:to-indigo-950/40 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-8 shadow-xl shadow-sky-500/5 relative overflow-hidden flex flex-col justify-between group"
          >
            <div className="absolute top-0 right-0 w-64 h-64 bg-sky-400/10 rounded-full blur-3xl pointer-events-none group-hover:bg-sky-400/20 transition-all duration-500" />
            <div className="space-y-4 relative z-10">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-sky-500/30">
                <Cpu className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-sky-600 dark:text-sky-400 tracking-wider uppercase">
                高灵性 LLM 引擎
              </span>
              <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                智能角色与深度情感陪伴
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed max-w-lg">
                支持个性化设定、动作心理描写与好感度动态成长。每一个 AI 角色拥有自主记忆库，会根据与你的点滴交流不断加深羁绊。
              </p>
            </div>

            {/* Visual Chip Showcase */}
            <div className="pt-6 mt-6 border-t border-sky-100 dark:border-slate-800 flex flex-wrap gap-2 relative z-10">
              {['傲娇九尾狐', '高冷仙尊', '电竞少女', '病娇学长', '霸道总裁', '赛博朋克黑客'].map((tag, idx) => (
                <span key={idx} className="px-3 py-1 bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl border border-sky-200/60 dark:border-slate-700 shadow-sm">
                  ✨ {tag}
                </span>
              ))}
            </div>
          </motion.div>

          {/* Card 2: 信封邮箱 (Col 1) */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="bg-gradient-to-br from-white/90 via-purple-50/60 to-pink-50/50 dark:from-slate-900/90 dark:via-purple-950/30 dark:to-slate-800 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-8 shadow-xl shadow-purple-500/5 relative overflow-hidden flex flex-col justify-between group"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 text-white flex items-center justify-center shadow-lg shadow-purple-500/30">
                <Mail className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-purple-600 dark:text-purple-400 tracking-wider uppercase">
                跨时空信笺
              </span>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                信封邮箱与角色来信
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                即使离线，角色也会在特定节日或好感度突破时为你寄送专属信件，附带纪念徽章与心动日记。
              </p>
            </div>
            <div className="pt-6 mt-4">
              <div className="p-3 bg-white/80 dark:bg-slate-800/80 rounded-2xl border border-purple-200/60 dark:border-slate-700 text-xs text-purple-800 dark:text-purple-300 flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                <span>“这是千寻为你寄来的初雪信件…”</span>
              </div>
            </div>
          </motion.div>

          {/* Card 3: 墨香阁与星海语音房 (Col 1) */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="bg-gradient-to-br from-white/90 via-emerald-50/60 to-teal-50/50 dark:from-slate-900/90 dark:via-emerald-950/30 dark:to-slate-800 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-8 shadow-xl shadow-emerald-500/5 relative overflow-hidden flex flex-col justify-between group"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-400 to-emerald-600 text-white flex items-center justify-center shadow-lg shadow-teal-500/30">
                <BookOpen className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-teal-600 dark:text-teal-400 tracking-wider uppercase">
                独立创作旗舰 · 语音大厅
              </span>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                墨香阁独立站与星海语音房
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                墨香阁已独立升级为专属文学创作旗舰站，搭配万物阁星海语音大厅与沉浸式语C舞台，双站联动一触即达。
              </p>
            </div>
            <div className="pt-6 mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openMoXiangGe()}
                className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm shadow-emerald-500/20 transition cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>访问墨香阁独立站</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>

          {/* Card 4: 轻量化现代架构与隐私保护 (Large Col 2) */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="md:col-span-2 bg-gradient-to-br from-white/90 via-slate-50/60 to-blue-50/50 dark:from-slate-900/90 dark:via-slate-800 dark:to-blue-950/40 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-8 shadow-xl shadow-blue-500/5 relative overflow-hidden flex flex-col justify-between group"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 tracking-wider uppercase">
                架构与隐私保护
              </span>
              <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                纯净前端美学 & 端到端隐私守护
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed max-w-lg">
                采用极致轻量的纯现代 Web 前端设计语言与状态保护机制，配合一键防窥 AFK 隐私模式，确保每一段创作与对话安全无忧。
              </p>
            </div>

            <div className="pt-6 mt-6 border-t border-slate-200/60 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300">
                <Lock className="w-3.5 h-3.5 text-sky-500" />
                <span>AFK 隐私防窥 · 守护第二人生隐私</span>
              </span>
              <span className="font-mono">Modern Pure Web Architecture</span>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
