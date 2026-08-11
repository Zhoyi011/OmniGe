// client/src/components/portal/TeamCredits.tsx

import React from 'react';
import { Globe, Heart, Users, Sparkles, Award, Code2 } from 'lucide-react';
import type { TeamMember } from '../../services/portalConfig';

interface TeamCreditsProps {
  team: TeamMember[];
}

export const TeamCredits: React.FC<TeamCreditsProps> = ({ team }) => {
  const communityContributors = [
    { name: '@二次元灵魂绘师', contribution: '角色高精立绘与视觉设计' },
    { name: '@墨香客', contribution: '互动小说前 50 章精品范本' },
    { name: '@代码与诗', contribution: 'PWA 离线缓存与内存优化策略' },
    { name: '@桃子大人', contribution: '万物阁二次元 AI 训练集校对' },
    { name: '@星河内测团', contribution: '跨端兼容性与 100+ Bug 协同排查' }
  ];

  return (
    <section id="team" className="py-20 px-4 relative">
      <div className="max-w-6xl mx-auto space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-200">
            <Users className="w-3.5 h-3.5" />
            <span>幕后缔造者 · 合作共创</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            合伙人团队与社区致谢榜
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm max-w-xl mx-auto font-medium">
            由热爱的力量驱动，每一位合伙人与贡献者共同构筑了万物阁的灵魂。
          </p>
        </div>

        {/* Partners Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {team.map((m) => (
            <div
              key={m.id}
              className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-6 shadow-xl shadow-sky-500/5 hover:border-sky-300 dark:hover:border-slate-700 transition-all duration-300 flex flex-col justify-between group"
            >
              <div className="space-y-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src={m.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=OmniGeMember'}
                    alt={m.name}
                    className="w-14 h-14 rounded-2xl object-cover border-2 border-sky-200/80 dark:border-slate-700 shadow-md group-hover:scale-105 transition-transform"
                  />
                  <div>
                    <h3 className="text-base font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                      {m.name}
                    </h3>
                    <span className="inline-block mt-0.5 px-2 py-0.5 bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[10px] font-bold rounded-md">
                      {m.roleTag}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-normal">
                  {m.bio}
                </p>
              </div>

              <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-400">
                <span>加入于 {m.joinDate || '2025'}</span>
                <div className="flex items-center gap-2">
                  {m.githubUrl && (
                    <a
                      href={m.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-sky-100 text-slate-600 dark:text-slate-300 hover:text-sky-600 rounded-lg transition"
                      title="GitHub Profile"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {m.socialUrl && (
                    <a
                      href={m.socialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-sky-100 text-slate-600 dark:text-slate-300 hover:text-sky-600 rounded-lg transition"
                      title="Social Link"
                    >
                      <Globe className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Special Thanks Wall */}
        <div className="p-7 bg-gradient-to-r from-sky-50/80 via-indigo-50/50 to-purple-50/80 dark:from-slate-900/90 dark:to-slate-800/90 backdrop-blur-2xl border border-sky-100 dark:border-slate-800 rounded-3xl space-y-4 shadow-lg">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-500" />
              <span>🏆 社群特别致谢榜 (Community Wall)</span>
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">感谢以下创作者与内测共建者</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {communityContributors.map((c, i) => (
              <div key={i} className="p-3 bg-white/80 dark:bg-slate-800/80 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-sky-700 dark:text-sky-300 truncate">{c.name}</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">{c.contribution}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
