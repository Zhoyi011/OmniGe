// client/src/components/common/ListSkeletonBlocks.tsx
// 与各列表页真实排版尺寸一一对应的可复用骨架屏区块（供 RouteSkeleton 与页内 loading 态共用）

import React from 'react';
import { getSkeletonItemCount } from '../../utils/skeletonLayout';

export interface BoneProps {
  className?: string;
  tone?: 'adaptive' | 'dark';
  wave?: 0 | 1 | 2 | 3;
}

export const SkeletonBone: React.FC<BoneProps> = ({
  className = '',
  tone = 'adaptive',
  wave = 0,
}) => {
  const baseClass =
    tone === 'dark' ? 'route-skeleton-block-dark' : 'route-skeleton-block';
  const waveClass = wave > 0 ? `route-skeleton-wave-${wave}` : '';
  return <div aria-hidden="true" className={`${baseClass} ${waveClass} ${className}`} />;
};

function getWave(idx: number): 0 | 1 | 2 | 3 {
  const mod = idx % 4;
  return mod === 1 ? 1 : mod === 2 ? 2 : mod === 3 ? 3 : 0;
}

/** 万物阁动态卡片列表骨架（与 FeedPostCard 结构和间距对齐） */
export const FeedListSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('feed'),
}) => (
  <div className="space-y-0 sm:space-y-4" aria-hidden="true">
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      const showMedia = idx === 0;
      const showGrid = idx === 2;
      return (
        <div
          key={idx}
          className="bg-white dark:bg-slate-900 border-b sm:border border-slate-200/80 dark:border-slate-800 sm:rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center gap-3">
            <SkeletonBone wave={wave} className="w-10 h-10 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-1.5">
              <SkeletonBone wave={wave} className="h-3.5 w-28 rounded-md" />
              <SkeletonBone wave={wave} className="h-2.5 w-20 rounded-md" />
            </div>
            <SkeletonBone wave={wave} className="w-8 h-8 rounded-xl shrink-0" />
          </div>

          <div className="space-y-2">
            <SkeletonBone wave={wave} className="h-3.5 w-full rounded-md" />
            <SkeletonBone
              wave={wave}
              className={`h-3.5 rounded-md ${idx % 2 === 0 ? 'w-11/12' : 'w-3/4'}`}
            />
          </div>

          {showMedia && (
            <SkeletonBone wave={wave} className="h-52 sm:h-64 w-full rounded-2xl" />
          )}

          {showGrid && (
            <div className="grid grid-cols-3 gap-2">
              <SkeletonBone wave={wave} className="aspect-square rounded-xl" />
              <SkeletonBone wave={wave} className="aspect-square rounded-xl" />
              <SkeletonBone wave={wave} className="aspect-square rounded-xl" />
            </div>
          )}

          <div className="flex items-center gap-6 pt-1 border-t border-slate-100 dark:border-slate-800/80">
            <SkeletonBone wave={wave} className="h-7 w-14 rounded-lg" />
            <SkeletonBone wave={wave} className="h-7 w-14 rounded-lg" />
          </div>
        </div>
      );
    })}
  </div>
);

/** 角色管理网格骨架（与 PersonaManager 顶栏彩条卡片对齐） */
export const PersonaGridSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('persona-list'),
}) => (
  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-hidden="true">
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      return (
        <div
          key={idx}
          className="bg-white/95 dark:bg-slate-900/90 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-sm overflow-hidden"
        >
          <SkeletonBone wave={wave} className="h-2 w-full rounded-none" />
          <div className="p-5 space-y-4">
            <div className="flex items-center gap-3">
              <SkeletonBone wave={wave} className="w-12 h-12 rounded-full shrink-0" />
              <div className="flex-1 space-y-2">
                <SkeletonBone wave={wave} className="h-4 w-28 rounded-md" />
                <SkeletonBone wave={wave} className="h-4 w-16 rounded-full" />
              </div>
            </div>
            <div className="space-y-2">
              <SkeletonBone wave={wave} className="h-3.5 w-full rounded-md" />
              <SkeletonBone wave={wave} className="h-3.5 w-4/5 rounded-md" />
            </div>
            <div className="flex gap-2">
              <SkeletonBone wave={wave} className="h-5 w-14 rounded-full" />
              <SkeletonBone wave={wave} className="h-5 w-16 rounded-full" />
            </div>
            <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <SkeletonBone wave={wave} className="h-3 w-24 rounded-md" />
              <SkeletonBone wave={wave} className="h-3 w-16 rounded-md" />
            </div>
          </div>
        </div>
      );
    })}
  </div>
);

/** 语音房 / 乐音阁大厅网格骨架（与 VoiceRooms & MusicPavilionRooms 卡片尺寸 1:1 对齐） */
export const MediaRoomsGridSkeleton: React.FC<{
  count?: number;
  accent?: 'sky' | 'indigo';
}> = ({ count = getSkeletonItemCount('voice-rooms'), accent = 'sky' }) => {
  const borderClass =
    accent === 'indigo'
      ? 'border-slate-200/80 dark:border-slate-800'
      : 'border-sky-100 dark:border-slate-800';

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => {
        const wave = getWave(idx);
        return (
          <div
            key={idx}
            className={`rounded-2xl bg-white/95 dark:bg-slate-900/90 border ${borderClass} p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-sm`}
          >
            <div className="flex items-center justify-between gap-2">
              <SkeletonBone wave={wave} className="h-3.5 w-24 rounded-md" />
              <SkeletonBone wave={wave} className="h-3.5 w-14 rounded-md" />
            </div>

            <div className="space-y-2">
              <SkeletonBone wave={wave} className="h-5 w-3/5 rounded-md" />
              <div className="space-y-1.5 min-h-[2.5rem]">
                <SkeletonBone wave={wave} className="h-3.5 w-full rounded-md" />
                <SkeletonBone wave={wave} className="h-3.5 w-2/3 rounded-md" />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
              <div className="flex items-center gap-2">
                <SkeletonBone wave={wave} className="w-9 h-9 rounded-full shrink-0" />
                <div className="space-y-1.5">
                  <SkeletonBone wave={wave} className="h-2.5 w-8 rounded" />
                  <SkeletonBone wave={wave} className="h-3 w-20 rounded-md" />
                </div>
              </div>
              <SkeletonBone wave={wave} className="h-4 w-16 rounded-md" />
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** 奇妙商城商品网格骨架（深色主题，匹配 Shop.tsx h-44 预览区 + h-[150px] 信息区） */
export const ShopGridSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('shop'),
}) => (
  <div
    className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"
    aria-hidden="true"
  >
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      return (
        <div
          key={idx}
          className="bg-slate-900 rounded-3xl overflow-hidden border border-slate-800"
        >
          <div className="relative p-6 h-44 bg-slate-950/60 flex items-center justify-center">
            <SkeletonBone tone="dark" wave={wave} className="absolute top-3 left-3 h-4 w-12 rounded-full" />
            <SkeletonBone tone="dark" wave={wave} className="w-24 h-24 rounded-2xl" />
          </div>
          <div className="p-4 h-[150px] flex flex-col justify-between">
            <div className="space-y-2">
              <SkeletonBone tone="dark" wave={wave} className="h-4 w-3/4 rounded-md" />
              <SkeletonBone tone="dark" wave={wave} className="h-3 w-full rounded-md" />
              <SkeletonBone tone="dark" wave={wave} className="h-3 w-2/3 rounded-md" />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
              <SkeletonBone tone="dark" wave={wave} className="h-4 w-16 rounded-md" />
              <SkeletonBone tone="dark" wave={wave} className="h-8 w-20 rounded-xl" />
            </div>
          </div>
        </div>
      );
    })}
  </div>
);

/** 背包物品网格骨架（清新海盐浅色/深色玻璃态，匹配 Inventory.tsx 响应式 1/2/3/4 列卡片） */
export const InventoryGridSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('inventory'),
}) => (
  <div
    className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4"
    aria-hidden="true"
  >
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      return (
        <div
          key={idx}
          className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl rounded-2xl sm:rounded-3xl border border-slate-200/70 dark:border-slate-700/70 shadow-sm overflow-hidden flex flex-col"
        >
          <div className="p-3 sm:p-4 h-36 sm:h-40 flex flex-col justify-between bg-sky-50/50 dark:bg-slate-800/40 border-b border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center justify-between gap-2">
              <SkeletonBone wave={wave} className="h-5 w-16 rounded-full" />
              <SkeletonBone wave={wave} className="h-5 w-9 rounded-full" />
            </div>
            <div className="flex-1 flex items-center justify-center">
              <SkeletonBone wave={wave} className="w-16 h-16 sm:w-20 sm:h-20 rounded-full" />
            </div>
          </div>
          <div className="p-3.5 sm:p-4 flex flex-col gap-2.5 flex-1">
            <div className="flex items-center justify-between gap-2">
              <SkeletonBone wave={wave} className="h-4 w-11 rounded-md" />
              <SkeletonBone wave={wave} className="h-4 w-14 rounded-md" />
            </div>
            <SkeletonBone wave={wave} className="h-4 w-3/4 rounded-md" />
            <div className="space-y-1.5 min-h-[2.25rem]">
              <SkeletonBone wave={wave} className="h-3 w-full rounded-md" />
              <SkeletonBone wave={wave} className="h-3 w-2/3 rounded-md" />
            </div>
            <SkeletonBone wave={wave} className="h-10 sm:h-9 w-full rounded-xl mt-auto" />
          </div>
        </div>
      );
    })}
  </div>
);

/** 表情包网格骨架（与 EmojiManager 4~12 列正方形矩阵对齐） */
export const EmojiGridSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('emojis'),
}) => (
  <div
    className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2 sm:gap-3"
    aria-hidden="true"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="bg-white dark:bg-slate-800/90 rounded-xl p-2 border border-slate-200/60 dark:border-slate-700/60"
      >
        <SkeletonBone wave={getWave(idx)} className="aspect-square w-full rounded-lg" />
      </div>
    ))}
  </div>
);

/** 搜索结果列表骨架（与 SearchPage 结果卡对齐） */
export const SearchListSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('search'),
}) => (
  <div className="space-y-3" aria-hidden="true">
    <SkeletonBone className="h-3 w-24 rounded-md ml-1" />
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      return (
        <div
          key={idx}
          className="bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-3"
        >
          <SkeletonBone wave={wave} className="w-12 h-12 rounded-2xl shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <SkeletonBone wave={wave} className="h-4 w-36 max-w-[60%] rounded-md" />
            <SkeletonBone wave={wave} className="h-3 w-4/5 rounded-md" />
          </div>
          <SkeletonBone wave={wave} className="h-8 w-16 rounded-xl shrink-0" />
        </div>
      );
    })}
  </div>
);

/** 群成员列表骨架（与 RoomMembers 行高对齐） */
export const MembersListSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('members-list'),
}) => (
  <div className="space-y-2.5" aria-hidden="true">
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      return (
        <div
          key={idx}
          className="bg-white/95 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 rounded-2xl p-3.5 flex items-center gap-3"
        >
          <SkeletonBone wave={wave} className="w-11 h-11 rounded-full shrink-0" />
          <div className="flex-1 min-w-0 space-y-1.5">
            <SkeletonBone wave={wave} className="h-4 w-28 rounded-md" />
            <SkeletonBone wave={wave} className="h-3 w-40 max-w-[75%] rounded-md" />
          </div>
          <SkeletonBone wave={wave} className="h-7 w-14 rounded-lg shrink-0" />
        </div>
      );
    })}
  </div>
);

/** 待审核入群申请骨架（与 PendingRequests 顶部横幅 + 卡片对齐） */
export const PendingListSkeleton: React.FC<{ count?: number }> = ({
  count = getSkeletonItemCount('pending-list'),
}) => (
  <div className="space-y-4" aria-hidden="true">
    <SkeletonBone className="h-11 w-full rounded-xl" />
    {Array.from({ length: count }).map((_, idx) => {
      const wave = getWave(idx);
      return (
        <div
          key={idx}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden"
        >
          <SkeletonBone wave={wave} className="h-1 w-full rounded-none" />
          <div className="p-4 flex items-center gap-3">
            <SkeletonBone wave={wave} className="w-12 h-12 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <SkeletonBone wave={wave} className="h-4 w-28 rounded-md" />
              <SkeletonBone wave={wave} className="h-3 w-4/5 rounded-md" />
            </div>
            <div className="flex gap-2 shrink-0">
              <SkeletonBone wave={wave} className="h-9 w-14 rounded-xl" />
              <SkeletonBone wave={wave} className="h-9 w-14 rounded-xl" />
            </div>
          </div>
        </div>
      );
    })}
  </div>
);
