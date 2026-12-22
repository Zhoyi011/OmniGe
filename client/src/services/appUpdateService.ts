// client/src/services/appUpdateService.ts
// 真实跨平台版本检测服务（直连 GitHub Release 最新 version.json 与 Releases API，防缓存、超时保护、静默失败）

import {
  PUBLIC_WEB_ORIGIN,
  getOS,
  getRuntimePlatform,
  isCapacitorApp,
  isTauriDesktop,
  type OperatingSystem,
} from '../utils/platform';
import { resolveCapacitorPlugin } from '../utils/capacitorBridge';
import {
  DEFAULT_UPDATE_SNOOZE_MS,
  UPDATE_CHECK_TIMEOUT_MS,
  VERSION_JSON_FETCH_TIMEOUT_MS,
  buildCacheBustedUrl,
  compareSemver,
  computeVersionCodeFromSemver,
  extractGitHubRepoFromUrl,
  isCrossOriginGitHubReleaseDownloadUrl,
  isUpdateAvailable,
  normalizeReleaseNotes,
  normalizeVersion,
  parsePositiveInt,
  parseSkippedVersionsStorage,
  parseSnoozedVersionsStorage,
  parseVersionJsonManifest,
  resolvePlatformUpdateAction,
  resolveVersionCheckUrl,
  sanitizeHttpUrl,
  shouldAutoPresentUpdatePrompt,
  type NormalizedVersionManifest,
  type ReleaseAssetMap,
  type UpdateCheckResult,
  type UpdateCheckStatus,
  type VersionUrlMap,
} from './appUpdateHelpers';

export {
  AUTO_UPDATE_CHECK_DELAY_MS,
  DEFAULT_UPDATE_SNOOZE_MS,
  UPDATE_CHECK_TIMEOUT_MS,
  VERSION_JSON_FETCH_TIMEOUT_MS,
  buildCacheBustedUrl,
  compareSemver,
  computeVersionCodeFromSemver,
  isUpdateAvailable,
  normalizeReleaseNotes,
  normalizeVersion,
  parseSemver,
  parseSkippedVersionsStorage,
  parseSnoozedVersionsStorage,
  parseVersionJsonManifest,
  resolvePlatformUpdateAction,
  shouldAutoPresentUpdatePrompt,
  type NormalizedVersionManifest,
  type PlatformUpdateAction,
  type ReleaseAssetMap,
  type UpdateCheckResult,
  type UpdateCheckSource,
  type VersionJsonPayload,
  type VersionUrlMap,
} from './appUpdateHelpers';

export interface RuntimeAppVersionInfo {
  version: string;
  versionCode?: number;
  source: 'capacitor' | 'tauri' | 'build';
}

interface GitHubReleaseAsset {
  id?: number;
  name: string;
  browser_download_url: string;
}

interface GitHubLatestRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export const UPDATE_PROMPT_EVENT = 'omnige:update-available';
const SKIPPED_VERSIONS_STORAGE_KEY = 'omnige_skipped_versions_v1';
const SNOOZED_VERSIONS_STORAGE_KEY = 'omnige_snoozed_updates_v1';

let cachedRuntimeVersion: RuntimeAppVersionInfo | null = null;
let runtimeVersionPromise: Promise<RuntimeAppVersionInfo> | null = null;
let memorySkippedVersions: string[] = [];
let memorySnoozedVersions: Record<string, number> = {};

function logUpdateWarn(message: string, meta?: Record<string, unknown>): void {
  // 懒加载避免与 clientLogService -> appUpdateService.getCurrentAppVersion 形成静态循环依赖
  void import('./clientLogService')
    .then(({ recordClientLog }) => {
      recordClientLog({
        level: 'warn',
        module: 'appUpdate',
        message,
        meta,
      });
    })
    .catch(() => {
      // ignore logger failure
    });
}

function getBuildAppVersion(): string {
  const ver = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
  return normalizeVersion(ver) || '1.0.0';
}

export function getCurrentAppVersion(): string {
  if (cachedRuntimeVersion?.version) {
    return cachedRuntimeVersion.version;
  }
  return getBuildAppVersion();
}

/**
 * 异步读取当前运行端的真实版本信息（Capacitor App.getInfo / Tauri app.getVersion / 前端构建版本），
 * 并缓存结果供同步日志快照等模块复用。
 */
export async function getRuntimeAppVersionInfo(): Promise<RuntimeAppVersionInfo> {
  if (cachedRuntimeVersion) return cachedRuntimeVersion;
  if (runtimeVersionPromise) return runtimeVersionPromise;

  runtimeVersionPromise = (async (): Promise<RuntimeAppVersionInfo> => {
    const buildVersion = getBuildAppVersion();

    if (isCapacitorApp()) {
      try {
        const CapacitorApp = await resolveCapacitorPlugin<{
          getInfo?: () => Promise<{ version?: string; build?: string }>;
        }>({
          pluginName: 'App',
          scope: '@capacitor',
          packageName: 'app',
          exportKey: 'App',
        });
        if (CapacitorApp && typeof CapacitorApp.getInfo === 'function') {
          const info = await CapacitorApp.getInfo();
          const version = normalizeVersion(info?.version || '') || buildVersion;
          const versionCode = parsePositiveInt(info?.build) ?? undefined;
          const resolved: RuntimeAppVersionInfo = {
            version,
            versionCode,
            source: 'capacitor',
          };
          cachedRuntimeVersion = resolved;
          return resolved;
        }
      } catch (err) {
        logUpdateWarn('读取 Capacitor App.getInfo() 版本失败，回退构建版本', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (isTauriDesktop()) {
      try {
        const tauriApp = await import('@tauri-apps/api/app');
        if (typeof tauriApp?.getVersion === 'function') {
          const rawVer = await tauriApp.getVersion();
          const version = normalizeVersion(rawVer || '') || buildVersion;
          const resolved: RuntimeAppVersionInfo = {
            version,
            source: 'tauri',
          };
          cachedRuntimeVersion = resolved;
          return resolved;
        }
      } catch (err) {
        logUpdateWarn('读取 Tauri getVersion() 失败，回退构建版本', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const fallback: RuntimeAppVersionInfo = {
      version: buildVersion,
      source: 'build',
    };
    cachedRuntimeVersion = fallback;
    return fallback;
  })();

  try {
    return await runtimeVersionPromise;
  } finally {
    runtimeVersionPromise = null;
  }
}

export function getConfiguredGitHubRepo(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GITHUB_REPO as string | undefined) || ''
      : '';
  return raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
}

export function getConfiguredVersionJsonUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_VERSION_JSON_URL as string | undefined) || ''
      : '';
  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  return resolveVersionCheckUrl(raw, baseOrigin) || '';
}

function mapReleaseAssets(assets: GitHubReleaseAsset[] = []): ReleaseAssetMap {
  const mapped: ReleaseAssetMap = {};
  for (const asset of assets) {
    const lower = asset.name.toLowerCase();
    const safeUrl = sanitizeHttpUrl(asset.browser_download_url);
    if (!safeUrl) continue;
    if (lower.endsWith('.apk') && !mapped.apk) {
      mapped.apk = safeUrl;
    } else if (lower.endsWith('.exe') && !mapped.exe) {
      mapped.exe = safeUrl;
    } else if (lower.endsWith('.appimage') && !mapped.appImage) {
      mapped.appImage = safeUrl;
    } else if (lower.endsWith('.deb') && !mapped.deb) {
      mapped.deb = safeUrl;
    } else if (lower.endsWith('.dmg') && !mapped.dmg) {
      mapped.dmg = safeUrl;
    } else if (
      (lower.includes('macos') || lower.includes('darwin')) &&
      (lower.endsWith('.tar.gz') || lower.endsWith('.zip')) &&
      !mapped.macos
    ) {
      mapped.macos = safeUrl;
    } else if (lower === 'version.json' && !mapped.versionJson) {
      mapped.versionJson = safeUrl;
    }
  }
  return mapped;
}

export function pickRecommendedDownload(
  assets: ReleaseAssetMap,
  os: OperatingSystem = getOS()
): { label: string; url?: string } {
  if (os === 'android') {
    return { label: '下载 Android 安装包 (.apk)', url: assets.apk };
  }
  if (os === 'windows') {
    return { label: '下载 Windows 安装包 (.exe)', url: assets.exe };
  }
  if (os === 'linux') {
    return {
      label: assets.appImage ? '下载 Linux AppImage' : '下载 Linux (.deb)',
      url: assets.appImage || assets.deb,
    };
  }
  if (os === 'macos') {
    return {
      label: '下载 macOS 安装包',
      url: assets.dmg || assets.macos,
    };
  }
  return {
    label: '查看全部版本安装包',
    url: assets.exe || assets.apk || assets.appImage || assets.deb || assets.dmg || assets.macos,
  };
}

function mergeUrlsWithAssets(
  manifestUrls: VersionUrlMap | undefined,
  assets: ReleaseAssetMap,
  fallbackWebUrl: string
): VersionUrlMap {
  const linuxAppImage = manifestUrls?.linuxAppImage || assets.appImage;
  const linuxDeb = manifestUrls?.linuxDeb || assets.deb;
  return {
    web: manifestUrls?.web || fallbackWebUrl,
    android: manifestUrls?.android || assets.apk,
    windows: manifestUrls?.windows || assets.exe,
    linux: manifestUrls?.linux || linuxAppImage || linuxDeb,
    linuxAppImage,
    linuxDeb,
    macos: manifestUrls?.macos || assets.dmg || assets.macos,
  };
}

function isSameOriginUrl(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URL(targetUrl).origin === window.location.origin;
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout<T>(
  rawUrl: string,
  options: {
    timeoutMs: number;
    accept?: string;
    externalSignal?: AbortSignal;
    sendNoCacheHeaders?: boolean;
  }
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.externalSignal) {
    if (options.externalSignal.aborted) {
      controller.abort();
    } else {
      options.externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);

  try {
    const url = buildCacheBustedUrl(rawUrl, Date.now());
    const headers: Record<string, string> = {};
    if (options.accept) {
      headers.Accept = options.accept;
    }
    // 仅在同源或显式允许时附加 Cache-Control，避免对 api.github.com 触发跨域预检拦截
    if (options.sendNoCacheHeaders && isSameOriginUrl(rawUrl)) {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers.Pragma = 'no-cache';
    }

    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      const err = new Error(`HTTP ${response.status}`);
      (err as Error & { status?: number }).status = response.status;
      throw err;
    }

    return (await response.json()) as T;
  } catch (err) {
    if (timedOut) {
      throw new Error(`请求超时（>${Math.round(options.timeoutMs / 1000)}s）`);
    }
    throw err;
  } finally {
    clearTimeout(timerId);
    options.externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * 触发浏览器 PWA Service Worker 主动检查更新
 */
export async function checkPWAUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;
    await registration.update();
    return Boolean(registration.waiting || registration.installing);
  } catch {
    return false;
  }
}

function buildResultFromManifest(params: {
  manifest: NormalizedVersionManifest;
  runtimeVersion: RuntimeAppVersionInfo;
  platform: ReturnType<typeof getRuntimePlatform>;
  os: OperatingSystem;
  assets?: ReleaseAssetMap;
  fallbackReleaseUrl?: string;
  source: 'version-json' | 'github-release';
}): UpdateCheckResult {
  const assets = params.assets || {};
  const mergedAssets: ReleaseAssetMap = {
    ...assets,
    apk: assets.apk || params.manifest.urls.android,
    exe: assets.exe || params.manifest.urls.windows,
    appImage: assets.appImage || params.manifest.urls.linuxAppImage,
    deb: assets.deb || params.manifest.urls.linuxDeb,
    macos: assets.macos || params.manifest.urls.macos,
  };
  const webAppUrl = params.manifest.webUrl || PUBLIC_WEB_ORIGIN;
  const mergedUrls = mergeUrlsWithAssets(params.manifest.urls, mergedAssets, webAppUrl);
  const isAndroid =
    params.platform === 'capacitor' ||
    (params.platform !== 'tauri' && params.os === 'android');

  const hasNewer = isUpdateAvailable({
    currentVersion: params.runtimeVersion.version,
    latestVersion: params.manifest.version,
    currentVersionCode: params.runtimeVersion.versionCode,
    latestVersionCode: params.manifest.versionCode,
    isAndroid,
  });

  return {
    status: hasNewer ? 'update-available' : 'up-to-date',
    source: params.source,
    currentVersion: params.runtimeVersion.version,
    currentVersionCode: params.runtimeVersion.versionCode,
    latestVersion: params.manifest.version,
    latestVersionCode: params.manifest.versionCode,
    releaseUrl: params.manifest.releasePageUrl || params.fallbackReleaseUrl,
    releaseNotes: params.manifest.releaseNotes,
    releaseNotesList: params.manifest.releaseNotesList,
    publishedAt: params.manifest.publishedAt,
    forceUpdate: params.manifest.forceUpdate,
    platform: params.platform,
    os: params.os,
    webAppUrl,
    assets: mergedAssets,
    urls: mergedUrls,
  };
}

/**
 * 向 GitHub Releases 最新版本（含其 version.json 产物，或可选 VITE_VERSION_JSON_URL 镜像）查询更新。
 * 全流程带防缓存、超时控制与静默容错，绝不抛出未捕获异常阻塞启动。
 */
export async function checkForAppUpdate(
  signal?: AbortSignal,
  options?: { silent?: boolean }
): Promise<UpdateCheckResult> {
  const runtimeVersion = await getRuntimeAppVersionInfo();
  const platform = getRuntimePlatform();
  const os = getOS();
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const customVersionJsonUrl = getConfiguredVersionJsonUrl();
  const repo = getConfiguredGitHubRepo() || extractGitHubRepoFromUrl(customVersionJsonUrl);
  const hasRepo = Boolean(repo && repo.includes('/'));
  const skipCrossOriginGitHubVersionJson = Boolean(
    customVersionJsonUrl &&
      isCrossOriginGitHubReleaseDownloadUrl(customVersionJsonUrl, currentOrigin)
  );

  if ((!customVersionJsonUrl || skipCrossOriginGitHubVersionJson) && !hasRepo) {
    return {
      status: 'unconfigured',
      source: 'none',
      currentVersion: runtimeVersion.version,
      currentVersionCode: runtimeVersion.versionCode,
      platform,
      os,
      webAppUrl: PUBLIC_WEB_ORIGIN,
      assets: {},
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineMsg = '当前处于离线状态，跳过远端版本检测';
    if (!options?.silent) {
      logUpdateWarn(offlineMsg, { platform, os });
    }
    return {
      status: 'error',
      source: 'none',
      currentVersion: runtimeVersion.version,
      currentVersionCode: runtimeVersion.versionCode,
      platform,
      os,
      webAppUrl: PUBLIC_WEB_ORIGIN,
      assets: {},
      errorMessage: offlineMsg,
    };
  }

  // 1. 仅对支持同源或非 GitHub 302 下载重定向的自定义 version.json 地址发起直连，
  // 避免浏览器/WebView 裸请求 github.com/.../releases/.../version.json 触发 CORS + ERR_FAILED 302 报错
  if (customVersionJsonUrl && !skipCrossOriginGitHubVersionJson) {
    try {
      const rawJson = await fetchJsonWithTimeout<unknown>(customVersionJsonUrl, {
        timeoutMs: UPDATE_CHECK_TIMEOUT_MS,
        accept: 'application/json',
        externalSignal: signal,
        sendNoCacheHeaders: true,
      });
      const manifest = parseVersionJsonManifest(rawJson);
      if (!manifest) {
        throw new Error('远端 version.json 格式无效或缺少有效 version 字段');
      }
      return buildResultFromManifest({
        manifest,
        runtimeVersion,
        platform,
        os,
        source: 'version-json',
        fallbackReleaseUrl: hasRepo ? `https://github.com/${repo}/releases/latest` : undefined,
      });
    } catch (err) {
      if (signal?.aborted) {
        return {
          status: 'error',
          source: 'none',
          currentVersion: runtimeVersion.version,
          currentVersionCode: runtimeVersion.versionCode,
          platform,
          os,
          webAppUrl: PUBLIC_WEB_ORIGIN,
          assets: {},
          errorMessage: '请求已取消',
        };
      }
      const message = err instanceof Error ? err.message : '拉取 version.json 失败';
      logUpdateWarn(`直连 version.json 失败：${message}`, {
        url: customVersionJsonUrl,
        willFallbackToGitHubApi: hasRepo,
      });
      if (!hasRepo) {
        return {
          status: 'error',
          source: 'none',
          currentVersion: runtimeVersion.version,
          currentVersionCode: runtimeVersion.versionCode,
          platform,
          os,
          webAppUrl: PUBLIC_WEB_ORIGIN,
          assets: {},
          errorMessage: message,
        };
      }
    }
  }

  // 2. 从 GitHub Releases Latest 获取最新元数据与 version.json 产物
  try {
    const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
    let release: GitHubLatestRelease;
    try {
      release = await fetchJsonWithTimeout<GitHubLatestRelease>(apiUrl, {
        timeoutMs: UPDATE_CHECK_TIMEOUT_MS,
        accept: 'application/vnd.github+json',
        externalSignal: signal,
        sendNoCacheHeaders: false,
      });
    } catch (err) {
      if ((err as Error & { status?: number })?.status === 404) {
        return {
          status: 'up-to-date',
          source: 'github-release',
          currentVersion: runtimeVersion.version,
          currentVersionCode: runtimeVersion.versionCode,
          latestVersion: runtimeVersion.version,
          releaseUrl: `https://github.com/${repo}/releases`,
          forceUpdate: false,
          platform,
          os,
          webAppUrl: PUBLIC_WEB_ORIGIN,
          assets: {},
        };
      }
      throw err;
    }

    const assets = mapReleaseAssets(release.assets);
    const releasePageUrl = sanitizeHttpUrl(release.html_url) || `https://github.com/${repo}/releases`;

    // 2a. 仅当 version.json 产物地址不属于跨域 GitHub Release 302 下载链接时才额外拉取，
    // 否则直接使用 api.github.com 返回的权威 Release 元数据，彻底避免控制台 CORS / 302 报错
    if (
      assets.versionJson &&
      !isCrossOriginGitHubReleaseDownloadUrl(assets.versionJson, currentOrigin)
    ) {
      try {
        const rawVersionJson = await fetchJsonWithTimeout<unknown>(assets.versionJson, {
          timeoutMs: VERSION_JSON_FETCH_TIMEOUT_MS,
          accept: 'application/json',
          externalSignal: signal,
          sendNoCacheHeaders: false,
        });
        const manifest = parseVersionJsonManifest(rawVersionJson);
        if (manifest) {
          return buildResultFromManifest({
            manifest: {
              ...manifest,
              publishedAt: manifest.publishedAt || release.published_at || undefined,
              releasePageUrl: manifest.releasePageUrl || releasePageUrl,
              releaseNotes: manifest.releaseNotes || normalizeReleaseNotes(release.body).text,
              releaseNotesList:
                manifest.releaseNotesList.length > 0
                  ? manifest.releaseNotesList
                  : normalizeReleaseNotes(release.body).list,
            },
            runtimeVersion,
            platform,
            os,
            assets,
            fallbackReleaseUrl: releasePageUrl,
            source: 'version-json',
          });
        }
        logUpdateWarn('GitHub Release 中的 version.json 格式不符合预期，已回退使用 Release API 元数据');
      } catch (assetErr) {
        if (!signal?.aborted) {
          logUpdateWarn(
            `读取 GitHub Release version.json 失败，已回退 Release API：${
              assetErr instanceof Error ? assetErr.message : String(assetErr)
            }`
          );
        }
      }
    }

    // 2b. 使用 GitHub Release API 自身的 tag_name / body / assets（支持跨域且无 302 拦截）
    const fallbackVer = normalizeVersion(release.tag_name || release.name || runtimeVersion.version);
    const fallbackNotes = normalizeReleaseNotes(release.body);
    const fallbackManifest: NormalizedVersionManifest = {
      version: fallbackVer,
      versionCode: computeVersionCodeFromSemver(fallbackVer) || undefined,
      tag: release.tag_name,
      publishedAt: release.published_at || undefined,
      releaseNotes: fallbackNotes.text,
      releaseNotesList: fallbackNotes.list,
      forceUpdate: false,
      webUrl: PUBLIC_WEB_ORIGIN,
      releasePageUrl,
      urls: mergeUrlsWithAssets(undefined, assets, PUBLIC_WEB_ORIGIN),
    };

    return buildResultFromManifest({
      manifest: fallbackManifest,
      runtimeVersion,
      platform,
      os,
      assets,
      fallbackReleaseUrl: releasePageUrl,
      source: 'github-release',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '检查更新请求失败';
    if (!signal?.aborted) {
      logUpdateWarn(`检查远端版本失败：${message}`, { repo, platform, os });
    }
    return {
      status: 'error',
      source: 'none',
      currentVersion: runtimeVersion.version,
      currentVersionCode: runtimeVersion.versionCode,
      platform,
      os,
      webAppUrl: PUBLIC_WEB_ORIGIN,
      assets: {},
      errorMessage: message,
    };
  }
}

export function getSkippedUpdateVersions(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const parsed = parseSkippedVersionsStorage(localStorage.getItem(SKIPPED_VERSIONS_STORAGE_KEY));
      memorySkippedVersions = parsed;
      return parsed;
    }
  } catch {
    // ignore restricted storage
  }
  return [...memorySkippedVersions];
}

export function skipUpdateVersion(version: string): void {
  const clean = normalizeVersion(version);
  if (!clean) return;
  const next = Array.from(new Set([...getSkippedUpdateVersions(), clean])).slice(-20);
  memorySkippedVersions = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SKIPPED_VERSIONS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore restricted storage
  }
}

export function clearSkippedUpdateVersions(): void {
  memorySkippedVersions = [];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SKIPPED_VERSIONS_STORAGE_KEY);
    }
  } catch {
    // ignore restricted storage
  }
}

export function getSnoozedUpdateMap(now: number = Date.now()): Record<string, number> {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const parsed = parseSnoozedVersionsStorage(sessionStorage.getItem(SNOOZED_VERSIONS_STORAGE_KEY), now);
      memorySnoozedVersions = parsed;
      return parsed;
    }
  } catch {
    // ignore restricted storage
  }
  const active: Record<string, number> = {};
  for (const [k, v] of Object.entries(memorySnoozedVersions)) {
    if (v > now) active[k] = v;
  }
  return active;
}

export function snoozeUpdateVersion(version: string, durationMs: number = DEFAULT_UPDATE_SNOOZE_MS): void {
  const clean = normalizeVersion(version);
  if (!clean) return;
  const now = Date.now();
  const next = {
    ...getSnoozedUpdateMap(now),
    [clean]: now + Math.max(60_000, durationMs),
  };
  memorySnoozedVersions = next;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SNOOZED_VERSIONS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore restricted storage
  }
}

/**
 * 派发全局更新弹窗事件，统一驱动自动检测与「设置 → 检查更新」手动检查弹窗
 */
export function dispatchAppUpdatePrompt(
  result: UpdateCheckResult,
  options?: { isManual?: boolean }
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ result: UpdateCheckResult; isManual: boolean }>(UPDATE_PROMPT_EVENT, {
      detail: {
        result,
        isManual: Boolean(options?.isManual),
      },
    })
  );
}

export function canAutoShowUpdate(result: UpdateCheckResult, isManual = false): boolean {
  return shouldAutoPresentUpdatePrompt({
    result,
    isManual,
    skippedVersions: getSkippedUpdateVersions(),
    snoozedVersions: getSnoozedUpdateMap(),
  });
}

export function buildPlatformActionForUpdate(result: UpdateCheckResult) {
  return resolvePlatformUpdateAction(result);
}

export { compareSemver as semverCompare };
export type { UpdateCheckStatus };
