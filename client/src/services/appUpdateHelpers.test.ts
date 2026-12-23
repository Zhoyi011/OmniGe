import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PENDING_WEB_RELOAD_TTL_MS,
  SAME_BUILD_RELOAD_SUPPRESS_MS,
  buildCacheBustedUrl,
  compareSemver,
  computeVersionCodeFromSemver,
  evaluatePendingWebReload,
  extractGitHubRepoFromUrl,
  formatDisplayVersion,
  isCrossOriginGitHubReleaseDownloadUrl,
  isSameOriginBuildNewer,
  isUpdateAvailable,
  normalizeReleaseNotes,
  parsePendingWebReloadStorage,
  parseReleaseBodySections,
  parseSameBuildReloadAck,
  parseSemver,
  parseSkippedVersionsStorage,
  parseSnoozedVersionsStorage,
  parseVersionJsonManifest,
  pruneObsoleteSkippedVersions,
  pruneObsoleteSnoozedVersions,
  resolveMatchingWhatsNewPayload,
  resolvePlatformUpdateAction,
  resolveVersionCheckUrl,
  shouldAutoPresentUpdatePrompt,
  shouldShowWhatsNewModal,
  shouldSuppressSameBuildReload,
  stripRefreshParamFromUrl,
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

test('formatDisplayVersion and parseVersionJsonManifest handle buildId and builtAt metadata', () => {
  assert.equal(formatDisplayVersion('1.2.3'), 'v1.2.3');
  assert.equal(formatDisplayVersion('v1.2.3'), 'v1.2.3');
  assert.equal(formatDisplayVersion('  V2.0.0  '), 'v2.0.0');
  assert.equal(formatDisplayVersion(''), '');

  const manifest = parseVersionJsonManifest({
    version: '1.1.2',
    buildId: '1.1.2-m1abc2',
    builtAt: '2026-12-23T03:00:00.000Z',
  });
  assert.ok(manifest);
  assert.equal(manifest.buildId, '1.1.2-m1abc2');
  assert.equal(manifest.builtAt, '2026-12-23T03:00:00.000Z');
});

test('isSameOriginBuildNewer compares semver first and falls back to buildId changes', () => {
  assert.equal(
    isSameOriginBuildNewer({
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-aaa',
      manifest: { version: '1.1.0', buildId: '1.1.0-bbb' },
    }),
    true
  );
  assert.equal(
    isSameOriginBuildNewer({
      currentVersion: '1.2.0',
      currentBuildId: '1.2.0-aaa',
      manifest: { version: '1.1.0', buildId: '1.1.0-bbb' },
    }),
    false
  );
  assert.equal(
    isSameOriginBuildNewer({
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-aaa',
      manifest: { version: '1.0.0', buildId: '1.0.0-bbb' },
    }),
    true
  );
  assert.equal(
    isSameOriginBuildNewer({
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-aaa',
      manifest: { version: '1.0.0', buildId: '1.0.0-aaa' },
    }),
    false
  );
  assert.equal(
    isSameOriginBuildNewer({
      currentVersion: '1.0.0',
      manifest: { version: '1.0.0' },
    }),
    false
  );
});

test('pending web reload evaluation and same-build suppression prevent infinite popup loops', () => {
  const now = 1_700_000_000_000;
  const raw = JSON.stringify({
    targetVersion: 'v1.1.2',
    previousVersion: 'v1.0.0',
    previousBuildId: '1.0.0-old',
    createdAt: now - 5_000,
  });

  const parsed = parsePendingWebReloadStorage(raw, now);
  assert.ok(parsed);
  assert.equal(parsed.targetVersion, '1.1.2');
  assert.equal(parsed.previousVersion, '1.0.0');

  // 过期记录自动丢弃
  assert.equal(parsePendingWebReloadStorage(raw, now + PENDING_WEB_RELOAD_TTL_MS + 1000), null);

  assert.equal(
    evaluatePendingWebReload({ pending: null, currentVersion: '1.0.0' }),
    'none'
  );
  // 版本号追平目标版本 -> succeeded
  assert.equal(
    evaluatePendingWebReload({
      pending: parsed,
      currentVersion: '1.1.2',
      currentBuildId: '1.1.2-new',
    }),
    'succeeded'
  );
  // 版本号未变但 buildId 已更换 -> 新构建已接管
  assert.equal(
    evaluatePendingWebReload({
      pending: parsed,
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-new',
    }),
    'succeeded'
  );
  // 刷新后版本和 buildId 都未变 -> unchanged
  assert.equal(
    evaluatePendingWebReload({
      pending: parsed,
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-old',
    }),
    'unchanged'
  );

  // 同构建抑制检查
  const ackRaw = JSON.stringify({
    targetVersion: 'v1.1.2',
    currentVersion: 'v1.0.0',
    currentBuildId: '1.0.0-old',
    acknowledgedAt: now - 10_000,
  });
  const ack = parseSameBuildReloadAck(ackRaw, now);
  assert.ok(ack);
  assert.equal(
    shouldSuppressSameBuildReload({
      ack,
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-old',
      latestVersion: '1.1.2',
      now,
    }),
    true
  );
  // 新版本发布后不再抑制
  assert.equal(
    shouldSuppressSameBuildReload({
      ack,
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-old',
      latestVersion: '1.1.3',
      now,
    }),
    false
  );
  // 构建已变更后不再抑制
  assert.equal(
    shouldSuppressSameBuildReload({
      ack,
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-new',
      latestVersion: '1.1.2',
      now,
    }),
    false
  );
  // 超过冷却时长后不再抑制
  assert.equal(
    shouldSuppressSameBuildReload({
      ack,
      currentVersion: '1.0.0',
      currentBuildId: '1.0.0-old',
      latestVersion: '1.1.2',
      now: now + SAME_BUILD_RELOAD_SUPPRESS_MS + 1000,
    }),
    false
  );
});

test('pruneObsoleteSkippedVersions, pruneObsoleteSnoozedVersions, and stripRefreshParamFromUrl clean stale state', () => {
  const now = 1_700_000_000_000;
  assert.deepEqual(
    pruneObsoleteSkippedVersions(['v1.0.0', '1.1.0', '1.1.2', '1.2.0'], '1.1.2'),
    ['1.2.0']
  );
  assert.deepEqual(
    pruneObsoleteSnoozedVersions(
      {
        '1.0.0': now + 60_000,
        '1.1.2': now + 60_000,
        '1.2.0': now + 60_000,
        '1.3.0': now - 1000,
      },
      '1.1.2',
      now
    ),
    { '1.2.0': now + 60_000 }
  );

  assert.equal(
    stripRefreshParamFromUrl('https://omnige.ai.studio/chat?room=1&_refresh=12345#bottom'),
    'https://omnige.ai.studio/chat?room=1#bottom'
  );
  assert.equal(
    stripRefreshParamFromUrl('https://omnige.ai.studio/chat?room=1'),
    'https://omnige.ai.studio/chat?room=1'
  );
});

test('parseVersionJsonManifest and parseReleaseBodySections extract devNote and strip web footer cleanly', () => {
  const manifest = parseVersionJsonManifest({
    version: '1.1.3',
    releaseNotes: '新增更新后弹窗\n修复缓存残留',
    devNote: '  感谢陪伴，继续打磨！  ',
  });
  assert.ok(manifest);
  assert.equal(manifest.devNote, '感谢陪伴，继续打磨！');

  const parsedWithDev = parseReleaseBodySections(
    [
      '### 更新说明',
      '- 新增更新说明弹窗',
      '- 修复版本显示问题',
      '',
      '### 程序员的话',
      '> 感谢大家一路反馈',
      '> 下个版本见！',
      '',
      '### 🌐 Web / PWA 在线版',
      '- AI Studio Publish: https://omnige.ai.studio',
    ].join('\n')
  );
  assert.deepEqual(parsedWithDev.releaseNotesList, ['新增更新说明弹窗', '修复版本显示问题']);
  assert.equal(parsedWithDev.devNote, '感谢大家一路反馈\n下个版本见！');
  assert.ok(!parsedWithDev.releaseNotes?.includes('AI Studio Publish'));

  const parsedWithoutDev = parseReleaseBodySections(
    '### 更新说明\n仅常规优化\n\n### 🌐 Web / PWA 在线版\n- AI Studio Publish: https://omnige.ai.studio'
  );
  assert.equal(parsedWithoutDev.devNote, undefined);
  assert.equal(parsedWithoutDev.releaseNotes, '仅常规优化');
});

test('resolveMatchingWhatsNewPayload and shouldShowWhatsNewModal strictly match currentVersion and dedupe by seenVersion', () => {
  // 远端 1.1.3 与本地运行 1.0.0 不匹配 -> 严禁错弹
  const mismatched = resolveMatchingWhatsNewPayload({
    currentVersion: '1.0.0',
    remoteResult: {
      latestVersion: '1.1.3',
      releaseNotes: '新版本说明',
      releaseNotesList: ['新版本说明'],
      devNote: '开发者寄语',
    },
  });
  assert.equal(mismatched, null);

  // 同源 /version.json 版本与 currentVersion 完全一致且携带 devNote -> 正常弹出
  const matched = resolveMatchingWhatsNewPayload({
    currentVersion: '1.1.3',
    sameOriginManifest: parseVersionJsonManifest({
      version: '1.1.3',
      releaseNotes: '- 优化启动速度\n- 修复弹窗重复',
      devNote: '辛苦啦，一起变得更好。',
    }),
  });
  assert.ok(matched);
  assert.equal(matched.version, '1.1.3');
  assert.equal(matched.source, 'same-origin');
  assert.equal(matched.devNote, '辛苦啦，一起变得更好。');

  // 未读（旧版本升级用户） -> 弹出
  assert.equal(
    shouldShowWhatsNewModal({
      currentVersion: '1.1.3',
      seenVersion: '1.1.2',
      payload: matched,
    }),
    true
  );

  // 首次新装（seenVersion 为 null）且有有效内容 -> 仅弹一次
  assert.equal(
    shouldShowWhatsNewModal({
      currentVersion: '1.1.3',
      seenVersion: null,
      payload: matched,
    }),
    true
  );

  // 已读（seenVersion === currentVersion） -> 不再重复弹出
  assert.equal(
    shouldShowWhatsNewModal({
      currentVersion: '1.1.3',
      seenVersion: 'v1.1.3',
      payload: matched,
    }),
    false
  );

  // 无任何可展示内容 -> 不弹出
  assert.equal(
    shouldShowWhatsNewModal({
      currentVersion: '1.1.3',
      seenVersion: '1.1.2',
      payload: { version: '1.1.3', releaseNotesList: [], source: 'build' },
    }),
    false
  );

  // build 常量为空时可回退至版本一致的 remoteResult
  const remoteMatched = resolveMatchingWhatsNewPayload({
    currentVersion: '1.1.3',
    buildNotes: '',
    buildDevNote: '',
    remoteResult: {
      latestVersion: '1.1.3',
      releaseNotes: '修复已知问题',
      releaseNotesList: [],
      devNote: '谢谢支持！',
    },
  });
  assert.ok(remoteMatched);
  assert.equal(remoteMatched.source, 'remote');
  assert.equal(remoteMatched.devNote, '谢谢支持！');
});



