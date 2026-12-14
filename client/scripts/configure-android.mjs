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

// 2. Patch AndroidManifest.xml with com.omnige.app://auth/callback deep link & audio permissions
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf-8');
  let manifestChanged = false;

  if (!manifest.includes('android:scheme="com.omnige.app"')) {
    const deepLinkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.omnige.app" android:host="auth" />
            </intent-filter>`;
    manifest = manifest.replace(/(<\/activity>)/, `${deepLinkFilter}\n        $1`);
    manifestChanged = true;
    console.log('✅ [configure-android] Added com.omnige.app deep-link intent filter to AndroidManifest.xml');
  }

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />',
    '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
  ];
  const missingPermissions = requiredPermissions.filter((perm) => {
    const nameMatch = perm.match(/android:name="([^"]+)"/);
    return nameMatch ? !manifest.includes(nameMatch[1]) : false;
  });

  if (missingPermissions.length > 0) {
    const permBlock = `\n    <!-- OMNIGE_VOICE_PERMISSIONS -->\n    ${missingPermissions.join('\n    ')}\n`;
    if (manifest.includes('<application')) {
      manifest = manifest.replace(/(\s*<application\b)/, `${permBlock}$1`);
    } else {
      manifest = manifest.replace(/(<\/manifest>)/, `${permBlock}$1`);
    }
    manifestChanged = true;
    console.log(`✅ [configure-android] Added ${missingPermissions.length} audio permissions to AndroidManifest.xml`);
  }

  if (manifestChanged) {
    fs.writeFileSync(manifestPath, manifest, 'utf-8');
  }
}

// 2b. Patch MainActivity.java so Android WebView grants WebRTC AUDIO_CAPTURE when RECORD_AUDIO is granted
const javaSrcDir = path.join(androidDir, 'app', 'src', 'main', 'java');
function findMainActivityFile(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findMainActivityFile(full);
      if (nested) return nested;
    } else if (entry.isFile() && entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityJavaPath = findMainActivityFile(javaSrcDir);
if (mainActivityJavaPath) {
  let javaCode = fs.readFileSync(mainActivityJavaPath, 'utf-8');
  if (!javaCode.includes('OMNIGE_VOICE_PERMISSIONS')) {
    const pkgMatch = javaCode.match(/^package\s+([^;]+);/m);
    const packageDecl = pkgMatch ? `package ${pkgMatch[1]};` : 'package com.omnige.app;';
    const patchedJava = `${packageDecl}

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    // OMNIGE_VOICE_PERMISSIONS
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    boolean wantsAudioOnly = request != null && request.getResources() != null;
                    if (wantsAudioOnly) {
                        for (String res : request.getResources()) {
                            if (!PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                                wantsAudioOnly = false;
                                break;
                            }
                        }
                    }
                    if (
                        wantsAudioOnly &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED
                    ) {
                        MainActivity.this.runOnUiThread(() -> {
                            try {
                                request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                            } catch (IllegalStateException ignored) {
                                // Request already handled
                            }
                        });
                        return;
                    }
                    super.onPermissionRequest(request);
                }
            });
        }
    }
}
`;
    fs.writeFileSync(mainActivityJavaPath, patchedJava, 'utf-8');
    console.log('✅ [configure-android] Patched MainActivity.java for WebView WebRTC audio permissions');
  }
}

// 3. Sync app launcher icons & Android 8+ adaptive icon resources from client/public/
const publicDir = path.join(clientDir, 'public');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');

function resolveFirstExistingIcon(candidates) {
  for (const filename of candidates) {
    const fullPath = path.join(publicDir, filename);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      return { filename, fullPath };
    }
  }
  return null;
}

const highResCandidates = [
  'pwa-512x512.png',
  'icon-512.png',
  'pwa-maskable-512x512.png',
  'pwa-192x192.png',
  'icon-192.png',
  'apple-touch-icon.png',
];

const mediumResCandidates = [
  'pwa-192x192.png',
  'icon-192.png',
  'pwa-512x512.png',
  'icon-512.png',
  'pwa-maskable-512x512.png',
  'apple-touch-icon.png',
];

const foregroundCandidates = [
  'pwa-maskable-512x512.png',
  'pwa-512x512.png',
  'icon-512.png',
  'pwa-192x192.png',
  'icon-192.png',
  'apple-touch-icon.png',
];

const highResIcon = resolveFirstExistingIcon(highResCandidates);
const mediumResIcon = resolveFirstExistingIcon(mediumResCandidates);
const foregroundIcon = resolveFirstExistingIcon(foregroundCandidates);

if (!highResIcon && !mediumResIcon && !foregroundIcon) {
  console.error(
    `❌ [configure-android] No app icon PNGs found in ${publicDir}. Searched: ${highResCandidates.join(', ')}. Keeping default Android icons.`
  );
} else if (!fs.existsSync(resDir)) {
  console.error(`❌ [configure-android] Android res directory not found: ${resDir}`);
} else {
  const highResSrc = (highResIcon || mediumResIcon || foregroundIcon).fullPath;
  const mediumResSrc = (mediumResIcon || highResIcon || foregroundIcon).fullPath;
  const foregroundSrc = (foregroundIcon || highResIcon || mediumResIcon).fullPath;

  console.log(
    `🎨 [configure-android] Resolved launcher icons -> highRes=${path.basename(highResSrc)}, mediumRes=${path.basename(mediumResSrc)}, foreground=${path.basename(foregroundSrc)}`
  );

  // 3a. Copy ic_launcher.png, ic_launcher_round.png, and ic_launcher_foreground.png into all mipmap-* density folders
  const densities = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
  let copiedCount = 0;

  for (const density of densities) {
    const dir = path.join(resDir, density);
    fs.mkdirSync(dir, { recursive: true });

    const baseIconSrc = density === 'mipmap-mdpi' || density === 'mipmap-hdpi' ? mediumResSrc : highResSrc;
    fs.copyFileSync(baseIconSrc, path.join(dir, 'ic_launcher.png'));
    fs.copyFileSync(baseIconSrc, path.join(dir, 'ic_launcher_round.png'));
    fs.copyFileSync(foregroundSrc, path.join(dir, 'ic_launcher_foreground.png'));
    copiedCount += 3;
  }

  // 3b. Ensure @color/ic_launcher_background exists without creating duplicate resource definitions
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const brandBgColor = '#121212';
  const colorDeclRegex = /(<color\s+name="ic_launcher_background"[^>]*>)([\s\S]*?)(<\/color>)/i;
  let updatedExistingBgColor = false;

  for (const entry of fs.readdirSync(valuesDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.xml')) continue;
    const xmlPath = path.join(valuesDir, entry.name);
    const xmlContent = fs.readFileSync(xmlPath, 'utf-8');
    if (colorDeclRegex.test(xmlContent)) {
      const nextContent = xmlContent.replace(colorDeclRegex, `$1${brandBgColor}$3`);
      fs.writeFileSync(xmlPath, nextContent, 'utf-8');
      updatedExistingBgColor = true;
      console.log(`✅ [configure-android] Updated ic_launcher_background color in values/${entry.name} -> ${brandBgColor}`);
    }
  }

  if (!updatedExistingBgColor) {
    const bgColorXmlPath = path.join(valuesDir, 'ic_launcher_background.xml');
    const bgColorXml = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${brandBgColor}</color>\n</resources>\n`;
    fs.writeFileSync(bgColorXmlPath, bgColorXml, 'utf-8');
    console.log(`✅ [configure-android] Created values/ic_launcher_background.xml (${brandBgColor})`);
  }

  // If Capacitor generated drawable/ic_launcher_background.xml (default green grid), replace it with solid brand color
  const drawableBgPath = path.join(resDir, 'drawable', 'ic_launcher_background.xml');
  if (fs.existsSync(drawableBgPath)) {
    const solidBgXml = `<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n    <solid android:color="@color/ic_launcher_background"/>\n</shape>\n`;
    fs.writeFileSync(drawableBgPath, solidBgXml, 'utf-8');
    console.log('✅ [configure-android] Replaced drawable/ic_launcher_background.xml with solid brand background');
  }

  // 3c. Update mipmap-anydpi-v26/ic_launcher.xml and ic_launcher_round.xml so Android 8+ uses @mipmap/ic_launcher_foreground
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`;

  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf-8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf-8');

  console.log(`✅ [configure-android] Synced ${copiedCount} mipmap PNGs and updated mipmap-anydpi-v26 adaptive icon XMLs`);
}

// 4. Configure native Google Auth plugin (server_client_id & synced capacitor.config.json)
// 注意：向 Google 请求 idToken 时必须使用 Web Client ID，切勿使用 Android Client ID。
const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '40732289282-aun1bipor3mpmgl7s5kaki6080q2id59.apps.googleusercontent.com';
const googleWebClientId = (
  process.env.VITE_GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID
).trim();

if (!googleWebClientId) {
  console.warn('⚠️ [configure-android] Empty Google Web Client ID, skipping GoogleAuth injection.');
} else {
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const stringsXmlPath = path.join(valuesDir, 'strings.xml');
  const serverClientIdRegex = /(<string\s+name="server_client_id"[^>]*>)([\s\S]*?)(<\/string>)/i;

  if (fs.existsSync(stringsXmlPath)) {
    let stringsXml = fs.readFileSync(stringsXmlPath, 'utf-8');
    if (serverClientIdRegex.test(stringsXml)) {
      stringsXml = stringsXml.replace(serverClientIdRegex, `$1${googleWebClientId}$3`);
    } else if (/<\/resources>/i.test(stringsXml)) {
      stringsXml = stringsXml.replace(
        /<\/resources>/i,
        `    <string name="server_client_id">${googleWebClientId}</string>\n</resources>`
      );
    } else {
      stringsXml += `\n<resources>\n    <string name="server_client_id">${googleWebClientId}</string>\n</resources>\n`;
    }
    fs.writeFileSync(stringsXmlPath, stringsXml, 'utf-8');
    console.log('✅ [configure-android] Updated values/strings.xml server_client_id');
  } else {
    const stringsXml = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="server_client_id">${googleWebClientId}</string>\n</resources>\n`;
    fs.writeFileSync(stringsXmlPath, stringsXml, 'utf-8');
    console.log('✅ [configure-android] Created values/strings.xml with server_client_id');
  }

  // Sync effective GoogleAuth options into android/app/src/main/assets/capacitor.config.json
  const syncedCapConfigPath = path.join(androidDir, 'app', 'src', 'main', 'assets', 'capacitor.config.json');
  if (fs.existsSync(syncedCapConfigPath)) {
    try {
      const capConfig = JSON.parse(fs.readFileSync(syncedCapConfigPath, 'utf-8'));
      capConfig.plugins = capConfig.plugins || {};
      capConfig.plugins.GoogleAuth = {
        ...(capConfig.plugins.GoogleAuth || {}),
        scopes: ['profile', 'email'],
        clientId: googleWebClientId,
        serverClientId: googleWebClientId,
        forceCodeForRefreshToken: false,
      };
      fs.writeFileSync(syncedCapConfigPath, `${JSON.stringify(capConfig, null, 2)}\n`, 'utf-8');
      console.log('✅ [configure-android] Synced GoogleAuth Web Client ID into assets/capacitor.config.json');
    } catch (err) {
      console.warn('⚠️ [configure-android] Failed to update assets/capacitor.config.json:', err);
    }
  }
}


