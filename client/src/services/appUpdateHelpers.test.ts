import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCacheBustedUrl,
  compareSemver,
  computeVersionCodeFromSemver,
  extractGitHubRepoFromUrl,
  isCrossOriginGitHubReleaseDownloadUrl,
  isUpdateAvailable,
  normalizeReleaseNotes,
  parseSemver,
  parseSkippedVersionsStorage,
  parseSnoozedVersionsStorage,
  parseVersionJsonManifest,
  resolvePlatformUpdateAction,
  resolveVersionCheckUrl,
  shouldAutoPresentUpdatePrompt,
} from './appUpdateHelpers.ts';

test('compareSemver accurately handles multi-digit numbers and SemVer 2.0.0 prereleases', () => {
  assert.equal(compareSemver('1.2.10', '1.2.2'), 1);
  assert.equal(compareSemver('1.10.0', '1.2.0'), 1);
  assert.equal(compareSemver('1.2.2', '1.2.10'), -1);
  assert.equal(compareSemver('v1.2.3', '1.2.3'), 0);
  assert.equal(compareSemver('2.0.0', '1.99.99'), 1);
  assert.equal(compareSemver('1.2', '1.2.0'), 0);

  // 预发布版本优先级
  assert.equal(compareSemver('1.2.0-alpha', '1.2.0-alpha.1'), -1);
  assert.equal(compareSemver('1.2.0-alpha.1', '1.2.0-beta.2'), -1);
  assert.equal(compareSemver('1.2.0-beta.2', '1.2.0-beta.10'), -1);
  assert.equal(compareSemver('1.2.0-beta.10', '1.2.0-rc.1'), -1);
  assert.equal(compareSemver('1.2.0-rc.1', '1.2.0'), -1);
  assert.equal(compareSemver('1.2.0', '1.2.0-beta.1'), 1);
  assert.equal(compareSemver('1.2.0+build.12', '1.2.0+build.99'), 0);

  assert.deepEqual(parseSemver('v1.3.0-beta.2+20261220'), {
    core: [1, 3, 0],
    prerelease: ['beta', 2],
    build: '20261220',
    raw: '1.3.0-beta.2+20261220',
  });
});

test('isUpdateAvailable prioritizes Android versionCode when both exist and falls back to semver', () => {
  // Android 端：高 versionCode 即使版本号相同也触发更新
  assert.equal(
    isUpdateAvailable({
      currentVersion: '1.2.0',
      latestVersion: '1.2.0',
      currentVersionCode: 10200,
      latestVersionCode: 10201,
      isAndroid: true,
    }),
    true
  );

  // Android 端：低 versionCode 不触发回退提示
  assert.equal(
    isUpdateAvailable({
      currentVersion: '1.2.0',
      latestVersion: '1.3.0',
      currentVersionCode: 10300,
      latestVersionCode: 10200,
      isAndroid: true,
    }),
    false
  );

  // Android 端：versionCode 相等时按 semver 比较
  assert.equal(
    isUpdateAvailable({
      currentVersion: '1.2.2',
      latestVersion: '1.2.10',
      currentVersionCode: 10200,
      latestVersionCode: 10200,
      isAndroid: true,
    }),
    true
  );

  // 非 Android 端：忽略 versionCode，仅按 semver
  assert.equal(
    isUpdateAvailable({
      currentVersion: '1.2.0',
      latestVersion: '1.2.0',
      currentVersionCode: 10200,
      latestVersionCode: 10205,
      isAndroid: false,
    }),
    false
  );

  assert.equal(computeVersionCodeFromSemver('1.2.10'), 10210);
});

test('parseVersionJsonManifest supports urls/downloads, notes/releaseNotes, forceUpdate, and rejects invalid payloads', () => {
  const manifest = parseVersionJsonManifest({
    version: 'v1.4.2',
    versionCode: '10402',
    releaseNotes: ['修复深色模式对比度', '优化跨端更新弹窗'],
    forceUpdate: true,
    webUrl: 'https://omnige.ai.studio',
    urls: {
      android: 'https://github.com/org/repo/releases/download/v1.4.2/app.apk',
      windows: 'javascript:alert(1)',
    },
    downloads: {
      windows: 'https://github.com/org/repo/releases/download/v1.4.2/app.exe',
      linuxAppImage: 'https://github.com/org/repo/releases/download/v1.4.2/app.AppImage',
      linuxDeb: 'https://github.com/org/repo/releases/download/v1.4.2/app.deb',
    },
  });

  assert.ok(manifest);
  assert.equal(manifest.version, '1.4.2');
  assert.equal(manifest.versionCode, 10402);
  assert.equal(manifest.forceUpdate, true);
  assert.deepEqual(manifest.releaseNotesList, ['修复深色模式对比度', '优化跨端更新弹窗']);
  assert.equal(
    manifest.urls.android,
    'https://github.com/org/repo/releases/download/v1.4.2/app.apk'
  );
  // 恶意 javascript: URL 应被过滤并回退到安全的 downloads.windows
  assert.equal(
    manifest.urls.windows,
    'https://github.com/org/repo/releases/download/v1.4.2/app.exe'
  );
  assert.equal(
    manifest.urls.linux,
    'https://github.com/org/repo/releases/download/v1.4.2/app.AppImage'
  );

  // 兼容旧版 notes 字符串
  const legacy = parseVersionJsonManifest({
    version: '1.0.5',
    notes: '- 优化启动速度\n- 修复通知提醒',
  });
  assert.ok(legacy);
  assert.equal(legacy.forceUpdate, false);
  assert.deepEqual(legacy.releaseNotesList, ['优化启动速度', '修复通知提醒']);

  // 非法格式安全返回 null
  assert.equal(parseVersionJsonManifest(null), null);
  assert.equal(parseVersionJsonManifest({}), null);
  assert.equal(parseVersionJsonManifest({ version: 'not-a-semver' }), null);

  assert.equal(normalizeReleaseNotes('单行常规更新').text, '单行常规更新');
});

test('shouldAutoPresentUpdatePrompt enforces skip, snooze cooldown, forceUpdate, and manual check overrides', () => {
  const now = 1_700_000_000_000;
  const normalUpdate = {
    status: 'update-available' as const,
    latestVersion: '1.3.0',
    forceUpdate: false,
  };

  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: normalUpdate,
      isManual: false,
      skippedVersions: [],
      snoozedVersions: {},
      now,
    }),
    true
  );

  // 已跳过版本：自动检测不弹
  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: normalUpdate,
      isManual: false,
      skippedVersions: ['v1.3.0'],
      snoozedVersions: {},
      now,
    }),
    false
  );

  // 会话短期冷却：自动检测不弹；过期后重新弹出
  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: normalUpdate,
      isManual: false,
      skippedVersions: [],
      snoozedVersions: { '1.3.0': now + 60_000 },
      now,
    }),
    false
  );
  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: normalUpdate,
      isManual: false,
      skippedVersions: [],
      snoozedVersions: { '1.3.0': now - 1000 },
      now,
    }),
    true
  );

  // 手动检查：忽略跳过与冷却
  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: normalUpdate,
      isManual: true,
      skippedVersions: ['1.3.0'],
      snoozedVersions: { '1.3.0': now + 60_000 },
      now,
    }),
    true
  );

  // forceUpdate：即使自动检测也忽略跳过与冷却
  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: { ...normalUpdate, forceUpdate: true },
      isManual: false,
      skippedVersions: ['1.3.0'],
      snoozedVersions: { '1.3.0': now + 60_000 },
      now,
    }),
    true
  );

  // 已是最新版本不弹
  assert.equal(
    shouldAutoPresentUpdatePrompt({
      result: { status: 'up-to-date', latestVersion: '1.3.0', forceUpdate: true },
      isManual: true,
      skippedVersions: [],
      snoozedVersions: {},
      now,
    }),
    false
  );
});

test('buildCacheBustedUrl and storage parsers handle edge cases safely', () => {
  assert.equal(
    buildCacheBustedUrl('https://api.github.com/repos/a/b/releases/latest?per_page=1#top', 12345),
    'https://api.github.com/repos/a/b/releases/latest?per_page=1&_t=12345#top'
  );
  assert.deepEqual(parseSkippedVersionsStorage('["v1.2.0", "1.2.0", " 1.3.0 "]'), ['1.2.0', '1.3.0']);
  assert.deepEqual(parseSkippedVersionsStorage('not-json'), []);

  const now = 1000;
  assert.deepEqual(
    parseSnoozedVersionsStorage(JSON.stringify({ 'v1.2.0': 5000, '1.1.0': 500 }), now),
    { '1.2.0': 5000 }
  );
});

test('resolvePlatformUpdateAction selects platform-matched actions for Web, PWA, Android, and Tauri', () => {
  const base = {
    webAppUrl: 'https://omnige.ai.studio',
    releaseUrl: 'https://github.com/org/repo/releases/tag/v1.5.0',
    assets: {
      apk: 'https://github.com/org/repo/releases/download/v1.5.0/app.apk',
      exe: 'https://github.com/org/repo/releases/download/v1.5.0/app.exe',
      appImage: 'https://github.com/org/repo/releases/download/v1.5.0/app.AppImage',
      deb: 'https://github.com/org/repo/releases/download/v1.5.0/app.deb',
      dmg: 'https://github.com/org/repo/releases/download/v1.5.0/app.dmg',
    },
    urls: {},
  };

  assert.equal(resolvePlatformUpdateAction({ ...base, platform: 'web', os: 'linux' }).kind, 'web-reload');
  assert.equal(resolvePlatformUpdateAction({ ...base, platform: 'pwa', os: 'ios' }).kind, 'web-reload');

  const android = resolvePlatformUpdateAction({ ...base, platform: 'capacitor', os: 'android' });
  assert.equal(android.kind, 'android-download');
  assert.equal(android.primaryUrl, base.assets.apk);

  const win = resolvePlatformUpdateAction({ ...base, platform: 'tauri', os: 'windows' });
  assert.equal(win.kind, 'desktop-download');
  assert.equal(win.primaryUrl, base.assets.exe);

  const linux = resolvePlatformUpdateAction({ ...base, platform: 'tauri', os: 'linux' });
  assert.equal(linux.kind, 'desktop-download');
  assert.equal(linux.primaryUrl, base.assets.appImage);
  assert.equal(linux.secondaryUrl, base.assets.deb);

  const mac = resolvePlatformUpdateAction({ ...base, platform: 'tauri', os: 'macos' });
  assert.equal(mac.kind, 'desktop-download');
  assert.equal(mac.primaryUrl, base.assets.dmg);
});

test('extractGitHubRepoFromUrl, resolveVersionCheckUrl, and isCrossOriginGitHubReleaseDownloadUrl prevent CORS 302 fetches', () => {
  assert.equal(
    extractGitHubRepoFromUrl('https://github.com/Zhoyi011/OmniGe/releases/latest/download/version.json'),
    'Zhoyi011/OmniGe'
  );
  assert.equal(
    extractGitHubRepoFromUrl('https://github.com/Zhoyi011/OmniGe/releases/download/v1.1.1/version.json'),
    'Zhoyi011/OmniGe'
  );
  assert.equal(
    extractGitHubRepoFromUrl('https://api.github.com/repos/Zhoyi011/OmniGe/releases/latest'),
    'Zhoyi011/OmniGe'
  );
  assert.equal(extractGitHubRepoFromUrl('https://github.com/settings/tokens'), '');

  assert.equal(
    resolveVersionCheckUrl('/version.json', 'https://omnige.ai.studio'),
    'https://omnige.ai.studio/version.json'
  );
  assert.equal(resolveVersionCheckUrl('//evil.example/version.json', 'https://omnige.ai.studio'), undefined);

  assert.equal(
    isCrossOriginGitHubReleaseDownloadUrl(
      'https://github.com/Zhoyi011/OmniGe/releases/latest/download/version.json',
      'https://omnige.ai.studio'
    ),
    true
  );
  assert.equal(
    isCrossOriginGitHubReleaseDownloadUrl(
      'https://github.com/Zhoyi011/OmniGe/releases/download/v1.1.1/version.json',
      'http://localhost:3000'
    ),
    true
  );
  assert.equal(
    isCrossOriginGitHubReleaseDownloadUrl(
      'https://release-assets.githubusercontent.com/github-production-release-asset/123/version.json',
      'https://omnige.ai.studio'
    ),
    true
  );
  // GitHub REST API、同源托管及自定义镜像支持跨域，不应拦截
  assert.equal(
    isCrossOriginGitHubReleaseDownloadUrl(
      'https://api.github.com/repos/Zhoyi011/OmniGe/releases/latest',
      'https://omnige.ai.studio'
    ),
    false
  );
  assert.equal(
    isCrossOriginGitHubReleaseDownloadUrl(
      'https://omnige.ai.studio/version.json',
      'https://omnige.ai.studio'
    ),
    false
  );
  assert.equal(
    isCrossOriginGitHubReleaseDownloadUrl(
      'https://cdn.omnige.example/releases/version.json',
      'https://omnige.ai.studio'
    ),
    false
  );
});

