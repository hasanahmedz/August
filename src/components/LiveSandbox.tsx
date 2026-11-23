import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlarmClock,
  ArrowDown,
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Laptop,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Plus,
  Radar,
  Radio,
  RotateCcw,
  Send,
  Shield,
  ShieldAlert,
  Square,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AgenticStepItem,
  AiRoutingConfig,
  AppIntegrationRecord,
  AppNotificationEntry,
  AssistantConfig,
  AssistantMessage,
  AssistantSessionSnapshot,
  AssistantState,
  AugustOperatingModeId,
  AugustOperatingModeSpec,
  AugustPluginRecord,
  AugustSkillRegistryEntry,
  AutomationWorkflow,
  BrowserAutomationSnapshot,
  BugFixReport,
  CallLogEntry,
  CommandSectionId,
  CompanionDeviceRecord,
  ConnectedIntegrationItem,
  ContactEntry,
  CoreAvatarMode,
  CreativeAssetEntry,
  DesktopAwarenessState,
  DeviceCommandRecord,
  DisplayCaptureSupportStatus,
  ExecutionLogEntry,
  GeminiQuotaStatus,
  HardwareTelemetry,
  HomeAssistantEntity,
  HybridProviderId,
  HybridProviderRuntimeItem,
  HybridRouteResult,
  IncomingCallEvent,
  JarvisLogoState,
  KnowledgeChunkItem,
  KnowledgeCitation,
  KnowledgeDocItem,
  LlmProviderId,
  LlmProviderStatusItem,
  MapsPlaceItem,
  MapsRouteSummary,
  MemoryCategory,
  MonitorDisplayInfo,
  MonitorTopic,
  MonitorUpdateItem,
  MultiAgentRun,
  NewsBriefingItem,
  OcrCaptureOptions,
  PendingConfirmationAction,
  PendingMemoryProposal,
  ProactiveAlert,
  ProjectEntry,
  ScheduleKind,
  ScheduleRecurrence,
  ScheduledItem,
  ScreenCaptureProgressState,
  ScreenOcrSnapshot,
  ServerSystemMetrics,
  SkillDefinition,
  SkillVersionEntry,
  SpecialistAgentSpec,
  SystemDiagnosticReport,
  SystemTelemetry,
  TaskLifecycleState,
  TaskPriority,
  VoiceMood,
  WeatherBriefing,
} from '../types/assistant';
import { AUGUST_OPERATING_MODES } from '../data/augustModesConfig';
import { AUGUST_32_AGENTS } from '../data/augustAgentsCatalog';
import { AUGUST_AZ_SKILLS_CATALOG } from '../data/augustSkillsCatalog';
import {
  base64Int16ToAudioBuffer,
  float32ToInt16Base64,
  playStateCue,
  playTimerCompleteChime,
  playWakeChime,
} from '../utils/pcmAudio';
import { AgentVoiceSpeaker } from '../utils/agentVoicePlayer';
import {
  resolveActiveWakeEngine,
  startSpeechInterruptionMonitor,
  startWakeStandbyEngine,
  tryOneShotSpeechRecognition,
  type WakeStandbyController,
} from '../utils/wakeEngine';
import {
  attemptDirectLaunch,
  captureSingleScreenshot,
  createSubfolderInDirectory,
  DESKTOP_COMPANION_SCRIPT,
  DesktopCompanionBridge,
  detectDisplayCaptureSupport,
  isDisplayCapturePolicyError,
  listAndSearchDirectory,
  markDisplayCapturePolicyBlocked,
  pickAndReadLocalFile,
  pickDirectoryHandle,
  readBrowserTelemetry,
  resolveClientLaunchIntent,
  subscribeDisplayCaptureSupport,
  type LocalFileEntry,
} from '../utils/computerControl';
import { parseLocalCommand } from '../utils/commandParsers';
import { APP_INTEGRATION_CATALOG } from '../data/appCatalog';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspaceAccount,
} from '../services/firebase';
import { Jarvis3DCore } from './Jarvis3DCore';
import {
  JarvisSidePanels,
  type LeftPanelTab,
  type RightPanelTab,
} from './JarvisSidePanels';
import { SessionBackupModal } from './SessionBackupModal';
import {
  MapsIntelligenceCard,
  WeatherNewsBriefingCard,
} from './UniversalIntelligenceCards';
import { CommandSidebar } from './command-center/CommandSidebar';
import { CommandTopBar } from './command-center/CommandTopBar';
import { CommandCenterGrid } from './command-center/CommandCenterGrid';
import { CommandSectionViews } from './command-center/CommandSectionViews';
import { CommandVoiceBar } from './command-center/CommandVoiceBar';
import { CommandSearchModal } from './command-center/CommandSearchModal';

interface LiveSandboxProps {
  user: User | null;
  authLoading: boolean;
  cloudError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;

  messages: AssistantMessage[];
  state: AssistantState;
  config: AssistantConfig;
  pendingVoicePrompt: string | null;
  onConsumePendingPrompt: () => void;
  onSyncState: (nextState: AssistantState) => void;
  onRecordSpokenTurn: (
    speaker: 'user' | 'model',
    text: string,
    meta?: {
      aiMode?: AssistantConfig['aiMode'];
      memoriesUsed?: string[];
      citations?: KnowledgeCitation[];
      mood?: VoiceMood;
      scopeLabel?: AssistantMessage['scopeLabel'];
    }
  ) => void;
  onUpdateConfig: React.Dispatch<React.SetStateAction<AssistantConfig>>;
  onRestoreSession: (snapshot: AssistantSessionSnapshot) => void;

  onAddTask: (title: string, priority: TaskPriority, dueLabel?: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onAddOrUpdateMemory: (fact: {
    id?: string;
    key: string;
    value: string;
    category: MemoryCategory;
  }) => void;
  onDeleteMemory: (memoryId: string) => void;
  onClearAllMemories: () => void;
  onDeleteHistoryItem: (historyId: string) => void;
  onUpdateEnvironment: (patch: Partial<AssistantState['environment']>) => void;
  latestAlert?: ProactiveAlert | null;
  onDismissAlert?: () => void;

  schedules: ScheduledItem[];
  executionLogs: ExecutionLogEntry[];
  quotaStatus: GeminiQuotaStatus;
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestNotificationPermission: () => void;
  onCreateSchedule: (input: {
    kind: ScheduleKind;
    title: string;
    triggerAt: string;
    durationSeconds?: number;
    recurrence?: ScheduleRecurrence;
  }) => Promise<{ item: ScheduledItem; duplicate: boolean } | null>;
  onUpdateSchedule: (
    id: string,
    patch: {
      title?: string;
      triggerAt?: string;
      snoozeMinutes?: number;
      status?: ScheduledItem['status'];
      paused?: boolean;
      restart?: boolean;
    }
  ) => Promise<void>;
  onDeleteSchedule: (id: string) => Promise<void>;
  onSyncSchedulesFromServer: (items: ScheduledItem[]) => void;
  onUpdateQuotaStatus: (status: GeminiQuotaStatus) => void;
  onRecordExecutionLog: (entry: {
    command: string;
    intent: string;
    source: ExecutionLogEntry['source'];
    status: ExecutionLogEntry['status'];
    detail: string;
    verified: boolean;
  }) => void;
  onClearExecutionLogs: () => void;
  onDeliverAlert: (alert: ProactiveAlert) => void;

  // Internet Monitoring
  monitorTopics: MonitorTopic[];
  monitorUpdates: MonitorUpdateItem[];
  onCreateMonitor: (input: {
    query: string;
    officialOnly?: boolean;
    intervalMinutes?: number;
  }) => Promise<{
    topic: MonitorTopic;
    duplicate: boolean;
    initialUpdate?: MonitorUpdateItem | null;
  } | null>;
  onUpdateMonitor: (
    id: string,
    patch: { status?: 'active' | 'paused'; officialOnly?: boolean; intervalMinutes?: number }
  ) => Promise<void>;
  onDeleteMonitor: (id: string) => Promise<void>;
  onCheckMonitorNow: (id: string) => Promise<MonitorUpdateItem | null>;
  onPauseAllMonitors: () => Promise<void>;
  onResumeAllMonitors: () => Promise<void>;
  onSetOfficialOnlyMonitors: (officialOnly: boolean) => Promise<void>;

  // Browser Automation
  browserSnapshot: BrowserAutomationSnapshot;
  onExecuteBrowserAction: (req: {
    action: string;
    url?: string;
    engine?: 'google' | 'youtube' | 'bing' | 'duckduckgo';
    query?: string;
    resultIndex?: number;
    direction?: 'down' | 'up' | 'top' | 'bottom';
    targetText?: string;
    confirmedSensitive?: boolean;
  }) => Promise<{ ok: boolean; message: string; state: BrowserAutomationSnapshot }>;
  onAbortBrowserAction: () => Promise<void>;

  // Incoming Calls
  incomingCall: IncomingCallEvent | null;
  onUpdateIncomingCall: React.Dispatch<React.SetStateAction<IncomingCallEvent | null>>;
  onTriggerLocalIncomingCall: (callerName: string, appSource?: string) => void;

  // Universal Intelligence Connectors
  mapsApiKey: string;
  mapsQuotaExceeded: boolean;
  knowledgeDocs: KnowledgeDocItem[];
  knowledgeChunks: KnowledgeChunkItem[];
  knowledgeUploading: boolean;
  knowledgeError: string | null;
  onUploadKnowledgeFile: (file: File) => Promise<void>;
  onToggleKnowledgeDoc: (docId: string, enabled: boolean) => Promise<void>;
  onDeleteKnowledgeDoc: (docId: string) => Promise<void>;

  integrations: ConnectedIntegrationItem[];
  haConnected: boolean;
  haBaseUrl: string;
  haEntities: HomeAssistantEntity[];
  haBusy: boolean;
  haError: string | null;
  onConnectHomeAssistant: (baseUrl: string, token: string) => Promise<void>;
  onRefreshHomeAssistant: () => Promise<void>;
  onDisconnectHomeAssistant: () => Promise<void>;
  onToggleHomeAssistantEntity: (entity: HomeAssistantEntity) => Promise<void>;
  onCallHomeAssistantService: (params: {
    domain: string;
    service: string;
    entityId: string;
    data?: Record<string, unknown>;
  }) => Promise<{ ok: boolean; message: string }>;
  getAuthHeaders: () => Promise<Record<string, string>>;

  // Autonomous Studios, Personal Workspace & Calling Collections
  skills: SkillDefinition[];
  projects: ProjectEntry[];
  bugReports: BugFixReport[];
  creativeAssets: CreativeAssetEntry[];
  contacts: ContactEntry[];
  callLogs: CallLogEntry[];
  workflows: AutomationWorkflow[];
  agentRuns: MultiAgentRun[];
  onSaveSkill: (skill: SkillDefinition, isUpdate?: boolean) => Promise<void>;
  onSaveSkillVersion: (entry: SkillVersionEntry) => Promise<void>;
  onDeleteSkill: (skillId: string) => Promise<void>;
  onSaveProject: (project: ProjectEntry, isUpdate?: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onSaveBugReport: (report: BugFixReport, isUpdate?: boolean) => Promise<void>;
  onSaveCreativeAsset: (asset: Omit<CreativeAssetEntry, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteCreativeAsset: (assetId: string) => Promise<void>;
  onSaveContact: (contact: ContactEntry, isUpdate?: boolean) => Promise<void>;
  onDeleteContact: (contactId: string) => Promise<void>;
  onLogCall: (entry: CallLogEntry) => Promise<void>;
  onSaveWorkflow: (wf: AutomationWorkflow, isUpdate?: boolean) => Promise<void>;
  onDeleteWorkflow: (workflowId: string) => Promise<void>;
  onSaveAgentRun: (run: MultiAgentRun, isUpdate?: boolean) => Promise<void>;

  // App Integration Hub & Cross-Device Bridge
  appIntegrations: AppIntegrationRecord[];
  appNotifications: AppNotificationEntry[];
  companionDevices: CompanionDeviceRecord[];
  deviceCommands: DeviceCommandRecord[];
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
}

interface LaunchTarget {
  name: string;
  url: string;
  searchQuery?: string;
  popupBlocked?: boolean;
  launchedVia?: 'browser_tab' | 'companion' | 'blocked';
  copiedUrl?: boolean;
}

const WAKE_STORAGE_KEY = 'jarvis_wake_enabled_v1';

function detectResponseMood(
  responseText: string,
  userText: string,
  fallbackMood: VoiceMood = 'normal'
): VoiceMood {
  const combined = `${userText} ${responseText}`.toLowerCase();
  if (/\b(sorry|unfortunately|failed|offline|error|couldn't|unable|sad|apologize|দুঃখিত)\b/.test(combined)) {
    return 'sad';
  }
  if (/\b(warning|urgent|danger|security alert|critical|locked|unauthorized)\b/.test(combined)) {
    return 'angry';
  }
  if (/\b(good morning|good afternoon|good evening|welcome back|hello|hi|assalamu|কেমন আছেন)\b/.test(combined)) {
    return 'greeting';
  }
  if (/\b(congratulations|proud|well done|accomplished|completed|milestone|brilliant)\b/.test(combined)) {
    return 'proud';
  }
  if (/\b(great news|awesome|excited|fantastic|amazing|darun|দারুণ)\b/.test(combined)) {
    return 'excited';
  }
  if (/\b(briefing|report|deadline|diagnostic|audit|important)\b/.test(combined)) {
    return 'serious';
  }
  return fallbackMood;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function keywordOverlapScore(query: string, text: string, sectionLabel: string): number {
  const stopWords = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'about', 'into', 'your', 'does']);
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9\u0980-\u09ff]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  if (tokens.length === 0) return 0;
  const hay = `${sectionLabel} ${text}`.toLowerCase();
  let hits = 0;
  for (const t of tokens) {
    if (hay.includes(t)) hits += 1;
  }
  return hits / tokens.length;
}

async function searchKnowledgeVault(
  query: string,
  docs: KnowledgeDocItem[],
  chunks: KnowledgeChunkItem[],
  getAuthHeaders: () => Promise<Record<string, string>>
): Promise<{ citations: KnowledgeCitation[]; contextText: string; topScore: number }> {
  const enabledDocIds = new Set(docs.filter((d) => d.enabled).map((d) => d.id));
  const eligible = chunks.filter((c) => enabledDocIds.has(c.docId));
  if (eligible.length === 0) {
    return { citations: [], contextText: '', topScore: 0 };
  }

  let queryEmbedding: number[] = [];
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/knowledge/embed-query', {
      method: 'POST',
      headers,
      body: JSON.stringify({ query }),
    });
    if (res.ok) {
      const body = (await res.json()) as { embedding?: number[] };
      if (Array.isArray(body.embedding)) {
        queryEmbedding = body.embedding;
      }
    }
  } catch {
    // offline fallback uses lexical overlap
  }

  const scored = eligible
    .map((chunk) => {
      const kw = keywordOverlapScore(query, chunk.text, chunk.sectionLabel);
      const vec =
        queryEmbedding.length > 0 && chunk.embedding.length === queryEmbedding.length
          ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
          : 0;
      const score = queryEmbedding.length > 0 && chunk.embedding.length > 0 ? 0.72 * vec + 0.28 * kw : kw;
      return { chunk, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .filter((item) => item.score >= 0.18);

  const citations: KnowledgeCitation[] = scored.map(({ chunk, score }) => ({
    docId: chunk.docId,
    docName: chunk.docName,
    sectionLabel: chunk.sectionLabel,
    excerpt: chunk.text.slice(0, 260),
    score: Math.round(score * 100) / 100,
  }));

  const contextText = scored
    .map(
      ({ chunk }) =>
        `[${chunk.docName} · ${chunk.sectionLabel}]: ${chunk.text}`
    )
    .join('\n\n');

  return {
    citations,
    contextText,
    topScore: scored[0]?.score || 0,
  };
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatTimerHud(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const LiveSandbox: React.FC<LiveSandboxProps> = ({
  user,
  authLoading,
  cloudError,
  onSignIn,
  onSignOut,
  messages,
  state,
  config,
  pendingVoicePrompt,
  onConsumePendingPrompt,
  onSyncState,
  onRecordSpokenTurn,
  onUpdateConfig,
  onRestoreSession,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAddOrUpdateMemory,
  onDeleteMemory,
  onClearAllMemories,
  onDeleteHistoryItem,
  onUpdateEnvironment,
  latestAlert,
  onDismissAlert,
  schedules,
  executionLogs,
  quotaStatus,
  notificationPermission,
  onRequestNotificationPermission,
  onCreateSchedule,
  onUpdateSchedule,
  onDeleteSchedule,
  onSyncSchedulesFromServer,
  onUpdateQuotaStatus,
  onRecordExecutionLog,
  onClearExecutionLogs,
  onDeliverAlert,
  monitorTopics,
  monitorUpdates,
  onCreateMonitor,
  onUpdateMonitor,
  onDeleteMonitor,
  onCheckMonitorNow,
  onPauseAllMonitors,
  onResumeAllMonitors,
  onSetOfficialOnlyMonitors,
  browserSnapshot,
  onExecuteBrowserAction,
  onAbortBrowserAction,
  incomingCall,
  onUpdateIncomingCall,
  onTriggerLocalIncomingCall,
  mapsApiKey,
  mapsQuotaExceeded,
  knowledgeDocs,
  knowledgeChunks,
  knowledgeUploading,
  knowledgeError,
  onUploadKnowledgeFile,
  onToggleKnowledgeDoc,
  onDeleteKnowledgeDoc,
  integrations,
  haConnected,
  haBaseUrl,
  haEntities,
  haBusy,
  haError,
  onConnectHomeAssistant,
  onRefreshHomeAssistant,
  onDisconnectHomeAssistant,
  onToggleHomeAssistantEntity,
  onCallHomeAssistantService,
  getAuthHeaders,
  skills,
  projects,
  bugReports,
  creativeAssets,
  contacts,
  callLogs,
  workflows,
  agentRuns,
  onSaveSkill,
  onSaveSkillVersion,
  onDeleteSkill,
  onSaveProject,
  onDeleteProject,
  onSaveBugReport,
  onSaveCreativeAsset,
  onDeleteCreativeAsset,
  onSaveContact,
  onDeleteContact,
  onLogCall,
  onSaveWorkflow,
  onDeleteWorkflow,
  onSaveAgentRun,
  appIntegrations,
  appNotifications,
  companionDevices,
  deviceCommands,
  onSaveAppIntegration,
  onDeleteAppIntegration,
  onSaveAppNotification,
  onUpdateAppNotificationStatus,
  onDeleteAppNotification,
  onSaveCompanionDevice,
  onQueueDeviceCommand,
  onUpdateDeviceCommandStatus,
}) => {
  const [activeCommandSection, setActiveCommandSection] =
    useState<CommandSectionId>('command_center');
  const [toolsInitialSubTab, setToolsInitialSubTab] = useState<
    'skills' | 'apps' | 'calls' | 'smarthome' | 'public_apis'
  >('skills');
  const [commandSearchOpen, setCommandSearchOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showLegacySidePanels, setShowLegacySidePanels] = useState(false);
  const [avatarMode, setAvatarMode] = useState<CoreAvatarMode>(() => {
    try {
      const saved = localStorage.getItem('jarvis_avatar_mode_v1');
      return saved === 'character' ? 'character' : 'orb';
    } catch {
      return 'orb';
    }
  });

  const [wakeEnabled, setWakeEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(WAKE_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const [coreState, setCoreState] = useState<JarvisLogoState>('idle');
  const [taskState, setTaskState] = useState<TaskLifecycleState>('IDLE');
  const [commandInput, setCommandInput] = useState('');
  const [needsUserGesture, setNeedsUserGesture] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);

  // Adaptive context, timer HUD ticker, and modes
  const [hudNowMs, setHudNowMs] = useState<number>(() => Date.now());
  const [selectedTimerId, setSelectedTimerId] = useState<string | null>(null);
  const [userSleepMode, setUserSleepMode] = useState(false);
  const [careModeActive, setCareModeActive] = useState(false);
  const [recentCompletedFlash, setRecentCompletedFlash] = useState(false);
  const [desktopContext, setDesktopContext] = useState<DesktopAwarenessState>({
    enabled: Boolean(config.desktopAwarenessEnabled),
    activeApp: '',
    windowTitle: '',
    activity: 'idle',
    doNotDisturb: false,
    source: 'offline',
    updatedAt: new Date().toISOString(),
  });
  const [queuedAlerts, setQueuedAlerts] = useState<ProactiveAlert[]>([]);
  const [showBrowserHud, setShowBrowserHud] = useState(false);

  // Collapsible side panels & cinematic mode
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [activeLeftTab, setActiveLeftTab] = useState<LeftPanelTab>('alarms');
  const [activeRightTab, setActiveRightTab] = useState<RightPanelTab>('system');
  const [cinematicMode, setCinematicMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Subtitles, memory attribution, launch cards, approvals & screen capture
  const [userSubtitle, setUserSubtitle] = useState('');
  const [jarvisSubtitle, setJarvisSubtitle] = useState('');
  const [lastMemoriesUsed, setLastMemoriesUsed] = useState<string[]>([]);
  const [pendingProposals, setPendingProposals] = useState<PendingMemoryProposal[]>([]);
  const [launchTarget, setLaunchTarget] = useState<LaunchTarget | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmationAction | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<{
    dataUrl: string;
    width: number;
    height: number;
    analysis?: string;
    analyzing?: boolean;
  } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [toolProgressText, setToolProgressText] = useState<string | null>(null);
  const [voicePipelineMode, setVoicePipelineMode] = useState<'live' | 'fallback'>('live');
  const [isFallbackRecording, setIsFallbackRecording] = useState(false);
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [, setAnalyserRevision] = useState(0);

  // Universal Intelligence cards & PC Vision state
  const [weatherCard, setWeatherCard] = useState<WeatherBriefing | null>(null);
  const [newsCard, setNewsCard] = useState<{
    topic: string;
    summary: string;
    items: NewsBriefingItem[];
    fetchedAt: string;
  } | null>(null);
  const [mapsPlaces, setMapsPlaces] = useState<MapsPlaceItem[]>([]);
  const [mapsRoute, setMapsRoute] = useState<MapsRouteSummary | null>(null);
  const [showMapsCard, setShowMapsCard] = useState(false);
  const [activeCitations, setActiveCitations] = useState<KnowledgeCitation[]>([]);
  const [activeScopeLabel, setActiveScopeLabel] =
    useState<AssistantMessage['scopeLabel'] | null>(null);
  const [pcHardwareTelemetry, setPcHardwareTelemetry] = useState<HardwareTelemetry | null>(null);
  const [screenOcrSnapshot, setScreenOcrSnapshot] = useState<ScreenOcrSnapshot | null>(null);
  const [agenticSteps, setAgenticSteps] = useState<AgenticStepItem[]>([]);
  const [displayCaptureSupport, setDisplayCaptureSupport] =
    useState<DisplayCaptureSupportStatus>(() => detectDisplayCaptureSupport());
  const [screenCaptureProgress, setScreenCaptureProgress] =
    useState<ScreenCaptureProgressState | null>(null);
  const [availableMonitors, setAvailableMonitors] = useState<MonitorDisplayInfo[]>([]);
  const [openWindows, setOpenWindows] = useState<Array<{ title: string; hwnd?: number }>>([]);
  const [ocrOptions, setOcrOptions] = useState<OcrCaptureOptions>({
    targetMode: 'primary',
    monitorIndex: 1,
    language: 'en+bn',
    preprocess: 'auto',
    retentionSeconds: 0,
    allowExternalVision: false,
  });
  const ocrOptionsRef = useRef<OcrCaptureOptions>(ocrOptions);
  ocrOptionsRef.current = ocrOptions;
  const [llmProviders, setLlmProviders] = useState<LlmProviderStatusItem[]>([]);
  const [routingConfig, setRoutingConfig] = useState<AiRoutingConfig>({
    strategy: 'role_auto',
    manualProvider: 'gemini',
    autoFailover: true,
    autoModelSwitch: true,
    roleAssignments: {
      primary: 'gemini',
      secondary: 'openai',
      fast: 'groq',
      reasoning: 'claude',
      gateway: 'openrouter',
      local: 'ollama',
    },
    failoverOrder: ['gemini', 'openai', 'groq', 'claude', 'openrouter', 'ollama'],
  });
  const [serverMetrics, setServerMetrics] = useState<ServerSystemMetrics | null>(null);
  const [activeModeId, setActiveModeId] = useState<AugustOperatingModeId>(
    config.operatingModeId || 'hybrid'
  );
  const [operatingModes, setOperatingModes] = useState<AugustOperatingModeSpec[]>(
    AUGUST_OPERATING_MODES
  );
  const [hybridProviders, setHybridProviders] = useState<HybridProviderRuntimeItem[]>([]);
  const [azSkills, setAzSkills] = useState<AugustSkillRegistryEntry[]>(AUGUST_AZ_SKILLS_CATALOG);
  const [agents32, setAgents32] = useState<SpecialistAgentSpec[]>(AUGUST_32_AGENTS);
  const [corePlugins, setCorePlugins] = useState<AugustPluginRecord[]>([]);
  const [diagnosticsReport, setDiagnosticsReport] = useState<SystemDiagnosticReport | null>(null);

  useEffect(() => {
    return subscribeDisplayCaptureSupport((status) => {
      setDisplayCaptureSupport(status);
    });
  }, []);

  const fetchLlmStatus = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/llm/status${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const body = (await res.json()) as {
        providers?: LlmProviderStatusItem[];
        routingConfig?: AiRoutingConfig;
      };
      if (Array.isArray(body.providers)) {
        setLlmProviders(body.providers);
      }
      if (body.routingConfig) {
        setRoutingConfig(body.routingConfig);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchServerMetrics = useCallback(async () => {
    try {
      const res = await fetch('/api/system/metrics');
      if (!res.ok) return;
      const body = (await res.json()) as {
        metrics?: ServerSystemMetrics;
      } & Partial<ServerSystemMetrics>;
      const metrics = body.metrics || body;
      if (typeof metrics.cpuPercent === 'number') {
        setServerMetrics(metrics as ServerSystemMetrics);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchCoreOverview = useCallback(async (companionOnline = false) => {
    try {
      const res = await fetch(`/api/core/overview?companion=${companionOnline ? '1' : '0'}`);
      if (!res.ok) return;
      const body = (await res.json()) as {
        ok?: boolean;
        activeModeId?: AugustOperatingModeId;
        modes?: AugustOperatingModeSpec[];
        providers?: HybridProviderRuntimeItem[];
        agents?: SpecialistAgentSpec[];
        skills?: AugustSkillRegistryEntry[];
        plugins?: AugustPluginRecord[];
        diagnostics?: SystemDiagnosticReport;
      };
      if (body.activeModeId) setActiveModeId(body.activeModeId);
      if (Array.isArray(body.modes)) setOperatingModes(body.modes);
      if (Array.isArray(body.providers)) setHybridProviders(body.providers);
      if (Array.isArray(body.agents)) setAgents32(body.agents);
      if (Array.isArray(body.skills)) setAzSkills(body.skills);
      if (Array.isArray(body.plugins)) setCorePlugins(body.plugins);
      if (body.diagnostics) setDiagnosticsReport(body.diagnostics);
    } catch {
      // non-fatal
    }
  }, []);

  const handleSwitchOperatingMode = useCallback(
    async (modeId: AugustOperatingModeId) => {
      try {
        const res = await fetch('/api/core/mode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modeId }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          activeModeId?: AugustOperatingModeId;
          mode?: AugustOperatingModeSpec;
        };
        if (data.ok && data.activeModeId) {
          setActiveModeId(data.activeModeId);
          if (data.mode) {
            onUpdateConfig((prev) => ({
              ...prev,
              operatingModeId: data.activeModeId,
              aiMode: data.mode!.mappedAiMode,
            }));
          }
          void fetchCoreOverview();
        }
      } catch {
        // non-fatal
      }
    },
    [fetchCoreOverview, onUpdateConfig]
  );

  const handleRefreshHybridProviders = useCallback(async (live: boolean) => {
    try {
      const res = await fetch(`/api/core/providers?live=${live ? '1' : '0'}`);
      if (!res.ok) return;
      const body = (await res.json()) as { providers?: HybridProviderRuntimeItem[] };
      if (Array.isArray(body.providers)) setHybridProviders(body.providers);
    } catch {
      // non-fatal
    }
  }, []);

  const handleToggleHybridProvider = useCallback(
    async (providerId: HybridProviderId, enabled: boolean) => {
      try {
        const res = await fetch(`/api/core/providers/${encodeURIComponent(providerId)}/toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        });
        const body = (await res.json()) as { providers?: HybridProviderRuntimeItem[] };
        if (Array.isArray(body.providers)) setHybridProviders(body.providers);
      } catch {
        // non-fatal
      }
    },
    []
  );

  const handleTestHybridProvider = useCallback(async (providerId: HybridProviderId) => {
    try {
      const res = await fetch(`/api/core/providers/${encodeURIComponent(providerId)}/test`, {
        method: 'POST',
      });
      const body = (await res.json()) as { providers?: HybridProviderRuntimeItem[] };
      if (Array.isArray(body.providers)) setHybridProviders(body.providers);
    } catch {
      // non-fatal
    }
  }, []);

  const handleRouteHybridPrompt = useCallback(
    async (prompt: string, preferredProvider?: HybridProviderId): Promise<HybridRouteResult | null> => {
      try {
        const res = await fetch('/api/core/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, preferredProvider, modeId: activeModeId }),
        });
        const body = (await res.json()) as HybridRouteResult & {
          providers?: HybridProviderRuntimeItem[];
        };
        if (Array.isArray(body.providers)) setHybridProviders(body.providers);
        return body;
      } catch {
        return null;
      }
    },
    [activeModeId]
  );

  const handleToggleCorePlugin = useCallback(async (pluginId: string, enabled: boolean) => {
    try {
      const res = await fetch(`/api/core/plugins/${encodeURIComponent(pluginId)}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const body = (await res.json()) as { plugins?: AugustPluginRecord[] };
      if (Array.isArray(body.plugins)) setCorePlugins(body.plugins);
    } catch {
      // non-fatal
    }
  }, []);

  const handleConnectProvider = useCallback(
    async (
      providerId: LlmProviderId,
      payload: { apiKey?: string; baseUrl?: string; model?: string; useEnv?: boolean }
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch(
          `/api/integrations/providers/${encodeURIComponent(providerId)}/connect`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );
        const body = (await res.json()) as {
          ok?: boolean;
          providers?: LlmProviderStatusItem[];
          error?: string;
        };
        if (Array.isArray(body.providers)) setLlmProviders(body.providers);
        void handleRefreshHybridProviders(false);
        return { ok: Boolean(body.ok), error: body.error };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to connect provider.',
        };
      }
    },
    [handleRefreshHybridProviders]
  );

  const handleDisconnectProvider = useCallback(
    async (providerId: LlmProviderId) => {
      try {
        const res = await fetch(
          `/api/integrations/providers/${encodeURIComponent(providerId)}/disconnect`,
          { method: 'POST' }
        );
        const body = (await res.json()) as { providers?: LlmProviderStatusItem[] };
        if (Array.isArray(body.providers)) setLlmProviders(body.providers);
        void handleRefreshHybridProviders(false);
      } catch {
        // non-fatal
      }
    },
    [handleRefreshHybridProviders]
  );

  const handleTestProvider = useCallback(
    async (providerId: LlmProviderId) => {
      try {
        const res = await fetch(
          `/api/integrations/providers/${encodeURIComponent(providerId)}/test`,
          { method: 'POST' }
        );
        const body = (await res.json()) as { providers?: LlmProviderStatusItem[] };
        if (Array.isArray(body.providers)) setLlmProviders(body.providers);
        void handleRefreshHybridProviders(false);
      } catch {
        // non-fatal
      }
    },
    [handleRefreshHybridProviders]
  );

  const handleSelectProviderModel = useCallback(
    async (providerId: LlmProviderId, model: string) => {
      try {
        const res = await fetch(
          `/api/integrations/providers/${encodeURIComponent(providerId)}/model`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
          }
        );
        const body = (await res.json()) as { providers?: LlmProviderStatusItem[] };
        if (Array.isArray(body.providers)) setLlmProviders(body.providers);
        void handleRefreshHybridProviders(false);
      } catch {
        // non-fatal
      }
    },
    [handleRefreshHybridProviders]
  );

  const handleSelectHybridProviderModel = useCallback(
    async (providerId: HybridProviderId, model: string) => {
      if (providerId === 'local_deterministic') return;
      await handleSelectProviderModel(providerId as LlmProviderId, model);
    },
    [handleSelectProviderModel]
  );

  const handleUpdateRoutingConfig = useCallback(async (patch: Partial<AiRoutingConfig>) => {
    try {
      const res = await fetch('/api/integrations/routing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const body = (await res.json()) as { ok?: boolean; routingConfig?: AiRoutingConfig };
      if (body.ok && body.routingConfig) {
        setRoutingConfig(body.routingConfig);
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchLlmStatus();
    void fetchServerMetrics();
    void fetchCoreOverview();
    const llmId = window.setInterval(() => void fetchLlmStatus(true), 30_000);
    const sysId = window.setInterval(() => void fetchServerMetrics(), 10_000);
    return () => {
      window.clearInterval(llmId);
      window.clearInterval(sysId);
    };
  }, [fetchLlmStatus, fetchServerMetrics, fetchCoreOverview]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Computer Control local folder & telemetry
  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const [selectedFolderName, setSelectedFolderName] = useState<string | null>(null);
  const [folderEntries, setFolderEntries] = useState<LocalFileEntry[]>([]);
  const companionRef = useRef<DesktopCompanionBridge | null>(null);
  const [companionBridgeState, setCompanionBridgeState] = useState<DesktopCompanionBridge>(
    () => new DesktopCompanionBridge(config.companionUrl || 'ws://127.0.0.1:4849', () => {})
  );

  const [telemetry, setTelemetry] = useState<SystemTelemetry>(() => ({
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    micPermission: 'unknown',
    companionConnected: false,
    companionState: 'offline',
    companionDiagnostic: 'Initializing local Desktop Companion probe...',
    companionEndpoint: config.companionUrl || 'ws://127.0.0.1:4849',
    crossOriginIsolated:
      typeof window !== 'undefined' ? Boolean(window.crossOriginIsolated) : false,
    activeWakeEngineLabel: resolveActiveWakeEngine(
      config.wakeEngine,
      config.picovoiceAccessKey
    ).label,
  }));

  // Audio, wake & WebSocket refs
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wakeControllerRef = useRef<WakeStandbyController | null>(null);
  const interruptionStopRef = useRef<{ stop: () => void } | null>(null);
  const agentSpeakerRef = useRef<AgentVoiceSpeaker | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<Blob[]>([]);
  const fallbackSilenceTimerRef = useRef<number | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const fallbackAnalyserRef = useRef<AnalyserNode | null>(null);
  const standbyAnalyserRef = useRef<AnalyserNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const handledAlertIdRef = useRef<string | null>(null);

  const standbyReturnTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<boolean>(false);
  const isMutedRef = useRef<boolean>(false);
  const wakeEnabledRef = useRef<boolean>(wakeEnabled);
  const coreStateRef = useRef<JarvisLogoState>('idle');
  const singleCommandModeRef = useRef<boolean>(!config.continuousMode);
  const modelRespondedRef = useRef<boolean>(false);
  const turnCompletedRef = useRef<boolean>(false);
  const interactionIdleRef = useRef<boolean>(false);

  const userTranscriptRef = useRef<string>('');
  const jarvisTranscriptRef = useRef<string>('');
  const memoriesUsedRef = useRef<string[]>([]);
  const lastUserCommandRef = useRef<string>('');
  const turnLaunchDispatchedRef = useRef<boolean>(false);
  const midTurnRecoveryLockRef = useRef<boolean>(false);
  const lastExecutedCmdRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const schedulesRef = useRef(schedules);
  schedulesRef.current = schedules;
  const quotaStatusRef = useRef(quotaStatus);
  quotaStatusRef.current = quotaStatus;
  const monitorTopicsRef = useRef(monitorTopics);
  monitorTopicsRef.current = monitorTopics;
  const monitorUpdatesRef = useRef(monitorUpdates);
  monitorUpdatesRef.current = monitorUpdates;
  const incomingCallRef = useRef(incomingCall);
  incomingCallRef.current = incomingCall;
  const desktopContextRef = useRef(desktopContext);
  desktopContextRef.current = desktopContext;

  const stateRef = useRef(state);
  stateRef.current = state;
  const configRef = useRef(config);
  configRef.current = config;
  const knowledgeDocsRef = useRef(knowledgeDocs);
  knowledgeDocsRef.current = knowledgeDocs;
  const knowledgeChunksRef = useRef(knowledgeChunks);
  knowledgeChunksRef.current = knowledgeChunks;
  const haConnectedRef = useRef(haConnected);
  haConnectedRef.current = haConnected;
  const haEntitiesRef = useRef(haEntities);
  haEntitiesRef.current = haEntities;
  const getAuthHeadersRef = useRef(getAuthHeaders);
  getAuthHeadersRef.current = getAuthHeaders;
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const skillsRef = useRef(skills);
  skillsRef.current = skills;
  const onLogCallRef = useRef(onLogCall);
  onLogCallRef.current = onLogCall;
  const appIntegrationsRef = useRef(appIntegrations);
  appIntegrationsRef.current = appIntegrations;
  const appNotificationsRef = useRef(appNotifications);
  appNotificationsRef.current = appNotifications;
  const onSaveAppIntegrationRef = useRef(onSaveAppIntegration);
  onSaveAppIntegrationRef.current = onSaveAppIntegration;
  const onQueueDeviceCommandRef = useRef(onQueueDeviceCommand);
  onQueueDeviceCommandRef.current = onQueueDeviceCommand;

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_avatar_mode_v1', avatarMode);
    } catch {
      // ignore
    }
  }, [avatarMode]);

  useEffect(() => {
    wakeEnabledRef.current = wakeEnabled;
    try {
      localStorage.setItem(WAKE_STORAGE_KEY, String(wakeEnabled));
    } catch {
      // ignore
    }
  }, [wakeEnabled]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    coreStateRef.current = coreState;
  }, [coreState]);

  useEffect(() => {
    singleCommandModeRef.current = !config.continuousMode;
  }, [config.continuousMode]);

  useEffect(() => {
    if (
      outputGainRef.current &&
      outputAudioCtxRef.current &&
      outputAudioCtxRef.current.state !== 'closed'
    ) {
      outputGainRef.current.gain.setValueAtTime(
        Math.max(0, Math.min(1, config.voiceVolume)),
        outputAudioCtxRef.current.currentTime
      );
    }
    agentSpeakerRef.current?.updateVolume(config.voiceVolume);
  }, [config.voiceVolume]);

  const getAgentSpeaker = useCallback(() => {
    if (!agentSpeakerRef.current) {
      agentSpeakerRef.current = new AgentVoiceSpeaker();
    }
    return agentSpeakerRef.current;
  }, []);

  // Refresh browser telemetry periodically and on wake engine changes
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const stats = await readBrowserTelemetry();
      if (!active) return;
      const engineMeta = resolveActiveWakeEngine(
        config.wakeEngine,
        config.picovoiceAccessKey
      );
      setTelemetry((prev) => ({
        ...prev,
        online: navigator.onLine,
        micPermission: stats.micPermission,
        batteryLevel: stats.batteryLevel,
        batteryCharging: stats.batteryCharging,
        storageUsedMb: stats.storageUsedMb,
        storageQuotaMb: stats.storageQuotaMb,
        hardwareThreads: stats.hardwareThreads,
        companionEndpoint: config.companionUrl || 'ws://127.0.0.1:4849',
        activeWakeEngineLabel:
          wakeControllerRef.current?.engineLabel || engineMeta.label,
      }));
    };
    void refresh();
    const id = window.setInterval(() => void refresh(), 25000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [config.wakeEngine, config.picovoiceAccessKey, config.companionUrl]);

  // Desktop Companion WebSocket initialization + auto-connect + heartbeat & desktop_context listener
  useEffect(() => {
    const endpoint = config.companionUrl || 'ws://127.0.0.1:4849';
    const bridge = new DesktopCompanionBridge(
      endpoint,
      (connected) => {
        setTelemetry((prev) => ({
          ...prev,
          companionConnected: connected,
          pythonAgentConnected: connected ? prev.pythonAgentConnected : false,
        }));
        if (connected) {
          if (configRef.current.desktopAwarenessEnabled) {
            void bridge.sendCommand('desktop_awareness_toggle', { enabled: true });
          }
          void bridge.getHardwareTelemetry().then((res) => {
            if (res.ok && res.data) {
              const hw = res.data as unknown as HardwareTelemetry;
              setPcHardwareTelemetry(hw);
              setTelemetry((prev) => ({
                ...prev,
                pythonAgentConnected: Boolean(hw.pythonAgentReady),
              }));
            }
          });
          void bridge.listMonitors().then((res) => {
            const raw = res.data?.monitors;
            if (res.ok && Array.isArray(raw)) {
              setAvailableMonitors(raw as MonitorDisplayInfo[]);
            }
          });
          void bridge.sendCommand('companion_list_windows', {}).then((res) => {
            const wins = res.data?.windows;
            if (res.ok && Array.isArray(wins)) {
              setOpenWindows(
                wins
                  .filter((w): w is { title: string; hwnd?: number } => Boolean(w && typeof (w as { title?: unknown }).title === 'string'))
                  .slice(0, 40)
              );
            }
          });
          void bridge.checkDevTools().then((res) => {
            if (!res.ok || !res.data) return;
            void fetch('/api/integrations/companion-sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                companionConnected: true,
                deviceId: bridge.getDeviceId(),
                devTools: res.data.devTools,
                ollama: res.data.ollama,
              }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((body: { providers?: LlmProviderStatusItem[] } | null) => {
                if (body && Array.isArray(body.providers)) {
                  setLlmProviders(body.providers);
                  void handleRefreshHybridProviders(false);
                }
              })
              .catch(() => {});
          });
        } else {
          void fetch('/api/integrations/companion-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ companionConnected: false }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((body: { providers?: LlmProviderStatusItem[] } | null) => {
              if (body && Array.isArray(body.providers)) {
                setLlmProviders(body.providers);
                void handleRefreshHybridProviders(false);
              }
            })
            .catch(() => {});
        }
      },
      (eventName, payload) => {
        if (eventName === 'schedule_due') {
          const alertData = (payload.alert as Record<string, unknown>) || payload;
          const id = String(alertData.id || `cmp_alert_${Date.now()}`);
          const title = String(alertData.title || 'Scheduled Reminder');
          const kindRaw = String(alertData.kind || 'reminder');
          const kind =
            kindRaw === 'alarm' || kindRaw === 'timer' ? kindRaw : 'reminder';
          onDeliverAlert({
            id: `cmp_${id}`,
            scheduleId: id,
            title: `${kind === 'alarm' ? 'Alarm' : 'Reminder'}: ${title}`,
            spokenText: `Sir, your ${kind} for ${title} is due.`,
            kind,
            createdAt: new Date().toISOString(),
          });
        } else if (eventName === 'desktop_context' && configRef.current.desktopAwarenessEnabled) {
          const actRaw = String(payload.activity || 'desktop');
          const activity: DesktopAwarenessState['activity'] =
            actRaw === 'gaming' ||
            actRaw === 'video' ||
            actRaw === 'browser' ||
            actRaw === 'call' ||
            actRaw === 'dnd' ||
            actRaw === 'idle'
              ? actRaw
              : 'desktop';
          setDesktopContext({
            enabled: true,
            activeApp: String(payload.activeApp || 'Desktop'),
            windowTitle: String(payload.windowTitle || ''),
            activity,
            doNotDisturb: Boolean(payload.doNotDisturb),
            source: 'companion',
            updatedAt: String(payload.updatedAt || new Date().toISOString()),
          });
        } else if (eventName === 'incoming_call') {
          onTriggerLocalIncomingCall(
            String(payload.callerName || 'Unknown Caller'),
            String(payload.appSource || 'Phone Companion')
          );
        }
      },
      (snap) => {
        setTelemetry((prev) => ({
          ...prev,
          companionConnected: snap.connected,
          companionState: snap.status,
          companionDiagnostic: snap.diagnostic,
          companionLatencyMs: snap.latencyMs,
          companionDeviceId: snap.deviceId,
          companionLastHeartbeatAt: snap.lastHeartbeatAt,
          pythonAgentConnected: snap.connected
            ? snap.pythonAgentReady ?? prev.pythonAgentConnected
            : false,
        }));
      }
    );
    bridge.enableAutoConnect(true);
    companionRef.current = bridge;
    setCompanionBridgeState(bridge);
    void bridge.connect(endpoint, configRef.current.companionPairingToken);
    return () => {
      bridge.enableAutoConnect(false);
      bridge.disconnect(true);
      if (companionRef.current === bridge) {
        companionRef.current = null;
      }
    };
  }, [config.companionUrl, onDeliverAlert, onTriggerLocalIncomingCall]);

  useEffect(() => {
    companionRef.current?.setPairingToken(config.companionPairingToken);
  }, [config.companionPairingToken]);

  // Keep Desktop Companion synced with persistent schedules so alarms work if browser closes
  useEffect(() => {
    if (!telemetry.companionConnected || !companionRef.current?.connected) return;
    void companionRef.current
      .sendCommand('companion_sync_schedules', { items: schedules })
      .catch(() => {});
  }, [telemetry.companionConnected, schedules]);

  // 1-second timestamp ticker for accurate floating Timer HUDs
  useEffect(() => {
    const id = window.setInterval(() => setHudNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-open floating Browser HUD when Playwright/browser automation runs or requests confirmation
  useEffect(() => {
    if (
      browserSnapshot.status === 'running' ||
      browserSnapshot.status === 'awaiting_confirmation'
    ) {
      setShowBrowserHud(true);
    } else if (browserSnapshot.status === 'idle') {
      setShowBrowserHud(false);
    }
  }, [browserSnapshot.status]);

  // Track Fullscreen API state
  useEffect(() => {
    const handleFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const isLiveConnected =
    coreState === 'waking' ||
    coreState === 'listening' ||
    coreState === 'thinking' ||
    coreState === 'speaking';

  // Active Live elapsed timer
  useEffect(() => {
    if (!isLiveConnected || coreState === 'waking') {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLiveConnected, coreState]);

  const clearReturnToStandbyTimer = useCallback(() => {
    if (standbyReturnTimerRef.current !== null) {
      window.clearTimeout(standbyReturnTimerRef.current);
      standbyReturnTimerRef.current = null;
    }
  }, []);

  const stopQueuedOutputAudio = useCallback(() => {
    activeSourcesRef.current.forEach((source) => {
      try {
        source.stop();
      } catch {
        // already stopped
      }
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const stopFallbackRecorder = useCallback(() => {
    if (fallbackSilenceTimerRef.current !== null) {
      window.clearTimeout(fallbackSilenceTimerRef.current);
      fallbackSilenceTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.onstop = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
    fallbackChunksRef.current = [];
    setIsFallbackRecording(false);
  }, []);

  const stopWakeStandby = useCallback(async () => {
    if (wakeControllerRef.current) {
      const ctrl = wakeControllerRef.current;
      wakeControllerRef.current = null;
      await ctrl.stop();
    }
    standbyAnalyserRef.current = null;
  }, []);

  const cleanupLiveSession = useCallback(() => {
    clearReturnToStandbyTimer();
    stopQueuedOutputAudio();
    stopFallbackRecorder();
    setToolProgressText(null);

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
      inputAnalyserRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
      outputGainRef.current = null;
      outputAnalyserRef.current = null;
    }

    if (wsRef.current) {
      const socket = wsRef.current;
      wsRef.current = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }

    setIsMuted(false);
    isMutedRef.current = false;
    setAnalyserRevision((r) => r + 1);
  }, [clearReturnToStandbyTimer, stopFallbackRecorder, stopQueuedOutputAudio]);

  // Sync live state changes to active server session
  useEffect(() => {
    if (
      isLiveConnected &&
      coreState !== 'waking' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ type: 'state_update', state }));
    }
  }, [state, isLiveConnected, coreState]);

  const armWakeStandbyRef = useRef<(isAutoAttempt: boolean) => Promise<void>>(
    async () => {}
  );

  const returnToStandbyOrIdle = useCallback(() => {
    if (userTranscriptRef.current.trim()) {
      onRecordSpokenTurn('user', userTranscriptRef.current.trim(), {
        aiMode: configRef.current.aiMode,
        memoriesUsed: memoriesUsedRef.current,
      });
    }
    if (jarvisTranscriptRef.current.trim()) {
      onRecordSpokenTurn('model', jarvisTranscriptRef.current.trim(), {
        aiMode: configRef.current.aiMode,
      });
    }
    cleanupLiveSession();

    const engineMeta = resolveActiveWakeEngine(
      configRef.current.wakeEngine,
      configRef.current.picovoiceAccessKey
    );

    if (wakeEnabledRef.current && engineMeta.type !== 'manual_only') {
      setCoreState('standby');
      void armWakeStandbyRef.current(false);
    } else {
      setCoreState('idle');
    }
  }, [cleanupLiveSession, onRecordSpokenTurn]);

  const scheduleSingleCommandReturnCheck = useCallback(() => {
    if (!singleCommandModeRef.current || !wakeEnabledRef.current) return;
    if (!modelRespondedRef.current) return;
    if (activeSourcesRef.current.size > 0) return;
    if (!turnCompletedRef.current && !interactionIdleRef.current) return;

    clearReturnToStandbyTimer();
    standbyReturnTimerRef.current = window.setTimeout(() => {
      standbyReturnTimerRef.current = null;
      if (
        activeSourcesRef.current.size === 0 &&
        coreStateRef.current !== 'standby' &&
        coreStateRef.current !== 'idle' &&
        coreStateRef.current !== 'disconnected'
      ) {
        returnToStandbyOrIdle();
      }
    }, 900);
  }, [clearReturnToStandbyTimer, returnToStandbyOrIdle]);

  const playPcmChunk = useCallback(
    (base64Audio: string) => {
      const ctx = outputAudioCtxRef.current;
      const gainNode = outputGainRef.current;
      if (!ctx || !gainNode || ctx.state === 'closed') return;

      const scheduleChunk = () => {
        if (!outputAudioCtxRef.current || !outputGainRef.current || ctx.state === 'closed') {
          return;
        }
        clearReturnToStandbyTimer();
        setToolProgressText(null);
        modelRespondedRef.current = true;

        const buffer = base64Int16ToAudioBuffer(base64Audio, ctx);
        const source = ctx.createBufferSource();
        source.buffer = buffer;

        const speed = Math.max(0.75, Math.min(1.4, configRef.current.voiceSpeed));
        const pitchSt = Math.max(-6, Math.min(6, configRef.current.voicePitchSemitones));
        source.playbackRate.value = speed;
        if ('detune' in source) {
          source.detune.value = pitchSt * 100;
        }
        source.connect(gainNode);

        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.01, nextStartTimeRef.current);
        source.start(startAt);
        nextStartTimeRef.current = startAt + buffer.duration / speed;

        activeSourcesRef.current.add(source);
        setCoreState('speaking');

        source.onended = () => {
          activeSourcesRef.current.delete(source);
          if (activeSourcesRef.current.size === 0) {
            if (
              coreStateRef.current === 'speaking' ||
              coreStateRef.current === 'thinking'
            ) {
              setCoreState('listening');
            }
            scheduleSingleCommandReturnCheck();
          }
        };
      };

      if (ctx.state === 'suspended') {
        void ctx.resume().then(scheduleChunk).catch(() => {});
      } else {
        scheduleChunk();
      }
    },
    [clearReturnToStandbyTimer, scheduleSingleCommandReturnCheck]
  );

  const executeFallbackVoiceCommandRef = useRef<(spokenText: string) => Promise<void>>(
    async () => {}
  );

  const stopSpeechInterruption = useCallback(() => {
    if (interruptionStopRef.current) {
      interruptionStopRef.current.stop();
      interruptionStopRef.current = null;
    }
  }, []);

  const stopAllSpeaking = useCallback(() => {
    stopSpeechInterruption();
    stopQueuedOutputAudio();
    agentSpeakerRef.current?.stop();
    if (coreStateRef.current === 'speaking') {
      const meta = resolveActiveWakeEngine(
        configRef.current.wakeEngine,
        configRef.current.picovoiceAccessKey
      );
      if (wakeEnabledRef.current && meta.type !== 'manual_only') {
        setCoreState('standby');
        void armWakeStandbyRef.current(false);
      } else {
        setCoreState('idle');
      }
    }
  }, [stopQueuedOutputAudio, stopSpeechInterruption]);

  const speakWithAgentVoice = useCallback(
    async (text: string, opts?: { updateCoreState?: boolean; mood?: VoiceMood }) => {
      const speaker = getAgentSpeaker();
      const cfg = configRef.current;
      const computedMood =
        opts?.mood ||
        detectResponseMood(
          text,
          lastUserCommandRef.current,
          cfg.voiceMoodDefault || 'normal'
        );

      // Keep voice responsive to "August stop" / "Stop speaking" or follow-up commands while speaking
      if (opts?.updateCoreState && !wsRef.current) {
        stopSpeechInterruption();
        interruptionStopRef.current = startSpeechInterruptionMonitor({
          language: cfg.preferredLanguage || cfg.voiceLanguage,
          onStopRequested: () => {
            stopAllSpeaking();
            setTaskState('COMPLETED');
            setActionNotice('Speech stopped.');
          },
          onNewCommandWhileSpeaking: (cmd) => {
            stopAllSpeaking();
            void executeFallbackVoiceCommandRef.current(cmd);
          },
        });
      }

      await speaker.speak(text, {
        voiceName: cfg.voiceName,
        stylePrompt: cfg.agentVoiceStyle,
        useVoiceDesign: cfg.agentVoiceProfileId === 'custom_designer',
        mood: computedMood,
        language: cfg.preferredLanguage || cfg.voiceLanguage || 'en-US',
        volume: cfg.voiceVolume,
        speed: cfg.voiceSpeed,
        pitchSemitones: cfg.voicePitchSemitones,
        onAnalyserReady: (analyser) => {
          fallbackAnalyserRef.current = analyser;
          setAnalyserRevision((r) => r + 1);
        },
        onSpeakingChange: (speaking) => {
          if (!speaking) {
            stopSpeechInterruption();
          }
          if (!opts?.updateCoreState) return;
          if (speaking) {
            setCoreState('speaking');
          } else if (coreStateRef.current === 'speaking') {
            const meta = resolveActiveWakeEngine(
              configRef.current.wakeEngine,
              configRef.current.picovoiceAccessKey
            );
            if (wakeEnabledRef.current && meta.type !== 'manual_only') {
              setCoreState('standby');
              void armWakeStandbyRef.current(false);
            } else {
              setCoreState('idle');
            }
          }
        },
      });
    },
    [getAgentSpeaker, stopAllSpeaking, stopSpeechInterruption]
  );

  const dispatchLaunchTarget = useCallback((target: LaunchTarget) => {
    turnLaunchDispatchedRef.current = true;
    const directRes = attemptDirectLaunch(target.url);
    setLaunchTarget({
      ...target,
      popupBlocked: directRes.blocked,
      launchedVia: directRes.blocked ? 'blocked' : 'browser_tab',
      copiedUrl: false,
    });

    if (directRes.blocked && companionRef.current?.connected) {
      void companionRef.current
        .sendCommand('companion_open_url', { url: target.url })
        .then((res) => {
          if (res.ok) {
            setLaunchTarget((prev) =>
              prev && prev.url === target.url
                ? { ...prev, popupBlocked: false, launchedVia: 'companion' }
                : prev
            );
            setActionNotice(`Opened ${target.name} in your desktop browser via Companion.`);
          }
        });
    } else if (directRes.blocked) {
      setActionNotice(`Browser blocked auto-popup — click Open ${target.name} below.`);
    }
  }, []);

  // Computer Control dispatcher from voice tool calls or UI
  const executeBrowserOrCompanionControl = useCallback(
    async (
      actionType: PendingConfirmationAction['actionType'],
      args: Record<string, unknown>
    ) => {
      try {
        if (actionType === 'clear_all_memories') {
          onClearAllMemories();
          setActionNotice('All personal memories have been cleared.');
          return;
        }
        if (actionType === 'companion_screen_ocr' || actionType === 'capture_screenshot') {
          const bridge = companionRef.current;
          const targetGoal = String(args.target || 'screen');
          const opts = ocrOptionsRef.current;
          const requestId = `ocr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          let isCompanionReady = Boolean(bridge?.connected);
          if (bridge && !isCompanionReady) {
            setScreenCaptureProgress({
              phase: 'checking_companion',
              providerStatus: 'Connecting',
              provider: 'companion',
              requestId,
              deviceId: bridge.getDeviceId(),
              message: 'Checking authenticated Windows Desktop Companion connection...',
              updatedAt: new Date().toISOString(),
            });
            await bridge.probeHttpHealth();
            isCompanionReady = await bridge.ensureConnected(2500);
          }

          if (bridge && isCompanionReady) {
            setActiveCommandSection('pc_control');
            setActiveRightTab('pcvision');
            setTaskState('EXECUTING');
            setScreenCaptureProgress({
              phase: 'capturing',
              providerStatus: 'Capturing',
              provider: 'companion',
              requestId,
              deviceId: bridge.getDeviceId(),
              message: `Capturing Windows ${opts.targetMode || 'primary'} target (${opts.language || 'en+bn'})...`,
              updatedAt: new Date().toISOString(),
            });
            setAgenticSteps([
              { index: 1, label: 'Authenticate paired Windows device', status: 'completed' },
              { index: 2, label: `Capture Windows ${opts.targetMode || 'primary'} frame`, status: 'running' },
              { index: 3, label: `Run local RapidOCR (${opts.language || 'en+bn'})`, status: 'pending' },
            ]);

            const res = await bridge.captureScreenOcr({
              ...opts,
              userApproved: true,
              target: targetGoal,
              requestId,
            });
            if (res.ok && res.data) {
              const ocrText = String(res.data.ocrText || '');
              const ocrEngine =
                typeof res.data.ocrEngine === 'string'
                  ? res.data.ocrEngine
                  : 'rapidocr-onnxruntime';
              setScreenCaptureProgress({
                phase: 'running_ocr',
                providerStatus: 'Processing OCR',
                provider: 'companion',
                requestId,
                ocrEngine,
                deviceId: bridge.getDeviceId(),
                message: `Processing local OCR (${ocrEngine})...`,
                updatedAt: new Date().toISOString(),
              });
              const snap: ScreenOcrSnapshot = {
                capturedAt: new Date().toISOString(),
                width: typeof res.data.width === 'number' ? res.data.width : undefined,
                height: typeof res.data.height === 'number' ? res.data.height : undefined,
                activeApp: typeof res.data.activeApp === 'string' ? res.data.activeApp : undefined,
                windowTitle:
                  typeof res.data.windowTitle === 'string' ? res.data.windowTitle : undefined,
                monitorIndex:
                  typeof res.data.monitorIndex === 'number' ? res.data.monitorIndex : opts.monitorIndex,
                targetMode: opts.targetMode,
                languageRequested: opts.language,
                ocrLanguagesUsed: Array.isArray(res.data.ocrLanguagesUsed)
                  ? (res.data.ocrLanguagesUsed as string[])
                  : undefined,
                languageNotice:
                  typeof res.data.languageNotice === 'string' ? res.data.languageNotice : undefined,
                preprocessMode: opts.preprocess,
                retentionSeconds: opts.retentionSeconds,
                retentionPolicyApplied:
                  typeof res.data.retentionPolicyApplied === 'string'
                    ? res.data.retentionPolicyApplied
                    : undefined,
                ocrText,
                ocrEngine,
                captureSource: 'companion',
                deviceId:
                  typeof res.data.deviceId === 'string'
                    ? res.data.deviceId
                    : bridge.getDeviceId(),
                imageBase64:
                  typeof res.data.imageBase64 === 'string' ? res.data.imageBase64 : undefined,
              };
              setScreenOcrSnapshot(snap);

              let spoken = ocrText.trim()
                ? `Captured ${snap.width || ''}×${snap.height || ''} locally (${(snap.ocrLanguagesUsed || ['en']).join('+')}, ${ocrText.length} chars): ${ocrText.slice(0, 180)}`
                : res.message;

              // Strictly local by default; external Gemini Vision only when user explicitly opts in
              if (opts.allowExternalVision && !quotaStatusRef.current.limited && (snap.imageBase64 || snap.ocrText)) {
                try {
                  const headers = await getAuthHeadersRef.current();
                  const vRes = await fetch('/api/pc/verify-screen', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      goal: targetGoal,
                      imageBase64: snap.imageBase64,
                      ocrText: snap.ocrText,
                    }),
                  });
                  if (vRes.ok) {
                    const vData = (await vRes.json()) as { summary?: string };
                    if (vData.summary) {
                      snap.verificationSummary = vData.summary;
                      spoken = vData.summary;
                      setScreenOcrSnapshot({ ...snap });
                    }
                  }
                } catch {
                  // non-fatal; local OCR text already extracted
                }
              }

              setAgenticSteps([
                { index: 1, label: 'Authenticate paired Windows device', status: 'completed' },
                { index: 2, label: `Capture Windows ${opts.targetMode || 'primary'} frame`, status: 'completed' },
                {
                  index: 3,
                  label: `Run local RapidOCR (${opts.language || 'en+bn'})`,
                  status: 'completed',
                  detail: `${ocrText.length} chars (${ocrEngine})`,
                },
              ]);
              setScreenCaptureProgress({
                phase: 'completed',
                providerStatus: 'Completed',
                provider: 'companion',
                requestId,
                ocrEngine,
                deviceId: snap.deviceId,
                message: `Extracted ${ocrText.length} chars locally via ${ocrEngine}.`,
                updatedAt: new Date().toISOString(),
              });
              setActionNotice(`Captured Windows screen & extracted ${ocrText.length} chars via ${ocrEngine}.`);
              setJarvisSubtitle(spoken);
              setActiveScopeLabel('PC Companion');
              setTaskState('COMPLETED');
              onRecordExecutionLog({
                command: 'Capture Screen OCR (Windows Companion)',
                intent: 'companion_screen_ocr',
                source: 'companion',
                status: 'COMPLETED',
                detail: spoken,
                verified: true,
              });
              await speakWithAgentVoice(spoken, { updateCoreState: true });
              return;
            }

            setAgenticSteps([
              { index: 1, label: 'Authenticate paired Windows device', status: 'completed' },
              {
                index: 2,
                label: 'Capture Windows desktop & run RapidOCR',
                status: 'failed',
                detail: res.message,
              },
            ]);
            setScreenCaptureProgress({
              phase: 'error',
              providerStatus: 'Failed',
              provider: 'companion',
              requestId,
              deviceId: bridge.getDeviceId(),
              message: res.message,
              error: res.message,
              updatedAt: new Date().toISOString(),
            });
            setErrorMessage(res.message);
            setJarvisSubtitle(res.message);
            setTaskState('FAILED');
            onRecordExecutionLog({
              command: 'Capture Screen OCR (Windows Companion)',
              intent: 'companion_screen_ocr',
              source: 'companion',
              status: 'FAILED',
              detail: res.message,
              verified: false,
            });
            await speakWithAgentVoice(res.message, { updateCoreState: true });
            return;
          }

          // Optional browser capture fallback ONLY when supported and NOT blocked by permissions policy
          const policyStatus = detectDisplayCaptureSupport();
          setDisplayCaptureSupport(policyStatus);
          if (!policyStatus.supported || policyStatus.policyBlocked) {
            setActiveCommandSection('pc_control');
            setActiveRightTab('pcvision');
            setScreenCaptureProgress({
              phase: 'error',
              providerStatus: 'Companion Offline',
              provider: 'none',
              requestId,
              message:
                'Windows Desktop Companion is offline and browser display-capture is blocked by the Preview permissions policy.',
              error: policyStatus.reason,
              updatedAt: new Date().toISOString(),
            });
            setErrorMessage(policyStatus.reason);
            setJarvisSubtitle(policyStatus.reason);
            setTaskState('FAILED');
            return;
          }

          setActiveCommandSection('pc_control');
          setActiveRightTab('pcvision');
          setTaskState('EXECUTING');
          setScreenCaptureProgress({
            phase: 'capturing',
            providerStatus: 'Capturing',
            provider: 'browser',
            requestId,
            message: 'Requesting optional browser screen capture fallback...',
            updatedAt: new Date().toISOString(),
          });
          try {
            const shot = await captureSingleScreenshot();
            setScreenshotPreview(shot);
            const browserSnap: ScreenOcrSnapshot = {
              capturedAt: new Date().toISOString(),
              width: shot.width,
              height: shot.height,
              activeApp: 'Browser Display Capture',
              windowTitle: `${shot.width}×${shot.height} (Optional Browser Fallback)`,
              ocrText: '',
              ocrEngine: opts.allowExternalVision ? 'Gemini Vision Fallback' : 'Browser Frame Capture (Local)',
              captureSource: 'browser',
              imageBase64: shot.dataUrl.replace(/^data:image\/\w+;base64,/, ''),
            };
            let spokenSummary = `Captured ${shot.width}×${shot.height} via optional browser display capture.`;
            if (opts.allowExternalVision && !quotaStatusRef.current.limited) {
              try {
                const headers = await getAuthHeadersRef.current();
                const vRes = await fetch('/api/pc/verify-screen', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    goal: 'Extract visible text and summarize active screen context.',
                    imageBase64: shot.dataUrl,
                  }),
                });
                if (vRes.ok) {
                  const vData = (await vRes.json()) as { summary?: string };
                  if (vData.summary) {
                    browserSnap.verificationSummary = vData.summary;
                    spokenSummary = vData.summary;
                  }
                }
              } catch {
                // non-fatal
              }
            }
            setScreenOcrSnapshot(browserSnap);
            setScreenCaptureProgress({
              phase: 'completed',
              providerStatus: 'Completed',
              provider: 'browser',
              requestId,
              ocrEngine: browserSnap.ocrEngine,
              message: `Captured ${shot.width}×${shot.height} via optional browser fallback (Companion offline).`,
              updatedAt: new Date().toISOString(),
            });
            setActionNotice(
              `Captured screen via optional Browser Display Capture (${shot.width}×${shot.height}). Companion stays Offline.`
            );
            setJarvisSubtitle(spokenSummary);
            setTaskState('COMPLETED');
          } catch (err) {
            if (isDisplayCapturePolicyError(err)) {
              const blocked = markDisplayCapturePolicyBlocked(
                err instanceof Error ? err.message : undefined
              );
              setDisplayCaptureSupport(blocked);
              setScreenCaptureProgress({
                phase: 'error',
                providerStatus: 'Failed',
                provider: 'none',
                requestId,
                message: 'Browser display-capture blocked by permissions policy.',
                error: blocked.reason,
                updatedAt: new Date().toISOString(),
              });
              setErrorMessage(blocked.reason);
              setJarvisSubtitle(blocked.reason);
            } else {
              const msg = err instanceof Error ? err.message : 'Browser screen capture failed.';
              setScreenCaptureProgress({
                phase: 'error',
                providerStatus: 'Failed',
                provider: 'browser',
                requestId,
                message: msg,
                error: msg,
                updatedAt: new Date().toISOString(),
              });
              setErrorMessage(msg);
            }
            setTaskState('FAILED');
          }
          return;
        }
        if (actionType === 'place_outgoing_call') {
          const contactName = String(args.contactName || args.target || 'Contact');
          const phone = String(args.phone || '').trim();
          const cleaned = phone.replace(/[^0-9+*#]/g, '');
          if (!cleaned) {
            throw new Error('No valid phone number provided for outgoing call.');
          }
          let method: CallLogEntry['method'] = 'tel_uri';
          let note = `Opened OS tel: handoff for ${contactName}`;
          if (companionRef.current?.connected) {
            const callRes = await companionRef.current.placeCall(cleaned, contactName);
            if (callRes.ok) {
              method = 'phone_link';
              note = callRes.message;
            }
          } else {
            window.location.href = `tel:${cleaned}`;
          }
          await onLogCallRef.current({
            id: `call_out_${Date.now()}`,
            contactName,
            phone,
            direction: 'outgoing',
            method,
            status: 'initiated',
            note,
            createdAt: new Date().toISOString(),
          });
          setActionNotice(note);
          setJarvisSubtitle(note);
          setTaskState('COMPLETED');
          onRecordExecutionLog({
            command: `call ${contactName}`,
            intent: 'place_outgoing_call',
            source: 'calling',
            status: 'COMPLETED',
            detail: note,
            verified: true,
          });
          await speakWithAgentVoice(`Initiating call to ${contactName}, Sir.`, { updateCoreState: true });
          return;
        }
        if (actionType === 'app_send_message') {
          const appId = String(args.appId || '').toLowerCase();
          const appName = String(args.appName || appId || 'App');
          const recipient = String(args.recipient || '').trim();
          const text = String(args.text || '').trim();
          if (!appId || !recipient || !text) {
            throw new Error('Recipient, target app, and message text are required.');
          }
          setTaskState('EXECUTING');
          let resultMsg = '';
          let sentOk = false;

          if (appId === 'telegram') {
            const res = await fetch('/api/apps/telegram/send', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chatId: recipient, text, confirmed: true }),
            });
            const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
            if (!res.ok || !data.ok) {
              throw new Error(data.error || 'Telegram send failed.');
            }
            sentOk = true;
            resultMsg = data.message || `Sent Telegram message to ${recipient}.`;
          } else if (appId === 'discord') {
            const res = await fetch('/api/apps/discord/send', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ channelId: recipient, content: text, confirmed: true }),
            });
            const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
            if (!res.ok || !data.ok) {
              throw new Error(data.error || 'Discord send failed.');
            }
            sentOk = true;
            resultMsg = data.message || `Sent Discord message to channel ${recipient}.`;
          } else if (appId === 'whatsapp') {
            const res = await fetch('/api/apps/whatsapp-cloud/send', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ to: recipient, text, confirmed: true }),
            });
            const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
            if (res.ok && data.ok) {
              sentOk = true;
              resultMsg = data.message || `Sent WhatsApp Business message to ${recipient}.`;
            } else {
              const digits = recipient.replace(/[^0-9]/g, '');
              if (digits.length >= 6) {
                const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
                window.open(waUrl, '_blank', 'noopener,noreferrer');
                sentOk = true;
                resultMsg = `Opened official WhatsApp quick-compose for ${recipient}.`;
              } else {
                throw new Error(
                  data.error ||
                    'Connect WhatsApp Business Cloud API or enter a full phone number with country code for wa.me quick-compose.'
                );
              }
            }
          } else {
            const catalog = APP_INTEGRATION_CATALOG.find((c) => c.appId === appId);
            const fallbackUrl = catalog?.webUrl || 'https://www.messenger.com';
            window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
            sentOk = true;
            resultMsg = `Opened ${appName} to complete confirmed message to ${recipient}.`;
          }

          setActionNotice(resultMsg);
          setJarvisSubtitle(resultMsg);
          setTaskState(sentOk ? 'COMPLETED' : 'FAILED');
          onRecordExecutionLog({
            command: `message ${recipient} on ${appName}`,
            intent: 'app_send_message',
            source: 'app_hub',
            status: sentOk ? 'COMPLETED' : 'FAILED',
            detail: resultMsg,
            verified: sentOk,
          });
          await speakWithAgentVoice(resultMsg, { updateCoreState: true });
          return;
        }
        if (actionType === 'app_device_command') {
          const cmd = args.command as DeviceCommandRecord | undefined;
          const device = args.device as CompanionDeviceRecord | undefined;
          if (cmd) {
            await onQueueDeviceCommandRef.current(cmd, device);
            const note = `Queued cross-device command: ${cmd.payloadSummary}`;
            setActionNotice(note);
            setJarvisSubtitle(note);
            setTaskState('COMPLETED');
          }
          return;
        }
        if (actionType === 'companion_clipboard_write') {
          const textToCopy = String(args.text || args.value || '');
          let wrote = false;
          if (companionRef.current?.connected) {
            const res = await companionRef.current.writeClipboard(textToCopy);
            wrote = res.ok;
          }
          if (!wrote && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(textToCopy);
            wrote = true;
          }
          const msg = wrote
            ? 'Copied text to your clipboard, Sir.'
            : 'Clipboard write unavailable.';
          setActionNotice(msg);
          setJarvisSubtitle(msg);
          setTaskState(wrote ? 'COMPLETED' : 'FAILED');
          return;
        }
        if (actionType === 'public_api_execute') {
          const headers = await getAuthHeadersRef.current();
          const res = await fetch('/api/public-apis/execute', {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              apiId: String(args.apiId || ''),
              method: args.method ? String(args.method) : undefined,
              path: args.path ? String(args.path) : undefined,
              queryParams: (args.queryParams as Record<string, string>) || undefined,
              userConfirmed: true,
            }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            apiName?: string;
            statusCode?: number;
            latencyMs?: number;
            rawPreview?: string;
            error?: string;
          };
          const ok = Boolean(res.ok && data.ok);
          const msg = ok
            ? `Executed ${data.apiName || String(args.apiName || 'Public API')} cleanly (${
                data.statusCode || 200
              }, ${data.latencyMs || 0}ms): ${(data.rawPreview || '').slice(0, 180)}`
            : `Failed to execute ${data.apiName || String(args.apiName || 'Public API')}: ${
                data.error || 'Request error'
              }`;
          setActionNotice(msg);
          setJarvisSubtitle(msg);
          setTaskState(ok ? 'COMPLETED' : 'FAILED');
          onRecordExecutionLog({
            command: `Public API: ${String(args.apiName || args.apiId)}`,
            intent: 'public_api_execute',
            source: 'skills',
            status: ok ? 'COMPLETED' : 'FAILED',
            detail: msg,
            verified: ok,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return;
        }
        if (actionType === 'create_local_folder') {
          const handle =
            dirHandleRef.current || (await pickDirectoryHandle());
          dirHandleRef.current = handle;
          setSelectedFolderName(handle.name);
          const created = await createSubfolderInDirectory(
            handle,
            String(args.target || 'Jarvis_Folder')
          );
          const entries = await listAndSearchDirectory(handle);
          setFolderEntries(entries);
          setActionNotice(`Created folder "${created}" inside ${handle.name}.`);
          return;
        }
        if (actionType.startsWith('companion_')) {
          const bridge = companionRef.current;
          if (!bridge || !bridge.connected) {
            const offlineMsg = `Desktop Companion is offline — cannot execute ${actionType.replace('companion_', '')} on PC.`;
            setErrorMessage(offlineMsg);
            setJarvisSubtitle(offlineMsg);
            setTaskState('FAILED');
            onRecordExecutionLog({
              command: String(args.target || actionType),
              intent: actionType,
              source: 'companion',
              status: 'FAILED',
              detail: offlineMsg,
              verified: false,
            });
            return;
          }
          setTaskState('EXECUTING');
          setAgenticSteps([
            { index: 1, label: `Dispatch ${actionType.replace('companion_', '')}`, status: 'running' },
            { index: 2, label: 'Verify PC execution', status: 'pending' },
          ]);
          const res = await bridge.sendCommand(actionType, args);
          if (!res.ok) {
            setAgenticSteps([
              { index: 1, label: `Dispatch ${actionType.replace('companion_', '')}`, status: 'failed', detail: res.message },
              { index: 2, label: 'Verify PC execution', status: 'failed' },
            ]);
            setErrorMessage(res.message);
            setJarvisSubtitle(res.message);
            setTaskState('FAILED');
            onRecordExecutionLog({
              command: String(args.target || actionType),
              intent: actionType,
              source: 'companion',
              status: 'FAILED',
              detail: res.message,
              verified: false,
            });
            await speakWithAgentVoice(res.message, { updateCoreState: true });
          } else {
            let finalDetail = res.message;
            if (
              telemetry.pythonAgentConnected &&
              (actionType === 'companion_launch_app' ||
                actionType === 'companion_window_control' ||
                actionType === 'companion_mouse_action' ||
                actionType === 'companion_keyboard_action')
            ) {
              const ocrRes = await bridge.captureScreenOcr({ userApproved: true }).catch(() => null);
              if (ocrRes?.ok && ocrRes.data) {
                const snap: ScreenOcrSnapshot = {
                  capturedAt: new Date().toISOString(),
                  activeApp:
                    typeof ocrRes.data.activeApp === 'string'
                      ? ocrRes.data.activeApp
                      : undefined,
                  windowTitle:
                    typeof ocrRes.data.windowTitle === 'string'
                      ? ocrRes.data.windowTitle
                      : undefined,
                  ocrText: String(ocrRes.data.ocrText || ''),
                  imageBase64:
                    typeof ocrRes.data.imageBase64 === 'string'
                      ? ocrRes.data.imageBase64
                      : undefined,
                };
                setScreenOcrSnapshot(snap);
              }
            }
            setAgenticSteps([
              { index: 1, label: `Dispatch ${actionType.replace('companion_', '')}`, status: 'completed' },
              { index: 2, label: 'Verified native OS response', status: 'completed', detail: finalDetail },
            ]);
            setActionNotice(finalDetail);
            setJarvisSubtitle(finalDetail);
            setActiveScopeLabel('PC Companion');
            setTaskState('COMPLETED');
            onRecordExecutionLog({
              command: String(args.target || actionType),
              intent: actionType,
              source: 'companion',
              status: 'COMPLETED',
              detail: finalDetail,
              verified: true,
            });
            await speakWithAgentVoice(finalDetail, { updateCoreState: true });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Computer control action failed.';
        setErrorMessage(msg);
        setTaskState('FAILED');
      }
    },
    [onClearAllMemories, onRecordExecutionLog, speakWithAgentVoice, telemetry.pythonAgentConnected]
  );

  const handleComputerActionSignal = useCallback(
    (payload: {
      action?: string;
      target?: string;
      value?: string;
      subAction?: string;
      x?: number;
      y?: number;
      keys?: string[];
      requiresConfirmation?: boolean;
      callId?: string;
    }) => {
      const action = payload.action || 'system_info';
      const target = payload.target || '';
      const value = payload.value || '';

      if (action === 'open_local_file') {
        void pickAndReadLocalFile()
          .then((f) => {
            setActionNotice(`Loaded file "${f.name}" (${f.size} bytes).`);
            setTaskState('COMPLETED');
          })
          .catch((err) => {
            setErrorMessage(
              err instanceof Error ? err.message : 'Unable to open local file.'
            );
            setTaskState('FAILED');
          });
        return;
      }

      if (action === 'search_local_files') {
        if (!dirHandleRef.current) {
          setShowRightPanel(true);
          setActiveRightTab('system');
          setActionNotice(
            'Grant access to a local folder in System Status to search files.'
          );
          return;
        }
        void listAndSearchDirectory(dirHandleRef.current, target || value)
          .then((entries) => {
            setFolderEntries(entries);
            setShowRightPanel(true);
            setActiveRightTab('system');
            setActionNotice(
              `Found ${entries.length} matching item(s) in ${dirHandleRef.current?.name}.`
            );
            setTaskState('COMPLETED');
          })
          .catch((err) => {
            setErrorMessage(err instanceof Error ? err.message : 'Search failed.');
            setTaskState('FAILED');
          });
        return;
      }

      if (action === 'system_info') {
        setShowRightPanel(true);
        setActiveRightTab('pcvision');
        if (companionRef.current?.connected) {
          void companionRef.current.getHardwareTelemetry().then((res) => {
            if (res.ok && res.data) {
              const hw = res.data as unknown as HardwareTelemetry;
              setPcHardwareTelemetry(hw);
              setTelemetry((prev) => ({
                ...prev,
                pythonAgentConnected: Boolean(hw.pythonAgentReady),
              }));
            }
            setActionNotice(res.message);
            setJarvisSubtitle(res.message);
            setTaskState(res.ok ? 'COMPLETED' : 'FAILED');
            void speakWithAgentVoice(res.message, { updateCoreState: true });
          });
        } else {
          setActionNotice('Opened PC & Vision telemetry.');
          setTaskState('COMPLETED');
        }
        return;
      }

      // Capture Screen & Native Windows Screen OCR:
      // 1. Automatically check Companion connection
      // 2. Never repeatedly invoke getDisplayMedia when browser permissions policy blocks it
      // 3. Require explicit user approval before native Windows capture + local OCR
      if (action === 'companion_screen_ocr' || action === 'capture_screenshot') {
        const bridge = companionRef.current;
        void (async () => {
          setActiveCommandSection('pc_control');
          setActiveRightTab('pcvision');
          let isCompanionReady = Boolean(bridge?.connected);

          if (bridge && !isCompanionReady) {
            setScreenCaptureProgress({
              phase: 'checking_companion',
              providerStatus: 'Connecting',
              provider: 'companion',
              deviceId: bridge.getDeviceId(),
              message: 'Checking Windows Desktop Companion connection...',
              updatedAt: new Date().toISOString(),
            });
            await bridge.probeHttpHealth();
            isCompanionReady = await bridge.ensureConnected(2500);
          }

          if (bridge && isCompanionReady) {
            const devId = bridge.getDeviceId();
            const opts = ocrOptionsRef.current;
            setScreenCaptureProgress({
              phase: 'awaiting_approval',
              providerStatus: 'Authenticated',
              provider: 'companion',
              deviceId: devId,
              ocrEngine: 'rapidocr-onnxruntime',
              message: `Paired device (${devId}) authenticated. Awaiting explicit user approval to capture Windows screen.`,
              updatedAt: new Date().toISOString(),
            });
            setPendingConfirmation({
              id: payload.callId || `conf_ocr_${Date.now()}`,
              toolName: 'computer_control',
              title: 'Approve Native Windows Screen Capture & Local OCR',
              description: `Capture ${opts.targetMode || 'primary'} from paired Windows device (${devId}) and process ${opts.language || 'en+bn'} OCR locally (retention: ${opts.retentionSeconds === 0 ? 'delete immediately' : `${opts.retentionSeconds}s`}).`,
              target: target || 'Windows Desktop Screen',
              actionType: 'companion_screen_ocr',
              args: { target: target || 'screen', userApproved: true },
              riskLevel: 'medium',
              callId: payload.callId,
            });
            return;
          }

          const policyStatus = detectDisplayCaptureSupport();
          setDisplayCaptureSupport(policyStatus);
          if (!policyStatus.supported || policyStatus.policyBlocked) {
            const errMsg =
              'Windows Desktop Companion is offline, and browser display-capture is blocked by the Preview permissions policy. Click "Start Companion" and "Connect Companion" to run native capture and local OCR.';
            setScreenCaptureProgress({
              phase: 'error',
              providerStatus: 'Companion Offline',
              provider: 'none',
              message: errMsg,
              error: policyStatus.reason,
              updatedAt: new Date().toISOString(),
            });
            setErrorMessage(errMsg);
            setJarvisSubtitle(errMsg);
            setTaskState('FAILED');
            onRecordExecutionLog({
              command: 'Capture Screen OCR',
              intent: 'companion_screen_ocr',
              source: 'local',
              status: 'FAILED',
              detail: errMsg,
              verified: false,
            });
            return;
          }

          setScreenCaptureProgress({
            phase: 'awaiting_approval',
            providerStatus: 'Companion Offline',
            provider: 'browser',
            message:
              'Windows Companion is offline. Browser screen capture fallback is supported — awaiting explicit user approval.',
            updatedAt: new Date().toISOString(),
          });
          setPendingConfirmation({
            id: payload.callId || `conf_shot_${Date.now()}`,
            toolName: 'computer_control',
            title: 'Confirm Optional Browser Screen Capture',
            description:
              'Windows Companion is offline. Allow optional browser screen capture fallback for one frame?',
            target: target || 'Browser Screen',
            actionType: 'capture_screenshot',
            args: { target: target || 'screen' },
            riskLevel: 'medium',
            callId: payload.callId,
          });
        })();
        return;
      }

      // Safe read-only Windows Agent discovery
      if (
        action === 'companion_list_apps' ||
        action === 'companion_list_windows' ||
        action === 'companion_file_duplicates'
      ) {
        const bridge = companionRef.current;
        void (async () => {
          const connectedNow = bridge
            ? bridge.connected || (await bridge.ensureConnected(2000))
            : false;

          if (!bridge || !connectedNow) {
            const diag =
              bridge?.getSnapshot().diagnostic ||
              'Desktop Companion is offline. Connect Companion in System Status to inspect apps or windows.';
            setErrorMessage(diag);
            setJarvisSubtitle(diag);
            setTaskState('FAILED');
            void speakWithAgentVoice(diag, { updateCoreState: true });
            return;
          }

          setShowRightPanel(true);
          setActiveRightTab('pcvision');
          setTaskState('EXECUTING');
          const res = await bridge.sendCommand(action, {
            target,
            value,
            subAction: payload.subAction,
          });
          setActionNotice(res.message);
          setJarvisSubtitle(res.message);
          setActiveScopeLabel('PC Companion');
          setTaskState(res.ok ? 'COMPLETED' : 'FAILED');
          onRecordExecutionLog({
            command: target || action,
            intent: action,
            source: 'companion',
            status: res.ok ? 'COMPLETED' : 'FAILED',
            detail: res.message,
            verified: res.ok,
          });
          await speakWithAgentVoice(res.message, { updateCoreState: true });
        })();
        return;
      }

      // Low-risk immediate execution when Companion is already connected and confirmation not required
      if (
        !payload.requiresConfirmation &&
        (action === 'companion_media_control' || action === 'companion_read_file')
      ) {
        const mappedImmediate: PendingConfirmationAction['actionType'] =
          action === 'companion_media_control'
            ? 'companion_media_control'
            : 'companion_read_file';
        void executeBrowserOrCompanionControl(mappedImmediate, { target, value });
        return;
      }

      // Privileged / sensitive actions always open Confirmation Gate
      const mappedType: PendingConfirmationAction['actionType'] =
        action === 'create_local_folder'
          ? 'create_local_folder'
          : action === 'capture_screenshot'
          ? 'capture_screenshot'
          : action === 'companion_launch_app'
          ? 'companion_launch_app'
          : action === 'companion_close_app'
          ? 'companion_close_app'
          : action === 'companion_media_control'
          ? 'companion_media_control'
          : action === 'companion_write_file'
          ? 'companion_write_file'
          : action === 'companion_run_command'
          ? 'companion_run_command'
          : action === 'companion_window_control'
          ? 'companion_window_control'
          : action === 'companion_mouse_action'
          ? 'companion_mouse_action'
          : action === 'companion_keyboard_action'
          ? 'companion_keyboard_action'
          : action === 'companion_file_organize'
          ? 'companion_file_organize'
          : action === 'companion_lock_system'
          ? 'companion_lock_system'
          : 'companion_system_setting';

      setPendingConfirmation({
        id: payload.callId || `conf_${Date.now()}`,
        toolName: 'computer_control',
        title:
          mappedType === 'capture_screenshot'
            ? 'Confirm Screen Capture'
            : mappedType === 'create_local_folder'
            ? 'Confirm Local Folder Creation'
            : mappedType === 'companion_launch_app'
            ? 'Confirm Desktop App Launch'
            : mappedType === 'companion_close_app'
            ? 'Confirm Close Application'
            : mappedType === 'companion_window_control'
            ? 'Confirm Window Management'
            : mappedType === 'companion_mouse_action'
            ? 'Confirm Mouse Input'
            : mappedType === 'companion_keyboard_action'
            ? 'Confirm Keyboard Typing / Shortcut'
            : mappedType === 'companion_file_organize'
            ? 'Confirm File Organization'
            : mappedType === 'companion_lock_system'
            ? 'Confirm Lock Workstation'
            : mappedType === 'companion_media_control'
            ? 'Confirm Media Playback Control'
            : mappedType === 'companion_write_file'
            ? 'Confirm File / Note Write'
            : mappedType === 'companion_run_command'
            ? 'Confirm System Command'
            : 'Confirm System Setting Change',
        description:
          mappedType === 'capture_screenshot'
            ? 'August is requesting permission to capture one frame from your screen.'
            : mappedType === 'create_local_folder'
            ? `Create subfolder "${target || 'Jarvis_Folder'}" in your approved workspace directory.`
            : `Execute "${target || action}" ${
                value || payload.subAction ? `(${payload.subAction || value})` : ''
              } via your Windows Desktop Companion.`,
        target: target || action,
        actionType: mappedType,
        args: {
          target,
          value,
          subAction: payload.subAction,
          x: payload.x,
          y: payload.y,
          keys: payload.keys,
        },
        riskLevel:
          mappedType === 'create_local_folder' ||
          mappedType === 'companion_close_app' ||
          mappedType === 'companion_run_command' ||
          mappedType === 'companion_lock_system' ||
          mappedType === 'companion_file_organize'
            ? 'high'
            : 'medium',
        callId: payload.callId,
      });
    },
    [executeBrowserOrCompanionControl, onRecordExecutionLog, screenOcrSnapshot?.verificationSummary, speakWithAgentVoice]
  );

  // Client-side local deterministic executor so essential commands run offline & even at 429 quota cooldown
  const tryExecuteLocalCommand = useCallback(
    async (rawCommand: string): Promise<boolean> => {
      const localCmd = parseLocalCommand(rawCommand);
      if (!localCmd) return false;

      if (localCmd.type === 'stop_speaking') {
        stopAllSpeaking();
        setJarvisSubtitle('Speech stopped.');
        setTaskState('COMPLETED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'stop_speaking',
          source: 'local',
          status: 'COMPLETED',
          detail: 'Stopped active speech playback.',
          verified: true,
        });
        return true;
      }

      if (localCmd.type === 'create_schedule') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        const created = await onCreateSchedule({
          kind: localCmd.kind,
          title: localCmd.title,
          triggerAt: localCmd.triggerAtIso,
          durationSeconds: localCmd.durationSeconds,
          recurrence: localCmd.recurrence,
        });

        if (localCmd.kind === 'timer' && localCmd.durationSeconds && created) {
          onSyncState({
            ...stateRef.current,
            timers: [
              {
                id: created.item.id,
                label: created.item.title,
                durationSeconds: localCmd.durationSeconds,
                remainingSeconds: localCmd.durationSeconds,
                running: true,
                createdAt: created.item.createdAt,
              },
              ...stateRef.current.timers,
            ],
          });
        }

        const msg = created?.duplicate
          ? `You already have that active ${localCmd.kind} scheduled.`
          : localCmd.spokenConfirmation;
        setJarvisSubtitle(msg);
        setActionNotice(msg);
        setTaskState('SCHEDULED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: `create_${localCmd.kind}`,
          source: 'local',
          status: 'SCHEDULED',
          detail: msg,
          verified: Boolean(created),
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'list_schedules') {
        const active = schedulesRef.current.filter(
          (s) => s.status === 'scheduled' || s.status === 'snoozed'
        );
        const filtered = localCmd.kind
          ? active.filter((s) => s.kind === localCmd.kind)
          : active;
        const msg =
          filtered.length === 0
            ? `You have no active ${localCmd.kind ? `${localCmd.kind}s` : 'alarms or reminders'}.`
            : `You have ${filtered.length} active schedule${filtered.length === 1 ? '' : 's'}: ${filtered
                .slice(0, 4)
                .map((s) => {
                  const when = new Date(s.snoozedUntil || s.triggerAt).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  });
                  return `${s.kind} ${s.title} at ${when}`;
                })
                .join('; ')}.`;
        setShowLeftPanel(true);
        setActiveLeftTab('alarms');
        setJarvisSubtitle(msg);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'cancel_schedule') {
        const active = schedulesRef.current.filter(
          (s) =>
            (s.status === 'scheduled' || s.status === 'snoozed') &&
            (!localCmd.kind || s.kind === localCmd.kind)
        );
        const q = localCmd.query?.toLowerCase() || '';
        const matches = q
          ? active.filter((s) => s.title.toLowerCase().includes(q))
          : active;
        for (const item of matches) {
          await onUpdateSchedule(item.id, { status: 'cancelled' });
        }
        const ok = matches.length > 0;
        const msg = ok
          ? `Cancelled ${matches.map((m) => `${m.kind} ${m.title}`).join(', ')}.`
          : `No matching active ${localCmd.kind || 'schedule'} found to cancel.`;
        setJarvisSubtitle(msg);
        setTaskState(ok ? 'COMPLETED' : 'FAILED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'cancel_schedule',
          source: 'local',
          status: ok ? 'COMPLETED' : 'FAILED',
          detail: msg,
          verified: ok,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'snooze_schedule') {
        const candidates = schedulesRef.current.filter(
          (s) => s.status === 'triggered' || s.status === 'scheduled' || s.status === 'snoozed'
        );
        const q = localCmd.query?.toLowerCase() || '';
        const target =
          (q ? candidates.find((s) => s.title.toLowerCase().includes(q)) : candidates[0]) ||
          null;
        if (target) {
          await onUpdateSchedule(target.id, { snoozeMinutes: localCmd.minutes });
        }
        const ok = Boolean(target);
        const msg = target
          ? `Snoozed ${target.title} for ${localCmd.minutes} minutes.`
          : 'No active or recent alarm or reminder found to snooze.';
        setJarvisSubtitle(msg);
        setTaskState(ok ? 'SCHEDULED' : 'FAILED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'snooze_schedule',
          source: 'local',
          status: ok ? 'SCHEDULED' : 'FAILED',
          detail: msg,
          verified: ok,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'list_tasks') {
        const allTasks = stateRef.current.tasks;
        const filtered =
          localCmd.filter === 'completed'
            ? allTasks.filter((t) => t.completed)
            : localCmd.filter === 'all'
            ? allTasks
            : allTasks.filter((t) => !t.completed);
        const labelWord =
          localCmd.filter === 'completed'
            ? 'completed'
            : localCmd.filter === 'all'
            ? 'total'
            : 'pending';
        const msg =
          filtered.length === 0
            ? `You have no ${labelWord} tasks right now.`
            : `You have ${filtered.length} ${labelWord} task${filtered.length === 1 ? '' : 's'}: ${filtered
                .slice(0, 5)
                .map((t) => `${t.title}${t.dueLabel ? ` (${t.dueLabel})` : ''}`)
                .join('; ')}.`;
        setShowLeftPanel(true);
        setActiveLeftTab('tasks');
        setJarvisSubtitle(msg);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'list_tasks',
          source: 'local',
          status: 'COMPLETED',
          detail: msg,
          verified: true,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'add_task') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        onAddTask(localCmd.title, localCmd.priority || 'medium');
        const msg = `Added task "${localCmd.title}".`;
        setShowLeftPanel(true);
        setActiveLeftTab('tasks');
        setJarvisSubtitle(msg);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'add_task',
          source: 'local',
          status: 'COMPLETED',
          detail: msg,
          verified: true,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'complete_task') {
        const q = localCmd.query.toLowerCase();
        const match = stateRef.current.tasks.find(
          (t) => !t.completed && t.title.toLowerCase().includes(q)
        );
        if (match) {
          onToggleTask(match.id);
        }
        const ok = Boolean(match);
        const msg = match
          ? `Marked task "${match.title}" as completed.`
          : `No matching open task found for "${localCmd.query}".`;
        setShowLeftPanel(true);
        setActiveLeftTab('tasks');
        setJarvisSubtitle(msg);
        setTaskState(ok ? 'COMPLETED' : 'FAILED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'complete_task',
          source: 'local',
          status: ok ? 'COMPLETED' : 'FAILED',
          detail: msg,
          verified: ok,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'environment') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        onUpdateEnvironment(localCmd.patch);
        setJarvisSubtitle(localCmd.spokenConfirmation);
        setTaskState('COMPLETED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'environment_control',
          source: 'local',
          status: 'COMPLETED',
          detail: localCmd.spokenConfirmation,
          verified: true,
        });
        await speakWithAgentVoice(localCmd.spokenConfirmation, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'open_web') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        const directRes = attemptDirectLaunch(localCmd.url);
        let openedVia: LaunchTarget['launchedVia'] = directRes.blocked ? 'blocked' : 'browser_tab';
        let stillBlocked = directRes.blocked;
        if (directRes.blocked && companionRef.current?.connected) {
          const cmp = await companionRef.current.sendCommand('companion_open_url', {
            url: localCmd.url,
          });
          if (cmp.ok) {
            openedVia = 'companion';
            stillBlocked = false;
          }
        }
        setLaunchTarget({
          name: localCmd.name,
          url: localCmd.url,
          searchQuery: localCmd.searchQuery,
          popupBlocked: stillBlocked,
          launchedVia: openedVia,
          copiedUrl: false,
        });
        const msg = stillBlocked
          ? `Auto-popup was blocked by your browser. Click Open ${localCmd.name} below.`
          : `Opened ${localCmd.name} for you.`;
        setJarvisSubtitle(msg);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'open_web_app',
          source: openedVia === 'companion' ? 'companion' : 'local',
          status: 'COMPLETED',
          detail: `${msg} (${localCmd.url})`,
          verified: true,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'computer_action') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        const needsCompanion = localCmd.action.startsWith('companion_');
        if (needsCompanion && !companionRef.current?.connected) {
          const failMsg = `Desktop Companion is offline on your PC, Sir, so I could not execute "${localCmd.label}". Connect Desktop Companion in System Status first.`;
          setErrorMessage(failMsg);
          setJarvisSubtitle(failMsg);
          setTaskState('FAILED');
          onRecordExecutionLog({
            command: rawCommand,
            intent: localCmd.action,
            source: 'companion',
            status: 'FAILED',
            detail: failMsg,
            verified: false,
          });
          await speakWithAgentVoice(failMsg, { updateCoreState: true });
          return true;
        }
        handleComputerActionSignal({
          action: localCmd.action,
          target: localCmd.target,
          value: localCmd.value,
          subAction: localCmd.subAction,
          x: localCmd.x,
          y: localCmd.y,
          keys: localCmd.keys,
          requiresConfirmation: localCmd.requiresConfirmation,
        });
        if (localCmd.requiresConfirmation) {
          const msg = `Confirmation card is ready on screen to ${localCmd.label}, Sir.`;
          setJarvisSubtitle(msg);
          setTaskState('SCHEDULED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
        }
        return true;
      }

      if (localCmd.type === 'browser_automation') {
        if (localCmd.action === 'stop_automation') {
          await onAbortBrowserAction();
          stopAllSpeaking();
          const msg = 'Stopped browser automation.';
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState('COMPLETED');
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'browser_abort',
            source: 'local',
            status: 'COMPLETED',
            detail: msg,
            verified: true,
          });
          return true;
        }

        setCoreState('executing');
        setTaskState('EXECUTING');
        setShowBrowserHud(true);
        if (configRef.current.soundFeedbackEnabled !== false) {
          playStateCue('searching', Math.max(0.05, configRef.current.voiceVolume * 0.16));
        }

        // If user asked for desktop tab/scroll actions while Companion is connected, dispatch to real Chrome too
        let desktopOpenedMsg = '';
        const companionTabAction =
          localCmd.action === 'scroll'
            ? localCmd.direction === 'up' || localCmd.direction === 'top'
              ? 'scroll_up'
              : 'scroll_down'
            : localCmd.action;
        if (
          companionRef.current?.connected &&
          (companionTabAction === 'scroll_down' ||
            companionTabAction === 'scroll_up' ||
            companionTabAction === 'back' ||
            companionTabAction === 'forward' ||
            companionTabAction === 'new_tab' ||
            companionTabAction === 'close_tab')
        ) {
          const cmp = await companionRef.current.sendCommand('companion_browser_action', {
            action: companionTabAction,
            url: localCmd.url,
          });
          if (cmp.ok) {
            desktopOpenedMsg = cmp.message;
          }
        }

        const res = await onExecuteBrowserAction({
          action: localCmd.action,
          url: localCmd.url,
          engine: localCmd.engine,
          query: localCmd.query,
          resultIndex: localCmd.resultIndex,
          direction: localCmd.direction,
          targetText: localCmd.targetText,
        });

        // If Companion is connected and we navigated/opened a concrete result URL, mirror in desktop browser cleanly
        if (
          res.ok &&
          res.state?.currentUrl &&
          companionRef.current?.connected &&
          (localCmd.action === 'navigate' ||
            localCmd.action === 'open_result' ||
            localCmd.action === 'search')
        ) {
          void companionRef.current
            .sendCommand('companion_browser_action', {
              action: 'navigate',
              url: res.state.currentUrl,
            })
            .catch(() => {});
        }

        const replyMsg = res.ok ? desktopOpenedMsg || res.message : res.message;
        setJarvisSubtitle(replyMsg);
        setActionNotice(res.ok ? replyMsg : null);
        if (!res.ok) setErrorMessage(replyMsg);
        setTaskState(res.ok ? 'COMPLETED' : 'FAILED');
        if (res.ok && configRef.current.soundFeedbackEnabled !== false) {
          playStateCue('completed', Math.max(0.05, configRef.current.voiceVolume * 0.16));
          setRecentCompletedFlash(true);
          window.setTimeout(() => setRecentCompletedFlash(false), 3200);
        }
        onRecordSpokenTurn('model', replyMsg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: `browser_${localCmd.action}`,
          source: 'local',
          status: res.ok ? 'COMPLETED' : 'FAILED',
          detail: replyMsg,
          verified: res.ok,
        });
        await speakWithAgentVoice(replyMsg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'monitor_command') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        let msg = '';
        let ok = true;

        if (localCmd.action === 'add' && localCmd.topic) {
          const created = await onCreateMonitor({
            query: localCmd.topic,
            officialOnly: localCmd.officialOnly,
          });
          if (created) {
            setShowLeftPanel(true);
            setActiveLeftTab('monitors');
            msg = created.duplicate
              ? `I am already monitoring ${created.topic.label}.`
              : created.initialUpdate
              ? `Monitoring ${created.topic.label}. Latest update: ${created.initialUpdate.headline}.`
              : `Now monitoring ${created.topic.label} every ${created.topic.intervalMinutes} minutes.`;
          } else {
            ok = false;
            msg = `Unable to create monitor for "${localCmd.topic}".`;
          }
        } else if (localCmd.action === 'list') {
          setShowLeftPanel(true);
          setActiveLeftTab('monitors');
          const list = monitorTopicsRef.current;
          msg =
            list.length === 0
              ? 'You are not monitoring any topics right now.'
              : `Monitoring ${list.length} topic${list.length === 1 ? '' : 's'}: ${list
                  .map((m) => `${m.label} (${m.status})`)
                  .join(', ')}.`;
        } else if (localCmd.action === 'stop' && localCmd.topic) {
          const q = localCmd.topic.toLowerCase();
          const match = monitorTopicsRef.current.find(
            (m) => m.label.toLowerCase().includes(q) || m.query.toLowerCase().includes(q)
          );
          if (match) {
            await onDeleteMonitor(match.id);
            msg = `Stopped monitoring ${match.label}.`;
          } else {
            ok = false;
            msg = `No active monitor matched "${localCmd.topic}".`;
          }
        } else if (localCmd.action === 'pause_all') {
          await onPauseAllMonitors();
          msg = 'Paused all proactive internet monitors.';
        } else if (localCmd.action === 'resume_all') {
          await onResumeAllMonitors();
          msg = 'Resumed all internet monitors.';
        } else if (localCmd.action === 'official_only') {
          await onSetOfficialOnlyMonitors(true);
          msg = 'Updated all monitors to notify only on confirmed official announcements.';
        } else if (localCmd.action === 'updates_today') {
          setShowLeftPanel(true);
          setActiveLeftTab('monitors');
          const recent = monitorUpdatesRef.current.slice(0, 4);
          msg =
            recent.length === 0
              ? 'No new verified topic updates have been discovered today.'
              : `Today's updates: ${recent
                  .map((u) => `${u.topicTitle}: ${u.headline} (${u.verification})`)
                  .join('; ')}.`;
        } else {
          ok = false;
          msg = 'Unsupported monitoring command.';
        }

        setJarvisSubtitle(msg);
        if (ok) setActionNotice(msg);
        else setErrorMessage(msg);
        setTaskState(ok ? 'COMPLETED' : 'FAILED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: `monitor_${localCmd.action}`,
          source: 'local',
          status: ok ? 'COMPLETED' : 'FAILED',
          detail: msg,
          verified: ok,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'call_command') {
        let msg = '';
        let ok = true;
        const baseCallCfg = configRef.current.callConfig || {
          enabled: true,
          handlingMode: 'notify_wait' as const,
          busyMode: false,
          busyReplyText: 'Hasan is busy right now and will get back to you shortly.',
          vipContacts: [],
          autoAnswerEnabled: false,
        };

        if (localCmd.action === 'busy_on' || localCmd.action === 'busy_off') {
          const nextBusy = localCmd.action === 'busy_on';
          onUpdateConfig((prev) => ({
            ...prev,
            callConfig: { ...baseCallCfg, busyMode: nextBusy },
          }));
          msg = nextBusy
            ? 'Busy mode is now enabled. Non-urgent notifications will wait quietly.'
            : 'Busy mode is turned off.';
        } else if (
          localCmd.action === 'dnd_on' ||
          localCmd.action === 'dnd_off' ||
          localCmd.action === 'silence_notifications'
        ) {
          const nextDnd = localCmd.action !== 'dnd_off';
          onUpdateConfig((prev) => ({
            ...prev,
            callConfig: {
              ...baseCallCfg,
              handlingMode: nextDnd ? 'silent_dnd' : 'notify_wait',
            },
          }));
          setDesktopContext((prev) => ({ ...prev, doNotDisturb: nextDnd }));
          msg = nextDnd
            ? 'Notifications silenced in Do Not Disturb mode.'
            : 'Notifications restored.';
        } else if (localCmd.action === 'who_calling') {
          const activeCall = incomingCallRef.current;
          msg = activeCall
            ? `${activeCall.callerName} is calling via ${activeCall.appSource}.`
            : 'There is no active incoming call right now.';
        } else if (localCmd.action === 'answer_call') {
          const activeCall = incomingCallRef.current;
          if (!activeCall) {
            ok = false;
            msg = 'No active incoming call to answer.';
          } else {
            onUpdateIncomingCall((prev) =>
              prev ? { ...prev, status: 'answered', actionNote: 'Answered by voice' } : prev
            );
            if (companionRef.current?.connected) {
              void companionRef.current.sendCommand('incoming_call_action', {
                callAction: 'answer',
                callerName: activeCall.callerName,
              });
            }
            msg = `Answering call from ${activeCall.callerName}.`;
          }
        } else if (localCmd.action === 'decline_call') {
          const activeCall = incomingCallRef.current;
          if (!activeCall) {
            ok = false;
            msg = 'No active incoming call right now.';
          } else {
            const useBusy = Boolean(baseCallCfg.busyMode);
            onUpdateIncomingCall((prev) =>
              prev
                ? {
                    ...prev,
                    status: useBusy ? 'busy_replied' : 'declined',
                    actionNote: useBusy ? baseCallCfg.busyReplyText : 'Declined by voice',
                  }
                : prev
            );
            if (companionRef.current?.connected) {
              void companionRef.current.sendCommand('incoming_call_action', {
                callAction: useBusy ? 'busy_reply' : 'decline',
                replyText: baseCallCfg.busyReplyText,
              });
            }
            msg = useBusy
              ? `Informed caller "${baseCallCfg.busyReplyText}".`
              : `Declined incoming call from ${activeCall.callerName}.`;
          }
        }

        setJarvisSubtitle(msg);
        setActionNotice(ok ? msg : null);
        setTaskState(ok ? 'COMPLETED' : 'FAILED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        onRecordExecutionLog({
          command: rawCommand,
          intent: `call_${localCmd.action}`,
          source: 'local',
          status: ok ? 'COMPLETED' : 'FAILED',
          detail: msg,
          verified: ok,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'mode_command') {
        let msg = '';
        if (localCmd.mode === 'sleep') {
          setUserSleepMode(true);
          stopAllSpeaking();
          msg = 'Entering quiet sleep mode. Say "Hey August" whenever you need me.';
          setJarvisSubtitle(msg);
          setTaskState('COMPLETED');
          return true;
        }
        if (localCmd.mode === 'wake') {
          setUserSleepMode(false);
          msg = 'Awake and standing by, Hasan.';
        } else {
          setCareModeActive(true);
          window.setTimeout(() => setCareModeActive(false), 20000);
          msg = "I'm right here, Hasan. Take a breath—tell me what's on your mind.";
        }
        setJarvisSubtitle(msg);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', msg, { aiMode: configRef.current.aiMode });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'time_query') {
        let timeReply = `It is ${new Date().toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        })} on ${new Date().toLocaleDateString([], {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
        })}, Sir.`;
        try {
          const res = await fetch('/api/intelligence/time');
          if (res.ok) {
            const data = (await res.json()) as {
              timeFormatted?: string;
              dateFormatted?: string;
              timezone?: string;
            };
            if (data.timeFormatted && data.dateFormatted) {
              timeReply = `It is ${data.timeFormatted} on ${data.dateFormatted}, Sir.`;
            }
          }
        } catch {
          // use local Date fallback above
        }
        setActiveScopeLabel('Local Execution');
        setJarvisSubtitle(timeReply);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', timeReply, {
          aiMode: configRef.current.aiMode,
          scopeLabel: 'Local Execution',
        });
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'time_query',
          source: 'local',
          status: 'COMPLETED',
          detail: timeReply,
          verified: true,
        });
        await speakWithAgentVoice(timeReply, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'weather_briefing') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        try {
          const headers = await getAuthHeadersRef.current();
          const res = await fetch('/api/intelligence/weather', {
            method: 'POST',
            headers,
            body: JSON.stringify({ location: localCmd.location || 'Dhaka, Bangladesh' }),
          });
          const data = (await res.json()) as {
            weather?: WeatherBriefing;
            quotaStatus?: GeminiQuotaStatus;
            error?: string;
          };
          if (data.quotaStatus) onUpdateQuotaStatus(data.quotaStatus);
          if (!res.ok || !data.weather) {
            throw new Error(data.error || 'Weather lookup unavailable right now.');
          }
          setWeatherCard(data.weather);
          setActiveScopeLabel('Verified Internet');
          const msg = `Weather for ${data.weather.location}, Sir: ${
            data.weather.temperatureC || ''
          } ${data.weather.condition}. ${data.weather.summary}`;
          setJarvisSubtitle(msg);
          setTaskState('COMPLETED');
          onRecordSpokenTurn('model', msg, {
            aiMode: configRef.current.aiMode,
            scopeLabel: 'Verified Internet',
          });
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'weather_briefing',
            source: 'intelligence',
            status: 'COMPLETED',
            detail: msg,
            verified: true,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Unable to fetch weather right now, Sir.';
          setErrorMessage(errMsg);
          setJarvisSubtitle(errMsg);
          setTaskState('FAILED');
          await speakWithAgentVoice(errMsg, { updateCoreState: true, mood: 'sad' });
          return true;
        }
      }

      if (localCmd.type === 'news_briefing') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        try {
          const headers = await getAuthHeadersRef.current();
          const res = await fetch('/api/intelligence/news', {
            method: 'POST',
            headers,
            body: JSON.stringify({ topic: localCmd.topic || 'top world & technology headlines' }),
          });
          const data = (await res.json()) as {
            topic?: string;
            summary?: string;
            items?: NewsBriefingItem[];
            fetchedAt?: string;
            quotaStatus?: GeminiQuotaStatus;
            error?: string;
          };
          if (data.quotaStatus) onUpdateQuotaStatus(data.quotaStatus);
          if (!res.ok) {
            throw new Error(data.error || 'News briefing unavailable.');
          }
          const card = {
            topic: data.topic || localCmd.topic || 'Headlines',
            summary: data.summary || 'Latest verified briefing.',
            items: Array.isArray(data.items) ? data.items : [],
            fetchedAt: data.fetchedAt || new Date().toISOString(),
          };
          setNewsCard(card);
          setActiveScopeLabel('Verified Internet');
          const msg = `${card.summary} ${
            card.items.length > 0
              ? `Top story via ${card.items[0].publisher}: ${card.items[0].headline}.`
              : ''
          }`;
          setJarvisSubtitle(msg);
          setTaskState('COMPLETED');
          onRecordSpokenTurn('model', msg, {
            aiMode: configRef.current.aiMode,
            scopeLabel: 'Verified Internet',
          });
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'news_briefing',
            source: 'intelligence',
            status: 'COMPLETED',
            detail: msg,
            verified: true,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Unable to retrieve news right now, Sir.';
          setErrorMessage(errMsg);
          setJarvisSubtitle(errMsg);
          setTaskState('FAILED');
          await speakWithAgentVoice(errMsg, { updateCoreState: true, mood: 'sad' });
          return true;
        }
      }

      if (localCmd.type === 'maps_query') {
        setCoreState('executing');
        setTaskState('EXECUTING');
        try {
          const headers = await getAuthHeadersRef.current();
          if (localCmd.mode === 'directions') {
            const res = await fetch('/api/maps/routes', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                origin: localCmd.origin || 'Dhaka, Bangladesh',
                destination: localCmd.destination || localCmd.query,
                travelMode: localCmd.travelMode || 'DRIVE',
              }),
            });
            const data = (await res.json()) as {
              route?: MapsRouteSummary;
              quotaExceeded?: boolean;
              error?: string;
            };
            if (res.status === 429 || data.quotaExceeded) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            }
            if (!res.ok || !data.route) {
              throw new Error(data.error || 'Could not compute that route, Sir.');
            }
            setMapsRoute(data.route);
            setMapsPlaces([]);
            setShowMapsCard(true);
            setActiveScopeLabel('Verified Internet');
            const km = (data.route.distanceMeters / 1000).toFixed(1);
            const msg = `Route from ${data.route.originLabel} to ${data.route.destinationLabel}, Sir: ${km} km, approximately ${data.route.durationText}.`;
            setJarvisSubtitle(msg);
            setTaskState('COMPLETED');
            onRecordSpokenTurn('model', msg, {
              aiMode: configRef.current.aiMode,
              scopeLabel: 'Verified Internet',
            });
            onRecordExecutionLog({
              command: rawCommand,
              intent: 'maps_routes',
              source: 'maps',
              status: 'COMPLETED',
              detail: msg,
              verified: true,
            });
            await speakWithAgentVoice(msg, { updateCoreState: true });
            return true;
          }

          const res = await fetch('/api/maps/places-search', {
            method: 'POST',
            headers,
            body: JSON.stringify({ query: localCmd.query }),
          });
          const data = (await res.json()) as {
            places?: MapsPlaceItem[];
            quotaExceeded?: boolean;
            error?: string;
          };
          if (res.status === 429 || data.quotaExceeded) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          if (!res.ok) {
            throw new Error(data.error || 'Places search unavailable.');
          }
          const found = Array.isArray(data.places) ? data.places : [];
          setMapsPlaces(found);
          setMapsRoute(null);
          setShowMapsCard(true);
          setActiveScopeLabel('Verified Internet');
          const msg =
            found.length === 0
              ? `I couldn't find matching places on Google Maps for "${localCmd.query}", Sir.`
              : `Found ${found.length} place${found.length === 1 ? '' : 's'} for "${localCmd.query}", Sir. Top match: ${found[0].name} at ${found[0].address}.`;
          setJarvisSubtitle(msg);
          setTaskState('COMPLETED');
          onRecordSpokenTurn('model', msg, {
            aiMode: configRef.current.aiMode,
            scopeLabel: 'Verified Internet',
          });
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'maps_places',
            source: 'maps',
            status: 'COMPLETED',
            detail: msg,
            verified: found.length > 0,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Google Maps query failed, Sir.';
          setErrorMessage(errMsg);
          setJarvisSubtitle(errMsg);
          setTaskState('FAILED');
          await speakWithAgentVoice(errMsg, { updateCoreState: true, mood: 'sad' });
          return true;
        }
      }

      if (localCmd.type === 'knowledge_query') {
        setCoreState('thinking');
        setTaskState('THINKING');
        const rag = await searchKnowledgeVault(
          localCmd.query,
          knowledgeDocsRef.current,
          knowledgeChunksRef.current,
          getAuthHeadersRef.current
        );
        if (rag.citations.length === 0) {
          setShowLeftPanel(true);
          setActiveLeftTab('knowledge');
          const emptyMsg =
            knowledgeDocsRef.current.length === 0
              ? 'Your Knowledge Vault is currently empty, Sir. Upload PDFs, notes, or Markdown documents in the Knowledge tab first.'
              : `No matching sections were found in your active Knowledge Vault documents for "${localCmd.query}", Sir.`;
          setJarvisSubtitle(emptyMsg);
          setActiveScopeLabel('Internal Knowledge');
          setActiveCitations([]);
          setTaskState('COMPLETED');
          await speakWithAgentVoice(emptyMsg, { updateCoreState: true });
          return true;
        }
        setActiveCitations(rag.citations);
        setActiveScopeLabel('Internal Knowledge');
        const top = rag.citations[0];
        const citationSummary = `From your Knowledge Vault [${top.docName} · ${top.sectionLabel}], Sir: ${top.excerpt}`;
        setJarvisSubtitle(citationSummary);
        setTaskState('COMPLETED');
        onRecordSpokenTurn('model', citationSummary, {
          aiMode: configRef.current.aiMode,
          citations: rag.citations,
          scopeLabel: 'Internal Knowledge',
        });
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'knowledge_rag',
          source: 'rag',
          status: 'COMPLETED',
          detail: `Cited ${rag.citations.map((c) => `${c.docName} · ${c.sectionLabel}`).join(', ')}`,
          verified: true,
        });
        await speakWithAgentVoice(citationSummary, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'home_assistant') {
        if (!haConnectedRef.current) {
          setShowLeftPanel(true);
          setActiveLeftTab('smarthome');
          const msg =
            'Home Assistant is not paired in this session yet, Sir. Please open the Smart Home tab to connect your instance.';
          setJarvisSubtitle(msg);
          setTaskState('FAILED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }
        const entities = haEntitiesRef.current;
        if (localCmd.action === 'list' || localCmd.action === 'status') {
          setShowLeftPanel(true);
          setActiveLeftTab('smarthome');
          const msg =
            entities.length === 0
              ? 'Home Assistant is connected, Sir, but no controllable devices were returned.'
              : `You have ${entities.length} smart home devices connected, Sir, including ${entities
                  .slice(0, 4)
                  .map((e) => `${e.friendlyName} (${e.state})`)
                  .join(', ')}.`;
          setActiveScopeLabel('Smart Home');
          setJarvisSubtitle(msg);
          setTaskState('COMPLETED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }

        const hint = (localCmd.entityHint || '').toLowerCase();
        const match =
          entities.find(
            (e) =>
              hint &&
              (e.friendlyName.toLowerCase().includes(hint) ||
                e.entityId.toLowerCase().includes(hint))
          ) || entities.find((e) => e.domain === 'light' || e.domain === 'switch');

        if (!match) {
          const msg = `No matching Home Assistant device was found for "${localCmd.entityHint || 'device'}", Sir.`;
          setJarvisSubtitle(msg);
          setTaskState('FAILED');
          await speakWithAgentVoice(msg, { updateCoreState: true, mood: 'sad' });
          return true;
        }

        setCoreState('executing');
        setTaskState('EXECUTING');
        const service =
          localCmd.action === 'set_temperature'
            ? 'set_temperature'
            : localCmd.action === 'turn_off'
            ? match.domain === 'cover'
              ? 'close_cover'
              : 'turn_off'
            : match.domain === 'cover'
            ? 'open_cover'
            : 'turn_on';
        const dataPayload =
          localCmd.action === 'set_temperature' && localCmd.value !== undefined
            ? { temperature: localCmd.value }
            : localCmd.action === 'set_brightness' && localCmd.value !== undefined
            ? { brightness_pct: localCmd.value }
            : undefined;
        const result = await onCallHomeAssistantService({
          domain: match.domain,
          service,
          entityId: match.entityId,
          data: dataPayload,
        });
        const msg = result.ok
          ? `${match.friendlyName} updated (${service.replace('_', ' ')}), Sir.`
          : result.message;
        setActiveScopeLabel('Smart Home');
        setJarvisSubtitle(msg);
        setTaskState(result.ok ? 'COMPLETED' : 'FAILED');
        onRecordSpokenTurn('model', msg, {
          aiMode: configRef.current.aiMode,
          scopeLabel: 'Smart Home',
        });
        onRecordExecutionLog({
          command: rawCommand,
          intent: `ha_${service}`,
          source: 'home_assistant',
          status: result.ok ? 'COMPLETED' : 'FAILED',
          detail: `${match.entityId}: ${msg}`,
          verified: result.ok,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'studio_switch') {
        const mappedSection: CommandSectionId =
          localCmd.studio === 'core'
            ? 'command_center'
            : localCmd.studio === 'dev'
            ? 'dev_studio'
            : localCmd.studio === 'creative'
            ? 'creative_studio'
            : localCmd.studio === 'personal'
            ? 'calendar'
            : localCmd.studio === 'system'
            ? 'pc_control'
            : localCmd.studio === 'skills'
            ? localCmd.subTab === 'agents'
              ? 'agents'
              : localCmd.subTab === 'workflows'
              ? 'workflows'
              : 'tools_skills'
            : 'tools_skills';
        setActiveCommandSection(mappedSection);
        if (localCmd.subTab === 'public_apis') {
          setToolsInitialSubTab('public_apis');
        } else if (mappedSection === 'tools_skills') {
          setToolsInitialSubTab('skills');
        }
        const label = localCmd.subTab
          ? `${localCmd.studio.toUpperCase()} · ${localCmd.subTab.toUpperCase()}`
          : localCmd.studio.toUpperCase();
        const msg = `Switched to ${label}, Sir.`;
        setActionNotice(msg);
        setJarvisSubtitle(msg);
        setTaskState('COMPLETED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'studio_switch',
          source: 'local',
          status: 'COMPLETED',
          detail: msg,
          verified: true,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'app_hub_command') {
        const findCatalog = (id?: string) =>
          APP_INTEGRATION_CATALOG.find((c) => c.appId === id);
        const findRecord = (id: string): AppIntegrationRecord => {
          const existing = appIntegrationsRef.current.find((r) => r.appId === id);
          if (existing) return existing;
          const cat = findCatalog(id) || APP_INTEGRATION_CATALOG[0];
          const now = new Date().toISOString();
          return {
            id: cat.appId,
            appId: cat.appId,
            userId: user?.uid || 'guest',
            appName: cat.appName,
            category: cat.category,
            authMethod: cat.defaultAuthMethod,
            status: 'disconnected',
            platformSupport: [...cat.platformSupport],
            permissions: { ...cat.defaultPermissions },
            privacyMode: 'standard',
            createdAt: now,
            updatedAt: now,
          };
        };

        if (localCmd.action === 'read_notifications') {
          setActiveCommandSection('tools_skills');
          const unread = appNotificationsRef.current.filter((n) => {
            if (localCmd.appId && n.appId !== localCmd.appId) return false;
            const rec = appIntegrationsRef.current.find((r) => r.appId === n.appId);
            if (rec?.privacyMode === 'locked') return false;
            return n.status === 'unread';
          });
          const summary =
            unread.length === 0
              ? `You have no unread ${localCmd.appName || ''} notifications, Sir.`.replace(/\s+/g, ' ')
              : `You have ${unread.length} unread notification${unread.length === 1 ? '' : 's'}: ${unread
                  .slice(0, 3)
                  .map((n) => {
                    const rec = appIntegrationsRef.current.find((r) => r.appId === n.appId);
                    const redact = n.redacted || rec?.privacyMode === 'redacted_previews';
                    return redact
                      ? `${n.appName} notification from ${n.sender} (preview redacted)`
                      : `${n.appName} from ${n.sender}: ${n.preview.slice(0, 80)}`;
                  })
                  .join('; ')}.`;
          setJarvisSubtitle(summary);
          setActionNotice(summary);
          setTaskState('COMPLETED');
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'app_read_notifications',
            source: 'app_hub',
            status: 'COMPLETED',
            detail: summary,
            verified: true,
          });
          await speakWithAgentVoice(summary, { updateCoreState: true });
          return true;
        }

        if (localCmd.action === 'toggle_notifications' && localCmd.appId) {
          const cat = findCatalog(localCmd.appId);
          const rec = findRecord(localCmd.appId);
          await onSaveAppIntegrationRef.current({
            ...rec,
            permissions: {
              ...rec.permissions,
              canMonitorNotifications: Boolean(localCmd.enabled),
            },
            updatedAt: new Date().toISOString(),
          });
          const msg = `${localCmd.enabled ? 'Enabled' : 'Paused'} notifications for ${cat?.appName || localCmd.appId}, Sir.`;
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState('COMPLETED');
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'app_toggle_notifications',
            source: 'app_hub',
            status: 'COMPLETED',
            detail: msg,
            verified: true,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }

        if (localCmd.action === 'privacy_mode' && localCmd.appId && localCmd.privacyMode) {
          const cat = findCatalog(localCmd.appId);
          const rec = findRecord(localCmd.appId);
          await onSaveAppIntegrationRef.current({
            ...rec,
            privacyMode: localCmd.privacyMode,
            updatedAt: new Date().toISOString(),
          });
          const msg = `Set ${cat?.appName || localCmd.appId} privacy mode to ${localCmd.privacyMode.replace('_', ' ')}, Sir.`;
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState('COMPLETED');
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'app_privacy_mode',
            source: 'app_hub',
            status: 'COMPLETED',
            detail: msg,
            verified: true,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }

        if (localCmd.action === 'connect' && localCmd.appId) {
          const cat = findCatalog(localCmd.appId);
          if (cat?.appId === 'google_workspace') {
            try {
              const res = await connectGoogleWorkspaceAccount();
              const rec = findRecord('google_workspace');
              await onSaveAppIntegrationRef.current({
                ...rec,
                authMethod: 'firebase_workspace',
                status: 'connected',
                accountLabel: res.user.email || 'Google Workspace',
                lastVerifiedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
              const msg = `Connected Google Workspace (${res.user.email || 'OAuth verified'}), Sir.`;
              setJarvisSubtitle(msg);
              setActionNotice(msg);
              setTaskState('COMPLETED');
              await speakWithAgentVoice(msg, { updateCoreState: true });
              return true;
            } catch {
              // Fall through to App Hub view
            }
          }
          setActiveCommandSection('tools_skills');
          const msg = `Opened the App Integration Hub so you can authorize ${cat?.appName || localCmd.appName || localCmd.appId}, Sir.`;
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState('COMPLETED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }

        if (localCmd.action === 'disconnect' && localCmd.appId) {
          const cat = findCatalog(localCmd.appId);
          if (localCmd.appId === 'google_workspace') {
            clearWorkspaceAccessToken();
          } else {
            await fetch(`/api/apps/disconnect/${encodeURIComponent(localCmd.appId)}`, {
              method: 'POST',
              credentials: 'include',
            }).catch(() => {});
          }
          const rec = findRecord(localCmd.appId);
          await onSaveAppIntegrationRef.current({
            ...rec,
            status: 'disconnected',
            accountLabel: undefined,
            updatedAt: new Date().toISOString(),
          });
          const msg = `Disconnected ${cat?.appName || localCmd.appId} and cleared session credentials, Sir.`;
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState('COMPLETED');
          onRecordExecutionLog({
            command: rawCommand,
            intent: 'app_disconnect',
            source: 'app_hub',
            status: 'COMPLETED',
            detail: msg,
            verified: true,
          });
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }

        if (localCmd.action === 'send_message' && localCmd.appId && localCmd.recipient && localCmd.text) {
          const cat = findCatalog(localCmd.appId);
          const rec = findRecord(localCmd.appId);
          if (rec.privacyMode === 'locked') {
            const msg = `${cat?.appName || localCmd.appId} is currently locked by privacy controls, Sir.`;
            setJarvisSubtitle(msg);
            setTaskState('FAILED');
            await speakWithAgentVoice(msg, { updateCoreState: true });
            return true;
          }
          if (!rec.permissions.canSendMessages) {
            setActiveCommandSection('tools_skills');
            const msg = `Send Messages permission is disabled for ${cat?.appName || localCmd.appId}. Enable it in App Hub first, Sir.`;
            setJarvisSubtitle(msg);
            setActionNotice(msg);
            setTaskState('FAILED');
            await speakWithAgentVoice(msg, { updateCoreState: true });
            return true;
          }
          setPendingConfirmation({
            id: `app_send_${Date.now()}`,
            toolName: `app_hub:${localCmd.appId}`,
            title: `Confirm ${cat?.appName || localCmd.appName} Message`,
            description: `Send message via ${cat?.appName || localCmd.appName} to "${localCmd.recipient}": "${localCmd.text.slice(0, 140)}"`,
            target: `${cat?.appName || localCmd.appName}: ${localCmd.recipient}`,
            actionType: 'app_send_message',
            args: {
              appId: localCmd.appId,
              appName: cat?.appName || localCmd.appName,
              recipient: localCmd.recipient,
              text: localCmd.text,
            },
            riskLevel: 'high',
          });
          const msg = `Confirmation card is ready to send your ${cat?.appName || localCmd.appName} message to ${localCmd.recipient}, Sir.`;
          setJarvisSubtitle(msg);
          setTaskState('SCHEDULED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }
      }

      if (localCmd.type === 'outgoing_call') {
        const q = localCmd.contactQuery.toLowerCase().trim();
        const matches = contactsRef.current.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.aliases || '').toLowerCase().includes(q) ||
            (c.relation || '').toLowerCase().includes(q) ||
            c.phone.replace(/\s+/g, '').includes(q.replace(/\s+/g, ''))
        );
        if (matches.length === 1 && matches[0].consentToCall) {
          const target = matches[0];
          setPendingConfirmation({
            id: `call_conf_${Date.now()}`,
            toolName: 'smart_calling',
            title: `Confirm Call to ${target.name}`,
            description: `Hand off outgoing call to ${target.name} (${target.phone}) via Windows Phone Link / OS dialer?`,
            target: target.name,
            actionType: 'place_outgoing_call',
            args: { contactName: target.name, phone: target.phone },
            riskLevel: 'high',
          });
          const msg = `Confirmation card is ready to call ${target.name}, Sir.`;
          setJarvisSubtitle(msg);
          setTaskState('SCHEDULED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }
        setActiveCommandSection('calendar');
        const msg =
          matches.length > 1
            ? `Found ${matches.length} contacts matching "${localCmd.contactQuery}". Please pick the right contact in the Calling Hub.`
            : matches.length === 1 && !matches[0].consentToCall
            ? `${matches[0].name} does not have voice calling consent enabled yet. Enable consent in the Calling Hub.`
            : `No saved contact matched "${localCmd.contactQuery}". Opened the Smart Calling Hub so you can add or sync contacts.`;
        setJarvisSubtitle(msg);
        setActionNotice(msg);
        setTaskState('COMPLETED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'outgoing_call_lookup',
          source: 'calling',
          status: 'COMPLETED',
          detail: msg,
          verified: true,
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      if (localCmd.type === 'clipboard_command') {
        if (localCmd.action === 'read') {
          let clipText = '';
          if (companionRef.current?.connected) {
            const res = await companionRef.current.readClipboard();
            if (res.ok && res.data && typeof res.data.text === 'string') {
              clipText = res.data.text;
            }
          }
          if (!clipText && navigator.clipboard?.readText) {
            clipText = await navigator.clipboard.readText().catch(() => '');
          }
          const msg = clipText
            ? `Clipboard contents: "${clipText.slice(0, 180)}"`
            : 'Your clipboard appears empty or browser clipboard read permission was not granted.';
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState(clipText ? 'COMPLETED' : 'FAILED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }
        if (localCmd.action === 'write') {
          const textToCopy = localCmd.text || '';
          let ok = false;
          if (companionRef.current?.connected) {
            const res = await companionRef.current.writeClipboard(textToCopy);
            ok = res.ok;
          }
          if (!ok && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(textToCopy).then(() => {
              ok = true;
            }).catch(() => {});
          }
          const msg = ok
            ? `Copied "${textToCopy.slice(0, 80)}" to your clipboard, Sir.`
            : 'Unable to write to clipboard right now.';
          setJarvisSubtitle(msg);
          setActionNotice(msg);
          setTaskState(ok ? 'COMPLETED' : 'FAILED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }
      }

      if (localCmd.type === 'skill_command') {
        const enabledSkills = skillsRef.current.filter((s) => s.enabled);
        if (localCmd.action === 'list') {
          setActiveCommandSection('tools_skills');
          const msg =
            enabledSkills.length === 0
              ? 'You have no enabled skills yet. Opened the Skills Library so you can create or install skills.'
              : `You have ${enabledSkills.length} active skill${enabledSkills.length === 1 ? '' : 's'}: ${enabledSkills
                  .slice(0, 5)
                  .map((s) => s.name)
                  .join(', ')}.`;
          setJarvisSubtitle(msg);
          setTaskState('COMPLETED');
          await speakWithAgentVoice(msg, { updateCoreState: true });
          return true;
        }
        const q = (localCmd.query || '').toLowerCase();
        const match = enabledSkills.find(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.triggerPattern.toLowerCase().includes(q)
        );
        setActiveCommandSection(match ? 'agents' : 'tools_skills');
        const msg = match
          ? `Triggered skill "${match.name}" (v${match.activeVersion}), Sir. Instructions loaded in Skills & Agents.`
          : `No active skill matched "${localCmd.query}". Opened Skills Library.`;
        setJarvisSubtitle(msg);
        setActionNotice(msg);
        setTaskState(match ? 'COMPLETED' : 'FAILED');
        onRecordExecutionLog({
          command: rawCommand,
          intent: 'skill_command',
          source: 'skills',
          status: match ? 'COMPLETED' : 'FAILED',
          detail: msg,
          verified: Boolean(match),
        });
        await speakWithAgentVoice(msg, { updateCoreState: true });
        return true;
      }

      return false;
    },
    [
      handleComputerActionSignal,
      onAbortBrowserAction,
      onAddTask,
      onCallHomeAssistantService,
      onCreateMonitor,
      onCreateSchedule,
      onDeleteMonitor,
      onExecuteBrowserAction,
      onPauseAllMonitors,
      onRecordExecutionLog,
      onRecordSpokenTurn,
      onResumeAllMonitors,
      onSetOfficialOnlyMonitors,
      onSyncState,
      onToggleTask,
      onUpdateConfig,
      onUpdateEnvironment,
      onUpdateIncomingCall,
      onUpdateQuotaStatus,
      onUpdateSchedule,
      speakWithAgentVoice,
      stopAllSpeaking,
    ]
  );

  // Fallback Text+Tool+TTS Command Runner (used automatically when Gemini Live drops or text bar submitted)
  const executeFallbackVoiceCommand = useCallback(
    async (spokenText: string) => {
      const cleaned = spokenText.trim();
      if (!cleaned) {
        const meta = resolveActiveWakeEngine(
          configRef.current.wakeEngine,
          configRef.current.picovoiceAccessKey
        );
        if (wakeEnabledRef.current && meta.type !== 'manual_only') {
          setCoreState('standby');
          void armWakeStandbyRef.current(false);
        } else {
          setCoreState('idle');
        }
        return;
      }

      // 1800ms deduplication window for rapid duplicate transcripts
      const dedupeKey = cleaned.toLowerCase();
      const nowMs = Date.now();
      if (
        lastExecutedCmdRef.current.key === dedupeKey &&
        nowMs - lastExecutedCmdRef.current.ts < 1800
      ) {
        return;
      }
      lastExecutedCmdRef.current = { key: dedupeKey, ts: nowMs };

      lastUserCommandRef.current = cleaned;
      setVoicePipelineMode('fallback');
      setErrorMessage(null);
      setUserSubtitle(cleaned);
      setJarvisSubtitle('');
      setTaskState('THINKING');
      setCoreState('thinking');

      onRecordSpokenTurn('user', cleaned, {
        aiMode: configRef.current.aiMode,
      });

      // Local deterministic fast-path works with 0 latency and 0 Gemini quota
      const handledLocally = await tryExecuteLocalCommand(cleaned);
      if (handledLocally) {
        return;
      }

      // Guard if Gemini quota cooldown is active (complex AI queries wait cleanly; voice standby stays armed!)
      if (quotaStatusRef.current.limited && quotaStatusRef.current.retryAfterSeconds > 0) {
        const cooldownMsg = `AI reasoning is cooling down for ${quotaStatusRef.current.retryAfterSeconds} seconds. Local voice commands for apps, websites, timers, alarms, browser search, and monitoring remain active.`;
        setErrorMessage(cooldownMsg);
        setJarvisSubtitle(cooldownMsg);
        setTaskState('FAILED');
        onRecordExecutionLog({
          command: cleaned,
          intent: 'gemini_chat',
          source: 'local',
          status: 'FAILED',
          detail: cooldownMsg,
          verified: false,
        });
        await speakWithAgentVoice(cooldownMsg, { updateCoreState: true });
        if (wakeEnabledRef.current) {
          setCoreState('standby');
          void armWakeStandbyRef.current(false);
        }
        return;
      }

      setToolProgressText(
        configRef.current.spokenToolUpdates
          ? 'Processing request via Gemini Brain & Agent Voice...'
          : null
      );

      const localIntent = resolveClientLaunchIntent(cleaned);

      try {
        // Automatic Internal Knowledge RAG grounding if relevant uploaded doc chunks exist
        let ragResult: {
          citations: KnowledgeCitation[];
          contextText: string;
          topScore: number;
        } = { citations: [], contextText: '', topScore: 0 };
        if (knowledgeChunksRef.current.length > 0 && knowledgeDocsRef.current.some((d) => d.enabled)) {
          ragResult = await searchKnowledgeVault(
            cleaned,
            knowledgeDocsRef.current,
            knowledgeChunksRef.current,
            getAuthHeadersRef.current
          );
        }

        const recentHistory = messages
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.text }));
        const finalUserText =
          ragResult.topScore >= 0.42 && ragResult.contextText
            ? `${cleaned}\n\n[Internal Knowledge Context — cite as [Doc · Section] when relevant]:\n${ragResult.contextText}`
            : cleaned;
        recentHistory.push({ role: 'user', text: finalUserText });

        const headers = await getAuthHeadersRef.current();
        const res = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messages: recentHistory,
            state: stateRef.current,
            config: {
              personaPrompt: configRef.current.systemInstruction,
              enabledTools: configRef.current.enabledTools,
              aiMode: configRef.current.aiMode,
              operatingModeId: activeModeId,
              memoryEnabled: configRef.current.memoryEnabled,
              preferredLanguage:
                configRef.current.preferredLanguage || configRef.current.voiceLanguage,
              voiceMoodDefault: configRef.current.voiceMoodDefault || 'normal',
            },
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          providerId?: string;
          model?: string;
          fallbackUsed?: boolean;
          fallbackReason?: string;
          updatedState?: AssistantState;
          trace?: Array<{ toolName: string }>;
          launchTarget?: LaunchTarget;
          memoryProposals?: PendingMemoryProposal[];
          computerActions?: Array<{
            action?: string;
            target?: string;
            value?: string;
            requiresConfirmation?: boolean;
            callId?: string;
          }>;
          publicApiConfirmations?: Array<{
            apiId: string;
            apiName: string;
            category: string;
            authType: string;
            method: string;
            path: string;
            queryParams: Record<string, string>;
            reason: string;
          }>;
          memoriesUsed?: string[];
          schedules?: ScheduledItem[];
          quotaStatus?: GeminiQuotaStatus;
          quotaLimited?: boolean;
          retryAfterSeconds?: number;
          error?: string;
        };

        if (data.quotaStatus) {
          onUpdateQuotaStatus(data.quotaStatus);
        } else if (data.quotaLimited && data.retryAfterSeconds) {
          onUpdateQuotaStatus({
            limited: true,
            retryAfterSeconds: data.retryAfterSeconds,
            lastError: data.error,
          });
        }

        if (!res.ok) {
          throw new Error(data.error || 'Voice fallback request failed.');
        }

        if (Array.isArray(data.schedules)) {
          onSyncSchedulesFromServer(data.schedules);
        }
        if (data.updatedState) {
          onSyncState(data.updatedState);
        }
        if (Array.isArray(data.memoriesUsed)) {
          setLastMemoriesUsed(data.memoriesUsed);
        }
        if (data.launchTarget?.url) {
          dispatchLaunchTarget(data.launchTarget);
        } else if (localIntent?.kind === 'web' && localIntent.url) {
          dispatchLaunchTarget({
            name: localIntent.name,
            url: localIntent.url,
            searchQuery: localIntent.searchQuery,
          });
        }
        if (Array.isArray(data.memoryProposals) && data.memoryProposals.length > 0) {
          setPendingProposals((prev) => [...data.memoryProposals!, ...prev]);
        }
        if (Array.isArray(data.computerActions)) {
          for (const act of data.computerActions) {
            handleComputerActionSignal(act);
          }
        }
        if (Array.isArray(data.publicApiConfirmations) && data.publicApiConfirmations.length > 0) {
          const conf = data.publicApiConfirmations[0];
          setPendingConfirmation({
            id: `pubapi_${conf.apiId}_${Date.now()}`,
            toolName: 'execute_public_api',
            title: `Approve Public API Call: ${conf.apiName}`,
            description: `${conf.method} ${conf.path} (${conf.category} · ${conf.authType}). ${conf.reason}`,
            target: conf.apiName,
            actionType: 'public_api_execute',
            args: conf,
            riskLevel: conf.method !== 'GET' ? 'high' : 'medium',
          });
        }
        if (
          configRef.current.spokenToolUpdates &&
          Array.isArray(data.trace) &&
          data.trace.length > 0
        ) {
          const toolNames = data.trace.map((t) => t.toolName).join(', ');
          setActionNotice(`Executed: ${toolNames}`);
        } else if (data.fallbackUsed || (data.providerId && data.providerId !== 'gemini')) {
          setActionNotice(
            `Provider: ${data.providerId || 'routed'}${data.model ? ` (${data.model})` : ''}${
              data.fallbackUsed ? ' · Failover Active' : ''
            }`
          );
          onRecordExecutionLog({
            command: cleaned,
            intent: data.fallbackUsed ? 'ai_failover' : 'ai_routed_chat',
            source: 'brain',
            status: 'COMPLETED',
            detail:
              data.fallbackReason ||
              `Routed to ${data.providerId || 'provider'} (${data.model || 'default'})`,
            verified: true,
          });
        }
        setTaskState('COMPLETED');
        setToolProgressText(null);

        const reply = data.reply?.trim() || 'Completed your request, Sir.';
        const usedCitations = ragResult.topScore >= 0.42 ? ragResult.citations : [];
        const scopeLabel: AssistantMessage['scopeLabel'] =
          usedCitations.length > 0 ? 'Internal Knowledge' : 'General Reasoning';
        const computedMood = detectResponseMood(
          reply,
          cleaned,
          configRef.current.voiceMoodDefault || 'normal'
        );
        setActiveCitations(usedCitations);
        setActiveScopeLabel(scopeLabel);
        setJarvisSubtitle(reply);
        onRecordSpokenTurn('model', reply, {
          aiMode: configRef.current.aiMode,
          citations: usedCitations,
          mood: computedMood,
          scopeLabel,
        });

        await speakWithAgentVoice(reply, { updateCoreState: true, mood: computedMood });
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Unable to complete command.';
        setErrorMessage(errMsg);
        setJarvisSubtitle(errMsg);
        setTaskState('FAILED');
        setCoreState('error');
        onRecordExecutionLog({
          command: cleaned,
          intent: 'gemini_chat',
          source: 'brain',
          status: 'FAILED',
          detail: errMsg,
          verified: false,
        });
      } finally {
        setToolProgressText(null);
      }
    },
    [
      activeModeId,
      dispatchLaunchTarget,
      handleComputerActionSignal,
      messages,
      onRecordExecutionLog,
      onRecordSpokenTurn,
      onSyncSchedulesFromServer,
      onSyncState,
      onUpdateQuotaStatus,
      speakWithAgentVoice,
      tryExecuteLocalCommand,
    ]
  );

  executeFallbackVoiceCommandRef.current = executeFallbackVoiceCommand;

  const acquireMicStream = useCallback(async (): Promise<MediaStream> => {
    const preferredId = configRef.current.preferredMicDeviceId;
    const baseAudio: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (preferredId) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: { ...baseAudio, deviceId: { exact: preferredId } },
        });
      } catch {
        // Selected device may have been unplugged; fall back cleanly to system default
      }
    }
    return navigator.mediaDevices.getUserMedia({ audio: baseAudio });
  }, []);

  // Record a command via MediaRecorder -> Gemini 3.5 Transcribe -> Brain -> Agent Voice TTS
  const startFallbackVoiceCapture = useCallback(async () => {
    try {
      await stopWakeStandby();
      cleanupLiveSession();
      setVoicePipelineMode('fallback');
      setErrorMessage(null);
      setActionNotice('Direct Microphone Capture active. Speak your command, then tap Send.');
      setUserSubtitle('');
      setJarvisSubtitle('');
      setTaskState('LISTENING');
      setCoreState('listening');

      const stream = await acquireMicStream();
      micStreamRef.current = stream;

      const inputCtx = new AudioContext();
      if (inputCtx.state === 'suspended') await inputCtx.resume();
      inputAudioCtxRef.current = inputCtx;
      const inputAnalyser = inputCtx.createAnalyser();
      inputAnalyser.fftSize = 256;
      inputAnalyser.smoothingTimeConstant = 0.78;
      inputAnalyserRef.current = inputAnalyser;
      const src = inputCtx.createMediaStreamSource(stream);
      src.connect(inputAnalyser);
      setAnalyserRevision((r) => r + 1);

      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);

      fallbackChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      setIsFallbackRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          fallbackChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const chunks = fallbackChunksRef.current;
        fallbackChunksRef.current = [];
        setIsFallbackRecording(false);
        if (micStreamRef.current) {
          micStreamRef.current.getTracks().forEach((t) => t.stop());
          micStreamRef.current = null;
        }
        if (inputAudioCtxRef.current) {
          void inputAudioCtxRef.current.close().catch(() => {});
          inputAudioCtxRef.current = null;
          inputAnalyserRef.current = null;
        }

        if (chunks.length === 0) {
          setCoreState('idle');
          return;
        }

        const blob = new Blob(chunks, {
          type: recorder.mimeType || 'audio/webm',
        });

        setCoreState('thinking');
        setToolProgressText('Transcribing voice command...');
        const reader = new FileReader();
        reader.onloadend = () => {
          const resultStr = typeof reader.result === 'string' ? reader.result : '';
          const b64 = resultStr.split(',')[1] || '';
          if (!b64) {
            setToolProgressText(null);
            setCoreState('idle');
            return;
          }
          void (async () => {
            try {
              const tRes = await fetch('/api/assistant/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  audioBase64: b64,
                  mimeType: recorder.mimeType || 'audio/webm',
                }),
              });
              const tData = (await tRes.json()) as {
                transcript?: string;
                error?: string;
              };
              if (!tRes.ok) {
                throw new Error(tData.error || 'Voice transcription failed.');
              }
              const transcript = (tData.transcript || '').trim();
              if (!transcript) {
                setToolProgressText(null);
                setActionNotice('No speech detected. Tap to Talk to try again.');
                setCoreState(wakeEnabledRef.current ? 'standby' : 'idle');
                if (wakeEnabledRef.current) {
                  void armWakeStandbyRef.current(false);
                }
                return;
              }
              await executeFallbackVoiceCommand(transcript);
            } catch (err) {
              setToolProgressText(null);
              setErrorMessage(
                err instanceof Error ? err.message : 'Unable to transcribe audio.'
              );
              setCoreState('error');
            }
          })();
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      // Automatically close capture after 8s so single-command mode feels effortless
      fallbackSilenceTimerRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 8000);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Microphone access failed for fallback capture.'
      );
      setCoreState('error');
    }
  }, [cleanupLiveSession, executeFallbackVoiceCommand, stopWakeStandby]);

  const handleFinishFallbackRecording = useCallback(() => {
    if (fallbackSilenceTimerRef.current !== null) {
      window.clearTimeout(fallbackSilenceTimerRef.current);
      fallbackSilenceTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  const captureLocalVoiceDuringCooldown = useCallback(async () => {
    await stopWakeStandby();
    setErrorMessage(null);
    setTaskState('LISTENING');
    setCoreState('listening');
    setActionNotice('Listening for your local voice command...');

    const res = await tryOneShotSpeechRecognition({
      language: configRef.current.voiceLanguage,
      onInterim: (partial) => setUserSubtitle(partial),
    });

    if (res.transcript) {
      setActionNotice(null);
      await executeFallbackVoiceCommand(res.transcript);
      return;
    }

    // If browser speech hit 'network' or unsupported AND Desktop Companion is connected on Windows, try OS speech
    if (companionRef.current?.connected) {
      const cmp = await companionRef.current.sendCommand('companion_listen_once', {});
      const cmpText = typeof cmp.data?.transcript === 'string' ? cmp.data.transcript.trim() : '';
      if (cmp.ok && cmpText) {
        setActionNotice(null);
        await executeFallbackVoiceCommand(cmpText);
        return;
      }
    }

    setTaskState('IDLE');
    if (res.error === 'network') {
      setActionNotice(
        'Browser speech recognition reported a network issue. Say "Hey August, <command>" directly or connect Desktop Companion.'
      );
    } else if (res.error === 'not-allowed') {
      setErrorMessage('Microphone permission denied. Allow microphone access in browser settings.');
    } else {
      setActionNotice('No voice command detected. Standing by for "Hey August"...');
    }

    const meta = resolveActiveWakeEngine(
      configRef.current.wakeEngine,
      configRef.current.picovoiceAccessKey
    );
    if (wakeEnabledRef.current && meta.type !== 'manual_only') {
      setCoreState('standby');
      void armWakeStandbyRef.current(false);
    } else {
      setCoreState('idle');
    }
  }, [executeFallbackVoiceCommand, stopWakeStandby]);

  const startVoiceSession = useCallback(
    async (initialPrompt?: string, singleCommand?: boolean) => {
      // Route local deterministic commands BEFORE checking Gemini Live quota cooldown!
      if (initialPrompt && initialPrompt.trim()) {
        if (
          parseLocalCommand(initialPrompt) ||
          (quotaStatusRef.current.limited && quotaStatusRef.current.retryAfterSeconds > 0)
        ) {
          await executeFallbackVoiceCommand(initialPrompt);
          return;
        }
      } else if (quotaStatusRef.current.limited && quotaStatusRef.current.retryAfterSeconds > 0) {
        // Cooldown active and user woke assistant without trailing command -> capture locally by voice cleanly!
        await captureLocalVoiceDuringCooldown();
        return;
      }

      if (wakeLockRef.current) return;
      wakeLockRef.current = true;

      try {
        await stopWakeStandby();
        stopSpeechInterruption();
        cleanupLiveSession();

        singleCommandModeRef.current =
          singleCommand !== undefined
            ? singleCommand
            : !configRef.current.continuousMode;
        modelRespondedRef.current = false;
        turnCompletedRef.current = false;
        interactionIdleRef.current = false;
        turnLaunchDispatchedRef.current = false;
        midTurnRecoveryLockRef.current = false;
        lastUserCommandRef.current = initialPrompt?.trim() || '';

        setErrorMessage(null);
        setActionNotice(null);
        setNeedsUserGesture(false);
        setUserSubtitle(initialPrompt || '');
        setJarvisSubtitle('');
        userTranscriptRef.current = initialPrompt || '';
        jarvisTranscriptRef.current = '';
        memoriesUsedRef.current = [];
        setTaskState('LISTENING');
        setCoreState('waking');

      const stream = await acquireMicStream();
      micStreamRef.current = stream;

        const inputCtx = new AudioContext();
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        if (inputCtx.state === 'suspended') await inputCtx.resume();
        if (outputCtx.state === 'suspended') await outputCtx.resume();

        inputAudioCtxRef.current = inputCtx;
        outputAudioCtxRef.current = outputCtx;

        const inputAnalyser = inputCtx.createAnalyser();
        inputAnalyser.fftSize = 256;
        inputAnalyser.smoothingTimeConstant = 0.78;
        inputAnalyserRef.current = inputAnalyser;

        const outputGain = outputCtx.createGain();
        outputGain.gain.setValueAtTime(
          Math.max(0, Math.min(1, configRef.current.voiceVolume)),
          outputCtx.currentTime
        );
        const outputAnalyser = outputCtx.createAnalyser();
        outputAnalyser.fftSize = 256;
        outputAnalyser.smoothingTimeConstant = 0.78;
        outputGain.connect(outputAnalyser);
        outputAnalyser.connect(outputCtx.destination);
        outputGainRef.current = outputGain;
        outputAnalyserRef.current = outputAnalyser;
        setAnalyserRevision((r) => r + 1);

        const micSource = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        micSource.connect(inputAnalyser);
        inputAnalyser.connect(processor);
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          setVoicePipelineMode('live');
          ws.send(
            JSON.stringify({
              type: 'init',
              state: stateRef.current,
              config: {
                personaPrompt: configRef.current.systemInstruction,
                voiceName: configRef.current.voiceName,
                agentVoiceStyle: configRef.current.agentVoiceStyle,
                aiMode: configRef.current.aiMode,
                memoryEnabled: configRef.current.memoryEnabled,
                enabledTools: configRef.current.enabledTools,
              },
              initialPrompt,
            })
          );
        };

        processor.onaudioprocess = (event) => {
          if (
            isMutedRef.current ||
            ws.readyState !== WebSocket.OPEN ||
            coreStateRef.current === 'standby' ||
            coreStateRef.current === 'idle' ||
            coreStateRef.current === 'disconnected'
          ) {
            return;
          }
          const samples = event.inputBuffer.getChannelData(0);
          const base64 = float32ToInt16Base64(samples, inputCtx.sampleRate);
          ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        };

        ws.onmessage = (event) => {
          let payload: {
            type?: string;
            data?: string;
            speaker?: 'user' | 'jarvis';
            text?: string;
            message?: string;
            toolName?: string;
            status?: 'in_progress' | 'idle';
            state?: AssistantState;
            schedules?: ScheduledItem[];
            target?: LaunchTarget;
            memoriesUsed?: string[];
            proposal?: PendingMemoryProposal;
            action?: string;
            value?: string;
            requiresConfirmation?: boolean;
            callId?: string;
            confirmation?: {
              apiId: string;
              apiName: string;
              category: string;
              authType: string;
              method: string;
              path: string;
              queryParams: Record<string, string>;
              reason: string;
            };
            fallbackRecommended?: boolean;
            quotaLimited?: boolean;
            retryAfterSeconds?: number;
            error?: string;
          };
          try {
            payload = JSON.parse(String(event.data));
          } catch {
            return;
          }

          if (payload.type === 'ready') {
            if (Array.isArray(payload.memoriesUsed)) {
              memoriesUsedRef.current = payload.memoriesUsed;
              setLastMemoriesUsed(payload.memoriesUsed);
            }
            setCoreState(initialPrompt ? 'thinking' : 'listening');
            return;
          }

          if (payload.type === 'tool_progress' && payload.message) {
            setToolProgressText(payload.message);
            if (
              configRef.current.spokenToolUpdates &&
              activeSourcesRef.current.size === 0 &&
              coreStateRef.current !== 'speaking'
            ) {
              void speakWithAgentVoice(payload.message);
            }
            return;
          }

          if (payload.type === 'audio' && payload.data) {
            playPcmChunk(payload.data);
            return;
          }

          if (payload.type === 'open_url' && payload.target?.url) {
            dispatchLaunchTarget(payload.target);
            return;
          }

          if (payload.type === 'memory_proposal' && payload.proposal) {
            setPendingProposals((prev) => [
              payload.proposal!,
              ...prev.filter((p) => p.key !== payload.proposal!.key),
            ]);
            return;
          }

          if (payload.type === 'computer_action') {
            turnLaunchDispatchedRef.current = true;
            handleComputerActionSignal({
              action: payload.action,
              target:
                typeof payload.target === 'string'
                  ? payload.target
                  : payload.target?.name,
              value: payload.value,
              requiresConfirmation: payload.requiresConfirmation,
              callId: payload.callId,
            });
            return;
          }

          if (payload.type === 'public_api_confirmation' && payload.confirmation) {
            const conf = payload.confirmation;
            turnLaunchDispatchedRef.current = true;
            setPendingConfirmation({
              id: `pubapi_live_${conf.apiId}_${Date.now()}`,
              toolName: 'execute_public_api',
              title: `Approve Public API Call: ${conf.apiName}`,
              description: `${conf.method} ${conf.path} (${conf.category} · ${conf.authType}). ${conf.reason}`,
              target: conf.apiName,
              actionType: 'public_api_execute',
              args: conf,
              riskLevel: conf.method !== 'GET' ? 'high' : 'medium',
            });
            return;
          }

          if (payload.type === 'interrupted') {
            clearReturnToStandbyTimer();
            stopQueuedOutputAudio();
            if (jarvisTranscriptRef.current.trim()) {
              onRecordSpokenTurn('model', jarvisTranscriptRef.current.trim(), {
                aiMode: configRef.current.aiMode,
              });
            }
            jarvisTranscriptRef.current = '';
            setJarvisSubtitle('');
            setCoreState('listening');
            return;
          }

          if (payload.type === 'subtitle' && payload.text) {
            if (payload.speaker === 'user') {
              clearReturnToStandbyTimer();
              if (turnCompletedRef.current) {
                if (userTranscriptRef.current.trim()) {
                  onRecordSpokenTurn('user', userTranscriptRef.current.trim(), {
                    aiMode: configRef.current.aiMode,
                    memoriesUsed: memoriesUsedRef.current,
                  });
                }
                if (jarvisTranscriptRef.current.trim()) {
                  onRecordSpokenTurn('model', jarvisTranscriptRef.current.trim(), {
                    aiMode: configRef.current.aiMode,
                  });
                }
                userTranscriptRef.current = '';
                jarvisTranscriptRef.current = '';
                setJarvisSubtitle('');
                turnCompletedRef.current = false;
                turnLaunchDispatchedRef.current = false;
                midTurnRecoveryLockRef.current = false;
              }
              userTranscriptRef.current += payload.text;
              const trimmedUser = userTranscriptRef.current.trim();
              if (trimmedUser) {
                lastUserCommandRef.current = trimmedUser;
              }
              setUserSubtitle(trimmedUser);
            } else if (payload.speaker === 'jarvis') {
              clearReturnToStandbyTimer();
              modelRespondedRef.current = true;
              jarvisTranscriptRef.current += payload.text;
              setJarvisSubtitle(jarvisTranscriptRef.current.trim());
              turnCompletedRef.current = false;
            }
            return;
          }

          if (payload.type === 'turn_complete') {
            turnCompletedRef.current = true;
            setToolProgressText(null);

            const spokenText = jarvisTranscriptRef.current.trim();
            const failedLaunchSpeech =
              /\b(system error occurred|error occurred|unable to (?:open|launch|complete)|couldn't (?:open|launch)|failed to (?:open|launch))\b/i.test(
                spokenText
              );
            const activeCmd =
              lastUserCommandRef.current.trim() ||
              userTranscriptRef.current.trim() ||
              initialPrompt?.trim() ||
              '';

            if (
              failedLaunchSpeech &&
              activeCmd &&
              !turnLaunchDispatchedRef.current &&
              !midTurnRecoveryLockRef.current
            ) {
              midTurnRecoveryLockRef.current = true;
              cleanupLiveSession();
              if (parseLocalCommand(activeCmd)) {
                setActionNotice(null);
                void executeFallbackVoiceCommand(activeCmd);
              } else {
                setActionNotice('Switching to Gemini Brain & Agent Voice...');
                void executeFallbackVoiceCommand(activeCmd);
              }
              return;
            }

            if (activeSourcesRef.current.size === 0) {
              setCoreState('listening');
              scheduleSingleCommandReturnCheck();
            }
            return;
          }

          if (payload.type === 'status') {
            if (payload.status === 'in_progress') {
              clearReturnToStandbyTimer();
              interactionIdleRef.current = false;
              setCoreState((prev) => (prev === 'speaking' ? 'speaking' : 'thinking'));
            } else if (payload.status === 'idle') {
              interactionIdleRef.current = true;
              if (activeSourcesRef.current.size === 0) {
                setCoreState('listening');
                scheduleSingleCommandReturnCheck();
              }
            }
            return;
          }

          if (payload.type === 'schedules_sync' && Array.isArray(payload.schedules)) {
            onSyncSchedulesFromServer(payload.schedules);
            setTaskState('SCHEDULED');
            return;
          }

          if (payload.type === 'state_sync' && payload.state) {
            onSyncState(payload.state);
            return;
          }

          if (payload.type === 'error') {
            if (payload.quotaLimited && payload.retryAfterSeconds) {
              onUpdateQuotaStatus({
                limited: true,
                retryAfterSeconds: payload.retryAfterSeconds,
                lastError: payload.error,
              });
            }
            const recoverableCmd =
              initialPrompt?.trim() ||
              lastUserCommandRef.current.trim() ||
              userTranscriptRef.current.trim() ||
              '';
            cleanupLiveSession();
            if (payload.fallbackRecommended) {
              if (recoverableCmd) {
                setActionNotice('Gemini Live unavailable — running via Agent Voice Fallback.');
                void executeFallbackVoiceCommand(recoverableCmd);
              } else {
                setActionNotice(
                  payload.quotaLimited
                    ? `Gemini quota cooldown (${payload.retryAfterSeconds || 45}s). Use local voice/text commands.`
                    : 'Gemini Live interrupted — switched to Agent Voice Fallback.'
                );
                if (!payload.quotaLimited) {
                  void startFallbackVoiceCapture();
                } else {
                  setCoreState('standby');
                  void armWakeStandbyRef.current(false);
                }
              }
            } else {
              setErrorMessage(
                payload.error || 'Live voice session encountered an unexpected error.'
              );
              setTaskState('FAILED');
              setCoreState('error');
            }
            return;
          }

          if (payload.type === 'closed') {
            cleanupLiveSession();
            const engineMeta = resolveActiveWakeEngine(
              configRef.current.wakeEngine,
              configRef.current.picovoiceAccessKey
            );
            if (wakeEnabledRef.current && engineMeta.type !== 'manual_only') {
              setCoreState('standby');
              void armWakeStandbyRef.current(false);
            } else {
              setCoreState('disconnected');
            }
          }
        };

        ws.onerror = () => {
          const recoverableCmd =
            initialPrompt?.trim() ||
            lastUserCommandRef.current.trim() ||
            userTranscriptRef.current.trim() ||
            '';
          cleanupLiveSession();
          if (recoverableCmd) {
            setActionNotice('Gemini Live unreachable — executing via Agent Voice Fallback.');
            void executeFallbackVoiceCommand(recoverableCmd);
          } else {
            setActionNotice('Live bridge interrupted — switched to Agent Voice Fallback.');
            void startFallbackVoiceCapture();
          }
        };

        ws.onclose = () => {
          if (wsRef.current) {
            cleanupLiveSession();
            setCoreState('disconnected');
          }
        };
      } catch (err) {
        const isNotAllowed =
          err instanceof Error &&
          (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        if (isNotAllowed) {
          setNeedsUserGesture(true);
          setCoreState('idle');
        } else {
          setErrorMessage(
            err instanceof Error ? err.message : 'Unable to start voice session.'
          );
          setCoreState('error');
        }
        cleanupLiveSession();
      } finally {
        wakeLockRef.current = false;
      }
    },
    [
      acquireMicStream,
      captureLocalVoiceDuringCooldown,
      cleanupLiveSession,
      clearReturnToStandbyTimer,
      dispatchLaunchTarget,
      executeFallbackVoiceCommand,
      handleComputerActionSignal,
      onRecordSpokenTurn,
      onSyncSchedulesFromServer,
      onSyncState,
      onUpdateQuotaStatus,
      playPcmChunk,
      scheduleSingleCommandReturnCheck,
      speakWithAgentVoice,
      startFallbackVoiceCapture,
      stopQueuedOutputAudio,
      stopSpeechInterruption,
      stopWakeStandby,
    ]
  );

  const armWakeStandby = useCallback(
    async (isAutoAttempt: boolean) => {
      await stopWakeStandby();
      setErrorMessage(null);

      const engineMeta = resolveActiveWakeEngine(
        configRef.current.wakeEngine,
        configRef.current.picovoiceAccessKey
      );
      if (engineMeta.type === 'manual_only') {
        setCoreState('idle');
        return;
      }

      const controller = await startWakeStandbyEngine({
        preference: configRef.current.wakeEngine,
        picovoiceAccessKey: configRef.current.picovoiceAccessKey,
        language: configRef.current.voiceLanguage,
        sensitivity: configRef.current.wakeSensitivity,
        isAutoAttempt,
        onInterimSubtitle: (text) => {
          setUserSubtitle(text);
        },
        onWakeDetected: (trailingCommand) => {
          playWakeChime(Math.max(0.04, configRef.current.voiceVolume * 0.12));
          void startVoiceSession(
            trailingCommand,
            !configRef.current.continuousMode
          );
        },
        onNeedsGesture: () => {
          setNeedsUserGesture(true);
          setCoreState('idle');
        },
        onError: (msg) => {
          setErrorMessage(msg);
        },
      });

      if (controller) {
        wakeControllerRef.current = controller;
        setNeedsUserGesture(false);
        setCoreState('standby');
        setTelemetry((prev) => ({
          ...prev,
          activeWakeEngineLabel: controller.engineLabel,
        }));
      }
    },
    [startVoiceSession, stopWakeStandby]
  );

  armWakeStandbyRef.current = armWakeStandby;

  // Auto-arm on mount and cleanly pause/resume on browser tab visibility changes
  useEffect(() => {
    const engineMeta = resolveActiveWakeEngine(
      configRef.current.wakeEngine,
      configRef.current.picovoiceAccessKey
    );
    if (
      wakeEnabled &&
      engineMeta.type !== 'manual_only' &&
      !pendingVoicePrompt
    ) {
      void armWakeStandby(true);
    }

    const onVisibilityChange = () => {
      if (document.hidden && coreStateRef.current === 'standby') {
        void stopWakeStandby();
      } else if (
        !document.hidden &&
        wakeEnabledRef.current &&
        coreStateRef.current === 'standby' &&
        !wakeControllerRef.current
      ) {
        void armWakeStandbyRef.current(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopSpeechInterruption();
      void stopWakeStandby();
      cleanupLiveSession();
      agentSpeakerRef.current?.stop();
    };
  }, []); // Mount lifecycle

  // Proactive Spoken Agent Alerts & Completed Timers (respecting gaming/call/busy DND queue)
  useEffect(() => {
    if (!latestAlert || handledAlertIdRef.current === latestAlert.id) return;
    handledAlertIdRef.current = latestAlert.id;

    const busyOrGaming =
      desktopContextRef.current.activity === 'gaming' ||
      desktopContextRef.current.activity === 'call' ||
      desktopContextRef.current.doNotDisturb ||
      Boolean(configRef.current.callConfig?.busyMode) ||
      configRef.current.callConfig?.handlingMode === 'silent_dnd' ||
      userSleepMode;

    // Defer non-urgent updates (e.g. RSS monitor updates) while gaming, in a call, or DND
    if (
      busyOrGaming &&
      latestAlert.kind !== 'alarm' &&
      latestAlert.kind !== 'call' &&
      latestAlert.kind !== 'timer'
    ) {
      setQueuedAlerts((prev) => [latestAlert, ...prev].slice(0, 10));
      return;
    }

    if (
      configRef.current.callConfig?.handlingMode === 'silent_dnd' &&
      latestAlert.kind === 'call'
    ) {
      setQueuedAlerts((prev) => [latestAlert, ...prev].slice(0, 10));
      return;
    }

    if (!configRef.current.proactiveVoiceAlerts) return;
    if (configRef.current.soundFeedbackEnabled !== false) {
      playTimerCompleteChime(Math.max(0.05, configRef.current.voiceVolume * 0.22));
    }
    if (coreStateRef.current !== 'speaking' && !isLiveConnected) {
      setJarvisSubtitle(latestAlert.spokenText);
      void speakWithAgentVoice(latestAlert.spokenText, { updateCoreState: true });
    } else if (coreStateRef.current !== 'speaking') {
      void speakWithAgentVoice(latestAlert.spokenText, { updateCoreState: false });
    }
  }, [latestAlert, isLiveConnected, speakWithAgentVoice, userSleepMode]);

  // Flush queued spoken updates once user exits gaming/call/busy/DND
  useEffect(() => {
    const busyNow =
      desktopContext.activity === 'gaming' ||
      desktopContext.activity === 'call' ||
      desktopContext.doNotDisturb ||
      Boolean(config.callConfig?.busyMode) ||
      config.callConfig?.handlingMode === 'silent_dnd' ||
      userSleepMode;
    if (!busyNow && queuedAlerts.length > 0 && configRef.current.proactiveVoiceAlerts) {
      const batch = queuedAlerts.slice(0, 3);
      setQueuedAlerts([]);
      const summary = `While you were busy, you received ${batch.length} update${
        batch.length === 1 ? '' : 's'
      }: ${batch.map((a) => a.spokenText).join(' ')}`;
      setJarvisSubtitle(summary);
      void speakWithAgentVoice(summary, { updateCoreState: !isLiveConnected });
    }
  }, [
    config.callConfig?.busyMode,
    config.callConfig?.handlingMode,
    desktopContext.activity,
    desktopContext.doNotDisturb,
    isLiveConnected,
    queuedAlerts,
    speakWithAgentVoice,
    userSleepMode,
  ]);

  // Re-arm standby if wakeEngine / Picovoice key changes while not in an active call
  useEffect(() => {
    if (!isLiveConnected && wakeEnabled && !needsUserGesture) {
      const meta = resolveActiveWakeEngine(
        config.wakeEngine,
        config.picovoiceAccessKey
      );
      if (meta.type === 'manual_only') {
        void stopWakeStandby();
        setCoreState('idle');
      } else if (coreState === 'standby' || coreState === 'idle') {
        void armWakeStandby(true);
      }
    }
  }, [config.wakeEngine, config.picovoiceAccessKey]);

  // Handle cross-tab or History prompt triggers ("Run Briefing", History "Re-run")
  useEffect(() => {
    if (!pendingVoicePrompt) return;
    const prompt = pendingVoicePrompt;
    onConsumePendingPrompt();

    if (
      isLiveConnected &&
      coreStateRef.current !== 'waking' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      clearReturnToStandbyTimer();
      modelRespondedRef.current = false;
      turnCompletedRef.current = false;
      interactionIdleRef.current = false;
      turnLaunchDispatchedRef.current = false;
      midTurnRecoveryLockRef.current = false;
      lastUserCommandRef.current = prompt.trim();
      setUserSubtitle(prompt);
      setJarvisSubtitle('');
      userTranscriptRef.current = prompt;
      jarvisTranscriptRef.current = '';
      setCoreState('thinking');
      wsRef.current.send(JSON.stringify({ type: 'text_prompt', text: prompt }));
    } else {
      void startVoiceSession(prompt, !configRef.current.continuousMode);
    }
  }, [
    pendingVoicePrompt,
    onConsumePendingPrompt,
    isLiveConnected,
    clearReturnToStandbyTimer,
    startVoiceSession,
  ]);

  const handleEnableAutoVoice = () => {
    setWakeEnabled(true);
    setNeedsUserGesture(false);
    const meta = resolveActiveWakeEngine(
      config.wakeEngine,
      config.picovoiceAccessKey
    );
    if (meta.type !== 'manual_only') {
      void armWakeStandby(false);
    } else {
      void startVoiceSession(undefined, !config.continuousMode);
    }
  };

  const handleStopListening = () => {
    setWakeEnabled(false);
    agentSpeakerRef.current?.stop();
    void stopWakeStandby();
    cleanupLiveSession();
    setCoreState('idle');
  };

  const handleWakeNow = () => {
    agentSpeakerRef.current?.stop();
    setUserSleepMode(false);
    playWakeChime(Math.max(0.04, configRef.current.voiceVolume * 0.12));

    if (quotaStatusRef.current.limited && quotaStatusRef.current.retryAfterSeconds > 0) {
      void captureLocalVoiceDuringCooldown();
      return;
    }

    void startVoiceSession(undefined, !configRef.current.continuousMode);
  };

  const handleTestAgentVoice = useCallback(() => {
    setIsTestingVoice(true);
    agentSpeakerRef.current?.stop();
    const sample =
      'J.A.R.V.I.S. Agent Voice calibrated. Tasks, timers, and voice telemetry are standing by.';
    setJarvisSubtitle(sample);
    void speakWithAgentVoice(sample, {
      updateCoreState: !isLiveConnected,
    }).finally(() => {
      setIsTestingVoice(false);
    });
  }, [isLiveConnected, speakWithAgentVoice]);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRootRef.current) {
        await stageRootRef.current.requestFullscreen();
        setCinematicMode(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setCinematicMode(false);
      } else {
        setCinematicMode((prev) => !prev);
      }
    } catch {
      setCinematicMode((prev) => !prev);
    }
  };

  const handleAnalyzeScreenshot = async () => {
    if (!screenshotPreview) return;
    setScreenshotPreview((prev) => (prev ? { ...prev, analyzing: true } : prev));
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              text: 'Briefly describe what is visible on this captured screen and highlight any actionable context.',
            },
          ],
          state,
          imageBase64: screenshotPreview.dataUrl,
          config: {
            personaPrompt: config.systemInstruction,
            enabledTools: ['search'],
            aiMode: config.aiMode,
            memoryEnabled: config.memoryEnabled,
          },
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setScreenshotPreview((prev) =>
        prev
          ? { ...prev, analyzing: false, analysis: data.reply || 'Analyzed.' }
          : prev
      );
    } catch (err) {
      setScreenshotPreview((prev) =>
        prev ? { ...prev, analyzing: false } : prev
      );
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to analyze screenshot.'
      );
    }
  };

  const handleDownloadCompanion = () => {
    const blob = new Blob([DESKTOP_COMPANION_SCRIPT], {
      type: 'text/javascript;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jarvis-companion.mjs';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleStartCompanion = () => {
    setActiveCommandSection('pc_control');
    setActiveRightTab('pcvision');
    setActionNotice(
      'Run start-companion.bat (or "node jarvis-companion.mjs" + "python jarvis_windows_agent.py") on your Windows PC, then click Connect Companion.'
    );
  };

  const handleRefreshOcrTargets = useCallback(() => {
    const bridge = companionRef.current;
    if (!bridge?.connected) return;
    void bridge.listMonitors().then((res) => {
      const raw = res.data?.monitors;
      if (res.ok && Array.isArray(raw)) {
        setAvailableMonitors(raw as MonitorDisplayInfo[]);
      }
    });
    void bridge.sendCommand('companion_list_windows', {}).then((res) => {
      const wins = res.data?.windows;
      if (res.ok && Array.isArray(wins)) {
        setOpenWindows(
          wins
            .filter((w): w is { title: string; hwnd?: number } => Boolean(w && typeof (w as { title?: unknown }).title === 'string'))
            .slice(0, 40)
        );
      }
    });
  }, []);

  const handleCancelScreenOcr = useCallback(() => {
    const bridge = companionRef.current;
    const reqId = screenCaptureProgress?.requestId;
    if (bridge?.connected) {
      void bridge.cancelScreenOcr(reqId);
    }
    setPendingConfirmation((prev) =>
      prev && (prev.actionType === 'companion_screen_ocr' || prev.actionType === 'capture_screenshot')
        ? null
        : prev
    );
    setScreenCaptureProgress({
      phase: 'error',
      providerStatus: 'Failed',
      provider: bridge?.connected ? 'companion' : 'none',
      requestId: reqId,
      message: 'Screen capture & OCR cancelled by operator.',
      error: 'Cancelled',
      updatedAt: new Date().toISOString(),
    });
    setTaskState('FAILED');
  }, [screenCaptureProgress?.requestId]);

  const handleConnectCompanion = useCallback(() => {
    const bridge = companionRef.current;
    if (!bridge) return;
    bridge.enableAutoConnect(true);
    void bridge
      .connect(config.companionUrl || 'ws://127.0.0.1:4849', config.companionPairingToken, {
        manual: true,
      })
      .then((ok) => {
        if (!ok) {
          setErrorMessage(
            bridge.getSnapshot().diagnostic ||
              'Desktop Companion did not respond on local port 4849. Start jarvis-companion.mjs on your PC first.'
          );
        } else {
          setErrorMessage(null);
          setActionNotice('Desktop Companion authenticated and paired.');
          handleRefreshOcrTargets();
        }
      });
  }, [config.companionPairingToken, config.companionUrl, handleRefreshOcrTargets]);

  const handleToggleDesktopAwareness = useCallback(
    (enabled: boolean) => {
      onUpdateConfig((prev) => ({
        ...prev,
        desktopAwarenessEnabled: enabled,
      }));
      setDesktopContext((prev) => ({
        ...prev,
        enabled,
        activity: enabled ? prev.activity : 'idle',
        source: enabled && telemetry.companionConnected ? 'companion' : 'offline',
      }));
      if (companionRef.current?.connected) {
        void companionRef.current
          .sendCommand('desktop_awareness_toggle', { enabled })
          .then((res) => {
            if (res.ok && enabled && res.data?.activity) {
              setDesktopContext({
                enabled: true,
                activeApp: String(res.data.activeApp || 'Desktop'),
                windowTitle: String(res.data.windowTitle || ''),
                activity: res.data.activity as DesktopAwarenessState['activity'],
                doNotDisturb: res.data.activity === 'dnd',
                source: 'companion',
                updatedAt: new Date().toISOString(),
              });
            }
          });
      }
      setActionNotice(
        enabled
          ? 'Opt-in desktop window awareness enabled.'
          : 'Desktop window awareness paused (Privacy Kill Switch).'
      );
    },
    [onUpdateConfig, telemetry.companionConnected]
  );

  const statusTextMap: Record<JarvisLogoState, string> = {
    idle: 'IDLE',
    standby: 'WAKE STANDBY',
    waking: 'WAKING',
    listening: isMuted ? 'MUTED' : 'LISTENING',
    thinking: 'PROCESSING',
    executing: 'EXECUTING',
    speaking: 'SPEAKING',
    timer: 'TIMER ACTIVE',
    alarm: 'ALARM RINGING',
    reminder: 'REMINDER',
    searching: 'SEARCHING WEB',
    browser: 'BROWSER CONTROL',
    gaming: 'GAMING MODE',
    focus: 'FOCUS MODE',
    care: 'CARE MODE',
    sleep: 'SLEEP MODE',
    completed: 'COMPLETED',
    error: 'ERROR',
    disconnected: 'DISCONNECTED',
  };

  // Compute live timers cleanly from persistent schedules (survives refreshes!) + legacy state.timers
  const activeTimersList = schedules
    .filter(
      (s) =>
        s.kind === 'timer' &&
        (s.status === 'scheduled' || s.status === 'snoozed')
    )
    .map((s) => {
      const total = Math.max(1, s.durationSeconds || 60);
      const remaining = s.paused
        ? Math.max(0, s.remainingSecondsWhenPaused ?? total)
        : Math.max(
            0,
            Math.ceil((new Date(s.snoozedUntil || s.triggerAt).getTime() - hudNowMs) / 1000)
          );
      return {
        id: s.id,
        label: s.title,
        totalSeconds: total,
        remainingSeconds: remaining,
        paused: Boolean(s.paused),
      };
    });

  const focusedTimer =
    activeTimersList.find((t) => t.id === selectedTimerId) ||
    activeTimersList[0] ||
    null;

  const ringingAlarm = schedules.find(
    (s) =>
      (s.kind === 'alarm' || s.kind === 'timer') &&
      s.status === 'triggered' &&
      s.triggeredAt &&
      hudNowMs - new Date(s.triggeredAt).getTime() < 90_000
  );

  // 16-State priority resolver for the 3D AI Entity
  const effectiveCoreState: JarvisLogoState = (() => {
    if (
      coreState === 'error' ||
      coreState === 'listening' ||
      coreState === 'speaking' ||
      coreState === 'thinking' ||
      coreState === 'waking' ||
      coreState === 'executing'
    ) {
      return coreState;
    }
    if (ringingAlarm && ringingAlarm.kind === 'alarm') return 'alarm';
    if (browserSnapshot.status === 'running') {
      return /search/i.test(browserSnapshot.steps[0]?.step || '')
        ? 'searching'
        : 'browser';
    }
    if (latestAlert?.kind === 'reminder') return 'reminder';
    if (focusedTimer && !focusedTimer.paused && focusedTimer.remainingSeconds > 0) {
      return 'timer';
    }
    if (recentCompletedFlash) return 'completed';
    if (config.desktopAwarenessEnabled && desktopContext.activity === 'gaming') {
      return 'gaming';
    }
    if (careModeActive) return 'care';
    if (state.environment.focusMode) return 'focus';
    if (userSleepMode) return 'sleep';
    return coreState;
  })();

  const activeTimerProgress = focusedTimer
    ? focusedTimer.remainingSeconds / Math.max(1, focusedTimer.totalSeconds)
    : 0;

  const micPrivacyStatus = isMuted
    ? 'MUTED'
    : isLiveConnected
    ? 'ACTIVE (LIVE)'
    : coreState === 'standby'
    ? 'STANDBY (WAKE)'
    : 'OFF';

  const hostnameLabel = (() => {
    if (!launchTarget) return '';
    try {
      return new URL(launchTarget.url).hostname;
    } catch {
      return launchTarget.url;
    }
  })();

  const voiceStatusDetail =
    voicePipelineMode === 'fallback'
      ? 'Agent Voice Fallback (Transcribe + TTS)'
      : isLiveConnected
      ? `Gemini Live (${config.voiceName})`
      : 'Gemini Live + TTS Fallback Ready';

  const activeApprovedMemoryKeys = new Set(
    state.memory.filter((m) => m.approved !== false).map((m) => m.key)
  );
  const visibleMemoriesUsed = lastMemoriesUsed.filter((k) =>
    activeApprovedMemoryKeys.has(k)
  );

  const openTasksCount = state.tasks.filter((t) => !t.completed).length;
  const unreadAppNotifsCount = appNotifications.filter((n) => n.status === 'unread').length;

  const coreStageSlot = (
    <div className="flex flex-col items-center text-center w-full">
      <Jarvis3DCore
        coreState={effectiveCoreState}
        inputAnalyser={inputAnalyserRef.current}
        outputAnalyser={outputAnalyserRef.current || fallbackAnalyserRef.current}
        standbyAnalyser={standbyAnalyserRef.current}
        isMuted={isMuted}
        visualQuality={config.visualQuality || 'balanced'}
        avatarMode={avatarMode}
        timerProgress={activeTimerProgress}
        onCoreClick={() => {
          if (isFallbackRecording) {
            handleFinishFallbackRecording();
          } else if (!isLiveConnected) {
            handleWakeNow();
          } else {
            setIsMuted((prev) => !prev);
          }
        }}
      />

      <h1 className="mt-2 text-xl sm:text-2xl font-hud font-bold tracking-[0.24em] text-cyan-50">
        AUGUST
      </h1>
      <p className="mt-0.5 text-[11px] font-mono uppercase tracking-[0.2em] text-cyan-300/85">
        J.A.R.V.I.S. AI CORE · {statusTextMap[effectiveCoreState]}
      </p>
      {(userSubtitle || jarvisSubtitle) && (
        <p className="mt-2 text-xs text-slate-200 max-w-md line-clamp-2 px-2">
          {jarvisSubtitle || userSubtitle}
        </p>
      )}
    </div>
  );

  const hasContextualHuds = Boolean(
    errorMessage ||
      actionNotice ||
      latestAlert ||
      toolProgressText ||
      weatherCard ||
      newsCard ||
      showMapsCard ||
      (incomingCall && incomingCall.status === 'ringing') ||
      ringingAlarm ||
      focusedTimer ||
      (browserSnapshot.status !== 'idle' &&
        (showBrowserHud ||
          browserSnapshot.active ||
          browserSnapshot.results.length > 0 ||
          browserSnapshot.status === 'awaiting_confirmation')) ||
      queuedAlerts.length > 0 ||
      launchTarget ||
      pendingProposals.length > 0 ||
      pendingConfirmation ||
      screenshotPreview
  );

  return (
    <div
      ref={stageRootRef}
      className={`relative rounded-2xl overflow-hidden bg-[#04070d] text-slate-100 border border-cyan-500/20 shadow-[0_24px_80px_-20px_rgba(6,182,212,0.18)] ${
        isFullscreen ? 'min-h-screen rounded-none border-0' : 'min-h-[820px]'
      } flex`}
    >
      {/* Left Navigation Sidebar */}
      <CommandSidebar
        activeSection={activeCommandSection}
        onSelectSection={setActiveCommandSection}
        badges={{
          tasks: openTasksCount,
          conversations: messages.length,
          tools: skills.length + appIntegrations.length,
        }}
        coreState={effectiveCoreState}
        isLiveConnected={isLiveConnected}
        isMuted={isMuted}
        focusMode={Boolean(state.environment.focusMode)}
        onToggleFocusMode={() =>
          onUpdateEnvironment({ focusMode: !state.environment.focusMode })
        }
        onTapVoiceOrb={() => {
          if (isFallbackRecording) {
            handleFinishFallbackRecording();
          } else if (isLiveConnected) {
            setIsMuted((prev) => !prev);
          } else if (needsUserGesture) {
            handleEnableAutoVoice();
          } else {
            handleWakeNow();
          }
        }}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      {/* Right Main Command Deck */}
      <div className="flex-1 min-w-0 flex flex-col bg-[radial-gradient(circle_at_50%_18%,rgba(14,165,233,0.1),rgba(4,7,13,0.98)_75%)]">
        <CommandTopBar
          user={user}
          authLoading={authLoading}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          companionState={telemetry.companionState}
          companionConnected={telemetry.companionConnected}
          quotaStatus={quotaStatus}
          activeAlertsCount={unreadAppNotifsCount + pendingProposals.length}
          activeModeId={activeModeId}
          isFullscreen={isFullscreen}
          showLegacySidePanels={showLegacySidePanels}
          onToggleFullscreen={() => void handleToggleFullscreen()}
          onToggleLegacySidePanels={() => setShowLegacySidePanels((prev) => !prev)}
          onOpenSearch={() => setCommandSearchOpen(true)}
          onOpenMobileNav={() => setMobileSidebarOpen(true)}
          onSelectSection={setActiveCommandSection}
        />

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5">
          {/* Floating Contextual HUD Strip (Notices, Approvals, Timers, Alarms, Maps, Weather, Calls) */}
          {hasContextualHuds && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {errorMessage && (
                  <div className="max-w-xl px-3.5 py-2 rounded-xl bg-rose-950/90 border border-rose-500/45 text-xs text-rose-200 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{errorMessage}</span>
                    <button
                      type="button"
                      onClick={() => setErrorMessage(null)}
                      aria-label="Dismiss error"
                      className="text-rose-300 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {actionNotice && !errorMessage && (
                  <div className="max-w-xl px-3.5 py-2 rounded-xl bg-cyan-950/90 border border-cyan-500/35 text-xs text-cyan-200 flex items-center gap-2">
                    <span>{actionNotice}</span>
                    <button
                      type="button"
                      onClick={() => setActionNotice(null)}
                      aria-label="Dismiss notice"
                      className="text-cyan-300 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {latestAlert && (
                  <div className="max-w-xl px-3.5 py-2 rounded-xl bg-cyan-950/92 border border-cyan-400/50 text-xs text-cyan-100 flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-cyan-300 shrink-0" />
                    <span className="font-medium">{latestAlert.title}</span>
                    {onDismissAlert && (
                      <button
                        type="button"
                        onClick={onDismissAlert}
                        aria-label="Dismiss alert"
                        className="text-cyan-300 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {toolProgressText && (
                  <div className="px-3.5 py-1.5 rounded-lg bg-slate-900/95 border border-cyan-500/30 text-xs font-mono text-cyan-200">
                    {toolProgressText}
                  </div>
                )}
              </div>

              {(weatherCard || newsCard) && (
                <div className="max-w-2xl mx-auto relative">
                  <button
                    type="button"
                    onClick={() => {
                      setWeatherCard(null);
                      setNewsCard(null);
                    }}
                    aria-label="Dismiss weather and news briefing"
                    className="absolute right-2.5 top-2.5 z-10 p-1 rounded bg-slate-900/90 text-slate-400 hover:text-white border border-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <WeatherNewsBriefingCard weather={weatherCard} news={newsCard} />
                </div>
              )}

              {showMapsCard && (
                <div className="max-w-2xl mx-auto relative">
                  <button
                    type="button"
                    onClick={() => setShowMapsCard(false)}
                    aria-label="Close maps card"
                    className="absolute right-2.5 top-2.5 z-10 p-1 rounded bg-slate-900/90 text-slate-400 hover:text-white border border-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <MapsIntelligenceCard
                    apiKey={mapsApiKey}
                    places={mapsPlaces}
                    route={mapsRoute}
                    quotaExceeded={mapsQuotaExceeded}
                    onQuickSearch={(q) => void executeFallbackVoiceCommand(`find ${q} on map`)}
                  />
                </div>
              )}

              {incomingCall && incomingCall.status === 'ringing' && (
                <div className="max-w-lg mx-auto px-4 py-3 bg-[#091526]/95 border border-cyan-400/50 rounded-xl space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Phone className="w-4 h-4 text-cyan-300 shrink-0" />
                      <div>
                        <div className="text-xs font-hud uppercase tracking-wider text-cyan-300">
                          Incoming Call · {incomingCall.appSource}
                        </div>
                        <div className="text-sm font-semibold text-white">
                          {incomingCall.callerName}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateIncomingCall(null)}
                      aria-label="Dismiss call HUD"
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateIncomingCall((prev) =>
                          prev ? { ...prev, status: 'answered', actionNote: 'Answered' } : prev
                        );
                        if (companionRef.current?.connected) {
                          void companionRef.current.sendCommand('incoming_call_action', {
                            callAction: 'answer',
                            callerName: incomingCall.callerName,
                          });
                        }
                        setActionNotice(`Answered call from ${incomingCall.callerName}.`);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-emerald-400 text-slate-950 rounded-lg"
                    >
                      <Phone className="w-3 h-3" />
                      <span>Answer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateIncomingCall((prev) =>
                          prev ? { ...prev, status: 'declined', actionNote: 'Declined' } : prev
                        );
                        if (companionRef.current?.connected) {
                          void companionRef.current.sendCommand('incoming_call_action', {
                            callAction: 'decline',
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium bg-rose-500/20 border border-rose-400/40 text-rose-200 rounded-lg"
                    >
                      <PhoneOff className="w-3 h-3" />
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              )}

              {ringingAlarm && (
                <div className="max-w-lg mx-auto px-4 py-2.5 bg-amber-950/92 border border-amber-400/60 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlarmClock className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="text-xs font-semibold text-white truncate">
                      {ringingAlarm.kind === 'alarm' ? 'Alarm Ringing: ' : 'Timer Done: '}
                      {ringingAlarm.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onUpdateSchedule(ringingAlarm.id, { snoozeMinutes: 5 })}
                      className="px-2.5 py-1 text-xs bg-amber-500/25 border border-amber-400/45 text-amber-100 rounded-lg"
                    >
                      Snooze 5m
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopAllSpeaking();
                        void onUpdateSchedule(ringingAlarm.id, { status: 'completed' });
                      }}
                      className="px-2.5 py-1 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {focusedTimer && (
                <div className="max-w-lg mx-auto px-4 py-2.5 bg-[#081324]/95 border border-cyan-500/40 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Timer className="w-4 h-4 text-cyan-300 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400 truncate">{focusedTimer.label}</div>
                      <div className="text-base font-hud font-bold tabular-nums text-cyan-200">
                        {formatTimerHud(focusedTimer.remainingSeconds)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSchedule(focusedTimer.id, { paused: !focusedTimer.paused })
                      }
                      className="px-2.5 py-1 text-xs bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 rounded-lg"
                    >
                      {focusedTimer.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onUpdateSchedule(focusedTimer.id, { restart: true })}
                      className="px-2 py-1 text-xs bg-slate-900 border border-slate-700 text-slate-200 rounded-lg"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onUpdateSchedule(focusedTimer.id, { status: 'cancelled' })}
                      className="p-1 text-slate-400 hover:text-rose-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {browserSnapshot.status !== 'idle' &&
                (showBrowserHud ||
                  browserSnapshot.active ||
                  browserSnapshot.results.length > 0 ||
                  browserSnapshot.status === 'awaiting_confirmation') && (
                  <div className="max-w-xl mx-auto px-4 py-3 bg-[#081324]/95 border border-cyan-500/40 rounded-xl space-y-2 text-left">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-hud uppercase text-cyan-300">
                          <Globe className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Browser · {browserSnapshot.engine.toUpperCase()} · {browserSnapshot.status}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-white truncate">
                          {browserSnapshot.pageTitle || browserSnapshot.currentUrl || 'Chromium'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowBrowserHud(false)}
                        aria-label="Minimize browser HUD"
                        className="p-1 text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {browserSnapshot.sensitivePrompt && (
                      <div className="p-2 rounded bg-amber-950/75 border border-amber-400/45 space-y-1.5 text-xs">
                        <div className="font-semibold text-amber-200">
                          {browserSnapshot.sensitivePrompt.message}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void onExecuteBrowserAction({
                                action: browserSnapshot.sensitivePrompt!.pendingAction || 'confirm',
                                url: browserSnapshot.sensitivePrompt!.targetUrl,
                                confirmedSensitive: true,
                              })
                            }
                            className="px-3 py-1 text-xs font-semibold bg-amber-400 text-slate-950 rounded"
                          >
                            Confirm &amp; Proceed
                          </button>
                          <button
                            type="button"
                            onClick={() => void onAbortBrowserAction()}
                            className="px-3 py-1 text-xs bg-slate-800 text-slate-200 rounded"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onExecuteBrowserAction({ action: 'scroll', direction: 'down' })}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-900 border border-slate-700 rounded"
                      >
                        <ArrowDown className="w-3 h-3" />
                        <span>Scroll</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onExecuteBrowserAction({ action: 'back' })}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-900 border border-slate-700 rounded"
                      >
                        <ArrowLeft className="w-3 h-3" />
                        <span>Back</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onExecuteBrowserAction({ action: 'read_page' })}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-900 border border-slate-700 text-cyan-200 rounded"
                      >
                        <Radar className="w-3 h-3" />
                        <span>Read Page</span>
                      </button>
                    </div>
                  </div>
                )}

              {queuedAlerts.length > 0 && (
                <div className="max-w-lg mx-auto px-3.5 py-2 rounded-xl bg-slate-900/95 border border-cyan-500/30 flex items-center justify-between gap-2 text-xs">
                  <span>{queuedAlerts.length} queued notification(s).</span>
                  <button
                    type="button"
                    onClick={() => {
                      const first = queuedAlerts[0];
                      setQueuedAlerts([]);
                      if (first) {
                        setJarvisSubtitle(first.spokenText);
                        void speakWithAgentVoice(first.spokenText, { updateCoreState: !isLiveConnected });
                      }
                    }}
                    className="px-2.5 py-1 text-[11px] bg-cyan-500/20 text-cyan-200 rounded-md"
                  >
                    Read Now
                  </button>
                </div>
              )}

              {launchTarget && (
                <div className="max-w-lg mx-auto px-4 py-3 bg-[#0a1426]/92 border border-cyan-500/35 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{launchTarget.name}</div>
                      <div className="text-slate-400 truncate">{hostnameLabel}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLaunchTarget(null)}
                      aria-label="Dismiss launch card"
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={launchTarget.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold bg-cyan-400 text-slate-950 rounded-lg"
                    >
                      <span>Open {launchTarget.name}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() =>
                        void navigator.clipboard
                          ?.writeText(launchTarget.url)
                          .then(() =>
                            setLaunchTarget((p) => (p ? { ...p, copiedUrl: true } : p))
                          )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg"
                    >
                      {launchTarget.copiedUrl ? <Check className="w-3 h-3 text-cyan-300" /> : <Copy className="w-3 h-3" />}
                      <span>{launchTarget.copiedUrl ? 'Copied' : 'Copy URL'}</span>
                    </button>
                    {telemetry.companionConnected && (
                      <button
                        type="button"
                        onClick={() =>
                          void companionRef.current?.sendCommand('companion_open_url', {
                            url: launchTarget.url,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-cyan-950/60 border border-cyan-500/35 text-cyan-200 rounded-lg"
                      >
                        <Laptop className="w-3 h-3" />
                        <span>Open on PC</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {pendingProposals.length > 0 && (
                <div className="max-w-md mx-auto px-4 py-2.5 bg-cyan-950/92 border border-cyan-400/40 rounded-xl flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-cyan-300">{pendingProposals[0].key}:</span>{' '}
                    {pendingProposals[0].value}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const prop = pendingProposals[0];
                        onAddOrUpdateMemory({
                          key: prop.key,
                          value: prop.value,
                          category: prop.category,
                        });
                        setPendingProposals((prev) => prev.slice(1));
                      }}
                      className="px-2.5 py-1 bg-cyan-400 text-slate-950 font-semibold rounded-lg"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingProposals((prev) => prev.slice(1))}
                      className="px-2.5 py-1 bg-slate-800 text-slate-300 rounded-lg"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {pendingConfirmation && (
                <div className="max-w-md mx-auto px-4 py-3 bg-amber-950/92 border border-amber-400/45 rounded-xl space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-amber-200">{pendingConfirmation.title}</div>
                      <p className="text-slate-200 mt-0.5">{pendingConfirmation.description}</p>
                    </div>
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const action = pendingConfirmation;
                        setPendingConfirmation(null);
                        void executeBrowserOrCompanionControl(action.actionType, action.args);
                      }}
                      className="px-3 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-lg"
                    >
                      Confirm &amp; Execute
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          pendingConfirmation.actionType === 'companion_screen_ocr' ||
                          pendingConfirmation.actionType === 'capture_screenshot'
                        ) {
                          setScreenCaptureProgress(null);
                        }
                        setPendingConfirmation(null);
                      }}
                      className="px-3 py-1.5 bg-slate-800 text-slate-200 rounded-lg"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {screenshotPreview && (
                <div className="max-w-md mx-auto p-3 bg-[#0a1426]/95 border border-cyan-500/30 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cyan-200">
                      Captured Frame ({screenshotPreview.width}×{screenshotPreview.height})
                    </span>
                    <button
                      type="button"
                      onClick={() => setScreenshotPreview(null)}
                      aria-label="Close screenshot"
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <img
                    src={screenshotPreview.dataUrl}
                    alt="Captured screen preview"
                    className="w-full max-h-32 object-cover rounded border border-slate-800"
                  />
                  {screenshotPreview.analysis && <p className="text-slate-200">{screenshotPreview.analysis}</p>}
                  <button
                    type="button"
                    disabled={screenshotPreview.analyzing}
                    onClick={() => void handleAnalyzeScreenshot()}
                    className="px-3 py-1 bg-cyan-600 text-white rounded-lg disabled:opacity-60"
                  >
                    {screenshotPreview.analyzing ? 'Analyzing...' : 'Analyze Screen with August'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main Bento Command Center Grid (kept mounted so Three.js WebGL & voice pipeline stay uninterrupted) */}
          <div className={activeCommandSection === 'command_center' ? 'block' : 'hidden'}>
            <CommandCenterGrid
              coreStageSlot={coreStageSlot}
              coreState={effectiveCoreState}
              avatarMode={avatarMode}
              onChangeAvatarMode={setAvatarMode}
              isLiveConnected={isLiveConnected}
              voiceStatusDetail={voiceStatusDetail}
              memories={state.memory}
              tasks={state.tasks}
              schedules={schedules}
              executionLogs={executionLogs}
              monitorUpdates={monitorUpdates}
              appNotifications={appNotifications}
              workflows={workflows}
              agentRuns={agentRuns}
              browserSnapshot={browserSnapshot}
              companionConnected={telemetry.companionConnected}
              companionState={telemetry.companionState}
              pythonAgentConnected={telemetry.pythonAgentConnected}
              haConnected={haConnected}
              haEntities={haEntities}
              pcHardwareTelemetry={pcHardwareTelemetry}
              serverMetrics={serverMetrics}
              llmProviders={llmProviders}
              messageCount={messages.length}
              hudNowMs={hudNowMs}
              activeModeId={activeModeId}
              onSelectSection={setActiveCommandSection}
              onQuickCreateTask={() => setActiveCommandSection('tasks')}
              onCaptureScreenOcr={() =>
                handleComputerActionSignal({ action: 'companion_screen_ocr' })
              }
              onStartVoiceChat={() => {
                if (needsUserGesture) {
                  handleEnableAutoVoice();
                } else if (!isLiveConnected) {
                  handleWakeNow();
                }
              }}
              onRunFirstWorkflow={() => {
                if (workflows.length > 0) {
                  void executeFallbackVoiceCommand(`run workflow ${workflows[0].name}`);
                } else {
                  setActiveCommandSection('workflows');
                }
              }}
            />
          </div>

          {/* Dedicated Interactive Views for All Other 15 Sidebar Sections */}
          {activeCommandSection !== 'command_center' && (
            <CommandSectionViews
              section={activeCommandSection}
              defaultToolsSubTab={toolsInitialSubTab}
              onSelectSection={setActiveCommandSection}
              user={user}
              cloudError={cloudError}
              onSignIn={onSignIn}
              onSignOut={onSignOut}
              coreState={effectiveCoreState}
              voiceStatusDetail={voiceStatusDetail}
              userSubtitle={userSubtitle}
              jarvisSubtitle={jarvisSubtitle}
              activeScopeLabel={activeScopeLabel}
              activeCitations={activeCitations}
              visibleMemoriesUsed={visibleMemoriesUsed}
              isLiveConnected={isLiveConnected}
              isFallbackRecording={isFallbackRecording}
              isMuted={isMuted}
              needsUserGesture={needsUserGesture}
              onWakeNow={handleWakeNow}
              onEnableAutoVoice={handleEnableAutoVoice}
              onStopListening={handleStopListening}
              onToggleMute={() => setIsMuted((p) => !p)}
              onFinishFallbackRecording={handleFinishFallbackRecording}
              onStopSpeaking={() => {
                stopAllSpeaking();
                setActionNotice('Speech stopped.');
              }}
              onRunCommand={(cmd) => void executeFallbackVoiceCommand(cmd)}
              onTestAgentVoice={handleTestAgentVoice}
              isTestingVoice={isTestingVoice}
              state={state}
              config={config}
              messages={messages}
              onUpdateConfig={onUpdateConfig}
              onOpenBackupModal={() => setIsBackupModalOpen(true)}
              onAddTask={onAddTask}
              onToggleTask={onToggleTask}
              onDeleteTask={onDeleteTask}
              onUpdateEnvironment={onUpdateEnvironment}
              schedules={schedules}
              executionLogs={executionLogs}
              quotaStatus={quotaStatus}
              onCreateSchedule={onCreateSchedule}
              onUpdateSchedule={onUpdateSchedule}
              onDeleteSchedule={onDeleteSchedule}
              onClearExecutionLogs={onClearExecutionLogs}
              monitorTopics={monitorTopics}
              monitorUpdates={monitorUpdates}
              onCreateMonitor={onCreateMonitor}
              onUpdateMonitor={onUpdateMonitor}
              onDeleteMonitor={onDeleteMonitor}
              onCheckMonitorNow={onCheckMonitorNow}
              onPauseAllMonitors={onPauseAllMonitors}
              onResumeAllMonitors={onResumeAllMonitors}
              pendingProposals={pendingProposals}
              lastMemoriesUsed={lastMemoriesUsed}
              onApproveProposal={(id) => {
                const prop = pendingProposals.find((p) => p.id === id);
                if (!prop) return;
                onAddOrUpdateMemory({
                  key: prop.key,
                  value: prop.value,
                  category: prop.category,
                });
                setPendingProposals((prev) => prev.filter((p) => p.id !== id));
              }}
              onDismissProposal={(id) =>
                setPendingProposals((prev) => prev.filter((p) => p.id !== id))
              }
              onAddOrUpdateMemory={onAddOrUpdateMemory}
              onDeleteMemory={onDeleteMemory}
              onRequestClearAllMemories={() =>
                setPendingConfirmation({
                  id: `clear_mem_${Date.now()}`,
                  toolName: 'memory_vault',
                  title: 'Confirm Clear All Memories',
                  description: `Permanently delete all ${state.memory.length} saved memories from your vault?`,
                  target: 'All Personal Memories',
                  actionType: 'clear_all_memories',
                  args: {},
                  riskLevel: 'high',
                })
              }
              onRerunHistoryQuery={(q) => void startVoiceSession(q, !config.continuousMode)}
              onDeleteHistoryItem={onDeleteHistoryItem}
              knowledgeDocs={knowledgeDocs}
              knowledgeChunks={knowledgeChunks}
              knowledgeUploading={knowledgeUploading}
              knowledgeError={knowledgeError}
              onUploadKnowledgeFile={onUploadKnowledgeFile}
              onToggleKnowledgeDoc={onToggleKnowledgeDoc}
              onDeleteKnowledgeDoc={onDeleteKnowledgeDoc}
              integrations={integrations}
              haConnected={haConnected}
              haBaseUrl={haBaseUrl}
              haEntities={haEntities}
              haBusy={haBusy}
              haError={haError}
              onConnectHomeAssistant={onConnectHomeAssistant}
              onRefreshHomeAssistant={onRefreshHomeAssistant}
              onDisconnectHomeAssistant={onDisconnectHomeAssistant}
              onToggleHomeAssistantEntity={onToggleHomeAssistantEntity}
              telemetry={telemetry}
              companionBridge={companionBridgeState}
              pcHardwareTelemetry={pcHardwareTelemetry}
              screenOcrSnapshot={screenOcrSnapshot}
              displayCaptureSupport={displayCaptureSupport}
              screenCaptureProgress={screenCaptureProgress}
              availableMonitors={availableMonitors}
              openWindows={openWindows}
              ocrOptions={ocrOptions}
              onChangeOcrOptions={(patch) =>
                setOcrOptions((prev) => ({ ...prev, ...patch }))
              }
              onRefreshOcrTargets={handleRefreshOcrTargets}
              onCancelScreenOcr={handleCancelScreenOcr}
              onCaptureScreenOcr={() =>
                handleComputerActionSignal({ action: 'companion_screen_ocr' })
              }
              agenticSteps={agenticSteps}
              desktopContext={desktopContext}
              onToggleDesktopAwareness={handleToggleDesktopAwareness}
              onConnectCompanion={handleConnectCompanion}
              onDisconnectCompanion={() => companionRef.current?.disconnect(true)}
              onStartCompanion={handleStartCompanion}
              onDownloadCompanionScript={handleDownloadCompanion}
              selectedFolderName={selectedFolderName}
              folderEntries={folderEntries}
              onSelectLocalFolder={() => {
                void pickDirectoryHandle()
                  .then(async (handle) => {
                    dirHandleRef.current = handle;
                    setSelectedFolderName(handle.name);
                    const entries = await listAndSearchDirectory(handle);
                    setFolderEntries(entries);
                  })
                  .catch((err) =>
                    setErrorMessage(
                      err instanceof Error ? err.message : 'Folder access denied.'
                    )
                  );
              }}
              onRequestCreateFolder={(folderName) =>
                handleComputerActionSignal({
                  action: 'create_local_folder',
                  target: folderName,
                })
              }
              onOpenLocalFile={() =>
                handleComputerActionSignal({ action: 'open_local_file' })
              }
              onRequestScreenshot={() =>
                handleComputerActionSignal({ action: 'capture_screenshot' })
              }
              onRefreshTelemetry={() =>
                handleComputerActionSignal({ action: 'system_info' })
              }
              browserSnapshot={browserSnapshot}
              onExecuteBrowserAction={onExecuteBrowserAction}
              onAbortBrowserAction={onAbortBrowserAction}
              getAuthHeaders={getAuthHeaders}
              skills={skills}
              projects={projects}
              bugReports={bugReports}
              creativeAssets={creativeAssets}
              contacts={contacts}
              callLogs={callLogs}
              workflows={workflows}
              agentRuns={agentRuns}
              appIntegrations={appIntegrations}
              appNotifications={appNotifications}
              companionDevices={companionDevices}
              deviceCommands={deviceCommands}
              onSaveSkill={onSaveSkill}
              onSaveSkillVersion={onSaveSkillVersion}
              onDeleteSkill={onDeleteSkill}
              onSaveProject={onSaveProject}
              onDeleteProject={onDeleteProject}
              onSaveBugReport={onSaveBugReport}
              onSaveCreativeAsset={onSaveCreativeAsset}
              onDeleteCreativeAsset={onDeleteCreativeAsset}
              onSaveContact={onSaveContact}
              onDeleteContact={onDeleteContact}
              onLogCall={onLogCall}
              onSaveWorkflow={onSaveWorkflow}
              onDeleteWorkflow={onDeleteWorkflow}
              onSaveAgentRun={onSaveAgentRun}
              onSaveAppIntegration={onSaveAppIntegration}
              onDeleteAppIntegration={onDeleteAppIntegration}
              onSaveAppNotification={onSaveAppNotification}
              onUpdateAppNotificationStatus={onUpdateAppNotificationStatus}
              onDeleteAppNotification={onDeleteAppNotification}
              onSaveCompanionDevice={onSaveCompanionDevice}
              onQueueDeviceCommand={onQueueDeviceCommand}
              onUpdateDeviceCommandStatus={onUpdateDeviceCommandStatus}
              onRecordExecutionLog={onRecordExecutionLog}
              onRequestConfirmedSend={(action) => setPendingConfirmation(action)}
              llmProviders={llmProviders}
              routingConfig={routingConfig}
              onRefreshLlmStatus={(forceLive) => fetchLlmStatus(Boolean(forceLive))}
              onConnectProvider={handleConnectProvider}
              onDisconnectProvider={handleDisconnectProvider}
              onTestProvider={handleTestProvider}
              onSelectProviderModel={handleSelectProviderModel}
              onUpdateRoutingConfig={handleUpdateRoutingConfig}
              activeModeId={activeModeId}
              operatingModes={operatingModes}
              hybridProviders={hybridProviders}
              azSkills={azSkills}
              agents32={agents32}
              corePlugins={corePlugins}
              diagnosticsReport={diagnosticsReport}
              onSwitchOperatingMode={handleSwitchOperatingMode}
              onRefreshHybridProviders={handleRefreshHybridProviders}
              onToggleHybridProvider={handleToggleHybridProvider}
              onTestHybridProvider={handleTestHybridProvider}
              onSelectHybridProviderModel={handleSelectHybridProviderModel}
              onRouteHybridPrompt={handleRouteHybridPrompt}
              onToggleCorePlugin={handleToggleCorePlugin}
              onRefreshCoreOverview={() => fetchCoreOverview(telemetry.companionConnected)}
            />
          )}

          {/* Optional Quick Legacy Side Panels Drawer (toggled from Top Bar) */}
          {showLegacySidePanels && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              <JarvisSidePanels
                side="left"
                activeLeftTab={activeLeftTab}
                activeRightTab={activeRightTab}
                onSelectLeftTab={setActiveLeftTab}
                onSelectRightTab={setActiveRightTab}
                onClosePanel={() => setShowLegacySidePanels(false)}
                user={user}
                authLoading={authLoading}
                cloudError={cloudError}
                onSignIn={onSignIn}
                onSignOut={onSignOut}
                state={state}
                config={config}
                onUpdateConfig={onUpdateConfig}
                onOpenBackupModal={() => setIsBackupModalOpen(true)}
                onAddTask={onAddTask}
                onToggleTask={onToggleTask}
                onDeleteTask={onDeleteTask}
                schedules={schedules}
                executionLogs={executionLogs}
                quotaStatus={quotaStatus}
                notificationPermission={notificationPermission}
                onRequestNotificationPermission={onRequestNotificationPermission}
                onCreateSchedule={onCreateSchedule}
                onUpdateSchedule={onUpdateSchedule}
                onDeleteSchedule={onDeleteSchedule}
                onClearExecutionLogs={onClearExecutionLogs}
                monitorTopics={monitorTopics}
                monitorUpdates={monitorUpdates}
                onCreateMonitor={onCreateMonitor}
                onUpdateMonitor={onUpdateMonitor}
                onDeleteMonitor={onDeleteMonitor}
                onCheckMonitorNow={onCheckMonitorNow}
                onPauseAllMonitors={onPauseAllMonitors}
                onResumeAllMonitors={onResumeAllMonitors}
                desktopContext={desktopContext}
                onToggleDesktopAwareness={handleToggleDesktopAwareness}
                onTriggerLocalIncomingCall={(callerName) =>
                  onTriggerLocalIncomingCall(callerName)
                }
                pendingProposals={pendingProposals}
                lastMemoriesUsed={lastMemoriesUsed}
                onApproveProposal={(id) => {
                  const prop = pendingProposals.find((p) => p.id === id);
                  if (!prop) return;
                  onAddOrUpdateMemory({
                    key: prop.key,
                    value: prop.value,
                    category: prop.category,
                  });
                  setPendingProposals((prev) => prev.filter((p) => p.id !== id));
                }}
                onDismissProposal={(id) =>
                  setPendingProposals((prev) => prev.filter((p) => p.id !== id))
                }
                onAddOrUpdateMemory={onAddOrUpdateMemory}
                onDeleteMemory={onDeleteMemory}
                onRequestClearAllMemories={() =>
                  setPendingConfirmation({
                    id: `clear_mem_${Date.now()}`,
                    toolName: 'memory_vault',
                    title: 'Confirm Clear All Memories',
                    description: `Permanently delete all ${state.memory.length} saved memories from your vault?`,
                    target: 'All Personal Memories',
                    actionType: 'clear_all_memories',
                    args: {},
                    riskLevel: 'high',
                  })
                }
                onRerunHistoryQuery={(q) => void startVoiceSession(q, !config.continuousMode)}
                onDeleteHistoryItem={onDeleteHistoryItem}
                onUpdateEnvironment={onUpdateEnvironment}
                telemetry={telemetry}
                micPrivacyStatus={micPrivacyStatus}
                voiceStatusDetail={voiceStatusDetail}
                isLiveConnected={isLiveConnected}
                onTestAgentVoice={handleTestAgentVoice}
                isTestingVoice={isTestingVoice}
                selectedFolderName={selectedFolderName}
                folderEntries={folderEntries}
                onRequestScreenshot={() =>
                  handleComputerActionSignal({ action: 'capture_screenshot' })
                }
                onOpenLocalFile={() =>
                  handleComputerActionSignal({ action: 'open_local_file' })
                }
                onSelectLocalFolder={() => {
                  void pickDirectoryHandle()
                    .then(async (handle) => {
                      dirHandleRef.current = handle;
                      setSelectedFolderName(handle.name);
                      const entries = await listAndSearchDirectory(handle);
                      setFolderEntries(entries);
                    })
                    .catch((err) =>
                      setErrorMessage(
                        err instanceof Error ? err.message : 'Folder access denied.'
                      )
                    );
                }}
                onRequestCreateFolder={(folderName) =>
                  handleComputerActionSignal({
                    action: 'create_local_folder',
                    target: folderName,
                  })
                }
                onConnectCompanion={handleConnectCompanion}
                onDisconnectCompanion={() => companionRef.current?.disconnect(true)}
                onStartCompanion={handleStartCompanion}
                onDownloadCompanionScript={handleDownloadCompanion}
                knowledgeDocs={knowledgeDocs}
                knowledgeChunks={knowledgeChunks}
                knowledgeUploading={knowledgeUploading}
                knowledgeError={knowledgeError}
                onUploadKnowledgeFile={onUploadKnowledgeFile}
                onToggleKnowledgeDoc={onToggleKnowledgeDoc}
                onDeleteKnowledgeDoc={onDeleteKnowledgeDoc}
                integrations={integrations}
                haConnected={haConnected}
                haBaseUrl={haBaseUrl}
                haEntities={haEntities}
                haBusy={haBusy}
                haError={haError}
                onConnectHomeAssistant={onConnectHomeAssistant}
                onRefreshHomeAssistant={onRefreshHomeAssistant}
                onDisconnectHomeAssistant={onDisconnectHomeAssistant}
                onToggleHomeAssistantEntity={onToggleHomeAssistantEntity}
                pcHardwareTelemetry={pcHardwareTelemetry}
                screenOcrSnapshot={screenOcrSnapshot}
                displayCaptureSupport={displayCaptureSupport}
                screenCaptureProgress={screenCaptureProgress}
                availableMonitors={availableMonitors}
                openWindows={openWindows}
                ocrOptions={ocrOptions}
                onChangeOcrOptions={(patch) =>
                  setOcrOptions((prev) => ({ ...prev, ...patch }))
                }
                onRefreshOcrTargets={handleRefreshOcrTargets}
                onCancelScreenOcr={handleCancelScreenOcr}
                agenticSteps={agenticSteps}
                onCaptureScreenOcr={() =>
                  handleComputerActionSignal({ action: 'companion_screen_ocr' })
                }
                onRunQuickPcAction={(cmd) => void executeFallbackVoiceCommand(cmd)}
              />

              <JarvisSidePanels
                side="right"
                activeLeftTab={activeLeftTab}
                activeRightTab={activeRightTab}
                onSelectLeftTab={setActiveLeftTab}
                onSelectRightTab={setActiveRightTab}
                onClosePanel={() => setShowLegacySidePanels(false)}
                user={user}
                authLoading={authLoading}
                cloudError={cloudError}
                onSignIn={onSignIn}
                onSignOut={onSignOut}
                state={state}
                config={config}
                onUpdateConfig={onUpdateConfig}
                onOpenBackupModal={() => setIsBackupModalOpen(true)}
                onAddTask={onAddTask}
                onToggleTask={onToggleTask}
                onDeleteTask={onDeleteTask}
                schedules={schedules}
                executionLogs={executionLogs}
                quotaStatus={quotaStatus}
                notificationPermission={notificationPermission}
                onRequestNotificationPermission={onRequestNotificationPermission}
                onCreateSchedule={onCreateSchedule}
                onUpdateSchedule={onUpdateSchedule}
                onDeleteSchedule={onDeleteSchedule}
                onClearExecutionLogs={onClearExecutionLogs}
                monitorTopics={monitorTopics}
                monitorUpdates={monitorUpdates}
                onCreateMonitor={onCreateMonitor}
                onUpdateMonitor={onUpdateMonitor}
                onDeleteMonitor={onDeleteMonitor}
                onCheckMonitorNow={onCheckMonitorNow}
                onPauseAllMonitors={onPauseAllMonitors}
                onResumeAllMonitors={onResumeAllMonitors}
                desktopContext={desktopContext}
                onToggleDesktopAwareness={handleToggleDesktopAwareness}
                onTriggerLocalIncomingCall={(callerName) =>
                  onTriggerLocalIncomingCall(callerName)
                }
                pendingProposals={pendingProposals}
                lastMemoriesUsed={lastMemoriesUsed}
                onApproveProposal={(id) => {
                  const prop = pendingProposals.find((p) => p.id === id);
                  if (!prop) return;
                  onAddOrUpdateMemory({
                    key: prop.key,
                    value: prop.value,
                    category: prop.category,
                  });
                  setPendingProposals((prev) => prev.filter((p) => p.id !== id));
                }}
                onDismissProposal={(id) =>
                  setPendingProposals((prev) => prev.filter((p) => p.id !== id))
                }
                onAddOrUpdateMemory={onAddOrUpdateMemory}
                onDeleteMemory={onDeleteMemory}
                onRequestClearAllMemories={() =>
                  setPendingConfirmation({
                    id: `clear_mem_${Date.now()}`,
                    toolName: 'memory_vault',
                    title: 'Confirm Clear All Memories',
                    description: `Permanently delete all ${state.memory.length} saved memories from your vault?`,
                    target: 'All Personal Memories',
                    actionType: 'clear_all_memories',
                    args: {},
                    riskLevel: 'high',
                  })
                }
                onRerunHistoryQuery={(q) => void startVoiceSession(q, !config.continuousMode)}
                onDeleteHistoryItem={onDeleteHistoryItem}
                onUpdateEnvironment={onUpdateEnvironment}
                telemetry={telemetry}
                micPrivacyStatus={micPrivacyStatus}
                voiceStatusDetail={voiceStatusDetail}
                isLiveConnected={isLiveConnected}
                onTestAgentVoice={handleTestAgentVoice}
                isTestingVoice={isTestingVoice}
                selectedFolderName={selectedFolderName}
                folderEntries={folderEntries}
                onRequestScreenshot={() =>
                  handleComputerActionSignal({ action: 'capture_screenshot' })
                }
                onOpenLocalFile={() =>
                  handleComputerActionSignal({ action: 'open_local_file' })
                }
                onSelectLocalFolder={() => {
                  void pickDirectoryHandle()
                    .then(async (handle) => {
                      dirHandleRef.current = handle;
                      setSelectedFolderName(handle.name);
                      const entries = await listAndSearchDirectory(handle);
                      setFolderEntries(entries);
                    })
                    .catch((err) =>
                      setErrorMessage(
                        err instanceof Error ? err.message : 'Folder access denied.'
                      )
                    );
                }}
                onRequestCreateFolder={(folderName) =>
                  handleComputerActionSignal({
                    action: 'create_local_folder',
                    target: folderName,
                  })
                }
                onConnectCompanion={handleConnectCompanion}
                onDisconnectCompanion={() => companionRef.current?.disconnect(true)}
                onStartCompanion={handleStartCompanion}
                onDownloadCompanionScript={handleDownloadCompanion}
                knowledgeDocs={knowledgeDocs}
                knowledgeChunks={knowledgeChunks}
                knowledgeUploading={knowledgeUploading}
                knowledgeError={knowledgeError}
                onUploadKnowledgeFile={onUploadKnowledgeFile}
                onToggleKnowledgeDoc={onToggleKnowledgeDoc}
                onDeleteKnowledgeDoc={onDeleteKnowledgeDoc}
                integrations={integrations}
                haConnected={haConnected}
                haBaseUrl={haBaseUrl}
                haEntities={haEntities}
                haBusy={haBusy}
                haError={haError}
                onConnectHomeAssistant={onConnectHomeAssistant}
                onRefreshHomeAssistant={onRefreshHomeAssistant}
                onDisconnectHomeAssistant={onDisconnectHomeAssistant}
                onToggleHomeAssistantEntity={onToggleHomeAssistantEntity}
                pcHardwareTelemetry={pcHardwareTelemetry}
                screenOcrSnapshot={screenOcrSnapshot}
                displayCaptureSupport={displayCaptureSupport}
                screenCaptureProgress={screenCaptureProgress}
                availableMonitors={availableMonitors}
                openWindows={openWindows}
                ocrOptions={ocrOptions}
                onChangeOcrOptions={(patch) =>
                  setOcrOptions((prev) => ({ ...prev, ...patch }))
                }
                onRefreshOcrTargets={handleRefreshOcrTargets}
                onCancelScreenOcr={handleCancelScreenOcr}
                agenticSteps={agenticSteps}
                onCaptureScreenOcr={() =>
                  handleComputerActionSignal({ action: 'companion_screen_ocr' })
                }
                onRunQuickPcAction={(cmd) => void executeFallbackVoiceCommand(cmd)}
              />
            </div>
          )}
        </div>

        {/* Persistent Bottom Voice Action & Command Bar */}
        <CommandVoiceBar
          coreState={effectiveCoreState}
          isLiveConnected={isLiveConnected}
          isFallbackRecording={isFallbackRecording}
          isMuted={isMuted}
          needsUserGesture={needsUserGesture}
          weatherCard={weatherCard}
          commandInput={commandInput}
          onChangeCommandInput={setCommandInput}
          onSubmitCommand={(cmd) => void executeFallbackVoiceCommand(cmd)}
          onTalkClick={() => {
            if (isFallbackRecording) {
              handleFinishFallbackRecording();
            } else if (isLiveConnected) {
              setIsMuted((prev) => !prev);
            } else if (needsUserGesture) {
              handleEnableAutoVoice();
            } else {
              handleWakeNow();
            }
          }}
          onStopSpeaking={() => {
            stopAllSpeaking();
            setActionNotice('Speech stopped.');
          }}
          onRunExecutiveBriefing={() =>
            void executeFallbackVoiceCommand(
              'Give me a crisp spoken executive briefing covering my open high-priority tasks, active timers, stored memory context, and system status.'
            )
          }
          onRequestWeather={() => void executeFallbackVoiceCommand('weather update')}
        />
      </div>

      <CommandSearchModal
        isOpen={commandSearchOpen}
        onClose={() => setCommandSearchOpen(false)}
        tasks={state.tasks}
        memories={state.memory}
        messages={messages}
        knowledgeDocs={knowledgeDocs}
        onSelectSection={setActiveCommandSection}
        onRunCommand={(cmd) => void executeFallbackVoiceCommand(cmd)}
      />

      <SessionBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
        messages={messages}
        config={config}
        state={state}
        onRestoreSession={onRestoreSession}
      />
    </div>
  );
};
