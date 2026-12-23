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
