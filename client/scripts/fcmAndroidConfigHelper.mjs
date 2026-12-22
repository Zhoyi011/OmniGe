// client/scripts/fcmAndroidConfigHelper.mjs
// 幂等配置 Capacitor Android 的 FCM Gradle 插件、AndroidManifest meta-data、通知强调色与 PushNotifications 插件配置。

export const FCM_DEFAULT_CHANNEL_ID = 'omnige_chat_channel_v2';
export const FCM_DEFAULT_ICON_NAME = 'ic_stat_notify_white';
export const FCM_DEFAULT_ACCENT_COLOR = '#0EA5E9';
export const GOOGLE_SERVICES_GRADLE_CLASSPATH = 'com.google.gms:google-services:4.4.2';

/**
 * 幂等向根级 android/build.gradle 注入 Google Services Gradle 插件 classpath。
 */
export function patchRootBuildGradleForFcm(rawGradle) {
  if (!rawGradle || typeof rawGradle !== 'string') {
    return { content: rawGradle || '', changed: false };
  }
  if (/com\.google\.gms:google-services/.test(rawGradle)) {
    return { content: rawGradle, changed: false };
  }

  const classpathLine = `        classpath '${GOOGLE_SERVICES_GRADLE_CLASSPATH}'`;

  if (/buildscript\s*\{[\s\S]*?dependencies\s*\{/.test(rawGradle)) {
    const updated = rawGradle.replace(
      /(buildscript\s*\{[\s\S]*?dependencies\s*\{)/,
      `$1\n        // OMNIGE_FCM_GRADLE_CLASSPATH\n${classpathLine}`
    );
    return { content: updated, changed: updated !== rawGradle };
  }

  // 若模板不含 buildscript 块，则在顶部补充最小声明
  const header = `// OMNIGE_FCM_GRADLE_CLASSPATH
buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
${classpathLine}
    }
}

`;
  return { content: `${header}${rawGradle}`, changed: true };
}

/**
 * 幂等向 android/app/build.gradle 追加条件化的 google-services 插件应用块：
 * 仅在 android/app/google-services.json 存在且非空时才 apply，避免无 FCM 密钥的调试构建失败。
 */
export function patchAppBuildGradleForFcm(rawGradle) {
  if (!rawGradle || typeof rawGradle !== 'string') {
    return { content: rawGradle || '', changed: false };
  }

  if (
    rawGradle.includes('OMNIGE_FCM_GOOGLE_SERVICES') ||
    /apply\s+plugin:\s*['"]com\.google\.gms\.google-services['"]/.test(rawGradle)
  ) {
    return { content: rawGradle, changed: false };
  }

  const snippet = `
// OMNIGE_FCM_GOOGLE_SERVICES
try {
    def servicesJSON = file('google-services.json')
    if (servicesJSON.exists() && servicesJSON.text?.trim()) {
        apply plugin: 'com.google.gms.google-services'
    }
} catch (Exception e) {
    logger.info("google-services.json not found or invalid, google-services plugin not applied. FCM push notifications disabled for this build.")
}
`;
  const trimmedEnd = rawGradle.replace(/\s*$/, '');
  return { content: `${trimmedEnd}\n${snippet}`, changed: true };
}

/**
 * 幂等向 AndroidManifest.xml 注入 FCM 默认通知图标、强调色与高优先级渠道 ID，
 * 不修改既有深链、音频权限、MediaPlaybackForegroundService 与 PiP 属性。
 */
export function patchManifestForFcm(rawManifest) {
  if (!rawManifest || typeof rawManifest !== 'string') {
    return { content: rawManifest || '', changed: false };
  }

  let manifest = rawManifest;
  let upgradedLegacyIcon = false;
  if (
    manifest.includes('com.google.firebase.messaging.default_notification_icon') &&
    manifest.includes('@drawable/ic_stat_omnige')
  ) {
    manifest = manifest.replace(/@drawable\/ic_stat_omnige/g, `@drawable/${FCM_DEFAULT_ICON_NAME}`);
    upgradedLegacyIcon = manifest !== rawManifest;
  }

  const blocks = [];

  if (!manifest.includes('com.google.firebase.messaging.default_notification_icon')) {
    blocks.push(`        <meta-data
            android:name="com.google.firebase.messaging.default_notification_icon"
            android:resource="@drawable/${FCM_DEFAULT_ICON_NAME}" />`);
  }

  if (!manifest.includes('com.google.firebase.messaging.default_notification_color')) {
    blocks.push(`        <meta-data
            android:name="com.google.firebase.messaging.default_notification_color"
            android:resource="@color/omnige_notif_accent" />`);
  }

  if (!manifest.includes('com.google.firebase.messaging.default_notification_channel_id')) {
    blocks.push(`        <meta-data
            android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="${FCM_DEFAULT_CHANNEL_ID}" />`);
  }

  if (blocks.length === 0) {
    return { content: manifest, changed: upgradedLegacyIcon };
  }

  const metaBlock = `\n        <!-- OMNIGE_FCM_DEFAULTS -->\n${blocks.join('\n')}`;
  if (manifest.includes('</application>')) {
    manifest = manifest.replace(/(<\/application>)/, `${metaBlock}\n    $1`);
    return { content: manifest, changed: true };
  }

  return { content: rawManifest, changed: false };
}

/**
 * 生成独立的 res/values/omnige_colors.xml 内容，避免与 Capacitor 默认 colors.xml 产生重复资源冲突。
 */
export function buildFcmAccentColorXml(colorHex = FCM_DEFAULT_ACCENT_COLOR) {
  return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="omnige_notif_accent">${colorHex}</color>\n</resources>\n`;
}

/**
 * 幂等合并 PushNotifications 插件配置至 capacitor.config.json：
 * presentationOptions 设为空数组，确保前台收到推送时由 JS 层走应用内刷新/提醒，不重复弹出系统通知。
 */
export function mergePushNotificationsCapConfig(capConfig) {
  const next = { ...(capConfig && typeof capConfig === 'object' ? capConfig : {}) };
  next.plugins = { ...(next.plugins && typeof next.plugins === 'object' ? next.plugins : {}) };
  next.plugins.PushNotifications = {
    ...(next.plugins.PushNotifications && typeof next.plugins.PushNotifications === 'object'
      ? next.plugins.PushNotifications
      : {}),
    presentationOptions: [],
  };
  return next;
}
