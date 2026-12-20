import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSemverVersionCode,
  normalizeGmsVersionMetaData,
  parseExistingVersionCode,
  resolveNextAndroidVersionCode,
} from './androidVersionHelper.mjs';

test('computeSemverVersionCode computes major*10000 + minor*100 + patch', () => {
  assert.equal(computeSemverVersionCode('1.0.0'), 10000);
  assert.equal(computeSemverVersionCode('v1.2.3-beta.1'), 10203);
  assert.equal(computeSemverVersionCode('2.0.5'), 20005);
});

test('parseExistingVersionCode extracts integer versionCode from build.gradle', () => {
  const gradle = `
    defaultConfig {
      applicationId "com.omnige.app"
      versionCode 10002
      versionName "1.0.0"
    }
  `;
  assert.equal(parseExistingVersionCode(gradle), 10002);
  assert.equal(parseExistingVersionCode('defaultConfig {}'), null);
});

test('resolveNextAndroidVersionCode preserves higher existing versionCode to prevent downgrade', () => {
  assert.deepEqual(
    resolveNextAndroidVersionCode({ rawVersion: '1.0.0', existingVersionCode: 10002 }),
    { versionCode: 10002, semverBase: 10000, reason: 'preserved' }
  );

  // Higher semver upgrades cleanly
  assert.deepEqual(
    resolveNextAndroidVersionCode({ rawVersion: '1.1.0', existingVersionCode: 10002 }),
    { versionCode: 10100, semverBase: 10100, reason: 'semver' }
  );

  // Explicit bump increments max(existing, semver)
  assert.deepEqual(
    resolveNextAndroidVersionCode({ rawVersion: '1.0.0', existingVersionCode: 10002, shouldBump: true }),
    { versionCode: 10003, semverBase: 10000, reason: 'bump' }
  );

  // Explicit ANDROID_VERSION_CODE overrides everything
  assert.deepEqual(
    resolveNextAndroidVersionCode({ rawVersion: '1.0.0', existingVersionCode: 10002, envVersionCode: '10010' }),
    { versionCode: 10010, semverBase: 10000, reason: 'env' }
  );
});

test('normalizeGmsVersionMetaData replaces hardcoded numeric GMS version with resource ref', () => {
  const broken = `
    <application>
      <meta-data
          android:name="com.google.android.gms.version"
          android:value="12451000" />
    </application>
  `;
  const fixed = normalizeGmsVersionMetaData(broken);
  assert.equal(fixed.changed, true);
  assert.match(fixed.manifest, /android:value="@integer\/google_play_services_version"/);

  const clean = normalizeGmsVersionMetaData(fixed.manifest);
  assert.equal(clean.changed, false);

  const absent = '<application><activity android:name=".MainActivity" /></application>';
  assert.deepEqual(normalizeGmsVersionMetaData(absent), { manifest: absent, changed: false });
});
