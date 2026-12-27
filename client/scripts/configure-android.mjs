// client/scripts/configure-android.mjs
// Deterministic Capacitor Android release signing, version sync, and deep-link patcher.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeGmsVersionMetaData,
  parseExistingVersionCode,
  resolveNextAndroidVersionCode,
} from './androidVersionHelper.mjs';
import {
  buildFcmAccentColorXml,
  mergePushNotificationsCapConfig,
  patchAppBuildGradleForFcm,
  patchManifestForFcm,
  patchRootBuildGradleForFcm,
} from './fcmAndroidConfigHelper.mjs';
import {
  buildChatNotificationStringsXml,
  patchAppBuildGradleForChatNotifications,
  patchManifestForChatNotifications,
} from './chatNotificationAndroidHelper.mjs';
import { buildChatNotificationJavaFiles } from './chatNotificationJavaTemplates.mjs';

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

// 1. Patch android/app/build.gradle (preserve higher existing versionCode unless overridden/bumped)
const appGradlePath = path.join(androidDir, 'app', 'build.gradle');
let versionCode = 10000;
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf-8');
  const existingVersionCode = parseExistingVersionCode(gradle);
  const resolved = resolveNextAndroidVersionCode({
    rawVersion,
    existingVersionCode,
    envVersionCode: process.env.ANDROID_VERSION_CODE,
    shouldBump: process.env.ANDROID_VERSION_CODE_BUMP,
  });
  versionCode = resolved.versionCode;

  if (/\bversionCode\s+\d+/.test(gradle)) {
    gradle = gradle.replace(/\bversionCode\s+\d+/, `versionCode ${versionCode}`);
  }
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

  const appFcmPatched = patchAppBuildGradleForFcm(gradle);
  if (appFcmPatched.changed) {
    gradle = appFcmPatched.content;
    console.log('✅ [configure-android] Added conditional com.google.gms.google-services plugin block to android/app/build.gradle');
  }

  const appChatNotifyPatched = patchAppBuildGradleForChatNotifications(gradle);
  if (appChatNotifyPatched.changed) {
    gradle = appChatNotifyPatched.content;
    const depsSummary = appChatNotifyPatched.addedDependencies?.length
      ? appChatNotifyPatched.addedDependencies.join(', ')
      : 'androidx.core:core, com.google.firebase:firebase-messaging';
    console.log(
      `✅ [configure-android] Added Android chat notification & FCM dependencies (${depsSummary}) to android/app/build.gradle`
    );
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf-8');
  if (resolved.reason === 'preserved') {
    console.log(
      `ℹ️ [configure-android] Preserved existing build.gradle versionCode=${versionCode} (semver base=${resolved.semverBase}) to avoid INSTALL_FAILED_VERSION_DOWNGRADE`
    );
  } else if (resolved.reason === 'bump') {
    console.log(
      `✅ [configure-android] Bumped build.gradle versionCode ${existingVersionCode ?? resolved.semverBase} -> ${versionCode} (versionName=${rawVersion})`
    );
  } else if (resolved.reason === 'env') {
    console.log(
      `✅ [configure-android] Applied ANDROID_VERSION_CODE=${versionCode} (versionName=${rawVersion})`
    );
  } else {
    console.log(`✅ [configure-android] Updated build.gradle (versionName=${rawVersion}, versionCode=${versionCode})`);
  }
}

// 1b. Patch root android/build.gradle with Google Services Gradle plugin classpath (idempotent)
const rootGradlePath = path.join(androidDir, 'build.gradle');
if (fs.existsSync(rootGradlePath)) {
  const rawRootGradle = fs.readFileSync(rootGradlePath, 'utf-8');
  const rootFcmPatched = patchRootBuildGradleForFcm(rawRootGradle);
  if (rootFcmPatched.changed) {
    fs.writeFileSync(rootGradlePath, rootFcmPatched.content, 'utf-8');
    console.log('✅ [configure-android] Added com.google.gms:google-services classpath to android/build.gradle');
  }
}

// 2. Patch AndroidManifest.xml with com.omnige.app://auth/callback deep link & audio permissions
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf-8');
  let manifestChanged = false;

  if (!manifest.includes('android:scheme="com.omnige.app"')) {
    const authLinkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.omnige.app" android:host="auth" />
            </intent-filter>`;
    manifest = manifest.replace(/(<\/activity>)/, `${authLinkFilter}\n        $1`);
    manifestChanged = true;
    console.log('✅ [configure-android] Added com.omnige.app deep-link intent filter to AndroidManifest.xml');
  }

  const appDeepLinkSchemes = ['omnige', 'wanwuge'];
  for (const scheme of appDeepLinkSchemes) {
    if (!manifest.includes(`android:scheme="${scheme}"`)) {
      const schemeFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${scheme}" />
            </intent-filter>`;
      manifest = manifest.replace(/(<\/activity>)/, `${schemeFilter}\n        $1`);
      manifestChanged = true;
      console.log(`✅ [configure-android] Added ${scheme}:// deep-link intent filter to AndroidManifest.xml`);
    }
  }

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />',
    '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
  ];
  const missingPermissions = requiredPermissions.filter((perm) => {
    const nameMatch = perm.match(/android:name="([^"]+)"/);
    return nameMatch ? !manifest.includes(nameMatch[1]) : false;
  });

  if (missingPermissions.length > 0) {
    const permBlock = `\n    <!-- OMNIGE_NATIVE_PERMISSIONS -->\n    ${missingPermissions.join('\n    ')}\n`;
    if (manifest.includes('<application')) {
      manifest = manifest.replace(/(\s*<application\b)/, `${permBlock}$1`);
    } else {
      manifest = manifest.replace(/(<\/manifest>)/, `${permBlock}$1`);
    }
    manifestChanged = true;
    console.log(`✅ [configure-android] Added ${missingPermissions.length} permissions to AndroidManifest.xml`);
  }

  if (!manifest.includes('.MediaPlaybackForegroundService')) {
    const serviceDecl = `
        <!-- OMNIGE_MEDIA_PLAYBACK_SERVICE -->
        <service
            android:name=".MediaPlaybackForegroundService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />`;
    if (manifest.includes('</application>')) {
      manifest = manifest.replace(/(<\/application>)/, `${serviceDecl}\n    $1`);
      manifestChanged = true;
      console.log('✅ [configure-android] Registered MediaPlaybackForegroundService in AndroidManifest.xml');
    }
  }

  if (!manifest.includes('com.capacitorjs.localnotifications.default_icon')) {
    const notifIconMeta = `
        <!-- OMNIGE_NOTIFICATION_DEFAULT_ICON -->
        <meta-data
            android:name="com.capacitorjs.localnotifications.default_icon"
            android:resource="@drawable/ic_stat_notify_white" />`;
    if (manifest.includes('</application>')) {
      manifest = manifest.replace(/(<\/application>)/, `${notifIconMeta}\n    $1`);
      manifestChanged = true;
      console.log('✅ [configure-android] Added LocalNotifications default_icon meta-data (@drawable/ic_stat_notify_white) to AndroidManifest.xml');
    }
  } else if (manifest.includes('@drawable/ic_stat_omnige')) {
    manifest = manifest.replace(/@drawable\/ic_stat_omnige/g, '@drawable/ic_stat_notify_white');
    manifestChanged = true;
    console.log('✅ [configure-android] Upgraded LocalNotifications default_icon to @drawable/ic_stat_notify_white');
  }

  const fcmManifestPatched = patchManifestForFcm(manifest);
  if (fcmManifestPatched.changed) {
    manifest = fcmManifestPatched.content;
    manifestChanged = true;
    console.log('✅ [configure-android] Added FCM default notification icon/color/channel meta-data to AndroidManifest.xml');
  }

  const chatNotifyManifestPatched = patchManifestForChatNotifications(manifest);
  if (chatNotifyManifestPatched.changed) {
    manifest = chatNotifyManifestPatched.content;
    manifestChanged = true;
    console.log('✅ [configure-android] Registered OmniGeMessagingService, DirectReplyReceiver & ChatBubbleActivity in AndroidManifest.xml');
  }

  // Guard against hardcoded numeric com.google.android.gms.version values (e.g. 12451000) causing GMS mismatch crashes
  const gmsNormalized = normalizeGmsVersionMetaData(manifest);
  if (gmsNormalized.changed) {
    manifest = gmsNormalized.manifest;
    manifestChanged = true;
    console.log('✅ [configure-android] Normalized com.google.android.gms.version to @integer/google_play_services_version');
  }

  // Ensure MainActivity supports Picture-in-Picture and comprehensive configChanges so entering/exiting PiP never destroys WebView/playback
  const activityRegex = /<activity\b[^>]*android:name="[^"]*MainActivity"[^>]*>/;
  const activityMatch = manifest.match(activityRegex);
  if (activityMatch) {
    let activityTag = activityMatch[0];
    const originalActivityTag = activityTag;

    if (!/android:launchMode\s*=/.test(activityTag)) {
      activityTag = activityTag.replace(/>$/, '\n            android:launchMode="singleTask">');
    } else {
      activityTag = activityTag.replace(
        /android:launchMode="[^"]*"/,
        'android:launchMode="singleTask"'
      );
    }

    if (!/android:exported\s*=/.test(activityTag)) {
      activityTag = activityTag.replace(/>$/, '\n            android:exported="true">');
    } else {
      activityTag = activityTag.replace(/android:exported="[^"]*"/, 'android:exported="true"');
    }

    if (!/android:supportsPictureInPicture\s*=/.test(activityTag)) {
      activityTag = activityTag.replace(/>$/, '\n            android:supportsPictureInPicture="true">');
    } else {
      activityTag = activityTag.replace(
        /android:supportsPictureInPicture="[^"]*"/,
        'android:supportsPictureInPicture="true"'
      );
    }

    if (!/android:resizeableActivity\s*=/.test(activityTag)) {
      activityTag = activityTag.replace(/>$/, '\n            android:resizeableActivity="true">');
    } else {
      activityTag = activityTag.replace(
        /android:resizeableActivity="[^"]*"/,
        'android:resizeableActivity="true"'
      );
    }

    if (!/android:windowSoftInputMode\s*=/.test(activityTag)) {
      activityTag = activityTag.replace(
        />$/,
        '\n            android:windowSoftInputMode="adjustResize">'
      );
    } else {
      activityTag = activityTag.replace(
        /android:windowSoftInputMode="[^"]*"/,
        'android:windowSoftInputMode="adjustResize"'
      );
    }

    const requiredConfigFlags = [
      'orientation',
      'keyboardHidden',
      'keyboard',
      'screenSize',
      'smallestScreenSize',
      'screenLayout',
      'uiMode',
      'locale',
      'navigation',
      'density',
    ];
    const configAttrMatch = activityTag.match(/android:configChanges="([^"]*)"/);
    if (configAttrMatch) {
      const existingFlags = configAttrMatch[1]
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      const mergedFlags = Array.from(new Set([...existingFlags, ...requiredConfigFlags]));
      activityTag = activityTag.replace(
        /android:configChanges="[^"]*"/,
        `android:configChanges="${mergedFlags.join('|')}"`
      );
    } else {
      activityTag = activityTag.replace(
        />$/,
        `\n            android:configChanges="${requiredConfigFlags.join('|')}">`
      );
    }

    if (activityTag !== originalActivityTag) {
      manifest = manifest.replace(originalActivityTag, activityTag);
      manifestChanged = true;
      console.log('✅ [configure-android] Enabled adjustResize, Picture-in-Picture & PiP-safe configChanges on MainActivity in AndroidManifest.xml');
    }
  }

  if (manifestChanged) {
    fs.writeFileSync(manifestPath, manifest, 'utf-8');
  }
}

// 2b. Patch MainActivity.java & inject MediaPlaybackForegroundService + MediaPlaybackPlugin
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
  const existingJavaCode = fs.readFileSync(mainActivityJavaPath, 'utf-8');
  const pkgMatch = existingJavaCode.match(/^package\s+([^;]+);/m);
  const packageName = pkgMatch ? pkgMatch[1].trim() : 'com.omnige.app';
  const packageDecl = `package ${packageName};`;
  const appJavaDir = path.dirname(mainActivityJavaPath);

  const mediaServiceJava = `${packageDecl}

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackForegroundService extends Service {
    private static final String TAG = "OmniGeMedia";
    public static final String CHANNEL_ID = "omnige_media_playback_v3";
    public static final int NOTIFICATION_ID = 7021;

    public static final String ACTION_UPDATE = "com.omnige.app.action.MEDIA_UPDATE";
    public static final String ACTION_SYNC_POSITION = "com.omnige.app.action.MEDIA_SYNC_POSITION";
    public static final String ACTION_TOGGLE_PLAY_PAUSE = "com.omnige.app.action.MEDIA_TOGGLE";
    public static final String ACTION_PLAY = "com.omnige.app.action.MEDIA_PLAY";
    public static final String ACTION_PAUSE = "com.omnige.app.action.MEDIA_PAUSE";
    public static final String ACTION_SEEK = "com.omnige.app.action.MEDIA_SEEK";
    public static final String ACTION_SET_VOLUME = "com.omnige.app.action.MEDIA_SET_VOLUME";
    public static final String ACTION_PREV = "com.omnige.app.action.MEDIA_PREV";
    public static final String ACTION_NEXT = "com.omnige.app.action.MEDIA_NEXT";
    public static final String ACTION_STOP = "com.omnige.app.action.MEDIA_STOP";
    public static final String ACTION_JS_STOP = "com.omnige.app.action.MEDIA_JS_STOP";
    public static final String ACTION_DISMISS = "com.omnige.app.action.MEDIA_DISMISS";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_COVER_URL = "coverUrl";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_DURATION = "duration";
    public static final String EXTRA_CURRENT_TIME = "currentTime";
    public static final String EXTRA_AUDIO_URL = "audioUrl";
    public static final String EXTRA_USE_NATIVE_AUDIO = "useNativeAudio";
    public static final String EXTRA_FORCE_RELOAD = "forceReloadAudio";
    public static final String EXTRA_SEEK_SECONDS = "seekSeconds";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_SESSION_SEQ = "sessionSeq";
    public static final String EXTRA_STARTED_AS_FOREGROUND = "startedAsForeground";

    private static final String DEFAULT_BROWSER_UA =
        "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

    private static volatile boolean serviceRunning = false;
    private static volatile boolean foregroundActiveState = false;

    public static boolean isServiceRunning() {
        return serviceRunning;
    }

    public static boolean isForegroundActiveState() {
        return serviceRunning && foregroundActiveState;
    }

    private MediaSession mediaSession;
    private MediaPlayer mediaPlayer;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private NotificationManager notificationManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

    private String currentTitle = "万物阁音乐";
    private String currentArtist = "正在播放";
    private String currentAlbum = "万物阁";
    private String currentCoverUrl = "";
    private String currentAudioUrl = "";
    private boolean useNativeAudio = false;
    private boolean mediaPrepared = false;
    private boolean mediaPreparing = false;
    private boolean pausedByTransientFocusLoss = false;
    private int pendingSeekMs = -1;
    private Bitmap cachedCoverBitmap = null;
    private Bitmap fallbackCoverBitmap = null;
    private boolean currentIsPlaying = false;
    private boolean currentIsBuffering = false;
    private double currentDurationSec = 0;
    private double currentTimeSec = 0;
    private long currentSessionSeq = 0L;
    private boolean isForegroundActive = false;
    private boolean notificationPosted = false;
    private long lastMetadataDurationMs = -1L;
    private long lastSessionPositionSyncAtMs = 0L;
    private volatile float currentVolume = 0.45f;

    private final AudioManager.OnAudioFocusChangeListener audioFocusListener = new AudioManager.OnAudioFocusChangeListener() {
        @Override
        public void onAudioFocusChange(int focusChange) {
            if (!useNativeAudio || mediaPlayer == null) return;
            switch (focusChange) {
                case AudioManager.AUDIOFOCUS_LOSS:
                    pausedByTransientFocusLoss = false;
                    pauseNativeAudio(true);
                    break;
                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                    if (currentIsPlaying) {
                        pausedByTransientFocusLoss = true;
                        pauseNativeAudio(true);
                    }
                    break;
                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                    try {
                        float ducked = Math.min(currentVolume, currentVolume * 0.35f);
                        mediaPlayer.setVolume(ducked, ducked);
                    } catch (IllegalStateException ignored) {
                        // ignore
                    }
                    break;
                case AudioManager.AUDIOFOCUS_GAIN:
                    try {
                        mediaPlayer.setVolume(currentVolume, currentVolume);
                    } catch (IllegalStateException ignored) {
                        // ignore
                    }
                    if (pausedByTransientFocusLoss) {
                        pausedByTransientFocusLoss = false;
                        resumeNativeAudio(true);
                    }
                    break;
                default:
                    break;
            }
        }
    };

    private final Runnable progressTicker = new Runnable() {
        @Override
        public void run() {
            if (!useNativeAudio || mediaPlayer == null || !mediaPrepared || !currentIsPlaying) {
                return;
            }
            try {
                if (mediaPlayer.isPlaying()) {
                    int posMs = Math.max(0, mediaPlayer.getCurrentPosition());
                    int durMs = mediaPlayer.getDuration();
                    currentTimeSec = posMs / 1000.0;
                    if (durMs > 0) {
                        currentDurationSec = durMs / 1000.0;
                    }
                    MediaPlaybackPlugin.emitPlaybackState(
                        true,
                        currentIsBuffering,
                        currentTimeSec,
                        currentDurationSec,
                        currentAudioUrl,
                        null,
                        currentSessionSeq
                    );
                    long nowMs = SystemClock.elapsedRealtime();
                    if (nowMs - lastSessionPositionSyncAtMs >= 3000L) {
                        lastSessionPositionSyncAtMs = nowMs;
                        updateMediaSessionPositionOnly();
                    }
                }
            } catch (IllegalStateException ignored) {
                // ignore transient player read failure
            }
            mainHandler.postDelayed(this, 500L);
        }
    };

    @Override
    @SuppressWarnings("deprecation")
    public void onCreate() {
        super.onCreate();
        serviceRunning = true;
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createNotificationChannel();

        mediaSession = new MediaSession(this, "OmniGeMediaSession");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setPlaybackToLocal(
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build()
        );

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent sessionActivityPi = PendingIntent.getActivity(this, 0, launchIntent, piFlags);
        mediaSession.setSessionActivity(sessionActivityPi);

        Intent mediaButtonIntent = new Intent(this, MediaPlaybackForegroundService.class);
        mediaButtonIntent.setAction(ACTION_TOGGLE_PLAY_PAUSE);
        mediaButtonIntent.putExtra(EXTRA_STARTED_AS_FOREGROUND, true);
        PendingIntent mediaButtonPi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? PendingIntent.getForegroundService(this, 9, mediaButtonIntent, piFlags)
            : PendingIntent.getService(this, 9, mediaButtonIntent, piFlags);
        mediaSession.setMediaButtonReceiver(mediaButtonPi);
        Log.i(TAG, "Service onCreate: MediaSession initialized with sessionActivity, channel=" + CHANNEL_ID);

        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                if (useNativeAudio) {
                    resumeNativeAudio(true);
                } else {
                    currentIsPlaying = true;
                    MediaPlaybackPlugin.setPlaybackActive(true);
                    acquireLocksIfNeeded();
                    MediaPlaybackPlugin.emitMediaAction("play", null, currentSessionSeq);
                    updateMediaSessionAndNotification(false);
                }
            }

            @Override
            public void onPause() {
                if (useNativeAudio) {
                    pauseNativeAudio(true);
                } else {
                    currentIsPlaying = false;
                    MediaPlaybackPlugin.setPlaybackActive(false);
                    releaseLocks();
                    MediaPlaybackPlugin.emitMediaAction("pause", null, currentSessionSeq);
                    updateMediaSessionAndNotification(false);
                }
            }

            @Override
            public void onStop() {
                long stoppedSession = currentSessionSeq;
                MediaPlaybackPlugin.setPlaybackActive(false);
                MediaPlaybackPlugin.emitMediaAction("stop", null, stoppedSession);
                stopSelfCleanly();
            }

            @Override
            public void onSeekTo(long pos) {
                double sec = Math.max(0.0, pos / 1000.0);
                seekToPosition(sec, true);
            }

            @Override
            public void onRewind() {
                seekToPosition(Math.max(0.0, currentTimeSec - 10.0), true);
            }

            @Override
            public void onFastForward() {
                double target = currentDurationSec > 0
                    ? Math.min(currentDurationSec, currentTimeSec + 10.0)
                    : currentTimeSec + 10.0;
                seekToPosition(target, true);
            }

            @Override
            public void onSkipToNext() {
                MediaPlaybackPlugin.emitMediaAction("nexttrack", null, currentSessionSeq);
            }

            @Override
            public void onSkipToPrevious() {
                MediaPlaybackPlugin.emitMediaAction("previoustrack", null, currentSessionSeq);
            }
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        boolean startedAsFg = intent.getBooleanExtra(EXTRA_STARTED_AS_FOREGROUND, false);

        if (startedAsFg && !isForegroundActive) {
            // Ensure startForeground() is satisfied immediately whenever woken via getForegroundService()
            updateMediaSessionAndNotification(true);
        }

        if (ACTION_JS_STOP.equals(action) || ACTION_DISMISS.equals(action)) {
            MediaPlaybackPlugin.setPlaybackActive(false);
            stopSelfCleanly();
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(action)) {
            long intentSessionSeq = intent.getLongExtra(EXTRA_SESSION_SEQ, 0L);
            long activeSeq = MediaPlaybackPlugin.getActiveSessionSeq();
            if (intentSessionSeq > 0L && activeSeq > 0L && intentSessionSeq != activeSeq) {
                return START_STICKY;
            }
            MediaPlaybackPlugin.setPlaybackActive(false);
            MediaPlaybackPlugin.emitMediaAction("stop", null, intentSessionSeq > 0L ? intentSessionSeq : currentSessionSeq);
            stopSelfCleanly();
            return START_NOT_STICKY;
        }
        if (ACTION_PREV.equals(action)) {
            MediaPlaybackPlugin.emitMediaAction("previoustrack", null, currentSessionSeq);
            if (!currentIsPlaying) {
                updateMediaSessionAndNotification(false);
            }
            return START_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            MediaPlaybackPlugin.emitMediaAction("nexttrack", null, currentSessionSeq);
            if (!currentIsPlaying) {
                updateMediaSessionAndNotification(false);
            }
            return START_STICKY;
        }
        if (ACTION_PLAY.equals(action)) {
            if (useNativeAudio) {
                resumeNativeAudio(false);
            } else {
                currentIsPlaying = true;
                MediaPlaybackPlugin.setPlaybackActive(true);
                acquireLocksIfNeeded();
                updateMediaSessionAndNotification(startedAsFg);
            }
            return START_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) {
            if (useNativeAudio) {
                pauseNativeAudio(false);
            } else {
                currentIsPlaying = false;
                MediaPlaybackPlugin.setPlaybackActive(false);
                releaseLocks();
                updateMediaSessionAndNotification(startedAsFg);
            }
            return START_STICKY;
        }
        if (ACTION_SEEK.equals(action)) {
            double seekSec = Math.max(0.0, intent.getDoubleExtra(EXTRA_SEEK_SECONDS, 0.0));
            seekToPosition(seekSec, false);
            return START_STICKY;
        }
        if (ACTION_SET_VOLUME.equals(action)) {
            float rawVol = intent.getFloatExtra(EXTRA_VOLUME, currentVolume);
            currentVolume = Math.max(0.0f, Math.min(1.0f, rawVol));
            if (mediaPlayer != null) {
                try {
                    mediaPlayer.setVolume(currentVolume, currentVolume);
                } catch (IllegalStateException ignored) {
                    // ignore
                }
            }
            return START_STICKY;
        }
        if (ACTION_TOGGLE_PLAY_PAUSE.equals(action)) {
            if (currentIsPlaying) {
                if (useNativeAudio) {
                    pauseNativeAudio(true);
                } else {
                    currentIsPlaying = false;
                    MediaPlaybackPlugin.setPlaybackActive(false);
                    releaseLocks();
                    MediaPlaybackPlugin.emitMediaAction("pause", null, currentSessionSeq);
                    updateMediaSessionAndNotification(startedAsFg);
                }
            } else {
                if (useNativeAudio) {
                    resumeNativeAudio(true);
                } else {
                    currentIsPlaying = true;
                    MediaPlaybackPlugin.setPlaybackActive(true);
                    acquireLocksIfNeeded();
                    MediaPlaybackPlugin.emitMediaAction("play", null, currentSessionSeq);
                    updateMediaSessionAndNotification(startedAsFg);
                }
            }
            return START_STICKY;
        }

        if (ACTION_SYNC_POSITION.equals(action)) {
            long incomingSessionSeq = intent.getLongExtra(EXTRA_SESSION_SEQ, 0L);
            if (incomingSessionSeq > 0L && currentSessionSeq > 0L && incomingSessionSeq != currentSessionSeq) {
                return START_STICKY;
            }
            double incomingDuration = Math.max(0.0, intent.getDoubleExtra(EXTRA_DURATION, 0.0));
            double incomingTime = Math.max(0.0, intent.getDoubleExtra(EXTRA_CURRENT_TIME, 0.0));
            currentTimeSec = incomingTime;
            if (incomingDuration > 0) {
                currentDurationSec = incomingDuration;
            }
            if (notificationPosted) {
                updateMediaSessionPositionOnly();
            } else {
                updateMediaSessionAndNotification(startedAsFg);
            }
            return START_STICKY;
        }

        long incomingSessionSeq = intent.getLongExtra(EXTRA_SESSION_SEQ, 0L);
        if (incomingSessionSeq > 0L) {
            currentSessionSeq = incomingSessionSeq;
        }

        String prevTitle = currentTitle;
        String prevArtist = currentArtist;
        String prevAlbum = currentAlbum;
        String prevCover = currentCoverUrl;
        boolean prevIsPlaying = currentIsPlaying;
        boolean prevIsBuffering = currentIsBuffering;
        boolean prevUseNative = useNativeAudio;

        String nextTitle = intent.getStringExtra(EXTRA_TITLE);
        String nextArtist = intent.getStringExtra(EXTRA_ARTIST);
        String nextAlbum = intent.getStringExtra(EXTRA_ALBUM);
        String nextCover = intent.getStringExtra(EXTRA_COVER_URL);
        String nextAudioUrl = intent.getStringExtra(EXTRA_AUDIO_URL);
        boolean nextUseNativeAudio = intent.getBooleanExtra(EXTRA_USE_NATIVE_AUDIO, false);
        boolean forceReloadAudio = intent.getBooleanExtra(EXTRA_FORCE_RELOAD, false);

        if (nextTitle != null && !nextTitle.trim().isEmpty()) currentTitle = nextTitle.trim();
        if (nextArtist != null && !nextArtist.trim().isEmpty()) currentArtist = nextArtist.trim();
        if (nextAlbum != null && !nextAlbum.trim().isEmpty()) currentAlbum = nextAlbum.trim();

        boolean nextIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, true);
        double incomingDuration = Math.max(0.0, intent.getDoubleExtra(EXTRA_DURATION, 0.0));
        double incomingTime = Math.max(0.0, intent.getDoubleExtra(EXTRA_CURRENT_TIME, 0.0));

        String safeNextCover = nextCover != null ? nextCover.trim() : "";
        if (!safeNextCover.equals(currentCoverUrl)) {
            currentCoverUrl = safeNextCover;
            cachedCoverBitmap = null;
            if (!safeNextCover.isEmpty()) {
                fetchCoverBitmapAsync(safeNextCover);
            }
        }

        boolean metadataOrStateChanged =
            !notificationPosted ||
            (startedAsFg && !isForegroundActive) ||
            !currentTitle.equals(prevTitle) ||
            !currentArtist.equals(prevArtist) ||
            !currentAlbum.equals(prevAlbum) ||
            !currentCoverUrl.equals(prevCover) ||
            nextIsPlaying != prevIsPlaying ||
            nextUseNativeAudio != prevUseNative;

        String safeNextAudio = nextAudioUrl != null ? nextAudioUrl.trim() : "";
        if (nextUseNativeAudio && !safeNextAudio.isEmpty()) {
            useNativeAudio = true;
            if (incomingDuration > 0 && currentDurationSec <= 0) {
                currentDurationSec = incomingDuration;
            }
            boolean audioChanged =
                !safeNextAudio.equals(currentAudioUrl) ||
                forceReloadAudio ||
                (mediaPlayer == null && !mediaPreparing);
            if (audioChanged) {
                currentAudioUrl = safeNextAudio;
                currentTimeSec = incomingTime;
                currentDurationSec = incomingDuration;
                currentIsPlaying = nextIsPlaying;
                currentIsBuffering = nextIsPlaying;
                MediaPlaybackPlugin.setPlaybackActive(currentIsPlaying);
                if (currentIsPlaying) {
                    acquireLocksIfNeeded();
                } else {
                    releaseLocks();
                }
                updateMediaSessionAndNotification(startedAsFg);
                prepareNativeMediaPlayer(safeNextAudio, incomingTime, nextIsPlaying);
            } else {
                if (nextIsPlaying && !currentIsPlaying) {
                    resumeNativeAudio(false);
                } else if (!nextIsPlaying && currentIsPlaying) {
                    pauseNativeAudio(false);
                } else if (metadataOrStateChanged || currentIsBuffering != prevIsBuffering) {
                    updateMediaSessionAndNotification(startedAsFg);
                } else {
                    updateMediaSessionPositionOnly();
                }
            }
            return START_STICKY;
        }

        // Metadata-only / web-embed mode: release native MediaPlayer so it never overlaps iframe audio
        if (useNativeAudio || mediaPlayer != null) {
            releaseNativeMediaPlayer();
            useNativeAudio = false;
            currentAudioUrl = "";
        }

        currentIsPlaying = nextIsPlaying;
        currentIsBuffering = false;
        if (incomingDuration > 0) {
            currentDurationSec = incomingDuration;
        }
        currentTimeSec = incomingTime;
        MediaPlaybackPlugin.setPlaybackActive(currentIsPlaying);

        if (currentIsPlaying) {
            acquireLocksIfNeeded();
        } else {
            releaseLocks();
        }

        if (metadataOrStateChanged || (startedAsFg && !isForegroundActive)) {
            updateMediaSessionAndNotification(startedAsFg);
        } else {
            updateMediaSessionPositionOnly();
        }
        return START_STICKY;
    }

    private String normalizeExternalUrl(String rawUrl) {
        if (rawUrl == null) return "";
        String trimmed = rawUrl.trim();
        if (trimmed.startsWith("//")) {
            return "https:" + trimmed;
        }
        return trimmed;
    }

    private Map<String, String> buildCdnHeaders(String urlStr) {
        Map<String, String> headers = new HashMap<>();
        headers.put("User-Agent", DEFAULT_BROWSER_UA);
        String lower = urlStr != null ? urlStr.toLowerCase(Locale.ROOT) : "";
        if (lower.contains("hdslb.com") || lower.contains("bilibili.com") || lower.contains("bilivideo.")) {
            headers.put("Referer", "https://www.bilibili.com/");
        } else if (lower.contains("126.net") || lower.contains("music.163.com")) {
            headers.put("Referer", "https://music.163.com/");
        } else if (lower.contains("qq.com") || lower.contains("gtimg.cn")) {
            headers.put("Referer", "https://y.qq.com/");
        } else if (lower.contains("ytimg.com") || lower.contains("youtube.com")) {
            headers.put("Referer", "https://www.youtube.com/");
        }
        return headers;
    }

    private void prepareNativeMediaPlayer(final String rawUrl, double initialSeekSec, final boolean autoStart) {
        releaseNativeMediaPlayer();
        final String targetUrl = normalizeExternalUrl(rawUrl);
        if (targetUrl.isEmpty()) {
            return;
        }

        mediaPreparing = true;
        mediaPrepared = false;
        pendingSeekMs = initialSeekSec > 0 ? (int) Math.round(initialSeekSec * 1000.0) : -1;

        try {
            final MediaPlayer mp = new MediaPlayer();
            mediaPlayer = mp;
            mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            mp.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            );

            mp.setOnPreparedListener(new MediaPlayer.OnPreparedListener() {
                @Override
                public void onPrepared(MediaPlayer player) {
                    if (mediaPlayer != player) return;
                    mediaPreparing = false;
                    mediaPrepared = true;
                    currentIsBuffering = false;

                    int durMs = player.getDuration();
                    if (durMs > 0) {
                        currentDurationSec = durMs / 1000.0;
                    }
                    if (pendingSeekMs > 0) {
                        try {
                            player.seekTo(pendingSeekMs);
                            currentTimeSec = pendingSeekMs / 1000.0;
                        } catch (IllegalStateException ignored) {
                            // ignore
                        }
                        pendingSeekMs = -1;
                    }

                    if (autoStart || currentIsPlaying) {
                        requestAudioFocusForNativePlayer();
                        try {
                            player.setVolume(currentVolume, currentVolume);
                            player.start();
                            currentIsPlaying = true;
                            MediaPlaybackPlugin.setPlaybackActive(true);
                            acquireLocksIfNeeded();
                            startProgressTicker();
                        } catch (IllegalStateException err) {
                            currentIsPlaying = false;
                            MediaPlaybackPlugin.setPlaybackActive(false);
                        }
                    } else {
                        currentIsPlaying = false;
                        MediaPlaybackPlugin.setPlaybackActive(false);
                        releaseLocks();
                    }

                    updateMediaSessionAndNotification(false);
                    MediaPlaybackPlugin.emitPlaybackState(
                        currentIsPlaying,
                        false,
                        currentTimeSec,
                        currentDurationSec,
                        currentAudioUrl,
                        null,
                        currentSessionSeq
                    );
                }
            });

            mp.setOnInfoListener(new MediaPlayer.OnInfoListener() {
                @Override
                public boolean onInfo(MediaPlayer player, int what, int extra) {
                    if (mediaPlayer != player) return false;
                    if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) {
                        currentIsBuffering = true;
                        updateMediaSessionAndNotification(false);
                        MediaPlaybackPlugin.emitPlaybackState(
                            currentIsPlaying,
                            true,
                            currentTimeSec,
                            currentDurationSec,
                            currentAudioUrl,
                            null,
                            currentSessionSeq
                        );
                    } else if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) {
                        currentIsBuffering = false;
                        updateMediaSessionAndNotification(false);
                        MediaPlaybackPlugin.emitPlaybackState(
                            currentIsPlaying,
                            false,
                            currentTimeSec,
                            currentDurationSec,
                            currentAudioUrl,
                            null,
                            currentSessionSeq
                        );
                    }
                    return false;
                }
            });

            mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                @Override
                public void onCompletion(MediaPlayer player) {
                    if (mediaPlayer != player) return;
                    stopProgressTicker();
                    currentIsPlaying = false;
                    currentIsBuffering = false;
                    pausedByTransientFocusLoss = false;
                    if (currentDurationSec > 0) {
                        currentTimeSec = currentDurationSec;
                    }
                    MediaPlaybackPlugin.setPlaybackActive(false);
                    releaseLocks();
                    updateMediaSessionAndNotification(false);
                    MediaPlaybackPlugin.emitPlaybackState(
                        false,
                        false,
                        currentTimeSec,
                        currentDurationSec,
                        currentAudioUrl,
                        null,
                        currentSessionSeq
                    );
                    MediaPlaybackPlugin.emitMediaAction("ended", null, currentSessionSeq);
                }
            });

            mp.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                @Override
                public boolean onError(MediaPlayer player, int what, int extra) {
                    if (mediaPlayer != player) return true;
                    Log.e(TAG, "MediaPlayer.onError what=" + what + " extra=" + extra + " url=" + currentAudioUrl);
                    String failedUrl = currentAudioUrl;
                    long failedSession = currentSessionSeq;
                    releaseNativeMediaPlayer();
                    useNativeAudio = false;
                    currentAudioUrl = "";
                    currentIsPlaying = false;
                    currentIsBuffering = false;
                    MediaPlaybackPlugin.setPlaybackActive(false);
                    releaseLocks();
                    updateMediaSessionAndNotification(false);
                    MediaPlaybackPlugin.emitPlaybackState(
                        false,
                        false,
                        currentTimeSec,
                        currentDurationSec,
                        failedUrl,
                        "native_media_error:" + what + ":" + extra,
                        failedSession
                    );
                    return true;
                }
            });

            Log.i(TAG, "prepareNativeMediaPlayer: setDataSource url=" + targetUrl);
            mp.setDataSource(getApplicationContext(), Uri.parse(targetUrl), buildCdnHeaders(targetUrl));
            mp.prepareAsync();
            MediaPlaybackPlugin.emitPlaybackState(
                currentIsPlaying,
                true,
                currentTimeSec,
                currentDurationSec,
                currentAudioUrl,
                null,
                currentSessionSeq
            );
        } catch (Exception err) {
            Log.e(TAG, "prepareNativeMediaPlayer failed: " + err.getMessage(), err);
            String failedUrl = currentAudioUrl;
            long failedSession = currentSessionSeq;
            releaseNativeMediaPlayer();
            useNativeAudio = false;
            currentAudioUrl = "";
            currentIsPlaying = false;
            currentIsBuffering = false;
            MediaPlaybackPlugin.setPlaybackActive(false);
            releaseLocks();
            updateMediaSessionAndNotification(false);
            MediaPlaybackPlugin.emitPlaybackState(
                false,
                false,
                currentTimeSec,
                currentDurationSec,
                failedUrl,
                "native_prepare_failed:" + err.getMessage(),
                failedSession
            );
        }
    }

    private void resumeNativeAudio(boolean emitActionToJs) {
        if (!useNativeAudio) return;
        if (mediaPlayer == null && !currentAudioUrl.isEmpty() && !mediaPreparing) {
            currentIsPlaying = true;
            currentIsBuffering = true;
            MediaPlaybackPlugin.setPlaybackActive(true);
            acquireLocksIfNeeded();
            updateMediaSessionAndNotification(false);
            prepareNativeMediaPlayer(currentAudioUrl, currentTimeSec, true);
            if (emitActionToJs) {
                MediaPlaybackPlugin.emitMediaAction("play", null, currentSessionSeq);
            }
            return;
        }
        if (mediaPlayer != null && mediaPrepared) {
            requestAudioFocusForNativePlayer();
            try {
                if (!mediaPlayer.isPlaying()) {
                    mediaPlayer.start();
                }
                currentIsPlaying = true;
                currentIsBuffering = false;
                pausedByTransientFocusLoss = false;
                MediaPlaybackPlugin.setPlaybackActive(true);
                acquireLocksIfNeeded();
                startProgressTicker();
            } catch (IllegalStateException ignored) {
                currentIsPlaying = false;
            }
        } else {
            currentIsPlaying = true;
            MediaPlaybackPlugin.setPlaybackActive(true);
        }
        updateMediaSessionAndNotification(false);
        MediaPlaybackPlugin.emitPlaybackState(
            currentIsPlaying,
            currentIsBuffering,
            currentTimeSec,
            currentDurationSec,
            currentAudioUrl,
            null,
            currentSessionSeq
        );
        if (emitActionToJs) {
            MediaPlaybackPlugin.emitMediaAction("play", null, currentSessionSeq);
        }
    }

    private void pauseNativeAudio(boolean emitActionToJs) {
        stopProgressTicker();
        if (mediaPlayer != null && mediaPrepared) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                }
                currentTimeSec = Math.max(0.0, mediaPlayer.getCurrentPosition() / 1000.0);
            } catch (IllegalStateException ignored) {
                // ignore
            }
        }
        currentIsPlaying = false;
        currentIsBuffering = false;
        MediaPlaybackPlugin.setPlaybackActive(false);
        releaseLocks();
        updateMediaSessionAndNotification(false);
        MediaPlaybackPlugin.emitPlaybackState(
            false,
            false,
            currentTimeSec,
            currentDurationSec,
            currentAudioUrl,
            null,
            currentSessionSeq
        );
        if (emitActionToJs) {
            MediaPlaybackPlugin.emitMediaAction("pause", null, currentSessionSeq);
        }
    }

    private void seekToPosition(double sec, boolean emitActionToJs) {
        double clamped = Math.max(0.0, currentDurationSec > 0 ? Math.min(sec, currentDurationSec) : sec);
        currentTimeSec = clamped;
        int targetMs = (int) Math.round(clamped * 1000.0);
        if (useNativeAudio && mediaPlayer != null) {
            if (mediaPrepared) {
                try {
                    mediaPlayer.seekTo(targetMs);
                } catch (IllegalStateException ignored) {
                    // ignore
                }
            } else {
                pendingSeekMs = targetMs;
            }
        }
        updateMediaSessionAndNotification(false);
        if (emitActionToJs) {
            MediaPlaybackPlugin.emitMediaAction("seekto", clamped, currentSessionSeq);
        }
    }

    private void startProgressTicker() {
        mainHandler.removeCallbacks(progressTicker);
        mainHandler.postDelayed(progressTicker, 500L);
    }

    private void stopProgressTicker() {
        mainHandler.removeCallbacks(progressTicker);
    }

    @SuppressWarnings("deprecation")
    private void requestAudioFocusForNativePlayer() {
        if (audioManager == null) return;
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(true)
                    .setWillPauseWhenDucked(false)
                    .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
                    .build();
            }
            result = audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            result = audioManager.requestAudioFocus(
                audioFocusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
        }
        Log.i(TAG, "requestAudioFocusForNativePlayer: result=" + result);
    }

    @SuppressWarnings("deprecation")
    private void abandonAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } else {
            audioManager.abandonAudioFocus(audioFocusListener);
        }
    }

    private void releaseNativeMediaPlayer() {
        stopProgressTicker();
        abandonAudioFocus();
        mediaPreparing = false;
        mediaPrepared = false;
        pendingSeekMs = -1;
        pausedByTransientFocusLoss = false;
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.stop();
                }
            } catch (IllegalStateException ignored) {
                // ignore
            }
            try {
                mediaPlayer.reset();
            } catch (Exception ignored) {
                // ignore
            }
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {
                // ignore
            }
            mediaPlayer = null;
        }
    }

    private Bitmap getFallbackCoverBitmap() {
        if (fallbackCoverBitmap != null && !fallbackCoverBitmap.isRecycled()) {
            return fallbackCoverBitmap;
        }
        try {
            int iconRes = getApplicationInfo().icon;
            if (iconRes != 0) {
                Drawable drawable = getPackageManager().getDrawable(getPackageName(), iconRes, getApplicationInfo());
                if (drawable instanceof BitmapDrawable) {
                    Bitmap bmp = ((BitmapDrawable) drawable).getBitmap();
                    if (bmp != null && !bmp.isRecycled()) {
                        fallbackCoverBitmap = bmp;
                        return fallbackCoverBitmap;
                    }
                }
                if (drawable != null) {
                    int w = Math.max(192, Math.min(256, drawable.getIntrinsicWidth() > 0 ? drawable.getIntrinsicWidth() : 192));
                    int h = Math.max(192, Math.min(256, drawable.getIntrinsicHeight() > 0 ? drawable.getIntrinsicHeight() : 192));
                    Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    Canvas canvas = new Canvas(bmp);
                    drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
                    drawable.draw(canvas);
                    fallbackCoverBitmap = bmp;
                    return fallbackCoverBitmap;
                }
            }
        } catch (Exception ignored) {
            // ignore icon decode failure
        }
        return null;
    }

    private Bitmap decodeStreamScaled(InputStream is) {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap raw = BitmapFactory.decodeStream(is, null, opts);
        if (raw == null) return null;
        int maxDim = 384;
        int w = raw.getWidth();
        int h = raw.getHeight();
        if (w <= maxDim && h <= maxDim) {
            return raw;
        }
        float ratio = Math.min((float) maxDim / w, (float) maxDim / h);
        Bitmap scaled = Bitmap.createScaledBitmap(
            raw,
            Math.max(1, Math.round(w * ratio)),
            Math.max(1, Math.round(h * ratio)),
            true
        );
        if (scaled != raw) {
            raw.recycle();
        }
        return scaled;
    }

    private Bitmap downloadCoverFromUrl(String candidateUrl) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(candidateUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(4500);
            conn.setInstanceFollowRedirects(true);
            for (Map.Entry<String, String> entry : buildCdnHeaders(candidateUrl).entrySet()) {
                conn.setRequestProperty(entry.getKey(), entry.getValue());
            }
            conn.connect();
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                try (InputStream is = conn.getInputStream()) {
                    return decodeStreamScaled(is);
                }
            }
        } catch (Exception ignored) {
            // try fallback protocol if available
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private void fetchCoverBitmapAsync(final String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return;
        final String trimmed = rawUrl.trim();
        artworkExecutor.execute(() -> {
            Bitmap resolved = null;
            if (trimmed.startsWith("data:image/")) {
                try {
                    int commaIdx = trimmed.indexOf(',');
                    if (commaIdx > 0) {
                        byte[] decoded = Base64.decode(trimmed.substring(commaIdx + 1), Base64.DEFAULT);
                        Bitmap raw = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                        if (raw != null) {
                            int maxDim = 384;
                            int w = raw.getWidth();
                            int h = raw.getHeight();
                            if (w > maxDim || h > maxDim) {
                                float ratio = Math.min((float) maxDim / w, (float) maxDim / h);
                                resolved = Bitmap.createScaledBitmap(
                                    raw,
                                    Math.max(1, Math.round(w * ratio)),
                                    Math.max(1, Math.round(h * ratio)),
                                    true
                                );
                                if (resolved != raw) raw.recycle();
                            } else {
                                resolved = raw;
                            }
                        }
                    }
                } catch (Exception ignored) {
                    // ignore malformed base64 artwork
                }
            } else {
                String normalized = normalizeExternalUrl(trimmed);
                if (normalized.startsWith("http://")) {
                    resolved = downloadCoverFromUrl("https://" + normalized.substring(7));
                }
                if (resolved == null && (normalized.startsWith("https://") || normalized.startsWith("http://"))) {
                    resolved = downloadCoverFromUrl(normalized);
                }
            }

            if (resolved != null) {
                final Bitmap finalBmp = resolved;
                mainHandler.post(() -> {
                    if (trimmed.equals(currentCoverUrl)) {
                        cachedCoverBitmap = finalBmp;
                        updateMediaSessionAndNotification(false);
                    }
                });
            }
        });
    }

    private long getMediaSessionActions() {
        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_STOP
            | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_REWIND
            | PlaybackState.ACTION_FAST_FORWARD;
        if (currentDurationSec > 0.0) {
            actions |= PlaybackState.ACTION_SEEK_TO;
        }
        return actions;
    }

    private PlaybackState buildPlaybackState() {
        int pbState;
        float speed;
        if (!currentIsPlaying) {
            pbState = PlaybackState.STATE_PAUSED;
            speed = 0.0f;
        } else if (currentIsBuffering && useNativeAudio) {
            pbState = PlaybackState.STATE_BUFFERING;
            speed = 0.0f;
        } else {
            pbState = PlaybackState.STATE_PLAYING;
            speed = 1.0f;
        }
        return new PlaybackState.Builder()
            .setActions(getMediaSessionActions())
            .setState(
                pbState,
                Math.max(0L, Math.round(currentTimeSec * 1000.0)),
                speed,
                SystemClock.elapsedRealtime()
            )
            .build();
    }

    private void syncSessionMetadata(boolean forceUpdate) {
        if (mediaSession == null) return;
        long durMs = currentDurationSec > 0 ? Math.round(currentDurationSec * 1000.0) : -1L;
        if (!forceUpdate && Math.abs(durMs - lastMetadataDurationMs) < 1000L) {
            return;
        }
        lastMetadataDurationMs = durMs;

        Bitmap activeArt = (cachedCoverBitmap != null && !cachedCoverBitmap.isRecycled())
            ? cachedCoverBitmap
            : getFallbackCoverBitmap();

        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_MEDIA_ID, currentSessionSeq > 0L ? String.valueOf(currentSessionSeq) : "omnige-track")
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_DESCRIPTION, currentAlbum);
        if (durMs > 0L) {
            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, durMs);
        }
        if (activeArt != null && !activeArt.isRecycled()) {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, activeArt);
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ART, activeArt);
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, activeArt);
        }
        mediaSession.setMetadata(metaBuilder.build());
    }

    private void updateMediaSessionPositionOnly() {
        if (mediaSession == null) return;
        syncSessionMetadata(false);
        PlaybackState state = buildPlaybackState();
        mediaSession.setPlaybackState(state);
        if (currentIsPlaying || !mediaSession.isActive()) {
            mediaSession.setActive(true);
        }
    }

    private void updateMediaSessionAndNotification(boolean startedAsFg) {
        if (mediaSession == null) return;

        Bitmap activeArt = (cachedCoverBitmap != null && !cachedCoverBitmap.isRecycled())
            ? cachedCoverBitmap
            : getFallbackCoverBitmap();

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);
        mediaSession.setSessionActivity(contentIntent);

        syncSessionMetadata(true);
        PlaybackState state = buildPlaybackState();
        mediaSession.setPlaybackState(state);
        if (currentIsPlaying || !mediaSession.isActive()) {
            mediaSession.setActive(true);
        }

        Intent prevIntent = new Intent(this, MediaPlaybackForegroundService.class);
        prevIntent.setAction(ACTION_PREV);
        prevIntent.putExtra(EXTRA_STARTED_AS_FOREGROUND, true);
        PendingIntent prevPi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? PendingIntent.getForegroundService(this, 3, prevIntent, piFlags)
            : PendingIntent.getService(this, 3, prevIntent, piFlags);

        Intent toggleIntent = new Intent(this, MediaPlaybackForegroundService.class);
        toggleIntent.setAction(ACTION_TOGGLE_PLAY_PAUSE);
        toggleIntent.putExtra(EXTRA_STARTED_AS_FOREGROUND, true);
        PendingIntent togglePi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? PendingIntent.getForegroundService(this, 1, toggleIntent, piFlags)
            : PendingIntent.getService(this, 1, toggleIntent, piFlags);

        Intent nextIntent = new Intent(this, MediaPlaybackForegroundService.class);
        nextIntent.setAction(ACTION_NEXT);
        nextIntent.putExtra(EXTRA_STARTED_AS_FOREGROUND, true);
        PendingIntent nextPi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? PendingIntent.getForegroundService(this, 4, nextIntent, piFlags)
            : PendingIntent.getService(this, 4, nextIntent, piFlags);

        Intent stopIntent = new Intent(this, MediaPlaybackForegroundService.class);
        stopIntent.setAction(ACTION_STOP);
        stopIntent.putExtra(EXTRA_STARTED_AS_FOREGROUND, true);
        if (currentSessionSeq > 0L) {
            stopIntent.putExtra(EXTRA_SESSION_SEQ, currentSessionSeq);
        }
        PendingIntent stopPi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? PendingIntent.getForegroundService(this, 2, stopIntent, piFlags)
            : PendingIntent.getService(this, 2, stopIntent, piFlags);

        Intent dismissIntent = new Intent(this, MediaPlaybackForegroundService.class);
        dismissIntent.setAction(ACTION_DISMISS);
        PendingIntent dismissPi = PendingIntent.getService(this, 5, dismissIntent, piFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }

        int customSmallIcon = getResources().getIdentifier("ic_omnige_media", "drawable", getPackageName());
        int smallIcon = customSmallIcon != 0
            ? customSmallIcon
            : android.R.drawable.ic_media_play;

        Notification.Action prevAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_previous,
            "上一首",
            prevPi
        ).build();

        Notification.Action playPauseAction = new Notification.Action.Builder(
            currentIsPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            currentIsPlaying ? "暂停" : "播放",
            togglePi
        ).build();

        Notification.Action nextAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_next,
            "下一首",
            nextPi
        ).build();

        Notification.Action stopAction = new Notification.Action.Builder(
            android.R.drawable.ic_menu_close_clear_cancel,
            "关闭",
            stopPi
        ).build();

        builder
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum)
            .setSmallIcon(smallIcon)
            .setContentIntent(contentIntent)
            .setDeleteIntent(dismissPi)
            .setOngoing(currentIsPlaying)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(prevAction)
            .addAction(playPauseAction)
            .addAction(nextAction)
            .addAction(stopAction)
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));

        if (activeArt != null && !activeArt.isRecycled()) {
            builder.setLargeIcon(activeArt);
        }

        Notification notification = builder.build();
        boolean notifsEnabled = Build.VERSION.SDK_INT < Build.VERSION_CODES.N ||
            notificationManager == null ||
            notificationManager.areNotificationsEnabled();

        int activeAudioPlayers = -1;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioManager != null) {
            try {
                activeAudioPlayers = audioManager.getActivePlaybackConfigurations().size();
            } catch (Exception ignored) {
                // ignore
            }
        }

        Log.i(
            TAG,
            "updateMediaSessionAndNotification: title=" + currentTitle
                + " isPlaying=" + currentIsPlaying
                + " useNativeAudio=" + useNativeAudio
                + " pbState=" + state.getState()
                + " speed=" + state.getPlaybackSpeed()
                + " durationSec=" + currentDurationSec
                + " sessionActive=" + mediaSession.isActive()
                + " activeAudioPlayers=" + activeAudioPlayers
                + " notifsEnabled=" + notifsEnabled
        );

        if (currentIsPlaying) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            isForegroundActive = true;
            foregroundActiveState = true;
            notificationPosted = true;
        } else {
            if (startedAsFg && !isForegroundActive) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
                isForegroundActive = true;
                foregroundActiveState = true;
            }
            if (isForegroundActive) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_DETACH);
                } else {
                    @SuppressWarnings("deprecation")
                    boolean removeNotification = false;
                    stopForeground(removeNotification);
                }
                isForegroundActive = false;
                foregroundActiveState = false;
            }
            if (notificationManager != null) {
                notificationManager.notify(NOTIFICATION_ID, notification);
                notificationPosted = true;
            }
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "万物阁音乐后台播放",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("保持音乐在后台或锁屏状态下持续播放，并在控制中心显示媒体卡片");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            notificationManager.createNotificationChannel(channel);
        }
    }

    @SuppressWarnings("deprecation")
    private void acquireLocksIfNeeded() {
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OmniGe::MediaPlaybackWakeLock");
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) {
            wakeLock.acquire(4 * 60 * 60 * 1000L);
        }

        if (wifiLock == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "OmniGe::MediaPlaybackWifiLock");
                wifiLock.setReferenceCounted(false);
            }
        }
        if (wifiLock != null && !wifiLock.isHeld()) {
            try {
                wifiLock.acquire();
            } catch (RuntimeException ignored) {
                // ignore restricted wifi lock
            }
        }
    }

    private void releaseLocks() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (RuntimeException ignored) {
                // ignore already released
            }
        }
        if (wifiLock != null && wifiLock.isHeld()) {
            try {
                wifiLock.release();
            } catch (RuntimeException ignored) {
                // ignore already released
            }
        }
    }

    private void stopSelfCleanly() {
        serviceRunning = false;
        foregroundActiveState = false;
        notificationPosted = false;
        currentIsPlaying = false;
        currentIsBuffering = false;
        useNativeAudio = false;
        currentAudioUrl = "";
        releaseNativeMediaPlayer();
        releaseLocks();
        if (mediaSession != null) {
            mediaSession.setActive(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            @SuppressWarnings("deprecation")
            boolean ignored = true;
            stopForeground(ignored);
        }
        isForegroundActive = false;
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        serviceRunning = false;
        foregroundActiveState = false;
        MediaPlaybackPlugin.setPlaybackActive(false);
        stopSelfCleanly();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        serviceRunning = false;
        foregroundActiveState = false;
        notificationPosted = false;
        MediaPlaybackPlugin.setPlaybackActive(false);
        releaseNativeMediaPlayer();
        releaseLocks();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            @SuppressWarnings("deprecation")
            boolean ignored = true;
            stopForeground(ignored);
        }
        isForegroundActive = false;
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        artworkExecutor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

  const mediaPluginJava = `${packageDecl}

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.camera2.CameraManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;

@CapacitorPlugin(name = "MediaPlayback")
public class MediaPlaybackPlugin extends Plugin {
    private static final String TAG = "OmniGeMedia";
    public static final String CHAT_CHANNEL_ID = "omnige_chat_channel_v2";
    public static final String EXTRA_NOTIF_URL = "omnigeNotifUrl";
    public static final String EXTRA_NOTIF_OPEN_MAILBOX = "omnigeNotifOpenMailbox";
    public static final int REQ_POST_NOTIFICATIONS = 9033;
    public static final int REQ_CAMERA_PERMISSION = 9034;
    public static final int REQ_MICROPHONE_PERMISSION = 9035;
    public static final int REQ_STORAGE_PERMISSION = 9036;
    private static final String PREFS_PERMISSIONS = "omnige_perm_prefs";
    private static volatile WeakReference<MediaPlaybackPlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean playbackActive = false;
    private static volatile boolean pipSuppressed = false;
    private static volatile long activeSessionSeq = 0L;
    private static volatile PluginCall pendingNotificationPermissionCall = null;
    private static volatile PluginCall pendingAppPermissionCall = null;
    private static volatile String pendingAppPermissionKey = null;
    private static volatile int pendingAppPermissionReqCode = -1;
    private static volatile String pendingNotificationTapUrl = null;
    private static volatile boolean pendingNotificationTapMailbox = false;
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());

    public static boolean isPlaybackActive() {
        return playbackActive;
    }

    public static boolean isPipSuppressed() {
        return pipSuppressed;
    }

    public static void setPipSuppressed(boolean suppressed) {
        pipSuppressed = suppressed;
        syncActivityPipParams();
    }

    public static void setPlaybackActive(boolean active) {
        playbackActive = active;
        syncWebViewRendererPolicy(active);
        syncActivityPipParams();
    }

    private static void syncActivityPipParams() {
        mainHandler.post(() -> {
            MediaPlaybackPlugin plugin = activeInstance.get();
            if (plugin == null) return;
            Activity act = plugin.getActivity();
            if (act instanceof MainActivity) {
                ((MainActivity) act).refreshPictureInPictureParams();
            }
        });
    }

    public static void emitPipModeChanged(final boolean inPictureInPicture) {
        mainHandler.post(() -> {
            MediaPlaybackPlugin plugin = activeInstance.get();
            if (plugin == null) return;
            JSObject payload = new JSObject();
            payload.put("inPictureInPicture", inPictureInPicture);
            plugin.notifyListeners("pipModeChanged", payload);
        });
    }

    private static void syncWebViewRendererPolicy(final boolean active) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        mainHandler.post(() -> {
            MediaPlaybackPlugin plugin = activeInstance.get();
            if (plugin == null) return;
            Bridge bridge = plugin.getBridge();
            if (bridge == null) return;
            WebView webView = bridge.getWebView();
            if (webView == null) return;
            try {
                webView.setRendererPriorityPolicy(
                    active ? WebView.RENDERER_PRIORITY_IMPORTANT : WebView.RENDERER_PRIORITY_BOUND,
                    !active
                );
            } catch (RuntimeException ignored) {
                // ignore WebView renderer priority update errors
            }
        });
    }

    public static long getActiveSessionSeq() {
        return activeSessionSeq;
    }

    public static void emitMediaAction(final String action, final Double seekTime, final long sessionSeq) {
        mainHandler.post(() -> {
            if (sessionSeq > 0L && activeSessionSeq > 0L && sessionSeq != activeSessionSeq) {
                return;
            }
            MediaPlaybackPlugin plugin = activeInstance.get();
            if (plugin == null) return;
            JSObject payload = new JSObject();
            payload.put("action", action);
            if (seekTime != null) {
                payload.put("seekTime", seekTime);
            }
            if (sessionSeq > 0L) {
                payload.put("sessionId", sessionSeq);
            }
            plugin.notifyListeners("mediaAction", payload);
        });
    }

    public static void emitPlaybackState(
        final boolean isPlaying,
        final boolean isBuffering,
        final double currentTime,
        final double duration,
        final String audioUrl,
        final String error,
        final long sessionSeq
    ) {
        mainHandler.post(() -> {
            if (sessionSeq > 0L && activeSessionSeq > 0L && sessionSeq != activeSessionSeq) {
                return;
            }
            MediaPlaybackPlugin plugin = activeInstance.get();
            if (plugin == null) return;
            JSObject payload = new JSObject();
            payload.put("isPlaying", isPlaying);
            payload.put("isBuffering", isBuffering);
            payload.put("currentTime", currentTime);
            payload.put("duration", duration);
            if (audioUrl != null && !audioUrl.isEmpty()) {
                payload.put("audioUrl", audioUrl);
            }
            if (error != null && !error.isEmpty()) {
                payload.put("error", error);
            }
            if (sessionSeq > 0L) {
                payload.put("sessionId", sessionSeq);
            }
            plugin.notifyListeners("playbackState", payload);
        });
    }

    private static double safeDouble(PluginCall call, String key, double fallback) {
        Double val = call.getDouble(key, fallback);
        return val != null && !val.isNaN() && !val.isInfinite() ? val : fallback;
    }

    private boolean areAppNotificationsEnabled(Context ctx) {
        if (ctx == null) return true;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return true;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        return nm == null || nm.areNotificationsEnabled();
    }

    public static void ensureChatNotificationChannel(Context ctx) {
        ChatNotificationHelper.ensureChatNotificationChannel(ctx);
    }

    private static String resolveNotificationPermissionDisplay(Context ctx) {
        if (ctx == null) return "default";
        boolean appEnabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= 33) {
            boolean granted =
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
            if (!granted) {
                return "prompt";
            }
            return appEnabled ? "granted" : "denied";
        }
        return appEnabled ? "granted" : "denied";
    }

    private static String resolveAndroidManifestPermission(String key) {
        if (key == null) return null;
        switch (key) {
            case "camera":
                return Manifest.permission.CAMERA;
            case "microphone":
                return Manifest.permission.RECORD_AUDIO;
            case "notifications":
                return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.POST_NOTIFICATIONS : null;
            case "storage":
                return Build.VERSION.SDK_INT >= 33
                    ? Manifest.permission.READ_MEDIA_IMAGES
                    : Manifest.permission.READ_EXTERNAL_STORAGE;
            default:
                return null;
        }
    }

    private static int resolveRequestCodeForPermission(String key) {
        if ("camera".equals(key)) return REQ_CAMERA_PERMISSION;
        if ("microphone".equals(key)) return REQ_MICROPHONE_PERMISSION;
        if ("storage".equals(key)) return REQ_STORAGE_PERMISSION;
        return REQ_POST_NOTIFICATIONS;
    }

    private static boolean wasPermissionRequestedBefore(Context ctx, String key) {
        if (ctx == null || key == null) return false;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_PERMISSIONS, Context.MODE_PRIVATE);
        return prefs.getBoolean("req_" + key, false);
    }

    private static void markPermissionRequested(Context ctx, String key) {
        if (ctx == null || key == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_PERMISSIONS, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("req_" + key, true).apply();
    }

    private static boolean hasAvailableCameraHardware(Context ctx) {
        if (ctx == null) return false;
        try {
            PackageManager pm = ctx.getPackageManager();
            if (pm != null && !pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
                return false;
            }
        } catch (RuntimeException ignored) {
            // fallback to CameraManager probe below
        }
        try {
            CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
            if (cm != null) {
                String[] ids = cm.getCameraIdList();
                return ids != null && ids.length > 0;
            }
        } catch (Exception err) {
            Log.w(TAG, "hasAvailableCameraHardware probe failed: " + err.getMessage());
            return false;
        }
        return false;
    }

    private static JSObject buildPermissionStatusPayload(Context ctx, Activity act, String key) {
        JSObject ret = new JSObject();
        ret.put("permission", key);
        ret.put("canOpenSettings", true);
        if (ctx == null) {
            ret.put("state", "unsupported");
            ret.put("permanentlyDenied", false);
            return ret;
        }
        if ("camera".equals(key) && !hasAvailableCameraHardware(ctx)) {
            ret.put("state", "unsupported");
            ret.put("permanentlyDenied", false);
            ret.put("canOpenSettings", false);
            ret.put("reason", "no_camera");
            return ret;
        }
        if ("clipboard".equals(key)) {
            ret.put("state", "granted");
            ret.put("permanentlyDenied", false);
            return ret;
        }
        if ("notifications".equals(key)) {
            boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
            if (Build.VERSION.SDK_INT < 33) {
                ret.put("state", enabled ? "granted" : "denied");
                ret.put("permanentlyDenied", !enabled);
                return ret;
            }
            boolean granted =
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                ret.put("state", enabled ? "granted" : "denied");
                ret.put("permanentlyDenied", !enabled);
                return ret;
            }
            boolean requestedBefore = wasPermissionRequestedBefore(ctx, "notifications");
            boolean canShowRationale =
                act != null &&
                ActivityCompat.shouldShowRequestPermissionRationale(act, Manifest.permission.POST_NOTIFICATIONS);
            boolean permanentlyDenied = requestedBefore && !canShowRationale;
            ret.put("state", permanentlyDenied ? "denied" : "prompt");
            ret.put("permanentlyDenied", permanentlyDenied);
            return ret;
        }

        String manifestPerm = resolveAndroidManifestPermission(key);
        if (manifestPerm == null) {
            ret.put("state", "unsupported");
            ret.put("permanentlyDenied", false);
            return ret;
        }
        boolean granted =
            ContextCompat.checkSelfPermission(ctx, manifestPerm) == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            ret.put("state", "granted");
            ret.put("permanentlyDenied", false);
            return ret;
        }
        boolean requestedBefore = wasPermissionRequestedBefore(ctx, key);
        boolean canShowRationale =
            act != null && ActivityCompat.shouldShowRequestPermissionRationale(act, manifestPerm);
        boolean permanentlyDenied = requestedBefore && !canShowRationale;
        ret.put("state", permanentlyDenied ? "denied" : "prompt");
        ret.put("permanentlyDenied", permanentlyDenied);
        return ret;
    }

    public static void handleNotificationPermissionResult(int requestCode, int[] grantResults) {
        if (requestCode != REQ_POST_NOTIFICATIONS) return;
        PluginCall call = pendingNotificationPermissionCall;
        pendingNotificationPermissionCall = null;
        if (call == null) return;
        MediaPlaybackPlugin plugin = activeInstance.get();
        Context ctx = plugin != null ? plugin.getContext() : null;
        boolean granted =
            grantResults != null &&
            grantResults.length > 0 &&
            grantResults[0] == PackageManager.PERMISSION_GRANTED;
        JSObject ret = new JSObject();
        ret.put("display", granted ? "granted" : "denied");
        ret.put("notificationsEnabled", granted && (ctx == null || NotificationManagerCompat.from(ctx).areNotificationsEnabled()));
        call.resolve(ret);
    }

    public static void handleAppPermissionResult(int requestCode, String[] permissions, int[] grantResults) {
        handleNotificationPermissionResult(requestCode, grantResults);
        if (pendingAppPermissionCall == null || requestCode != pendingAppPermissionReqCode) return;
        PluginCall call = pendingAppPermissionCall;
        String key = pendingAppPermissionKey;
        pendingAppPermissionCall = null;
        pendingAppPermissionKey = null;
        pendingAppPermissionReqCode = -1;

        MediaPlaybackPlugin plugin = activeInstance.get();
        Context ctx = plugin != null ? plugin.getContext() : null;
        Activity act = plugin != null ? plugin.getActivity() : null;
        boolean granted =
            grantResults != null &&
            grantResults.length > 0 &&
            grantResults[0] == PackageManager.PERMISSION_GRANTED;
        String manifestPerm =
            permissions != null && permissions.length > 0
                ? permissions[0]
                : resolveAndroidManifestPermission(key);
        boolean canShowRationale =
            !granted &&
            act != null &&
            manifestPerm != null &&
            ActivityCompat.shouldShowRequestPermissionRationale(act, manifestPerm);
        boolean permanentlyDenied = !granted && !canShowRationale;
        if (granted && "notifications".equals(key) && ctx != null) {
            boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
            JSObject ret = new JSObject();
            ret.put("permission", key);
            ret.put("state", enabled ? "granted" : "denied");
            ret.put("permanentlyDenied", !enabled);
            ret.put("canOpenSettings", true);
            call.resolve(ret);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("permission", key);
        ret.put("state", granted ? "granted" : (permanentlyDenied ? "denied" : "prompt"));
        ret.put("permanentlyDenied", permanentlyDenied);
        ret.put("canOpenSettings", true);
        call.resolve(ret);
    }

    public static void captureNotificationIntent(Intent intent) {
        if (intent == null) return;
        String url = intent.getStringExtra(EXTRA_NOTIF_URL);
        if (url == null || url.trim().isEmpty()) return;
        boolean openMailbox = intent.getBooleanExtra(EXTRA_NOTIF_OPEN_MAILBOX, false);
        intent.removeExtra(EXTRA_NOTIF_URL);
        intent.removeExtra(EXTRA_NOTIF_OPEN_MAILBOX);

        MediaPlaybackPlugin plugin = activeInstance.get();
        if (plugin != null && plugin.hasListeners("chatNotificationTapped")) {
            mainHandler.post(() -> {
                JSObject payload = new JSObject();
                payload.put("url", url);
                payload.put("openMailbox", openMailbox);
                plugin.notifyListeners("chatNotificationTapped", payload, true);
            });
        } else {
            pendingNotificationTapUrl = url;
            pendingNotificationTapMailbox = openMailbox;
        }
    }

    public static void emitNativeDirectReplyEvent(
        final String roomId,
        final String peerPersonaId,
        final String type,
        final boolean success,
        final String messageId
    ) {
        mainHandler.post(() -> {
            MediaPlaybackPlugin plugin = activeInstance.get();
            if (plugin == null) return;
            JSObject payload = new JSObject();
            payload.put("roomId", roomId == null ? "" : roomId);
            payload.put("peerPersonaId", peerPersonaId == null ? "" : peerPersonaId);
            payload.put("type", type == null ? "" : type);
            payload.put("success", success);
            payload.put("messageId", messageId == null ? "" : messageId);
            plugin.notifyListeners("chatDirectReplyResult", payload, true);
        });
    }

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        ensureChatNotificationChannel(getContext());
        Log.i(TAG, "MediaPlaybackPlugin loaded");
    }

    @Override
    protected void handleOnDestroy() {
        setPlaybackActive(false);
        activeInstance = new WeakReference<>(null);
        super.handleOnDestroy();
    }

    private void dispatchServiceIntent(Context ctx, Intent intent, boolean startAsForeground) {
        boolean shouldStartFg = startAsForeground && !MediaPlaybackForegroundService.isForegroundActiveState();
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_STARTED_AS_FOREGROUND, shouldStartFg);
        try {
            if (shouldStartFg) {
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.startService(intent);
            }
        } catch (RuntimeException err) {
            Log.w(TAG, "dispatchServiceIntent fallback: " + err.getMessage());
            try {
                if (shouldStartFg) {
                    ctx.startService(intent);
                } else {
                    intent.putExtra(MediaPlaybackForegroundService.EXTRA_STARTED_AS_FOREGROUND, true);
                    ContextCompat.startForegroundService(ctx, intent);
                }
            } catch (RuntimeException innerErr) {
                Log.e(TAG, "dispatchServiceIntent failed: " + innerErr.getMessage());
            }
        }
    }

    @PluginMethod
    public void startOrUpdate(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        String title = call.getString("title", "万物阁音乐");
        String artist = call.getString("artist", "正在播放");
        String album = call.getString("album", "万物阁");
        String coverUrl = call.getString("coverUrl", "");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", true));
        double duration = safeDouble(call, "duration", 0.0);
        double currentTime = safeDouble(call, "currentTime", 0.0);
        String audioUrl = call.getString("audioUrl", "");
        boolean useNativeAudio = Boolean.TRUE.equals(call.getBoolean("useNativeAudio", false));
        boolean forceReloadAudio = Boolean.TRUE.equals(call.getBoolean("forceReloadAudio", false));
        long incomingSessionSeq = Math.round(safeDouble(call, "sessionId", 0.0));
        if (incomingSessionSeq > 0L) {
            activeSessionSeq = incomingSessionSeq;
        } else if (activeSessionSeq <= 0L) {
            activeSessionSeq = 1L;
        }

        setPlaybackActive(isPlaying);
        boolean notificationsEnabled = areAppNotificationsEnabled(ctx);
        Log.i(
            TAG,
            "Plugin.startOrUpdate: title=" + title
                + " isPlaying=" + isPlaying
                + " useNativeAudio=" + useNativeAudio
                + " notificationsEnabled=" + notificationsEnabled
                + " sessionSeq=" + activeSessionSeq
        );

        Intent intent = new Intent(ctx, MediaPlaybackForegroundService.class);
        intent.setAction(MediaPlaybackForegroundService.ACTION_UPDATE);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_TITLE, title);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_ARTIST, artist);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_ALBUM, album);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_COVER_URL, coverUrl);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_IS_PLAYING, isPlaying);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_DURATION, duration);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_CURRENT_TIME, currentTime);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_AUDIO_URL, audioUrl);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_USE_NATIVE_AUDIO, useNativeAudio);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_FORCE_RELOAD, forceReloadAudio);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_SESSION_SEQ, activeSessionSeq);

        dispatchServiceIntent(ctx, intent, isPlaying);
        JSObject ret = new JSObject();
        ret.put("notificationsEnabled", notificationsEnabled);
        ret.put("serviceRunning", MediaPlaybackForegroundService.isServiceRunning());
        call.resolve(ret);
    }

    @PluginMethod
    public void updatePosition(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null || !MediaPlaybackForegroundService.isServiceRunning()) {
            call.resolve();
            return;
        }
        double currentTime = safeDouble(call, "currentTime", 0.0);
        double duration = safeDouble(call, "duration", 0.0);
        long incomingSessionSeq = Math.round(safeDouble(call, "sessionId", 0.0));

        Intent intent = new Intent(ctx, MediaPlaybackForegroundService.class);
        intent.setAction(MediaPlaybackForegroundService.ACTION_SYNC_POSITION);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_CURRENT_TIME, currentTime);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_DURATION, duration);
        if (incomingSessionSeq > 0L) {
            intent.putExtra(MediaPlaybackForegroundService.EXTRA_SESSION_SEQ, incomingSessionSeq);
        }
        dispatchServiceIntent(ctx, intent, false);
        call.resolve();
    }

    @PluginMethod
    public void setPlaying(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        boolean nextPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", true));
        setPlaybackActive(nextPlaying);
        Intent intent = new Intent(ctx, MediaPlaybackForegroundService.class);
        intent.setAction(
            nextPlaying
                ? MediaPlaybackForegroundService.ACTION_PLAY
                : MediaPlaybackForegroundService.ACTION_PAUSE
        );
        dispatchServiceIntent(ctx, intent, nextPlaying);
        call.resolve();
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        double seconds = safeDouble(call, "seconds", 0.0);
        Intent intent = new Intent(ctx, MediaPlaybackForegroundService.class);
        intent.setAction(MediaPlaybackForegroundService.ACTION_SEEK);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_SEEK_SECONDS, Math.max(0.0, seconds));
        dispatchServiceIntent(ctx, intent, false);
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        float volume = (float) Math.max(0.0, Math.min(1.0, safeDouble(call, "volume", 0.45)));
        Intent intent = new Intent(ctx, MediaPlaybackForegroundService.class);
        intent.setAction(MediaPlaybackForegroundService.ACTION_SET_VOLUME);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_VOLUME, volume);
        dispatchServiceIntent(ctx, intent, false);
        call.resolve();
    }

    @PluginMethod
    public void setPipSuppressed(PluginCall call) {
        boolean suppressed = Boolean.TRUE.equals(call.getBoolean("suppressed", false));
        setPipSuppressed(suppressed);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        setPlaybackActive(false);
        activeSessionSeq = activeSessionSeq + 1L;
        if (!MediaPlaybackForegroundService.isServiceRunning()) {
            call.resolve();
            return;
        }
        Context ctx = getContext();
        if (ctx != null) {
            try {
                // 使用 ACTION_JS_STOP 静默关闭后台服务，严禁回传 mediaAction("stop") 造成误关或无限回环
                Intent stopIntent = new Intent(ctx, MediaPlaybackForegroundService.class);
                stopIntent.setAction(MediaPlaybackForegroundService.ACTION_JS_STOP);
                ctx.startService(stopIntent);
            } catch (RuntimeException err) {
                try {
                    ctx.stopService(new Intent(ctx, MediaPlaybackForegroundService.class));
                } catch (RuntimeException ignored) {
                    // ignore stop errors
                }
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void enterPictureInPicture(PluginCall call) {
        Activity act = getActivity();
        if (!(act instanceof MainActivity)) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("entered", false);
            call.resolve(ret);
            return;
        }
        MainActivity mainAct = (MainActivity) act;
        boolean supported = mainAct.isPipSupported();
        if (!supported) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("entered", false);
            call.resolve(ret);
            return;
        }
        mainAct.runOnUiThread(() -> {
            boolean entered = mainAct.enterOmniGePictureInPicture(true);
            JSObject ret = new JSObject();
            ret.put("supported", true);
            ret.put("entered", entered);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void ensureChatNotificationChannel(PluginCall call) {
        ensureChatNotificationChannel(getContext());
        JSObject ret = new JSObject();
        ret.put("channelId", CHAT_CHANNEL_ID);
        call.resolve(ret);
    }

    @PluginMethod
    public void getNotificationStatus(PluginCall call) {
        Context ctx = getContext();
        String display = resolveNotificationPermissionDisplay(ctx);
        JSObject ret = new JSObject();
        ret.put("display", display);
        ret.put("notificationsEnabled", areAppNotificationsEnabled(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestChatNotificationPermission(PluginCall call) {
        Context ctx = getContext();
        Activity act = getActivity();
        ensureChatNotificationChannel(ctx);
        if (Build.VERSION.SDK_INT < 33 || ctx == null || act == null) {
            JSObject ret = new JSObject();
            ret.put("display", resolveNotificationPermissionDisplay(ctx));
            ret.put("notificationsEnabled", areAppNotificationsEnabled(ctx));
            call.resolve(ret);
            return;
        }
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("display", areAppNotificationsEnabled(ctx) ? "granted" : "denied");
            ret.put("notificationsEnabled", areAppNotificationsEnabled(ctx));
            call.resolve(ret);
            return;
        }
        pendingNotificationPermissionCall = call;
        mainHandler.post(() -> {
            try {
                ActivityCompat.requestPermissions(
                    act,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQ_POST_NOTIFICATIONS
                );
            } catch (RuntimeException err) {
                pendingNotificationPermissionCall = null;
                call.reject("Failed to request POST_NOTIFICATIONS: " + err.getMessage());
            }
        });
    }

    @PluginMethod
    public void showChatNotification(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject().put("shown", false).put("reason", "no_context"));
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            Log.w(TAG, "showChatNotification blocked: POST_NOTIFICATIONS not granted");
            call.resolve(new JSObject().put("shown", false).put("reason", "permission_denied"));
            return;
        }
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) {
            Log.w(TAG, "showChatNotification blocked: system notifications disabled");
            call.resolve(new JSObject().put("shown", false).put("reason", "notifications_disabled"));
            return;
        }

        ChatNotificationHelper.ChatPayload payload = new ChatNotificationHelper.ChatPayload();
        int notifId = call.getInt("id", (int) (System.currentTimeMillis() & 0x7fffffff));
        payload.notifId = notifId > 0 ? notifId : 1;
        payload.type = call.getString("type", "");
        payload.title = call.getString("title", "万物阁新消息");
        payload.body = call.getString("body", "");
        payload.senderName = call.getString("senderName", "");
        payload.roomId = call.getString("roomId", "");
        payload.senderPersonaId = call.getString("senderPersonaId", "");
        payload.targetPersonaId = call.getString("targetPersonaId", "");
        payload.tag = call.getString("tag", call.getString("group", ""));
        payload.url = call.getString("url", "/chat");
        payload.openMailbox = Boolean.TRUE.equals(call.getBoolean("openMailbox", false));
        payload.isPat = Boolean.TRUE.equals(call.getBoolean("isPat", false));

        boolean shown = ChatNotificationHelper.postChatNotification(ctx, payload);
        if (shown) {
            call.resolve(new JSObject().put("shown", true).put("id", payload.notifId));
        } else {
            call.resolve(new JSObject().put("shown", false).put("reason", "notify_failed"));
        }
    }

    @PluginMethod
    public void syncChatReplySession(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        ChatReplySessionStore.save(
            ctx,
            call.getString("supabaseUrl", null),
            call.getString("supabaseAnonKey", null),
            call.getString("accessToken", null),
            call.getString("refreshToken", null),
            call.getString("userId", null),
            call.getString("activePersonaId", null),
            call.getString("activePersonaName", null),
            call.getArray("blockedAccountNames", null),
            call.getObject("roomPersonaMap", null)
        );
        call.resolve(new JSObject().put("saved", true));
    }

    @PluginMethod
    public void clearChatReplySession(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            ChatReplySessionStore.clear(ctx);
        }
        call.resolve(new JSObject().put("cleared", true));
    }

    @PluginMethod
    public void clearConversationNotification(PluginCall call) {
        Context ctx = getContext();
        int notifId = call.getInt("id", 0);
        if (ctx != null && notifId > 0) {
            ChatNotificationHelper.cancelNotification(ctx, notifId);
        }
        call.resolve(new JSObject().put("cleared", true));
    }

    @PluginMethod
    public void openFullChatFromBubble(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject().put("opened", false));
            return;
        }
        String rawUrl = call.getString("url", "/chat");
        String fullRoute = ChatNameSanitizer.stripMiniQuery(rawUrl);
        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setAction(Intent.ACTION_MAIN);
        launch.addCategory(Intent.CATEGORY_LAUNCHER);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra(ChatNotificationHelper.EXTRA_NOTIF_URL, fullRoute);
        try {
            ctx.startActivity(launch);
            Activity act = getActivity();
            if (act instanceof ChatBubbleActivity) {
                act.finish();
            }
            call.resolve(new JSObject().put("opened", true).put("url", fullRoute));
        } catch (RuntimeException err) {
            Log.w(TAG, "openFullChatFromBubble failed: " + err.getMessage());
            call.resolve(new JSObject().put("opened", false));
        }
    }

    @PluginMethod
    public void consumePendingNotificationTap(PluginCall call) {
        JSObject ret = new JSObject();
        if (pendingNotificationTapUrl != null && !pendingNotificationTapUrl.trim().isEmpty()) {
            ret.put("url", pendingNotificationTapUrl);
            ret.put("openMailbox", pendingNotificationTapMailbox);
            pendingNotificationTapUrl = null;
            pendingNotificationTapMailbox = false;
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void checkAppPermission(PluginCall call) {
        String key = call.getString("permission", "");
        call.resolve(buildPermissionStatusPayload(getContext(), getActivity(), key));
    }

    @PluginMethod
    public void requestAppPermission(PluginCall call) {
        String key = call.getString("permission", "");
        Context ctx = getContext();
        Activity act = getActivity();
        if ("notifications".equals(key)) {
            ensureChatNotificationChannel(ctx);
        }
        JSObject current = buildPermissionStatusPayload(ctx, act, key);
        String currentState = current.getString("state", "prompt");
        if ("granted".equals(currentState) || "unsupported".equals(currentState)) {
            call.resolve(current);
            return;
        }
        if (Boolean.TRUE.equals(current.getBoolean("permanentlyDenied", false))) {
            call.resolve(current);
            return;
        }
        String manifestPerm = resolveAndroidManifestPermission(key);
        if (manifestPerm == null || act == null || ctx == null) {
            JSObject fallbackRet = new JSObject();
            fallbackRet.put("permission", key);
            fallbackRet.put("state", "denied");
            fallbackRet.put("permanentlyDenied", true);
            fallbackRet.put("canOpenSettings", true);
            call.resolve(fallbackRet);
            return;
        }
        if (pendingAppPermissionCall != null) {
            pendingAppPermissionCall.resolve(buildPermissionStatusPayload(ctx, act, pendingAppPermissionKey));
            pendingAppPermissionCall = null;
        }
        int reqCode = resolveRequestCodeForPermission(key);
        pendingAppPermissionCall = call;
        pendingAppPermissionKey = key;
        pendingAppPermissionReqCode = reqCode;
        markPermissionRequested(ctx, key);
        mainHandler.post(() -> {
            try {
                ActivityCompat.requestPermissions(act, new String[] { manifestPerm }, reqCode);
            } catch (RuntimeException err) {
                pendingAppPermissionCall = null;
                pendingAppPermissionKey = null;
                pendingAppPermissionReqCode = -1;
                JSObject errRet = new JSObject();
                errRet.put("permission", key);
                errRet.put("state", "denied");
                errRet.put("permanentlyDenied", true);
                errRet.put("canOpenSettings", true);
                errRet.put("error", err.getMessage());
                call.resolve(errRet);
            }
        });
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context ctx = getContext();
        Activity act = getActivity();
        String section = call.getString("section", "app");
        if (ctx == null) {
            call.resolve(new JSObject().put("opened", false));
            return;
        }
        try {
            Intent intent;
            if ("notifications".equals(section) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", ctx.getPackageName(), null));
            }
            if (act == null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } else {
                act.startActivity(intent);
            }
            call.resolve(new JSObject().put("opened", true));
        } catch (RuntimeException firstErr) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.fromParts("package", ctx.getPackageName(), null));
                if (act == null) {
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                } else {
                    act.startActivity(fallback);
                }
                call.resolve(new JSObject().put("opened", true));
            } catch (RuntimeException secondErr) {
                Log.w(TAG, "openAppSettings failed: " + secondErr.getMessage());
                call.resolve(new JSObject().put("opened", false));
            }
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Activity act = getActivity();
        boolean pipSupported = act instanceof MainActivity && ((MainActivity) act).isPipSupported();
        boolean inPip =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            act != null &&
            act.isInPictureInPictureMode();
        JSObject ret = new JSObject();
        ret.put("active", playbackActive);
        ret.put("serviceRunning", MediaPlaybackForegroundService.isServiceRunning());
        ret.put("foregroundActive", MediaPlaybackForegroundService.isForegroundActiveState());
        ret.put("notificationsEnabled", areAppNotificationsEnabled(getContext()));
        ret.put("pipSupported", pipSupported);
        ret.put("inPictureInPicture", inPip);
        call.resolve(ret);
    }
}
`;

  fs.writeFileSync(path.join(appJavaDir, 'MediaPlaybackForegroundService.java'), mediaServiceJava, 'utf-8');
  fs.writeFileSync(path.join(appJavaDir, 'MediaPlaybackPlugin.java'), mediaPluginJava, 'utf-8');
  const chatNotifyJavaFiles = buildChatNotificationJavaFiles(packageDecl);
  for (const [fileName, sourceCode] of Object.entries(chatNotifyJavaFiles)) {
    fs.writeFileSync(path.join(appJavaDir, fileName), sourceCode, 'utf-8');
  }
  console.log(
    `✅ [configure-android] Generated MediaPlaybackForegroundService.java, MediaPlaybackPlugin.java & ${Object.keys(chatNotifyJavaFiles).length} chat reply/bubble Java classes`
  );

  // Ensure crisp monochrome notification icon drawables exist for MediaStyle and chat LocalNotifications
  const drawableDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'drawable');
  fs.mkdirSync(drawableDir, { recursive: true });
  const mediaSmallIconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M12,3v10.55c-0.59,-0.34 -1.27,-0.55 -2,-0.55 -2.21,0 -4,1.79 -4,4s1.79,4 4,4 4,-1.79 4,-4V7h4V3h-6z" />
</vector>
`;
  fs.writeFileSync(path.join(drawableDir, 'ic_omnige_media.xml'), mediaSmallIconXml, 'utf-8');

  const chatSmallIconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M20,2H4C2.9,2 2,2.9 2,4v18l4,-4h14c1.1,0 2,-0.9 2,-2V4C22,2.9 21.1,2 20,2zM13,11.5L12,14l-1,-2.5L8.5,10.5L11,9.5L12,7l1,2.5l2.5,1L13,11.5z" />
</vector>
`;
  fs.writeFileSync(path.join(drawableDir, 'ic_stat_omnige.xml'), chatSmallIconXml, 'utf-8');
  const notifySmallIconSrc = path.join(clientDir, 'public', 'icons', 'ic_stat_notify_white.png');
  const notifySmallIconPngDest = path.join(drawableDir, 'ic_stat_notify_white.png');
  const notifySmallIconXmlDest = path.join(drawableDir, 'ic_stat_notify_white.xml');
  if (!fs.existsSync(notifySmallIconSrc) || !fs.statSync(notifySmallIconSrc).isFile() || fs.statSync(notifySmallIconSrc).size === 0) {
    throw new Error(`Missing or empty Android notification icon: ${notifySmallIconSrc}`);
  }
  if (fs.existsSync(notifySmallIconXmlDest)) {
    fs.unlinkSync(notifySmallIconXmlDest);
  }
  fs.mkdirSync(path.dirname(notifySmallIconPngDest), { recursive: true });
  fs.copyFileSync(notifySmallIconSrc, notifySmallIconPngDest);
  const copiedStats = fs.statSync(notifySmallIconPngDest);
  if (!copiedStats.isFile() || copiedStats.size === 0) {
    throw new Error(`Failed to copy Android notification icon to: ${notifySmallIconPngDest}`);
  }
  console.log(`✅ [configure-android] Copied client/public/icons/ic_stat_notify_white.png -> drawable/ic_stat_notify_white.png (${copiedStats.size} bytes)`);

  if (!existingJavaCode.includes('OMNIGE_NATIVE_AUDIO_AND_MEDIA_V10_BUBBLE_REPLY')) {
    const patchedJava = `${packageDecl}

import android.Manifest;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.util.Rational;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.lang.reflect.Method;
import java.util.ArrayList;

public class MainActivity extends BridgeActivity {
    // OMNIGE_NATIVE_AUDIO_AND_MEDIA_V10_BUBBLE_REPLY
    private static final String TAG = "OmniGeMedia";
    private static final String ACTION_PIP_PREV = "com.omnige.app.pip.ACTION_PREV";
    private static final String ACTION_PIP_TOGGLE = "com.omnige.app.pip.ACTION_TOGGLE";
    private static final String ACTION_PIP_NEXT = "com.omnige.app.pip.ACTION_NEXT";
    private static volatile boolean foregroundVisible = false;

    private BroadcastReceiver pipControlReceiver;
    private boolean pipReceiverRegistered = false;

    public static boolean isForegroundVisible() {
        return foregroundVisible;
    }

    public boolean isPipSupported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private PendingIntent createPipBroadcastAction(String action, int requestCode) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        Intent intent = new Intent(action);
        intent.setPackage(getPackageName());
        return PendingIntent.getBroadcast(this, requestCode, intent, piFlags);
    }

    private void dispatchServiceSyncAction(String serviceAction) {
        if (!MediaPlaybackForegroundService.isServiceRunning()) {
            return;
        }
        try {
            Intent intent = new Intent(this, MediaPlaybackForegroundService.class);
            intent.setAction(serviceAction);
            intent.putExtra(MediaPlaybackForegroundService.EXTRA_STARTED_AS_FOREGROUND, false);
            startService(intent);
        } catch (RuntimeException err) {
            Log.w(TAG, "dispatchServiceSyncAction skipped: " + err.getMessage());
        }
    }

    private void registerPipControlReceiver() {
        if (pipReceiverRegistered) return;
        pipControlReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                String action = intent.getAction();
                if (action == null) return;
                Log.i(TAG, "MainActivity.pipControlReceiver: action=" + action);

                keepWebViewAlive("pipRemoteAction:" + action, true);
                long seq = MediaPlaybackPlugin.getActiveSessionSeq();

                if (ACTION_PIP_PREV.equals(action)) {
                    MediaPlaybackPlugin.emitMediaAction("previoustrack", null, seq);
                } else if (ACTION_PIP_NEXT.equals(action)) {
                    MediaPlaybackPlugin.emitMediaAction("nexttrack", null, seq);
                } else if (ACTION_PIP_TOGGLE.equals(action)) {
                    boolean nextPlaying = !MediaPlaybackPlugin.isPlaybackActive();
                    MediaPlaybackPlugin.setPlaybackActive(nextPlaying);
                    dispatchServiceSyncAction(
                        nextPlaying
                            ? MediaPlaybackForegroundService.ACTION_PLAY
                            : MediaPlaybackForegroundService.ACTION_PAUSE
                    );
                    MediaPlaybackPlugin.emitMediaAction(nextPlaying ? "play" : "pause", null, seq);
                }
            }
        };

        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_PIP_PREV);
        filter.addAction(ACTION_PIP_TOGGLE);
        filter.addAction(ACTION_PIP_NEXT);
        ContextCompat.registerReceiver(this, pipControlReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        pipReceiverRegistered = true;
    }

    private PictureInPictureParams buildPictureInPictureParams(boolean playing) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return null;
        }
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9));

        ArrayList<RemoteAction> actions = new ArrayList<>();
        actions.add(new RemoteAction(
            Icon.createWithResource(this, android.R.drawable.ic_media_previous),
            "上一首",
            "上一首",
            createPipBroadcastAction(ACTION_PIP_PREV, 201)
        ));
        actions.add(new RemoteAction(
            Icon.createWithResource(
                this,
                playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
            ),
            playing ? "暂停" : "播放",
            playing ? "暂停" : "播放",
            createPipBroadcastAction(ACTION_PIP_TOGGLE, 202)
        ));
        actions.add(new RemoteAction(
            Icon.createWithResource(this, android.R.drawable.ic_media_next),
            "下一首",
            "下一首",
            createPipBroadcastAction(ACTION_PIP_NEXT, 203)
        ));
        builder.setActions(actions);

        if (Build.VERSION.SDK_INT >= 31) {
            try {
                boolean allowAutoEnter = playing && !MediaPlaybackPlugin.isPipSuppressed() && !isImeVisible();
                Method setAutoEnter = builder.getClass().getMethod("setAutoEnterEnabled", boolean.class);
                setAutoEnter.invoke(builder, allowAutoEnter);
            } catch (Exception ignored) {
                // ignore on unsupported SDKs
            }
            try {
                Method setSeamless = builder.getClass().getMethod("setSeamlessResizeEnabled", boolean.class);
                setSeamless.invoke(builder, true);
            } catch (Exception ignored) {
                // ignore on unsupported SDKs
            }
        }

        return builder.build();
    }

    public void refreshPictureInPictureParams() {
        if (!isPipSupported() || isFinishing() || isDestroyed()) return;
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                PictureInPictureParams params = buildPictureInPictureParams(MediaPlaybackPlugin.isPlaybackActive());
                if (params != null) {
                    setPictureInPictureParams(params);
                }
            } catch (Exception err) {
                Log.w(TAG, "refreshPictureInPictureParams skipped: " + err.getMessage());
            }
        });
    }

    public boolean isImeVisible() {
        try {
            if (getWindow() == null) return false;
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
            if (insets == null) return false;
            return insets.isVisible(WindowInsetsCompat.Type.ime());
        } catch (Exception ignored) {
            return false;
        }
    }

    public boolean enterOmniGePictureInPicture(boolean force) {
        if (!isPipSupported() || isFinishing() || isDestroyed()) return false;
        if (!force && (!MediaPlaybackPlugin.isPlaybackActive() || MediaPlaybackPlugin.isPipSuppressed() || isImeVisible())) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode()) {
            return true;
        }
        try {
            PictureInPictureParams params = buildPictureInPictureParams(MediaPlaybackPlugin.isPlaybackActive());
            if (params == null) return false;
            return enterPictureInPictureMode(params);
        } catch (Exception err) {
            Log.w(TAG, "enterOmniGePictureInPicture failed: " + err.getMessage());
            return false;
        }
    }

    private void keepWebViewAlive(final String phase, final boolean forceInPip) {
        boolean active = MediaPlaybackPlugin.isPlaybackActive();
        boolean inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode();
        boolean shouldKeepAlive = active || inPip || forceInPip;
        Log.i(TAG, "MainActivity." + phase + ": playbackActive=" + active + " inPip=" + inPip);
        if (this.bridge == null) return;
        final WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        // 即使未播放音乐，也避免 onPause/onStop 立即冻结 WebView 定时器，确保后台阶段实时消息仍可触发系统原生通知
        webView.resumeTimers();
        if (!shouldKeepAlive) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        webView.onResume();
        webView.resumeTimers();
        webView.postDelayed(() -> {
            boolean stillInPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode();
            if (MediaPlaybackPlugin.isPlaybackActive() || stillInPip) {
                webView.onResume();
                webView.resumeTimers();
            }
        }, 120L);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
        MediaPlaybackPlugin.ensureChatNotificationChannel(this);
        MediaPlaybackPlugin.captureNotificationIntent(getIntent());
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        registerPipControlReceiver();
        refreshPictureInPictureParams();
        Log.i(TAG, "MainActivity.onCreate: MediaPlaybackPlugin, V9 Notify Channel & PiP initialized");
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            this.bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request != null && request.getResources() != null) {
                        java.util.List<String> grantedResources = new java.util.ArrayList<>();
                        for (String res : request.getResources()) {
                            if (
                                PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res) &&
                                ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                    == PackageManager.PERMISSION_GRANTED
                            ) {
                                grantedResources.add(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                            } else if (
                                PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res) &&
                                ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                                    == PackageManager.PERMISSION_GRANTED
                            ) {
                                grantedResources.add(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                            }
                        }
                        if (!grantedResources.isEmpty() && grantedResources.size() == request.getResources().length) {
                            final String[] toGrant = grantedResources.toArray(new String[0]);
                            MainActivity.this.runOnUiThread(() -> {
                                try {
                                    request.grant(toGrant);
                                } catch (IllegalStateException ignored) {
                                    // Request already handled
                                }
                            });
                            return;
                        }
                    }
                    super.onPermissionRequest(request);
                }
            });
        }
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        MediaPlaybackPlugin.captureNotificationIntent(intent);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        MediaPlaybackPlugin.handleAppPermissionResult(requestCode, permissions, grantResults);
    }

    @Override
    public void onDestroy() {
        if (pipReceiverRegistered && pipControlReceiver != null) {
            try {
                unregisterReceiver(pipControlReceiver);
            } catch (IllegalArgumentException ignored) {
                // ignore already unregistered receiver
            }
            pipReceiverRegistered = false;
        }
        super.onDestroy();
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (
            MediaPlaybackPlugin.isPlaybackActive() &&
            !MediaPlaybackPlugin.isPipSuppressed() &&
            !isImeVisible() &&
            isPipSupported()
        ) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isInPictureInPictureMode()) {
                enterOmniGePictureInPicture(false);
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        Log.i(TAG, "MainActivity.onPictureInPictureModeChanged: inPip=" + isInPictureInPictureMode);
        MediaPlaybackPlugin.emitPipModeChanged(isInPictureInPictureMode);
        refreshPictureInPictureParams();
        keepWebViewAlive("onPictureInPictureModeChanged(" + isInPictureInPictureMode + ")", isInPictureInPictureMode);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) {
            keepWebViewAlive("onWindowFocusChanged(false)", false);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        foregroundVisible = true;
    }

    @Override
    public void onPause() {
        foregroundVisible = false;
        super.onPause();
        keepWebViewAlive("onPause", false);
    }

    @Override
    public void onStop() {
        foregroundVisible = false;
        super.onStop();
        keepWebViewAlive("onStop", false);
    }
}
`;
    fs.writeFileSync(mainActivityJavaPath, patchedJava, 'utf-8');
    console.log('✅ [configure-android] Patched MainActivity.java (V10_BUBBLE_REPLY) with foreground tracking, BroadcastReceiver RemoteActions + Notification Channel/Permission + WebView keep-alive + MediaPlaybackPlugin');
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
  'icons/icon-512.png',
  'icons/pwa-maskable-512x512.png',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
];

const mediumResCandidates = [
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/pwa-maskable-512x512.png',
  'icons/apple-touch-icon.png',
];

const foregroundCandidates = [
  'icons/pwa-maskable-512x512.png',
  'icons/icon-512.png',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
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

  // Sync effective GoogleAuth & LocalNotifications options into android/app/src/main/assets/capacitor.config.json
  const syncedCapConfigPath = path.join(androidDir, 'app', 'src', 'main', 'assets', 'capacitor.config.json');
  if (fs.existsSync(syncedCapConfigPath)) {
    // Ensure @color/omnige_notif_accent exists for FCM default_notification_color without duplicate defs
    const omnigeColorsXmlPath = path.join(valuesDir, 'omnige_colors.xml');
    let hasOmnigeAccentColor = false;
    for (const entry of fs.readdirSync(valuesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.xml')) continue;
      const xmlContent = fs.readFileSync(path.join(valuesDir, entry.name), 'utf-8');
      if (/name="omnige_notif_accent"/.test(xmlContent)) {
        hasOmnigeAccentColor = true;
        break;
      }
    }
    if (!hasOmnigeAccentColor) {
      fs.writeFileSync(omnigeColorsXmlPath, buildFcmAccentColorXml(), 'utf-8');
      console.log('✅ [configure-android] Created values/omnige_colors.xml with omnige_notif_accent');
    }

    try {
      let capConfig = JSON.parse(fs.readFileSync(syncedCapConfigPath, 'utf-8'));
      capConfig.plugins = capConfig.plugins || {};
      capConfig.plugins.LocalNotifications = {
        ...(capConfig.plugins.LocalNotifications || {}),
        smallIcon: 'ic_stat_notify_white',
        iconColor: '#0EA5E9',
      };
      capConfig.plugins.GoogleAuth = {
        ...(capConfig.plugins.GoogleAuth || {}),
        scopes: ['profile', 'email'],
        clientId: googleWebClientId,
        serverClientId: googleWebClientId,
        forceCodeForRefreshToken: false,
      };
      capConfig = mergePushNotificationsCapConfig(capConfig);
      fs.writeFileSync(syncedCapConfigPath, `${JSON.stringify(capConfig, null, 2)}\n`, 'utf-8');
      console.log('✅ [configure-android] Synced LocalNotifications, PushNotifications & GoogleAuth into assets/capacitor.config.json');
    } catch (err) {
      console.warn('⚠️ [configure-android] Failed to update assets/capacitor.config.json:', err);
    }
  }
}

// 5. Ensure dedicated chat notification reply/bubble string resources exist unconditionally
const chatNotifyValuesDir = path.join(resDir, 'values');
if (fs.existsSync(resDir)) {
  fs.mkdirSync(chatNotifyValuesDir, { recursive: true });
  const chatNotifyStringsPath = path.join(chatNotifyValuesDir, 'omnige_chat_notify_strings.xml');
  fs.writeFileSync(chatNotifyStringsPath, buildChatNotificationStringsXml(), 'utf-8');
  console.log('✅ [configure-android] Generated values/omnige_chat_notify_strings.xml');
}


