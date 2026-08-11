// client/src/components/portal/Timeline.tsx

import React from 'react';
import { motion } from 'framer-motion';
import { Flag, Sparkles, CheckCircle2, Clock } from 'lucide-react';
import type { MilestoneItem } from '../../services/portalConfig';

interface TimelineProps {
  timeline: MilestoneItem[];
}

export const Timeline: React.FC<TimelineProps> = ({ timeline }) => {
  return (
    <section id="timeline" className="py-20 px-4 relative bg-gradient-to-b from-transparent via-purple-50/50 dark:via-slate-900/50 to-transparent">
      <div className="max-w-4xl mx-auto space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 text-xs font-bold border border-pink-200">
            <Clock className="w-3.5 h-3.5" />
            <span>心路历程 · 里程碑</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            万物阁创作经历与进化时间轴
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm max-w-xl mx-auto font-medium">
            记录从最初一行代码的萌芽，到如今沉浸式多功能 Portal 的全景进化轨迹。
          </p>
        </div>

        {/* Timeline Tree */}
        <div className="relative border-l-2 border-sky-200 dark:border-slate-800 ml-4 sm:ml-32 space-y-10 pl-6 sm:pl-8">
          {timeline.map((item, index) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, x: -20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, delay: index * 0.1 }}
              className="relative group"
            >
              {/* Dot Icon */}
              <div className={`absolute -left-[31px] sm:-left-[39px] top-1.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ring-4 ring-white dark:ring-slate-950 ${
                item.highlight
                  ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-lg shadow-sky-500/40 animate-pulse'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}>
                {item.highlight ? <Sparkles className="w-3.5 h-3.5 text-amber-300" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              </div>

              {/* Date Label on Large Screen (Left Side) */}
              <div className="hidden sm:block absolute -left-36 top-1.5 w-28 text-right text-xs font-bold text-slate-400 dark:text-slate-500 font-mono">
                {item.date}
              </div>

              {/* Content Card */}
              <div className={`p-6 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border rounded-3xl shadow-xl transition-all ${
                item.highlight
                  ? 'border-sky-300 dark:border-sky-800 shadow-sky-500/10'
                  : 'border-white/90 dark:border-slate-800 shadow-sky-500/5'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-mono">
                      {item.version}
                    </span>
                    <span className="sm:hidden text-xs font-mono text-slate-400">
                      {item.date}
                    </span>
                    {item.badge && (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        item.highlight
                          ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}>
                        {item.badge}
                      </span>
                    )}
                  </div>
                </div>

                <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-1">
                  {item.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.description}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};
