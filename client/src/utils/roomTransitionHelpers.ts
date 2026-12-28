// client/src/utils/roomTransitionHelpers.ts
// 乐音阁与星海语音房进出、缩小浮窗与展开回房的 Framer Motion 统一过渡配置（仅驱动合成层属性）

import { normalizePathname } from './routeLoading';

export type RoomTransitionIntent = 'idle' | 'enter' | 'expand' | 'minimize' | 'leave';

export interface RouteTransitionCustomMeta {
  intent: RoomTransitionIntent;
  exitingIsRoom: boolean;
}

export type RoomMotionState = {
  opacity: number;
  x?: number;
  y: number;
  scale: number;
};

export const ROOM_TRANSITION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const ROOM_CARD_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.82,
};

/**
 * 判断规范化后的路径是否属于乐音阁或星海语音房房间详情页（不含大厅页）
 */
export function isMediaRoomRoute(rawPath: string): boolean {
  const pathname = normalizePathname(rawPath);
  return (
    (pathname.startsWith('/music-pavilion/') && pathname.length > '/music-pavilion/'.length) ||
    (pathname.startsWith('/voice-room/') && pathname.length > '/voice-room/'.length)
  );
}

/**
 * 计算路由容器的入场初始帧与时长：
 * - 从悬浮卡片展开回房：轻盈由下方微缩上浮展开
 * - 普通进入房间：从微沉状态平滑浮现
 * - 常规页面：保持轻量 180ms 垂直微移
 */
export function resolveRouteInitialMotion(
  transitionKey: string,
  intent: RoomTransitionIntent
): { initial: RoomMotionState; duration: number } {
  if (isMediaRoomRoute(transitionKey)) {
    if (intent === 'expand') {
      return {
        initial: { opacity: 0, x: 10, y: 22, scale: 0.94 },
        duration: 0.24,
      };
    }
    return {
      initial: { opacity: 0, x: 0, y: 14, scale: 0.972 },
      duration: 0.22,
    };
  }

  return {
    initial: { opacity: 0, x: 0, y: 8, scale: 1 },
    duration: 0.18,
  };
}

/**
 * 计算路由容器的离场目标帧与时长：
 * - 缩小房间返回大厅：向右下角悬浮卡片方向平滑收拢
 * - 退出 / 解散房间：轻柔下沉淡出
 * - 常规页面离开：轻量上移淡出
 */
export function resolveRouteExitMotion(meta: RouteTransitionCustomMeta): {
  exit: RoomMotionState;
  duration: number;
} {
  if (meta.exitingIsRoom) {
    if (meta.intent === 'minimize') {
      return {
        exit: { opacity: 0, x: 14, y: 20, scale: 0.935 },
        duration: 0.19,
      };
    }
    if (meta.intent === 'leave') {
      return {
        exit: { opacity: 0, x: 0, y: 12, scale: 0.97 },
        duration: 0.18,
      };
    }
    return {
      exit: { opacity: 0, x: 0, y: 10, scale: 0.975 },
      duration: 0.17,
    };
  }

  return {
    exit: { opacity: 0, x: 0, y: -5, scale: 1 },
    duration: 0.16,
  };
}

/**
 * 构建全局缩小悬浮卡片的动效配置（仅使用 opacity / y / scale，避免与 right/bottom 吸附定位冲突）
 */
export function buildMinimizedCardMotion(isDragging: boolean) {
  return {
    initial: { opacity: 0, y: 20, scale: 0.88 },
    animate: { opacity: 1, y: 0, scale: isDragging ? 1.02 : 1 },
    exit: { opacity: 0, y: 16, scale: 0.86 },
  };
}
