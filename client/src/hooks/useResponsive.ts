import { useEffect, useState } from 'react';
import {
  computeViewportBreakpoints,
  resolveViewportSize,
  type ViewportSize,
} from '../utils/viewportHelpers';

function readCurrentViewport(previous?: ViewportSize): ViewportSize {
  if (typeof window === 'undefined') {
    return previous ?? { width: 1024, height: 768 };
  }
  return resolveViewportSize(
    {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      visualWidth: window.visualViewport?.width,
      visualHeight: window.visualViewport?.height,
      clientWidth: typeof document !== 'undefined' ? document.documentElement.clientWidth : 0,
      clientHeight: typeof document !== 'undefined' ? document.documentElement.clientHeight : 0,
    },
    previous
  );
}

export const useResponsive = () => {
  const [windowSize, setWindowSize] = useState<ViewportSize>(() => readCurrentViewport());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const commitSize = () => {
      rafId = 0;
      setWindowSize((prev) => {
        const next = readCurrentViewport(prev);
        if (next.width === prev.width && next.height === prev.height) {
          return prev;
        }
        return next;
      });
    };

    const handleResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(commitSize);
    };

    commitSize();
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });
    window.visualViewport?.addEventListener('resize', handleResize, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  const { isMobile, isTablet, isDesktop } = computeViewportBreakpoints(windowSize.width);

  return { isMobile, isTablet, isDesktop, width: windowSize.width, height: windowSize.height };
};