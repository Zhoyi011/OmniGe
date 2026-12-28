// client/src/utils/skeletonLayout.ts
// 路由骨架屏版式解析、占位数量与防闪烁过渡时序（纯函数，无 DOM / React 依赖）

import { normalizePathname, type RouteSkeletonVariant } from './routeLoading';

export type RouteSkeletonLayout =
  | 'chat'
  | 'feed'
  | 'home'
  | 'persona-list'
  | 'persona-form'
  | 'persona-detail'
  | 'shop'
  | 'inventory'
  | 'emojis'
  | 'voice-rooms'
  | 'music-pavilion-rooms'
  | 'media-room-detail'
  | 'search'
  | 'members-list'
  | 'pending-list'
  | 'settings'
  | 'admin'
  | 'auth'
  | 'landing'
  | 'default';

export interface SkeletonTimingOptions {
  /** 是否立即展示骨架屏（首屏初始化/鉴权守卫无底层旧视图时设为 true，切页默认延迟防闪烁） */
  immediate?: boolean;
  /** 仅用于测试或显式无障碍配置；浏览器端还会由 Framer Motion MotionConfig 兜底 */
  reducedMotion?: boolean;
}

export interface SkeletonTimingSpec {
  delaySec: number;
  fadeInDurationSec: number;
  fadeOutDurationSec: number;
  contentEnterDurationSec: number;
  initialY: number;
  contentInitialY: number;
  exitY: number;
}

export const SKELETON_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * 依据真实页面布局映射精细骨架屏版式：
 * - 仅 chat 工作区保留桌面左侧导航栏（w-60）骨架
 * - 其余列表/业务页均为独立全宽顶栏页面，消除切页时侧边栏闪现与 240px 布局跳动
 * - 区分 深色商城 / 深色背包 / 表情包 / 动态双栏 / 语音房大厅 / 乐音阁大厅 / 搜索 / 成员 / 审批 等结构
 */
export function resolveRouteSkeletonLayout(
  rawPath?: string,
  explicitVariant?: RouteSkeletonVariant
): RouteSkeletonLayout {
  if (rawPath) {
    const pathname = normalizePathname(rawPath);

    if (pathname === '/') return 'landing';

    if (
      pathname === '/login' ||
      pathname === '/register' ||
      pathname === '/auth/callback' ||
      pathname === '/auth/reset-password' ||
      pathname === '/invite' ||
      pathname === '/onboarding'
    ) {
      return 'auth';
    }

    if (
      pathname === '/chat' ||
      pathname.startsWith('/chat/') ||
      pathname.startsWith('/private-chat/')
    ) {
      return 'chat';
    }

    if (pathname === '/feed') return 'feed';
    if (pathname === '/home') return 'home';

    if (pathname === '/persona') return 'persona-list';
    if (pathname === '/persona/create') return 'persona-form';
    if (pathname.startsWith('/persona/')) return 'persona-detail';

    if (pathname === '/shop') return 'shop';
    if (pathname === '/inventory') return 'inventory';
    if (pathname === '/emojis') return 'emojis';

    if (pathname === '/voice-rooms') return 'voice-rooms';
    if (pathname === '/music-pavilion') return 'music-pavilion-rooms';
    if (pathname.startsWith('/voice-room/') || pathname.startsWith('/music-pavilion/')) {
      return 'media-room-detail';
    }

    if (pathname === '/search') return 'search';
    if (/^\/room\/[^/]+\/members$/.test(pathname)) return 'members-list';
    if (/^\/room\/[^/]+\/pending$/.test(pathname)) return 'pending-list';

    if (pathname === '/admin/dashboard') return 'admin';

    if (
      pathname === '/settings' ||
      pathname === '/changelog' ||
      pathname === '/feedback' ||
      pathname === '/privacy' ||
      pathname === '/terms' ||
      pathname.startsWith('/group/') ||
      pathname.startsWith('/join/') ||
      pathname === '/crop'
    ) {
      return 'settings';
    }
  }

  // 当仅传入旧版 variant prop 时保持向后兼容映射
  switch (explicitVariant) {
    case 'chat':
      return 'chat';
    case 'feed':
      return 'feed';
    case 'home':
      return 'home';
    case 'persona':
      return 'persona-list';
    case 'detail':
      return 'persona-detail';
    case 'shop':
      return 'shop';
    case 'media-rooms':
      return 'voice-rooms';
    case 'settings':
      return 'settings';
    case 'admin':
      return 'admin';
    case 'auth':
      return 'auth';
    case 'landing':
      return 'landing';
    default:
      return 'default';
  }
}

/**
 * 判断某骨架屏版式是否包含桌面端左侧导航栏（仅聊天工作区与管理后台使用侧栏）
 */
export function layoutHasDesktopSidebar(layout: RouteSkeletonLayout): boolean {
  return layout === 'chat' || layout === 'admin';
}

/**
 * 计算骨架屏与真实内容之间的防闪烁过渡参数（仅驱动 opacity / y 合成层属性）
 * - 快速命中的预加载分包（< 110ms）不会闪出骨架屏
 * - 较慢分包轻柔淡入，加载完成后与真实列表平滑交叉过渡
 * - 遵守减少动画偏好（零位移、极短淡入）
 */
export function getSkeletonTimingSpec(
  options: SkeletonTimingOptions = {}
): SkeletonTimingSpec {
  const { immediate = false, reducedMotion = false } = options;

  if (reducedMotion) {
    return {
      delaySec: 0,
      fadeInDurationSec: 0.08,
      fadeOutDurationSec: 0.08,
      contentEnterDurationSec: 0.1,
      initialY: 0,
      contentInitialY: 0,
      exitY: 0,
    };
  }

  return {
    delaySec: immediate ? 0 : 0.11,
    fadeInDurationSec: immediate ? 0.14 : 0.2,
    fadeOutDurationSec: 0.13,
    contentEnterDurationSec: 0.22,
    initialY: immediate ? 0 : 4,
    contentInitialY: 6,
    exitY: -3,
  };
}

/**
 * 返回与各列表页真实网格列数对齐的默认占位数量（桌面端两行满排，视觉最均衡）
 */
export function getSkeletonItemCount(layout: RouteSkeletonLayout): number {
  switch (layout) {
    case 'feed':
      return 3;
    case 'persona-list':
    case 'voice-rooms':
    case 'music-pavilion-rooms':
      return 6;
    case 'shop':
      return 8;
    case 'inventory':
      return 8;
    case 'emojis':
      return 24;
    case 'search':
      return 5;
    case 'members-list':
      return 7;
    case 'pending-list':
      return 3;
    default:
      return 4;
  }
}

/**
 * 返回列表内容区加载态 -> 真实列表的 Framer Motion 共享过渡配置
 */
export function createListContentSwapMotion(reducedMotion = false) {
  const timing = getSkeletonTimingSpec({ immediate: true, reducedMotion });
  return {
    skeleton: {
      initial: { opacity: 0.85 },
      animate: { opacity: 1 },
      exit: {
        opacity: 0,
        transition: { duration: timing.fadeOutDurationSec, ease: SKELETON_EASE },
      },
    },
    content: {
      initial: { opacity: 0, y: timing.contentInitialY },
      animate: {
        opacity: 1,
        y: 0,
        transition: { duration: timing.contentEnterDurationSec, ease: SKELETON_EASE },
      },
      exit: {
        opacity: 0,
        transition: { duration: timing.fadeOutDurationSec, ease: SKELETON_EASE },
      },
    },
  };
}
