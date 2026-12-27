// client/src/utils/cardMotion.ts
// 统一卡片容器进入渐显与微缩放动画配置（仅动画 opacity / transform 合成层属性）

export const CARD_ENTRANCE_EASE: readonly [number, number, number, number] = [0.16, 1, 0.3, 1];

export const CARD_VIEWPORT_CONFIG = {
  once: true,
  amount: 'some' as const,
};

export interface CardMotionSpec {
  initial: { opacity: number; y: number; scale: number };
  visible: { opacity: number; y: number; scale: number };
  duration: number;
  delay: number;
}

export interface CardMotionOptions {
  index?: number;
  step?: number;
  maxDelay?: number;
  y?: number;
  scale?: number;
  duration?: number;
  baseDelay?: number;
}

/**
 * 计算平滑且有上限的错峰延迟，避免列表靠后的卡片等待过久。
 */
export function getCardStaggerDelay(
  index: number,
  step = 0.06,
  maxDelay = 0.3,
  baseDelay = 0
): number {
  const safeIndex = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0;
  const safeMax = Number.isFinite(maxDelay) && maxDelay >= 0 ? maxDelay : 0.3;
  const safeBase = Number.isFinite(baseDelay) && baseDelay >= 0 ? baseDelay : 0;
  const raw = Math.min(safeIndex * safeStep, safeMax) + safeBase;
  return Number(raw.toFixed(3));
}

/**
 * 生成标准卡片进入渐显与微缩放参数（initial -> animate / whileInView）。
 */
export function buildCardEntranceMotion(options: CardMotionOptions = {}): CardMotionSpec {
  const y = options.y ?? 18;
  const scale = options.scale ?? 0.965;
  const duration = options.duration ?? 0.42;
  const delay = getCardStaggerDelay(
    options.index ?? 0,
    options.step ?? 0.06,
    options.maxDelay ?? 0.3,
    options.baseDelay ?? 0
  );

  return {
    initial: { opacity: 0, y, scale },
    visible: { opacity: 1, y: 0, scale: 1 },
    duration,
    delay,
  };
}

/**
 * 为 Framer Motion 直接展开的 mount 入场 props（首屏主卡片 / 登录主卡片）。
 */
export function createCardMountMotionProps(options: CardMotionOptions = {}) {
  const spec = buildCardEntranceMotion({
    duration: 0.45,
    scale: 0.96,
    y: 18,
    ...options,
  });
  return {
    initial: spec.initial,
    animate: spec.visible,
    transition: {
      duration: spec.duration,
      delay: spec.delay,
      ease: CARD_ENTRANCE_EASE,
    },
  };
}

/**
 * 为 Framer Motion 直接展开的 scroll-in-view 入场 props（LandingPage 分区卡片）。
 */
export function createCardScrollMotionProps(options: CardMotionOptions = {}) {
  const spec = buildCardEntranceMotion({
    duration: 0.42,
    scale: 0.965,
    y: 20,
    ...options,
  });
  return {
    initial: spec.initial,
    whileInView: spec.visible,
    viewport: CARD_VIEWPORT_CONFIG,
    transition: {
      duration: spec.duration,
      delay: spec.delay,
      ease: CARD_ENTRANCE_EASE,
    },
  };
}

/**
 * 卡片内层提示条 / 折叠面板（如公告、OAuth 状态卡、PWA 教程）的轻盈展开参数。
 */
export function createSubCardMotionProps(options: CardMotionOptions = {}) {
  const spec = buildCardEntranceMotion({
    duration: 0.28,
    scale: 0.98,
    y: 10,
    ...options,
  });
  return {
    initial: spec.initial,
    animate: spec.visible,
    exit: { opacity: 0, y: Math.max(6, Math.round(spec.initial.y * 0.6)), scale: spec.initial.scale },
    transition: {
      duration: spec.duration,
      delay: spec.delay,
      ease: CARD_ENTRANCE_EASE,
    },
  };
}
