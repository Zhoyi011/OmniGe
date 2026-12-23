import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LANDING_CONFIG,
  formatLandingVersionTag,
  normalizeLandingConfig,
  resolveLandingDisplayVersion,
} from './portalConfig.ts';

test('formatLandingVersionTag normalizes semver and custom tags cleanly', () => {
  assert.equal(formatLandingVersionTag('1.1.2'), 'v1.1.2');
  assert.equal(formatLandingVersionTag('v1.1.2'), 'v1.1.2');
  assert.equal(formatLandingVersionTag(' V2.0.0-beta.1 '), 'v2.0.0-beta.1');
  assert.equal(formatLandingVersionTag('2026-preview'), '2026-preview');
  assert.equal(formatLandingVersionTag('beta-channel'), 'beta-channel');
  assert.equal(formatLandingVersionTag('   '), '');
  assert.equal(formatLandingVersionTag(null), '');
});

test('resolveLandingDisplayVersion honors manual override only when auto-sync is disabled', () => {
  // 默认开启自动同步：取 build 与 release 中较高者
  assert.deepEqual(
    resolveLandingDisplayVersion({
      config: { version: 'v1.0.0', versionAutoSync: true },
      buildVersion: '1.1.0',
      latestReleaseVersion: '1.1.5',
    }),
    { displayVersion: 'v1.1.5', source: 'release' }
  );

  // 构建版本高于远端发布版本时，优先构建版本
  assert.deepEqual(
    resolveLandingDisplayVersion({
      config: { version: '', versionAutoSync: true },
      buildVersion: '1.2.0',
      latestReleaseVersion: '1.1.5',
    }),
    { displayVersion: 'v1.2.0', source: 'build' }
  );

  // 仅存在构建版本
  assert.deepEqual(
    resolveLandingDisplayVersion({
      config: { version: '', versionAutoSync: true },
      buildVersion: '1.1.2',
      latestReleaseVersion: null,
    }),
    { displayVersion: 'v1.1.2', source: 'build' }
  );

  // 关闭自动同步且有手动值：优先手动覆盖
  assert.deepEqual(
    resolveLandingDisplayVersion({
      config: { version: '1.9.9-rc.1', versionAutoSync: false },
      buildVersion: '1.1.2',
      latestReleaseVersion: '1.1.5',
    }),
    { displayVersion: 'v1.9.9-rc.1', source: 'manual' }
  );

  // 关闭自动同步但手动值留空：优雅回退到自动检测版本
  assert.deepEqual(
    resolveLandingDisplayVersion({
      config: { version: '', versionAutoSync: false },
      buildVersion: '1.1.2',
      latestReleaseVersion: '1.1.5',
    }),
    { displayVersion: 'v1.1.5', source: 'release' }
  );

  // 所有来源都缺失：安全兜底 v1.0.0
  assert.deepEqual(
    resolveLandingDisplayVersion({
      config: { version: '', versionAutoSync: true },
      buildVersion: '',
      latestReleaseVersion: '',
    }),
    { displayVersion: 'v1.0.0', source: 'fallback' }
  );
});

test('normalizeLandingConfig migrates legacy configs safely', () => {
  // 旧配置为硬编码默认值 v1.0.0 且无 versionAutoSync -> 自动升级为 auto-sync
  const legacyDefault = normalizeLandingConfig({ version: 'v1.0.0' });
  assert.equal(legacyDefault.versionAutoSync, true);
  assert.equal(legacyDefault.version, 'v1.0.0');

  // 旧配置为空版本且无 versionAutoSync -> auto-sync
  const legacyEmpty = normalizeLandingConfig({ version: '' });
  assert.equal(legacyEmpty.versionAutoSync, true);

  // 旧配置为管理员手动修改过的版本 v1.1.2 且无 versionAutoSync -> 保留手动覆盖意图
  const legacyCustom = normalizeLandingConfig({ version: '1.1.2' });
  assert.equal(legacyCustom.versionAutoSync, false);
  assert.equal(legacyCustom.version, 'v1.1.2');

  // 显式指定 versionAutoSync 时严格遵循
  const explicitAuto = normalizeLandingConfig({ version: '1.1.2', versionAutoSync: true });
  assert.equal(explicitAuto.versionAutoSync, true);

  const explicitManual = normalizeLandingConfig({ version: 'v1.0.0', versionAutoSync: false });
  assert.equal(explicitManual.versionAutoSync, false);

  assert.equal(DEFAULT_LANDING_CONFIG.versionAutoSync, true);
  assert.equal(DEFAULT_LANDING_CONFIG.version, '');
});
