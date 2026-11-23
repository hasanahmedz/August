import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clipboard,
  Code2,
  Download,
  ExternalLink,
  KeyRound,
  Laptop,
  Lock,
  MessageSquare,
  MonitorSmartphone,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  Shield,
  SkipBack,
  SkipForward,
  Smartphone,
  Trash2,
  Unplug,
  Youtube,
} from 'lucide-react';
import {
  ANDROID_KOTLIN_STARTER_FILES,
  APP_INTEGRATION_CATALOG,
} from '../../data/appCatalog';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspaceAccount,
  subscribeWorkspaceTokenStatus,
} from '../../services/firebase';
import type {
  AppCatalogEntry,
  AppIntegrationCategory,
  AppIntegrationRecord,
  AppNotificationEntry,
  AppPermissionsMap,
  AppPrivacyMode,
  CompanionDeviceRecord,
  DeviceCommandRecord,
  PendingConfirmationAction,
} from '../../types/assistant';
import type { DesktopCompanionBridge } from '../../utils/computerControl';

export interface AppIntegrationHubProps {
  initialTab?: 'catalog' | 'notifications' | 'devices';
  uid: string | null;
  appIntegrations: AppIntegrationRecord[];
  appNotifications: AppNotificationEntry[];
  companionDevices: CompanionDeviceRecord[];
  deviceCommands: DeviceCommandRecord[];
  companionBridge: DesktopCompanionBridge;
  companionConnected: boolean;
  focusModeActive: boolean;
  onSaveAppIntegration: (record: AppIntegrationRecord) => Promise<void>;
  onDeleteAppIntegration: (appId: string) => Promise<void>;
  onSaveAppNotification: (entry: AppNotificationEntry) => Promise<void>;
  onUpdateAppNotificationStatus: (
    notificationId: string,
    updates: { status: AppNotificationEntry['status']; redacted?: boolean; preview?: string }
  ) => Promise<void>;
  onDeleteAppNotification: (notificationId: string) => Promise<void>;
  onSaveCompanionDevice: (device: CompanionDeviceRecord) => Promise<void>;
  onQueueDeviceCommand: (
    cmd: DeviceCommandRecord,
    ensureDevice?: CompanionDeviceRecord
  ) => Promise<void>;
  onUpdateDeviceCommandStatus: (
    commandId: string,
    status: DeviceCommandRecord['status'],
    resultNote?: string
  ) => Promise<void>;
  onRequestConfirmedSend: (action: PendingConfirmationAction) => void;
  onLogAction: (command: string, detail: string, status?: 'COMPLETED' | 'FAILED') => void;
}

interface ServerSessionsResponse {
  ok: boolean;
  sessions: {
    spotify: { connected: boolean; accountLabel?: string };
    discord: { connected: boolean; botConnected?: boolean; accountLabel?: string };
    telegram: { connected: boolean; botUsername?: string; accountLabel?: string };
    whatsappCloud: { connected: boolean; accountLabel?: string };
    meta: { connected: boolean; accountLabel?: string };
  };
  oauthConfigured: {
    spotify: boolean;
    discord: boolean;
    meta: boolean;
    youtubeApiKey: boolean;
  };
}

const CATEGORY_OPTIONS: Array<{ id: 'all' | AppIntegrationCategory; label: string }> = [
  { id: 'all', label: 'All Apps' },
  { id: 'messaging', label: 'Messaging' },
  { id: 'media', label: 'Media' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'social', label: 'Social' },
  { id: 'browser_os', label: 'Browser & OS' },
];

function buildDefaultRecord(entry: AppCatalogEntry, uid: string | null): AppIntegrationRecord {
  const now = new Date().toISOString();
  return {
    id: entry.appId,
    appId: entry.appId,
    userId: uid || 'guest',
    appName: entry.appName,
    category: entry.category,
    authMethod: entry.defaultAuthMethod,
    status: 'disconnected',
    platformSupport: [...entry.platformSupport],
    permissions: { ...entry.defaultPermissions },
    privacyMode: 'standard',
    desktopInstalled: false,
    androidPackage: entry.androidPackage,
    createdAt: now,
    updatedAt: now,
  };
}

export const AppIntegrationHub: React.FC<AppIntegrationHubProps> = ({
  initialTab = 'catalog',
  uid,
  appIntegrations,
  appNotifications,
  companionDevices,
  deviceCommands,
  companionBridge,
  companionConnected,
  focusModeActive,
  onSaveAppIntegration,
  onDeleteAppIntegration,
  onSaveAppNotification,
  onUpdateAppNotificationStatus,
  onDeleteAppNotification,
  onSaveCompanionDevice,
  onQueueDeviceCommand,
  onUpdateDeviceCommandStatus,
  onRequestConfirmedSend,
  onLogAction,
}) => {
  const [subTab, setSubTab] = useState<'catalog' | 'notifications' | 'devices'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | AppIntegrationCategory>('all');
  const [selectedAppId, setSelectedAppId] = useState<string>(APP_INTEGRATION_CATALOG[0].appId);
  const [workspaceConnected, setWorkspaceConnected] = useState(false);
  const [serverSessions, setServerSessions] = useState<ServerSessionsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [errorNotice, setErrorNotice] = useState<string>('');

  // Credential inputs kept strictly in ephemeral component state (never persisted to browser storage/Firestore)
  const [telegramToken, setTelegramToken] = useState('');
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waAccessToken, setWaAccessToken] = useState('');
  const [discordBotToken, setDiscordBotToken] = useState('');

  // Composer state for confirmed outbound sends
  const [composeRecipient, setComposeRecipient] = useState('');
  const [composeText, setComposeText] = useState('');

  // YouTube / Spotify search helpers
  const [mediaQuery, setMediaQuery] = useState('');
  const [youtubeResults, setYoutubeResults] = useState<
    Array<{ videoId: string; title: string; channel: string; url: string }>
  >([]);
  const [spotifyTracks, setSpotifyTracks] = useState<
    Array<{ name: string; artist: string; uri: string; url: string }>
  >([]);

  // Notifications & Android Starter viewer state
  const [notifFilterApp, setNotifFilterApp] = useState<string>('all');
  const [androidDeviceName, setAndroidDeviceName] = useState('Hasan Android Phone');
  const [selectedKotlinFile, setSelectedKotlinFile] = useState<string>('JarvisAndroidBridge.kt');

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    return subscribeWorkspaceTokenStatus((connected) => {
      setWorkspaceConnected(connected);
    });
  }, []);

  const refreshServerSessions = useCallback(async () => {
    try {
      const res = await fetch('/api/apps/sessions', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as ServerSessionsResponse;
      if (data.ok) {
        setServerSessions(data);
      }
    } catch {
      // ignore transient network check failures
    }
  }, []);

  useEffect(() => {
    void refreshServerSessions();
  }, [refreshServerSessions]);

  const recordMap = useMemo(() => {
    const map = new Map<string, AppIntegrationRecord>();
    for (const r of appIntegrations) {
      map.set(r.appId, r);
    }
    return map;
  }, [appIntegrations]);

  const mergedApps = useMemo(() => {
    return APP_INTEGRATION_CATALOG.map((catalog) => {
      const stored = recordMap.get(catalog.appId);
      const base = stored || buildDefaultRecord(catalog, uid);

      let effectiveStatus = base.status;
      let accountLabel = base.accountLabel;

      if (catalog.appId === 'google_workspace' && workspaceConnected) {
        effectiveStatus = 'connected';
        accountLabel = accountLabel || 'Google Workspace OAuth Active';
      } else if (catalog.appId === 'spotify' && serverSessions?.sessions.spotify.connected) {
        effectiveStatus = 'connected';
        accountLabel = serverSessions.sessions.spotify.accountLabel || accountLabel;
      } else if (catalog.appId === 'telegram' && serverSessions?.sessions.telegram.connected) {
        effectiveStatus = 'connected';
        accountLabel = serverSessions.sessions.telegram.accountLabel || accountLabel;
      } else if (catalog.appId === 'whatsapp' && serverSessions?.sessions.whatsappCloud.connected) {
        effectiveStatus = 'connected';
        accountLabel = serverSessions.sessions.whatsappCloud.accountLabel || accountLabel;
      } else if (catalog.appId === 'discord' && serverSessions?.sessions.discord.connected) {
        effectiveStatus = 'connected';
        accountLabel = serverSessions.sessions.discord.accountLabel || accountLabel;
      } else if (
        (catalog.appId === 'instagram' ||
          catalog.appId === 'facebook' ||
          catalog.appId === 'messenger') &&
        serverSessions?.sessions.meta.connected
      ) {
        effectiveStatus = 'connected';
        accountLabel = serverSessions.sessions.meta.accountLabel || accountLabel;
      } else if (effectiveStatus === 'disconnected' && base.desktopInstalled) {
        effectiveStatus = 'desktop_only';
      }

      return {
        catalog,
        record: {
          ...base,
          status: effectiveStatus,
          accountLabel,
        } as AppIntegrationRecord,
      };
    });
  }, [recordMap, serverSessions, uid, workspaceConnected]);

  // Listen for OAuth popup completion messages from server callback
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as {
        type?: string;
        appId?: string;
        accountLabel?: string;
        error?: string;
      } | null;
      if (!payload?.type) return;

      if (payload.type === 'OAUTH_APP_SUCCESS' && payload.appId) {
        const catalog = APP_INTEGRATION_CATALOG.find((c) => c.appId === payload.appId);
        if (catalog) {
          const existing = recordMap.get(catalog.appId) || buildDefaultRecord(catalog, uid);
          const now = new Date().toISOString();
          void onSaveAppIntegration({
            ...existing,
            authMethod: 'oauth_popup',
            status: 'connected',
            accountLabel: payload.accountLabel || `${catalog.appName} OAuth`,
            lastVerifiedAt: now,
            updatedAt: now,
          });
          setStatusNotice(`Connected ${catalog.appName} (${payload.accountLabel || 'OAuth verified'}).`);
          setErrorNotice('');
          onLogAction(`app_connect:${catalog.appId}`, `Connected ${catalog.appName} via OAuth`);
          void refreshServerSessions();
        }
      } else if (payload.type === 'OAUTH_APP_ERROR') {
        setErrorNotice(payload.error || 'OAuth authorization failed.');
        onLogAction(
          `app_connect:${payload.appId || 'oauth'}`,
          payload.error || 'OAuth failed',
          'FAILED'
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onLogAction, onSaveAppIntegration, recordMap, refreshServerSessions, uid]);

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedApps.filter(({ catalog, record }) => {
      if (selectedCategory !== 'all' && catalog.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        catalog.appName.toLowerCase().includes(q) ||
        catalog.category.toLowerCase().includes(q) ||
        catalog.capabilities.some((c) => c.toLowerCase().includes(q)) ||
        (record.accountLabel || '').toLowerCase().includes(q)
      );
    });
  }, [mergedApps, searchQuery, selectedCategory]);

  const selectedEntry = useMemo(() => {
    return mergedApps.find((m) => m.catalog.appId === selectedAppId) || mergedApps[0];
  }, [mergedApps, selectedAppId]);

  const connectedCount = useMemo(
    () => mergedApps.filter((m) => m.record.status === 'connected').length,
    [mergedApps]
  );

  const unreadCount = useMemo(
    () => appNotifications.filter((n) => n.status === 'unread').length,
    [appNotifications]
  );

  const persistIntegrationUpdate = useCallback(
    async (
      catalog: AppCatalogEntry,
      patch: Partial<AppIntegrationRecord>
    ) => {
      const existing = recordMap.get(catalog.appId) || buildDefaultRecord(catalog, uid);
      const now = new Date().toISOString();
      await onSaveAppIntegration({
        ...existing,
        ...patch,
        permissions: patch.permissions || existing.permissions,
        updatedAt: now,
      });
    },
    [onSaveAppIntegration, recordMap, uid]
  );

  const handleConnectOAuthPopup = async (catalog: AppCatalogEntry) => {
    if (!catalog.oauthProvider) return;
    setBusy(true);
    setErrorNotice('');
    setStatusNotice('');
    try {
      const res = await fetch(
        `/api/apps/oauth/${encodeURIComponent(catalog.oauthProvider)}/url?appId=${encodeURIComponent(catalog.appId)}`,
        { credentials: 'include' }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        configured?: boolean;
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setErrorNotice(
          data.error ||
            `${catalog.appName} OAuth client keys are not configured on server. You can connect Desktop Bridge or Web launch instead.`
        );
        return;
      }
      window.open(data.url, `jarvis_oauth_${catalog.appId}`, 'width=540,height=680,noopener=no');
      setStatusNotice(`Opened ${catalog.appName} OAuth window. Complete authorization to sync.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to start OAuth flow.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectWorkspace = async () => {
    setBusy(true);
    setErrorNotice('');
    try {
      const result = await connectGoogleWorkspaceAccount();
      const catalog = APP_INTEGRATION_CATALOG.find((c) => c.appId === 'google_workspace')!;
      await persistIntegrationUpdate(catalog, {
        authMethod: 'firebase_workspace',
        status: 'connected',
        accountLabel: result.user.email || 'Google Workspace',
        lastVerifiedAt: new Date().toISOString(),
        permissions: {
          canReadMessages: true,
          canSendMessages: true,
          canMonitorNotifications: true,
          canLaunchAndControl: true,
        },
      });
      setStatusNotice(`Connected Google Workspace (${result.user.email || 'authorized'}).`);
      onLogAction('app_connect:google_workspace', 'Connected Google Workspace via OAuth');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Google Workspace OAuth failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectApp = async (catalog: AppCatalogEntry) => {
    setBusy(true);
    setErrorNotice('');
    try {
      if (catalog.appId === 'google_workspace') {
        clearWorkspaceAccessToken();
      } else {
        await fetch(`/api/apps/disconnect/${encodeURIComponent(catalog.appId)}`, {
          method: 'POST',
          credentials: 'include',
        }).catch(() => {});
      }
      await persistIntegrationUpdate(catalog, {
        status: 'disconnected',
        accountLabel: undefined,
      });
      await refreshServerSessions();
      setStatusNotice(`Disconnected ${catalog.appName} and cleared active session tokens.`);
      onLogAction(`app_disconnect:${catalog.appId}`, `Disconnected ${catalog.appName}`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to disconnect app.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectTelegramBot = async () => {
    if (!telegramToken.trim()) return;
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await fetch('/api/apps/telegram/connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: telegramToken.trim() }),
      });
      const data = (await res.json()) as { accountLabel?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Telegram Bot connection failed.');
      const catalog = APP_INTEGRATION_CATALOG.find((c) => c.appId === 'telegram')!;
      await persistIntegrationUpdate(catalog, {
        authMethod: 'bot_token',
        status: 'connected',
        accountLabel: data.accountLabel || 'Telegram Bot',
        lastVerifiedAt: new Date().toISOString(),
        permissions: {
          canReadMessages: true,
          canSendMessages: true,
          canMonitorNotifications: true,
          canLaunchAndControl: true,
        },
      });
      setTelegramToken('');
      await refreshServerSessions();
      setStatusNotice(`Verified Telegram Bot (${data.accountLabel}). Token kept in server session only.`);
      onLogAction('app_connect:telegram', `Connected Telegram Bot ${data.accountLabel}`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Telegram Bot connect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectWhatsAppCloud = async () => {
    if (!waPhoneId.trim() || !waAccessToken.trim()) return;
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await fetch('/api/apps/whatsapp-cloud/connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumberId: waPhoneId.trim(),
          accessToken: waAccessToken.trim(),
        }),
      });
      const data = (await res.json()) as { accountLabel?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'WhatsApp Cloud connection failed.');
      const catalog = APP_INTEGRATION_CATALOG.find((c) => c.appId === 'whatsapp')!;
      await persistIntegrationUpdate(catalog, {
        authMethod: 'bot_token',
        status: 'connected',
        accountLabel: data.accountLabel || 'WhatsApp Business Cloud',
        lastVerifiedAt: new Date().toISOString(),
        permissions: {
          canReadMessages: true,
          canSendMessages: true,
          canMonitorNotifications: true,
          canLaunchAndControl: true,
        },
      });
      setWaAccessToken('');
      await refreshServerSessions();
      setStatusNotice(`Connected ${data.accountLabel}.`);
      onLogAction('app_connect:whatsapp', `Connected WhatsApp Business Cloud API`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'WhatsApp Cloud connect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectDiscordBot = async () => {
    if (!discordBotToken.trim()) return;
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await fetch('/api/apps/discord/bot-connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: discordBotToken.trim() }),
      });
      const data = (await res.json()) as { accountLabel?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Discord Bot connection failed.');
      const catalog = APP_INTEGRATION_CATALOG.find((c) => c.appId === 'discord')!;
      await persistIntegrationUpdate(catalog, {
        authMethod: 'bot_token',
        status: 'connected',
        accountLabel: data.accountLabel || 'Discord Bot',
        lastVerifiedAt: new Date().toISOString(),
        permissions: {
          canReadMessages: true,
          canSendMessages: true,
          canMonitorNotifications: true,
          canLaunchAndControl: true,
        },
      });
      setDiscordBotToken('');
      await refreshServerSessions();
      setStatusNotice(`Connected ${data.accountLabel}.`);
      onLogAction('app_connect:discord', `Connected Discord Bot`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Discord Bot connect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnableBridgeMode = async (
    catalog: AppCatalogEntry,
    platformMode: 'desktop_bridge' | 'browser_automation' | 'android_intent'
  ) => {
    setBusy(true);
    try {
      const label =
        platformMode === 'desktop_bridge'
          ? 'Windows Desktop Companion'
          : platformMode === 'android_intent'
          ? 'Android Bridge Queue'
          : 'Authorized Web Session';
      await persistIntegrationUpdate(catalog, {
        authMethod: platformMode,
        status: 'connected',
        accountLabel: label,
        lastVerifiedAt: new Date().toISOString(),
      });
      setStatusNotice(`Enabled ${catalog.appName} via ${label}.`);
      onLogAction(`app_connect:${catalog.appId}`, `Enabled ${catalog.appName} (${label})`);
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchApp = async (
    catalog: AppCatalogEntry,
    record: AppIntegrationRecord,
    target: 'web' | 'windows' | 'android'
  ) => {
    if (record.privacyMode === 'locked') {
      setErrorNotice(`${catalog.appName} is locked by privacy controls. Unlock it before launching.`);
      return;
    }
    if (!record.permissions.canLaunchAndControl) {
      setErrorNotice(`Launch & Control permission is disabled for ${catalog.appName}.`);
      return;
    }
    setErrorNotice('');
    if (target === 'web') {
      window.open(catalog.webUrl, '_blank', 'noopener,noreferrer');
      setStatusNotice(`Opened ${catalog.appName} in browser.`);
      onLogAction(`app_launch_web:${catalog.appId}`, `Opened ${catalog.webUrl}`);
      return;
    }
    if (target === 'windows') {
      if (!companionConnected) {
        setErrorNotice('Desktop Companion is offline. Connect your PC agent or use Web launch.');
        return;
      }
      const res = await companionBridge.launchApp(catalog.desktopProcessKey || catalog.appId);
      if (res.ok) {
        setStatusNotice(res.message);
        onLogAction(`app_launch_windows:${catalog.appId}`, res.message);
      } else {
        setErrorNotice(res.message);
        onLogAction(`app_launch_windows:${catalog.appId}`, res.message, 'FAILED');
      }
      return;
    }

    // Queue Android Intent launch via Firestore bridge
    const targetDevice: CompanionDeviceRecord =
      companionDevices.find((d) => d.platform === 'android') || {
        id: 'android_primary',
        userId: uid || 'guest',
        name: androidDeviceName || 'Android Companion Phone',
        platform: 'android',
        status: 'online',
        installedAppsCount: 0,
        notificationListenerEnabled: true,
        lastSeenAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    const now = new Date().toISOString();
    const cmd: DeviceCommandRecord = {
      id: `dcmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid || 'guest',
      targetPlatform: 'android',
      deviceId: targetDevice.id,
      appId: catalog.appId,
      commandType: 'open_app',
      payloadSummary: `Open ${catalog.appName} on ${targetDevice.name}`,
      deepLinkUri: catalog.androidDeepLink || catalog.webUrl,
      status: 'queued',
      createdAt: now,
      updatedAt: now,
    };
    await onQueueDeviceCommand(cmd, targetDevice);
    setStatusNotice(`Queued Android intent to open ${catalog.appName} on ${targetDevice.name}.`);
    onLogAction(`app_launch_android:${catalog.appId}`, cmd.payloadSummary);
  };

  const handleTogglePermission = async (
    catalog: AppCatalogEntry,
    record: AppIntegrationRecord,
    permKey: keyof AppPermissionsMap
  ) => {
    const nextPerms: AppPermissionsMap = {
      ...record.permissions,
      [permKey]: !record.permissions[permKey],
    };
    await persistIntegrationUpdate(catalog, { permissions: nextPerms });
    setStatusNotice(`Updated ${catalog.appName} permissions.`);
  };

  const handlePrivacyChange = async (
    catalog: AppCatalogEntry,
    mode: AppPrivacyMode
  ) => {
    await persistIntegrationUpdate(catalog, { privacyMode: mode });
    setStatusNotice(`Privacy mode for ${catalog.appName} set to ${mode.replace('_', ' ')}.`);
  };

  const handleRequestMessageSend = (catalog: AppCatalogEntry, record: AppIntegrationRecord) => {
    if (record.privacyMode === 'locked') {
      setErrorNotice(`${catalog.appName} is locked by privacy settings.`);
      return;
    }
    if (!record.permissions.canSendMessages) {
      setErrorNotice(`Send Messages permission is turned off for ${catalog.appName}.`);
      return;
    }
    if (!composeRecipient.trim() || !composeText.trim()) {
      setErrorNotice('Enter both recipient / target ID and message body.');
      return;
    }
    onRequestConfirmedSend({
      id: `send_${catalog.appId}_${Date.now()}`,
      toolName: `app_hub:${catalog.appId}`,
      title: `Confirm ${catalog.appName} Message`,
      description: `Send message via ${catalog.appName} to "${composeRecipient.trim()}": "${composeText.trim().slice(0, 140)}"`,
      target: `${catalog.appName}: ${composeRecipient.trim()}`,
      actionType: 'app_send_message',
      args: {
        appId: catalog.appId,
        appName: catalog.appName,
        recipient: composeRecipient.trim(),
        text: composeText.trim(),
      },
      riskLevel: 'high',
    });
  };

  const handleFetchTelegramUpdates = async () => {
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await fetch('/api/apps/telegram/updates', { credentials: 'include' });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        items?: Array<{
          updateId: number;
          chatId: string;
          sender: string;
          text: string;
          receivedAt: string;
        }>;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to fetch Telegram updates.');
      }
      const tgRecord = mergedApps.find((m) => m.catalog.appId === 'telegram')?.record;
      if (tgRecord?.privacyMode === 'locked') {
        throw new Error('Telegram is locked by privacy policy.');
      }
      const redact = tgRecord?.privacyMode === 'redacted_previews';
      let imported = 0;
      for (const item of data.items || []) {
        const notifId = `tg_upd_${item.updateId}`;
        await onSaveAppNotification({
          id: notifId,
          userId: uid || 'guest',
          appId: 'telegram',
          appName: 'Telegram',
          sender: `${item.sender} (chat:${item.chatId})`,
          title: `Telegram message from ${item.sender}`,
          preview: redact ? '[Redacted by privacy mode]' : item.text.slice(0, 500),
          sourcePlatform: 'api',
          status: 'unread',
          redacted: Boolean(redact),
          receivedAt: item.receivedAt,
          createdAt: item.receivedAt,
        });
        imported += 1;
      }
      setStatusNotice(
        imported > 0
          ? `Imported ${imported} Telegram Bot message(s) into Notifications.`
          : 'No new Telegram Bot messages found.'
      );
      onLogAction('app_sync:telegram', `Synced ${imported} Telegram Bot updates`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Telegram sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncWindowsNotifications = async () => {
    if (!companionConnected) {
      setErrorNotice('Desktop Companion must be connected to read Windows toast notifications.');
      return;
    }
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await companionBridge.getRecentNotifications();
      const payload = (res.data || {}) as {
        supported?: boolean;
        note?: string;
        notifications?: Array<{
          id?: string;
          appName?: string;
          title?: string;
          preview?: string;
          receivedAt?: string;
        }>;
      };
      if (!res.ok) {
        throw new Error(res.message || 'Windows notification sync failed.');
      }
      if (!payload.supported) {
        setStatusNotice(payload.note || 'Windows notification listener permission not enabled on host.');
        return;
      }
      let added = 0;
      for (const item of payload.notifications || []) {
        const rawName = (item.appName || 'Windows App').trim();
        const matchedCatalog = APP_INTEGRATION_CATALOG.find((c) =>
          rawName.toLowerCase().includes(c.appName.toLowerCase()) ||
          rawName.toLowerCase().includes(c.appId)
        );
        const appId = matchedCatalog?.appId || 'chrome';
        const appRecord = mergedApps.find((m) => m.catalog.appId === appId)?.record;
        if (matchedCatalog && appRecord && (!appRecord.permissions.canMonitorNotifications || appRecord.privacyMode === 'locked')) {
          continue;
        }
        const redact = Boolean(appRecord?.privacyMode === 'redacted_previews');
        await onSaveAppNotification({
          id: `win_${(item.id || String(Date.now())).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          userId: uid || 'guest',
          appId,
          appName: rawName,
          sender: rawName,
          title: (item.title || rawName).slice(0, 180),
          preview: redact
            ? '[Redacted by privacy mode]'
            : (item.preview || item.title || 'Desktop notification').slice(0, 600),
          sourcePlatform: 'windows',
          status: 'unread',
          redacted: redact,
          receivedAt: item.receivedAt || new Date().toISOString(),
          createdAt: new Date().toISOString(),
        });
        added += 1;
      }
      setStatusNotice(payload.note || `Synced ${added} Windows notification(s).`);
      onLogAction('app_sync:windows_toasts', `Imported ${added} Windows toast notification(s)`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to sync Windows notifications.');
    } finally {
      setBusy(false);
    }
  };

  const handleScanDesktopApps = async () => {
    if (!companionConnected) {
      setErrorNotice('Desktop Companion is offline. Start jarvis-companion.mjs + Windows Agent first.');
      return;
    }
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await companionBridge.listInstalledApps();
      if (!res.ok) throw new Error(res.message || 'Desktop scan failed.');
      const apps = ((res.data as { apps?: Array<{ name?: string; execKey?: string }> })?.apps || []);
      let matchedCount = 0;
      for (const catalog of APP_INTEGRATION_CATALOG) {
        const key = (catalog.desktopProcessKey || catalog.appId).toLowerCase();
        const found = apps.some(
          (a) =>
            String(a.execKey || '').toLowerCase().includes(key) ||
            String(a.name || '').toLowerCase().includes(catalog.appName.toLowerCase())
        );
        if (found) {
          matchedCount += 1;
          const existing = recordMap.get(catalog.appId) || buildDefaultRecord(catalog, uid);
          await persistIntegrationUpdate(catalog, {
            desktopInstalled: true,
            status: existing.status === 'disconnected' ? 'desktop_only' : existing.status,
          });
        }
      }
      const now = new Date().toISOString();
      await onSaveCompanionDevice({
        id: 'windows_primary',
        userId: uid || 'guest',
        name: 'Windows Desktop PC',
        platform: 'windows',
        status: 'online',
        installedAppsCount: apps.length,
        notificationListenerEnabled: true,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      });
      setStatusNotice(`Scanned ${apps.length} PC apps; matched ${matchedCount} App Hub integrations.`);
      onLogAction('app_scan_desktop', `Scanned ${apps.length} Windows apps`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'PC app scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSpotifyAction = async (
    action: 'play' | 'pause' | 'next' | 'previous' | 'search',
    query?: string
  ) => {
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await fetch('/api/apps/spotify/action', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, query }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        fallbackToDesktop?: boolean;
        message?: string;
        error?: string;
        tracks?: Array<{ name: string; artist: string; uri: string; url: string }>;
      };
      if (action === 'search' && Array.isArray(data.tracks)) {
        setSpotifyTracks(data.tracks);
        setStatusNotice(`Found ${data.tracks.length} Spotify track(s).`);
        return;
      }
      if (data.ok) {
        setStatusNotice(`Spotify ${action} command executed.`);
        return;
      }
      if (data.fallbackToDesktop && companionConnected && action !== 'search') {
        const mediaCmd = action === 'play' || action === 'pause' ? 'play_pause' : action;
        const pcRes = await companionBridge.mediaControl(mediaCmd);
        setStatusNotice(pcRes.message);
        return;
      }
      setStatusNotice(data.message || data.error || 'Spotify OAuth or Desktop Companion needed.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Spotify action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleYouTubeSearch = async () => {
    if (!mediaQuery.trim()) return;
    setBusy(true);
    setErrorNotice('');
    try {
      const res = await fetch('/api/apps/youtube/search', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: mediaQuery.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        searchUrl?: string;
        items?: Array<{ videoId: string; title: string; channel: string; url: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'YouTube search failed.');
      setYoutubeResults(data.items || []);
      if ((!data.items || data.items.length === 0) && data.searchUrl) {
        window.open(data.searchUrl, '_blank', 'noopener,noreferrer');
        setStatusNotice('Opened YouTube search results in browser.');
      } else {
        setStatusNotice(`Loaded ${data.items?.length || 0} YouTube results.`);
      }
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'YouTube search failed.');
    } finally {
      setBusy(false);
    }
  };

  const visibleNotifications = useMemo(() => {
    return appNotifications.filter((n) => {
      if (notifFilterApp !== 'all' && n.appId !== notifFilterApp) return false;
      return true;
    });
  }, [appNotifications, notifFilterApp]);

  const activeKotlinFile = ANDROID_KOTLIN_STARTER_FILES[selectedKotlinFile];

  return (
    <div className="max-w-[1380px] mx-auto space-y-5 text-slate-100">
      {/* Header Bar */}
      <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.16em] text-sky-400">
            <Shield className="w-3.5 h-3.5" />
            <span>App Integration Hub</span>
          </div>
          <h2 className="text-xl font-semibold text-white tracking-tight">
            Connected Apps, Notifications &amp; Cross-Device Bridges
          </h2>
          <p className="text-xs text-slate-400 tabular-nums">
            {connectedCount} active integrations · {unreadCount} unread notifications ·{' '}
            {companionConnected ? 'PC Companion Online' : 'PC Companion Offline'} ·{' '}
            {focusModeActive ? 'Focus DND Active' : 'Notifications Live'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
          {(
            [
              { id: 'catalog', label: 'App Library', count: mergedApps.length },
              { id: 'notifications', label: 'Notifications', count: unreadCount },
              { id: 'devices', label: 'Devices & Android', count: companionDevices.length },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${
                subTab === t.id
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              {t.label} <span className="tabular-nums text-slate-400">({t.count})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Transient Feedback */}
      {(statusNotice || errorNotice) && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
            errorNotice
              ? 'border-rose-500/40 bg-rose-950/50 text-rose-200'
              : 'border-sky-500/35 bg-sky-950/40 text-sky-200'
          }`}
        >
          <span>{errorNotice || statusNotice}</span>
          <button
            type="button"
            onClick={() => {
              setStatusNotice('');
              setErrorNotice('');
            }}
            className="text-slate-400 hover:text-white font-mono"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: SEARCHABLE APP LIBRARY + INSPECTOR */}
      {subTab === 'catalog' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 7 Columns: Search + Filter + App Grid */}
          <div className="xl:col-span-7 space-y-4">
            <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-3.5 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search WhatsApp, Telegram, Discord, Spotify, YouTube, Workspace..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950/90 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                        : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredApps.length === 0 ? (
              <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-8 text-center text-xs text-slate-400">
                No integrations match "{searchQuery}". Clear the search filter to browse all 12 supported apps.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredApps.map(({ catalog, record }) => {
                  const isSelected = selectedEntry?.catalog.appId === catalog.appId;
                  const statusLabel =
                    record.status === 'connected'
                      ? 'Connected'
                      : record.status === 'desktop_only'
                      ? 'Desktop Ready'
                      : record.status === 'error'
                      ? 'Attention'
                      : 'Disconnected';
                  const statusClasses =
                    record.status === 'connected'
                      ? 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10'
                      : record.status === 'desktop_only'
                      ? 'text-sky-300 border-sky-500/35 bg-sky-500/10'
                      : record.status === 'error'
                      ? 'text-rose-300 border-rose-500/35 bg-rose-500/10'
                      : 'text-slate-400 border-slate-700 bg-slate-900';

                  return (
                    <div
                      key={catalog.appId}
                      onClick={() => setSelectedAppId(catalog.appId)}
                      className={`rounded-xl border p-4 cursor-pointer transition-colors space-y-3 ${
                        isSelected
                          ? 'bg-[#0a1628] border-sky-400/60'
                          : 'bg-[#060c18] border-slate-800/90 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                            <span>{catalog.appName}</span>
                            {record.privacyMode === 'locked' && (
                              <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                            {catalog.category} · {record.accountLabel || catalog.defaultAuthMethod.replace('_', ' ')}
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono border shrink-0 ${statusClasses}`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      <p className="text-xs text-slate-300/90 line-clamp-2 leading-relaxed">
                        {catalog.capabilities[0]} · {catalog.capabilities[1]}
                      </p>

                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="text-[11px] font-mono text-slate-500">
                          {catalog.platformSupport.join(' / ')}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleLaunchApp(catalog, record, 'web')}
                            className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200"
                          >
                            Open
                          </button>
                          {record.status === 'connected' ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDisconnectApp(catalog)}
                              className="px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-[11px] text-rose-200"
                            >
                              Disconnect
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedAppId(catalog.appId)}
                              className="px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] text-sky-200"
                            >
                              Configure
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 5 Columns: Selected App Inspector */}
          {selectedEntry && (
            <div className="xl:col-span-5 rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-800/90 pb-3.5">
                <div>
                  <div className="text-xs font-mono uppercase tracking-wider text-sky-400">
                    Integration Inspector
                  </div>
                  <h3 className="text-lg font-semibold text-white mt-0.5">
                    {selectedEntry.catalog.appName}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    {selectedEntry.catalog.officialNote}
                  </p>
                </div>

                {selectedEntry.record.status === 'connected' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDisconnectApp(selectedEntry.catalog)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs text-rose-200 shrink-0"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </button>
                )}
              </div>

              {/* Platform Launch Controls */}
              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Launch &amp; Device Control
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleLaunchApp(selectedEntry.catalog, selectedEntry.record, 'web')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-100"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
                    <span>Open Web</span>
                  </button>
                  {selectedEntry.catalog.platformSupport.includes('windows') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleLaunchApp(selectedEntry.catalog, selectedEntry.record, 'windows')
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-100"
                    >
                      <Laptop className="w-3.5 h-3.5 text-sky-400" />
                      <span>Open on Windows PC</span>
                    </button>
                  )}
                  {selectedEntry.catalog.platformSupport.includes('android') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleLaunchApp(selectedEntry.catalog, selectedEntry.record, 'android')
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-100"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Queue Android Open</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Provider-Specific Authentication & Actions */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                    <span>Authentication &amp; Live Controls</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    {selectedEntry.record.accountLabel || 'Not linked'}
                  </span>
                </div>

                {selectedEntry.catalog.appId === 'google_workspace' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConnectWorkspace()}
                      className="w-full py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
                    >
                      {workspaceConnected
                        ? 'Re-authorize Google Workspace OAuth'
                        : 'Connect Gmail, Calendar & Contacts via OAuth'}
                    </button>
                  </div>
                )}

                {selectedEntry.catalog.oauthProvider && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConnectOAuthPopup(selectedEntry.catalog)}
                      className="w-full py-2 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-100 font-medium text-xs"
                    >
                      Authorize {selectedEntry.catalog.appName} via Official OAuth Popup
                    </button>
                  </div>
                )}

                {selectedEntry.catalog.appId === 'telegram' && (
                  <div className="space-y-2">
                    <input
                      type="password"
                      value={telegramToken}
                      onChange={(e) => setTelegramToken(e.target.value)}
                      placeholder="Paste @BotFather Token (kept in server session memory)"
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || !telegramToken.trim()}
                        onClick={() => void handleConnectTelegramBot()}
                        className="flex-1 py-1.5 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-xs"
                      >
                        Verify Bot Token
                      </button>
                      <button
                        type="button"
                        disabled={busy || !serverSessions?.sessions.telegram.connected}
                        onClick={() => void handleFetchTelegramUpdates()}
                        className="py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-xs text-slate-200"
                      >
                        Sync Updates
                      </button>
                    </div>
                  </div>
                )}

                {selectedEntry.catalog.appId === 'whatsapp' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={waPhoneId}
                        onChange={(e) => setWaPhoneId(e.target.value)}
                        placeholder="Cloud Phone Number ID"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100"
                      />
                      <input
                        type="password"
                        value={waAccessToken}
                        onChange={(e) => setWaAccessToken(e.target.value)}
                        placeholder="Meta Graph Bearer Token"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || !waPhoneId.trim() || !waAccessToken.trim()}
                      onClick={() => void handleConnectWhatsAppCloud()}
                      className="w-full py-1.5 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 border border-emerald-400/40 text-emerald-100 text-xs font-medium"
                    >
                      Verify WhatsApp Business Cloud API
                    </button>
                  </div>
                )}

                {selectedEntry.catalog.appId === 'discord' && (
                  <div className="space-y-2 pt-1 border-t border-slate-800/70">
                    <input
                      type="password"
                      value={discordBotToken}
                      onChange={(e) => setDiscordBotToken(e.target.value)}
                      placeholder="Optional Discord Bot Token for channel send"
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busy || !discordBotToken.trim()}
                      onClick={() => void handleConnectDiscordBot()}
                      className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-xs text-slate-200"
                    >
                      Verify Discord Bot Token
                    </button>
                  </div>
                )}

                {selectedEntry.catalog.appId === 'spotify' && (
                  <div className="space-y-2 pt-1 border-t border-slate-800/70">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleSpotifyAction('previous')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs"
                      >
                        <SkipBack className="w-3.5 h-3.5" /> Prev
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSpotifyAction('play')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs text-emerald-200"
                      >
                        <Play className="w-3.5 h-3.5" /> Play
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSpotifyAction('pause')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs"
                      >
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSpotifyAction('next')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs"
                      >
                        <SkipForward className="w-3.5 h-3.5" /> Next
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={mediaQuery}
                        onChange={(e) => setMediaQuery(e.target.value)}
                        placeholder="Search Spotify track (requires OAuth)"
                        className="flex-1 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSpotifyAction('search', mediaQuery)}
                        className="px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs"
                      >
                        Search
                      </button>
                    </div>
                    {spotifyTracks.length > 0 && (
                      <div className="space-y-1 max-h-28 overflow-y-auto">
                        {spotifyTracks.map((tr) => (
                          <a
                            key={tr.uri}
                            href={tr.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block px-2.5 py-1.5 rounded bg-slate-900/90 hover:bg-slate-800 text-xs truncate"
                          >
                            {tr.name} · <span className="text-slate-400">{tr.artist}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedEntry.catalog.appId === 'youtube' && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={mediaQuery}
                        onChange={(e) => setMediaQuery(e.target.value)}
                        placeholder="Search YouTube videos..."
                        className="flex-1 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleYouTubeSearch()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs text-rose-200"
                      >
                        <Youtube className="w-3.5 h-3.5" /> Search
                      </button>
                    </div>
                    {youtubeResults.length > 0 && (
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {youtubeResults.map((v) => (
                          <a
                            key={v.videoId}
                            href={v.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block px-2.5 py-1.5 rounded bg-slate-900/90 hover:bg-slate-800 text-xs truncate"
                          >
                            {v.title} · <span className="text-slate-400">{v.channel}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bridge Quick Connect (Desktop / Browser / Android) */}
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/70">
                  {selectedEntry.catalog.supportedAuthMethods.includes('desktop_bridge') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleEnableBridgeMode(selectedEntry.catalog, 'desktop_bridge')
                      }
                      className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300"
                    >
                      Enable Desktop Bridge
                    </button>
                  )}
                  {selectedEntry.catalog.supportedAuthMethods.includes('android_intent') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleEnableBridgeMode(selectedEntry.catalog, 'android_intent')
                      }
                      className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300"
                    >
                      Enable Android Bridge
                    </button>
                  )}
                  {selectedEntry.catalog.supportedAuthMethods.includes('browser_automation') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleEnableBridgeMode(selectedEntry.catalog, 'browser_automation')
                      }
                      className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300"
                    >
                      Enable Web Session
                    </button>
                  )}
                </div>
              </div>

              {/* Granular App Permissions & Privacy Controls */}
              <div className="space-y-3">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  App Permissions &amp; Privacy Controls
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'canReadMessages', label: 'Read Messages' },
                      { key: 'canSendMessages', label: 'Send Messages' },
                      { key: 'canMonitorNotifications', label: 'Monitor Notifications' },
                      { key: 'canLaunchAndControl', label: 'Launch & Control' },
                    ] as const
                  ).map((perm) => {
                    const enabled = selectedEntry.record.permissions[perm.key];
                    return (
                      <button
                        key={perm.key}
                        type="button"
                        onClick={() =>
                          void handleTogglePermission(
                            selectedEntry.catalog,
                            selectedEntry.record,
                            perm.key
                          )
                        }
                        className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs transition-colors ${
                          enabled
                            ? 'bg-sky-500/10 border-sky-400/40 text-sky-100'
                            : 'bg-slate-950/70 border-slate-800 text-slate-400'
                        }`}
                      >
                        <span>{perm.label}</span>
                        <span className="font-mono text-[11px]">
                          {enabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs text-slate-400 mr-1">Privacy Mode:</span>
                  {(
                    [
                      { id: 'standard', label: 'Standard' },
                      { id: 'redacted_previews', label: 'Redacted Previews' },
                      { id: 'locked', label: 'Locked' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => void handlePrivacyChange(selectedEntry.catalog, mode.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono border ${
                        selectedEntry.record.privacyMode === mode.id
                          ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Confirmed Outbound Message Composer */}
              {['whatsapp', 'telegram', 'discord', 'messenger', 'slack'].includes(
                selectedEntry.catalog.appId
              ) && (
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                      <span>Authorized Message Composer</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Confirmation Required
                    </span>
                  </div>
                  <input
                    type="text"
                    value={composeRecipient}
                    onChange={(e) => setComposeRecipient(e.target.value)}
                    placeholder={
                      selectedEntry.catalog.appId === 'telegram'
                        ? 'Telegram Chat ID or @username'
                        : selectedEntry.catalog.appId === 'discord'
                        ? 'Discord Channel ID'
                        : 'Phone number (+country code) or recipient name'
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                  <textarea
                    rows={2}
                    value={composeText}
                    onChange={(e) => setComposeText(e.target.value)}
                    placeholder={`Message to send via ${selectedEntry.catalog.appName}...`}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 resize-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleRequestMessageSend(selectedEntry.catalog, selectedEntry.record)
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Review &amp; Confirm Send</span>
                  </button>
                </div>
              )}

              {/* Remove custom integration record */}
              {recordMap.has(selectedEntry.catalog.appId) && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void onDeleteAppIntegration(selectedEntry.catalog.appId)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 hover:text-rose-300"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Reset Integration Record</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: UNIFIED NOTIFICATION MONITOR */}
      {subTab === 'notifications' && (
        <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-slate-800/80 pb-4">
            <div>
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                {focusModeActive ? (
                  <BellOff className="w-4 h-4 text-amber-400" />
                ) : (
                  <Bell className="w-4 h-4 text-sky-400" />
                )}
                <span>Opt-In Notification Feed</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Reads only apps with Monitor Notifications permission enabled and respects Locked / Redacted privacy rules.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSyncWindowsNotifications()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-100"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                <span>Sync Windows Toasts</span>
              </button>
              {serverSessions?.sessions.telegram.connected && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFetchTelegramUpdates()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-100"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                  <span>Fetch Telegram Updates</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void onSaveAppNotification({
                    id: `android_notif_${Date.now()}`,
                    userId: uid || 'guest',
                    appId: 'whatsapp',
                    appName: 'WhatsApp',
                    sender: 'Alex',
                    title: 'New WhatsApp message from Alex',
                    preview: 'Hey Hasan, are we still on for the architecture review at 5 PM?',
                    sourcePlatform: 'android',
                    status: 'unread',
                    redacted: false,
                    receivedAt: new Date().toISOString(),
                    createdAt: new Date().toISOString(),
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-xs text-sky-200"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Test Android Notification</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNotifFilterApp('all')}
              className={`px-2.5 py-1 rounded text-[11px] font-mono border ${
                notifFilterApp === 'all'
                  ? 'bg-sky-500/15 border-sky-400/45 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              All ({appNotifications.length})
            </button>
            {['whatsapp', 'telegram', 'discord', 'messenger', 'google_workspace'].map((appId) => {
              const count = appNotifications.filter((n) => n.appId === appId).length;
              if (count === 0) return null;
              return (
                <button
                  key={appId}
                  type="button"
                  onClick={() => setNotifFilterApp(appId)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono border ${
                    notifFilterApp === appId
                      ? 'bg-sky-500/15 border-sky-400/45 text-sky-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {appId} ({count})
                </button>
              );
            })}
          </div>

          {visibleNotifications.length === 0 ? (
            <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-8 text-center text-xs text-slate-400">
              No notifications captured yet. Sync Windows Toasts, connect Telegram Bot Updates, or enable the Android NotificationListener service.
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleNotifications.map((item) => {
                const appPolicy = mergedApps.find((m) => m.catalog.appId === item.appId)?.record;
                const locked = appPolicy?.privacyMode === 'locked';
                const redacted =
                  locked || item.redacted || appPolicy?.privacyMode === 'redacted_previews';
                return (
                  <div
                    key={item.id}
                    className={`rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      item.status === 'unread'
                        ? 'bg-[#0a1628] border-sky-500/40'
                        : 'bg-slate-950/70 border-slate-800/90'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-white">{item.appName}</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-sky-300">{item.sender}</span>
                        <span className="text-slate-500">·</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {item.sourcePlatform} · {item.status}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-200">
                        {locked ? '[Hidden — App Locked by Privacy Controls]' : item.title}
                      </div>
                      <div className="text-xs text-slate-400 truncate">
                        {redacted ? '[Preview redacted by privacy settings]' : item.preview}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === 'unread' && (
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateAppNotificationStatus(item.id, { status: 'read' })
                          }
                          className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200"
                        >
                          Mark Read
                        </button>
                      )}
                      {!locked && ['whatsapp', 'telegram', 'discord'].includes(item.appId) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAppId(item.appId);
                            setComposeRecipient(item.sender.replace(/.*chat:([^)]+)\).*/, '$1'));
                            setSubTab('catalog');
                          }}
                          className="px-2.5 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] text-sky-200"
                        >
                          Reply
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateAppNotificationStatus(item.id, { status: 'dismissed' })
                        }
                        className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-400"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteAppNotification(item.id)}
                        className="p-1.5 rounded text-slate-500 hover:text-rose-300"
                        aria-label="Delete notification"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: WINDOWS COMPANION, ANDROID QUEUE & KOTLIN STARTER */}
      {subTab === 'devices' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Windows Desktop Discovery & Registration */}
            <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-sky-400" />
                  <span>Windows Desktop Bridge</span>
                </h3>
                <span
                  className={`text-[11px] font-mono ${
                    companionConnected ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {companionConnected ? 'Connected (ws://127.0.0.1:4849)' : 'Offline'}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Uses your local Node + Python Windows Agent to discover installed apps (Start Menu, PATH, URI handlers), control windows, and sync opt-in Windows Toast notifications.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleScanDesktopApps()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Scan Installed PC Apps</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSyncWindowsNotifications()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200"
                >
                  <Bell className="w-3.5 h-3.5 text-sky-400" />
                  <span>Read Windows Notifications</span>
                </button>
              </div>
            </div>

            {/* Android Companion Device Registration & Command Queue */}
            <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <MonitorSmartphone className="w-4 h-4 text-emerald-400" />
                  <span>Android Companion Bridge</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {companionDevices.length} paired device(s)
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Pairs an Android device signed into your Firebase account to listen for queued Intent commands and forward opt-in Android notifications.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={androidDeviceName}
                  onChange={(e) => setAndroidDeviceName(e.target.value)}
                  placeholder="Android Device Name"
                  className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date().toISOString();
                    void onSaveCompanionDevice({
                      id: 'android_primary',
                      userId: uid || 'guest',
                      name: androidDeviceName.trim() || 'Android Phone',
                      platform: 'android',
                      status: 'online',
                      installedAppsCount: 12,
                      notificationListenerEnabled: true,
                      lastSeenAt: now,
                      createdAt: now,
                      updatedAt: now,
                    });
                    setStatusNotice(`Registered Android device "${androidDeviceName.trim() || 'Android Phone'}".`);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs text-emerald-200 font-medium"
                >
                  Register Android Device
                </button>
              </div>

              {companionDevices.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {companionDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800 text-xs"
                    >
                      <div>
                        <span className="font-medium text-white">{dev.name}</span>
                        <span className="text-slate-500"> · </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {dev.platform} · {dev.installedAppsCount} apps
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> {dev.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Cross-Device Command Queue */}
          <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Cross-Device Command Queue</h3>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {deviceCommands.length} command(s)
              </span>
            </div>
            {deviceCommands.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                No queued Android or cross-device commands yet. Use "Queue Android Open" on any app card to test.
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {deviceCommands.map((cmd) => (
                  <div
                    key={cmd.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-950/80 border border-slate-800 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-medium text-slate-100 truncate">
                        {cmd.payloadSummary}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 truncate">
                        {cmd.targetPlatform} · {cmd.appId} · {cmd.status}
                        {cmd.deepLinkUri ? ` · ${cmd.deepLinkUri}` : ''}
                      </div>
                    </div>
                    {(cmd.status === 'queued' || cmd.status === 'executing') && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateDeviceCommandStatus(
                              cmd.id,
                              'completed',
                              'Confirmed executed on companion device'
                            )
                          }
                          className="px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-[11px] text-emerald-200"
                        >
                          Mark Done
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateDeviceCommandStatus(
                              cmd.id,
                              'failed',
                              'Cancelled or unreachable'
                            )
                          }
                          className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-400"
                        >
                          Fail
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Android Kotlin Starter Code Package */}
          <div className="rounded-xl border border-slate-800/90 bg-[#060c18] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-sky-400" />
                  <span>Android Kotlin Companion Starter Package</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Official Android NotificationListenerService + Intent Launcher bound to your Firebase user collections.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(ANDROID_KOTLIN_STARTER_FILES).map((fname) => (
                  <button
                    key={fname}
                    type="button"
                    onClick={() => setSelectedKotlinFile(fname)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono border ${
                      selectedKotlinFile === fname
                        ? 'bg-sky-500/15 border-sky-400/45 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {fname}
                  </button>
                ))}
              </div>
            </div>

            {activeKotlinFile && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{activeKotlinFile.description}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(activeKotlinFile.content);
                        setStatusNotice(`Copied ${activeKotlinFile.filename} to clipboard.`);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200"
                    >
                      <Clipboard className="w-3 h-3" /> Copy
                    </button>
                    <a
                      href={`/api/apps/android/starter/${encodeURIComponent(activeKotlinFile.filename)}`}
                      download={activeKotlinFile.filename}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] text-sky-200"
                    >
                      <Download className="w-3 h-3" /> Download
                    </a>
                  </div>
                </div>
                <pre className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-72">
                  {activeKotlinFile.content}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
