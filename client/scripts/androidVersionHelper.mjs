// client/scripts/androidVersionHelper.mjs
// Pure helper for deterministic, non-downgrading Android versionCode management.

/**
 * Compute semver-based baseline versionCode: major * 10000 + minor * 100 + patch
 * @param {string} rawVersion
 * @returns {number}
 */
export function computeSemverVersionCode(rawVersion) {
  const normalized = String(rawVersion || '1.0.0').replace(/^v/i, '');
  const cleanSemver = normalized.split('-')[0];
  const parts = cleanSemver.split('.').map((n) => parseInt(n, 10) || 0);
  const [major = 1, minor = 0, patch = 0] = parts;
  return major * 10000 + minor * 100 + patch;
}

/**
 * Extract existing versionCode integer from android/app/build.gradle contents.
 * @param {string} gradleContent
 * @returns {number | null}
 */
export function parseExistingVersionCode(gradleContent) {
  if (typeof gradleContent !== 'string' || !gradleContent) return null;
  const match = gradleContent.match(/\bversionCode\s+(\d+)/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Determine the next Android versionCode without accidentally downgrading
 * an existing build.gradle versionCode during routine `cap:sync`.
 *
 * Priority:
 * 1. Explicit positive integer `envVersionCode` (`ANDROID_VERSION_CODE`)
 * 2. Explicit bump flag `shouldBump` (`ANDROID_VERSION_CODE_BUMP=1|true`) -> max(existing, semverBase) + 1
 * 3. Preserve higher existing value -> max(existing, semverBase)
 *
 * @param {{
 *   rawVersion?: string;
 *   existingVersionCode?: number | null;
 *   envVersionCode?: string | number | null;
 *   shouldBump?: boolean | string | null;
 * }} options
 * @returns {{ versionCode: number; semverBase: number; reason: 'env' | 'bump' | 'preserved' | 'semver' }}
 */
export function resolveNextAndroidVersionCode(options = {}) {
  const semverBase = computeSemverVersionCode(options.rawVersion || '1.0.0');
  const existing =
    typeof options.existingVersionCode === 'number' &&
    Number.isFinite(options.existingVersionCode) &&
    options.existingVersionCode > 0
      ? Math.floor(options.existingVersionCode)
      : null;

  const rawEnv =
    options.envVersionCode !== undefined && options.envVersionCode !== null
      ? String(options.envVersionCode).trim()
      : '';
  if (rawEnv && /^\d+$/.test(rawEnv)) {
    const explicit = Number.parseInt(rawEnv, 10);
    if (Number.isFinite(explicit) && explicit > 0) {
      return { versionCode: explicit, semverBase, reason: 'env' };
    }
  }

  const bumpVal =
    typeof options.shouldBump === 'boolean'
      ? options.shouldBump
      : ['1', 'true', 'yes'].includes(String(options.shouldBump || '').trim().toLowerCase());

  if (bumpVal) {
    const base = existing !== null ? Math.max(existing, semverBase) : semverBase;
    return { versionCode: base + 1, semverBase, reason: 'bump' };
  }

  if (existing !== null && existing > semverBase) {
    return { versionCode: existing, semverBase, reason: 'preserved' };
  }

  return { versionCode: semverBase, semverBase, reason: 'semver' };
}

/**
 * Normalize hardcoded numeric `com.google.android.gms.version` meta-data values
 * in AndroidManifest.xml so they safely reference `@integer/google_play_services_version`.
 * Leaves manifests without that meta-data untouched.
 *
 * @param {string} manifestXml
 * @returns {{ manifest: string; changed: boolean }}
 */
export function normalizeGmsVersionMetaData(manifestXml) {
  if (typeof manifestXml !== 'string' || !manifestXml.includes('com.google.android.gms.version')) {
    return { manifest: manifestXml, changed: false };
  }

  let changed = false;
  const tagRegex = /<meta-data\b[^>]*android:name="com\.google\.android\.gms\.version"[^>]*\/?>/gi;
  const updated = manifestXml.replace(tagRegex, (tag) => {
    if (tag.includes('android:value="@integer/google_play_services_version"')) {
      return tag;
    }
    if (/android:value="\d+"/.test(tag)) {
      changed = true;
      return tag.replace(
        /android:value="\d+"/,
        'android:value="@integer/google_play_services_version"'
      );
    }
    return tag;
  });

  return { manifest: updated, changed };
}
