// client/scripts/chatNotificationAndroidHelper.mjs
// 幂等配置 Capacitor Android 聊天通知快捷回复（Direct Reply / RemoteInput）、
// Android 11+ 气泡通知（Bubbles / ChatBubbleActivity）以及原生称呼脱敏所需的 Manifest/Gradle/资源补丁。

export const CHAT_NOTIFICATION_CHANNEL_ID = 'omnige_chat_channel_v2';
export const CHAT_NOTIFICATION_REPLY_ACTION = 'com.omnige.app.action.DIRECT_REPLY';
export const CHAT_NOTIFICATION_REPLY_KEY = 'key_omnige_direct_reply';
export const CHAT_BUBBLE_MIN_API = 30; // Android 11 (R)

const EMAIL_TOKEN_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const FULL_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 仅允许单斜杠开头的站内相对路径，拦截 //、/\、控制字符与外部协议，防开放重定向。
 */
export function sanitizeNativeChatPath(rawUrl, fallback = '/chat') {
  if (typeof rawUrl !== 'string') return fallback;
  if (/[\r\n\0]/.test(rawUrl)) {
    return fallback;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  return trimmed;
}

/**
 * 为气泡 Activity 生成严格受限的迷你聊天路由（仅支持 /chat/ 或 /private-chat/，自动附带 mini=1）。
 */
export function buildNativeBubbleRoute({ type, roomId, peerPersonaId, url } = {}) {
  const cleanRoom = typeof roomId === 'string' ? roomId.trim() : '';
  const cleanPeer = typeof peerPersonaId === 'string' ? peerPersonaId.trim() : '';
  const cleanType = typeof type === 'string' ? type.trim().toLowerCase() : '';

  let base = '';
  if ((cleanType === 'dm' || cleanType === 'private') && cleanPeer) {
    base = `/private-chat/${encodeURIComponent(cleanPeer)}`;
  } else if ((cleanType === 'room' || cleanType === 'chat' || !cleanType) && cleanRoom) {
    base = `/chat/${encodeURIComponent(cleanRoom)}`;
  } else {
    const safe = sanitizeNativeChatPath(url, '');
    if (safe.startsWith('/chat/') || safe.startsWith('/private-chat/')) {
      base = safe;
    }
  }

  if (!base) return null;

  const hashIdx = base.indexOf('#');
  const withoutHash = hashIdx >= 0 ? base.slice(0, hashIdx) : base;
  const hashPart = hashIdx >= 0 ? base.slice(hashIdx) : '';
  const queryIdx = withoutHash.indexOf('?');
  const pathPart = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const queryPart = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : '';
  const params = new URLSearchParams(queryPart);
  params.set('mini', '1');
  return `${pathPart}?${params.toString()}${hashPart}`;
}

/**
 * 判定当前消息类型与目标 Android API 是否适合附加 Bubbles 元数据。
 */
export function shouldUseChatBubble({ type, roomId, peerPersonaId, sdkInt } = {}) {
  const api = Number(sdkInt);
  if (!Number.isFinite(api) || api < CHAT_BUBBLE_MIN_API) {
    return false;
  }
  const cleanType = typeof type === 'string' ? type.trim().toLowerCase() : '';
  const cleanRoom = typeof roomId === 'string' ? roomId.trim() : '';
  const cleanPeer = typeof peerPersonaId === 'string' ? peerPersonaId.trim() : '';
  if (cleanType === 'dm' || cleanType === 'private') {
    return Boolean(cleanPeer);
  }
  if (cleanType === 'room' || cleanType === 'chat') {
    return Boolean(cleanRoom);
  }
  return false;
}

/**
 * JS 镜像版原生称呼脱敏函数（用于测试对齐 Java `ChatNameSanitizer` 行为）。
 */
export function sanitizeNativeSenderLabel(raw, fallback = '群成员', blockedNames = []) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/[\r\n\0]/g, ' ').trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined') return fallback;
  if (FULL_EMAIL_PATTERN.test(trimmed) || EMAIL_TOKEN_PATTERN.test(trimmed)) {
    EMAIL_TOKEN_PATTERN.lastIndex = 0;
    return fallback;
  }
  EMAIL_TOKEN_PATTERN.lastIndex = 0;
  for (const candidate of blockedNames) {
    if (typeof candidate !== 'string') continue;
    const blocked = candidate.trim();
    if (blocked && blocked.length >= 2 && lower === blocked.toLowerCase()) {
      return fallback;
    }
  }
  return trimmed;
}

/**
 * 幂等向 AndroidManifest.xml 注入：
 * 1. `.OmniGeMessagingService`（接收 FCM 消息并走原生安全构建 + 兼容转发 Capacitor PushNotifications）
 * 2. `.DirectReplyReceiver`（exported=false，处理通知栏 RemoteInput 快捷回复）
 * 3. `.ChatBubbleActivity`（exported=false, allowEmbedded=true, resizeableActivity=true, documentLaunchMode=always）
 */
export function patchManifestForChatNotifications(rawManifest) {
  if (!rawManifest || typeof rawManifest !== 'string') {
    return { content: rawManifest || '', changed: false };
  }

  let manifest = rawManifest;
  const blocks = [];

  if (!manifest.includes('.OmniGeMessagingService')) {
    blocks.push(`        <!-- OMNIGE_CHAT_MESSAGING_SERVICE -->
        <service
            android:name=".OmniGeMessagingService"
            android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>`);
  }

  if (!manifest.includes('.DirectReplyReceiver')) {
    blocks.push(`        <!-- OMNIGE_DIRECT_REPLY_RECEIVER -->
        <receiver
            android:name=".DirectReplyReceiver"
            android:enabled="true"
            android:exported="false" />`);
  }

  if (!manifest.includes('.ChatBubbleActivity')) {
    blocks.push(`        <!-- OMNIGE_CHAT_BUBBLE_ACTIVITY -->
        <activity
            android:name=".ChatBubbleActivity"
            android:allowEmbedded="true"
            android:documentLaunchMode="always"
            android:exported="false"
            android:resizeableActivity="true"
            android:theme="@style/AppTheme.NoActionBar"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode" />`);
  }

  if (blocks.length === 0) {
    return { content: manifest, changed: false };
  }

  if (!manifest.includes('</application>')) {
    return { content: rawManifest, changed: false };
  }

  manifest = manifest.replace(/(<\/application>)/, `\n${blocks.join('\n\n')}\n    $1`);
  return { content: manifest, changed: manifest !== rawManifest };
}

/**
 * 幂等检查 android/app/build.gradle，确保存在 androidx.core:core 依赖以提供
 * RemoteInput / MessagingStyle / ShortcutManagerCompat / BubbleMetadata（兼容 Capacitor 6）。
 */
export function patchAppBuildGradleForChatNotifications(rawGradle) {
  if (!rawGradle || typeof rawGradle !== 'string') {
    return { content: rawGradle || '', changed: false };
  }

  if (
    rawGradle.includes('OMNIGE_CHAT_NOTIFY_DEPS') ||
    /['"]androidx\.core:core:/.test(rawGradle)
  ) {
    return { content: rawGradle, changed: false };
  }

  const depLine = `    // OMNIGE_CHAT_NOTIFY_DEPS\n    implementation "androidx.core:core:1.12.0"`;

  if (/dependencies\s*\{/.test(rawGradle)) {
    const updated = rawGradle.replace(/(dependencies\s*\{)/, `$1\n${depLine}`);
    return { content: updated, changed: updated !== rawGradle };
  }

  return { content: rawGradle, changed: false };
}

/**
 * 生成独立的 res/values/omnige_chat_notify_strings.xml，避免与 Capacitor 默认 strings.xml 冲突。
 */
export function buildChatNotificationStringsXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="omnige_notif_reply_action">回复</string>
    <string name="omnige_notif_reply_hint">输入回复内容…</string>
    <string name="omnige_notif_reply_sending">正在发送回复…</string>
    <string name="omnige_notif_reply_sent">已回复</string>
    <string name="omnige_notif_reply_failed_auth">登录状态已过期，请打开应用后重试</string>
    <string name="omnige_notif_reply_failed_persona">尚未选择当前群聊的发言角色，请点击进入聊天室发送</string>
    <string name="omnige_notif_reply_failed_network">发送失败，请检查网络后重试</string>
    <string name="omnige_notif_channel_name">万物阁聊天通知</string>
    <string name="omnige_notif_channel_desc">群聊、私聊快捷回复与气泡消息通知</string>
</resources>
`;
}
