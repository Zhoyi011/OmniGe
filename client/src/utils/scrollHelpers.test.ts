// client/src/utils/scrollHelpers.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prefersReducedMotion,
  resolveScrollBehavior,
  scrollAppToTop,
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
