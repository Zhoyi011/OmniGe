import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_BUBBLE_MIN_API,
  buildChatNotificationStringsXml,
  buildNativeBubbleRoute,
  patchAppBuildGradleForChatNotifications,
  patchManifestForChatNotifications,
  sanitizeNativeChatPath,
  sanitizeNativeSenderLabel,
  shouldUseChatBubble,
} from './chatNotificationAndroidHelper.mjs';

test('patchManifestForChatNotifications adds messaging service, direct reply receiver, and bubble activity idempotently', () => {
  const baseManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="OmniGe">
        <activity android:name=".MainActivity" android:exported="true" />
    </application>
</manifest>`;

  const first = patchManifestForChatNotifications(baseManifest);
  assert.equal(first.changed, true);
  assert.match(first.content, /android:name="\.OmniGeMessagingService"/);
  assert.match(first.content, /com\.google\.firebase\.MESSAGING_EVENT/);
  assert.match(first.content, /android:name="\.DirectReplyReceiver"/);
  assert.match(first.content, /android:name="\.ChatBubbleActivity"/);
  assert.match(first.content, /android:allowEmbedded="true"/);
  assert.match(first.content, /android:resizeableActivity="true"/);
  assert.match(first.content, /android:documentLaunchMode="always"/);
  // 内部组件严格保持 exported="false"
  const receiverBlock = first.content.match(/<receiver[\s\S]*?\/>/)?.[0] || '';
  assert.match(receiverBlock, /android:exported="false"/);
  const bubbleBlock = first.content.match(/<activity\s+android:name="\.ChatBubbleActivity"[\s\S]*?\/>/)?.[0] || '';
  assert.match(bubbleBlock, /android:exported="false"/);

  const second = patchManifestForChatNotifications(first.content);
  assert.equal(second.changed, false);
  assert.equal(second.content, first.content);
});

test('patchAppBuildGradleForChatNotifications adds androidx.core once and respects existing version', () => {
  const baseGradle = `android {
    compileSdk 34
}
dependencies {
    implementation project(':capacitor-android')
}`;

  const first = patchAppBuildGradleForChatNotifications(baseGradle);
  assert.equal(first.changed, true);
  assert.match(first.content, /androidx\.core:core:1\.12\.0/);

  const second = patchAppBuildGradleForChatNotifications(first.content);
  assert.equal(second.changed, false);

  const alreadyHasCore = `dependencies {
    implementation "androidx.core:core:1.13.1"
}`;
  const skipped = patchAppBuildGradleForChatNotifications(alreadyHasCore);
  assert.equal(skipped.changed, false);
});

test('buildNativeBubbleRoute generates sanitized mini=1 chat routes and blocks external urls', () => {
  assert.equal(
    buildNativeBubbleRoute({ type: 'room', roomId: 'room-123' }),
    '/chat/room-123?mini=1'
  );
  assert.equal(
    buildNativeBubbleRoute({ type: 'dm', peerPersonaId: 'persona-456' }),
    '/private-chat/persona-456?mini=1'
  );
  assert.equal(
    buildNativeBubbleRoute({ type: 'room', url: '/chat/abc?foo=bar' }),
    '/chat/abc?foo=bar&mini=1'
  );
  assert.equal(
    buildNativeBubbleRoute({ type: 'room', url: 'https://evil.example/chat/abc' }),
    null
  );
  assert.equal(
    buildNativeBubbleRoute({ type: 'room', url: '//evil.example/chat/abc' }),
    null
  );
  assert.equal(sanitizeNativeChatPath('//evil.com'), '/chat');
  assert.equal(sanitizeNativeChatPath('/\\evil'), '/chat');
  assert.equal(sanitizeNativeChatPath('/chat/room-1\r\n'), '/chat');
});

test('shouldUseChatBubble enforces Android 11+ (API 30) and chat/dm eligibility', () => {
  assert.equal(shouldUseChatBubble({ type: 'room', roomId: 'r1', sdkInt: CHAT_BUBBLE_MIN_API - 1 }), false);
  assert.equal(shouldUseChatBubble({ type: 'dm', peerPersonaId: 'p1', sdkInt: 29 }), false);
  assert.equal(shouldUseChatBubble({ type: 'room', roomId: 'r1', sdkInt: 30 }), true);
  assert.equal(shouldUseChatBubble({ type: 'dm', peerPersonaId: 'p1', sdkInt: 34 }), true);
  assert.equal(shouldUseChatBubble({ type: 'system', roomId: 'r1', sdkInt: 34 }), false);
  assert.equal(shouldUseChatBubble({ type: 'room', roomId: '', sdkInt: 34 }), false);
});

test('sanitizeNativeSenderLabel strips null, undefined, email addresses, and blocked account usernames', () => {
  assert.equal(sanitizeNativeSenderLabel('pool she chan', '旅人', ['pool she chan']), '旅人');
  assert.equal(sanitizeNativeSenderLabel('user@example.com', '旅人', []), '旅人');
  assert.equal(sanitizeNativeSenderLabel('hello (a@b.co)', '旅人', []), '旅人');
  assert.equal(sanitizeNativeSenderLabel('null', '群成员', []), '群成员');
  assert.equal(sanitizeNativeSenderLabel('undefined', '群成员', []), '群成员');
  assert.equal(sanitizeNativeSenderLabel('泉安', '旅人', ['pool she chan']), '泉安');
});

test('buildChatNotificationStringsXml includes valid reply and channel resources', () => {
  const xml = buildChatNotificationStringsXml();
  assert.match(xml, /omnige_notif_reply_action/);
  assert.match(xml, /omnige_notif_reply_hint/);
  assert.match(xml, /omnige_notif_reply_failed_auth/);
  assert.match(xml, /omnige_notif_channel_name/);
});
