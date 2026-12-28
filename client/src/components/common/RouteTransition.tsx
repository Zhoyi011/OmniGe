// client/src/components/common/RouteTransition.tsx
import React, { useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { scrollAppToTop } from '../../utils/scrollHelpers';
import {
  isMediaRoomRoute,
  resolveRouteExitMotion,
  resolveRouteInitialMotion,
  ROOM_TRANSITION_EASE,
  type RoomTransitionIntent,
} from '../../utils/roomTransitionHelpers';

interface RouteTransitionProps {
  transitionKey: string;
  roomTransitionIntent?: RoomTransitionIntent;
  children: React.ReactNode;
}

/**
 * 全局路由过渡容器：
 * - 仅驱动 GPU 合成层属性（opacity、transform），零布局抖动
 * - 为乐音阁与星海语音房提供进房浮现、缩小向浮窗收拢、卡片展开回房与退房沉降过渡
 * - 在切换不同语义页面时平滑将 #root 滚动重置至顶部
 * - 聊天工作区内部共享 transitionKey，切房间不会触发整页卸载闪烁
 */
export const RouteTransition: React.FC<RouteTransitionProps> = ({
  transitionKey,
  roomTransitionIntent = 'idle',
  children,
}) => {
  const prevKeyRef = useRef(transitionKey);

  useEffect(() => {
    if (prevKeyRef.current !== transitionKey) {
      prevKeyRef.current = transitionKey;
      scrollAppToTop({ behavior: 'auto', onlyIfScrolled: true });
    }
  }, [transitionKey]);

  const variants = useMemo<Variants>(() => {
    const enterSpec = resolveRouteInitialMotion(transitionKey, roomTransitionIntent);
    const exitingIsRoom = isMediaRoomRoute(transitionKey);

    return {
      initial: (intent: RoomTransitionIntent) =>
        resolveRouteInitialMotion(transitionKey, intent).initial,
      animate: {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        transition: {
          duration: enterSpec.duration,
          ease: ROOM_TRANSITION_EASE,
        },
      },
      exit: (intent: RoomTransitionIntent) => {
        const exitSpec = resolveRouteExitMotion({ intent, exitingIsRoom });
        return {
          ...exitSpec.exit,
          transition: {
            duration: exitSpec.duration,
            ease: ROOM_TRANSITION_EASE,
          },
        };
      },
    };
  }, [roomTransitionIntent, transitionKey]);

  return (
    <AnimatePresence mode="wait" initial={false} custom={roomTransitionIntent}>
      <motion.div
        key={transitionKey}
        custom={roomTransitionIntent}
        variants={variants}
        initial="initial"
        animate="animate"
        exit="exit"
        data-route-transition-container="true"
        className="w-full min-h-[100dvh] overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 antialiased selection:bg-sky-500 selection:text-white"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

export default RouteTransition;
