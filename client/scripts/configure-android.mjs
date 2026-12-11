// client/scripts/configure-android.mjs
// Deterministic Capacitor Android release signing, version sync, and deep-link patcher.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDir = path.resolve(__dirname, '..');
const androidDir = path.join(clientDir, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('❌ [configure-android] client/android directory not found. Run "npx cap add android" first.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(clientDir, 'package.json'), 'utf-8'));
const rawVersion = (process.env.APP_VERSION || pkg.version || '1.0.0').replace(/^v/, '');
const cleanSemver = rawVersion.split('-')[0];
const parts = cleanSemver.split('.').map((n) => parseInt(n, 10) || 0);
const [major = 1, minor = 0, patch = 0] = parts;
const versionCode = Number(process.env.ANDROID_VERSION_CODE || major * 10000 + minor * 100 + patch);

// 1. Patch android/app/build.gradle
const appGradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf-8');

  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${rawVersion}"`);

  const signingMarker = '// OMNIGE_SIGNING_CONFIG';
  if (!gradle.includes(signingMarker)) {
    const signingBlock = `
    ${signingMarker}
    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH") ?: System.getenv("KEYSTORE_PATH")
            def ksPassword = System.getenv("KEYSTORE_PASSWORD") ?: System.getenv("PASSWORD")
            def ksAlias = System.getenv("KEY_ALIAS") ?: System.getenv("key_alias")
            def kPassword = System.getenv("KEY_PASSWORD") ?: ksPassword
            if (ksPath && ksPassword && ksAlias && new File(ksPath).exists()) {
                storeFile file(ksPath)
                storePassword ksPassword
                keyAlias ksAlias
                keyPassword kPassword
            }
        }
    }
`;
    gradle = gradle.replace(/buildTypes\s*\{/, `${signingBlock}\n    buildTypes {`);
  }

  if (!gradle.includes('OMNIGE_RELEASE_SIGNING')) {
    gradle = gradle.replace(
      /(buildTypes\s*\{\s*[\r\n]+\s*release\s*\{)/,
      `$1\n            // OMNIGE_RELEASE_SIGNING\n            if (signingConfigs.release.storeFile != null) {\n                signingConfig signingConfigs.release\n            }`
    );
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf-8');
  console.log(`✅ [configure-android] Updated build.gradle (versionName=${rawVersion}, versionCode=${versionCode})`);
}

// 2. Patch AndroidManifest.xml with com.omnige.app://auth/callback deep link
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf-8');
  if (!manifest.includes('android:scheme="com.omnige.app"')) {
    const deepLinkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.omnige.app" android:host="auth" />
            </intent-filter>`;
    manifest = manifest.replace(/(<\/activity>)/, `${deepLinkFilter}\n        $1`);
    fs.writeFileSync(manifestPath, manifest, 'utf-8');
    console.log('✅ [configure-android] Added com.omnige.app deep-link intent filter to AndroidManifest.xml');
  }
}

// 3. Copy app launcher icons from public/ if target mipmaps exist
const icon512 = path.join(clientDir, 'public', 'pwa-512x512.png');
const icon192 = path.join(clientDir, 'public', 'pwa-192x192.png');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
if (fs.existsSync(icon512) && fs.existsSync(resDir)) {
  const densities = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
  for (const density of densities) {
    const dir = path.join(resDir, density);
    if (!fs.existsSync(dir)) continue;
    const src = density === 'mipmap-mdpi' || density === 'mipmap-hdpi' ? (fs.existsSync(icon192) ? icon192 : icon512) : icon512;
    for (const targetName of ['ic_launcher.png', 'ic_launcher_round.png']) {
      const target = path.join(dir, targetName);
      if (fs.existsSync(target)) {
        fs.copyFileSync(src, target);
      }
    }
  }
  console.log('✅ [configure-android] Synced launcher icons from client/public');
}
