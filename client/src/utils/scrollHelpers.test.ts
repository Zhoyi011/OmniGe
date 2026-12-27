// client/src/utils/scrollHelpers.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_AT_BOTTOM_THRESHOLD_PX,
  computeChatScrollMetrics,
  computePrependCompensatedScrollTop,
  createPinnedBottomAnchor,
  prefersReducedMotion,
  resolveBottomScrollPlan,
  resolveRestoredScrollTop,
  resolveScrollBehavior,
  scrollAppToTop,
  shouldAutoScrollOnNewMessage,
  shouldPinBottomOnResize,
} from './scrollHelpers.ts';

function createMockWindow(reduced: boolean) {
  const calls: Array<ScrollToOptions | undefined> = [];
  return {
    calls,
    win: {
      matchMedia: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
      }),
      scrollTo: (opts?: ScrollToOptions) => {
        calls.push(opts);
      },
    } as unknown as Pick<Window, 'matchMedia' | 'scrollTo'>,
  };
}

test('prefersReducedMotion and resolveScrollBehavior honor reduced motion preference', () => {
  const reduced = createMockWindow(true);
  const normal = createMockWindow(false);

  assert.equal(prefersReducedMotion(reduced.win), true);
  assert.equal(prefersReducedMotion(normal.win), false);
  assert.equal(resolveScrollBehavior('smooth', reduced.win), 'auto');
  assert.equal(resolveScrollBehavior('smooth', normal.win), 'smooth');
  assert.equal(resolveScrollBehavior('auto', normal.win), 'auto');
});

test('scrollAppToTop targets #root when present and skips window fallback', () => {
  const rootCalls: ScrollToOptions[] = [];
  const doc = {
    getElementById: (id: string) =>
      id === 'root'
        ? ({
            scrollTop: 120,
            scrollTo: (opts: ScrollToOptions) => rootCalls.push(opts),
          } as unknown as HTMLElement)
        : null,
  };
  const { win, calls: winCalls } = createMockWindow(false);

  scrollAppToTop({ behavior: 'smooth', onlyIfScrolled: true, doc, win });
  assert.deepEqual(rootCalls, [{ top: 0, behavior: 'smooth' }]);
  assert.equal(winCalls.length, 0);
});

test('scrollAppToTop skips scrolling when onlyIfScrolled is true and #root is already at top', () => {
  const rootCalls: ScrollToOptions[] = [];
  const doc = {
    getElementById: (id: string) =>
      id === 'root'
        ? ({
            scrollTop: 0,
            scrollTo: (opts: ScrollToOptions) => rootCalls.push(opts),
          } as unknown as HTMLElement)
        : null,
  };
  const { win, calls: winCalls } = createMockWindow(false);

  scrollAppToTop({ behavior: 'auto', onlyIfScrolled: true, doc, win });
  assert.equal(rootCalls.length, 0);
  assert.equal(winCalls.length, 0);
});

test('scrollAppToTop falls back to window when #root is absent and downgrades smooth under reduced motion', () => {
  const doc = { getElementById: () => null };
  const { win, calls: winCalls } = createMockWindow(true);

  scrollAppToTop({ behavior: 'smooth', doc, win });
  assert.deepEqual(winCalls, [{ top: 0, behavior: 'auto' }]);
});

test('computeChatScrollMetrics unifies isAtBottom and showScrollToBottom across all viewport sizes', () => {
  // 短列表不可滚动：始终视为贴底，不显示回到底部按钮
  const shortMetrics = computeChatScrollMetrics({
    scrollTop: 0,
    scrollHeight: 400,
    clientHeight: 500,
  });
  assert.equal(shortMetrics.canScroll, false);
  assert.equal(shortMetrics.isAtBottom, true);
  assert.equal(shortMetrics.showScrollToBottom, false);

  // 距离底部 80px（<= 120px）：视为贴底，不显示按钮
  const nearBottom = computeChatScrollMetrics({
    scrollTop: 1420,
    scrollHeight: 2000,
    clientHeight: 500,
  });
  assert.equal(nearBottom.distanceFromBottom, 80);
  assert.equal(nearBottom.isAtBottom, true);
  assert.equal(nearBottom.showScrollToBottom, false);

  // 距离底部 180px（超过统一阈值 120px）：旧逻辑 >300 会漏显示，现应立即显示
  const midScroll = computeChatScrollMetrics({
    scrollTop: 1320,
    scrollHeight: 2000,
    clientHeight: 500,
  });
  assert.equal(midScroll.distanceFromBottom, 180);
  assert.equal(midScroll.isAtBottom, false);
  assert.equal(midScroll.showScrollToBottom, true);
  assert.equal(CHAT_AT_BOTTOM_THRESHOLD_PX, 120);

  // 模拟重挂载/缩放后掉到 scrollTop = 0：必须正确识别不在底部并显示回到底部按钮
  const resetToTop = computeChatScrollMetrics({
    scrollTop: 0,
    scrollHeight: 2000,
    clientHeight: 500,
  });
  assert.equal(resetToTop.isAtBottom, false);
  assert.equal(resetToTop.showScrollToBottom, true);
});

test('resolveRestoredScrollTop pins bottom, anchors visible message, and falls back without jumping to 0', () => {
  // 贴底状态在软键盘弹出/窗口缩小时始终紧贴新底部
  const bottomAnchor = createPinnedBottomAnchor(100);
  assert.equal(
    resolveRestoredScrollTop(bottomAnchor, {
      scrollHeight: 2400,
      clientHeight: 420,
    }),
    1980
  );

  // 历史阅读状态：宽窄变化引起消息换行后，按锚点消息相对偏移精准稳住视口
  const historyAnchor = {
    isAtBottom: false,
    distanceFromBottom: 900,
    anchorMessageId: 'msg-42',
    anchorOffsetTop: 24,
    scrollTop: 600,
    updatedAt: 200,
  };
  assert.equal(
    resolveRestoredScrollTop(historyAnchor, {
      scrollHeight: 2600,
      clientHeight: 500,
      anchorElementTopInScrollSpace: 1124,
    }),
    1100
  );

  // 锚点 DOM 暂不可见时按 distanceFromBottom 恢复，绝不跳到 0
  assert.equal(
    resolveRestoredScrollTop(historyAnchor, {
      scrollHeight: 2400,
      clientHeight: 500,
      anchorElementTopInScrollSpace: null,
    }),
    1000
  );

  // 不可滚动时安全归零
  assert.equal(
    resolveRestoredScrollTop(historyAnchor, {
      scrollHeight: 400,
      clientHeight: 500,
    }),
    0
  );
});

test('shouldAutoScrollOnNewMessage and shouldPinBottomOnResize enforce consistent rules', () => {
  assert.equal(shouldAutoScrollOnNewMessage({ isSelf: true, isAtBottom: false }), true);
  assert.equal(shouldAutoScrollOnNewMessage({ isSelf: false, isAtBottom: true }), true);
  assert.equal(shouldAutoScrollOnNewMessage({ isSelf: false, isAtBottom: false }), false);

  assert.equal(shouldPinBottomOnResize({ isAtBottom: true }, { isAtBottom: false }), true);
  assert.equal(shouldPinBottomOnResize({ isAtBottom: false }, { isAtBottom: true }), false);
  assert.equal(shouldPinBottomOnResize(null, { isAtBottom: true }), true);
});

test('computePrependCompensatedScrollTop prefers DOM anchor offset delta and falls back to scrollHeight delta', () => {
  // 锚点元素从相对顶部 18px 偏移到 1218px，精确补偿 +1200px
  assert.equal(
    computePrependCompensatedScrollTop({
      prevScrollHeight: 2000,
      prevScrollTop: 40,
      nextScrollHeight: 3500,
      nextClientHeight: 600,
      currentScrollTop: 40,
      anchorPrevOffsetTop: 18,
      anchorNextOffsetTop: 1218,
    }),
    1240
  );

  // 锚点元素缺失时退回 scrollHeight 增量补偿并按最大可滚动范围裁剪
  assert.equal(
    computePrependCompensatedScrollTop({
      prevScrollHeight: 2000,
      prevScrollTop: 60,
      nextScrollHeight: 3200,
      nextClientHeight: 600,
      currentScrollTop: 60,
      anchorPrevOffsetTop: null,
      anchorNextOffsetTop: null,
    }),
    1260
  );

  // 不可滚动时安全归零
  assert.equal(
    computePrependCompensatedScrollTop({
      prevScrollHeight: 400,
      prevScrollTop: 0,
      nextScrollHeight: 500,
      nextClientHeight: 600,
      currentScrollTop: 0,
    }),
    0
  );
});

test('resolveBottomScrollPlan pre-jumps near bottom when far away on smooth scroll', () => {
  // 距离底部 > 2.5 屏时先无感瞬移到距底部 1.4 屏位置再平滑收尾
  const far = resolveBottomScrollPlan({
    scrollHeight: 6000,
    scrollTop: 500,
    clientHeight: 600,
    preferredBehavior: 'smooth',
  });
  assert.equal(far.jumpTop, 6000 - 600 - 600 * 1.4);
  assert.equal(far.followBehavior, 'smooth');

  // 距离底部较近时直接平滑滚动
  const near = resolveBottomScrollPlan({
    scrollHeight: 2000,
    scrollTop: 900,
    clientHeight: 600,
    preferredBehavior: 'smooth',
  });
  assert.equal(near.jumpTop, null);
  assert.equal(near.followBehavior, 'smooth');

  // auto 模式不额外拆分
  const instant = resolveBottomScrollPlan({
    scrollHeight: 6000,
    scrollTop: 500,
    clientHeight: 600,
    preferredBehavior: 'auto',
  });
  assert.equal(instant.jumpTop, null);
  assert.equal(instant.followBehavior, 'auto');
});
