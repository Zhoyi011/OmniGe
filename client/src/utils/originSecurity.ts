// client/src/utils/originSecurity.ts
// 严格校验 postMessage 来源域名，防止子串匹配被伪造域名（如 evil-youtube.com）绕过

export function isTrustedPostMessageOrigin(
  origin: string,
  allowedDomains: readonly string[]
): boolean {
  if (!origin || typeof origin !== 'string') return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();
    return allowedDomains.some((rawDomain) => {
      const domain = rawDomain.toLowerCase().trim().replace(/^\.+/, '');
      if (!domain) return false;
      return hostname === domain || hostname.endsWith(`.${domain}`);
    });
  } catch {
    return false;
  }
}
