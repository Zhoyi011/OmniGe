// client/src/components/common/RouteSkeleton.tsx
import React from 'react';
import { getRouteSkeletonVariant, type RouteSkeletonVariant } from '../../utils/routeLoading';
import { SuspenseProgressBeacon } from './RouteProgressBar';

interface RouteSkeletonProps {
  pathname?: string;
  variant?: RouteSkeletonVariant;
  withBeacon?: boolean;
  label?: string;
}

const Bone: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`route-skeleton-block ${className}`}
  />
);

/**
 * 桌面端左侧导航 + 顶部栏壳层骨架（与 DesktopLayout 尺寸一致，避免页面加载完产生布局抖动）
 */
const AppShellSkeleton: React.FC<{
  children: React.ReactNode;
  compactHeader?: boolean;
}> = ({ children, compactHeader = false }) => (
  <div className="h-[100dvh] w-full flex overflow-hidden bg-gradient-to-br from-slate-50 via-sky-50/50 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
    {/* 桌面端左侧导航骨架 */}
    <aside className="hidden lg:flex w-60 shrink-0 h-full flex-col bg-white/85 dark:bg-slate-900/90 border-r border-sky-100/80 dark:border-slate-800 px-3 py-3.5 gap-4">
      <div className="flex items-center gap-2.5 px-1.5 h-8">
        <Bone className="w-8 h-8 rounded-xl shrink-0" />
        <div className="flex-1 space-y-1.5">
          <Bone className="h-4 w-20 rounded-md" />
          <Bone className="h-2.5 w-28 rounded-md" />
        </div>
      </div>

      <div className="flex-1 flex flex-col gap-2 pt-2">
        {['w-28', 'w-24', 'w-20', 'w-24', 'w-16', 'w-20'].map((widthClass, idx) => (
          <div key={idx} className="flex items-center gap-3 px-2.5 py-2 rounded-xl">
            <Bone className="w-5 h-5 rounded-md shrink-0" />
            <Bone className={`h-3.5 rounded-md ${widthClass}`} />
          </div>
        ))}
      </div>

      <div className="pt-3 border-t border-sky-100/80 dark:border-slate-800 space-y-2.5">
        <div className="flex gap-2">
          <Bone className="h-9 flex-1 rounded-xl" />
          <Bone className="h-9 flex-1 rounded-xl" />
        </div>
        <div className="flex items-center gap-2.5 p-2 rounded-xl bg-sky-50/60 dark:bg-slate-800/50">
          <Bone className="w-9 h-9 rounded-full shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Bone className="h-3 w-24 rounded" />
            <Bone className="h-1.5 w-full rounded-full" />
          </div>
        </div>
      </div>
    </aside>

    {/* 主内容区 */}
    <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      {/* 顶部栏骨架 */}
      <header
        className={`shrink-0 bg-white/85 dark:bg-slate-900/85 border-b border-sky-100/80 dark:border-slate-800 flex items-center justify-between gap-3 px-4 ${
          compactHeader ? 'h-12 lg:h-11' : 'h-12 lg:h-14'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Bone className="w-7 h-7 rounded-xl shrink-0" />
          <Bone className="h-4 w-28 sm:w-36 rounded-md" />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Bone className="hidden sm:block w-16 h-7 rounded-xl" />
          <Bone className="w-8 h-7 rounded-xl" />
          <Bone className="w-8 h-7 rounded-xl" />
        </div>
      </header>

      {/* 主体 */}
      <main className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</main>

      {/* 移动端底部导航骨架 */}
      <nav className="lg:hidden shrink-0 h-14 bg-white/85 dark:bg-slate-900/85 border-t border-sky-100/80 dark:border-slate-800 flex items-center justify-around px-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <Bone className="w-5 h-5 rounded-md" />
            <Bone className="w-8 h-2.5 rounded" />
          </div>
        ))}
      </nav>
    </div>
  </div>
);

const ChatSkeleton: React.FC = () => (
  <AppShellSkeleton compactHeader>
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* 会话列表栏 */}
      <div className="w-full md:w-72 lg:w-80 shrink-0 border-r border-sky-100/80 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 p-3 flex flex-col gap-3">
        <Bone className="h-9 w-full rounded-xl" />
        <div className="flex gap-2">
          <Bone className="h-7 w-14 rounded-lg" />
          <Bone className="h-7 w-14 rounded-lg" />
          <Bone className="h-7 w-14 rounded-lg" />
        </div>
        <div className="space-y-2.5 pt-1 overflow-hidden">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <div key={idx} className="flex items-center gap-3 p-2 rounded-2xl">
              <Bone className="w-11 h-11 rounded-full shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex justify-between gap-2">
                  <Bone className="h-3.5 w-24 rounded-md" />
                  <Bone className="h-3 w-10 rounded-md" />
                </div>
                <Bone className={`h-3 rounded-md ${idx % 2 === 0 ? 'w-4/5' : 'w-3/5'}`} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 右侧聊天主窗（平板/桌面端显示） */}
      <div className="hidden md:flex flex-1 min-w-0 flex-col bg-slate-50/40 dark:bg-slate-950/40">
        <div className="h-14 px-5 border-b border-sky-100/70 dark:border-slate-800/80 flex items-center justify-between bg-white/60 dark:bg-slate-900/40">
          <div className="flex items-center gap-3">
            <Bone className="w-9 h-9 rounded-full" />
            <div className="space-y-1.5">
              <Bone className="h-3.5 w-32 rounded-md" />
              <Bone className="h-2.5 w-20 rounded-md" />
            </div>
          </div>
          <div className="flex gap-2">
            <Bone className="w-8 h-8 rounded-xl" />
            <Bone className="w-8 h-8 rounded-xl" />
          </div>
        </div>

        <div className="flex-1 p-5 space-y-5 overflow-hidden">
          <div className="flex items-start gap-3">
            <Bone className="w-9 h-9 rounded-full shrink-0" />
            <div className="space-y-2 max-w-[60%] w-full">
              <Bone className="h-3 w-20 rounded" />
              <Bone className="h-12 w-72 rounded-2xl rounded-tl-md" />
            </div>
          </div>
          <div className="flex items-start justify-end gap-3">
            <Bone className="h-10 w-56 rounded-2xl rounded-tr-md" />
            <Bone className="w-9 h-9 rounded-full shrink-0" />
          </div>
          <div className="flex items-start gap-3">
            <Bone className="w-9 h-9 rounded-full shrink-0" />
            <div className="space-y-2 max-w-[65%] w-full">
              <Bone className="h-3 w-24 rounded" />
              <Bone className="h-16 w-80 max-w-full rounded-2xl rounded-tl-md" />
            </div>
          </div>
          <div className="flex items-start justify-end gap-3">
            <Bone className="h-12 w-64 rounded-2xl rounded-tr-md" />
            <Bone className="w-9 h-9 rounded-full shrink-0" />
          </div>
        </div>

        <div className="p-4 border-t border-sky-100/70 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50">
          <Bone className="h-12 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

const FeedSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex gap-2">
            <Bone className="h-8 w-16 rounded-xl" />
            <Bone className="h-8 w-16 rounded-xl" />
            <Bone className="h-8 w-20 rounded-xl" />
          </div>
          <Bone className="h-8 w-20 rounded-xl" />
        </div>

        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex items-center gap-3">
              <Bone className="w-10 h-10 rounded-full shrink-0" />
              <div className="space-y-1.5 flex-1">
                <Bone className="h-3.5 w-28 rounded-md" />
                <Bone className="h-2.5 w-16 rounded-md" />
              </div>
              <Bone className="w-7 h-7 rounded-lg" />
            </div>
            <div className="space-y-2">
              <Bone className="h-3.5 w-full rounded-md" />
              <Bone className={`h-3.5 rounded-md ${idx === 0 ? 'w-4/5' : 'w-2/3'}`} />
            </div>
            {idx === 0 && <Bone className="h-44 sm:h-52 w-full rounded-xl" />}
            <div className="flex gap-6 pt-1">
              <Bone className="h-6 w-14 rounded-lg" />
              <Bone className="h-6 w-14 rounded-lg" />
              <Bone className="h-6 w-14 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  </AppShellSkeleton>
);

const HomeSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <Bone className="h-36 sm:h-44 w-full rounded-3xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-4 space-y-2.5"
            >
              <Bone className="w-9 h-9 rounded-xl" />
              <Bone className="h-3.5 w-16 rounded" />
              <Bone className="h-2.5 w-24 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Bone className="h-44 rounded-2xl" />
          <Bone className="h-44 rounded-2xl" />
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

const PersonaGridSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Bone className="h-9 w-56 rounded-xl" />
          <Bone className="h-9 w-28 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-4 space-y-3"
            >
              <div className="flex items-center gap-3">
                <Bone className="w-12 h-12 rounded-2xl shrink-0" />
                <div className="flex-1 space-y-2">
                  <Bone className="h-4 w-24 rounded-md" />
                  <Bone className="h-3 w-16 rounded-md" />
                </div>
              </div>
              <Bone className="h-3 w-full rounded" />
              <Bone className="h-3 w-3/4 rounded" />
              <div className="flex gap-2 pt-1">
                <Bone className="h-8 flex-1 rounded-xl" />
                <Bone className="h-8 w-20 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

const DetailSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="rounded-3xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 overflow-hidden">
          <Bone className="h-36 sm:h-44 w-full rounded-none" />
          <div className="p-5 sm:p-6 -mt-10 relative space-y-4">
            <div className="flex items-end justify-between gap-4">
              <Bone className="w-20 h-20 rounded-2xl ring-4 ring-white dark:ring-slate-900" />
              <Bone className="h-9 w-24 rounded-xl" />
            </div>
            <Bone className="h-6 w-40 rounded-md" />
            <Bone className="h-3.5 w-full rounded-md" />
            <Bone className="h-3.5 w-4/5 rounded-md" />
          </div>
        </div>
        <div className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-5 space-y-3">
          <Bone className="h-4 w-28 rounded-md" />
          <Bone className="h-12 w-full rounded-xl" />
          <Bone className="h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

const ShopSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex gap-2">
            <Bone className="h-9 w-16 rounded-xl" />
            <Bone className="h-9 w-20 rounded-xl" />
            <Bone className="h-9 w-20 rounded-xl" />
          </div>
          <Bone className="h-9 w-28 rounded-xl" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div
              key={i}
              className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-3 space-y-3"
            >
              <Bone className="h-28 w-full rounded-xl" />
              <Bone className="h-3.5 w-3/4 rounded" />
              <div className="flex items-center justify-between">
                <Bone className="h-3.5 w-14 rounded" />
                <Bone className="h-7 w-14 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

const MediaRoomsSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <Bone className="h-6 w-36 rounded-md" />
            <Bone className="h-3.5 w-52 rounded-md" />
          </div>
          <Bone className="h-10 w-28 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-4 space-y-4"
            >
              <div className="flex items-center justify-between">
                <Bone className="h-4 w-32 rounded-md" />
                <Bone className="h-5 w-12 rounded-md" />
              </div>
              <div className="flex -space-x-2">
                <Bone className="w-9 h-9 rounded-full ring-2 ring-white dark:ring-slate-900" />
                <Bone className="w-9 h-9 rounded-full ring-2 ring-white dark:ring-slate-900" />
                <Bone className="w-9 h-9 rounded-full ring-2 ring-white dark:ring-slate-900" />
              </div>
              <Bone className="h-9 w-full rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

const SettingsSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 overflow-hidden p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <Bone className="h-7 w-32 rounded-md" />
        {[0, 1, 2].map((section) => (
          <div
            key={section}
            className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-sky-100/80 dark:border-slate-800 p-4 sm:p-5 space-y-3.5"
          >
            <Bone className="h-4 w-28 rounded-md" />
            {[0, 1].map((row) => (
              <div key={row} className="flex items-center justify-between gap-4 py-1">
                <div className="space-y-1.5 flex-1">
                  <Bone className="h-3.5 w-36 rounded-md" />
                  <Bone className="h-2.5 w-56 max-w-full rounded-md" />
                </div>
                <Bone className="h-8 w-16 rounded-xl shrink-0" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  </AppShellSkeleton>
);

const AdminSkeleton: React.FC = () => (
  <div className="h-[100dvh] w-full flex bg-slate-50 dark:bg-slate-950 overflow-hidden">
    <aside className="hidden md:flex w-56 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex-col gap-3">
      <Bone className="h-8 w-32 rounded-lg mb-3" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Bone key={i} className="h-9 w-full rounded-xl" />
      ))}
    </aside>
    <div className="flex-1 p-5 sm:p-6 space-y-5 overflow-hidden">
      <div className="flex items-center justify-between gap-3">
        <Bone className="h-7 w-40 rounded-md" />
        <Bone className="h-9 w-24 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Bone key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <Bone className="h-9 w-full rounded-xl" />
        {[0, 1, 2, 3, 4].map((r) => (
          <Bone key={r} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    </div>
  </div>
);

const AuthSkeleton: React.FC = () => (
  <div className="min-h-[100dvh] w-full bg-gradient-to-br from-slate-50 via-sky-50/70 to-blue-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4">
    <div className="w-full max-w-md rounded-3xl bg-white/85 dark:bg-slate-900/85 border border-sky-100/90 dark:border-slate-800 shadow-xl shadow-sky-900/5 p-7 sm:p-8 space-y-5">
      <div className="flex flex-col items-center gap-3">
        <Bone className="w-12 h-12 rounded-2xl" />
        <Bone className="h-6 w-36 rounded-md" />
        <Bone className="h-3.5 w-48 rounded-md" />
      </div>
      <div className="space-y-3.5 pt-2">
        <Bone className="h-11 w-full rounded-xl" />
        <Bone className="h-11 w-full rounded-xl" />
        <Bone className="h-11 w-full rounded-xl" />
      </div>
      <div className="flex justify-between pt-1">
        <Bone className="h-3.5 w-20 rounded" />
        <Bone className="h-3.5 w-24 rounded" />
      </div>
    </div>
  </div>
);

const LandingSkeleton: React.FC = () => (
  <div className="min-h-[100dvh] w-full bg-slate-50 dark:bg-slate-950 flex flex-col">
    <header className="h-16 px-6 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <Bone className="w-8 h-8 rounded-xl" />
        <Bone className="h-5 w-20 rounded-md" />
      </div>
      <div className="flex gap-3">
        <Bone className="h-9 w-20 rounded-xl" />
        <Bone className="h-9 w-24 rounded-xl" />
      </div>
    </header>
    <div className="flex-1 max-w-5xl w-full mx-auto px-6 py-16 space-y-8">
      <div className="space-y-4 max-w-2xl">
        <Bone className="h-12 w-4/5 rounded-xl" />
        <Bone className="h-5 w-full rounded-md" />
        <Bone className="h-5 w-2/3 rounded-md" />
      </div>
      <div className="flex gap-3">
        <Bone className="h-12 w-36 rounded-2xl" />
        <Bone className="h-12 w-32 rounded-2xl" />
      </div>
      <Bone className="h-64 w-full rounded-3xl" />
    </div>
  </div>
);

const DefaultSkeleton: React.FC = () => (
  <AppShellSkeleton>
    <div className="flex-1 p-5 sm:p-6 overflow-hidden">
      <div className="max-w-4xl mx-auto space-y-4">
        <Bone className="h-7 w-40 rounded-md" />
        <Bone className="h-32 w-full rounded-2xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Bone className="h-36 rounded-2xl" />
          <Bone className="h-36 rounded-2xl" />
        </div>
      </div>
    </div>
  </AppShellSkeleton>
);

export const RouteSkeleton: React.FC<RouteSkeletonProps> = ({
  pathname,
  variant,
  withBeacon = true,
  label = '页面加载中…',
}) => {
  const resolvedVariant = variant ?? getRouteSkeletonVariant(pathname || '/');

  let content: React.ReactNode;
  switch (resolvedVariant) {
    case 'chat':
      content = <ChatSkeleton />;
      break;
    case 'feed':
      content = <FeedSkeleton />;
      break;
    case 'home':
      content = <HomeSkeleton />;
      break;
    case 'persona':
      content = <PersonaGridSkeleton />;
      break;
    case 'detail':
      content = <DetailSkeleton />;
      break;
    case 'shop':
      content = <ShopSkeleton />;
      break;
    case 'media-rooms':
      content = <MediaRoomsSkeleton />;
      break;
    case 'settings':
      content = <SettingsSkeleton />;
      break;
    case 'admin':
      content = <AdminSkeleton />;
      break;
    case 'auth':
      content = <AuthSkeleton />;
      break;
    case 'landing':
      content = <LandingSkeleton />;
      break;
    default:
      content = <DefaultSkeleton />;
      break;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-route-skeleton={resolvedVariant}
      className="w-full min-h-[100dvh]"
    >
      {withBeacon && <SuspenseProgressBeacon />}
      <span className="sr-only">{label}</span>
      {content}
    </div>
  );
};

export default RouteSkeleton;
