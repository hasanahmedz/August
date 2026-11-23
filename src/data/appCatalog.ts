import type { AppCatalogEntry } from '../types/assistant';

export const APP_INTEGRATION_CATALOG: AppCatalogEntry[] = [
  {
    appId: 'google_workspace',
    appName: 'Google Workspace',
    category: 'productivity',
    defaultAuthMethod: 'firebase_workspace',
    supportedAuthMethods: ['firebase_workspace'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Read Gmail inbox threads',
      'Send confirmed emails',
      'Create & inspect Google Calendar events',
      'Sync Google Contacts directory',
    ],
    officialNote:
      'Authenticated directly via client-side Firebase Google OAuth popup (in-memory token only).',
    webUrl: 'https://mail.google.com',
    androidPackage: 'com.google.android.gm',
    androidDeepLink: 'https://mail.google.com',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'whatsapp',
    appName: 'WhatsApp',
    category: 'messaging',
    defaultAuthMethod: 'desktop_bridge',
    supportedAuthMethods: ['oauth_popup', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Official WhatsApp Business Cloud API messaging',
      'Confirmed quick-compose deep link (wa.me / whatsapp://)',
      'Opt-in Windows / Android notification triage',
      'Launch & focus WhatsApp Desktop',
    ],
    officialNote:
      'Supports official Meta WhatsApp Cloud API (Business Phone ID + Token) or authorized Desktop URI / Android Notification & Intent bridge for personal accounts.',
    webUrl: 'https://web.whatsapp.com',
    windowsUri: 'whatsapp:',
    desktopProcessKey: 'whatsapp',
    androidPackage: 'com.whatsapp',
    androidDeepLink: 'whatsapp://send',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'telegram',
    appName: 'Telegram',
    category: 'messaging',
    defaultAuthMethod: 'bot_token',
    supportedAuthMethods: ['bot_token', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Read authorized Telegram Bot chat updates',
      'Send confirmed replies via Bot API',
      'Launch Telegram Desktop or tg:// deep links',
      'Sync opt-in Android/Windows notifications',
    ],
    officialNote:
      'Uses the official Telegram Bot API (token stored strictly in server session memory, never in Firestore) plus tg:// desktop/mobile intents.',
    webUrl: 'https://web.telegram.org',
    windowsUri: 'tg:',
    desktopProcessKey: 'telegram',
    androidPackage: 'org.telegram.messenger',
    androidDeepLink: 'tg://resolve',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'discord',
    appName: 'Discord',
    category: 'messaging',
    defaultAuthMethod: 'oauth_popup',
    supportedAuthMethods: ['oauth_popup', 'bot_token', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Discord OAuth2 identity & guild inspection',
      'Authorized bot channel announcements (confirmed)',
      'Launch & focus Discord Desktop client',
      'Opt-in Windows / Android notification feed',
    ],
    officialNote:
      'Supports Discord OAuth2 popup (when DISCORD_CLIENT_ID is configured), optional Bot channel token, or Desktop/Android app control.',
    webUrl: 'https://discord.com/app',
    windowsUri: 'discord:',
    desktopProcessKey: 'discord',
    androidPackage: 'com.discord',
    androidDeepLink: 'https://discord.com/app',
    oauthProvider: 'discord',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'spotify',
    appName: 'Spotify',
    category: 'media',
    defaultAuthMethod: 'oauth_popup',
    supportedAuthMethods: ['oauth_popup', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Spotify Web API playback control (Play, Pause, Next, Previous)',
      'Search tracks, playlists, and artists',
      'Launch & focus Spotify Desktop app',
      'Voice playback shortcuts',
    ],
    officialNote:
      'Uses official Spotify OAuth2 PKCE/Code popup when SPOTIFY_CLIENT_ID is configured, with seamless Spotify Desktop & URI fallback.',
    webUrl: 'https://open.spotify.com',
    windowsUri: 'spotify:',
    desktopProcessKey: 'spotify',
    androidPackage: 'com.spotify.music',
    androidDeepLink: 'spotify://',
    oauthProvider: 'spotify',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'youtube',
    appName: 'YouTube',
    category: 'media',
    defaultAuthMethod: 'browser_automation',
    supportedAuthMethods: ['browser_automation', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Search videos & channels via API or Chrome Playwright',
      'Open videos in Chrome or YouTube Android app',
      'Voice media transport & page summary',
    ],
    officialNote:
      'Connects via YouTube Data API v3 (if YOUTUBE_API_KEY is set), Google Search grounding, Playwright Chrome automation, or Android deep links.',
    webUrl: 'https://www.youtube.com',
    desktopProcessKey: 'chrome',
    androidPackage: 'com.google.android.youtube',
    androidDeepLink: 'https://www.youtube.com',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'instagram',
    appName: 'Instagram',
    category: 'social',
    defaultAuthMethod: 'oauth_popup',
    supportedAuthMethods: ['oauth_popup', 'browser_automation', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Meta Graph API (Business/Creator accounts)',
      'Open feed, reels, or direct inbox in Chrome / Android',
      'Opt-in notification triage via Companion',
    ],
    officialNote:
      'Personal Instagram DMs have no open public REST API; Business accounts connect via Meta OAuth while personal actions use Chrome or Android Intent links.',
    webUrl: 'https://www.instagram.com',
    desktopProcessKey: 'chrome',
    androidPackage: 'com.instagram.android',
    androidDeepLink: 'instagram://app',
    oauthProvider: 'meta',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'facebook',
    appName: 'Facebook',
    category: 'social',
    defaultAuthMethod: 'oauth_popup',
    supportedAuthMethods: ['oauth_popup', 'browser_automation', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Meta Graph API Page/profile insights (when configured)',
      'Open Facebook feed & groups in Chrome / Android',
      'Opt-in notification monitoring',
    ],
    officialNote:
      'Uses Meta Graph API OAuth where configured, plus authorized browser navigation and Android companion notifications.',
    webUrl: 'https://www.facebook.com',
    desktopProcessKey: 'chrome',
    androidPackage: 'com.facebook.katana',
    androidDeepLink: 'fb://feed',
    oauthProvider: 'meta',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'messenger',
    appName: 'Messenger',
    category: 'messaging',
    defaultAuthMethod: 'desktop_bridge',
    supportedAuthMethods: ['oauth_popup', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Meta Messenger Platform (authorized Pages)',
      'Launch Messenger Desktop / Web / Android',
      'Opt-in notification capture & quick reply queue',
    ],
    officialNote:
      'Uses Meta Messenger API for Pages or authorized Desktop (`fb-messenger:`) and Android Notification Listener / Intent bridge for personal chats.',
    webUrl: 'https://www.messenger.com',
    windowsUri: 'fb-messenger:',
    desktopProcessKey: 'messenger',
    androidPackage: 'com.facebook.orca',
    androidDeepLink: 'fb-messenger://threads',
    oauthProvider: 'meta',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'chrome',
    appName: 'Google Chrome',
    category: 'browser_os',
    defaultAuthMethod: 'browser_automation',
    supportedAuthMethods: ['browser_automation', 'desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Playwright automated web search & tab control',
      'Launch & focus Chrome Windows application',
      'Read & summarize open pages',
    ],
    officialNote:
      'Integrated with both the Windows Desktop Companion (chrome.exe) and the J.A.R.V.I.S. Playwright Browser Engine.',
    webUrl: 'https://www.google.com',
    desktopProcessKey: 'chrome',
    androidPackage: 'com.android.chrome',
    androidDeepLink: 'https://www.google.com',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'slack',
    appName: 'Slack',
    category: 'productivity',
    defaultAuthMethod: 'desktop_bridge',
    supportedAuthMethods: ['desktop_bridge', 'android_intent'],
    platformSupport: ['web', 'windows', 'android'],
    capabilities: [
      'Launch & focus Slack Desktop workspace',
      'Opt-in desktop/Android notification monitoring',
      'Deep-link workspace navigation',
    ],
    officialNote:
      'Controlled cleanly through Windows Desktop Companion (slack.exe / slack://) and Android Notification Listener.',
    webUrl: 'https://app.slack.com',
    windowsUri: 'slack:',
    desktopProcessKey: 'slack',
    androidPackage: 'com.Slack',
    androidDeepLink: 'slack://open',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
  {
    appId: 'vscode',
    appName: 'Visual Studio Code',
    category: 'browser_os',
    defaultAuthMethod: 'desktop_bridge',
    supportedAuthMethods: ['desktop_bridge'],
    platformSupport: ['windows'],
    capabilities: [
      'Launch & focus VS Code workstation',
      'Open authorized project folders via Companion',
    ],
    officialNote:
      'Detected and launched directly via the Windows Desktop Companion on localhost:4849/4850.',
    webUrl: 'https://vscode.dev',
    windowsUri: 'vscode:',
    desktopProcessKey: 'vscode',
    defaultPermissions: {
      canReadMessages: false,
      canSendMessages: false,
      canMonitorNotifications: false,
      canLaunchAndControl: true,
    },
  },
];

export const ANDROID_KOTLIN_STARTER_FILES: Record<
  string,
  { filename: string; language: string; description: string; content: string }
> = {
  'JarvisAndroidBridge.kt': {
    filename: 'JarvisAndroidBridge.kt',
    language: 'kotlin',
    description:
      'Registers the Android device under users/{uid}/devices and executes queued deviceCommands via official Android Intents.',
    content: `package com.jarvis.companion

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration

class JarvisAndroidBridge(
    private val context: Context,
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val db: FirebaseFirestore = FirebaseFirestore.getInstance()
) {
    private var commandListener: ListenerRegistration? = null
    private val deviceId = "android_" + Build.MODEL.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(32)

    fun registerDeviceHeartbeat(notificationListenerEnabled: Boolean) {
        val uid = auth.currentUser?.uid ?: return
        val nowIso = java.time.Instant.now().toString()
        val payload = hashMapOf(
            "userId" to uid,
            "name" to "${'$'}{Build.MANUFACTURER} ${'$'}{Build.MODEL}".take(120),
            "platform" to "android",
            "status" to "online",
            "installedAppsCount" to 12,
            "notificationListenerEnabled" to notificationListenerEnabled,
            "lastSeenAt" to nowIso,
            "createdAt" to Timestamp.now(),
            "updatedAt" to Timestamp.now()
        )
        db.collection("users").document(uid)
            .collection("devices").document(deviceId)
            .set(payload)
    }

    fun startCommandListener() {
        val uid = auth.currentUser?.uid ?: return
        commandListener?.remove()
        commandListener = db.collection("users").document(uid)
            .collection("deviceCommands")
            .whereEqualTo("targetPlatform", "android")
            .whereEqualTo("status", "queued")
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null) return@addSnapshotListener
                for (doc in snap.documents) {
                    val uriStr = doc.getString("deepLinkUri")
                    val appId = doc.getString("appId") ?: ""
                    val ok = launchIntent(uriStr, packageForApp(appId))
                    doc.reference.update(
                        mapOf(
                            "status" to if (ok) "completed" else "failed",
                            "resultNote" to if (ok) "Launched via Android Intent." else "Target app or URI unavailable.",
                            "updatedAt" to Timestamp.now()
                        )
                    )
                }
            }
    }

    fun stop() {
        commandListener?.remove()
        commandListener = null
    }

    private fun packageForApp(appId: String): String? = when (appId) {
        "whatsapp" -> "com.whatsapp"
        "telegram" -> "org.telegram.messenger"
        "discord" -> "com.discord"
        "spotify" -> "com.spotify.music"
        "youtube" -> "com.google.android.youtube"
        "instagram" -> "com.instagram.android"
        "facebook" -> "com.facebook.katana"
        "messenger" -> "com.facebook.orca"
        "chrome" -> "com.android.chrome"
        else -> null
    }

    private fun launchIntent(deepLinkUri: String?, packageName: String?): Boolean {
        return try {
            val intent = if (!deepLinkUri.isNullOrBlank()) {
                Intent(Intent.ACTION_VIEW, Uri.parse(deepLinkUri)).apply {
                    if (!packageName.isNullOrBlank()) setPackage(packageName)
                }
            } else if (!packageName.isNullOrBlank()) {
                context.packageManager.getLaunchIntentForPackage(packageName) ?: return false
            } else {
                return false
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }
}
`,
  },
  'JarvisNotificationService.kt': {
    filename: 'JarvisNotificationService.kt',
    language: 'kotlin',
    description:
      'Opt-in Android NotificationListenerService forwarding notifications only for apps permitted by the user.',
    content: `package com.jarvis.companion

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore

class JarvisNotificationService : NotificationListenerService() {

    private val allowedPackages = mapOf(
        "com.whatsapp" to ("whatsapp" to "WhatsApp"),
        "org.telegram.messenger" to ("telegram" to "Telegram"),
        "com.discord" to ("discord" to "Discord"),
        "com.instagram.android" to ("instagram" to "Instagram"),
        "com.facebook.katana" to ("facebook" to "Facebook"),
        "com.facebook.orca" to ("messenger" to "Messenger"),
        "com.google.android.gm" to ("google_workspace" to "Gmail")
    )

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val pkg = sbn?.packageName ?: return
        val appMeta = allowedPackages[pkg] ?: return
        val uid = FirebaseAuth.getInstance().currentUser?.uid ?: return

        val extras = sbn.notification.extras
        val title = extras.getString(Notification.EXTRA_TITLE)?.take(140) ?: appMeta.second
        val body = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.take(900) ?: return

        val db = FirebaseFirestore.getInstance()
        // Check app-specific user permission + privacy mode before syncing
        db.collection("users").document(uid)
            .collection("appIntegrations").document(appMeta.first)
            .get()
            .addOnSuccessListener { appDoc ->
                val perms = appDoc.get("permissions") as? Map<*, *>
                val monitorAllowed = perms?.get("canMonitorNotifications") == true
                val privacyMode = appDoc.getString("privacyMode") ?: "standard"
                if (!monitorAllowed || privacyMode == "locked") return@addOnSuccessListener

                val isRedacted = privacyMode == "redacted_previews"
                val notifId = "and_${'$'}{appMeta.first}_${'$'}{System.currentTimeMillis()}"
                val payload = hashMapOf(
                    "userId" to uid,
                    "appId" to appMeta.first,
                    "appName" to appMeta.second,
                    "sender" to title,
                    "title" to "Notification from ${'$'}title".take(200),
                    "preview" to if (isRedacted) "[Preview hidden by privacy mode]" else body,
                    "sourcePlatform" to "android",
                    "status" to "unread",
                    "redacted" to isRedacted,
                    "receivedAt" to java.time.Instant.now().toString(),
                    "createdAt" to Timestamp.now()
                )
                db.collection("users").document(uid)
                    .collection("appNotifications").document(notifId)
                    .set(payload)
            }
    }
}
`,
  },
  'AndroidManifest_Snippet.xml': {
    filename: 'AndroidManifest_Snippet.xml',
    language: 'xml',
    description:
      'Manifest queries & opt-in NotificationListenerService declaration for Android 11+ (API 30+).',
    content: `<!-- Add inside <manifest> for Android 11+ package visibility -->
<queries>
    <package android:name="com.whatsapp" />
    <package android:name="org.telegram.messenger" />
    <package android:name="com.discord" />
    <package android:name="com.spotify.music" />
    <package android:name="com.google.android.youtube" />
    <package android:name="com.instagram.android" />
    <package android:name="com.facebook.katana" />
    <package android:name="com.facebook.orca" />
    <package android:name="com.google.android.gm" />
    <package android:name="com.android.chrome" />
</queries>

<!-- Add inside <application> for opt-in Notification Listener -->
<service
    android:name="com.jarvis.companion.JarvisNotificationService"
    android:label="J.A.R.V.I.S. Notification Bridge"
    android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"
    android:exported="true">
    <intent-filter>
        <action android:name="android.service.notification.NotificationListenerService" />
    </intent-filter>
</service>
`,
  },
};
