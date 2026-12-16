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
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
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
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackForegroundService extends Service {
    public static final String CHANNEL_ID = "omnige_media_playback";
    public static final int NOTIFICATION_ID = 7021;

    public static final String ACTION_UPDATE = "com.omnige.app.action.MEDIA_UPDATE";
    public static final String ACTION_TOGGLE_PLAY_PAUSE = "com.omnige.app.action.MEDIA_TOGGLE";
    public static final String ACTION_PREV = "com.omnige.app.action.MEDIA_PREV";
    public static final String ACTION_NEXT = "com.omnige.app.action.MEDIA_NEXT";
    public static final String ACTION_STOP = "com.omnige.app.action.MEDIA_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_COVER_URL = "coverUrl";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_DURATION = "duration";
    public static final String EXTRA_CURRENT_TIME = "currentTime";

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private NotificationManager notificationManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

    private String currentTitle = "万物阁音乐";
    private String currentArtist = "正在播放";
    private String currentAlbum = "万物阁";
    private String currentCoverUrl = "";
    private Bitmap cachedCoverBitmap = null;
    private Bitmap fallbackCoverBitmap = null;
    private boolean currentIsPlaying = false;
    private double currentDurationSec = 0;
    private double currentTimeSec = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        createNotificationChannel();

        mediaSession = new MediaSession(this, "OmniGeMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                currentIsPlaying = true;
                MediaPlaybackPlugin.setPlaybackActive(true);
                acquireWakeLockIfNeeded();
                MediaPlaybackPlugin.emitMediaAction("play", null);
                updateMediaSessionAndNotification();
            }

            @Override
            public void onPause() {
                currentIsPlaying = false;
                MediaPlaybackPlugin.setPlaybackActive(false);
                releaseWakeLock();
                MediaPlaybackPlugin.emitMediaAction("pause", null);
                updateMediaSessionAndNotification();
            }

            @Override
            public void onStop() {
                MediaPlaybackPlugin.setPlaybackActive(false);
                MediaPlaybackPlugin.emitMediaAction("stop", null);
                stopSelfCleanly();
            }

            @Override
            public void onSeekTo(long pos) {
                double sec = Math.max(0.0, pos / 1000.0);
                currentTimeSec = sec;
                MediaPlaybackPlugin.emitMediaAction("seekto", sec);
                updateMediaSessionAndNotification();
            }

            @Override
            public void onSkipToNext() {
                MediaPlaybackPlugin.emitMediaAction("nexttrack", null);
            }

            @Override
            public void onSkipToPrevious() {
                MediaPlaybackPlugin.emitMediaAction("previoustrack", null);
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            MediaPlaybackPlugin.setPlaybackActive(false);
            MediaPlaybackPlugin.emitMediaAction("stop", null);
            stopSelfCleanly();
            return START_NOT_STICKY;
        }
        if (ACTION_PREV.equals(action)) {
            MediaPlaybackPlugin.emitMediaAction("previoustrack", null);
            return START_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            MediaPlaybackPlugin.emitMediaAction("nexttrack", null);
            return START_STICKY;
        }
        if (ACTION_TOGGLE_PLAY_PAUSE.equals(action)) {
            if (currentIsPlaying) {
                currentIsPlaying = false;
                MediaPlaybackPlugin.setPlaybackActive(false);
                releaseWakeLock();
                MediaPlaybackPlugin.emitMediaAction("pause", null);
            } else {
                currentIsPlaying = true;
                MediaPlaybackPlugin.setPlaybackActive(true);
                acquireWakeLockIfNeeded();
                MediaPlaybackPlugin.emitMediaAction("play", null);
            }
            updateMediaSessionAndNotification();
            return START_STICKY;
        }

        String nextTitle = intent.getStringExtra(EXTRA_TITLE);
        String nextArtist = intent.getStringExtra(EXTRA_ARTIST);
        String nextAlbum = intent.getStringExtra(EXTRA_ALBUM);
        String nextCover = intent.getStringExtra(EXTRA_COVER_URL);
        if (nextTitle != null && !nextTitle.isEmpty()) currentTitle = nextTitle;
        if (nextArtist != null && !nextArtist.isEmpty()) currentArtist = nextArtist;
        if (nextAlbum != null && !nextAlbum.isEmpty()) currentAlbum = nextAlbum;

        currentIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, true);
        currentDurationSec = Math.max(0, intent.getDoubleExtra(EXTRA_DURATION, 0));
        currentTimeSec = Math.max(0, intent.getDoubleExtra(EXTRA_CURRENT_TIME, 0));
        MediaPlaybackPlugin.setPlaybackActive(currentIsPlaying);

        if (currentIsPlaying) {
            acquireWakeLockIfNeeded();
        } else {
            releaseWakeLock();
        }

        String safeNextCover = nextCover != null ? nextCover : "";
        if (!safeNextCover.equals(currentCoverUrl)) {
            currentCoverUrl = safeNextCover;
            cachedCoverBitmap = null;
            if (!safeNextCover.isEmpty()) {
                fetchCoverBitmapAsync(safeNextCover);
            }
        }

        updateMediaSessionAndNotification();
        return START_STICKY;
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
                    int w = Math.max(128, Math.min(256, drawable.getIntrinsicWidth() > 0 ? drawable.getIntrinsicWidth() : 192));
                    int h = Math.max(128, Math.min(256, drawable.getIntrinsicHeight() > 0 ? drawable.getIntrinsicHeight() : 192));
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

    private void fetchCoverBitmapAsync(final String urlStr) {
        if (urlStr == null || urlStr.trim().isEmpty()) return;
        artworkExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(3000);
                conn.setReadTimeout(3000);
                conn.setInstanceFollowRedirects(true);
                conn.connect();
                if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                    try (InputStream is = conn.getInputStream()) {
                        BitmapFactory.Options opts = new BitmapFactory.Options();
                        opts.inPreferredConfig = Bitmap.Config.RGB_565;
                        Bitmap raw = BitmapFactory.decodeStream(is, null, opts);
                        if (raw != null) {
                            int maxDim = 256;
                            int w = raw.getWidth();
                            int h = raw.getHeight();
                            Bitmap scaled = raw;
                            if (w > maxDim || h > maxDim) {
                                float ratio = Math.min((float) maxDim / w, (float) maxDim / h);
                                scaled = Bitmap.createScaledBitmap(raw, Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), true);
                                if (scaled != raw) raw.recycle();
                            }
                            final Bitmap finalBmp = scaled;
                            mainHandler.post(() -> {
                                if (urlStr.equals(currentCoverUrl)) {
                                    cachedCoverBitmap = finalBmp;
                                    updateMediaSessionAndNotification();
                                }
                            });
                        }
                    }
                }
            } catch (Exception ignored) {
                // ignore artwork fetch error
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void updateMediaSessionAndNotification() {
        if (mediaSession == null) return;

        Bitmap activeArt = (cachedCoverBitmap != null && !cachedCoverBitmap.isRecycled())
            ? cachedCoverBitmap
            : getFallbackCoverBitmap();

        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationSec > 0 ? Math.round(currentDurationSec * 1000.0) : -1L);
        if (activeArt != null && !activeArt.isRecycled()) {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, activeArt);
        }
        mediaSession.setMetadata(metaBuilder.build());

        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_STOP
            | PlaybackState.ACTION_SEEK_TO
            | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS;

        PlaybackState state = new PlaybackState.Builder()
            .setActions(actions)
            .setState(
                currentIsPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                Math.round(currentTimeSec * 1000.0),
                currentIsPlaying ? 1.0f : 0.0f
            )
            .build();
        mediaSession.setPlaybackState(state);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        Intent prevIntent = new Intent(this, MediaPlaybackForegroundService.class);
        prevIntent.setAction(ACTION_PREV);
        PendingIntent prevPi = PendingIntent.getService(this, 3, prevIntent, piFlags);

        Intent toggleIntent = new Intent(this, MediaPlaybackForegroundService.class);
        toggleIntent.setAction(ACTION_TOGGLE_PLAY_PAUSE);
        PendingIntent togglePi = PendingIntent.getService(this, 1, toggleIntent, piFlags);

        Intent nextIntent = new Intent(this, MediaPlaybackForegroundService.class);
        nextIntent.setAction(ACTION_NEXT);
        PendingIntent nextPi = PendingIntent.getService(this, 4, nextIntent, piFlags);

        Intent stopIntent = new Intent(this, MediaPlaybackForegroundService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 2, stopIntent, piFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        int smallIcon = getApplicationInfo().icon != 0
            ? getApplicationInfo().icon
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
            .setDeleteIntent(stopPi)
            .setOngoing(currentIsPlaying)
            .setOnlyAlertOnce(true)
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
        if (currentIsPlaying) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH);
            } else {
                @SuppressWarnings("deprecation")
                boolean removeNotification = false;
                stopForeground(removeNotification);
            }
            if (notificationManager != null) {
                notificationManager.notify(NOTIFICATION_ID, notification);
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
            channel.setDescription("保持音乐在后台或锁屏状态下持续播放，并提供媒体控制");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            channel.enableVibration(false);
            notificationManager.createNotificationChannel(channel);
        }
    }

    private void acquireWakeLockIfNeeded() {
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
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (RuntimeException ignored) {
                // ignore already released
            }
        }
    }

    private void stopSelfCleanly() {
        currentIsPlaying = false;
        releaseWakeLock();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            @SuppressWarnings("deprecation")
            boolean ignored = true;
            stopForeground(ignored);
        }
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        MediaPlaybackPlugin.setPlaybackActive(false);
        stopSelfCleanly();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        MediaPlaybackPlugin.setPlaybackActive(false);
        releaseWakeLock();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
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

import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;

@CapacitorPlugin(name = "MediaPlayback")
public class MediaPlaybackPlugin extends Plugin {
    private static volatile WeakReference<MediaPlaybackPlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean playbackActive = false;

    public static boolean isPlaybackActive() {
        return playbackActive;
    }

    public static void setPlaybackActive(boolean active) {
        playbackActive = active;
    }

    public static void emitMediaAction(String action, Double seekTime) {
        MediaPlaybackPlugin plugin = activeInstance.get();
        if (plugin == null) return;
        JSObject payload = new JSObject();
        payload.put("action", action);
        if (seekTime != null) {
            payload.put("seekTime", seekTime);
        }
        plugin.notifyListeners("mediaAction", payload);
    }

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    @Override
    protected void handleOnDestroy() {
        playbackActive = false;
        activeInstance = new WeakReference<>(null);
        super.handleOnDestroy();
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
        double duration = call.getDouble("duration", 0.0);
        double currentTime = call.getDouble("currentTime", 0.0);

        playbackActive = isPlaying;

        Intent intent = new Intent(ctx, MediaPlaybackForegroundService.class);
        intent.setAction(MediaPlaybackForegroundService.ACTION_UPDATE);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_TITLE, title);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_ARTIST, artist);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_ALBUM, album);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_COVER_URL, coverUrl);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_IS_PLAYING, isPlaying);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_DURATION, duration);
        intent.putExtra(MediaPlaybackForegroundService.EXTRA_CURRENT_TIME, currentTime);

        try {
            ContextCompat.startForegroundService(ctx, intent);
        } catch (RuntimeException err) {
            try {
                ctx.startService(intent);
            } catch (RuntimeException ignored) {
                // ignore background start restriction fallback
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        playbackActive = false;
        Context ctx = getContext();
        if (ctx != null) {
            try {
                ctx.stopService(new Intent(ctx, MediaPlaybackForegroundService.class));
            } catch (RuntimeException ignored) {
                // ignore stop errors
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("active", playbackActive);
        call.resolve(ret);
    }
}
`;

  fs.writeFileSync(path.join(appJavaDir, 'MediaPlaybackForegroundService.java'), mediaServiceJava, 'utf-8');
  fs.writeFileSync(path.join(appJavaDir, 'MediaPlaybackPlugin.java'), mediaPluginJava, 'utf-8');
  console.log('✅ [configure-android] Generated MediaPlaybackForegroundService.java & MediaPlaybackPlugin.java');

  if (!existingJavaCode.includes('OMNIGE_NATIVE_AUDIO_AND_MEDIA_V2')) {
    const patchedJava = `${packageDecl}

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    // OMNIGE_NATIVE_AUDIO_AND_MEDIA_V2
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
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

    @Override
    public void onPause() {
        super.onPause();
        if (MediaPlaybackPlugin.isPlaybackActive() && this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().onResume();
            this.bridge.getWebView().resumeTimers();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (MediaPlaybackPlugin.isPlaybackActive() && this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().onResume();
            this.bridge.getWebView().resumeTimers();
        }
    }
}
`;
    fs.writeFileSync(mainActivityJavaPath, patchedJava, 'utf-8');
    console.log('✅ [configure-android] Patched MainActivity.java with MediaPlaybackPlugin + background audio keepalive');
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


