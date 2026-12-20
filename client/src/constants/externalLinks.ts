// client/src/constants/externalLinks.ts
export const MOXIANGGE_URL = 'https://moxiangge.ai.studio';

export const MOXIANGGE_META = {
  name: '墨香阁',
  badge: '独立旗舰版',
  shortBadge: '创作站',
  url: MOXIANGGE_URL,
  description: '已独立升级为「墨香阁」创作站，畅享沉浸式连载阅读与灵感共创',
} as const;

export const TRUSTED_CUSTOM_SCHEMES = [
  'omnige',
  'wanwuge',
  'moxiangge',
  'com.omnige.app',
] as const;

export type TrustedCustomScheme = (typeof TRUSTED_CUSTOM_SCHEMES)[number];

const CUSTOM_SCHEME_SET = new Set<string>(TRUSTED_CUSTOM_SCHEMES);

export function hasExplicitUrlScheme(rawUrl: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl.trim());
}

export function extractUrlScheme(rawUrl: string): string | null {
  const match = rawUrl.trim().match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  return match ? match[1].toLowerCase() : null;
}

export function isTrustedCustomSchemeUrl(
  rawUrl: string,
  allowedSchemes: readonly string[] = TRUSTED_CUSTOM_SCHEMES
): boolean {
  return buildSafeCustomSchemeUrl(rawUrl, allowedSchemes) !== null;
}

export function buildSafeCustomSchemeUrl(
  rawUrl: string,
  allowedSchemes: readonly string[] = TRUSTED_CUSTOM_SCHEMES
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s\r\n\0]/.test(trimmed)) return null;

  const scheme = extractUrlScheme(trimmed);
  if (!scheme) return null;

  const allowedSet =
    allowedSchemes === TRUSTED_CUSTOM_SCHEMES
      ? CUSTOM_SCHEME_SET
      : new Set(allowedSchemes.map((s) => s.toLowerCase()));

  if (!allowedSet.has(scheme)) return null;

  // 要求格式为 scheme://... 且禁止控制/脚本注入字符
  const prefix = `${scheme}://`;
  if (!trimmed.toLowerCase().startsWith(prefix)) return null;
  if (trimmed.length <= prefix.length) return null;

  try {
    // 使用标准 URL 解析器验证结构合法性
    const parsed = new URL(trimmed);
    if (parsed.protocol.replace(/:$/, '').toLowerCase() !== scheme) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function buildSafeNavigationUrl(
  rawUrl: string,
  options?: { allowCustomSchemes?: readonly string[] }
): { url: string; isCustomScheme: boolean } | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;

  if (hasExplicitUrlScheme(trimmed)) {
    const scheme = extractUrlScheme(trimmed);
    if (scheme === 'https' || scheme === 'http') {
      const safeHttp = buildSafeExternalUrl(trimmed);
      return safeHttp ? { url: safeHttp, isCustomScheme: false } : null;
    }
    const safeCustom = buildSafeCustomSchemeUrl(
      trimmed,
      options?.allowCustomSchemes ?? TRUSTED_CUSTOM_SCHEMES
    );
    return safeCustom ? { url: safeCustom, isCustomScheme: true } : null;
  }

  // 无显式协议的域名输入默认按 https:// 补全
  const safeHttp = buildSafeExternalUrl(`https://${trimmed}`);
  return safeHttp ? { url: safeHttp, isCustomScheme: false } : null;
}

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

export interface OpenWindowResult {
  opened: boolean;
  blocked: boolean;
  url: string | null;
  usedFallback?: boolean;
}

export interface WindowLikeHandle {
  opener?: unknown;
  closed?: boolean;
}

/**
 * 在 Web/PWA 中安全打开新标签页并准确检测弹窗拦截：
 * 避免直接传 'noopener' 给 window.open() 导致浏览器按规范恒返回 null 而误报拦截；
 * 改为先打开再立即置空 handle.opener = null。
 */
export function openExternalUrlSafely(
  rawUrl: string,
  opener?: (url: string, target?: string) => WindowLikeHandle | null | undefined,
  anchorFallback?: (safeUrl: string) => void
): OpenWindowResult {
  const safeUrl = buildSafeExternalUrl(rawUrl);
  if (!safeUrl) {
    return { opened: false, blocked: false, url: null };
  }

  const openFn =
    opener ||
    (typeof window !== 'undefined' && typeof window.open === 'function'
      ? ((url: string, target?: string) => window.open(url, target))
      : null);

  if (!openFn) {
    if (anchorFallback) {
      try {
        anchorFallback(safeUrl);
        return { opened: true, blocked: false, url: safeUrl, usedFallback: true };
      } catch {
        return { opened: false, blocked: true, url: safeUrl };
      }
    }
    return { opened: false, blocked: true, url: safeUrl };
  }

  try {
    const popup = openFn(safeUrl, '_blank');
    if (popup && typeof popup === 'object') {
      try {
        popup.opener = null;
      } catch {
        // ignore cross-origin opener assignment restriction
      }
      if (popup.closed) {
        return { opened: false, blocked: true, url: safeUrl };
      }
      return { opened: true, blocked: false, url: safeUrl };
    }
    return { opened: false, blocked: true, url: safeUrl };
  } catch {
    if (anchorFallback) {
      try {
        anchorFallback(safeUrl);
        return { opened: true, blocked: false, url: safeUrl, usedFallback: true };
      } catch {
        return { opened: false, blocked: true, url: safeUrl };
      }
    }
    return { opened: false, blocked: true, url: safeUrl };
  }
}

export function triggerSafeAnchorOpen(safeUrl: string): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = safeUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function openExternalApp(
  rawUrl: string = MOXIANGGE_URL,
  opener?: (url: string, target?: string, features?: string) => unknown
): boolean {
  const result = openExternalUrlSafely(
    rawUrl,
    opener
      ? (url, target) => opener(url, target) as WindowLikeHandle | null | undefined
      : undefined,
    triggerSafeAnchorOpen
  );
  return result.opened;
}

export function openMoXiangGe(): boolean {
  return openExternalApp(MOXIANGGE_URL);
}
