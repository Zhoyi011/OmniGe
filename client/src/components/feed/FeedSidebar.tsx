// client/src/components/feed/FeedSidebar.tsx
// 桌面端万物阁动态右侧边栏：热门标签聚合 + 快捷角色切换

import React from 'react';
import { Hash, TrendingUp, Check, Loader2 } from 'lucide-react';
import AvatarFrame from '../common/AvatarFrame';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import type { CachedPopularTag } from './feedSnapshot';
import type { Persona } from '../../services/api';

interface FeedSidebarProps {
  popularTags: CachedPopularTag[];
  selectedTag: string | null;
  onSelectTag: (tag: string) => void;
  personas: Persona[];
  currentPersonaId?: string;
  switchingId: string | null;
  onSwitchPersona: (persona: Persona) => void;
}

export const FeedSidebar: React.FC<FeedSidebarProps> = ({
  popularTags,
  selectedTag,
  onSelectTag,
  personas,
  currentPersonaId,
  switchingId,
  onSwitchPersona,
}) => {
  return (
    <aside className="hidden lg:block w-80 shrink-0 space-y-4 sticky top-20 self-start">
      {/* 快捷化身切换 */}
      {personas.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4">
          <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3">
            当前出场角色
          </h2>
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {personas.map((p) => {
              const active = p._id === currentPersonaId;
              const switching = switchingId === p._id;
              return (
                <button
                  key={p._id}
                  type="button"
                  onClick={() => onSwitchPersona(p)}
                  disabled={switching}
                  className={`w-full min-h-[48px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left transition ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div className="shrink-0">
                    <AvatarFrame
                      avatarUrl={p.avatar || DEFAULT_AVATAR_URL}
                      frameName={p.avatarFrame || null}
                      size="sm"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{p.displayName || p.name}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {active ? '当前使用中' : '点击切换化身'}
                    </p>
                  </div>
                  {switching ? (
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500 shrink-0" />
                  ) : active ? (
                    <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 热门标签 */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4">
        <div className="flex items-center gap-1.5 mb-3">
          <TrendingUp className="w-4 h-4 text-indigo-500" />
          <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            热门话题
          </h2>
        </div>
        {popularTags.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">暂无热门标签</p>
        ) : (
          <div className="space-y-1">
            {popularTags.map((tag) => {
              const active = selectedTag === tag.name;
              return (
                <button
                  key={tag.name}
                  type="button"
                  onClick={() => onSelectTag(tag.name)}
                  className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between text-sm transition ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Hash className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{tag.name}</span>
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">{tag.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
};

export default FeedSidebar;
