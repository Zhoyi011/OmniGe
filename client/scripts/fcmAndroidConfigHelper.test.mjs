// client/scripts/fcmAndroidConfigHelper.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FCM_DEFAULT_CHANNEL_ID,
  FCM_DEFAULT_ICON_NAME,
  GOOGLE_SERVICES_GRADLE_CLASSPATH,
  buildFcmAccentColorXml,
  mergePushNotificationsCapConfig,
  patchAppBuildGradleForFcm,
  patchManifestForFcm,
  patchRootBuildGradleForFcm,
} from './fcmAndroidConfigHelper.mjs';

test('patchRootBuildGradleForFcm adds google-services classpath idempotently', () => {
  const raw = `buildscript {
    repositories {
        google()
    }
    dependencies {
        classpath 'com.android.tools.build:gradle:8.2.1'
    }
}`;
  const first = patchRootBuildGradleForFcm(raw);
  assert.equal(first.changed, true);
  assert.match(first.content, new RegExp(GOOGLE_SERVICES_GRADLE_CLASSPATH.replace(/\./g, '\\.')));

  const second = patchRootBuildGradleForFcm(first.content);
  assert.equal(second.changed, false);
  assert.equal(second.content, first.content);
});

test('patchAppBuildGradleForFcm adds conditional google-services apply block idempotently', () => {
  const raw = `apply plugin: 'com.android.application'

android {
    namespace "com.omnige.app"
}
`;
  const first = patchAppBuildGradleForFcm(raw);
  assert.equal(first.changed, true);
  assert.match(first.content, /servicesJSON\.exists\(\) && servicesJSON\.text\?\.trim\(\)/);
  assert.match(first.content, /apply plugin: 'com\.google\.gms\.google-services'/);

  const second = patchAppBuildGradleForFcm(first.content);
  assert.equal(second.changed, false);

  const alreadyHasCapacitorBlock = `${raw}\ntry { apply plugin: 'com.google.gms.google-services' } catch (Exception e) {}\n`;
  assert.equal(patchAppBuildGradleForFcm(alreadyHasCapacitorBlock).changed, false);
});

test('patchManifestForFcm injects FCM defaults without removing deep links or PiP', () => {
  const raw = `<manifest>
    <application>
        <activity
            android:name=".MainActivity"
            android:supportsPictureInPicture="true">
            <intent-filter>
                <data android:scheme="com.omnige.app" android:host="auth" />
            </intent-filter>
        </activity>
    </application>
</manifest>`;

  const first = patchManifestForFcm(raw);
  assert.equal(first.changed, true);
  assert.match(first.content, /com\.google\.firebase\.messaging\.default_notification_icon/);
  assert.match(first.content, new RegExp(`@drawable/${FCM_DEFAULT_ICON_NAME}`));
  assert.match(first.content, /com\.google\.firebase\.messaging\.default_notification_color/);
  assert.match(first.content, /com\.google\.firebase\.messaging\.default_notification_channel_id/);
  assert.match(first.content, new RegExp(FCM_DEFAULT_CHANNEL_ID));
  assert.match(first.content, /android:scheme="com\.omnige\.app"/);
  assert.match(first.content, /android:supportsPictureInPicture="true"/);

  const second = patchManifestForFcm(first.content);
  assert.equal(second.changed, false);

  const legacyManifest = first.content.replace(new RegExp(`@drawable/${FCM_DEFAULT_ICON_NAME}`, 'g'), '@drawable/ic_stat_omnige');
  const upgraded = patchManifestForFcm(legacyManifest);
  assert.equal(upgraded.changed, true);
  assert.match(upgraded.content, /@drawable\/ic_stat_notify_white/);
});

test('buildFcmAccentColorXml and mergePushNotificationsCapConfig preserve existing options', () => {
  const xml = buildFcmAccentColorXml('#0EA5E9');
  assert.match(xml, /<color name="omnige_notif_accent">#0EA5E9<\/color>/);

  const merged = mergePushNotificationsCapConfig({
    appId: 'com.omnige.app',
    plugins: {
      LocalNotifications: { smallIcon: 'ic_stat_notify_white' },
    },
  });
  assert.equal(merged.appId, 'com.omnige.app');
  assert.deepEqual(merged.plugins.LocalNotifications, { smallIcon: 'ic_stat_notify_white' });
  assert.deepEqual(merged.plugins.PushNotifications, { presentationOptions: [] });
});
