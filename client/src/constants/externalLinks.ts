// client/src/constants/externalLinks.ts
export const MOXIANGGE_URL = 'https://moxiangge.ai.studio';

export const MOXIANGGE_META = {
  name: '墨香阁',
  badge: '独立旗舰版',
  shortBadge: '创作站',
  url: MOXIANGGE_URL,
  description: '已独立升级为「墨香阁」创作站，畅享沉浸式连载阅读与灵感共创',
} as const;

export function buildSafeExternalUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getSafeOpenWindowArgs(
  rawUrl: string
): [string, '_blank', 'noopener,noreferrer'] | null {
  const safeUrl = buildSafeExternalUrl(rawUrl);
  if (!safeUrl) return null;
  return [safeUrl, '_blank', 'noopener,noreferrer'];
}

export function openExternalApp(
  rawUrl: string = MOXIANGGE_URL,
  opener?: (url: string, target?: string, features?: string) => unknown
): boolean {
  const args = getSafeOpenWindowArgs(rawUrl);
  if (!args) return false;
  const openFn =
    opener ||
    (typeof window !== 'undefined' && typeof window.open === 'function'
      ? window.open.bind(window)
      : null);
  if (!openFn) return false;
  openFn(args[0], args[1], args[2]);
  return true;
}

export function openMoXiangGe(): boolean {
  return openExternalApp(MOXIANGGE_URL);
}
