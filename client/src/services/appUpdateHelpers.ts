// client/src/services/appUpdateHelpers.ts
// 纯函数模块：语义化版本解析与比对、Android versionCode 判断、version.json 规范化、
// 防缓存 URL 构造、防骚扰规则（跳过/稍后/强制更新）及多端更新动作解析。

import type { OperatingSystem, RuntimePlatform } from '../utils/platform';

export interface ReleaseAssetMap {
  apk?: string;
  exe?: string;
  appImage?: string;
  deb?: string;
  dmg?: string;
  macos?: string;
  versionJson?: string;
}

export interface VersionUrlMap {
  web?: string;
  android?: string;
  windows?: string;
  linux?: string;
  linuxAppImage?: string;
  linuxDeb?: string;
  macos?: string;
}

export interface VersionJsonPayload {
  version: string;
  versionCode?: number | string;
  tag?: string;
  buildId?: string;
  builtAt?: string;
  publishedAt?: string;
  releaseNotes?: string | string[];
  notes?: string | string[];
  devNote?: string;
  forceUpdate?: boolean;
  webUrl?: string;
  releasePageUrl?: string;
  urls?: Partial<Record<'web' | 'android' | 'windows' | 'linux' | 'linuxAppImage' | 'linuxDeb' | 'macos', string>>;
  downloads?: {
    web?: string;
    android?: string;
    windows?: string;
    linux?: string;
    linuxAppImage?: string;
    linuxDeb?: string;
    macos?: string;
    webDist?: string;
  };
}

export interface NormalizedVersionManifest {
  version: string;
  versionCode?: number;
  tag?: string;
  buildId?: string;
  builtAt?: string;
  publishedAt?: string;
  releaseNotes?: string;
  releaseNotesList: string[];
  devNote?: string;
  forceUpdate: boolean;
  webUrl?: string;
  releasePageUrl?: string;
  urls: VersionUrlMap;
}

export type UpdateCheckStatus =
  | 'unconfigured'
  | 'up-to-date'
  | 'update-available'
  | 'error';

export type UpdateCheckSource = 'version-json' | 'github-release' | 'same-origin' | 'none';

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  source?: UpdateCheckSource;
  currentVersion: string;
  currentVersionCode?: number;
  currentBuildId?: string;
  latestVersion?: string;
  latestVersionCode?: number;
  latestBuildId?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  releaseNotesList?: string[];
  devNote?: string;
  publishedAt?: string;
  forceUpdate?: boolean;
  platform: RuntimePlatform;
  os: OperatingSystem;
  webAppUrl: string;
  assets: ReleaseAssetMap;
  urls?: VersionUrlMap;
  errorMessage?: string;
}

export interface ParsedSemver {
  core: number[];
  prerelease: Array<number | string>;
  build?: string;
  raw: string;
}

export interface PlatformUpdateAction {
  kind: 'web-reload' | 'android-download' | 'desktop-download' | 'open-release';
  primaryLabel: string;
  primaryUrl?: string;
  secondaryLabel?: string;
  secondaryUrl?: string;
  guideText: string;
  copyUrl?: string;
}

export const DEFAULT_UPDATE_SNOOZE_MS = 4 * 60 * 60 * 1000; // 4 小时会话内短期冷却
export const UPDATE_CHECK_TIMEOUT_MS = 9000;
export const VERSION_JSON_FETCH_TIMEOUT_MS = 6000;
export const AUTO_UPDATE_CHECK_DELAY_MS = 2500;

export function normalizeVersion(version: string): string {
  return String(version || '').trim().replace(/^v/i, '').trim();
}

export function formatDisplayVersion(version: string): string {
  const clean = normalizeVersion(version);
  return clean ? `v${clean}` : '';
}

export function parsePositiveInt(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }
  return null;
}

/**
 * 与 Android 打包脚本保持一致的基线 versionCode 计算：major * 10000 + minor * 100 + patch
 */
export function computeVersionCodeFromSemver(version: string): number {
  const parsed = parseSemver(version);
  if (!parsed) return 0;
  const major = parsed.core[0] ?? 0;
  const minor = parsed.core[1] ?? 0;
  const patch = parsed.core[2] ?? 0;
  return major * 10000 + minor * 100 + patch;
}

/**
 * 解析 SemVer 2.0.0 版本号（兼容两位/三位及以上数字、预发布后缀与 +build 元数据）
 */
export function parseSemver(version: string): ParsedSemver | null {
  const normalized = normalizeVersion(version);
  if (!normalized) return null;

  const plusIdx = normalized.indexOf('+');
  const withoutBuild = plusIdx >= 0 ? normalized.slice(0, plusIdx) : normalized;
  const build = plusIdx >= 0 ? normalized.slice(plusIdx + 1) : undefined;

  const dashIdx = withoutBuild.indexOf('-');
  const corePart = dashIdx >= 0 ? withoutBuild.slice(0, dashIdx) : withoutBuild;
  const prePart = dashIdx >= 0 ? withoutBuild.slice(dashIdx + 1) : '';

  if (!corePart || !/^\d+(?:\.\d+)*$/.test(corePart)) {
    return null;
  }

  const core = corePart.split('.').map((seg) => Number.parseInt(seg, 10));
  if (core.some((num) => !Number.isFinite(num) || num < 0)) {
    return null;
  }

  const prerelease: Array<number | string> = prePart
    ? prePart
        .split('.')
        .filter((token) => token.length > 0)
        .map((token) => (/^\d+$/.test(token) ? Number.parseInt(token, 10) : token))
    : [];

  return {
    core,
    prerelease,
    build,
    raw: normalized,
  };
}

/**
 * 严格遵循 SemVer 2.0.0 规则的语义化版本号比较：
 * a > b 返回 1；a < b 返回 -1；相等返回 0。
 * 示例：
 * - 1.10.0 > 1.2.0
 * - 1.2.10 > 1.2.2
 * - 1.0.0-alpha < 1.0.0-alpha.1 < 1.0.0-beta.2 < 1.0.0-beta.10 < 1.0.0-rc.1 < 1.0.0
 */
export function compareSemver(a: string, b: string): number {
  const parsedA = parseSemver(a);
  const parsedB = parseSemver(b);

  if (!parsedA && !parsedB) {
    const normA = normalizeVersion(a);
    const normB = normalizeVersion(b);
    if (normA === normB) return 0;
    return normA.localeCompare(normB) > 0 ? 1 : -1;
  }
  if (!parsedA) return -1;
  if (!parsedB) return 1;

  const maxCoreLen = Math.max(parsedA.core.length, parsedB.core.length, 3);
  for (let i = 0; i < maxCoreLen; i += 1) {
    const numA = parsedA.core[i] ?? 0;
    const numB = parsedB.core[i] ?? 0;
    if (numA > numB) return 1;
    if (numA < numB) return -1;
  }

  const preA = parsedA.prerelease;
  const preB = parsedB.prerelease;

  // 正式版优先级高于同核心号的预发布版本
  if (preA.length === 0 && preB.length === 0) return 0;
  if (preA.length === 0) return 1;
  if (preB.length === 0) return -1;

  const maxPreLen = Math.max(preA.length, preB.length);
  for (let i = 0; i < maxPreLen; i += 1) {
    const idA = preA[i];
    const idB = preB[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;

    const aIsNum = typeof idA === 'number';
    const bIsNum = typeof idB === 'number';

    if (aIsNum && bIsNum) {
      return idA > idB ? 1 : -1;
    }
    // SemVer 2.0.0：纯数字标识优先级低于字母/混合标识
    if (aIsNum && !bIsNum) return -1;
    if (!aIsNum && bIsNum) return 1;

    const strA = String(idA);
    const strB = String(idB);
    return strA > strB ? 1 : -1;
  }

  return 0;
}

/**
 * 判断远端版本是否明确高于当前运行版本。
 * 在 Android 端若双方都存在正整数 versionCode，优先比对 versionCode；
 * 仅当 versionCode 相等或缺失时回退语义化版本号比对。
 */
export function isUpdateAvailable(params: {
  currentVersion: string;
  latestVersion: string;
  currentVersionCode?: number | null;
  latestVersionCode?: number | null;
  isAndroid: boolean;
}): boolean {
  const curCode = parsePositiveInt(params.currentVersionCode);
  const latCode = parsePositiveInt(params.latestVersionCode);

  if (params.isAndroid && curCode !== null && latCode !== null) {
    if (latCode > curCode) return true;
    if (latCode < curCode) return false;
  }

  return compareSemver(params.latestVersion, params.currentVersion) > 0;
}

export function sanitizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\r\n\0]/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * 解析 version.json 检查地址：兼容完整 HTTP(S) URL 与同源相对路径（如 /version.json）。
 */
export function resolveVersionCheckUrl(raw: unknown, baseOrigin?: string): string | undefined {
  const direct = sanitizeHttpUrl(raw);
  if (direct) return direct;
  if (typeof raw !== 'string' || !baseOrigin) return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || /[\s\r\n\0]/.test(trimmed)) {
    return undefined;
  }
  try {
    const resolved = new URL(trimmed, baseOrigin);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
      return undefined;
    }
    return resolved.toString();
  } catch {
    return undefined;
  }
}

const RESERVED_GITHUB_OWNERS = new Set([
  'settings',
  'orgs',
  'topics',
  'explore',
  'marketplace',
  'sponsors',
  'features',
  'enterprise',
  'login',
  'signup',
  'notifications',
  'pulls',
  'issues',
  'about',
  'pricing',
]);

/**
 * 从 GitHub Release / 仓库 / API URL 中提取 owner/repo（例如 Zhoyi011/OmniGe）。
 */
export function extractGitHubRepoFromUrl(rawUrl: unknown): string {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return '';
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);

    if (host === 'api.github.com') {
      if (segments[0] === 'repos' && segments[1] && segments[2]) {
        return `${segments[1]}/${segments[2].replace(/\.git$/i, '')}`;
      }
      return '';
    }

    if (host === 'github.com' || host === 'www.github.com') {
      if (segments.length >= 2) {
        const owner = segments[0];
        const repo = segments[1].replace(/\.git$/i, '');
        if (!RESERVED_GITHUB_OWNERS.has(owner.toLowerCase()) && owner && repo) {
          return `${owner}/${repo}`;
        }
      }
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * 判断目标 URL 是否为 GitHub Release 下载/重定向地址且属于跨域请求。
 * github.com/.../releases/(latest/)?download/... 会 302 重定向到 release-assets.githubusercontent.com，
 * 且响应缺少 CORS 头，浏览器 / WebView 中直接 fetch 必定触发 CORS 拦截与 ERR_FAILED 302 报错。
 */
export function isCrossOriginGitHubReleaseDownloadUrl(
  rawUrl: unknown,
  currentOrigin?: string
): boolean {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    if (currentOrigin) {
      try {
        if (new URL(currentOrigin).origin === parsed.origin) {
          return false;
        }
      } catch {
        // ignore invalid currentOrigin
      }
    }

    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (
      host === 'release-assets.githubusercontent.com' ||
      host.endsWith('.release-assets.githubusercontent.com') ||
      host === 'objects.githubusercontent.com'
    ) {
      return true;
    }

    if (host === 'github.com' || host === 'www.github.com') {
      return /^\/[^/]+\/[^/]+\/releases\/(?:latest\/download|download|tag)\b/i.test(path) ||
        /^\/[^/]+\/[^/]+\/releases\/?$/i.test(path);
    }

    return false;
  } catch {
    return false;
  }
}

export function normalizeReleaseNotes(raw: unknown): { text?: string; list: string[] } {
  if (Array.isArray(raw)) {
    const list = raw
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0);
    return {
      text: list.length > 0 ? list.map((line) => `- ${line}`).join('\n') : undefined,
      list,
    };
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { text: undefined, list: [] };

    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const bulletLines = lines
      .filter((line) => /^[-*•]\s+/.test(line) || /^\d+[.)]\s+/.test(line))
      .map((line) => line.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '').trim())
      .filter(Boolean);

    return {
      text: trimmed,
      list: bulletLines.length >= 2 ? bulletLines : lines.length > 1 ? lines.map((l) => l.replace(/^[-*•]\s+/, '').trim()) : [],
    };
  }

  return { text: undefined, list: [] };
}

/**
 * 安全解析并规范化远端 version.json 内容（兼容旧版 notes/downloads 与新版 releaseNotes/urls/forceUpdate/versionCode）
 */
export function parseVersionJsonManifest(raw: unknown): NormalizedVersionManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  const rawVersion =
    typeof obj.version === 'string' && obj.version.trim()
      ? obj.version
      : typeof obj.tag === 'string' && obj.tag.trim()
      ? obj.tag
      : '';

  const version = normalizeVersion(rawVersion);
  if (!version || !parseSemver(version)) {
    return null;
  }

  const versionCode = parsePositiveInt(obj.versionCode) ?? undefined;
  const tag = typeof obj.tag === 'string' && obj.tag.trim() ? obj.tag.trim() : undefined;
  const buildId =
    typeof obj.buildId === 'string' && obj.buildId.trim() ? obj.buildId.trim() : undefined;
  const builtAt =
    typeof obj.builtAt === 'string' && obj.builtAt.trim() ? obj.builtAt.trim() : undefined;
  const publishedAt =
    typeof obj.publishedAt === 'string' && obj.publishedAt.trim()
      ? obj.publishedAt.trim()
      : undefined;

  const { text: releaseNotes, list: releaseNotesList } = normalizeReleaseNotes(
    obj.releaseNotes ?? obj.notes
  );
  const devNote =
    typeof obj.devNote === 'string' && obj.devNote.trim()
      ? obj.devNote.trim()
      : undefined;

  const forceUpdate = obj.forceUpdate === true;
  const webUrl = sanitizeHttpUrl(obj.webUrl);
  const releasePageUrl = sanitizeHttpUrl(obj.releasePageUrl ?? obj.releaseUrl);

  const rawUrls =
    obj.urls && typeof obj.urls === 'object' && !Array.isArray(obj.urls)
      ? (obj.urls as Record<string, unknown>)
      : {};
  const rawDownloads =
    obj.downloads && typeof obj.downloads === 'object' && !Array.isArray(obj.downloads)
      ? (obj.downloads as Record<string, unknown>)
      : {};

  const linuxAppImage = sanitizeHttpUrl(rawUrls.linuxAppImage) ?? sanitizeHttpUrl(rawDownloads.linuxAppImage);
  const linuxDeb = sanitizeHttpUrl(rawUrls.linuxDeb) ?? sanitizeHttpUrl(rawDownloads.linuxDeb);
  const linuxPrimary =
    sanitizeHttpUrl(rawUrls.linux) ??
    sanitizeHttpUrl(rawDownloads.linux) ??
    linuxAppImage ??
    linuxDeb;

  const urls: VersionUrlMap = {
    web: sanitizeHttpUrl(rawUrls.web) ?? sanitizeHttpUrl(rawDownloads.web) ?? webUrl,
    android: sanitizeHttpUrl(rawUrls.android) ?? sanitizeHttpUrl(rawDownloads.android),
    windows: sanitizeHttpUrl(rawUrls.windows) ?? sanitizeHttpUrl(rawDownloads.windows),
    linux: linuxPrimary,
    linuxAppImage,
    linuxDeb,
    macos: sanitizeHttpUrl(rawUrls.macos) ?? sanitizeHttpUrl(rawDownloads.macos),
  };

  return {
    version,
    versionCode,
    tag,
    buildId,
    builtAt,
    publishedAt,
    releaseNotes,
    releaseNotesList,
    devNote,
    forceUpdate,
    webUrl,
    releasePageUrl,
    urls,
  };
}

/**
 * 为远端请求 URL 追加防缓存时间戳参数，安全保留已有 query 与 hash。
 */
export function buildCacheBustedUrl(rawUrl: string, nonce: number | string = Date.now()): string {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return rawUrl;
  const parsed = new URL(safe);
  parsed.searchParams.set('_t', String(nonce));
  return parsed.toString();
}

export function shouldAutoPresentUpdatePrompt(params: {
  result: Pick<UpdateCheckResult, 'status' | 'latestVersion' | 'forceUpdate'>;
  isManual: boolean;
  skippedVersions: readonly string[];
  snoozedVersions: Record<string, number>;
  now?: number;
}): boolean {
  if (params.result.status !== 'update-available' || !params.result.latestVersion) {
    return false;
  }

  // 用户手动点击检查更新 或 强制更新：忽略跳过/稍后再说记录
  if (params.isManual || params.result.forceUpdate === true) {
    return true;
  }

  const normalizedLatest = normalizeVersion(params.result.latestVersion);
  const skippedSet = new Set(params.skippedVersions.map(normalizeVersion));
  if (skippedSet.has(normalizedLatest)) {
    return false;
  }

  const now = params.now ?? Date.now();
  const snoozeUntil = params.snoozedVersions[normalizedLatest];
  if (typeof snoozeUntil === 'number' && Number.isFinite(snoozeUntil) && now < snoozeUntil) {
    return false;
  }

  return true;
}

export function parseSkippedVersionsStorage(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Set<string>();
    for (const item of parsed) {
      if (typeof item === 'string') {
        const clean = normalizeVersion(item);
        if (clean) unique.add(clean);
      }
    }
    return Array.from(unique);
  } catch {
    return [];
  }
}

export function parseSnoozedVersionsStorage(
  raw: string | null,
  now: number = Date.now()
): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [ver, expiry] of Object.entries(parsed as Record<string, unknown>)) {
      const clean = normalizeVersion(ver);
      if (clean && typeof expiry === 'number' && Number.isFinite(expiry) && expiry > now) {
        out[clean] = expiry;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export const PENDING_WEB_RELOAD_TTL_MS = 10 * 60 * 1000; // 10 分钟内有效
export const SAME_BUILD_RELOAD_SUPPRESS_MS = 6 * 60 * 60 * 1000; // 同构建重载后 6 小时内不重复自动弹窗

export interface PendingWebReloadState {
  targetVersion?: string;
  targetBuildId?: string;
  previousVersion: string;
  previousBuildId?: string;
  createdAt: number;
}

export interface SameBuildReloadAck {
  targetVersion: string;
  currentVersion: string;
  currentBuildId?: string;
  acknowledgedAt: number;
}

export function parsePendingWebReloadStorage(
  raw: string | null,
  now: number = Date.now()
): PendingWebReloadState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const previousVersion = normalizeVersion(String(obj.previousVersion || ''));
    const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : 0;
    if (!previousVersion || createdAt <= 0 || now - createdAt > PENDING_WEB_RELOAD_TTL_MS) {
      return null;
    }
    return {
      targetVersion: typeof obj.targetVersion === 'string' && obj.targetVersion.trim()
        ? normalizeVersion(obj.targetVersion)
        : undefined,
      targetBuildId: typeof obj.targetBuildId === 'string' && obj.targetBuildId.trim()
        ? obj.targetBuildId.trim()
        : undefined,
      previousVersion,
      previousBuildId: typeof obj.previousBuildId === 'string' && obj.previousBuildId.trim()
        ? obj.previousBuildId.trim()
        : undefined,
      createdAt,
    };
  } catch {
    return null;
  }
}

/**
 * 评估一次 Web/PWA 更新重载后的真实结果：
 * - 'none': 无待处理重载记录
 * - 'succeeded': 当前加载的新页面已升级到目标/更高版本，或 buildId 已变化（新构建已接管）
 * - 'unchanged': 刷新后版本与 buildId 均未变化（例如托管端包版本号尚未同步），应抑制死循环弹窗
 */
export function evaluatePendingWebReload(params: {
  pending: PendingWebReloadState | null;
  currentVersion: string;
  currentBuildId?: string;
}): 'none' | 'succeeded' | 'unchanged' {
  const { pending, currentVersion, currentBuildId } = params;
  if (!pending) return 'none';

  const cleanCur = normalizeVersion(currentVersion);
  const cleanTarget = pending.targetVersion ? normalizeVersion(pending.targetVersion) : '';

  if (cleanTarget && compareSemver(cleanCur, cleanTarget) >= 0) {
    return 'succeeded';
  }
  if (compareSemver(cleanCur, pending.previousVersion) > 0) {
    return 'succeeded';
  }
  if (
    pending.previousBuildId &&
    currentBuildId &&
    currentBuildId.trim() &&
    currentBuildId.trim() !== pending.previousBuildId
  ) {
    return 'succeeded';
  }
  return 'unchanged';
}

export function pruneObsoleteSkippedVersions(
  skippedVersions: readonly string[],
  currentVersion: string
): string[] {
  const cleanCurrent = normalizeVersion(currentVersion);
  if (!cleanCurrent) return Array.from(new Set(skippedVersions.map(normalizeVersion).filter(Boolean)));
  const out = new Set<string>();
  for (const item of skippedVersions) {
    const clean = normalizeVersion(item);
    if (clean && compareSemver(clean, cleanCurrent) > 0) {
      out.add(clean);
    }
  }
  return Array.from(out);
}

export function pruneObsoleteSnoozedVersions(
  snoozedVersions: Record<string, number>,
  currentVersion: string,
  now: number = Date.now()
): Record<string, number> {
  const cleanCurrent = normalizeVersion(currentVersion);
  const out: Record<string, number> = {};
  for (const [ver, expiry] of Object.entries(snoozedVersions)) {
    const clean = normalizeVersion(ver);
    if (!clean || typeof expiry !== 'number' || !Number.isFinite(expiry) || expiry <= now) {
      continue;
    }
    if (!cleanCurrent || compareSemver(clean, cleanCurrent) > 0) {
      out[clean] = expiry;
    }
  }
  return out;
}

export function parseSameBuildReloadAck(
  raw: string | null,
  now: number = Date.now()
): SameBuildReloadAck | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const targetVersion = normalizeVersion(String(obj.targetVersion || ''));
    const currentVersion = normalizeVersion(String(obj.currentVersion || ''));
    const acknowledgedAt =
      typeof obj.acknowledgedAt === 'number' && Number.isFinite(obj.acknowledgedAt)
        ? obj.acknowledgedAt
        : 0;
    if (
      !targetVersion ||
      !currentVersion ||
      acknowledgedAt <= 0 ||
      now - acknowledgedAt > SAME_BUILD_RELOAD_SUPPRESS_MS
    ) {
      return null;
    }
    return {
      targetVersion,
      currentVersion,
      currentBuildId:
        typeof obj.currentBuildId === 'string' && obj.currentBuildId.trim()
          ? obj.currentBuildId.trim()
          : undefined,
      acknowledgedAt,
    };
  } catch {
    return null;
  }
}

export function shouldSuppressSameBuildReload(params: {
  ack: SameBuildReloadAck | null;
  currentVersion: string;
  currentBuildId?: string;
  latestVersion: string;
  now?: number;
}): boolean {
  const { ack, currentVersion, currentBuildId, latestVersion, now = Date.now() } = params;
  if (!ack) return false;
  if (now - ack.acknowledgedAt > SAME_BUILD_RELOAD_SUPPRESS_MS) return false;

  return (
    compareSemver(normalizeVersion(ack.targetVersion), normalizeVersion(latestVersion)) === 0 &&
    compareSemver(normalizeVersion(ack.currentVersion), normalizeVersion(currentVersion)) === 0 &&
    (ack.currentBuildId || '') === (currentBuildId || '')
  );
}

export function stripRefreshParamFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('_refresh')) return rawUrl;
    parsed.searchParams.delete('_refresh');
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function isSameOriginBuildNewer(params: {
  currentVersion: string;
  currentBuildId?: string;
  manifest: Pick<NormalizedVersionManifest, 'version' | 'buildId'>;
}): boolean {
  const verCmp = compareSemver(params.manifest.version, params.currentVersion);
  if (verCmp > 0) return true;
  if (verCmp < 0) return false;
  const curId = (params.currentBuildId || '').trim();
  const nextId = (params.manifest.buildId || '').trim();
  return Boolean(curId && nextId && curId !== nextId);
}

export const WHATS_NEW_SEEN_STORAGE_KEY = 'omnige_seen_whats_new_version';

export interface WhatsNewPayload {
  version: string;
  releaseNotes?: string;
  releaseNotesList: string[];
  devNote?: string;
  publishedAt?: string;
  source: 'build' | 'same-origin' | 'remote';
}

/**
 * 解析 GitHub Release Markdown 正文中的「更新说明」与「程序员的话」（自动剔除 Web 在线版尾注与引用符号 `>`）
 */
export function parseReleaseBodySections(rawBody?: string | null): {
  releaseNotes?: string;
  releaseNotesList: string[];
  devNote?: string;
} {
  const body = String(rawBody || '').trim();
  if (!body) return { releaseNotes: undefined, releaseNotesList: [], devNote: undefined };

  const withoutFooter = body.replace(/\n*#{2,3}\s*(?:🌐\s*)?Web\s*\/\s*PWA\s*在线版[\s\S]*$/i, '').trim();
  const devNoteMatch = withoutFooter.match(
    /(?:^|\n)#{2,3}\s*(?:💬\s*)?程序员的话\s*\r?\n([\s\S]*?)(?=\r?\n#{2,3}\s+|$)/
  );

  let devNote: string | undefined;
  let notesPart = withoutFooter;

  if (devNoteMatch) {
    const cleanedDev = devNoteMatch[1]
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*>\s?/, '').trim())
      .join('\n')
      .trim();
    if (cleanedDev) {
      devNote = cleanedDev;
    }
    notesPart = (
      withoutFooter.slice(0, devNoteMatch.index ?? 0) +
      '\n' +
      withoutFooter.slice((devNoteMatch.index ?? 0) + devNoteMatch[0].length)
    ).trim();
  }

  notesPart = notesPart.replace(/^#{2,3}\s*更新说明\s*\r?\n?/i, '').trim();
  const normalized = normalizeReleaseNotes(notesPart);
  return {
    releaseNotes: normalized.text,
    releaseNotesList: normalized.list,
    devNote,
  };
}

function hasDisplayableWhatsNewContent(
  payload: Pick<WhatsNewPayload, 'releaseNotes' | 'releaseNotesList' | 'devNote'> | null | undefined
): boolean {
  if (!payload) return false;
  return Boolean(
    payload.releaseNotesList.length > 0 ||
      payload.releaseNotes?.trim() ||
      payload.devNote?.trim()
  );
}

/**
 * 严格按当前实际运行版本 currentVersion 匹配可展示的更新内容（严禁将旧版/未生效新版说明错位弹给用户）
 * 优先级：同源 /version.json（版本一致） -> 构建注入常量 -> 远端发布信息（版本一致），缺失 devNote 时允许从同版本来源互补。
 */
export function resolveMatchingWhatsNewPayload(params: {
  currentVersion: string;
  buildNotes?: string | null;
  buildDevNote?: string | null;
  buildTime?: string | null;
  sameOriginManifest?: NormalizedVersionManifest | null;
  remoteResult?: Pick<
    UpdateCheckResult,
    'latestVersion' | 'releaseNotes' | 'releaseNotesList' | 'devNote' | 'publishedAt'
  > | null;
}): WhatsNewPayload | null {
  const cleanCurrent = normalizeVersion(params.currentVersion);
  if (!cleanCurrent) return null;

  const sameMatches = Boolean(
    params.sameOriginManifest &&
      compareSemver(params.sameOriginManifest.version, cleanCurrent) === 0
  );
  const remoteMatches = Boolean(
    params.remoteResult?.latestVersion &&
      compareSemver(params.remoteResult.latestVersion, cleanCurrent) === 0
  );

  const normalizedBuildNotes = normalizeReleaseNotes(params.buildNotes || '');
  const cleanBuildDevNote = String(params.buildDevNote || '').trim() || undefined;

  const mergedDevNote =
    (sameMatches ? params.sameOriginManifest?.devNote?.trim() : undefined) ||
    cleanBuildDevNote ||
    (remoteMatches ? params.remoteResult?.devNote?.trim() : undefined) ||
    undefined;

  if (sameMatches && params.sameOriginManifest) {
    const candidate: WhatsNewPayload = {
      version: cleanCurrent,
      releaseNotes: params.sameOriginManifest.releaseNotes || normalizedBuildNotes.text,
      releaseNotesList:
        params.sameOriginManifest.releaseNotesList.length > 0
          ? params.sameOriginManifest.releaseNotesList
          : normalizedBuildNotes.list,
      devNote: mergedDevNote,
      publishedAt: params.sameOriginManifest.publishedAt || params.buildTime || undefined,
      source: 'same-origin',
    };
    if (hasDisplayableWhatsNewContent(candidate)) return candidate;
  }

  const buildHasOwnContent = Boolean(
    normalizedBuildNotes.list.length > 0 ||
      normalizedBuildNotes.text?.trim() ||
      cleanBuildDevNote
  );
  if (buildHasOwnContent) {
    return {
      version: cleanCurrent,
      releaseNotes: normalizedBuildNotes.text,
      releaseNotesList: normalizedBuildNotes.list,
      devNote: mergedDevNote,
      publishedAt: params.buildTime || undefined,
      source: 'build',
    };
  }

  if (remoteMatches && params.remoteResult) {
    const remoteCandidate: WhatsNewPayload = {
      version: cleanCurrent,
      releaseNotes: params.remoteResult.releaseNotes,
      releaseNotesList: params.remoteResult.releaseNotesList || [],
      devNote: params.remoteResult.devNote?.trim() || undefined,
      publishedAt: params.remoteResult.publishedAt,
      source: 'remote',
    };
    if (hasDisplayableWhatsNewContent(remoteCandidate)) return remoteCandidate;
  }

  return null;
}

/**
 * 判定是否需要弹出「已更新至 vX.Y.Z」一次性说明弹窗：
 * - currentVersion !== seenVersion
 * - payload.version 严格等于 currentVersion（防旧版/错位日志）
 * - releaseNotes 或 devNote 至少一项非空
 */
export function shouldShowWhatsNewModal(params: {
  currentVersion: string;
  seenVersion: string | null | undefined;
  payload: WhatsNewPayload | null;
}): boolean {
  const cleanCurrent = normalizeVersion(params.currentVersion);
  const cleanSeen = normalizeVersion(params.seenVersion || '');
  if (!cleanCurrent || !params.payload) return false;
  if (cleanSeen && compareSemver(cleanSeen, cleanCurrent) === 0) return false;
  if (compareSemver(params.payload.version, cleanCurrent) !== 0) return false;
  return hasDisplayableWhatsNewContent(params.payload);
}

/**
 * 依据运行平台与操作系统解析更新弹窗的主/副操作按钮与提示文案
 */
export function resolvePlatformUpdateAction(
  result: Pick<UpdateCheckResult, 'platform' | 'os' | 'assets' | 'urls' | 'releaseUrl' | 'webAppUrl'>
): PlatformUpdateAction {
  const urls = result.urls || {};
  const assets = result.assets || {};
  const fallbackRelease = sanitizeHttpUrl(result.releaseUrl);

  if (result.platform === 'capacitor' || (result.platform !== 'tauri' && result.os === 'android')) {
    const androidUrl = sanitizeHttpUrl(urls.android ?? assets.apk);
    const targetUrl = androidUrl || fallbackRelease;
    return {
      kind: androidUrl ? 'android-download' : 'open-release',
      primaryLabel: androidUrl ? '下载 Android 安装包 (.apk)' : '前往发布页下载 APK',
      primaryUrl: targetUrl,
      secondaryLabel: androidUrl && fallbackRelease && fallbackRelease !== androidUrl ? '查看发布页' : undefined,
      secondaryUrl: androidUrl && fallbackRelease && fallbackRelease !== androidUrl ? fallbackRelease : undefined,
      guideText: androidUrl
        ? '点击将通过系统浏览器下载最新 APK，下载完成后直接覆盖安装即可（账号与本地数据会自动保留）。'
        : '当前版本未附带直链 APK，请前往 GitHub Release 页面选择对应安装包。',
      copyUrl: targetUrl,
    };
  }

  if (result.platform === 'tauri') {
    if (result.os === 'windows') {
      const winUrl = sanitizeHttpUrl(urls.windows ?? assets.exe);
      const targetUrl = winUrl || fallbackRelease;
      return {
        kind: winUrl ? 'desktop-download' : 'open-release',
        primaryLabel: winUrl ? '下载 Windows 更新包 (.exe)' : '前往发布页下载',
        primaryUrl: targetUrl,
        secondaryLabel: winUrl && fallbackRelease && fallbackRelease !== winUrl ? '查看发布页' : undefined,
        secondaryUrl: winUrl && fallbackRelease && fallbackRelease !== winUrl ? fallbackRelease : undefined,
        guideText: '将唤起默认浏览器下载 Windows 安装程序，运行覆盖安装即可完成升级。',
        copyUrl: targetUrl,
      };
    }

    if (result.os === 'linux') {
      const appImage = sanitizeHttpUrl(urls.linuxAppImage ?? assets.appImage);
      const deb = sanitizeHttpUrl(urls.linuxDeb ?? assets.deb);
      const primary = sanitizeHttpUrl(urls.linux) ?? appImage ?? deb ?? fallbackRelease;
      const isDebPrimary = Boolean(primary && deb && primary === deb);
      const altUrl = isDebPrimary ? appImage : deb;
      const altLabel = isDebPrimary ? '下载 AppImage' : '下载 .deb 安装包';
      return {
        kind: appImage || deb || urls.linux ? 'desktop-download' : 'open-release',
        primaryLabel: appImage || deb || urls.linux
          ? isDebPrimary
            ? '下载 Linux 安装包 (.deb)'
            : '下载 Linux 更新包 (AppImage)'
          : '前往发布页下载',
        primaryUrl: primary,
        secondaryLabel: altUrl && altUrl !== primary ? altLabel : fallbackRelease && fallbackRelease !== primary ? '查看发布页' : undefined,
        secondaryUrl: altUrl && altUrl !== primary ? altUrl : fallbackRelease && fallbackRelease !== primary ? fallbackRelease : undefined,
        guideText: '将通过系统浏览器下载对应 Linux 安装包，也可复制下载链接使用下载器获取。',
        copyUrl: primary,
      };
    }

    if (result.os === 'macos') {
      const macUrl = sanitizeHttpUrl(urls.macos ?? assets.dmg ?? assets.macos);
      const targetUrl = macUrl || fallbackRelease;
      return {
        kind: macUrl ? 'desktop-download' : 'open-release',
        primaryLabel: macUrl ? '下载 macOS 更新包' : '前往发布页下载',
        primaryUrl: targetUrl,
        secondaryLabel: macUrl && fallbackRelease && fallbackRelease !== macUrl ? '查看发布页' : undefined,
        secondaryUrl: macUrl && fallbackRelease && fallbackRelease !== macUrl ? fallbackRelease : undefined,
        guideText: '将通过系统浏览器打开 macOS 安装包下载链接或发布页。',
        copyUrl: targetUrl,
      };
    }

    return {
      kind: 'open-release',
      primaryLabel: '前往发布页下载桌面版',
      primaryUrl: fallbackRelease,
      guideText: '请前往 GitHub Release 页面选择匹配您系统的安装包。',
      copyUrl: fallbackRelease,
    };
  }

  // Web / PWA
  const customWebUrl = sanitizeHttpUrl(urls.web);
  const currentMatchesCustom =
    customWebUrl &&
    sanitizeHttpUrl(result.webAppUrl) &&
    new URL(customWebUrl).origin === new URL(result.webAppUrl).origin;
  const secondaryWebUrl =
    customWebUrl && !currentMatchesCustom ? customWebUrl : fallbackRelease;

  return {
    kind: 'web-reload',
    primaryLabel: '立即重新加载',
    secondaryLabel: customWebUrl && !currentMatchesCustom ? '打开最新在线版' : fallbackRelease ? '查看更新日志' : undefined,
    secondaryUrl: secondaryWebUrl,
    guideText:
      result.platform === 'pwa'
        ? '点击「立即重新加载」将刷新 PWA 离线缓存并切换至最新版本。'
        : '点击「立即重新加载」将跳过旧缓存获取最新构建版本。',
    copyUrl: customWebUrl || fallbackRelease || result.webAppUrl,
  };
}
