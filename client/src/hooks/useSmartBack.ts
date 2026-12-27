// client/src/hooks/useSmartBack.ts
import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppData } from '../contexts/appDataContextShared';
import {
  commitSmartBack,
  getSmartBackInfo,
  resolveFallbackRoute,
  resolveSmartBackTarget,
} from '../utils/navigationHistory';

export interface UseSmartBackOptions {
  /** 指定兜底目标路径；未提供时自动按当前路由语义层级推断 */
  fallback?: string;
  /** 若返回 true，则由调用方本地接管（例如关闭当前二级面板/抽屉），不再触发路由回退 */
  onBeforeBack?: () => boolean | void;
  /** 回退时是否替换当前历史条目，默认 false */
  replace?: boolean;
}

export function useSmartBack(options?: UseSmartBackOptions | string) {
  const normalizedOptions: UseSmartBackOptions =
    typeof options === 'string' ? { fallback: options } : options || {};

  const { fallback, onBeforeBack, replace = false } = normalizedOptions;
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated } = useAppData();

  const fallbackPath = useMemo(
    () => fallback || resolveFallbackRoute(location.pathname, isAuthenticated),
    [fallback, location.pathname, isAuthenticated]
  );

  const info = useMemo(
    () => getSmartBackInfo(location.pathname, location.search, isAuthenticated, fallback),
    [location.pathname, location.search, isAuthenticated, fallback]
  );

  const goBack = useCallback(
    (overrideFallback?: string) => {
      if (onBeforeBack && onBeforeBack() === true) {
        return;
      }

      const resolution = resolveSmartBackTarget(
        location.pathname,
        location.search,
        isAuthenticated,
        overrideFallback ?? fallback
      );

      commitSmartBack(resolution);
      navigate(resolution.target, {
        replace: replace || resolution.strategy === 'fallback',
      });
    },
    [onBeforeBack, location.pathname, location.search, isAuthenticated, fallback, navigate, replace]
  );

  return {
    goBack,
    fallbackPath,
    previousPath: info.resolvedTarget,
    hasPreviousInStack: info.hasPreviousInStack,
    strategy: info.strategy,
  };
}

export default useSmartBack;
