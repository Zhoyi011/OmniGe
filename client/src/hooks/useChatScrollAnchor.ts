// client/src/hooks/useChatScrollAnchor.ts
// 统一聊天滚动锚点持久化、ResizeObserver / visualViewport 适配与“快捷回到底部”状态管理

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  applyChatScrollAnchor,
  captureChatScrollAnchor,
  computeChatScrollMetrics,
  createPinnedBottomAnchor,
  resolveScrollBehavior,
  type ChatScrollAnchor,
  type ChatScrollMetrics,
} from '../utils/scrollHelpers';

const MAX_STORED_SCROLL_ANCHORS = 80;
const globalChatScrollAnchors = new Map<string, ChatScrollAnchor>();

function setStoredAnchor(key: string, anchor: ChatScrollAnchor): void {
  if (globalChatScrollAnchors.has(key)) {
    globalChatScrollAnchors.delete(key);
  }
  globalChatScrollAnchors.set(key, anchor);
  if (globalChatScrollAnchors.size > MAX_STORED_SCROLL_ANCHORS) {
    const oldestKey = globalChatScrollAnchors.keys().next().value;
    if (oldestKey) globalChatScrollAnchors.delete(oldestKey);
  }
}

export function getStoredChatScrollAnchor(key: string | null | undefined): ChatScrollAnchor | null {
  if (!key) return null;
  return globalChatScrollAnchors.get(key) ?? null;
}

export function clearStoredChatScrollAnchor(key: string | null | undefined): void {
  if (!key) return;
  globalChatScrollAnchors.delete(key);
}

export interface UseChatScrollAnchorOptions {
  /** 会话唯一标识，例如 `room:${roomId}` / `dm:${personaId}` / `ai:${aiId}` */
  conversationKey: string | null | undefined;
  /** 滚动容器 DOM 元素（建议使用 state/callback ref 传入，确保跨断点重挂载时自动重新绑定） */
  containerEl: HTMLDivElement | null;
  /** 可选的内容包裹容器（用于监听消息高度/图片加载/宽度变化引发的 reflow） */
  contentEl?: HTMLDivElement | null;
  /** 内容签名（如消息条数、最后一条消息 ID、加载批次） */
  contentVersion?: string | number;
  /** 当前会话消息是否已加载完成（空列表期间不覆盖已有锚点） */
  hasContent?: boolean;
  /** 滚动或尺寸变化重算后的回调（可用于触发加载更多、消除未读标记） */
  onMetricsUpdate?: (container: HTMLDivElement, metrics: ChatScrollMetrics, source: 'scroll' | 'resize' | 'sync') => void;
  /** 可选：在历史消息前插等精确锚点补偿期间暂停 ResizeObserver 自动重对齐，避免竞争跳动 */
  suspendResizeReconcileRef?: React.RefObject<boolean>;
}

export function useChatScrollAnchor({
  conversationKey,
  containerEl,
  contentEl = null,
  contentVersion,
  hasContent = true,
  onMetricsUpdate,
  suspendResizeReconcileRef,
}: UseChatScrollAnchorOptions) {
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const isAtBottomRef = useRef(true);
  const activeKeyRef = useRef<string | null>(conversationKey || null);
  const containerElRef = useRef<HTMLDivElement | null>(containerEl);
  const isRestoringRef = useRef(false);
  const restorePendingForKeyRef = useRef<string | null>(null);
  const onMetricsUpdateRef = useRef(onMetricsUpdate);
  const lastSizeRef = useRef<{ width: number; height: number; scrollHeight: number }>({
    width: 0,
    height: 0,
    scrollHeight: 0,
  });

  useLayoutEffect(() => {
    onMetricsUpdateRef.current = onMetricsUpdate;
    containerElRef.current = containerEl;
  }, [onMetricsUpdate, containerEl]);

  const recomputeScrollState = useCallback(
    (
      target?: HTMLDivElement | null,
      source: 'scroll' | 'resize' | 'sync' = 'sync'
    ): ChatScrollMetrics | null => {
      const el = target ?? containerElRef.current;
      if (!el || !el.isConnected || el.clientHeight <= 0) {
        return null;
      }
      const metrics = computeChatScrollMetrics({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      });
      isAtBottomRef.current = metrics.isAtBottom;
      setShowScrollBottomBtn((prev) =>
        prev === metrics.showScrollToBottom ? prev : metrics.showScrollToBottom
      );
      onMetricsUpdateRef.current?.(el, metrics, source);
      return metrics;
    },
    []
  );

  const saveAnchor = useCallback(
    (target?: HTMLDivElement | null, keyOverride?: string | null): ChatScrollAnchor | null => {
      if (isRestoringRef.current) {
        return null;
      }
      const el = target ?? containerElRef.current;
      const key = keyOverride ?? activeKeyRef.current;
      if (!el || !key || !el.isConnected || el.clientHeight <= 0 || el.scrollHeight <= 0) {
        return null;
      }
      const anchor = captureChatScrollAnchor(el);
      if (anchor) {
        setStoredAnchor(key, anchor);
        isAtBottomRef.current = anchor.isAtBottom;
      }
      return anchor;
    },
    []
  );

  const restoreAnchor = useCallback(
    (target?: HTMLDivElement | null, keyOverride?: string | null): boolean => {
      const el = target ?? containerElRef.current;
      const key = keyOverride ?? activeKeyRef.current;
      if (!el || !key || !el.isConnected || el.clientHeight <= 0) {
        return false;
      }
      const saved = getStoredChatScrollAnchor(key);
      if (!saved) return false;

      const applied = applyChatScrollAnchor(el, saved);
      if (applied === null) return false;

      lastSizeRef.current = {
        width: el.clientWidth,
        height: el.clientHeight,
        scrollHeight: el.scrollHeight,
      };
      recomputeScrollState(el, 'resize');
      return true;
    },
    [recomputeScrollState]
  );

  const markPinnedBottom = useCallback((keyOverride?: string | null) => {
    const key = keyOverride ?? activeKeyRef.current;
    if (key) {
      setStoredAnchor(key, createPinnedBottomAnchor());
    }
    isAtBottomRef.current = true;
    setShowScrollBottomBtn(false);
  }, []);

  const getAnchor = useCallback(
    (keyOverride?: string | null): ChatScrollAnchor | null => {
      const key = keyOverride ?? activeKeyRef.current;
      return getStoredChatScrollAnchor(key);
    },
    []
  );

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const el = containerElRef.current;
      markPinnedBottom();
      if (!el) return;
      const resolved = resolveScrollBehavior(behavior);
      if (resolved === 'auto') {
        el.scrollTop = el.scrollHeight;
      } else {
        el.scrollTo({ top: el.scrollHeight, behavior: resolved });
      }
      setShowScrollBottomBtn(false);
    },
    [markPinnedBottom]
  );

  // 同步当前会话 key；若新挂载了容器或切换了会话，在绘制前立刻按锚点恢复
  useLayoutEffect(() => {
    const nextKey = conversationKey || null;
    const prevKey = activeKeyRef.current;
    activeKeyRef.current = nextKey;

    if (!nextKey || !containerEl) {
      if (!nextKey) {
        isAtBottomRef.current = true;
      }
      return;
    }

    const saved = getStoredChatScrollAnchor(nextKey);
    const shouldAttemptRestore = Boolean(saved && hasContent);

    if (shouldAttemptRestore && saved) {
      // 若之前停留在历史消息且容器刚重建处于 scrollTop === 0，先加锁防止瞬时 scroll 事件覆盖锚点
      isRestoringRef.current = true;
      restorePendingForKeyRef.current = null;
      applyChatScrollAnchor(containerEl, saved);
      recomputeScrollState(containerEl, 'sync');

      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        if (activeKeyRef.current === nextKey && containerEl.isConnected) {
          applyChatScrollAnchor(containerEl, saved);
          recomputeScrollState(containerEl, 'sync');
        }
        raf2 = window.requestAnimationFrame(() => {
          if (activeKeyRef.current === nextKey && containerEl.isConnected) {
            applyChatScrollAnchor(containerEl, saved);
            lastSizeRef.current = {
              width: containerEl.clientWidth,
              height: containerEl.clientHeight,
              scrollHeight: containerEl.scrollHeight,
            };
            recomputeScrollState(containerEl, 'sync');
          }
          isRestoringRef.current = false;
        });
      });

      return () => {
        if (raf1) window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
        isRestoringRef.current = false;
      };
    }

    if (saved && !hasContent) {
      // 内容尚未就绪（如切回房间瞬间的加载态），标记待内容渲染后恢复
      restorePendingForKeyRef.current = nextKey;
    } else if (prevKey !== nextKey) {
      restorePendingForKeyRef.current = null;
    }

    lastSizeRef.current = {
      width: containerEl.clientWidth,
      height: containerEl.clientHeight,
      scrollHeight: containerEl.scrollHeight,
    };
    recomputeScrollState(containerEl, 'sync');
  }, [conversationKey, containerEl, hasContent, recomputeScrollState]);

  // 内容变化时（例如切换房间消息刚加载完或新消息到达），补一次锚点恢复与按钮重算
  useEffect(() => {
    if (!containerEl || !conversationKey) return;
    if (!hasContent) return;

    let rafId = 0;
    if (restorePendingForKeyRef.current === conversationKey) {
      const saved = getStoredChatScrollAnchor(conversationKey);
      restorePendingForKeyRef.current = null;
      if (saved) {
        isRestoringRef.current = true;
        applyChatScrollAnchor(containerEl, saved);
        rafId = window.requestAnimationFrame(() => {
          if (containerEl.isConnected && activeKeyRef.current === conversationKey) {
            applyChatScrollAnchor(containerEl, saved);
            recomputeScrollState(containerEl, 'sync');
          }
          isRestoringRef.current = false;
        });
        return () => {
          if (rafId) window.cancelAnimationFrame(rafId);
          isRestoringRef.current = false;
        };
      }
    }

    rafId = window.requestAnimationFrame(() => {
      if (containerEl.isConnected) {
        recomputeScrollState(containerEl, 'sync');
      }
    });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [containerEl, conversationKey, hasContent, contentVersion, recomputeScrollState]);

  // 统一绑定 scroll + ResizeObserver + visualViewport/window resize + orientationchange
  useEffect(() => {
    if (!containerEl || !conversationKey) return;

    let resizeRaf = 0;
    let settleRaf = 0;

    const handleScroll = () => {
      if (!containerEl.isConnected || containerEl.clientHeight <= 0) return;
      if (suspendResizeReconcileRef?.current) return;
      const saved = getStoredChatScrollAnchor(conversationKey);

      // 防止刚挂载/跨断点切换时浏览器的初始 scrollTop=0 事件覆盖已有历史锚点
      if (
        isRestoringRef.current &&
        saved &&
        !saved.isAtBottom &&
        containerEl.scrollTop <= 2 &&
        saved.scrollTop > 40
      ) {
        return;
      }

      const metrics = recomputeScrollState(containerEl, 'scroll');
      if (metrics && hasContent && containerEl.scrollHeight > 0) {
        const anchor = captureChatScrollAnchor(containerEl);
        if (anchor) {
          setStoredAnchor(conversationKey, anchor);
          isAtBottomRef.current = anchor.isAtBottom;
        }
      }
      lastSizeRef.current = {
        width: containerEl.clientWidth,
        height: containerEl.clientHeight,
        scrollHeight: containerEl.scrollHeight,
      };
    };

    const runResizeReconcile = () => {
      resizeRaf = 0;
      if (!containerEl.isConnected || containerEl.clientHeight <= 0) return;

      const nextWidth = containerEl.clientWidth;
      const nextHeight = containerEl.clientHeight;
      const nextScrollHeight = containerEl.scrollHeight;

      // 历史消息前插期间暂停自动重对齐，交由前插锚点补偿精确接管
      if (suspendResizeReconcileRef?.current) {
        lastSizeRef.current = {
          width: nextWidth,
          height: nextHeight,
          scrollHeight: nextScrollHeight,
        };
        return;
      }

      const prev = lastSizeRef.current;

      const sizeChanged =
        Math.abs(nextWidth - prev.width) >= 1 ||
        Math.abs(nextHeight - prev.height) >= 1 ||
        Math.abs(nextScrollHeight - prev.scrollHeight) >= 1;

      // 始终使用变更前的已存锚点判定“原本是否贴底”或“原本停留在哪条消息”
      const saved = getStoredChatScrollAnchor(conversationKey);
      const shouldPinBottom = saved ? saved.isAtBottom : isAtBottomRef.current;

      if (sizeChanged && hasContent && nextScrollHeight > 0) {
        isRestoringRef.current = true;
        if (shouldPinBottom) {
          const maxScrollTop = Math.max(0, nextScrollHeight - nextHeight);
          if (Math.abs(containerEl.scrollTop - maxScrollTop) > 1) {
            containerEl.scrollTop = maxScrollTop;
          }
          setStoredAnchor(conversationKey, createPinnedBottomAnchor());
          isAtBottomRef.current = true;
        } else if (saved) {
          applyChatScrollAnchor(containerEl, saved);
        }

        if (settleRaf) window.cancelAnimationFrame(settleRaf);
        settleRaf = window.requestAnimationFrame(() => {
          settleRaf = 0;
          if (containerEl.isConnected && activeKeyRef.current === conversationKey) {
            const latestSaved = getStoredChatScrollAnchor(conversationKey);
            if (latestSaved?.isAtBottom) {
              containerEl.scrollTop = Math.max(0, containerEl.scrollHeight - containerEl.clientHeight);
            } else if (latestSaved) {
              applyChatScrollAnchor(containerEl, latestSaved);
            }
            recomputeScrollState(containerEl, 'resize');
            lastSizeRef.current = {
              width: containerEl.clientWidth,
              height: containerEl.clientHeight,
              scrollHeight: containerEl.scrollHeight,
            };
          }
          isRestoringRef.current = false;
        });
      }

      lastSizeRef.current = {
        width: nextWidth,
        height: nextHeight,
        scrollHeight: nextScrollHeight,
      };
      recomputeScrollState(containerEl, 'resize');
    };

    const scheduleResizeReconcile = () => {
      if (resizeRaf) return;
      resizeRaf = window.requestAnimationFrame(runResizeReconcile);
    };

    containerEl.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', scheduleResizeReconcile, { passive: true });
    window.addEventListener('orientationchange', scheduleResizeReconcile, { passive: true });
    const visualViewport = typeof window !== 'undefined' ? window.visualViewport : null;
    visualViewport?.addEventListener('resize', scheduleResizeReconcile, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleResizeReconcile);
      resizeObserver.observe(containerEl);
      if (contentEl) {
        resizeObserver.observe(contentEl);
      }
    }

    return () => {
      // 仅在同会话卸载/跨断点重建且容器仍有真实高度时保存最后一次锚点，避免切房或卸载时写入错误位置
      if (
        activeKeyRef.current === conversationKey &&
        hasContent &&
        !isRestoringRef.current &&
        containerEl.isConnected &&
        containerEl.clientHeight > 0 &&
        containerEl.scrollHeight > 0
      ) {
        const anchor = captureChatScrollAnchor(containerEl);
        if (anchor) {
          setStoredAnchor(conversationKey, anchor);
        }
      }
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      if (settleRaf) window.cancelAnimationFrame(settleRaf);
      containerEl.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', scheduleResizeReconcile);
      window.removeEventListener('orientationchange', scheduleResizeReconcile);
      visualViewport?.removeEventListener('resize', scheduleResizeReconcile);
      resizeObserver?.disconnect();
    };
  }, [containerEl, contentEl, conversationKey, hasContent, recomputeScrollState, suspendResizeReconcileRef]);

  return {
    showScrollBottomBtn: conversationKey ? showScrollBottomBtn : false,
    isAtBottomRef,
    getAnchor,
    saveAnchor,
    restoreAnchor,
    recomputeScrollState,
    scrollToBottom,
    markPinnedBottom,
  };
}
