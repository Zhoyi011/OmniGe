// client/scripts/androidIconConfigHelper.mjs
// Pure helpers for Android launcher & adaptive icon resource generation.
import fs from 'node:fs';
import path from 'node:path';

export const ANDROID_LAUNCHER_BG_COLOR = '#FFFFFF';

export const ANDROID_LAUNCHER_DENSITIES = [
  'mipmap-mdpi',
  'mipmap-hdpi',
  'mipmap-xhdpi',
  'mipmap-xxhdpi',
  'mipmap-xxxhdpi',
];

export const PROTECTED_NOTIFICATION_ICONS = [
  'badge-72x72.png',
  'badge-96x96.png',
  'ic_stat_notify_white.png',
];

export const HIGH_RES_ICON_CANDIDATES = [
  'icons/icon-512.png',
  'icons/pwa-maskable-512x512.png',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
];

export const MEDIUM_RES_ICON_CANDIDATES = [
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/pwa-maskable-512x512.png',
  'icons/apple-touch-icon.png',
];

export const FOREGROUND_ICON_CANDIDATES = [
  'icons/favicon.png',
  'icons/pwa-maskable-512x512.png',
  'icons/icon-512.png',
  'icons/icon-192.png',
];

const COLOR_DECL_REGEX = /(<color\s+name="ic_launcher_background"[^>]*>)([\s\S]*?)(<\/color>)/i;

export function isExistingFile(filePath) {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function resolveFirstExistingFile(baseDir, candidates) {
  for (const filename of candidates) {
    const fullPath = path.join(baseDir, filename);
    if (isExistingFile(fullPath)) {
      return { filename, fullPath };
    }
  }
  return null;
}

/**
 * Resolves exact per-density launcher icon assets.
 * Prefers pre-rendered assets in `androidIconsDir/<density>/` so Android adaptive icons
 * receive a true transparent foreground PNG and legacy icons use crisp #FFFFFF canvases
 * without requiring ImageMagick in CI.
 */
export function resolveLauncherIconSourcesForDensity({
  density,
  androidIconsDir,
  publicDir,
}) {
  const highResFallback = resolveFirstExistingFile(publicDir, HIGH_RES_ICON_CANDIDATES);
  const mediumResFallback = resolveFirstExistingFile(publicDir, MEDIUM_RES_ICON_CANDIDATES);
  const foregroundFallback = resolveFirstExistingFile(publicDir, FOREGROUND_ICON_CANDIDATES);
  const isCompactDensity = density === 'mipmap-mdpi' || density === 'mipmap-hdpi';
  const legacyFallback = (isCompactDensity ? mediumResFallback : highResFallback) || foregroundFallback;
  const fgFallback = foregroundFallback || highResFallback || mediumResFallback;

  const preRenderedLauncher = path.join(androidIconsDir, density, 'ic_launcher.png');
  const preRenderedRound = path.join(androidIconsDir, density, 'ic_launcher_round.png');
  const preRenderedForeground = path.join(androidIconsDir, density, 'ic_launcher_foreground.png');

  return {
    launcher: isExistingFile(preRenderedLauncher)
      ? preRenderedLauncher
      : legacyFallback?.fullPath ?? null,
    round: isExistingFile(preRenderedRound)
      ? preRenderedRound
      : legacyFallback?.fullPath ?? null,
    foreground: isExistingFile(preRenderedForeground)
      ? preRenderedForeground
      : fgFallback?.fullPath ?? null,
    usedPreRendered:
      isExistingFile(preRenderedLauncher) &&
      isExistingFile(preRenderedRound) &&
      isExistingFile(preRenderedForeground),
  };
}

export function buildLauncherBackgroundColorXml(bgColor = ANDROID_LAUNCHER_BG_COLOR) {
  return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${bgColor}</color>\n</resources>\n`;
}

export function updateIcLauncherBackgroundColorInValuesXml(
  xmlContent,
  bgColor = ANDROID_LAUNCHER_BG_COLOR
) {
  if (!COLOR_DECL_REGEX.test(xmlContent)) {
    return { changed: false, content: xmlContent };
  }
  const nextContent = xmlContent.replace(COLOR_DECL_REGEX, `$1${bgColor}$3`);
  return { changed: nextContent !== xmlContent, matched: true, content: nextContent };
}

export function buildSolidLauncherBackgroundDrawableXml() {
  return `<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n    <solid android:color="@color/ic_launcher_background"/>\n</shape>\n`;
}

export function buildAdaptiveIconXml() {
  return `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`;
}
