// client/src/utils/scrollHelpers.ts
export type ScrollBehaviorResolver = () => ScrollBehavior;

export function prefersReducedMotion(win: Pick<Window, 'matchMedia'> | undefined = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!win || typeof win.matchMedia !== 'function') return false;
  return win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function resolveScrollBehavior(
  preferred: ScrollBehavior = 'smooth',
  win: Pick<Window, 'matchMedia'> | undefined = typeof window !== 'undefined' ? window : undefined
): ScrollBehavior {
  if (preferred === 'smooth' && prefersReducedMotion(win)) {
    return 'auto';
  }
  return preferred;
}

export function getAppScrollContainer(
  doc: Pick<Document, 'getElementById'> | undefined = typeof document !== 'undefined' ? document : undefined
): HTMLElement | null {
  if (!doc) return null;
  return doc.getElementById('root');
}

export function scrollAppToTop(options?: {
  behavior?: ScrollBehavior;
  onlyIfScrolled?: boolean;
  doc?: Pick<Document, 'getElementById'>;
  win?: Pick<Window, 'matchMedia' | 'scrollTo'>;
}): void {
  const behavior = resolveScrollBehavior(options?.behavior ?? 'smooth', options?.win);
  const doc = options?.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const win = options?.win ?? (typeof window !== 'undefined' ? window : undefined);
  const rootEl = getAppScrollContainer(doc);

  if (rootEl) {
    if (options?.onlyIfScrolled && rootEl.scrollTop <= 0) return;
    rootEl.scrollTo({ top: 0, behavior });
    return;
  }

  win?.scrollTo({ top: 0, behavior });
}

export const CHAT_AT_BOTTOM_THRESHOLD_PX = 120;
export const CHAT_SCROLL_SHOW_BTN_THRESHOLD_PX = 120;
export const CHAT_MIN_SCROLLABLE_PX = 16;

export interface ChatScrollMetricsInput {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface ChatScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  distanceFromBottom: number;
  canScroll: boolean;
  isAtBottom: boolean;
  showScrollToBottom: boolean;
}

export interface ChatScrollAnchor {
  isAtBottom: boolean;
  distanceFromBottom: number;
  anchorMessageId: string | null;
  anchorOffsetTop: number;
  scrollTop: number;
  updatedAt: number;
}

export function computeChatScrollMetrics(
  input: ChatScrollMetricsInput,
  options?: {
    atBottomThresholdPx?: number;
    showButtonThresholdPx?: number;
    minScrollablePx?: number;
  }
): ChatScrollMetrics {
  const safeScrollHeight = Number.isFinite(input.scrollHeight) ? Math.max(0, input.scrollHeight) : 0;
  const safeClientHeight = Number.isFinite(input.clientHeight) ? Math.max(0, input.clientHeight) : 0;
  const maxScrollTop = Math.max(0, safeScrollHeight - safeClientHeight);
  const safeScrollTop = Number.isFinite(input.scrollTop)
    ? Math.min(maxScrollTop, Math.max(0, input.scrollTop))
    : 0;
  const distanceFromBottom = Math.max(0, safeScrollHeight - safeScrollTop - safeClientHeight);
  const minScrollablePx = options?.minScrollablePx ?? CHAT_MIN_SCROLLABLE_PX;
  const atBottomThresholdPx = options?.atBottomThresholdPx ?? CHAT_AT_BOTTOM_THRESHOLD_PX;
  const showButtonThresholdPx = options?.showButtonThresholdPx ?? CHAT_SCROLL_SHOW_BTN_THRESHOLD_PX;
  const canScroll = safeScrollHeight > safeClientHeight + minScrollablePx;
  const isAtBottom = !canScroll || distanceFromBottom <= atBottomThresholdPx;
  const showScrollToBottom = canScroll && distanceFromBottom > showButtonThresholdPx;

  return {
    scrollTop: safeScrollTop,
    scrollHeight: safeScrollHeight,
    clientHeight: safeClientHeight,
    distanceFromBottom,
    canScroll,
    isAtBottom,
    showScrollToBottom,
  };
}

export function resolveRestoredScrollTop(
  anchor: ChatScrollAnchor,
  layout: {
    scrollHeight: number;
    clientHeight: number;
    anchorElementTopInScrollSpace?: number | null;
  }
): number {
  const safeScrollHeight = Number.isFinite(layout.scrollHeight) ? Math.max(0, layout.scrollHeight) : 0;
  const safeClientHeight = Number.isFinite(layout.clientHeight) ? Math.max(0, layout.clientHeight) : 0;
  const maxScrollTop = Math.max(0, safeScrollHeight - safeClientHeight);

  if (maxScrollTop === 0) return 0;
  if (anchor.isAtBottom) return maxScrollTop;

  const clamp = (value: number) => Math.min(maxScrollTop, Math.max(0, value));

  if (
    anchor.anchorMessageId &&
    typeof layout.anchorElementTopInScrollSpace === 'number' &&
    Number.isFinite(layout.anchorElementTopInScrollSpace)
  ) {
    const safeOffset = Number.isFinite(anchor.anchorOffsetTop) ? anchor.anchorOffsetTop : 0;
    return clamp(layout.anchorElementTopInScrollSpace - safeOffset);
  }

  if (typeof anchor.distanceFromBottom === 'number' && Number.isFinite(anchor.distanceFromBottom) && anchor.distanceFromBottom >= 0) {
    return clamp(maxScrollTop - anchor.distanceFromBottom);
  }

  if (typeof anchor.scrollTop === 'number' && Number.isFinite(anchor.scrollTop)) {
    return clamp(anchor.scrollTop);
  }

  return maxScrollTop;
}

export function shouldAutoScrollOnNewMessage(params: {
  isSelf: boolean;
  isAtBottom: boolean;
}): boolean {
  return Boolean(params.isSelf || params.isAtBottom);
}

export function shouldPinBottomOnResize(
  savedAnchor: Pick<ChatScrollAnchor, 'isAtBottom'> | null | undefined,
  currentMetrics: Pick<ChatScrollMetrics, 'isAtBottom'>
): boolean {
  if (savedAnchor) {
    return savedAnchor.isAtBottom;
  }
  return currentMetrics.isAtBottom;
}

export function createPinnedBottomAnchor(now = Date.now()): ChatScrollAnchor {
  return {
    isAtBottom: true,
    distanceFromBottom: 0,
    anchorMessageId: null,
    anchorOffsetTop: 0,
    scrollTop: 0,
    updatedAt: now,
  };
}

function extractMessageIdFromElement(el: Element): string | null {
  const dataId = el.getAttribute('data-message-id');
  if (dataId && dataId.trim()) return dataId.trim();
  const id = el.getAttribute('id');
  if (id && id.startsWith('msg-') && id.length > 4) {
    return id.slice(4);
  }
  return null;
}

function findAnchorElement(container: HTMLElement, messageId: string): HTMLElement | null {
  if (!messageId) return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(messageId)
      : messageId.replace(/["\\]/g, '\\$&');
  const byData = container.querySelector<HTMLElement>(`[data-message-id="${escaped}"]`);
  if (byData) return byData;
  return container.querySelector<HTMLElement>(`[id="msg-${escaped}"]`);
}

export function captureChatScrollAnchor(
  container: HTMLElement | null | undefined,
  options?: { atBottomThresholdPx?: number; minScrollablePx?: number }
): ChatScrollAnchor | null {
  if (!container || !container.isConnected || container.clientHeight <= 0) {
    return null;
  }

  const metrics = computeChatScrollMetrics(
    {
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
    },
    options
  );

  if (metrics.isAtBottom) {
    return {
      isAtBottom: true,
      distanceFromBottom: 0,
      anchorMessageId: null,
      anchorOffsetTop: 0,
      scrollTop: metrics.scrollTop,
      updatedAt: Date.now(),
    };
  }

  const containerRect = container.getBoundingClientRect();
  const visibleThresholdTop = containerRect.top + 8;
  const candidates = container.querySelectorAll('[data-message-id], [id^="msg-"]');
  let anchorMessageId: string | null = null;
  let anchorOffsetTop = 0;

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (rect.bottom > visibleThresholdTop) {
      const msgId = extractMessageIdFromElement(el);
      if (msgId) {
        anchorMessageId = msgId;
        anchorOffsetTop = rect.top - containerRect.top;
        break;
      }
    }
  }

  return {
    isAtBottom: false,
    distanceFromBottom: metrics.distanceFromBottom,
    anchorMessageId,
    anchorOffsetTop,
    scrollTop: metrics.scrollTop,
    updatedAt: Date.now(),
  };
}

export function applyChatScrollAnchor(
  container: HTMLElement | null | undefined,
  anchor: ChatScrollAnchor | null | undefined
): number | null {
  if (!container || !anchor || !container.isConnected || container.clientHeight <= 0) {
    return null;
  }

  let anchorElementTopInScrollSpace: number | null = null;
  if (!anchor.isAtBottom && anchor.anchorMessageId) {
    const anchorEl = findAnchorElement(container, anchor.anchorMessageId);
    if (anchorEl) {
      const containerRect = container.getBoundingClientRect();
      const anchorRect = anchorEl.getBoundingClientRect();
      anchorElementTopInScrollSpace = anchorRect.top - containerRect.top + container.scrollTop;
    }
  }

  const targetScrollTop = resolveRestoredScrollTop(anchor, {
    scrollHeight: container.scrollHeight,
    clientHeight: container.clientHeight,
    anchorElementTopInScrollSpace,
  });

  if (Math.abs(container.scrollTop - targetScrollTop) > 1) {
    container.scrollTop = targetScrollTop;
  }
  return targetScrollTop;
}

export function scrollElementToCenterInContainer(
  container: HTMLElement | null | undefined,
  target: HTMLElement | null | undefined,
  behavior: ScrollBehavior = 'smooth'
): boolean {
  if (!container || !target) return false;
  const containerRect = container.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const targetTopInScrollSpace = targetRect.top - containerRect.top + container.scrollTop;
  const centeredTop = Math.max(
    0,
    Math.min(
      Math.max(0, container.scrollHeight - container.clientHeight),
      targetTopInScrollSpace - (container.clientHeight - targetRect.height) / 2
    )
  );
  container.scrollTo({ top: centeredTop, behavior: resolveScrollBehavior(behavior) });
  return true;
}

export interface PrependCompensationInput {
  prevScrollHeight: number;
  prevScrollTop: number;
  nextScrollHeight: number;
  nextClientHeight: number;
  currentScrollTop: number;
  anchorPrevOffsetTop?: number | null;
  anchorNextOffsetTop?: number | null;
}

/**
 * 历史消息前插后计算无视觉跳动的 scrollTop：
 * 优先使用可视区锚点元素相对视口顶部的精确位移差；若锚点不可用，则退回 scrollHeight 增量补偿。
 */
export function computePrependCompensatedScrollTop(input: PrependCompensationInput): number {
  const safeNextHeight = Number.isFinite(input.nextScrollHeight) ? Math.max(0, input.nextScrollHeight) : 0;
  const safeClientHeight = Number.isFinite(input.nextClientHeight) ? Math.max(0, input.nextClientHeight) : 0;
  const maxScrollTop = Math.max(0, safeNextHeight - safeClientHeight);
  if (maxScrollTop === 0) return 0;

  const clamp = (value: number) => Math.min(maxScrollTop, Math.max(0, value));

  if (
    typeof input.anchorPrevOffsetTop === 'number' &&
    Number.isFinite(input.anchorPrevOffsetTop) &&
    typeof input.anchorNextOffsetTop === 'number' &&
    Number.isFinite(input.anchorNextOffsetTop) &&
    Number.isFinite(input.currentScrollTop)
  ) {
    return clamp(input.currentScrollTop + (input.anchorNextOffsetTop - input.anchorPrevOffsetTop));
  }

  const safePrevHeight = Number.isFinite(input.prevScrollHeight) ? Math.max(0, input.prevScrollHeight) : 0;
  const safePrevTop = Number.isFinite(input.prevScrollTop) ? Math.max(0, input.prevScrollTop) : 0;
  return clamp(safePrevTop + (safeNextHeight - safePrevHeight));
}

export interface BottomScrollPlan {
  /** 若距离底部过远（跨越多屏未测量虚拟行），先无感瞬移到靠近底部的位置，避免 smooth 滚动中途卡顿或停偏 */
  jumpTop: number | null;
  followBehavior: ScrollBehavior;
}

export function resolveBottomScrollPlan(params: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
  preferredBehavior: ScrollBehavior;
}): BottomScrollPlan {
  const safeScrollHeight = Number.isFinite(params.scrollHeight) ? Math.max(0, params.scrollHeight) : 0;
  const safeClientHeight = Number.isFinite(params.clientHeight) ? Math.max(0, params.clientHeight) : 0;
  const maxScrollTop = Math.max(0, safeScrollHeight - safeClientHeight);
  const safeScrollTop = Number.isFinite(params.scrollTop) ? Math.min(maxScrollTop, Math.max(0, params.scrollTop)) : 0;
  const distanceFromBottom = Math.max(0, maxScrollTop - safeScrollTop);

  if (params.preferredBehavior === 'smooth' && safeClientHeight > 0 && distanceFromBottom > safeClientHeight * 2.5) {
    const jumpTop = Math.max(0, maxScrollTop - safeClientHeight * 1.4);
    return { jumpTop, followBehavior: 'smooth' };
  }

  return { jumpTop: null, followBehavior: params.preferredBehavior };
}

export interface VisibleRowAnchor {
  messageId: string;
  offsetTop: number;
}

/**
 * 在滚动容器内查找首个底部进入可视区（top >= 8px）的消息行作为无跳动锚点。
 */
export function captureFirstVisibleRowAnchor(
  container: HTMLElement | null | undefined
): VisibleRowAnchor | null {
  if (!container || !container.isConnected || container.clientHeight <= 0) {
    return null;
  }
  const containerRect = container.getBoundingClientRect();
  const visibleThresholdTop = containerRect.top + 8;
  const candidates = container.querySelectorAll<HTMLElement>('[data-message-id], [id^="msg-"]');
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (rect.bottom > visibleThresholdTop) {
      const msgId = extractMessageIdFromElement(el);
      if (msgId) {
        return {
          messageId: msgId,
          offsetTop: rect.top - containerRect.top,
        };
      }
    }
  }
  return null;
}

/**
 * 读取指定锚点消息相对滚动容器顶部的实时 offsetTop（px），若当前未挂载则返回 null。
 */
export function measureAnchorOffsetTop(
  container: HTMLElement | null | undefined,
  messageId: string | null | undefined
): number | null {
  if (!container || !messageId || !container.isConnected) return null;
  const el = findAnchorElement(container, messageId);
  if (!el) return null;
  const containerRect = container.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  return elRect.top - containerRect.top;
}


