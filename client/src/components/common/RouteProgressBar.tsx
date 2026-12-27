// client/src/components/common/RouteProgressBar.tsx
import React, { useEffect, useState, useSyncExternalStore } from 'react';

type Listener = () => void;

const listeners = new Set<Listener>();
let activeSuspenseCount = 0;

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSuspenseActive() {
  return activeSuspenseCount > 0;
}

function registerSuspenseMount(): () => void {
  activeSuspenseCount += 1;
  emit();
  return () => {
    activeSuspenseCount = Math.max(0, activeSuspenseCount - 1);
    emit();
  };
}

/**
 * 在 Suspense fallback 内挂载，用于通知顶部进度条当前有分包仍在下载
 */
export const SuspenseProgressBeacon: React.FC = () => {
  useEffect(() => {
    return registerSuspenseMount();
  }, []);
  return null;
};

interface RouteProgressBarProps {
  routeKey: string;
}

/**
 * 顶部轻量路由切换进度条（仅动画化 transform/opacity，不阻挡交互）
 */
export const RouteProgressBar: React.FC<RouteProgressBarProps> = ({ routeKey }) => {
  const isSuspensePending = useSyncExternalStore(subscribe, getSuspenseActive, () => false);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'finishing'>(
    isSuspensePending ? 'loading' : 'idle'
  );
  const [progress, setProgress] = useState(isSuspensePending ? 0.35 : 0);
  const [prevRouteKey, setPrevRouteKey] = useState(routeKey);
  const [prevSuspensePending, setPrevSuspensePending] = useState(isSuspensePending);

  if (routeKey !== prevRouteKey) {
    setPrevRouteKey(routeKey);
    setPhase('loading');
    setProgress(0.28);
  }

  if (isSuspensePending !== prevSuspensePending) {
    setPrevSuspensePending(isSuspensePending);
    if (isSuspensePending) {
      setPhase('loading');
      setProgress((prev) => Math.max(prev, 0.35));
    } else if (phase === 'loading') {
      setProgress(1);
      setPhase('finishing');
    }
  }

  // 路由键变化时给予一次 crisp 的快速推进反馈
  useEffect(() => {
    const t1 = window.setTimeout(() => {
      setProgress((prev) => (prev < 0.65 ? 0.65 : prev));
    }, 80);

    const t2 = window.setTimeout(() => {
      if (!getSuspenseActive()) {
        setProgress(1);
        setPhase('finishing');
      } else {
        setProgress((prev) => (prev < 0.84 ? 0.84 : prev));
      }
    }, 220);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [routeKey]);

  // Suspense 分包加载中时缓慢推进至 88%
  useEffect(() => {
    if (!isSuspensePending) return undefined;
    const creep = window.setInterval(() => {
      setProgress((prev) => (prev < 0.88 ? Math.min(0.88, prev + (0.9 - prev) * 0.18) : prev));
    }, 240);
    return () => window.clearInterval(creep);
  }, [isSuspensePending]);

  // 完成后淡出并重置
  useEffect(() => {
    if (phase !== 'finishing') return undefined;
    const hideTimer = window.setTimeout(() => {
      setPhase('idle');
      setProgress(0);
    }, 240);
    return () => window.clearTimeout(hideTimer);
  }, [phase]);

  if (phase === 'idle') return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 h-[2.5px] z-[9999] pointer-events-none overflow-hidden"
    >
      <div
        className="h-full w-full origin-left bg-gradient-to-r from-sky-400 via-cyan-400 to-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.45)]"
        style={{
          transform: `scaleX(${progress})`,
          opacity: phase === 'finishing' ? 0 : 1,
          transition:
            phase === 'finishing'
              ? 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease-out 60ms'
              : 'transform 240ms cubic-bezier(0.16, 1, 0.3, 1), opacity 140ms ease-out',
        }}
      />
    </div>
  );
};
