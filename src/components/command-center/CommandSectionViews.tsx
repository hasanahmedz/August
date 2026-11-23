import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlarmClock,
  ArrowDown,
  ArrowLeft,
  BookOpen,
  Bot,
  Box,
  Check,
  Cloud,
  CloudOff,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FolderOpen,
  Globe,
  KeyRound,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Volume2,
  Wrench,
} from 'lucide-react';
import {
  AI_MODE_SPECS,
  type AgenticStepItem,
  type AiMode,
  type AiRoutingConfig,
  type AiRoutingStrategy,
  type AppIntegrationRecord,
  type AppNotificationEntry,
  type AssistantConfig,
  type AssistantMessage,
  type AssistantState,
  type AugustOperatingModeId,
  type AugustOperatingModeSpec,
  type AugustPluginRecord,
  type AugustSkillRegistryEntry,
  type AutomationWorkflow,
  type BrowserAutomationSnapshot,
  type BugFixReport,
  type CallLogEntry,
  type CommandSectionId,
  type CompanionDeviceRecord,
  type ConnectedIntegrationItem,
  type ContactEntry,
  type CoreVisualQuality,
  type CreativeAssetEntry,
  type DesktopAwarenessState,
  type DeviceCommandRecord,
  type DisplayCaptureSupportStatus,
  type ExecutionLogEntry,
  type GeminiQuotaStatus,
  type GeminiVoiceName,
  type HardwareTelemetry,
  type HomeAssistantEntity,
  type HybridProviderId,
  type HybridProviderRuntimeItem,
  type HybridRouteResult,
  type JarvisLogoState,
  type KnowledgeChunkItem,
  type KnowledgeCitation,
  type KnowledgeDocItem,
  type LlmProviderId,
  type LlmProviderStatusItem,
  type MemoryCategory,
  type MemoryFact,
  type MonitorDisplayInfo,
  type MonitorTopic,
  type MonitorUpdateItem,
  type MultiAgentRun,
  type OcrCaptureOptions,
  type PendingConfirmationAction,
  type PendingMemoryProposal,
  type ProjectEntry,
  type ScheduleKind,
  type ScheduleRecurrence,
  type ScheduledItem,
  type ScreenCaptureProgressState,
  type ScreenOcrSnapshot,
  type SkillDefinition,
  type SkillVersionEntry,
  type SpecialistAgentSpec,
  type SystemDiagnosticReport,
  type SystemTelemetry,
  type TaskPriority,
  type VoiceLanguageCode,
  type VoiceMood,
  type WakeEnginePreference,
} from '../../types/assistant';
import { AGENT_VOICE_PROFILES, PERSONA_PRESETS } from '../../data/blueprintData';
import type { LocalFileEntry } from '../../utils/computerControl';
import { parseNaturalTimeExpression } from '../../utils/commandParsers';
import { listAudioInputDevices, type AudioInputDeviceOption } from '../../utils/wakeEngine';
import type { DesktopCompanionBridge } from '../../utils/computerControl';
import { KnowledgeVaultDrawer } from '../KnowledgeVaultDrawer';
import {
  HomeAssistantControlCard,
  PcVisionAuditCard,
} from '../UniversalIntelligenceCards';
import { DevBugStudio } from '../studios/DevBugStudio';
import { CreationStudios } from '../studios/CreationStudios';
import { SkillsAgentHub } from '../studios/SkillsAgentHub';
import { PersonalCallHub } from '../studios/PersonalCallHub';
import { AppIntegrationHub } from '../studios/AppIntegrationHub';
import { SecurityAuditHub } from '../studios/SecurityAuditHub';
import { COMMAND_SECTION_META } from './CommandCenterConfig';
import { HybridCoreConsole } from './HybridCoreConsole';
import {
  Agents32NetworkPanel,
  AzSkillsRegistryPanel,
  CorePluginsAndDiagnosticsPanel,
} from './AugustRegistryPanels';
import { PublicApisHub } from './PublicApisHub';

const MEMORY_CATEGORIES: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'preference', label: 'Preference' },
  { value: 'note', label: 'Personal Note' },
  { value: 'project', label: 'Project' },
  { value: 'command', label: 'Frequent Command' },
  { value: 'assistant_preference', label: 'Assistant Pref' },
  { value: 'summary', label: 'Summary' },
  { value: 'knowledge', label: 'Saved Knowledge' },
  { value: 'task_context', label: 'Task Context' },
];

const VOICES: GeminiVoiceName[] = ['Charon', 'Fenrir', 'Kore', 'Puck', 'Zephyr'];

export interface CommandSectionViewsProps {
  section: Exclude<CommandSectionId, 'command_center'>;
  defaultToolsSubTab?: 'skills' | 'apps' | 'calls' | 'smarthome' | 'public_apis';
  onSelectSection: (section: CommandSectionId) => void;
  user: User | null;
  cloudError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;

  // Voice & Core State
  coreState: JarvisLogoState;
  voiceStatusDetail: string;
  userSubtitle: string;
  jarvisSubtitle: string;
  activeScopeLabel: AssistantMessage['scopeLabel'] | null;
  activeCitations: KnowledgeCitation[];
  visibleMemoriesUsed: string[];
  isLiveConnected: boolean;
  isFallbackRecording: boolean;
  isMuted: boolean;
  needsUserGesture: boolean;
  onWakeNow: () => void;
  onEnableAutoVoice: () => void;
  onStopListening: () => void;
  onToggleMute: () => void;
  onFinishFallbackRecording: () => void;
  onStopSpeaking: () => void;
  onRunCommand: (cmd: string) => void;
  onTestAgentVoice: () => void;
  isTestingVoice: boolean;

  // State & Config
  state: AssistantState;
  config: AssistantConfig;
  messages: AssistantMessage[];
  onUpdateConfig: React.Dispatch<React.SetStateAction<AssistantConfig>>;
  onOpenBackupModal: () => void;
  onAddTask: (title: string, priority: TaskPriority, dueLabel?: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onUpdateEnvironment: (patch: Partial<AssistantState['environment']>) => void;

  // Schedules & Logs
  schedules: ScheduledItem[];
  executionLogs: ExecutionLogEntry[];
  quotaStatus: GeminiQuotaStatus;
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
  onClearExecutionLogs: () => void;

  // Monitors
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

  // Memory & History
  pendingProposals: PendingMemoryProposal[];
  lastMemoriesUsed: string[];
  onApproveProposal: (proposalId: string) => void;
  onDismissProposal: (proposalId: string) => void;
  onAddOrUpdateMemory: (fact: {
    id?: string;
    key: string;
    value: string;
    category: MemoryCategory;
  }) => void;
  onDeleteMemory: (memoryId: string) => void;
  onRequestClearAllMemories: () => void;
  onRerunHistoryQuery: (query: string) => void;
  onDeleteHistoryItem: (historyId: string) => void;

  // Knowledge & Smart Home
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

  // PC Control, Vision & Files
  telemetry: SystemTelemetry;
  companionBridge: DesktopCompanionBridge;
  pcHardwareTelemetry: HardwareTelemetry | null;
  screenOcrSnapshot: ScreenOcrSnapshot | null;
  displayCaptureSupport: DisplayCaptureSupportStatus;
  screenCaptureProgress: ScreenCaptureProgressState | null;
  availableMonitors: MonitorDisplayInfo[];
  openWindows: Array<{ title: string; hwnd?: number }>;
  ocrOptions: OcrCaptureOptions;
  onChangeOcrOptions: (patch: Partial<OcrCaptureOptions>) => void;
  onRefreshOcrTargets: () => void;
  onCancelScreenOcr: () => void;
  onCaptureScreenOcr: () => void;
  agenticSteps: AgenticStepItem[];
  desktopContext: DesktopAwarenessState;
  onToggleDesktopAwareness: (enabled: boolean) => void;
  onConnectCompanion: () => void;
  onDisconnectCompanion: () => void;
  onStartCompanion: () => void;
  onDownloadCompanionScript: () => void;
  selectedFolderName: string | null;
  folderEntries: LocalFileEntry[];
  onSelectLocalFolder: () => void;
  onRequestCreateFolder: (folderName: string) => void;
  onOpenLocalFile: () => void;
  onRequestScreenshot: () => void;
  onRefreshTelemetry: () => void;

  // Browser Control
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

  // Studios & Hubs
  getAuthHeaders: () => Promise<Record<string, string>>;
  skills: SkillDefinition[];
  projects: ProjectEntry[];
  bugReports: BugFixReport[];
  creativeAssets: CreativeAssetEntry[];
  contacts: ContactEntry[];
  callLogs: CallLogEntry[];
  workflows: AutomationWorkflow[];
  agentRuns: MultiAgentRun[];
  appIntegrations: AppIntegrationRecord[];
  appNotifications: AppNotificationEntry[];
  companionDevices: CompanionDeviceRecord[];
  deviceCommands: DeviceCommandRecord[];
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
  onRecordExecutionLog: (entry: {
    command: string;
    intent: string;
    source: ExecutionLogEntry['source'];
    status: ExecutionLogEntry['status'];
    detail: string;
    verified: boolean;
  }) => void;
  onRequestConfirmedSend: (action: PendingConfirmationAction) => void;

  // LLM Provider Matrix & Hybrid Central Core
  llmProviders: LlmProviderStatusItem[];
  routingConfig: AiRoutingConfig;
  onRefreshLlmStatus: (forceLive?: boolean) => void | Promise<void>;
  onConnectProvider: (
    providerId: LlmProviderId,
    payload: { apiKey?: string; baseUrl?: string; model?: string; useEnv?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDisconnectProvider: (providerId: LlmProviderId) => Promise<void>;
  onTestProvider: (providerId: LlmProviderId) => Promise<void>;
  onSelectProviderModel: (providerId: LlmProviderId, model: string) => Promise<void>;
  onUpdateRoutingConfig: (patch: Partial<AiRoutingConfig>) => Promise<void>;
  activeModeId: AugustOperatingModeId;
  operatingModes: AugustOperatingModeSpec[];
  hybridProviders: HybridProviderRuntimeItem[];
  azSkills: AugustSkillRegistryEntry[];
  agents32: SpecialistAgentSpec[];
  corePlugins: AugustPluginRecord[];
  diagnosticsReport: SystemDiagnosticReport | null;
  onSwitchOperatingMode: (modeId: AugustOperatingModeId) => Promise<void>;
  onRefreshHybridProviders: (live: boolean) => Promise<void>;
  onToggleHybridProvider: (providerId: HybridProviderId, enabled: boolean) => Promise<void>;
  onTestHybridProvider: (providerId: HybridProviderId) => Promise<void>;
  onSelectHybridProviderModel?: (providerId: HybridProviderId, model: string) => Promise<void>;
  onRouteHybridPrompt: (
    prompt: string,
    preferredProvider?: HybridProviderId
  ) => Promise<HybridRouteResult | null>;
  onToggleCorePlugin: (pluginId: string, enabled: boolean) => Promise<void>;
  onRefreshCoreOverview: () => Promise<void>;
}

export const CommandSectionViews: React.FC<CommandSectionViewsProps> = (props) => {
  const { section, onSelectSection } = props;
  const meta = COMMAND_SECTION_META[section];
  const HeaderIcon = meta.Icon;

  // Tasks state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');
  const [taskFilter, setTaskFilter] = useState<'all' | 'open' | 'done'>('all');

  // Calendar / schedules state
  const [schedKind, setSchedKind] = useState<ScheduleKind>('reminder');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedWhen, setSchedWhen] = useState('in 5 minutes');
  const [schedError, setSchedError] = useState<string | null>(null);

  // Memory state
  const [memorySearch, setMemorySearch] = useState('');
  const [newMemKey, setNewMemKey] = useState('');
  const [newMemValue, setNewMemValue] = useState('');
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('preference');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editMemKey, setEditMemKey] = useState('');
  const [editMemValue, setEditMemValue] = useState('');
  const [editMemCategory, setEditMemCategory] = useState<MemoryCategory>('preference');

  // Conversations / History state
  const [chatSearch, setChatSearch] = useState('');

  // Sub-tabs
  const [toolsSubTab, setToolsSubTab] = useState<
    'skills' | 'public_apis' | 'apps' | 'calls' | 'smarthome'
  >(props.defaultToolsSubTab || 'skills');
  const [workflowsSubTab, setWorkflowsSubTab] = useState<'workflows' | 'monitors'>('workflows');

  useEffect(() => {
    if (props.defaultToolsSubTab) {
      setToolsSubTab(props.defaultToolsSubTab);
    }
  }, [props.defaultToolsSubTab]);

  // Monitors form
  const [newMonitorQuery, setNewMonitorQuery] = useState('');
  const [newMonitorOfficialOnly, setNewMonitorOfficialOnly] = useState(false);
  const [newMonitorInterval, setNewMonitorInterval] = useState(60);
  const [addingMonitor, setAddingMonitor] = useState(false);

  // Browser control form
  const [browserQuery, setBrowserQuery] = useState('');
  const [browserEngine, setBrowserEngine] = useState<'google' | 'youtube' | 'bing' | 'duckduckgo'>('google');

  // File Manager state
  const [newFolderName, setNewFolderName] = useState('');
  const [fileSearch, setFileSearch] = useState('');

  // AI & Development Integrations UI state
  const [editingProviderId, setEditingProviderId] = useState<LlmProviderId | null>(null);
  const [providerKeyDraft, setProviderKeyDraft] = useState('');
  const [providerUrlDraft, setProviderUrlDraft] = useState('http://localhost:11434');
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);
  const [providerFeedback, setProviderFeedback] = useState<{
    id: LlmProviderId;
    ok: boolean;
    message: string;
  } | null>(null);
  const [refreshingProviders, setRefreshingProviders] = useState(false);

  // Audio devices for settings
  const [micDevices, setMicDevices] = useState<AudioInputDeviceOption[]>([]);
  useEffect(() => {
    if (section !== 'settings') return;
    let active = true;
    void listAudioInputDevices().then((devs) => {
      if (active) setMicDevices(devs);
    });
    return () => {
      active = false;
    };
  }, [section]);

  const filteredTasks = useMemo(
    () =>
      props.state.tasks.filter((t) =>
        taskFilter === 'open' ? !t.completed : taskFilter === 'done' ? t.completed : true
      ),
    [props.state.tasks, taskFilter]
  );

  const filteredMemories = useMemo(() => {
    const q = memorySearch.trim().toLowerCase();
    return props.state.memory.filter(
      (m) =>
        !q ||
        m.key.toLowerCase().includes(q) ||
        m.value.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
    );
  }, [props.state.memory, memorySearch]);

  const filteredMessages = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return props.messages
      .filter((m) => !q || m.text.toLowerCase().includes(q))
      .slice(-60)
      .reverse();
  }, [props.messages, chatSearch]);

  const filteredFiles = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    return props.folderEntries.filter((f) => !q || f.name.toLowerCase().includes(q));
  }, [props.folderEntries, fileSearch]);

  return (
    <div className="space-y-4">
      {/* Section Header */}
      <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg border border-cyan-400/35 bg-cyan-500/15 flex items-center justify-center shrink-0">
            <HeaderIcon className="w-4 h-4 text-cyan-300" />
          </div>
          <div className="min-w-0">
            <h2 className="font-hud text-sm sm:text-base font-bold tracking-[0.12em] text-cyan-100 uppercase truncate">
              {meta.title}
            </h2>
            <p className="text-xs text-slate-400 truncate">{meta.subtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSelectSection('command_center')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-slate-900/90 hover:bg-cyan-500/15 text-xs font-medium text-cyan-200 whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Command Center</span>
        </button>
      </div>

      {/* 1. AI CORE CONSOLE */}
      {section === 'ai_core' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-mono uppercase tracking-wider text-cyan-300">
                {props.voiceStatusDetail} · State: {props.coreState.toUpperCase()}
              </div>
              {props.activeScopeLabel && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-cyan-500/30 bg-cyan-950/60 text-[10px] font-mono text-cyan-200">
                  <Shield className="w-3 h-3" />
                  {props.activeScopeLabel}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 min-h-[150px] space-y-3">
              {props.userSubtitle && (
                <p className="text-sm text-slate-300">
                  <span className="text-cyan-300 font-semibold">Operator:</span> {props.userSubtitle}
                </p>
              )}
              <p className="text-base sm:text-lg text-white leading-relaxed">
                {props.jarvisSubtitle ||
                  'AUGUST AI Core is standing by. Speak naturally or run a quick command below.'}
              </p>
              {props.activeCitations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {props.activeCitations.map((c, idx) => (
                    <span
                      key={`${c.docName}_${idx}`}
                      className="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-950/60 px-2 py-0.5 text-[11px] font-mono text-sky-200"
                    >
                      <BookOpen className="w-3 h-3 text-sky-400" />
                      [{c.docName} · {c.sectionLabel}]
                    </span>
                  ))}
                </div>
              )}
              {props.visibleMemoriesUsed.length > 0 && (
                <div className="text-[11px] font-mono text-cyan-300/80">
                  Memories referenced: {props.visibleMemoriesUsed.join(' · ')}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {props.isLiveConnected ? (
                <>
                  {props.isFallbackRecording ? (
                    <button
                      type="button"
                      onClick={props.onFinishFallbackRecording}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Voice Command</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={props.onToggleMute}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-cyan-500/35 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-cyan-200"
                    >
                      {props.isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{props.isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={props.onStopListening}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                  >
                    Stop Session
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={props.needsUserGesture ? props.onEnableAutoVoice : props.onWakeNow}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>{props.needsUserGesture ? 'Enable Auto-Voice' : 'Start Live Voice'}</span>
                </button>
              )}

              {props.coreState === 'speaking' && !props.isLiveConnected && (
                <button
                  type="button"
                  onClick={props.onStopSpeaking}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-400 text-slate-950 text-xs font-semibold"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Speaking</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-2.5">
            <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200">
              Quick Neural Commands
            </h3>
            {[
              'Give me a full system and task briefing',
              'Check weather update for my location',
              'Capture screen OCR',
              'List open windows on my PC',
              'Summarize my active memories',
            ].map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => props.onRunCommand(cmd)}
                className="w-full text-left px-3 py-2 rounded-lg border border-slate-800 bg-slate-950/70 hover:border-cyan-500/40 text-xs text-slate-200 transition-colors"
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 2. AGENTS */}
      {section === 'agents' && (
        <div className="space-y-4">
          <Agents32NetworkPanel
            agents={props.agents32}
            companionConnected={props.telemetry.companionConnected}
          />
          <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-4">
            <SkillsAgentHub
              initialTab="agents"
              uid={props.user?.uid || null}
              skills={props.skills}
              agentRuns={props.agentRuns}
              workflows={props.workflows}
              onSaveSkill={props.onSaveSkill}
              onSaveSkillVersion={props.onSaveSkillVersion}
              onDeleteSkill={props.onDeleteSkill}
              onSaveAgentRun={props.onSaveAgentRun}
              onSaveWorkflow={props.onSaveWorkflow}
              onDeleteWorkflow={props.onDeleteWorkflow}
              onLogAction={(command, detail) =>
                props.onRecordExecutionLog({
                  command,
                  intent: 'skills_agent_hub',
                  source: 'skills',
                  status: 'COMPLETED',
                  detail,
                  verified: true,
                })
              }
              getAuthHeaders={props.getAuthHeaders}
            />
          </div>
        </div>
      )}

      {/* 3. TASKS & EXECUTION BOARD */}
      {section === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTaskTitle.trim()) return;
                props.onAddTask(newTaskTitle.trim(), newTaskPriority);
                setNewTaskTitle('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add a mission task..."
                className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <select
                aria-label="Task priority"
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Task</span>
              </button>
            </form>

            <div className="flex items-center gap-2 text-xs">
              {(['all', 'open', 'done'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTaskFilter(f)}
                  className={`px-2.5 py-1 rounded-md border capitalize ${
                    taskFilter === f
                      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {filteredTasks.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">No tasks match this filter.</p>
              ) : (
                filteredTasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-800 bg-slate-950/70"
                  >
                    <button
                      type="button"
                      onClick={() => props.onToggleTask(task.id)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          task.completed
                            ? 'bg-cyan-500 border-cyan-500 text-slate-950'
                            : 'border-slate-600'
                        }`}
                      >
                        {task.completed && <Check className="w-3 h-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className={`text-xs font-medium ${task.completed ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                          {task.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 capitalize">
                          {task.priority} priority {task.dueLabel ? `· ${task.dueLabel}` : ''}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onDeleteTask(task.id)}
                      aria-label={`Delete task ${task.title}`}
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200">
                Verified Execution Audit
              </h3>
              {props.executionLogs.length > 0 && (
                <button
                  type="button"
                  onClick={props.onClearExecutionLogs}
                  className="text-[11px] text-slate-400 hover:text-rose-300"
                >
                  Clear Logs
                </button>
              )}
            </div>
            <div className="space-y-2 max-h-[450px] overflow-y-auto pr-1">
              {props.executionLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No tool executions recorded yet.</p>
              ) : (
                props.executionLogs.slice(0, 30).map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/70 space-y-0.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span
                        className={
                          log.status === 'FAILED'
                            ? 'text-rose-300'
                            : log.status === 'EXECUTING'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }
                      >
                        {log.status}
                      </span>
                      <span className="text-slate-500">{log.source}</span>
                    </div>
                    <div className="font-medium text-slate-100 truncate">{log.command}</div>
                    <div className="text-[11px] text-slate-400 line-clamp-2">{log.detail}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. CALENDAR & TIMELINE */}
      {section === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSchedError(null);
              const parsed = parseNaturalTimeExpression(schedWhen);
              if (!parsed) {
                setSchedError('Enter a time like "7 AM", "in 5 minutes", or "tomorrow 9 AM".');
                return;
              }
              void props
                .onCreateSchedule({
                  kind: schedKind,
                  title:
                    schedTitle.trim() ||
                    (schedKind === 'alarm' ? 'Wake Alarm' : schedKind === 'timer' ? 'Timer' : 'Reminder'),
                  triggerAt: parsed.triggerAt.toISOString(),
                  durationSeconds: parsed.durationSeconds,
                  recurrence: parsed.recurrence,
                })
                .then((created) => {
                  if (created?.duplicate) {
                    setSchedError('Duplicate active schedule avoided.');
                  } else {
                    setSchedTitle('');
                  }
                });
            }}
            className="lg:col-span-4 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3 h-fit"
          >
            <div className="flex items-center gap-2 text-xs font-hud uppercase tracking-wider text-cyan-200">
              <AlarmClock className="w-4 h-4 text-cyan-400" />
              <span>Schedule Event / Timer</span>
            </div>
            <select
              aria-label="Schedule type"
              value={schedKind}
              onChange={(e) => setSchedKind(e.target.value as ScheduleKind)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="reminder">Reminder</option>
              <option value="alarm">Alarm</option>
              <option value="timer">Timer</option>
            </select>
            <input
              type="text"
              value={schedWhen}
              onChange={(e) => setSchedWhen(e.target.value)}
              placeholder="e.g. in 5 minutes or 8:00 AM"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <input
              type="text"
              value={schedTitle}
              onChange={(e) => setSchedTitle(e.target.value)}
              placeholder="Title..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            {schedError && <p className="text-[11px] text-amber-300">{schedError}</p>}
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
            >
              Add to Timeline
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-2.5">
            <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200">
              Persistent Schedule Queue ({props.schedules.length})
            </h3>
            {props.schedules.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No scheduled alarms, timers, or reminders.</p>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {props.schedules.map((item) => {
                  const isActive = item.status === 'scheduled' || item.status === 'snoozed';
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-lg border border-slate-800 bg-slate-950/75 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100">{item.title}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {item.kind.toUpperCase()} · {new Date(item.snoozedUntil || item.triggerAt).toLocaleString()} · {item.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isActive && item.kind === 'timer' && (
                          <button
                            type="button"
                            onClick={() => void props.onUpdateSchedule(item.id, { paused: !item.paused })}
                            className="px-2 py-1 rounded border border-slate-700 bg-slate-900 text-[11px] text-amber-200"
                          >
                            {item.paused ? 'Resume' : 'Pause'}
                          </button>
                        )}
                        {isActive && (
                          <button
                            type="button"
                            onClick={() => void props.onUpdateSchedule(item.id, { snoozeMinutes: 5 })}
                            className="px-2 py-1 rounded border border-slate-700 bg-slate-900 text-[11px] text-cyan-200"
                          >
                            +5m
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void props.onDeleteSchedule(item.id)}
                          aria-label={`Delete schedule ${item.title}`}
                          className="p-1.5 text-slate-400 hover:text-rose-400"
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
        </div>
      )}

      {/* 5. MEMORY CONSTELLATION */}
      {section === 'memory' && (
        <div className="space-y-4">
          {props.pendingProposals.length > 0 && (
            <div className="rounded-xl border border-cyan-400/40 bg-cyan-950/35 p-4 space-y-2">
              <div className="text-xs font-semibold text-cyan-200">Pending Memory Approvals</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {props.pendingProposals.map((prop) => (
                  <div key={prop.id} className="p-3 rounded-lg border border-cyan-500/30 bg-slate-950/80 space-y-2 text-xs">
                    <div className="text-slate-100">
                      <span className="font-mono text-cyan-300">{prop.key}:</span> {prop.value}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => props.onApproveProposal(prop.id)}
                        className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onDismissProposal(prop.id)}
                        className="px-2.5 py-1 rounded bg-slate-800 text-slate-300"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newMemKey.trim() || !newMemValue.trim()) return;
                props.onAddOrUpdateMemory({
                  key: newMemKey.trim(),
                  value: newMemValue.trim(),
                  category: newMemCategory,
                });
                setNewMemKey('');
                setNewMemValue('');
              }}
              className="lg:col-span-4 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-hud text-xs font-semibold uppercase text-cyan-200">Add Fact</span>
                <button
                  type="button"
                  onClick={() =>
                    props.onUpdateConfig((prev) => ({ ...prev, memoryEnabled: !prev.memoryEnabled }))
                  }
                  className={`px-2 py-0.5 rounded border text-[11px] ${
                    props.config.memoryEnabled
                      ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  {props.config.memoryEnabled ? 'Memory On' : 'Paused'}
                </button>
              </div>
              <input
                type="text"
                value={newMemKey}
                onChange={(e) => setNewMemKey(e.target.value)}
                placeholder="Key (e.g. primary_ide)"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <select
                aria-label="Memory category"
                value={newMemCategory}
                onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
              >
                {MEMORY_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <textarea
                rows={3}
                value={newMemValue}
                onChange={(e) => setNewMemValue(e.target.value)}
                placeholder="Fact value..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 resize-none"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
              >
                Save to Memory Vault
              </button>
              {props.state.memory.length > 0 && (
                <button
                  type="button"
                  onClick={props.onRequestClearAllMemories}
                  className="w-full py-1.5 rounded-lg border border-rose-500/30 bg-rose-950/30 text-rose-300 text-xs"
                >
                  Clear All Memories
                </button>
              )}
            </form>

            <div className="lg:col-span-8 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={memorySearch}
                  onChange={(e) => setMemorySearch(e.target.value)}
                  placeholder="Search personal memory vault..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[460px] overflow-y-auto pr-1">
                {filteredMemories.map((mem) => {
                  const used = props.lastMemoriesUsed.includes(mem.key);
                  if (editingMemoryId === mem.id) {
                    return (
                      <div key={mem.id} className="p-3 rounded-lg border border-cyan-500/40 bg-slate-950 space-y-2 text-xs">
                        <input
                          type="text"
                          value={editMemKey}
                          onChange={(e) => setEditMemKey(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                        />
                        <input
                          type="text"
                          value={editMemValue}
                          onChange={(e) => setEditMemValue(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              props.onAddOrUpdateMemory({
                                id: mem.id,
                                key: editMemKey.trim(),
                                value: editMemValue.trim(),
                                category: editMemCategory,
                              });
                              setEditingMemoryId(null);
                            }}
                            className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold"
                          >
                            Update
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMemoryId(null)}
                            className="px-2.5 py-1 rounded bg-slate-800 text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={mem.id}
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        used ? 'border-cyan-500/40 bg-cyan-950/25' : 'border-slate-800 bg-slate-950/75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-cyan-300 truncate">{mem.key}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemoryId(mem.id);
                              setEditMemKey(mem.key);
                              setEditMemValue(mem.value);
                              setEditMemCategory(mem.category);
                            }}
                            aria-label={`Edit memory ${mem.key}`}
                            className="p-1 text-slate-400 hover:text-cyan-300"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => props.onDeleteMemory(mem.id)}
                            aria-label={`Delete memory ${mem.key}`}
                            className="p-1 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <p className="text-slate-200 break-words">{mem.value}</p>
                      <div className="text-[10px] font-mono text-slate-500">{mem.category}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. CONVERSATIONS & SEARCH HISTORY */}
      {section === 'conversations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="Search conversation transcript..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {filteredMessages.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">No conversation turns recorded yet.</p>
              ) : (
                filteredMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-lg border text-xs space-y-1 ${
                      msg.role === 'user'
                        ? 'border-slate-800 bg-slate-950/75'
                        : 'border-cyan-500/25 bg-cyan-950/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span className={msg.role === 'user' ? 'text-sky-300' : 'text-cyan-300'}>
                        {msg.role === 'user' ? 'OPERATOR' : 'AUGUST'}
                        {msg.scopeLabel ? ` · ${msg.scopeLabel}` : ''}
                      </span>
                      <span className="text-slate-500">{msg.timestamp}</span>
                    </div>
                    <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3">
            <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
              <span>Command Replay History ({props.state.searchHistory.length})</span>
            </h3>
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {props.state.searchHistory.map((item) => (
                <div key={item.id} className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/75 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-slate-100">{item.query}</span>
                    <button
                      type="button"
                      onClick={() => props.onDeleteHistoryItem(item.id)}
                      aria-label="Delete history item"
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  {item.responsePreview && (
                    <p className="text-[11px] text-slate-400 line-clamp-2">{item.responsePreview}</p>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-slate-500">
                      {item.aiMode || 'STANDARD'} · {item.runCount}x
                    </span>
                    <button
                      type="button"
                      onClick={() => props.onRerunHistoryQuery(item.query)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 text-[11px]"
                    >
                      <Play className="w-3 h-3" />
                      <span>Re-run</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 7. KNOWLEDGE BASE (RAG) */}
      {section === 'knowledge' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4">
          <KnowledgeVaultDrawer
            docs={props.knowledgeDocs}
            chunks={props.knowledgeChunks}
            uploading={props.knowledgeUploading}
            error={props.knowledgeError}
            onUploadFile={props.onUploadKnowledgeFile}
            onToggleDoc={props.onToggleKnowledgeDoc}
            onDeleteDoc={props.onDeleteKnowledgeDoc}
          />
        </div>
      )}

      {/* 8. TOOLS, SKILLS & APP HUB */}
      {section === 'tools_skills' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'skills', label: 'Skills Registry' },
                { id: 'public_apis', label: 'Public APIs Hub' },
                { id: 'apps', label: 'App Integration Hub' },
                { id: 'calls', label: 'Personal Workspace & Calls' },
                { id: 'smarthome', label: 'Smart Home (Home Assistant)' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setToolsSubTab(t.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                  toolsSubTab === t.id
                    ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                    : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {toolsSubTab === 'public_apis' && (
            <PublicApisHub
              getAuthHeaders={props.getAuthHeaders}
              onLogAction={(command, detail, status) =>
                props.onRecordExecutionLog({
                  command,
                  intent: 'public_apis_hub',
                  source: 'skills',
                  status: status || 'COMPLETED',
                  detail,
                  verified: status !== 'FAILED',
                })
              }
            />
          )}

          {toolsSubTab === 'skills' && (
            <div className="space-y-4">
              <AzSkillsRegistryPanel
                skills={props.azSkills}
                companionConnected={props.telemetry.companionConnected}
                onRefresh={props.onRefreshCoreOverview}
              />
              <SkillsAgentHub
                initialTab="skills"
                uid={props.user?.uid || null}
                skills={props.skills}
                agentRuns={props.agentRuns}
                workflows={props.workflows}
                onSaveSkill={props.onSaveSkill}
                onSaveSkillVersion={props.onSaveSkillVersion}
                onDeleteSkill={props.onDeleteSkill}
                onSaveAgentRun={props.onSaveAgentRun}
                onSaveWorkflow={props.onSaveWorkflow}
                onDeleteWorkflow={props.onDeleteWorkflow}
                onLogAction={(command, detail) =>
                  props.onRecordExecutionLog({
                    command,
                    intent: 'skills_agent_hub',
                    source: 'skills',
                    status: 'COMPLETED',
                    detail,
                    verified: true,
                  })
                }
                getAuthHeaders={props.getAuthHeaders}
              />
            </div>
          )}

          {toolsSubTab === 'apps' && (
            <AppIntegrationHub
              initialTab="catalog"
              uid={props.user?.uid || null}
              appIntegrations={props.appIntegrations}
              appNotifications={props.appNotifications}
              companionDevices={props.companionDevices}
              deviceCommands={props.deviceCommands}
              companionBridge={props.companionBridge}
              companionConnected={props.telemetry.companionConnected}
              focusModeActive={Boolean(props.state.environment.focusMode || props.desktopContext.doNotDisturb)}
              onSaveAppIntegration={props.onSaveAppIntegration}
              onDeleteAppIntegration={props.onDeleteAppIntegration}
              onSaveAppNotification={props.onSaveAppNotification}
              onUpdateAppNotificationStatus={props.onUpdateAppNotificationStatus}
              onDeleteAppNotification={props.onDeleteAppNotification}
              onSaveCompanionDevice={props.onSaveCompanionDevice}
              onQueueDeviceCommand={props.onQueueDeviceCommand}
              onUpdateDeviceCommandStatus={props.onUpdateDeviceCommandStatus}
              onRequestConfirmedSend={props.onRequestConfirmedSend}
              onLogAction={(command, detail, status) =>
                props.onRecordExecutionLog({
                  command,
                  intent: 'app_hub',
                  source: 'app_hub',
                  status: status || 'COMPLETED',
                  detail,
                  verified: status !== 'FAILED',
                })
              }
            />
          )}

          {toolsSubTab === 'calls' && (
            <PersonalCallHub
              initialTab="workspace"
              contacts={props.contacts}
              callLogs={props.callLogs}
              companionBridge={props.companionBridge}
              companionConnected={props.telemetry.companionConnected}
              onSaveContact={props.onSaveContact}
              onDeleteContact={props.onDeleteContact}
              onLogCall={props.onLogCall}
              onLogAction={(command, detail) =>
                props.onRecordExecutionLog({
                  command,
                  intent: 'personal_call_hub',
                  source: 'workspace',
                  status: 'COMPLETED',
                  detail,
                  verified: true,
                })
              }
            />
          )}

          {toolsSubTab === 'smarthome' && (
            <HomeAssistantControlCard
              connected={props.haConnected}
              baseUrl={props.haBaseUrl}
              entities={props.haEntities}
              integrationMeta={props.integrations.find((i) => i.provider === 'home_assistant') || null}
              busy={props.haBusy}
              error={props.haError}
              onConnect={props.onConnectHomeAssistant}
              onRefresh={props.onRefreshHomeAssistant}
              onDisconnect={props.onDisconnectHomeAssistant}
              onToggleEntity={props.onToggleHomeAssistantEntity}
            />
          )}
        </div>
      )}

      {/* 9. WORKFLOWS & TOPIC MONITORS */}
      {section === 'workflows' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'workflows', label: 'Automation Workflows' },
                { id: 'monitors', label: `Proactive Monitors (${props.monitorTopics.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setWorkflowsSubTab(t.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                  workflowsSubTab === t.id
                    ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                    : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {workflowsSubTab === 'workflows' ? (
            <SkillsAgentHub
              initialTab="workflows"
              uid={props.user?.uid || null}
              skills={props.skills}
              agentRuns={props.agentRuns}
              workflows={props.workflows}
              onSaveSkill={props.onSaveSkill}
              onSaveSkillVersion={props.onSaveSkillVersion}
              onDeleteSkill={props.onDeleteSkill}
              onSaveAgentRun={props.onSaveAgentRun}
              onSaveWorkflow={props.onSaveWorkflow}
              onDeleteWorkflow={props.onDeleteWorkflow}
              onLogAction={(command, detail) =>
                props.onRecordExecutionLog({
                  command,
                  intent: 'skills_agent_hub',
                  source: 'skills',
                  status: 'COMPLETED',
                  detail,
                  verified: true,
                })
              }
              getAuthHeaders={props.getAuthHeaders}
            />
          ) : (
            <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = newMonitorQuery.trim();
                  if (!q || addingMonitor) return;
                  setAddingMonitor(true);
                  void props
                    .onCreateMonitor({
                      query: q,
                      officialOnly: newMonitorOfficialOnly,
                      intervalMinutes: newMonitorInterval,
                    })
                    .finally(() => {
                      setAddingMonitor(false);
                      setNewMonitorQuery('');
                    });
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={newMonitorQuery}
                  onChange={(e) => setNewMonitorQuery(e.target.value)}
                  placeholder="Topic to monitor (e.g. OpenAI releases, AI security)..."
                  className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={newMonitorOfficialOnly}
                    onChange={(e) => setNewMonitorOfficialOnly(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  <span>Official only</span>
                </label>
                <select
                  aria-label="Monitor interval"
                  value={newMonitorInterval}
                  onChange={(e) => setNewMonitorInterval(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-100"
                >
                  <option value={15}>15m</option>
                  <option value={30}>30m</option>
                  <option value={60}>1h</option>
                  <option value={360}>6h</option>
                </select>
                <button
                  type="submit"
                  disabled={addingMonitor}
                  className="px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
                >
                  {addingMonitor ? 'Adding...' : 'Watch Topic'}
                </button>
                <button
                  type="button"
                  onClick={() => void props.onPauseAllMonitors()}
                  className="px-2.5 py-2 rounded-lg border border-slate-700 text-xs text-slate-300"
                >
                  Pause All
                </button>
                <button
                  type="button"
                  onClick={() => void props.onResumeAllMonitors()}
                  className="px-2.5 py-2 rounded-lg border border-slate-700 text-xs text-cyan-300"
                >
                  Resume All
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {props.monitorTopics.map((topic) => (
                  <div key={topic.id} className="p-3 rounded-lg border border-slate-800 bg-slate-950/75 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-100">{topic.label}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {topic.status.toUpperCase()} · {topic.intervalMinutes}m
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void props.onCheckMonitorNow(topic.id)}
                          aria-label={`Check ${topic.label}`}
                          className="p-1 text-slate-400 hover:text-cyan-300"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void props.onUpdateMonitor(topic.id, {
                              status: topic.status === 'active' ? 'paused' : 'active',
                            })
                          }
                          aria-label="Toggle monitor"
                          className="p-1 text-slate-400 hover:text-amber-300"
                        >
                          {topic.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void props.onDeleteMonitor(topic.id)}
                          aria-label={`Delete ${topic.label}`}
                          className="p-1 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {topic.latestUpdate && (
                      <div className="p-2 rounded border border-slate-800 bg-slate-900/80 space-y-0.5">
                        <div className="text-[11px] font-medium text-slate-200">{topic.latestUpdate.headline}</div>
                        <div className="text-[10px] text-slate-400">{topic.latestUpdate.sourceName}</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 10. PC CONTROL & NATIVE SCREEN OCR */}
      {section === 'pc_control' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7">
            <PcVisionAuditCard
              hardware={props.pcHardwareTelemetry}
              screenSnapshot={props.screenOcrSnapshot}
              steps={props.agenticSteps}
              onCaptureAndInspect={props.onCaptureScreenOcr}
              onCancelCapture={props.onCancelScreenOcr}
              onRefreshTargets={props.onRefreshOcrTargets}
              companionState={props.telemetry.companionState}
              companionConnected={props.telemetry.companionConnected}
              pythonAgentConnected={props.telemetry.pythonAgentConnected}
              companionDeviceId={props.telemetry.companionDeviceId}
              companionDiagnostic={props.telemetry.companionDiagnostic}
              displayCaptureSupport={props.displayCaptureSupport}
              captureProgress={props.screenCaptureProgress}
              availableMonitors={props.availableMonitors}
              openWindows={props.openWindows}
              ocrOptions={props.ocrOptions}
              onChangeOcrOptions={props.onChangeOcrOptions}
              onStartCompanion={props.onStartCompanion}
              onConnectCompanion={props.onConnectCompanion}
            />
          </div>

          <div className="lg:col-span-5 space-y-3">
            {/* Bridge Diagnostics & Pairing */}
            <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">Windows Companion Pairing</span>
                <span
                  className={`font-mono text-[11px] ${
                    props.telemetry.companionConnected ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {props.telemetry.companionConnected ? 'AUTHENTICATED' : (props.telemetry.companionState || 'offline').toUpperCase()}
                </span>
              </div>
              {props.telemetry.companionDiagnostic && (
                <div className="p-2 rounded border border-slate-800 bg-slate-950 font-mono text-[11px] text-slate-300">
                  {props.telemetry.companionDiagnostic}
                </div>
              )}
              <input
                type="password"
                value={props.config.companionPairingToken || ''}
                onChange={(e) =>
                  props.onUpdateConfig((prev) => ({
                    ...prev,
                    companionPairingToken: e.target.value,
                  }))
                }
                placeholder="CSPRNG Pairing Token (~/.august-companion-token)"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
              <div className="flex flex-wrap gap-2">
                {props.telemetry.companionConnected ? (
                  <button
                    type="button"
                    onClick={props.onDisconnectCompanion}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-medium"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={props.onConnectCompanion}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold"
                  >
                    Connect Companion
                  </button>
                )}
                <button
                  type="button"
                  onClick={props.onDownloadCompanionScript}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>jarvis-companion.mjs</span>
                </button>
                <a
                  href="/api/companion/bundle/jarvis_windows_agent.py"
                  download="jarvis_windows_agent.py"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-cyan-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Python Agent</span>
                </a>
              </div>
            </div>

            {/* Quick Windows Agent Actions */}
            <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-2.5">
              <div className="text-xs font-semibold text-cyan-200">Quick Windows Agent Actions</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: 'Installed Apps', cmd: 'list installed apps' },
                  { label: 'Running Windows', cmd: 'list open windows' },
                  { label: 'Organize Downloads', cmd: 'organize downloads' },
                  { label: 'Scan Duplicates', cmd: 'find duplicate files in downloads' },
                ].map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => props.onRunCommand(a.cmd)}
                    className="px-3 py-2 rounded-lg border border-slate-800 bg-slate-950/80 hover:border-cyan-500/40 text-xs text-slate-200 text-left"
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Opt-In Desktop Awareness */}
            <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-100">Desktop Awareness (Opt-In)</div>
                <div className="text-[11px] text-slate-400">
                  {props.config.desktopAwarenessEnabled
                    ? `Active window tracking on (${props.desktopContext.activity})`
                    : 'Off (Zero hidden screenshots)'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => props.onToggleDesktopAwareness(!props.config.desktopAwarenessEnabled)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                  props.config.desktopAwarenessEnabled
                    ? 'border-cyan-400/40 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {props.config.desktopAwarenessEnabled ? 'Active' : 'Off'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 11. BROWSER CONTROL */}
      {section === 'browser_control' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!browserQuery.trim()) return;
              void props.onExecuteBrowserAction({
                action: 'search',
                engine: browserEngine,
                query: browserQuery.trim(),
              });
            }}
            className="flex flex-wrap gap-2"
          >
            <select
              aria-label="Search engine"
              value={browserEngine}
              onChange={(e) =>
                setBrowserEngine(e.target.value as 'google' | 'youtube' | 'bing' | 'duckduckgo')
              }
              className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="google">Google</option>
              <option value="youtube">YouTube</option>
              <option value="bing">Bing</option>
              <option value="duckduckgo">DuckDuckGo</option>
            </select>
            <input
              type="text"
              value={browserQuery}
              onChange={(e) => setBrowserQuery(e.target.value)}
              placeholder="Search or automate headless Playwright browser..."
              className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
            >
              Run Search
            </button>
            {props.browserSnapshot.status === 'running' && (
              <button
                type="button"
                onClick={() => void props.onAbortBrowserAction()}
                className="px-3 py-2 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-semibold"
              >
                Abort
              </button>
            )}
          </form>

          <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/75 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
              <span className="text-cyan-300">
                Engine: {props.browserSnapshot.engine.toUpperCase()} · Status: {props.browserSnapshot.status}
              </span>
              <span className="text-slate-400 truncate max-w-md">
                {props.browserSnapshot.currentUrl || 'No active page'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void props.onExecuteBrowserAction({ action: 'scroll', direction: 'down' })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
              >
                <ArrowDown className="w-3 h-3" />
                <span>Scroll Down</span>
              </button>
              <button
                type="button"
                onClick={() => void props.onExecuteBrowserAction({ action: 'back' })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={() => void props.onExecuteBrowserAction({ action: 'read_page' })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-cyan-200"
              >
                <Radar className="w-3 h-3" />
                <span>Read Page</span>
              </button>
            </div>

            {props.browserSnapshot.pageSummary && (
              <p className="text-slate-300 leading-relaxed pt-1">{props.browserSnapshot.pageSummary}</p>
            )}

            {props.browserSnapshot.results.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {props.browserSnapshot.results.map((r) => (
                  <button
                    key={`${r.index}_${r.url}`}
                    type="button"
                    onClick={() =>
                      void props.onExecuteBrowserAction({ action: 'open_result', resultIndex: r.index })
                    }
                    className="w-full text-left p-2.5 rounded-lg border border-slate-800 bg-slate-900/70 hover:border-cyan-500/40"
                  >
                    <div className="font-medium text-cyan-200">{r.index}. {r.title}</div>
                    {r.snippet && <div className="text-[11px] text-slate-400 truncate">{r.snippet}</div>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 12. FILE MANAGER */}
      {section === 'file_manager' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={props.onSelectLocalFolder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>
                {props.selectedFolderName
                  ? `Workspace: ${props.selectedFolderName}`
                  : 'Select Local Workspace Folder'}
              </span>
            </button>
            <button
              type="button"
              onClick={props.onOpenLocalFile}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs text-slate-200"
            >
              <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
              <span>Inspect Local File</span>
            </button>
            <input
              type="text"
              value={fileSearch}
              onChange={(e) => setFileSearch(e.target.value)}
              placeholder="Filter files..."
              className="flex-1 min-w-[180px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
          </div>

          {props.selectedFolderName && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newFolderName.trim()) return;
                props.onRequestCreateFolder(newFolderName.trim());
                setNewFolderName('');
              }}
              className="flex gap-2 max-w-md"
            >
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New subfolder name..."
                className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs text-cyan-200"
              >
                Create Subfolder
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-[420px] overflow-y-auto">
            {filteredFiles.length === 0 ? (
              <p className="col-span-full text-xs text-slate-400 py-8 text-center">
                {props.selectedFolderName
                  ? 'No files match your filter.'
                  : 'Select an authorized local folder above to browse its contents safely.'}
              </p>
            ) : (
              filteredFiles.map((entry) => (
                <div
                  key={entry.name}
                  className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/75 text-xs font-mono text-slate-200 truncate"
                >
                  <span className={entry.kind === 'directory' ? 'text-amber-300' : 'text-cyan-300'}>
                    {entry.kind === 'directory' ? '[DIR] ' : '[FILE] '}
                  </span>
                  {entry.name}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 13. DEVELOPER STUDIO */}
      {section === 'dev_studio' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-4">
          <DevBugStudio
            initialTab="dev"
            projects={props.projects}
            bugReports={props.bugReports}
            companionBridge={props.companionBridge}
            companionConnected={props.telemetry.companionConnected}
            onSaveProject={props.onSaveProject}
            onDeleteProject={props.onDeleteProject}
            onSaveBugReport={props.onSaveBugReport}
            onLogAction={(command, detail, status) =>
              props.onRecordExecutionLog({
                command,
                intent: 'dev_bug_studio',
                source: 'dev',
                status: status || 'COMPLETED',
                detail,
                verified: status !== 'FAILED',
              })
            }
            getAuthHeaders={props.getAuthHeaders}
          />
        </div>
      )}

      {/* 14. CREATIVE STUDIO */}
      {section === 'creative_studio' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-4">
          <CreationStudios
            initialTab="3d"
            assets={props.creativeAssets}
            companionBridge={props.companionBridge}
            companionConnected={props.telemetry.companionConnected}
            onSaveAsset={props.onSaveCreativeAsset}
            onDeleteAsset={props.onDeleteCreativeAsset}
            onLogAction={(command, detail) =>
              props.onRecordExecutionLog({
                command,
                intent: 'creative_studio',
                source: 'creative',
                status: 'COMPLETED',
                detail,
                verified: true,
              })
            }
            getAuthHeaders={props.getAuthHeaders}
          />
        </div>
      )}

      {/* 15. SETTINGS, LIVE LLM MATRIX & SECURITY AUDIT */}
      {section === 'settings' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Column: Live Server-Verified 9-Provider Integrations, Routing & AI Mode */}
            <div className="lg:col-span-6 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>AI &amp; Development Integrations (9 Providers)</span>
                  </h3>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-cyan-500/30 bg-cyan-950/40 text-cyan-300 shrink-0">
                    {props.llmProviders.filter((p) => p.status === 'Connected').length}/
                    {props.llmProviders.length || 9} Connected
                  </span>
                </div>
                <button
                  type="button"
                  disabled={refreshingProviders}
                  onClick={() => {
                    setRefreshingProviders(true);
                    void Promise.resolve(props.onRefreshLlmStatus(true)).finally(() =>
                      setRefreshingProviders(false)
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[11px] text-cyan-200 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${refreshingProviders ? 'animate-spin' : ''}`} />
                  <span>{refreshingProviders ? 'Verifying...' : 'Re-verify All (Live)'}</span>
                </button>
              </div>

              {/* AI Routing & Auto-Failover Bar */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                    <Sliders className="w-3 h-3" />
                    <span>AI Routing &amp; Auto-Failover</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void props.onUpdateRoutingConfig({
                          autoFailover: !props.routingConfig.autoFailover,
                        })
                      }
                      className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                        props.routingConfig.autoFailover
                          ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      Auto-Failover: {props.routingConfig.autoFailover ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void props.onUpdateRoutingConfig({
                          autoModelSwitch: !props.routingConfig.autoModelSwitch,
                        })
                      }
                      className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                        props.routingConfig.autoModelSwitch
                          ? 'border-cyan-500/40 bg-cyan-950/40 text-cyan-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      Auto Model-Switch: {props.routingConfig.autoModelSwitch ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    aria-label="AI Routing Strategy"
                    value={props.routingConfig.strategy}
                    onChange={(e) =>
                      void props.onUpdateRoutingConfig({
                        strategy: e.target.value as AiRoutingStrategy,
                      })
                    }
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-[11px] text-slate-100"
                  >
                    <option value="role_auto">Strategy: Role-Based Auto (Recommended)</option>
                    <option value="primary_first">Strategy: Primary First (Gemini -&gt; Failover)</option>
                    <option value="manual">Strategy: Manual Override</option>
                  </select>
                  {props.routingConfig.strategy === 'manual' ? (
                    <select
                      aria-label="Manual Preferred AI Provider"
                      value={props.routingConfig.manualProvider || 'gemini'}
                      onChange={(e) =>
                        void props.onUpdateRoutingConfig({
                          manualProvider: e.target.value as AiRoutingConfig['manualProvider'],
                        })
                      }
                      className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-[11px] text-slate-100"
                    >
                      <option value="gemini">Preferred: Gemini (Primary)</option>
                      <option value="openai">Preferred: OpenAI (Secondary)</option>
                      <option value="groq">Preferred: Groq (Fast)</option>
                      <option value="claude">Preferred: Claude (Reasoning)</option>
                      <option value="openrouter">Preferred: OpenRouter (Gateway)</option>
                      <option value="ollama">Preferred: Ollama (Local)</option>
                    </select>
                  ) : (
                    <div className="px-2 py-1.5 rounded border border-slate-800 bg-slate-900/60 text-[10px] text-slate-400 flex items-center truncate">
                      Gemini Primary · OpenAI Backup · Groq Fast · Claude Reasoning · OpenRouter · Ollama Local
                    </div>
                  )}
                </div>
              </div>

              {/* Group 1: API Providers (6) */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  API Providers (6)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {props.llmProviders
                    .filter((p) => p.category !== 'dev')
                    .map((prov) => {
                      const isEditing = editingProviderId === prov.id;
                      const isBusy = busyProviderId === prov.id;
                      const statusClass =
                        prov.status === 'Connected'
                          ? 'border-emerald-500/35 bg-emerald-950/25'
                          : prov.status === 'Error' || prov.status === 'Degraded'
                          ? 'border-rose-500/35 bg-rose-950/25'
                          : 'border-slate-800 bg-slate-950/75';
                      const badgeTextClass =
                        prov.status === 'Connected'
                          ? 'text-emerald-300'
                          : prov.status === 'Error' || prov.status === 'Degraded'
                          ? 'text-rose-300'
                          : 'text-slate-400';

                      return (
                        <div
                          key={prov.id}
                          className={`p-2.5 rounded-lg border text-xs space-y-2 ${statusClass}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-100">{prov.name}</span>
                                {prov.roleLabel && (
                                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900/80 border border-slate-700 text-cyan-300">
                                    {prov.roleLabel}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono">
                                <span className={badgeTextClass}>{prov.status}</span>
                                {prov.keySource && prov.keySource !== 'none' && (
                                  <span className="text-slate-400">
                                    {prov.keySource}
                                    {prov.keyHint ? ` · ${prov.keyHint}` : ''}
                                  </span>
                                )}
                                {typeof prov.latencyMs === 'number' && (
                                  <span className="text-slate-500">{prov.latencyMs}ms</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div
                            className={`text-[10px] leading-snug break-words ${
                              prov.lastError && prov.status !== 'Connected'
                                ? 'text-rose-300'
                                : 'text-slate-400'
                            }`}
                            title={prov.lastError || prov.detail}
                          >
                            {prov.status !== 'Connected' && prov.lastError
                              ? prov.lastError
                              : prov.detail}
                          </div>

                          {prov.availableModels && prov.availableModels.length > 0 && (
                            <select
                              aria-label={`${prov.name} model`}
                              value={prov.model || prov.availableModels[0]}
                              disabled={isBusy}
                              onChange={(e) => {
                                const model = e.target.value;
                                setBusyProviderId(prov.id);
                                void props
                                  .onSelectProviderModel(prov.id, model)
                                  .finally(() => setBusyProviderId(null));
                              }}
                              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[10px] font-mono text-slate-200"
                            >
                              {prov.availableModels.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          )}

                          {/* Inline credential / URL input ONLY when supportsKeyInput (never Gemini) or supportsUrlInput (Ollama) */}
                          {isEditing && (prov.supportsKeyInput || prov.supportsUrlInput) && (
                            <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                              {prov.supportsKeyInput && prov.id !== 'gemini' && (
                                <input
                                  type="password"
                                  aria-label={`${prov.name} API key`}
                                  value={providerKeyDraft}
                                  onChange={(e) => setProviderKeyDraft(e.target.value)}
                                  placeholder={`Enter ${prov.name} API Key`}
                                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-slate-100"
                                />
                              )}
                              {prov.supportsUrlInput && (
                                <input
                                  type="text"
                                  aria-label={`${prov.name} Base URL`}
                                  value={providerUrlDraft}
                                  onChange={(e) => setProviderUrlDraft(e.target.value)}
                                  placeholder="http://localhost:11434"
                                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-slate-100"
                                />
                              )}
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setBusyProviderId(prov.id);
                                    setProviderFeedback(null);
                                    const keyToSend = providerKeyDraft.trim();
                                    const urlToSend = providerUrlDraft.trim();
                                    setProviderKeyDraft('');
                                    void props
                                      .onConnectProvider(prov.id, {
                                        apiKey: prov.supportsKeyInput && keyToSend ? keyToSend : undefined,
                                        baseUrl: prov.supportsUrlInput && urlToSend ? urlToSend : undefined,
                                      })
                                      .then((res) => {
                                        setProviderFeedback({
                                          id: prov.id,
                                          ok: res.ok,
                                          message: res.ok
                                            ? `${prov.name} verified & connected.`
                                            : res.error || 'Verification failed.',
                                        });
                                        if (res.ok) setEditingProviderId(null);
                                      })
                                      .finally(() => setBusyProviderId(null));
                                  }}
                                  className="px-2 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-medium disabled:opacity-60"
                                >
                                  {isBusy ? 'Verifying...' : 'Verify & Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingProviderId(null);
                                    setProviderKeyDraft('');
                                  }}
                                  className="px-2 py-1 rounded border border-slate-700 text-slate-400 text-[10px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}

                          {providerFeedback && providerFeedback.id === prov.id && (
                            <div
                              className={`text-[10px] ${
                                providerFeedback.ok ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              {providerFeedback.message}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setBusyProviderId(prov.id);
                                setProviderFeedback(null);
                                void props
                                  .onTestProvider(prov.id)
                                  .finally(() => setBusyProviderId(null));
                              }}
                              className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[10px] text-cyan-200 disabled:opacity-60"
                            >
                              {isBusy ? 'Testing...' : 'Test'}
                            </button>

                            {prov.id === 'gemini' ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setBusyProviderId('gemini');
                                  setProviderFeedback(null);
                                  void props
                                    .onConnectProvider('gemini', { useEnv: true })
                                    .then((res) =>
                                      setProviderFeedback({
                                        id: 'gemini',
                                        ok: res.ok,
                                        message: res.ok
                                          ? 'Gemini server environment connected.'
                                          : res.error || 'Gemini connection failed.',
                                      })
                                    )
                                    .finally(() => setBusyProviderId(null));
                                }}
                                className="px-2 py-0.5 rounded border border-cyan-500/35 bg-cyan-950/40 hover:bg-cyan-900/50 text-[10px] text-cyan-200 disabled:opacity-60"
                              >
                                Connect
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setProviderFeedback(null);
                                  setProviderKeyDraft('');
                                  if (prov.supportsUrlInput) {
                                    setProviderUrlDraft(prov.baseUrl || 'http://localhost:11434');
                                  }
                                  setEditingProviderId(isEditing ? null : prov.id);
                                }}
                                className="px-2 py-0.5 rounded border border-cyan-500/35 bg-cyan-950/40 hover:bg-cyan-900/50 text-[10px] text-cyan-200 disabled:opacity-60"
                              >
                                {prov.configured ? 'Update' : 'Connect'}
                              </button>
                            )}

                            {(prov.configured || prov.connected) && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setBusyProviderId(prov.id);
                                  setProviderFeedback(null);
                                  setEditingProviderId(null);
                                  void props
                                    .onDisconnectProvider(prov.id)
                                    .finally(() => setBusyProviderId(null));
                                }}
                                className="px-2 py-0.5 rounded border border-rose-500/30 bg-rose-950/30 hover:bg-rose-900/40 text-[10px] text-rose-300 disabled:opacity-60"
                              >
                                Disconnect
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Group 2: Development Integrations (3) */}
              <div className="space-y-1.5 pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Development Integrations (Host CLI + Windows Companion Probe)
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    Companion: {props.telemetry.companionConnected ? 'Online' : 'Offline'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {props.llmProviders
                    .filter((p) => p.category === 'dev')
                    .map((prov) => {
                      const isBusy = busyProviderId === prov.id;
                      return (
                        <div
                          key={prov.id}
                          className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                            prov.status === 'Connected'
                              ? 'border-emerald-500/35 bg-emerald-950/25'
                              : prov.status === 'Degraded' || prov.status === 'Error'
                              ? 'border-amber-500/35 bg-amber-950/20'
                              : 'border-slate-800 bg-slate-950/75'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-slate-100 truncate">{prov.name}</span>
                            {prov.roleLabel && (
                              <span className="text-[9px] font-mono text-cyan-300 shrink-0">
                                {prov.roleLabel}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                            <span
                              className={
                                prov.status === 'Connected'
                                  ? 'text-emerald-300'
                                  : prov.status === 'Degraded'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                              }
                            >
                              {prov.status}
                            </span>
                            {prov.keySource && prov.keySource !== 'none' && (
                              <span className="text-slate-400">{prov.keySource}</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 leading-snug break-words" title={prov.detail}>
                            {prov.detail}
                          </div>
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setBusyProviderId(prov.id);
                                void props
                                  .onTestProvider(prov.id)
                                  .finally(() => setBusyProviderId(null));
                              }}
                              className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[10px] text-cyan-200 disabled:opacity-60"
                            >
                              {isBusy ? 'Probing...' : 'Test CLI'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setBusyProviderId(prov.id);
                                void props
                                  .onConnectProvider(prov.id, {})
                                  .finally(() => setBusyProviderId(null));
                              }}
                              className="px-2 py-0.5 rounded border border-cyan-500/35 bg-cyan-950/40 hover:bg-cyan-900/50 text-[10px] text-cyan-200 disabled:opacity-60"
                            >
                              Connect
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5" />
                  <span>AI Reasoning Mode</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['FAST', 'STANDARD', 'PRO', 'EXPERT'] as AiMode[]).map((mode) => {
                    const active = props.config.aiMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        disabled={props.isLiveConnected}
                        onClick={() =>
                          props.onUpdateConfig((prev) => ({
                            ...prev,
                            aiMode: mode,
                            thinkingLevel: mode === 'FAST' ? 'LOW' : mode === 'STANDARD' ? 'MEDIUM' : 'HIGH',
                          }))
                        }
                        className={`p-2 rounded-lg border text-left text-xs disabled:opacity-60 ${
                          active
                            ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                            : 'border-slate-800 bg-slate-950/75 text-slate-300'
                        }`}
                      >
                        <div className="font-semibold">{mode}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {AI_MODE_SPECS[mode].liveModel.replace('gemini-', '')}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3D Quality & Continuous Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-300">3D Core Quality</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['low', 'balanced', 'high'] as CoreVisualQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => props.onUpdateConfig((prev) => ({ ...prev, visualQuality: q }))}
                        className={`py-1 rounded border text-[11px] capitalize ${
                          (props.config.visualQuality || 'balanced') === q
                            ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                            : 'border-slate-800 bg-slate-950 text-slate-400'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-300">Session Mode</div>
                  <button
                    type="button"
                    onClick={() =>
                      props.onUpdateConfig((prev) => ({ ...prev, continuousMode: !prev.continuousMode }))
                    }
                    className={`w-full py-1.5 rounded border text-xs ${
                      props.config.continuousMode
                        ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    {props.config.continuousMode ? 'Continuous Conversation' : 'Single Command'}
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column: Voice, Persona, Companion Token & Backup */}
            <div className="lg:col-span-6 rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Agent Voice &amp; Wake Settings</span>
                </h3>
                <button
                  type="button"
                  onClick={props.onTestAgentVoice}
                  disabled={props.isTestingVoice}
                  className="px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[11px]"
                >
                  {props.isTestingVoice ? 'Speaking...' : 'Test Voice'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  aria-label="Wake engine"
                  value={props.config.wakeEngine}
                  onChange={(e) =>
                    props.onUpdateConfig((prev) => ({
                      ...prev,
                      wakeEngine: e.target.value as WakeEnginePreference,
                    }))
                  }
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                >
                  <option value="auto">Wake: Auto</option>
                  <option value="porcupine">Wake: Porcupine WASM</option>
                  <option value="speech_recognition">Wake: Browser Speech</option>
                  <option value="manual">Wake: Manual Only</option>
                </select>

                <select
                  aria-label="Voice language"
                  value={props.config.preferredLanguage || props.config.voiceLanguage || 'en-US'}
                  onChange={(e) => {
                    const lang = e.target.value as VoiceLanguageCode;
                    props.onUpdateConfig((prev) => ({
                      ...prev,
                      voiceLanguage: lang,
                      preferredLanguage: lang,
                    }));
                  }}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                >
                  <option value="en-US">English (US)</option>
                  <option value="en-IN">Banglish / EN-IN</option>
                  <option value="bn-BD">Bangla (bn-BD)</option>
                </select>

                <select
                  aria-label="Persona preset"
                  disabled={props.isLiveConnected}
                  value={props.config.personaId}
                  onChange={(e) => {
                    const preset = PERSONA_PRESETS.find((p) => p.id === e.target.value);
                    if (!preset) return;
                    props.onUpdateConfig((prev) => ({
                      ...prev,
                      personaId: preset.id,
                      systemInstruction: preset.systemInstruction,
                    }));
                  }}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                >
                  {PERSONA_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      Persona: {p.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Acoustic voice"
                  disabled={props.isLiveConnected}
                  value={props.config.voiceName}
                  onChange={(e) =>
                    props.onUpdateConfig((prev) => ({
                      ...prev,
                      voiceName: e.target.value as GeminiVoiceName,
                    }))
                  }
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                >
                  {VOICES.map((v) => (
                    <option key={v} value={v}>
                      Voice: {v}
                    </option>
                  ))}
                </select>
              </div>

              {micDevices.length > 0 && (
                <select
                  aria-label="Microphone device"
                  value={props.config.preferredMicDeviceId || ''}
                  onChange={(e) =>
                    props.onUpdateConfig((prev) => ({
                      ...prev,
                      preferredMicDeviceId: e.target.value || undefined,
                    }))
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                >
                  <option value="">System Default Microphone</option>
                  {micDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                <input
                  type="text"
                  value={props.config.companionUrl || 'ws://127.0.0.1:4849'}
                  onChange={(e) =>
                    props.onUpdateConfig((prev) => ({ ...prev, companionUrl: e.target.value }))
                  }
                  placeholder="Companion WS URL"
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200"
                />
                <input
                  type="password"
                  value={props.config.companionPairingToken || ''}
                  onChange={(e) =>
                    props.onUpdateConfig((prev) => ({
                      ...prev,
                      companionPairingToken: e.target.value,
                    }))
                  }
                  placeholder="Companion Pairing Token"
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                <div className="flex items-center gap-2 text-slate-300">
                  {props.user ? <Cloud className="w-3.5 h-3.5 text-emerald-400" /> : <CloudOff className="w-3.5 h-3.5 text-slate-500" />}
                  <span>{props.user ? `Cloud Sync: ${props.user.email || props.user.uid}` : 'Local IndexedDB Mode'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={props.onOpenBackupModal}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Backup / Restore JSON</span>
                  </button>
                </div>
              </div>
              {props.cloudError && <p className="text-[11px] text-rose-400">{props.cloudError}</p>}
            </div>
          </div>

          <HybridCoreConsole
            activeModeId={props.activeModeId}
            modes={props.operatingModes}
            providers={props.hybridProviders}
            onSwitchMode={props.onSwitchOperatingMode}
            onRefreshProviders={props.onRefreshHybridProviders}
            onToggleProvider={props.onToggleHybridProvider}
            onTestProvider={props.onTestHybridProvider}
            onSelectProviderModel={props.onSelectHybridProviderModel}
            onRouteTestPrompt={props.onRouteHybridPrompt}
            onSelectSection={props.onSelectSection}
          />

          <CorePluginsAndDiagnosticsPanel
            plugins={props.corePlugins}
            diagnostics={props.diagnosticsReport}
            onTogglePlugin={props.onToggleCorePlugin}
            onRefreshDiagnostics={props.onRefreshCoreOverview}
          />

          <SecurityAuditHub
            executionLogs={props.executionLogs}
            bugReports={props.bugReports}
            agentRuns={props.agentRuns}
            creativeAssets={props.creativeAssets}
            awareness={props.desktopContext}
            hardwareTelemetry={props.pcHardwareTelemetry}
            companionConnected={props.telemetry.companionConnected}
            onToggleAwareness={props.onToggleDesktopAwareness}
            onRefreshTelemetry={props.onRefreshTelemetry}
          />
        </div>
      )}
    </div>
  );
};
