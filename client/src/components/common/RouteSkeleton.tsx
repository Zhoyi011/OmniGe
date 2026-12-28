// client/src/components/common/RouteSkeleton.tsx
import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { getRouteSkeletonVariant, type RouteSkeletonVariant } from '../../utils/routeLoading';
import {
  resolveRouteSkeletonLayout,
  getSkeletonTimingSpec,
  SKELETON_EASE,
  type RouteSkeletonLayout,
} from '../../utils/skeletonLayout';
import { SuspenseProgressBeacon } from './RouteProgressBar';
import {
  SkeletonBone,
  FeedListSkeleton,
  PersonaGridSkeleton,
  MediaRoomsGridSkeleton,
  ShopGridSkeleton,
  InventoryGridSkeleton,
  EmojiGridSkeleton,
  SearchListSkeleton,
  MembersListSkeleton,
  PendingListSkeleton,
} from './ListSkeletonBlocks';

interface RouteSkeletonProps {
  pathname?: string;
  variant?: RouteSkeletonVariant;
  withBeacon?: boolean;
  /** 首屏初始化或鉴权守卫无底层页面时设为 true，切页默认延迟 110ms 防闪烁 */
  immediate?: boolean;
  label?: string;
}

/**
 * 聊天工作区壳层骨架（仅 /chat、/chat/:id、/private-chat/:id 具有桌面左侧 w-60 导航栏）
 */
const ChatAppShellSkeleton: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-[100dvh] w-full flex overflow-hidden bg-gradient-to-br from-slate-50 via-sky-50/50 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
    {/* 桌面端左侧导航骨架 */}
    <aside className="hidden lg:flex w-60 shrink-0 h-full flex-col bg-white/85 dark:bg-slate-900/90 border-r border-sky-100/80 dark:border-slate-800 px-3 py-3.5 gap-4">
      <div className="flex items-center gap-2.5 px-1.5 h-8">
        <SkeletonBone className="w-8 h-8 rounded-xl shrink-0" />
        <div className="flex-1 space-y-1.5">
          <SkeletonBone className="h-4 w-20 rounded-md" />
          <SkeletonBone className="h-2.5 w-28 rounded-md" />
        </div>
      </div>

      <div className="flex-1 flex flex-col gap-2 pt-2">
        {['w-28', 'w-24', 'w-20', 'w-24', 'w-16', 'w-20'].map((widthClass, idx) => (
          <div key={idx} className="flex items-center gap-3 px-2.5 py-2 rounded-xl">
            <SkeletonBone className="w-5 h-5 rounded-md shrink-0" />
            <SkeletonBone className={`h-3.5 rounded-md ${widthClass}`} />
          </div>
        ))}
      </div>

      <div className="pt-3 border-t border-sky-100/80 dark:border-slate-800 space-y-2.5">
        <div className="flex gap-2">
          <SkeletonBone className="h-9 flex-1 rounded-xl" />
          <SkeletonBone className="h-9 flex-1 rounded-xl" />
        </div>
        <div className="flex items-center gap-2.5 p-2 rounded-xl bg-sky-50/60 dark:bg-slate-800/50">
          <SkeletonBone className="w-9 h-9 rounded-full shrink-0" />
          <div className="flex-1 space-y-1.5">
            <SkeletonBone className="h-3 w-24 rounded" />
            <SkeletonBone className="h-1.5 w-full rounded-full" />
          </div>
        </div>
      </div>
    </aside>

    <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      <header className="shrink-0 bg-white/85 dark:bg-slate-900/85 border-b border-sky-100/80 dark:border-slate-800 flex items-center justify-between gap-3 px-4 h-12 lg:h-11">
        <div className="flex items-center gap-2.5 min-w-0">
          <SkeletonBone className="w-7 h-7 rounded-xl shrink-0" />
          <SkeletonBone className="h-4 w-28 sm:w-36 rounded-md" />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <SkeletonBone className="hidden sm:block w-16 h-7 rounded-xl" />
          <SkeletonBone className="w-8 h-7 rounded-xl" />
          <SkeletonBone className="w-8 h-7 rounded-xl" />
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</main>

      <nav className="lg:hidden shrink-0 h-14 bg-white/85 dark:bg-slate-900/85 border-t border-sky-100/80 dark:border-slate-800 flex items-center justify-around px-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <SkeletonBone className="w-5 h-5 rounded-md" />
            <SkeletonBone className="w-8 h-2.5 rounded" />
          </div>
        ))}
      </nav>
    </div>
  </div>
);

/**
 * 独立全宽顶栏页面骨架（与 Feed / Persona / VoiceRooms / MusicPavilion / Home / Search 等真实布局 1:1 对应，无左侧伪侧边栏）
 */
const StandaloneHeaderSkeleton: React.FC<{
  bgClass?: string;
  headerClass?: string;
  maxWidthClass?: string;
  headerHeightClass?: string;
  rightSlot?: React.ReactNode;
  subHeader?: React.ReactNode;
  tone?: 'adaptive' | 'dark';
  children: React.ReactNode;
}> = ({
  bgClass = 'bg-slate-50 dark:bg-slate-950',
  headerClass = 'bg-white/85 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800',
  maxWidthClass = 'max-w-6xl',
  headerHeightClass = 'h-14 sm:h-16',
  rightSlot,
  subHeader,
  tone = 'adaptive',
  children,
}) => (
  <div className={`min-h-[100dvh] w-full flex flex-col overflow-x-hidden ${bgClass}`}>
    <header className={`sticky top-0 z-20 backdrop-blur-md ${headerClass}`}>
      <div className={`${maxWidthClass} mx-auto px-3 sm:px-6 ${headerHeightClass} flex items-center justify-between gap-3`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <SkeletonBone tone={tone} className="w-9 h-9 rounded-xl shrink-0" />
          <div className="space-y-1.5 min-w-0">
            <SkeletonBone tone={tone} className="h-4 w-28 sm:w-36 rounded-md" />
            <SkeletonBone tone={tone} className="hidden sm:block h-2.5 w-44 rounded-md" />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {rightSlot ?? (
            <>
              <SkeletonBone tone={tone} className="w-10 h-10 rounded-xl" />
              <SkeletonBone tone={tone} className="w-24 h-10 rounded-xl" />
            </>
          )}
        </div>
      </div>
      {subHeader}
    </header>
    <main className="flex-1 w-full">{children}</main>
  </div>
);

const ChatSkeleton: React.FC = () => (
  <ChatAppShellSkeleton>
    <div className="flex-1 min-h-0 flex overflow-hidden">
      <div className="w-full md:w-72 lg:w-80 shrink-0 border-r border-sky-100/80 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 p-3 flex flex-col gap-3">
        <SkeletonBone className="h-9 w-full rounded-xl" />
        <div className="flex gap-2">
          <SkeletonBone className="h-7 w-14 rounded-lg" />
          <SkeletonBone className="h-7 w-14 rounded-lg" />
          <SkeletonBone className="h-7 w-14 rounded-lg" />
        </div>
        <div className="space-y-2.5 pt-1 overflow-hidden">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <div key={idx} className="flex items-center gap-3 p-2 rounded-2xl">
              <SkeletonBone wave={(idx % 4) as 0 | 1 | 2 | 3} className="w-11 h-11 rounded-full shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex justify-between gap-2">
                  <SkeletonBone className="h-3.5 w-24 rounded-md" />
                  <SkeletonBone className="h-3 w-10 rounded-md" />
                </div>
                <SkeletonBone className={`h-3 rounded-md ${idx % 2 === 0 ? 'w-4/5' : 'w-3/5'}`} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="hidden md:flex flex-1 min-w-0 flex-col bg-slate-50/40 dark:bg-slate-950/40">
        <div className="h-14 px-5 border-b border-sky-100/70 dark:border-slate-800/80 flex items-center justify-between bg-white/60 dark:bg-slate-900/40">
          <div className="flex items-center gap-3">
            <SkeletonBone className="w-9 h-9 rounded-full" />
            <div className="space-y-1.5">
              <SkeletonBone className="h-3.5 w-32 rounded-md" />
              <SkeletonBone className="h-2.5 w-20 rounded-md" />
            </div>
          </div>
          <div className="flex gap-2">
            <SkeletonBone className="w-8 h-8 rounded-xl" />
            <SkeletonBone className="w-8 h-8 rounded-xl" />
          </div>
        </div>

        <div className="flex-1 p-5 space-y-5 overflow-hidden">
          <div className="flex items-start gap-3">
            <SkeletonBone className="w-9 h-9 rounded-full shrink-0" />
            <div className="space-y-2 max-w-[60%] w-full">
              <SkeletonBone className="h-3 w-20 rounded" />
              <SkeletonBone className="h-12 w-72 rounded-2xl rounded-tl-md" />
            </div>
          </div>
          <div className="flex items-start justify-end gap-3">
            <SkeletonBone className="h-10 w-56 rounded-2xl rounded-tr-md" />
            <SkeletonBone className="w-9 h-9 rounded-full shrink-0" />
          </div>
          <div className="flex items-start gap-3">
            <SkeletonBone className="w-9 h-9 rounded-full shrink-0" />
            <div className="space-y-2 max-w-[65%] w-full">
              <SkeletonBone className="h-3 w-24 rounded" />
              <SkeletonBone className="h-16 w-80 max-w-full rounded-2xl rounded-tl-md" />
            </div>
          </div>
          <div className="flex items-start justify-end gap-3">
            <SkeletonBone className="h-12 w-64 rounded-2xl rounded-tr-md" />
            <SkeletonBone className="w-9 h-9 rounded-full shrink-0" />
          </div>
        </div>

        <div className="p-4 border-t border-sky-100/70 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50">
          <SkeletonBone className="h-12 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  </ChatAppShellSkeleton>
);

const FeedPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    maxWidthClass="max-w-6xl"
    headerHeightClass="h-14"
    rightSlot={
      <>
        <SkeletonBone className="w-10 h-10 rounded-xl" />
        <SkeletonBone className="w-20 h-10 rounded-xl" />
      </>
    }
    subHeader={
      <div className="max-w-6xl mx-auto px-3 sm:px-6 h-11 flex items-center gap-4 border-t border-slate-100/80 dark:border-slate-800/60">
        <SkeletonBone className="h-4 w-20 rounded-md" />
        <SkeletonBone className="h-4 w-14 rounded-md" />
        <SkeletonBone className="h-4 w-20 rounded-md" />
      </div>
    }
  >
    <div className="max-w-6xl mx-auto sm:px-6 pt-3 sm:pt-6 flex items-start gap-6 pb-12">
      <div className="flex-1 min-w-0">
        <FeedListSkeleton />
      </div>
      <aside className="hidden lg:block w-80 shrink-0 space-y-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <SkeletonBone className="h-3 w-24 rounded-md" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 p-2">
              <SkeletonBone wave={(i % 4) as 0 | 1 | 2 | 3} className="w-9 h-9 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <SkeletonBone className="h-3.5 w-24 rounded-md" />
                <SkeletonBone className="h-2.5 w-16 rounded-md" />
              </div>
            </div>
          ))}
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
          <SkeletonBone className="h-3 w-20 rounded-md" />
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBone key={i} wave={(i % 4) as 0 | 1 | 2 | 3} className="h-9 w-full rounded-xl" />
          ))}
        </div>
      </aside>
    </div>
  </StandaloneHeaderSkeleton>
);

const HomePageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-sky-50 via-white to-cyan-50/70 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
    headerClass="bg-white/80 dark:bg-slate-900/80 border-b border-sky-100/90 dark:border-slate-800"
    headerHeightClass="h-16"
    rightSlot={
      <>
        <SkeletonBone className="w-11 sm:w-20 h-11 rounded-xl" />
        <SkeletonBone className="w-11 h-11 rounded-xl" />
      </>
    }
  >
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-5 sm:py-6">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 rounded-3xl bg-white/85 dark:bg-slate-900/80 border border-sky-100/90 dark:border-slate-800 p-5 sm:p-6 space-y-5">
          <div className="flex justify-between">
            <SkeletonBone className="h-3.5 w-16 rounded-md" />
            <SkeletonBone className="h-3.5 w-14 rounded-md" />
          </div>
          <div className="flex items-center gap-4">
            <SkeletonBone className="w-16 h-16 rounded-full shrink-0" />
            <div className="flex-1 space-y-2">
              <SkeletonBone className="h-5 w-28 rounded-md" />
              <SkeletonBone className="h-3 w-full rounded-md" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-sky-100/90 dark:border-slate-800">
            <SkeletonBone className="h-12 rounded-xl" />
            <SkeletonBone className="h-12 rounded-xl" />
          </div>
          <SkeletonBone className="h-11 w-full rounded-2xl" />
        </div>

        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-3xl bg-white/85 dark:bg-slate-900/80 border border-sky-100/90 dark:border-slate-800 p-5 space-y-4">
            <SkeletonBone className="h-4 w-28 rounded-md" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <SkeletonBone key={i} wave={(i % 4) as 0 | 1 | 2 | 3} className="h-20 rounded-2xl" />
              ))}
            </div>
          </div>
          <div className="rounded-3xl bg-white/85 dark:bg-slate-900/80 border border-sky-100/90 dark:border-slate-800 p-5 space-y-3">
            <SkeletonBone className="h-4 w-24 rounded-md" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SkeletonBone className="h-20 rounded-2xl" />
              <SkeletonBone className="h-20 rounded-2xl" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </StandaloneHeaderSkeleton>
);

const PersonaListPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-gray-50 to-gray-100 dark:from-slate-950 dark:to-slate-900"
    headerClass="bg-white/80 dark:bg-slate-900/80 border-b border-gray-100 dark:border-slate-800"
    maxWidthClass="max-w-full"
    headerHeightClass="h-16"
    subHeader={
      <div className="px-3 sm:px-6 pb-3 flex gap-2">
        <SkeletonBone className="h-10 w-28 rounded-xl" />
        <SkeletonBone className="h-10 w-24 rounded-xl" />
      </div>
    }
  >
    <div className="p-3 sm:p-6">
      <PersonaGridSkeleton />
    </div>
  </StandaloneHeaderSkeleton>
);

const PersonaFormPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    maxWidthClass="max-w-2xl"
    headerHeightClass="h-14"
    rightSlot={<SkeletonBone className="w-16 h-9 rounded-xl" />}
  >
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">
      <div className="rounded-3xl bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-center gap-4">
          <SkeletonBone className="w-20 h-20 rounded-full shrink-0" />
          <div className="space-y-2 flex-1">
            <SkeletonBone className="h-4 w-28 rounded-md" />
            <SkeletonBone className="h-9 w-32 rounded-xl" />
          </div>
        </div>
        <SkeletonBone className="h-11 w-full rounded-xl" />
        <SkeletonBone className="h-28 w-full rounded-xl" />
        <SkeletonBone className="h-11 w-full rounded-xl" />
        <SkeletonBone className="h-12 w-full rounded-2xl" />
      </div>
    </div>
  </StandaloneHeaderSkeleton>
);

const PersonaDetailPageSkeleton: React.FC = () => (
  <div className="min-h-[100dvh] w-full bg-slate-50 dark:bg-slate-950">
    <div className="h-44 sm:h-52 w-full relative overflow-hidden">
      <SkeletonBone className="w-full h-full rounded-none" />
    </div>
    <div className="max-w-4xl mx-auto px-4 -mt-12 relative space-y-5 pb-12">
      <div className="rounded-3xl bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex items-end justify-between gap-4">
          <SkeletonBone className="w-24 h-24 rounded-full ring-4 ring-white dark:ring-slate-900 shrink-0" />
          <SkeletonBone className="h-10 w-28 rounded-xl" />
        </div>
        <SkeletonBone className="h-6 w-40 rounded-md" />
        <SkeletonBone className="h-3.5 w-full rounded-md" />
        <SkeletonBone className="h-3.5 w-4/5 rounded-md" />
      </div>
      <div className="rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
        <SkeletonBone className="h-4 w-28 rounded-md" />
        <SkeletonBone className="h-12 w-full rounded-xl" />
        <SkeletonBone className="h-12 w-full rounded-xl" />
      </div>
    </div>
  </div>
);

const ShopPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-slate-950"
    headerClass="bg-slate-900/90 border-b border-slate-800"
    maxWidthClass="max-w-6xl"
    headerHeightClass="h-16"
    tone="dark"
    rightSlot={<SkeletonBone tone="dark" className="w-20 h-9 rounded-xl" />}
    subHeader={
      <div className="max-w-6xl mx-auto px-4 py-2 border-t border-slate-800/60 flex gap-2 overflow-hidden">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBone key={i} tone="dark" className="h-8 w-20 rounded-full shrink-0" />
        ))}
      </div>
    }
  >
    <div className="max-w-6xl mx-auto px-4 py-6">
      <ShopGridSkeleton />
    </div>
  </StandaloneHeaderSkeleton>
);

const InventoryPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-sky-50/80 via-slate-50 to-cyan-50/50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
    headerClass="bg-white/85 dark:bg-slate-900/85 border-b border-slate-200/70 dark:border-slate-700/70"
    maxWidthClass="max-w-7xl"
    headerHeightClass="h-16 sm:h-[72px]"
    rightSlot={
      <>
        <SkeletonBone className="w-11 h-11 rounded-2xl" />
        <SkeletonBone className="w-24 h-11 rounded-2xl" />
      </>
    }
  >
    <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-col xl:flex-row gap-3 sm:gap-4 bg-white/90 dark:bg-slate-900/90 p-3 sm:p-4 rounded-3xl border border-slate-200/70 dark:border-slate-700/70 shadow-sm">
        <SkeletonBone className="h-11 flex-1 rounded-2xl" />
        <div className="flex gap-2 overflow-hidden">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBone key={i} className="h-10 w-24 rounded-2xl shrink-0" />
          ))}
        </div>
      </div>
      <InventoryGridSkeleton />
    </div>
  </StandaloneHeaderSkeleton>
);

const EmojisPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gray-50 dark:bg-slate-950"
    headerClass="bg-white/85 dark:bg-slate-900/85 border-b border-gray-100 dark:border-slate-800"
    maxWidthClass="max-w-7xl"
    headerHeightClass="h-14"
    rightSlot={<SkeletonBone className="w-20 h-9 rounded-full" />}
  >
    <div className="max-w-7xl mx-auto px-4 pt-4 space-y-4 pb-12">
      <div className="flex gap-3 overflow-hidden">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBone key={i} className="h-16 w-24 rounded-xl shrink-0" />
        ))}
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <SkeletonBone className="h-10 flex-1 rounded-xl" />
        <SkeletonBone className="h-10 w-28 rounded-xl" />
      </div>
      <div className="flex gap-2 overflow-hidden">
        {[0, 1, 2, 3, 4].map((i) => (
          <SkeletonBone key={i} className="h-8 w-16 rounded-full shrink-0" />
        ))}
      </div>
      <EmojiGridSkeleton />
    </div>
  </StandaloneHeaderSkeleton>
);

const VoiceRoomsPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-[#f8fafc] via-[#f0f9ff] to-[#eff6ff] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
    headerClass="bg-white/85 dark:bg-slate-900/90 border-b border-sky-100 dark:border-slate-800"
    maxWidthClass="max-w-6xl"
    headerHeightClass="h-16"
  >
    <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6 space-y-4 sm:space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex items-center gap-1.5 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBone key={i} className="h-9 w-20 rounded-xl shrink-0" />
          ))}
        </div>
        <SkeletonBone className="h-10 w-full sm:w-64 rounded-xl" />
      </div>
      <MediaRoomsGridSkeleton accent="sky" />
    </div>
  </StandaloneHeaderSkeleton>
);

const MusicPavilionPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-slate-50 via-indigo-50/40 to-cyan-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
    headerClass="bg-white/85 dark:bg-slate-900/90 border-b border-indigo-100/80 dark:border-slate-800"
    maxWidthClass="max-w-6xl"
    headerHeightClass="h-16"
  >
    <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6 space-y-4 sm:space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SkeletonBone className="h-4 w-72 max-w-full rounded-md" />
        <SkeletonBone className="h-10 w-full sm:w-64 rounded-xl" />
      </div>
      <MediaRoomsGridSkeleton accent="indigo" />
    </div>
  </StandaloneHeaderSkeleton>
);

const MediaRoomDetailSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-slate-50 via-sky-50/40 to-indigo-50/30 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
    headerClass="bg-white/85 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800"
    maxWidthClass="max-w-7xl"
    headerHeightClass="h-14"
  >
    <div className="max-w-7xl mx-auto p-3 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
      <div className="lg:col-span-8 space-y-4">
        <SkeletonBone className="aspect-video w-full rounded-3xl" />
        <div className="grid grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBone key={i} wave={(i % 4) as 0 | 1 | 2 | 3} className="h-20 rounded-2xl" />
          ))}
        </div>
      </div>
      <div className="lg:col-span-4">
        <SkeletonBone className="h-[420px] w-full rounded-3xl" />
      </div>
    </div>
  </StandaloneHeaderSkeleton>
);

const SearchPageSkeleton: React.FC = () => (
  <div className="min-h-[100dvh] w-full bg-slate-50 dark:bg-slate-950">
    <header className="bg-white/85 dark:bg-slate-900/85 border-b border-slate-200/80 dark:border-slate-800 px-4 py-3 sticky top-0 z-10">
      <div className="max-w-3xl mx-auto flex items-center gap-2">
        <SkeletonBone className="w-10 h-10 rounded-xl shrink-0" />
        <SkeletonBone className="h-11 flex-1 rounded-xl" />
      </div>
      <div className="max-w-3xl mx-auto flex gap-2 mt-3">
        <SkeletonBone className="h-11 w-24 rounded-xl" />
        <SkeletonBone className="h-11 w-24 rounded-xl" />
      </div>
    </header>
    <main className="max-w-3xl mx-auto p-4">
      <SearchListSkeleton />
    </main>
  </div>
);

const MembersListPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    maxWidthClass="max-w-2xl"
    headerHeightClass="h-14"
    rightSlot={<SkeletonBone className="w-20 h-8 rounded-lg" />}
  >
    <div className="max-w-2xl mx-auto p-4">
      <MembersListSkeleton />
    </div>
  </StandaloneHeaderSkeleton>
);

const PendingListPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    bgClass="bg-gradient-to-br from-slate-50 to-sky-50/40 dark:from-slate-950 dark:to-slate-900"
    headerClass="bg-white/85 dark:bg-slate-900/90 border-b border-slate-200/70 dark:border-slate-800"
    maxWidthClass="max-w-2xl"
    headerHeightClass="h-16"
    rightSlot={<SkeletonBone className="w-11 h-11 rounded-xl" />}
  >
    <div className="max-w-2xl mx-auto p-4">
      <PendingListSkeleton />
    </div>
  </StandaloneHeaderSkeleton>
);

const SettingsPageSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton
    maxWidthClass="max-w-4xl"
    headerHeightClass="h-14"
    rightSlot={<SkeletonBone className="w-28 h-9 rounded-xl" />}
  >
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
      {[0, 1, 2].map((section) => (
        <div
          key={section}
          className="rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-3.5"
        >
          <SkeletonBone className="h-4 w-28 rounded-md" />
          {[0, 1].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 py-1">
              <div className="space-y-1.5 flex-1">
                <SkeletonBone className="h-3.5 w-36 rounded-md" />
                <SkeletonBone className="h-2.5 w-56 max-w-full rounded-md" />
              </div>
              <SkeletonBone className="h-8 w-16 rounded-xl shrink-0" />
            </div>
          ))}
        </div>
      ))}
    </div>
  </StandaloneHeaderSkeleton>
);

const AdminSkeleton: React.FC = () => (
  <div className="h-[100dvh] w-full flex bg-slate-50 dark:bg-slate-950 overflow-hidden">
    <aside className="hidden md:flex w-56 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex-col gap-3">
      <SkeletonBone className="h-8 w-32 rounded-lg mb-3" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <SkeletonBone key={i} className="h-9 w-full rounded-xl" />
      ))}
    </aside>
    <div className="flex-1 p-5 sm:p-6 space-y-5 overflow-hidden">
      <div className="flex items-center justify-between gap-3">
        <SkeletonBone className="h-7 w-40 rounded-md" />
        <SkeletonBone className="h-9 w-24 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBone key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <SkeletonBone className="h-9 w-full rounded-xl" />
        {[0, 1, 2, 3, 4].map((r) => (
          <SkeletonBone key={r} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    </div>
  </div>
);

const AuthSkeleton: React.FC = () => (
  <div className="min-h-[100dvh] w-full bg-gradient-to-br from-slate-50 via-sky-50/70 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4">
    <div className="w-full max-w-md rounded-3xl bg-white/85 dark:bg-slate-900/85 border border-sky-100/90 dark:border-slate-800 shadow-xl shadow-sky-900/5 p-7 sm:p-8 space-y-5">
      <div className="flex flex-col items-center gap-3">
        <SkeletonBone className="w-12 h-12 rounded-2xl" />
        <SkeletonBone className="h-6 w-36 rounded-md" />
        <SkeletonBone className="h-3.5 w-48 rounded-md" />
      </div>
      <div className="space-y-3.5 pt-2">
        <SkeletonBone className="h-11 w-full rounded-xl" />
        <SkeletonBone className="h-11 w-full rounded-xl" />
        <SkeletonBone className="h-11 w-full rounded-xl" />
      </div>
      <div className="flex justify-between pt-1">
        <SkeletonBone className="h-3.5 w-20 rounded" />
        <SkeletonBone className="h-3.5 w-24 rounded" />
      </div>
    </div>
  </div>
);

const LandingSkeleton: React.FC = () => (
  <div className="min-h-[100dvh] w-full bg-slate-50 dark:bg-slate-950 flex flex-col">
    <header className="h-16 px-6 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <SkeletonBone className="w-8 h-8 rounded-xl" />
        <SkeletonBone className="h-5 w-20 rounded-md" />
      </div>
      <div className="flex gap-3">
        <SkeletonBone className="h-9 w-20 rounded-xl" />
        <SkeletonBone className="h-9 w-24 rounded-xl" />
      </div>
    </header>
    <div className="flex-1 max-w-5xl w-full mx-auto px-6 py-16 space-y-8">
      <div className="space-y-4 max-w-2xl">
        <SkeletonBone className="h-12 w-4/5 rounded-xl" />
        <SkeletonBone className="h-5 w-full rounded-md" />
        <SkeletonBone className="h-5 w-2/3 rounded-md" />
      </div>
      <div className="flex gap-3">
        <SkeletonBone className="h-12 w-36 rounded-2xl" />
        <SkeletonBone className="h-12 w-32 rounded-2xl" />
      </div>
      <SkeletonBone className="h-64 w-full rounded-3xl" />
    </div>
  </div>
);

const DefaultSkeleton: React.FC = () => (
  <StandaloneHeaderSkeleton maxWidthClass="max-w-4xl">
    <div className="max-w-4xl mx-auto p-5 sm:p-6 space-y-4">
      <SkeletonBone className="h-7 w-40 rounded-md" />
      <SkeletonBone className="h-32 w-full rounded-2xl" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SkeletonBone className="h-36 rounded-2xl" />
        <SkeletonBone className="h-36 rounded-2xl" />
      </div>
    </div>
  </StandaloneHeaderSkeleton>
);

function renderSkeletonLayout(layout: RouteSkeletonLayout): React.ReactNode {
  switch (layout) {
    case 'chat':
      return <ChatSkeleton />;
    case 'feed':
      return <FeedPageSkeleton />;
    case 'home':
      return <HomePageSkeleton />;
    case 'persona-list':
      return <PersonaListPageSkeleton />;
    case 'persona-form':
      return <PersonaFormPageSkeleton />;
    case 'persona-detail':
      return <PersonaDetailPageSkeleton />;
    case 'shop':
      return <ShopPageSkeleton />;
    case 'inventory':
      return <InventoryPageSkeleton />;
    case 'emojis':
      return <EmojisPageSkeleton />;
    case 'voice-rooms':
      return <VoiceRoomsPageSkeleton />;
    case 'music-pavilion-rooms':
      return <MusicPavilionPageSkeleton />;
    case 'media-room-detail':
      return <MediaRoomDetailSkeleton />;
    case 'search':
      return <SearchPageSkeleton />;
    case 'members-list':
      return <MembersListPageSkeleton />;
    case 'pending-list':
      return <PendingListPageSkeleton />;
    case 'settings':
      return <SettingsPageSkeleton />;
    case 'admin':
      return <AdminSkeleton />;
    case 'auth':
      return <AuthSkeleton />;
    case 'landing':
      return <LandingSkeleton />;
    default:
      return <DefaultSkeleton />;
  }
}

export const RouteSkeleton: React.FC<RouteSkeletonProps> = ({
  pathname,
  variant,
  withBeacon = true,
  immediate = false,
  label = '页面加载中…',
}) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const legacyVariant = variant ?? getRouteSkeletonVariant(pathname || '/');
  const resolvedLayout = resolveRouteSkeletonLayout(pathname, variant);
  const timing = getSkeletonTimingSpec({
    immediate,
    reducedMotion: prefersReducedMotion,
  });

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-route-skeleton={legacyVariant}
      data-route-skeleton-layout={resolvedLayout}
      className="w-full min-h-[100dvh]"
    >
      {withBeacon && <SuspenseProgressBeacon />}
      <span className="sr-only">{label}</span>
      <motion.div
        initial={{ opacity: immediate ? 1 : 0, y: timing.initialY }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          delay: timing.delaySec,
          duration: timing.fadeInDurationSec,
          ease: SKELETON_EASE,
        }}
      >
        {renderSkeletonLayout(resolvedLayout)}
      </motion.div>
    </div>
  );
};

export default RouteSkeleton;
