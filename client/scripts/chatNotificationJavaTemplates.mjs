// client/scripts/chatNotificationJavaTemplates.mjs
// 生成 Capacitor Android 原生通知安全脱敏、快捷回复（Direct Reply / RemoteInput）、
// Android 11+ 气泡通知（Bubbles / ChatBubbleActivity）以及 FCM Data 消息接管所需的 Java 源码。

export function buildChatNotificationJavaFiles(packageDecl) {
  const safePackageDecl =
    typeof packageDecl === 'string' && packageDecl.trim()
      ? packageDecl.trim()
      : 'package com.omnige.app;';

  const chatNameSanitizerJava = `${safePackageDecl}

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 原生通知称呼与正文安全脱敏工具：
 * 严禁在系统通知、快捷回复气泡或 Shortcut 名称中暴露账号 username 或邮箱。
 */
public final class ChatNameSanitizer {
    private static final Pattern FULL_EMAIL = Pattern.compile("^[^\\\\s@]+@[^\\\\s@]+\\\\.[^\\\\s@]+$");
    private static final Pattern EMAIL_TOKEN = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\\\.[A-Za-z]{2,}");
    private static final Pattern BROKEN_COLON_PREFIX = Pattern.compile("^(?:null|undefined)\\\\s*[:：]\\\\s*(.*)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern BROKEN_SPACE_PREFIX = Pattern.compile("^(?:null|undefined)\\\\s+(.+)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern PAT_MARKER = Pattern.compile("\\\\s*(?:偷偷)?(?:拍了拍|戳了戳|摸了摸|蹭了蹭)\\\\s*");

    private ChatNameSanitizer() {}

    public static String cleanText(String raw, String fallback) {
        String safeFallback = fallback == null ? "" : fallback;
        if (raw == null) return safeFallback;
        String cleaned = raw.replace('\\r', ' ').replace('\\n', ' ').replace('\\0', ' ').trim();
        if (cleaned.isEmpty()) return safeFallback;
        String lower = cleaned.toLowerCase();
        if ("null".equals(lower) || "undefined".equals(lower)) {
            return safeFallback;
        }
        return cleaned;
    }

    public static boolean containsEmail(String value) {
        if (value == null || value.isEmpty()) return false;
        return FULL_EMAIL.matcher(value).matches() || EMAIL_TOKEN.matcher(value).find();
    }

    public static String redactEmails(String text) {
        if (text == null || text.isEmpty()) return "";
        Matcher m = EMAIL_TOKEN.matcher(text);
        if (!m.find()) return text;
        return m.replaceAll("[已隐藏]");
    }

    private static boolean matchesBlockedName(String candidateLower, List<String> blockedNames) {
        if (candidateLower == null || candidateLower.isEmpty() || blockedNames == null) return false;
        for (String blocked : blockedNames) {
            if (blocked == null) continue;
            String b = blocked.trim().toLowerCase();
            if (b.length() >= 2 && candidateLower.equals(b)) {
                return true;
            }
        }
        return false;
    }

    public static String sanitizeSenderName(String raw, String fallback, List<String> blockedNames) {
        String safeFallback = cleanText(fallback, "群成员");
        String cleaned = cleanText(raw, safeFallback);
        if (cleaned.equals(safeFallback)) return safeFallback;
        if (containsEmail(cleaned)) return safeFallback;
        if (matchesBlockedName(cleaned.toLowerCase(), blockedNames)) {
            return safeFallback;
        }
        return cleaned;
    }

    public static String sanitizeTitle(String raw, String fallback, List<String> blockedNames) {
        String safeFallback = cleanText(fallback, "万物阁新消息");
        String cleaned = cleanText(raw, safeFallback);
        if (containsEmail(cleaned)) {
            cleaned = redactEmails(cleaned);
        }
        if (matchesBlockedName(cleaned.toLowerCase(), blockedNames)) {
            return safeFallback;
        }
        // 处理 "username（私聊）" 形式
        if (cleaned.endsWith("（私聊）") || cleaned.endsWith("(私聊)")) {
            int idx = cleaned.length() - 4;
            String prefix = cleaned.substring(0, idx).trim();
            if (containsEmail(prefix) || matchesBlockedName(prefix.toLowerCase(), blockedNames)) {
                return "好友（私聊）";
            }
        }
        return cleaned.isEmpty() ? safeFallback : cleaned;
    }

    public static String sanitizeBody(String rawBody, String safeSender, boolean isPat, List<String> blockedNames) {
        String sender = cleanText(safeSender, "群成员");
        String body = cleanText(rawBody, isPat ? "拍了拍你" : "发来了一条新消息");

        Matcher colonMatcher = BROKEN_COLON_PREFIX.matcher(body);
        if (colonMatcher.matches()) {
            String rest = cleanText(colonMatcher.group(1), "发来了一条新消息");
            body = isPat && PAT_MARKER.matcher(rest).find() ? rest : sender + ": " + rest;
        } else {
            Matcher spaceMatcher = BROKEN_SPACE_PREFIX.matcher(body);
            if (spaceMatcher.matches()) {
                String rest = cleanText(spaceMatcher.group(1), "发来了一条新消息");
                body = sender + " " + rest;
            }
        }

        // 若正文开头直接拼接了本地记录的账号名/邮箱前缀（如 "pool she chan: 泉安 偷偷戳了戳..."），立即剥离
        int sepIdx = indexOfLeadingColon(body);
        if (sepIdx > 0 && sepIdx <= 48) {
            String prefix = body.substring(0, sepIdx).trim();
            String rest = body.substring(sepIdx + 1).trim();
            boolean isLeakedPrefix =
                containsEmail(prefix) || matchesBlockedName(prefix.toLowerCase(), blockedNames);
            if (isLeakedPrefix) {
                if (rest.isEmpty()) {
                    body = sender + ": 发来了一条新消息";
                } else if (isPat || PAT_MARKER.matcher(rest).find()) {
                    body = rest;
                } else {
                    body = sender + ": " + rest;
                }
            }
        }

        // 对正文中残留的完整邮箱做脱敏
        if (containsEmail(body)) {
            body = redactEmails(body);
        }

        return body;
    }

    private static int indexOfLeadingColon(String text) {
        if (text == null) return -1;
        int ascii = text.indexOf(':');
        int full = text.indexOf('：');
        if (ascii < 0) return full;
        if (full < 0) return ascii;
        return Math.min(ascii, full);
    }

    public static String sanitizeInternalRoute(String rawUrl, String fallback) {
        String safeFallback = (fallback != null && fallback.startsWith("/") && !fallback.startsWith("//"))
            ? fallback
            : "/chat";
        if (rawUrl == null) return safeFallback;
        if (rawUrl.indexOf('\\r') >= 0 || rawUrl.indexOf('\\n') >= 0 || rawUrl.indexOf('\\0') >= 0) {
            return safeFallback;
        }
        String trimmed = rawUrl.trim();
        if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\\\")) {
            return safeFallback;
        }
        return trimmed;
    }

    public static String buildMiniBubbleRoute(String type, String roomId, String peerPersonaId, String fallbackUrl) {
        String t = type == null ? "" : type.trim().toLowerCase();
        String r = roomId == null ? "" : roomId.trim();
        String p = peerPersonaId == null ? "" : peerPersonaId.trim();
        String base = "";
        if (("dm".equals(t) || "private".equals(t)) && !p.isEmpty()) {
            base = "/private-chat/" + encodePathSegment(p);
        } else if (("room".equals(t) || "chat".equals(t) || t.isEmpty()) && !r.isEmpty()) {
            base = "/chat/" + encodePathSegment(r);
        } else {
            String safe = sanitizeInternalRoute(fallbackUrl, "");
            if (safe.startsWith("/chat/") || safe.startsWith("/private-chat/")) {
                base = safe;
            }
        }
        if (base.isEmpty()) return null;

        int hashIdx = base.indexOf('#');
        String withoutHash = hashIdx >= 0 ? base.substring(0, hashIdx) : base;
        String hashPart = hashIdx >= 0 ? base.substring(hashIdx) : "";
        if (withoutHash.contains("mini=1")) {
            return base;
        }
        String sep = withoutHash.contains("?") ? "&" : "?";
        return withoutHash + sep + "mini=1" + hashPart;
    }

    public static String stripMiniQuery(String rawUrl) {
        String safe = sanitizeInternalRoute(rawUrl, "/chat");
        if (!safe.contains("mini=")) return safe;
        int hashIdx = safe.indexOf('#');
        String withoutHash = hashIdx >= 0 ? safe.substring(0, hashIdx) : safe;
        String hashPart = hashIdx >= 0 ? safe.substring(hashIdx) : "";
        int qIdx = withoutHash.indexOf('?');
        if (qIdx < 0) return safe;
        String path = withoutHash.substring(0, qIdx);
        String query = withoutHash.substring(qIdx + 1);
        String[] parts = query.split("&");
        StringBuilder next = new StringBuilder();
        for (String part : parts) {
            if (part.isEmpty() || part.startsWith("mini=")) continue;
            if (next.length() > 0) next.append('&');
            next.append(part);
        }
        return path + (next.length() > 0 ? "?" + next : "") + hashPart;
    }

    private static String encodePathSegment(String value) {
        try {
            return java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20");
        } catch (Exception ignored) {
            return value.replaceAll("[^A-Za-z0-9._-]", "");
        }
    }
}
`;

  const chatReplySessionStoreJava = `${safePackageDecl}

import android.content.Context;
import android.content.SharedPreferences;
import java.net.URI;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 仅供应用内 MODE_PRIVATE 使用的轻量回复会话缓存：
 * - 绝不硬编码任何服务端地址或密钥
 * - 仅允许 HTTPS（或本地调试）来源
 * - 登出或切换账号时立即清空
 * - 绝不向日志输出 token、anonKey 或账号名
 */
public final class ChatReplySessionStore {
    private static final String PREFS_NAME = "omnige_chat_reply_session";
    private static final String KEY_SUPABASE_URL = "supabase_url";
    private static final String KEY_SUPABASE_ANON_KEY = "supabase_anon_key";
    private static final String KEY_ACCESS_TOKEN = "access_token";
    private static final String KEY_REFRESH_TOKEN = "refresh_token";
    private static final String KEY_USER_ID = "user_id";
    private static final String KEY_ACTIVE_PERSONA_ID = "active_persona_id";
    private static final String KEY_ACTIVE_PERSONA_NAME = "active_persona_name";
    private static final String KEY_BLOCKED_NAMES_JSON = "blocked_names_json";
    private static final String KEY_ROOM_PERSONA_MAP_JSON = "room_persona_map_json";

    public static final class SessionSnapshot {
        public final String supabaseUrl;
        public final String supabaseAnonKey;
        public final String accessToken;
        public final String refreshToken;
        public final String userId;
        public final String activePersonaId;
        public final String activePersonaName;
        public final List<String> blockedNames;
        public final JSONObject roomPersonaMap;

        SessionSnapshot(
            String supabaseUrl,
            String supabaseAnonKey,
            String accessToken,
            String refreshToken,
            String userId,
            String activePersonaId,
            String activePersonaName,
            List<String> blockedNames,
            JSONObject roomPersonaMap
        ) {
            this.supabaseUrl = supabaseUrl;
            this.supabaseAnonKey = supabaseAnonKey;
            this.accessToken = accessToken;
            this.refreshToken = refreshToken;
            this.userId = userId;
            this.activePersonaId = activePersonaId;
            this.activePersonaName = activePersonaName;
            this.blockedNames = blockedNames;
            this.roomPersonaMap = roomPersonaMap;
        }

        public boolean isReadyForReply() {
            return isValidOrigin(supabaseUrl)
                && !supabaseAnonKey.isEmpty()
                && !accessToken.isEmpty()
                && !userId.isEmpty();
        }

        public String resolveRoomPersonaId(String roomId) {
            if (roomId != null && !roomId.isEmpty() && roomPersonaMap != null) {
                String mapped = roomPersonaMap.optString(roomId, "").trim();
                if (!mapped.isEmpty()) return mapped;
            }
            return activePersonaId;
        }
    }

    private ChatReplySessionStore() {}

    public static boolean isValidOrigin(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isEmpty()) return false;
            return "https".equalsIgnoreCase(scheme);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private static String normalizeOrigin(String rawUrl) {
        if (rawUrl == null) return "";
        String trimmed = rawUrl.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return isValidOrigin(trimmed) ? trimmed : "";
    }

    public static void save(
        Context ctx,
        String supabaseUrl,
        String supabaseAnonKey,
        String accessToken,
        String refreshToken,
        String userId,
        String activePersonaId,
        String activePersonaName,
        JSONArray blockedNames,
        JSONObject roomPersonaMap
    ) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();

        String cleanOrigin = normalizeOrigin(supabaseUrl);
        if (!cleanOrigin.isEmpty()) {
            editor.putString(KEY_SUPABASE_URL, cleanOrigin);
        }
        if (supabaseAnonKey != null && !supabaseAnonKey.trim().isEmpty()) {
            editor.putString(KEY_SUPABASE_ANON_KEY, supabaseAnonKey.trim());
        }
        if (accessToken != null && !accessToken.trim().isEmpty()) {
            editor.putString(KEY_ACCESS_TOKEN, accessToken.trim());
        }
        if (refreshToken != null && !refreshToken.trim().isEmpty()) {
            editor.putString(KEY_REFRESH_TOKEN, refreshToken.trim());
        }
        if (userId != null) {
            editor.putString(KEY_USER_ID, userId.trim());
        }
        if (activePersonaId != null) {
            editor.putString(KEY_ACTIVE_PERSONA_ID, activePersonaId.trim());
        }
        if (activePersonaName != null) {
            editor.putString(KEY_ACTIVE_PERSONA_NAME, activePersonaName.trim());
        }
        if (blockedNames != null) {
            JSONArray filtered = new JSONArray();
            for (int i = 0; i < blockedNames.length(); i++) {
                String val = blockedNames.optString(i, "").trim();
                if (val.length() >= 2 && filtered.length() < 16) {
                    filtered.put(val);
                }
            }
            editor.putString(KEY_BLOCKED_NAMES_JSON, filtered.toString());
        }
        if (roomPersonaMap != null) {
            JSONObject merged = new JSONObject();
            String existingRaw = prefs.getString(KEY_ROOM_PERSONA_MAP_JSON, "{}");
            try {
                JSONObject existing = new JSONObject(existingRaw);
                Iterator<String> existingKeys = existing.keys();
                while (existingKeys.hasNext()) {
                    String k = existingKeys.next();
                    String v = existing.optString(k, "").trim();
                    if (!v.isEmpty() && merged.length() < 80) {
                        merged.put(k, v);
                    }
                }
            } catch (Exception ignored) {
                // reset invalid JSON
            }
            Iterator<String> newKeys = roomPersonaMap.keys();
            while (newKeys.hasNext()) {
                String k = newKeys.next();
                String v = roomPersonaMap.optString(k, "").trim();
                if (!k.isEmpty() && !v.isEmpty()) {
                    try {
                        merged.put(k, v);
                    } catch (Exception ignored) {
                        // skip bad entry
                    }
                }
            }
            editor.putString(KEY_ROOM_PERSONA_MAP_JSON, merged.toString());
        }
        editor.apply();
    }

    public static void updateTokens(Context ctx, String accessToken, String refreshToken) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        if (accessToken != null && !accessToken.trim().isEmpty()) {
            editor.putString(KEY_ACCESS_TOKEN, accessToken.trim());
        }
        if (refreshToken != null && !refreshToken.trim().isEmpty()) {
            editor.putString(KEY_REFRESH_TOKEN, refreshToken.trim());
        }
        editor.apply();
    }

    public static void clear(Context ctx) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().clear().apply();
    }

    public static List<String> getBlockedNames(Context ctx) {
        List<String> list = new ArrayList<>();
        if (ctx == null) return list;
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_BLOCKED_NAMES_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                String item = arr.optString(i, "").trim();
                if (item.length() >= 2) {
                    list.add(item);
                }
            }
        } catch (Exception ignored) {
            // return empty list
        }
        return list;
    }

    public static SessionSnapshot load(Context ctx) {
        if (ctx == null) {
            return new SessionSnapshot("", "", "", "", "", "", "", new ArrayList<>(), new JSONObject());
        }
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject roomMap = new JSONObject();
        try {
            roomMap = new JSONObject(prefs.getString(KEY_ROOM_PERSONA_MAP_JSON, "{}"));
        } catch (Exception ignored) {
            roomMap = new JSONObject();
        }
        return new SessionSnapshot(
            prefs.getString(KEY_SUPABASE_URL, ""),
            prefs.getString(KEY_SUPABASE_ANON_KEY, ""),
            prefs.getString(KEY_ACCESS_TOKEN, ""),
            prefs.getString(KEY_REFRESH_TOKEN, ""),
            prefs.getString(KEY_USER_ID, ""),
            prefs.getString(KEY_ACTIVE_PERSONA_ID, ""),
            prefs.getString(KEY_ACTIVE_PERSONA_NAME, ""),
            getBlockedNames(ctx),
            roomMap
        );
    }
}
`;

  const chatNotificationHelperJava = `${safePackageDecl}

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import java.util.List;

/**
 * 统一聊天通知构建器（供 OmniGeMessagingService 与 MediaPlaybackPlugin 复用）：
 * - 全链路执行称呼脱敏（防 username / email 泄露）
 * - 支持通知栏快捷回复（RemoteInput -> DirectReplyReceiver）
 * - Android 11+ (API 30+) 自动附加 Dynamic Shortcut + MessagingStyle + BubbleMetadata
 * - Android 10 及以下安全降级为普通高优先级通知 + 快捷回复
 */
public final class ChatNotificationHelper {
    private static final String TAG = "OmniGeChatNotify";
    public static final String CHAT_CHANNEL_ID = "omnige_chat_channel_v2";
    public static final String ACTION_DIRECT_REPLY = "com.omnige.app.action.DIRECT_REPLY";
    public static final String KEY_TEXT_REPLY = "key_omnige_direct_reply";

    public static final String EXTRA_NOTIF_URL = "omnigeNotifUrl";
    public static final String EXTRA_NOTIF_OPEN_MAILBOX = "omnigeNotifOpenMailbox";
    public static final String EXTRA_BUBBLE_URL = "omnigeBubbleUrl";

    public static final String EXTRA_REPLY_TYPE = "replyType";
    public static final String EXTRA_REPLY_ROOM_ID = "replyRoomId";
    public static final String EXTRA_REPLY_PEER_PERSONA_ID = "replyPeerPersonaId";
    public static final String EXTRA_REPLY_MY_PERSONA_ID = "replyMyPersonaId";
    public static final String EXTRA_REPLY_NOTIF_ID = "replyNotifId";
    public static final String EXTRA_REPLY_TITLE = "replyTitle";
    public static final String EXTRA_REPLY_SENDER_NAME = "replySenderName";
    public static final String EXTRA_REPLY_BODY = "replyBody";
    public static final String EXTRA_REPLY_URL = "replyUrl";
    public static final String EXTRA_REPLY_TAG = "replyTag";

    public static final class ChatPayload {
        public int notifId;
        public String type = "";
        public String title = "万物阁新消息";
        public String body = "";
        public String senderName = "";
        public String roomId = "";
        public String senderPersonaId = "";
        public String targetPersonaId = "";
        public String url = "/chat";
        public String tag = "";
        public boolean openMailbox = false;
        public boolean isPat = false;
    }

    private ChatNotificationHelper() {}

    public static boolean canPostNotifications(Context ctx) {
        if (ctx == null) return false;
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
    }

    public static void ensureChatNotificationChannel(Context ctx) {
        if (ctx == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel existing = nm.getNotificationChannel(CHAT_CHANNEL_ID);
        if (existing != null) {
            if (existing.getImportance() < NotificationManager.IMPORTANCE_HIGH) {
                Log.w(TAG, "Existing channel " + CHAT_CHANNEL_ID + " has lower importance=" + existing.getImportance());
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    existing.setAllowBubbles(true);
                } catch (Exception ignored) {
                    // ignore OEM channel restriction
                }
            }
            return;
        }
        String name = resolveStringRes(ctx, "omnige_notif_channel_name", "万物阁聊天通知");
        String desc = resolveStringRes(ctx, "omnige_notif_channel_desc", "群聊、私聊快捷回复与气泡消息通知");
        NotificationChannel channel = new NotificationChannel(
            CHAT_CHANNEL_ID,
            name,
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(desc);
        channel.enableVibration(true);
        channel.enableLights(true);
        channel.setLightColor(Color.parseColor("#0EA5E9"));
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                channel.setAllowBubbles(true);
            } catch (Exception ignored) {
                // ignore on restricted firmware
            }
        }
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, attrs);
        nm.createNotificationChannel(channel);
        Log.i(TAG, "Created native chat channel: " + CHAT_CHANNEL_ID);
    }

    public static boolean isDirectReplyEligible(ChatPayload payload) {
        if (payload == null) return false;
        String t = payload.type == null ? "" : payload.type.trim().toLowerCase();
        boolean isRoom = ("room".equals(t) || "chat".equals(t)) && !payload.roomId.isEmpty();
        boolean isDm = ("dm".equals(t) || "private".equals(t)) && !payload.senderPersonaId.isEmpty();
        if (isRoom || isDm) return true;
        // 兼容只传了 url=/chat/:id 或 /private-chat/:id 的调用
        String safeUrl = ChatNameSanitizer.sanitizeInternalRoute(payload.url, "");
        return safeUrl.startsWith("/chat/") || safeUrl.startsWith("/private-chat/");
    }

    private static void inferIdentifiersFromUrl(ChatPayload payload) {
        if (payload == null) return;
        String safeUrl = ChatNameSanitizer.sanitizeInternalRoute(payload.url, "");
        if (payload.roomId.isEmpty() && safeUrl.startsWith("/chat/")) {
            String tail = safeUrl.substring("/chat/".length());
            int cut = findPathEnd(tail);
            String candidate = tail.substring(0, cut).trim();
            if (!candidate.isEmpty()) {
                payload.roomId = candidate;
                if (payload.type.isEmpty()) payload.type = "room";
            }
        } else if (payload.senderPersonaId.isEmpty() && safeUrl.startsWith("/private-chat/")) {
            String tail = safeUrl.substring("/private-chat/".length());
            int cut = findPathEnd(tail);
            String candidate = tail.substring(0, cut).trim();
            if (!candidate.isEmpty()) {
                payload.senderPersonaId = candidate;
                if (payload.type.isEmpty()) payload.type = "dm";
            }
        }
    }

    private static int findPathEnd(String value) {
        int q = value.indexOf('?');
        int s = value.indexOf('/');
        int h = value.indexOf('#');
        int end = value.length();
        if (q >= 0 && q < end) end = q;
        if (s >= 0 && s < end) end = s;
        if (h >= 0 && h < end) end = h;
        return end;
    }

    public static boolean postChatNotification(Context ctx, ChatPayload raw) {
        if (ctx == null || raw == null) return false;
        if (!canPostNotifications(ctx)) {
            Log.w(TAG, "postChatNotification skipped: permission missing or notifications disabled");
            return false;
        }
        ensureChatNotificationChannel(ctx);
        inferIdentifiersFromUrl(raw);

        List<String> blockedNames = ChatReplySessionStore.getBlockedNames(ctx);
        String safeType = raw.type == null ? "" : raw.type.trim().toLowerCase();
        boolean isDm = "dm".equals(safeType) || "private".equals(safeType);
        String defaultSender = isDm ? "好友" : "群成员";
        String safeSender = ChatNameSanitizer.sanitizeSenderName(raw.senderName, defaultSender, blockedNames);
        String safeTitle = ChatNameSanitizer.sanitizeTitle(raw.title, isDm ? "好友（私聊）" : "万物阁新消息", blockedNames);
        String safeBody = ChatNameSanitizer.sanitizeBody(raw.body, safeSender, raw.isPat, blockedNames);
        String safeUrl = ChatNameSanitizer.sanitizeInternalRoute(raw.url, "/chat");
        int notifId = raw.notifId > 0 ? raw.notifId : Math.max(1, (int) (System.currentTimeMillis() & 0x7fffffff));

        int iconResId = resolveSmallIconRes(ctx);
        int bubbleIconResId = resolveBubbleIconRes(ctx, iconResId);

        // 点击通知本体跳转 MainActivity（显式 Intent + FLAG_IMMUTABLE）
        Intent launchIntent = new Intent(ctx, MainActivity.class);
        launchIntent.setAction(Intent.ACTION_MAIN);
        launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchIntent.putExtra(EXTRA_NOTIF_URL, safeUrl);
        launchIntent.putExtra(EXTRA_NOTIF_OPEN_MAILBOX, raw.openMailbox);
        int immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            immutableFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(ctx, notifId, launchIntent, immutableFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHAT_CHANNEL_ID)
            .setSmallIcon(iconResId)
            .setColor(Color.parseColor("#0EA5E9"))
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        boolean canReply = isDirectReplyEligible(raw);
        if (canReply) {
            String normalizedType = isDm ? "dm" : "room";
            String shortcutKey = isDm
                ? "dm_" + sanitizeShortcutToken(raw.senderPersonaId)
                : "room_" + sanitizeShortcutToken(raw.roomId);

            // 1. 构建 MessagingStyle（API 24+ 均兼容，API 30+ 气泡强制要求）
            Person senderPerson = new Person.Builder()
                .setName(safeSender)
                .setKey(shortcutKey + "_sender")
                .build();
            Person selfPerson = new Person.Builder()
                .setName("我")
                .setKey("omnige_self")
                .build();

            NotificationCompat.MessagingStyle messagingStyle = new NotificationCompat.MessagingStyle(selfPerson)
                .setConversationTitle(isDm ? null : safeTitle)
                .setGroupConversation(!isDm)
                .addMessage(safeBody, System.currentTimeMillis(), senderPerson);
            builder.setStyle(messagingStyle);

            // 2. 附加通知栏快捷回复 Action (RemoteInput -> DirectReplyReceiver)
            NotificationCompat.Action replyAction = buildDirectReplyAction(
                ctx,
                notifId,
                normalizedType,
                raw.roomId,
                raw.senderPersonaId,
                raw.targetPersonaId,
                safeTitle,
                safeSender,
                safeBody,
                safeUrl,
                raw.tag
            );
            builder.addAction(replyAction);

            // 3. Android 11+ (API 30+) 启用 Bubbles 气泡与 Long-Lived Dynamic Shortcut
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                attachBubbleMetadataIfPossible(
                    ctx,
                    builder,
                    notifId,
                    shortcutKey,
                    normalizedType,
                    raw.roomId,
                    raw.senderPersonaId,
                    safeTitle,
                    senderPerson,
                    bubbleIconResId,
                    safeUrl
                );
            }
        } else {
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody));
        }

        try {
            NotificationManagerCompat.from(ctx).notify(notifId, builder.build());
            Log.i(TAG, "Chat notification posted id=" + notifId + " reply=" + canReply + " bubbleApi=" + (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R));
            return true;
        } catch (SecurityException secErr) {
            Log.e(TAG, "postChatNotification SecurityException: " + secErr.getMessage());
            return false;
        }
    }

    private static NotificationCompat.Action buildDirectReplyAction(
        Context ctx,
        int notifId,
        String normalizedType,
        String roomId,
        String peerPersonaId,
        String myPersonaId,
        String safeTitle,
        String safeSender,
        String safeBody,
        String safeUrl,
        String tag
    ) {
        String replyLabel = resolveStringRes(ctx, "omnige_notif_reply_action", "回复");
        String replyHint = resolveStringRes(ctx, "omnige_notif_reply_hint", "输入回复内容…");
        RemoteInput remoteInput = new RemoteInput.Builder(KEY_TEXT_REPLY)
            .setLabel(replyHint)
            .build();

        Intent replyIntent = new Intent(ctx, DirectReplyReceiver.class);
        replyIntent.setAction(ACTION_DIRECT_REPLY);
        replyIntent.putExtra(EXTRA_REPLY_TYPE, normalizedType);
        replyIntent.putExtra(EXTRA_REPLY_ROOM_ID, roomId == null ? "" : roomId);
        replyIntent.putExtra(EXTRA_REPLY_PEER_PERSONA_ID, peerPersonaId == null ? "" : peerPersonaId);
        replyIntent.putExtra(EXTRA_REPLY_MY_PERSONA_ID, myPersonaId == null ? "" : myPersonaId);
        replyIntent.putExtra(EXTRA_REPLY_NOTIF_ID, notifId);
        replyIntent.putExtra(EXTRA_REPLY_TITLE, safeTitle);
        replyIntent.putExtra(EXTRA_REPLY_SENDER_NAME, safeSender);
        replyIntent.putExtra(EXTRA_REPLY_BODY, safeBody);
        replyIntent.putExtra(EXTRA_REPLY_URL, safeUrl);
        replyIntent.putExtra(EXTRA_REPLY_TAG, tag == null ? "" : tag);

        // Android 12+ 规定 RemoteInput 必须使用 FLAG_MUTABLE（且始终搭配显式组件 Intent）
        int replyFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) {
            replyFlags |= PendingIntent.FLAG_MUTABLE;
        }
        PendingIntent replyPendingIntent = PendingIntent.getBroadcast(
            ctx,
            notifId + 10000,
            replyIntent,
            replyFlags
        );

        return new NotificationCompat.Action.Builder(
            resolveSmallIconRes(ctx),
            replyLabel,
            replyPendingIntent
        )
            .addRemoteInput(remoteInput)
            .setAllowGeneratedReplies(true)
            .build();
    }

    private static void attachBubbleMetadataIfPossible(
        Context ctx,
        NotificationCompat.Builder builder,
        int notifId,
        String shortcutId,
        String normalizedType,
        String roomId,
        String peerPersonaId,
        String safeTitle,
        Person senderPerson,
        int bubbleIconResId,
        String safeUrl
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        String bubbleRoute = ChatNameSanitizer.buildMiniBubbleRoute(normalizedType, roomId, peerPersonaId, safeUrl);
        if (bubbleRoute == null || bubbleRoute.isEmpty()) return;

        try {
            IconCompat bubbleIcon = IconCompat.createWithResource(ctx, bubbleIconResId);

            Intent shortcutIntent = new Intent(ctx, ChatBubbleActivity.class);
            shortcutIntent.setAction(Intent.ACTION_VIEW);
            shortcutIntent.putExtra(EXTRA_BUBBLE_URL, bubbleRoute);

            ShortcutInfoCompat shortcut = new ShortcutInfoCompat.Builder(ctx, shortcutId)
                .setShortLabel(truncateLabel(safeTitle, 24))
                .setLongLabel(truncateLabel(safeTitle, 48))
                .setLongLived(true)
                .setIcon(bubbleIcon)
                .setPerson(senderPerson)
                .setIntent(shortcutIntent)
                .build();
            ShortcutManagerCompat.pushDynamicShortcut(ctx, shortcut);

            Intent bubbleIntent = new Intent(ctx, ChatBubbleActivity.class);
            bubbleIntent.setAction(Intent.ACTION_VIEW);
            bubbleIntent.putExtra(EXTRA_BUBBLE_URL, bubbleRoute);
            // Android 12+ 气泡 PendingIntent 需要 FLAG_MUTABLE（搭配显式组件 Intent）
            int bubbleFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) {
                bubbleFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent bubblePendingIntent = PendingIntent.getActivity(
                ctx,
                notifId + 20000,
                bubbleIntent,
                bubbleFlags
            );

            NotificationCompat.BubbleMetadata bubbleMeta =
                new NotificationCompat.BubbleMetadata.Builder(bubblePendingIntent, bubbleIcon)
                    .setDesiredHeight(600)
                    .setAutoExpandBubble(false)
                    .setSuppressNotification(false)
                    .build();

            builder.setShortcutId(shortcutId);
            builder.setBubbleMetadata(bubbleMeta);
        } catch (Exception err) {
            Log.w(TAG, "attachBubbleMetadataIfPossible skipped: " + err.getMessage());
        }
    }

    public static void postReplySending(
        Context ctx,
        int notifId,
        String safeTitle,
        String safeSender,
        String originalBody,
        String replyText,
        String safeUrl
    ) {
        if (ctx == null || !canPostNotifications(ctx)) return;
        String sendingLabel = resolveStringRes(ctx, "omnige_notif_reply_sending", "正在发送回复…");
        NotificationCompat.Builder builder = baseUpdateBuilder(ctx, notifId, safeTitle, sendingLabel + " " + replyText, safeUrl)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(0, 0, true);
        try {
            NotificationManagerCompat.from(ctx).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // ignore
        }
    }

    public static void postReplySuccess(
        Context ctx,
        int notifId,
        String normalizedType,
        String safeTitle,
        String safeSender,
        String originalBody,
        String replyText,
        String safeUrl
    ) {
        if (ctx == null || !canPostNotifications(ctx)) return;
        boolean isDm = "dm".equals(normalizedType);
        String sentLabel = resolveStringRes(ctx, "omnige_notif_reply_sent", "已回复");
        Person senderPerson = new Person.Builder().setName(safeSender).setKey("sender_" + notifId).build();
        Person selfPerson = new Person.Builder().setName("我").setKey("omnige_self").build();
        NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(selfPerson)
            .setConversationTitle(isDm ? null : safeTitle)
            .setGroupConversation(!isDm)
            .addMessage(originalBody, System.currentTimeMillis() - 1000L, senderPerson)
            .addMessage(replyText, System.currentTimeMillis(), selfPerson);

        NotificationCompat.Builder builder = baseUpdateBuilder(ctx, notifId, safeTitle, sentLabel + ": " + replyText, safeUrl)
            .setStyle(style)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(2500L);
        try {
            NotificationManagerCompat.from(ctx).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // ignore
        }
    }

    public static void postReplyFailure(
        Context ctx,
        int notifId,
        String normalizedType,
        String roomId,
        String peerPersonaId,
        String myPersonaId,
        String safeTitle,
        String safeSender,
        String originalBody,
        String errorMessage,
        String safeUrl,
        String tag
    ) {
        if (ctx == null || !canPostNotifications(ctx)) return;
        String safeError = ChatNameSanitizer.cleanText(
            errorMessage,
            resolveStringRes(ctx, "omnige_notif_reply_failed_network", "发送失败，请检查网络后重试")
        );
        NotificationCompat.Builder builder = baseUpdateBuilder(ctx, notifId, safeTitle, safeError, safeUrl)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(safeError))
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .addAction(
                buildDirectReplyAction(
                    ctx,
                    notifId,
                    normalizedType,
                    roomId,
                    peerPersonaId,
                    myPersonaId,
                    safeTitle,
                    safeSender,
                    originalBody,
                    safeUrl,
                    tag
                )
            );
        try {
            NotificationManagerCompat.from(ctx).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // ignore
        }
    }

    public static void cancelNotification(Context ctx, int notifId) {
        if (ctx == null || notifId <= 0) return;
        try {
            NotificationManagerCompat.from(ctx).cancel(notifId);
        } catch (Exception ignored) {
            // ignore
        }
    }

    private static NotificationCompat.Builder baseUpdateBuilder(
        Context ctx,
        int notifId,
        String safeTitle,
        String contentText,
        String safeUrl
    ) {
        Intent launchIntent = new Intent(ctx, MainActivity.class);
        launchIntent.setAction(Intent.ACTION_MAIN);
        launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchIntent.putExtra(EXTRA_NOTIF_URL, ChatNameSanitizer.sanitizeInternalRoute(safeUrl, "/chat"));
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(ctx, notifId, launchIntent, flags);
        return new NotificationCompat.Builder(ctx, CHAT_CHANNEL_ID)
            .setSmallIcon(resolveSmallIconRes(ctx))
            .setColor(Color.parseColor("#0EA5E9"))
            .setContentTitle(safeTitle)
            .setContentText(contentText)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent);
    }

    private static String truncateLabel(String value, int maxLen) {
        String cleaned = ChatNameSanitizer.cleanText(value, "聊天");
        return cleaned.length() > maxLen ? cleaned.substring(0, maxLen) : cleaned;
    }

    private static String sanitizeShortcutToken(String raw) {
        if (raw == null) return "default";
        String cleaned = raw.replaceAll("[^A-Za-z0-9_-]", "");
        if (cleaned.isEmpty()) return "default";
        return cleaned.length() > 48 ? cleaned.substring(0, 48) : cleaned;
    }

    private static String resolveStringRes(Context ctx, String name, String fallback) {
        try {
            int resId = ctx.getResources().getIdentifier(name, "string", ctx.getPackageName());
            if (resId != 0) {
                return ctx.getString(resId);
            }
        } catch (Exception ignored) {
            // fallback
        }
        return fallback;
    }

    public static int resolveSmallIconRes(Context ctx) {
        int id = ctx.getResources().getIdentifier("ic_stat_notify_white", "drawable", ctx.getPackageName());
        if (id == 0) {
            id = ctx.getResources().getIdentifier("ic_stat_omnige", "drawable", ctx.getPackageName());
        }
        return id != 0 ? id : android.R.drawable.ic_dialog_info;
    }

    private static int resolveBubbleIconRes(Context ctx, int fallback) {
        int id = ctx.getResources().getIdentifier("ic_launcher", "mipmap", ctx.getPackageName());
        return id != 0 ? id : fallback;
    }
}
`;

  const directReplyReceiverJava = `${safePackageDecl}

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import androidx.core.app.RemoteInput;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 接收 Android 通知栏 RemoteInput 快捷回复，直接复用 Supabase REST/RPC 完成发送与已读同步。
 * - exported="false"，仅接收本应用显式 PendingIntent
 * - 遇到 401 自动用 refresh_token 刷新一次 JWT 并重试
 * - 全程不打印 token、密钥或账号用户名
 */
public class DirectReplyReceiver extends BroadcastReceiver {
    private static final String TAG = "OmniGeDirectReply";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    private static final class HttpResult {
        final int code;
        final String body;
        HttpResult(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }

    @Override
    public void onReceive(final Context context, final Intent intent) {
        if (context == null || intent == null) return;
        if (!ChatNotificationHelper.ACTION_DIRECT_REPLY.equals(intent.getAction())) return;

        Bundle remoteResults = RemoteInput.getResultsFromIntent(intent);
        if (remoteResults == null) return;
        CharSequence rawReply = remoteResults.getCharSequence(ChatNotificationHelper.KEY_TEXT_REPLY);
        final String replyText = rawReply == null ? "" : rawReply.toString().trim();
        if (replyText.isEmpty()) return;

        final int notifId = intent.getIntExtra(ChatNotificationHelper.EXTRA_REPLY_NOTIF_ID, 1);
        final String normalizedType = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_TYPE, "room");
        final String roomId = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_ROOM_ID, "");
        final String peerPersonaId = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_PEER_PERSONA_ID, "");
        final String myPersonaIdExtra = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_MY_PERSONA_ID, "");
        final String safeTitle = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_TITLE, "万物阁聊天");
        final String safeSender = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_SENDER_NAME, "群成员");
        final String originalBody = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_BODY, "");
        final String safeUrl = ChatNameSanitizer.sanitizeInternalRoute(
            safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_URL, "/chat"),
            "/chat"
        );
        final String tag = safeExtra(intent, ChatNotificationHelper.EXTRA_REPLY_TAG, "");

        final Context appCtx = context.getApplicationContext();
        final PendingResult pendingResult = goAsync();

        ChatNotificationHelper.postReplySending(appCtx, notifId, safeTitle, safeSender, originalBody, replyText, safeUrl);

        EXECUTOR.execute(() -> {
            try {
                handleReplySend(
                    appCtx,
                    notifId,
                    normalizedType,
                    roomId,
                    peerPersonaId,
                    myPersonaIdExtra,
                    safeTitle,
                    safeSender,
                    originalBody,
                    replyText,
                    safeUrl,
                    tag
                );
            } catch (Exception err) {
                Log.w(TAG, "Direct reply execution error: " + err.getClass().getSimpleName());
                ChatNotificationHelper.postReplyFailure(
                    appCtx,
                    notifId,
                    normalizedType,
                    roomId,
                    peerPersonaId,
                    myPersonaIdExtra,
                    safeTitle,
                    safeSender,
                    originalBody,
                    "发送失败，请检查网络后重试",
                    safeUrl,
                    tag
                );
                MediaPlaybackPlugin.emitNativeDirectReplyEvent(roomId, peerPersonaId, normalizedType, false, "");
            } finally {
                pendingResult.finish();
            }
        });
    }

    private void handleReplySend(
        Context appCtx,
        int notifId,
        String normalizedType,
        String roomId,
        String peerPersonaId,
        String myPersonaIdExtra,
        String safeTitle,
        String safeSender,
        String originalBody,
        String replyText,
        String safeUrl,
        String tag
    ) throws Exception {
        ChatReplySessionStore.SessionSnapshot session = ChatReplySessionStore.load(appCtx);
        if (!session.isReadyForReply()) {
            ChatNotificationHelper.postReplyFailure(
                appCtx,
                notifId,
                normalizedType,
                roomId,
                peerPersonaId,
                myPersonaIdExtra,
                safeTitle,
                safeSender,
                originalBody,
                "登录状态已过期，请打开应用后重试",
                safeUrl,
                tag
            );
            return;
        }

        boolean isDm = "dm".equals(normalizedType) || "private".equals(normalizedType);
        String accessToken = session.accessToken;

        HttpResult res = executeSendRequest(session, accessToken, isDm, roomId, peerPersonaId, myPersonaIdExtra, replyText);
        if (res.code == 401 && !session.refreshToken.isEmpty()) {
            String refreshed = tryRefreshAccessToken(appCtx, session);
            if (refreshed != null && !refreshed.isEmpty()) {
                accessToken = refreshed;
                res = executeSendRequest(session, accessToken, isDm, roomId, peerPersonaId, myPersonaIdExtra, replyText);
            }
        }

        if (res.code >= 200 && res.code < 300) {
            String messageId = extractCreatedMessageId(res.body);
            markConversationReadBestEffort(session, accessToken, isDm, roomId, peerPersonaId, myPersonaIdExtra);
            ChatNotificationHelper.postReplySuccess(
                appCtx,
                notifId,
                isDm ? "dm" : "room",
                safeTitle,
                safeSender,
                originalBody,
                replyText,
                safeUrl
            );
            MediaPlaybackPlugin.emitNativeDirectReplyEvent(roomId, peerPersonaId, isDm ? "dm" : "room", true, messageId);
            Log.i(TAG, "Direct reply sent type=" + (isDm ? "dm" : "room") + " status=" + res.code);
        } else if (res.code == 401 || res.code == 403) {
            ChatNotificationHelper.postReplyFailure(
                appCtx,
                notifId,
                isDm ? "dm" : "room",
                roomId,
                peerPersonaId,
                myPersonaIdExtra,
                safeTitle,
                safeSender,
                originalBody,
                "登录状态已过期，请打开应用后重试",
                safeUrl,
                tag
            );
            MediaPlaybackPlugin.emitNativeDirectReplyEvent(roomId, peerPersonaId, isDm ? "dm" : "room", false, "");
        } else if (res.code == -2) {
            ChatNotificationHelper.postReplyFailure(
                appCtx,
                notifId,
                isDm ? "dm" : "room",
                roomId,
                peerPersonaId,
                myPersonaIdExtra,
                safeTitle,
                safeSender,
                originalBody,
                "尚未选择该会话的发言角色，请点开聊天室发送",
                safeUrl,
                tag
            );
            MediaPlaybackPlugin.emitNativeDirectReplyEvent(roomId, peerPersonaId, isDm ? "dm" : "room", false, "");
        } else {
            Log.w(TAG, "Direct reply failed status=" + res.code);
            ChatNotificationHelper.postReplyFailure(
                appCtx,
                notifId,
                isDm ? "dm" : "room",
                roomId,
                peerPersonaId,
                myPersonaIdExtra,
                safeTitle,
                safeSender,
                originalBody,
                "发送失败，请打开应用查看详情",
                safeUrl,
                tag
            );
            MediaPlaybackPlugin.emitNativeDirectReplyEvent(roomId, peerPersonaId, isDm ? "dm" : "room", false, "");
        }
    }

    private HttpResult executeSendRequest(
        ChatReplySessionStore.SessionSnapshot session,
        String accessToken,
        boolean isDm,
        String roomId,
        String peerPersonaId,
        String myPersonaIdExtra,
        String replyText
    ) throws Exception {
        if (isDm) {
            String myPersonaId = !myPersonaIdExtra.isEmpty() ? myPersonaIdExtra : session.activePersonaId;
            if (myPersonaId.isEmpty() || peerPersonaId.isEmpty()) {
                return new HttpResult(-2, "");
            }
            JSONObject payload = new JSONObject();
            payload.put("p_sender_persona_id", myPersonaId);
            payload.put("p_receiver_persona_id", peerPersonaId);
            payload.put("p_content", replyText);
            payload.put("p_speak_mode", "character");
            payload.put("p_is_action", false);
            payload.put("p_is_emoji", false);
            payload.put("p_emoji_url", JSONObject.NULL);
            payload.put("p_is_audio", false);
            payload.put("p_audio_url", JSONObject.NULL);
            payload.put("p_audio_duration", JSONObject.NULL);
            payload.put("p_reply_to", JSONObject.NULL);
            payload.put("p_metadata", new JSONObject());
            return sendJsonRequest(
                "POST",
                session.supabaseUrl + "/rest/v1/rpc/rpc_send_private_message",
                session.supabaseAnonKey,
                accessToken,
                payload.toString(),
                null
            );
        }

        if (roomId.isEmpty()) {
            return new HttpResult(-2, "");
        }
        String personaId = session.resolveRoomPersonaId(roomId);
        JSONObject payload = new JSONObject();
        payload.put("room_id", roomId);
        payload.put("user_id", session.userId);
        payload.put("sender_user_id", session.userId);
        if (!personaId.isEmpty()) {
            payload.put("persona_id", personaId);
            payload.put("speak_mode", "character");
        } else {
            payload.put("persona_id", JSONObject.NULL);
            payload.put("speak_mode", "self");
        }
        payload.put("content", replyText);
        payload.put("is_action", false);
        payload.put("is_audio", false);
        payload.put("is_pat", false);
        payload.put("is_emoji", false);
        payload.put("type", "text");
        payload.put("moderation_status", "safe");
        JSONObject meta = new JSONObject();
        meta.put("speakerMode", !personaId.isEmpty() ? "character" : "self");
        meta.put("via", "android_direct_reply");
        if (!session.activePersonaName.isEmpty() && !ChatNameSanitizer.containsEmail(session.activePersonaName)) {
            meta.put("personaDisplayName", session.activePersonaName);
        }
        payload.put("metadata", meta);
        return sendJsonRequest(
            "POST",
            session.supabaseUrl + "/rest/v1/messages",
            session.supabaseAnonKey,
            accessToken,
            payload.toString(),
            "return=representation"
        );
    }

    private void markConversationReadBestEffort(
        ChatReplySessionStore.SessionSnapshot session,
        String accessToken,
        boolean isDm,
        String roomId,
        String peerPersonaId,
        String myPersonaIdExtra
    ) {
        try {
            if (isDm) {
                String myPersonaId = !myPersonaIdExtra.isEmpty() ? myPersonaIdExtra : session.activePersonaId;
                if (myPersonaId.isEmpty() || peerPersonaId.isEmpty()) return;
                String a = myPersonaId.toLowerCase(Locale.ROOT);
                String b = peerPersonaId.toLowerCase(Locale.ROOT);
                String dmKey = a.compareTo(b) <= 0 ? ("dm:" + a + ":" + b) : ("dm:" + b + ":" + a);
                JSONObject body = new JSONObject();
                body.put("p_dm_key", dmKey);
                sendJsonRequest(
                    "POST",
                    session.supabaseUrl + "/rest/v1/rpc/rpc_mark_dm_read",
                    session.supabaseAnonKey,
                    accessToken,
                    body.toString(),
                    null
                );
            } else if (!roomId.isEmpty()) {
                String encodedRoom = URLEncoder.encode(roomId, "UTF-8");
                String encodedUser = URLEncoder.encode(session.userId, "UTF-8");
                JSONObject body = new JSONObject();
                body.put("last_read_at", nowIsoUtc());
                sendJsonRequest(
                    "PATCH",
                    session.supabaseUrl + "/rest/v1/room_members?room_id=eq." + encodedRoom + "&user_id=eq." + encodedUser,
                    session.supabaseAnonKey,
                    accessToken,
                    body.toString(),
                    "return=minimal"
                );
            }
        } catch (Exception ignored) {
            // best effort only
        }
    }

    private String tryRefreshAccessToken(Context appCtx, ChatReplySessionStore.SessionSnapshot session) {
        try {
            JSONObject body = new JSONObject();
            body.put("refresh_token", session.refreshToken);
            HttpResult refreshRes = sendJsonRequest(
                "POST",
                session.supabaseUrl + "/auth/v1/token?grant_type=refresh_token",
                session.supabaseAnonKey,
                "",
                body.toString(),
                null
            );
            if (refreshRes.code >= 200 && refreshRes.code < 300) {
                JSONObject json = new JSONObject(refreshRes.body);
                String nextAccess = json.optString("access_token", "").trim();
                String nextRefresh = json.optString("refresh_token", "").trim();
                if (!nextAccess.isEmpty()) {
                    ChatReplySessionStore.updateTokens(appCtx, nextAccess, nextRefresh);
                    return nextAccess;
                }
            }
        } catch (Exception ignored) {
            // ignore refresh failure
        }
        return null;
    }

    private HttpResult sendJsonRequest(
        String method,
        String urlStr,
        String anonKey,
        String bearerToken,
        String jsonBody,
        String preferHeader
    ) throws Exception {
        if (!ChatReplySessionStore.isValidOrigin(urlStr)) {
            return new HttpResult(-1, "");
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (bearerToken != null && !bearerToken.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
            }
            if (preferHeader != null && !preferHeader.isEmpty()) {
                conn.setRequestProperty("Prefer", preferHeader);
            }
            conn.setDoOutput(true);
            byte[] bytes = jsonBody.getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
                os.flush();
            }
            int code = conn.getResponseCode();
            InputStream stream = code >= 200 && code < 400 ? conn.getInputStream() : conn.getErrorStream();
            String body = readStream(stream);
            return new HttpResult(code, body);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private String readStream(InputStream stream) {
        if (stream == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        } catch (Exception ignored) {
            // return partial/empty
        }
        return sb.toString();
    }

    private String extractCreatedMessageId(String responseBody) {
        if (responseBody == null || responseBody.trim().isEmpty()) return "";
        try {
            String trimmed = responseBody.trim();
            if (trimmed.startsWith("[")) {
                JSONArray arr = new JSONArray(trimmed);
                if (arr.length() > 0) {
                    return arr.getJSONObject(0).optString("id", "");
                }
            } else if (trimmed.startsWith("{")) {
                JSONObject obj = new JSONObject(trimmed);
                return obj.optString("id", "");
            }
        } catch (Exception ignored) {
            // ignore
        }
        return "";
    }

    private String nowIsoUtc() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    private String safeExtra(Intent intent, String key, String fallback) {
        String val = intent.getStringExtra(key);
        return val == null ? fallback : val.trim();
    }
}
`;

  const omniGeMessagingServiceJava = `${safePackageDecl}

import android.util.Log;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.lang.reflect.Method;
import java.util.Locale;
import java.util.Map;

/**
 * 自定义 FCM 消息接收服务：
 * - 对于 data-only 聊天/私聊消息：应用在后台时走 ChatNotificationHelper 弹出带快捷回复、
 *   Android 11+ 气泡与原生称呼脱敏的系统通知；应用在前台时转发给 Capacitor PushNotifications 插件静默处理。
 * - 对于携带 notification 块的兼容消息与 onNewToken 事件：通过反射转发给 Capacitor PushNotificationsPlugin，
 *   保持旧版推送链路 100% 兼容。
 */
public class OmniGeMessagingService extends FirebaseMessagingService {
    private static final String TAG = "OmniGeFcmService";
    private static final String CAP_PUSH_PLUGIN_CLASS = "com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        forwardOnNewTokenToCapacitor(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        if (remoteMessage == null) return;
        Map<String, String> data = remoteMessage.getData();
        boolean hasNotificationBlock = remoteMessage.getNotification() != null;

        // 1. 前台状态：不重复弹系统横幅，转发给 JS 层执行实时刷新与未读角标更新
        if (MainActivity.isForegroundVisible()) {
            forwardRemoteMessageToCapacitor(remoteMessage);
            return;
        }

        // 2. 后台 data-only 聊天/私聊推送：直接由原生 ChatNotificationHelper 渲染快捷回复 + 气泡 + 脱敏通知
        if (!hasNotificationBlock && data != null && !data.isEmpty()) {
            String msgType = safeGet(data, "type", "").toLowerCase(Locale.ROOT);
            if ("chat".equals(msgType) || "room".equals(msgType) || "dm".equals(msgType) || "private".equals(msgType)) {
                ChatNotificationHelper.ChatPayload payload = new ChatNotificationHelper.ChatPayload();
                payload.type = msgType;
                payload.roomId = safeGet(data, "roomId", safeGet(data, "room_id", ""));
                payload.senderPersonaId = safeGet(data, "senderPersonaId", safeGet(data, "sender_persona_id", ""));
                payload.targetPersonaId = safeGet(data, "targetPersonaId", safeGet(data, "target_persona_id", ""));
                payload.senderName = safeGet(data, "senderName", "");
                payload.title = safeGet(
                    data,
                    "title",
                    ("dm".equals(msgType) || "private".equals(msgType)) ? "好友（私聊）" : "万物阁群聊"
                );
                payload.body = safeGet(data, "body", "发来了一条新消息");
                payload.url = safeGet(data, "url", "/chat");
                payload.tag = safeGet(data, "tag", "");
                payload.openMailbox = "1".equals(safeGet(data, "openMailbox", "0"))
                    || "true".equalsIgnoreCase(safeGet(data, "openMailbox", "false"));
                payload.isPat = "1".equals(safeGet(data, "isPat", "0"))
                    || "true".equalsIgnoreCase(safeGet(data, "isPat", "false"));

                String idSeed = safeGet(data, "messageId", payload.tag + ":" + System.currentTimeMillis());
                payload.notifId = computePositiveId(idSeed);

                boolean shown = ChatNotificationHelper.postChatNotification(getApplicationContext(), payload);
                if (shown) {
                    return;
                }
            }
        }

        // 3. 非聊天 data 消息或旧版 notification payload：安全回退给 Capacitor PushNotificationsPlugin
        forwardRemoteMessageToCapacitor(remoteMessage);
    }

    private void forwardOnNewTokenToCapacitor(String token) {
        if (token == null || token.isEmpty()) return;
        try {
            Class<?> pluginClass = Class.forName(CAP_PUSH_PLUGIN_CLASS);
            Method onNewToken = pluginClass.getMethod("onNewToken", String.class);
            onNewToken.invoke(null, token);
        } catch (Exception err) {
            Log.d(TAG, "Capacitor PushNotificationsPlugin.onNewToken forward skipped: " + err.getClass().getSimpleName());
        }
    }

    private void forwardRemoteMessageToCapacitor(RemoteMessage remoteMessage) {
        try {
            Class<?> pluginClass = Class.forName(CAP_PUSH_PLUGIN_CLASS);
            Method sendRemoteMessage = pluginClass.getMethod("sendRemoteMessage", RemoteMessage.class);
            sendRemoteMessage.invoke(null, remoteMessage);
        } catch (Exception err) {
            Log.d(TAG, "Capacitor PushNotificationsPlugin.sendRemoteMessage forward skipped: " + err.getClass().getSimpleName());
        }
    }

    private static String safeGet(Map<String, String> map, String key, String fallback) {
        String val = map.get(key);
        return val == null ? fallback : val.trim();
    }

    private static int computePositiveId(String seed) {
        int hash = 0x811c9dc5;
        String src = seed == null ? String.valueOf(System.currentTimeMillis()) : seed;
        for (int i = 0; i < src.length(); i++) {
            hash ^= src.charAt(i);
            hash *= 0x01000193;
        }
        int positive = hash & 0x7fffffff;
        return positive > 0 ? positive : 1;
    }
}
`;

  const chatBubbleActivityJava = `${safePackageDecl}

import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * Android 11+ Bubbles 专用轻量嵌入聊天 Activity：
 * - 复用同源 Capacitor WebView（自动共享登录会话与 Realtime 连接）
 * - 仅允许加载经校验的 /chat/:id?mini=1 或 /private-chat/:id?mini=1 内部精简聊天路由
 * - 点击页面内“完整聊天”时唤起 MainActivity 并移除 mini=1
 */
public class ChatBubbleActivity extends BridgeActivity {
    private static final String TAG = "OmniGeChatBubble";
    private String currentMiniRoute = "/chat?mini=1";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
        applyBubbleRouteFromIntent(getIntent());
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyBubbleRouteFromIntent(intent);
    }

    private void applyBubbleRouteFromIntent(Intent intent) {
        String requested = intent != null ? intent.getStringExtra(ChatNotificationHelper.EXTRA_BUBBLE_URL) : null;
        String safeMini = ChatNameSanitizer.buildMiniBubbleRoute("", "", "", requested);
        if (safeMini == null || safeMini.isEmpty()) {
            safeMini = "/chat?mini=1";
        }
        currentMiniRoute = safeMini;

        if (this.bridge == null) return;
        final WebView webView = this.bridge.getWebView();
        if (webView == null) return;

        final String localBase = resolveSafeLocalBaseUrl();
        final String targetUrl = localBase + safeMini;
        webView.post(() -> {
            try {
                webView.loadUrl(targetUrl);
                Log.i(TAG, "ChatBubbleActivity loaded mini route: " + currentMiniRoute);
            } catch (Exception err) {
                Log.w(TAG, "ChatBubbleActivity loadUrl failed: " + err.getMessage());
            }
        });
    }

    private String resolveSafeLocalBaseUrl() {
        try {
            if (this.bridge != null) {
                String local = this.bridge.getLocalUrl();
                if (local != null && !local.trim().isEmpty()) {
                    String trimmed = local.trim();
                    while (trimmed.endsWith("/")) {
                        trimmed = trimmed.substring(0, trimmed.length() - 1);
                    }
                    return trimmed;
                }
            }
        } catch (Exception ignored) {
            // fallback to default Capacitor local origin
        }
        return "https://localhost";
    }
}
`;

  return {
    'ChatNameSanitizer.java': chatNameSanitizerJava,
    'ChatReplySessionStore.java': chatReplySessionStoreJava,
    'ChatNotificationHelper.java': chatNotificationHelperJava,
    'DirectReplyReceiver.java': directReplyReceiverJava,
    'OmniGeMessagingService.java': omniGeMessagingServiceJava,
    'ChatBubbleActivity.java': chatBubbleActivityJava,
  };
}
