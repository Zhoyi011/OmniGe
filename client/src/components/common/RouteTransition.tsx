// client/src/components/common/RouteTransition.tsx
import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { scrollAppToTop } from '../../utils/scrollHelpers';

interface RouteTransitionProps {
  transitionKey: string;
  children: React.ReactNode;
}

const TRANSITION_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * 全局路由过渡容器：
 * - 仅驱动 GPU 合成层属性（opacity、transform），零布局抖动
 * - 在切换不同语义页面时平滑将 #root 滚动重置至顶部
 * - 聊天工作区内部共享 transitionKey，切房间不会触发整页卸载闪烁
 */
export const RouteTransition: React.FC<RouteTransitionProps> = ({
  transitionKey,
  children,
}) => {
  const prevKeyRef = useRef(transitionKey);

  useEffect(() => {
    if (prevKeyRef.current !== transitionKey) {
      prevKeyRef.current = transitionKey;
      scrollAppToTop({ behavior: 'auto', onlyIfScrolled: true });
    }
  }, [transitionKey]);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={transitionKey}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -5 }}
        transition={{
          duration: 0.18,
          ease: TRANSITION_EASE,
        }}
        className="w-full min-h-[100dvh] overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 antialiased selection:bg-sky-500 selection:text-white"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

export default RouteTransition;
