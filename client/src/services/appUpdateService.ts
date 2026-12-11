// client/src/services/appUpdateService.ts
// 真实跨平台版本检测服务（直连 GitHub Release / version.json，严禁任何 Mock 数据）

import {
  PUBLIC_WEB_ORIGIN,
  getOS,
  getRuntimePlatform,
  type OperatingSystem,
  type RuntimePlatform,
} from '../utils/platform';

export interface ReleaseAssetMap {
  apk?: string;
  exe?: string;
  appImage?: string;
  deb?: string;
  versionJson?: string;
}

export interface VersionJsonPayload {
  version: string;
  tag?: string;
  publishedAt?: string;
  notes?: string;
  webUrl?: string;
  downloads?: {
    android?: string;
    windows?: string;
    linuxAppImage?: string;
    linuxDeb?: string;
  };
}

export type UpdateCheckStatus =
  | 'unconfigured'
  | 'up-to-date'
  | 'update-available'
  | 'error';

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  publishedAt?: string;
  platform: RuntimePlatform;
  os: OperatingSystem;
  webAppUrl: string;
  assets: ReleaseAssetMap;
  errorMessage?: string;
}

interface GitHubReleaseAsset {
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

export function getCurrentAppVersion(): string {
  const ver = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
  return ver.replace(/^v/i, '').trim() || '1.0.0';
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

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, '');
}

/**
 * 语义化版本号比较：a > b 返回 1，a < b 返回 -1，相等返回 0
 */
export function compareSemver(a: string, b: string): number {
  const cleanA = normalizeVersion(a).split('-')[0];
  const cleanB = normalizeVersion(b).split('-')[0];
  const partsA = cleanA.split('.').map((n) => parseInt(n, 10) || 0);
  const partsB = cleanB.split('.').map((n) => parseInt(n, 10) || 0);
  const maxLen = Math.max(partsA.length, partsB.length, 3);

  for (let i = 0; i < maxLen; i++) {
    const numA = partsA[i] ?? 0;
    const numB = partsB[i] ?? 0;
    if (numA > numB) return 1;
    if (numA < numB) return -1;
  }
  return 0;
}

function mapReleaseAssets(assets: GitHubReleaseAsset[] = []): ReleaseAssetMap {
  const mapped: ReleaseAssetMap = {};
  for (const asset of assets) {
    const lower = asset.name.toLowerCase();
    if (lower.endsWith('.apk') && !mapped.apk) {
      mapped.apk = asset.browser_download_url;
    } else if (lower.endsWith('.exe') && !mapped.exe) {
      mapped.exe = asset.browser_download_url;
    } else if (lower.endsWith('.appimage') && !mapped.appImage) {
      mapped.appImage = asset.browser_download_url;
    } else if (lower.endsWith('.deb') && !mapped.deb) {
      mapped.deb = asset.browser_download_url;
    } else if (lower === 'version.json') {
      mapped.versionJson = asset.browser_download_url;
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
  return {
    label: '查看全部版本安装包',
    url: assets.exe || assets.apk || assets.appImage || assets.deb,
  };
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

/**
 * 向 GitHub Releases API 查询最新版本与真实下载产物（含 version.json 产物链接）
 * 注：api.github.com 原生支持浏览器 CORS，不会触发 github.com 重定向跨域拦截
 */
export async function checkForAppUpdate(signal?: AbortSignal): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentAppVersion();
  const platform = getRuntimePlatform();
  const os = getOS();
  const repo = getConfiguredGitHubRepo();

  if (!repo || !repo.includes('/')) {
    return {
      status: 'unconfigured',
      currentVersion,
      platform,
      os,
      webAppUrl: PUBLIC_WEB_ORIGIN,
      assets: {},
    };
  }

  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal,
    });

    if (response.status === 404) {
      return {
        status: 'up-to-date',
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: `https://github.com/${repo}/releases`,
        platform,
        os,
        webAppUrl: PUBLIC_WEB_ORIGIN,
        assets: {},
      };
    }

    if (!response.ok) {
      throw new Error(`GitHub Release API HTTP ${response.status}`);
    }

    const release = (await response.json()) as GitHubLatestRelease;
    const latestVersion = normalizeVersion(release.tag_name || release.name || currentVersion);
    const assets = mapReleaseAssets(release.assets);
    const hasNewer = compareSemver(latestVersion, currentVersion) > 0;

    return {
      status: hasNewer ? 'update-available' : 'up-to-date',
      currentVersion,
      latestVersion,
      releaseUrl: release.html_url || `https://github.com/${repo}/releases`,
      releaseNotes: release.body || undefined,
      publishedAt: release.published_at || undefined,
      platform,
      os,
      webAppUrl: PUBLIC_WEB_ORIGIN,
      assets,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '检查更新请求失败';
    return {
      status: 'error',
      currentVersion,
      platform,
      os,
      webAppUrl: PUBLIC_WEB_ORIGIN,
      assets: {},
      errorMessage: message,
    };
  }
}
