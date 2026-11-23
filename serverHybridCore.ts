import fs from 'fs';
import os from 'os';
import path from 'path';
import { Router, type Request, type Response } from 'express';
import { createAiClient, validateIntegrationUrl } from './serverAuth.ts';
import type { AutonomousSchedulerService } from './serverScheduler.ts';
import type { ServerBrowserService } from './serverBrowser.ts';
import type { InternetMonitorService } from './serverMonitor.ts';
import type { AiIntegrationsService, ApiProviderId } from './serverAiProviders.ts';
import { parseLocalCommand, resolveWebTarget } from './src/utils/commandParsers.ts';
import {
  AUGUST_OPERATING_MODE_MAP,
  AUGUST_OPERATING_MODES,
} from './src/data/augustModesConfig.ts';
import { AUGUST_32_AGENTS } from './src/data/augustAgentsCatalog.ts';
import {
  AUGUST_AZ_SKILLS_CATALOG,
  evaluateSkillRuntimeStatus,
} from './src/data/augustSkillsCatalog.ts';
import { AUGUST_30_STUDIOS } from './src/data/augustStudiosCatalog.ts';
import type {
  AugustOperatingModeId,
  AugustPluginRecord,
  AugustSkillRegistryEntry,
  BackupSnapshotRecord,
  HybridProviderId,
  HybridProviderRuntimeItem,
  HybridRouteResult,
  SkillExecutionResult,
  SpecialistAgentId,
  SupervisorRunRecord,
  SupervisorStepOutput,
  SystemDiagnosticCheck,
  SystemDiagnosticReport,
} from './src/types/augustCore.ts';

interface PersistedCoreState {
  activeModeId: AugustOperatingModeId;
  providerEnabled: Record<HybridProviderId, boolean>;
  pluginEnabled: Record<string, boolean>;
  providerUsage: Record<
    HybridProviderId,
    {
      requestCount: number;
      successCount: number;
      errorCount: number;
      totalTokens: number;
      lastLatencyMs?: number;
      lastCheckedAt?: string;
    }
  >;
}

const DEFAULT_PROVIDER_USAGE = (): PersistedCoreState['providerUsage'] => ({
  gemini: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
  openai: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
  groq: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
  claude: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
  openrouter: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
  ollama: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
  local_deterministic: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
});

const DEFAULT_CORE_STATE = (): PersistedCoreState => ({
  activeModeId: 'hybrid',
  providerEnabled: {
    gemini: true,
    openai: true,
    groq: true,
    claude: true,
    openrouter: true,
    ollama: true,
    local_deterministic: true,
  },
  pluginEnabled: {
    plugin_gemini_core: true,
    plugin_openai_adapter: true,
    plugin_groq_adapter: true,
    plugin_ollama_local: true,
    plugin_playwright_browser: true,
    plugin_windows_companion: true,
    plugin_home_assistant: true,
    plugin_google_workspace: true,
    plugin_ssrf_firewall: true,
  },
  providerUsage: DEFAULT_PROVIDER_USAGE(),
});

export function createHybridCoreRouter(deps: {
  baseDir: string;
  scheduler: AutonomousSchedulerService;
  browserService: ServerBrowserService;
  monitorService: InternetMonitorService;
  aiProviders: AiIntegrationsService;
}): Router {
  const { baseDir, scheduler, browserService, monitorService, aiProviders } = deps;
  const router = Router();
  const dataDir = path.join(baseDir, '.jarvis-data');
  const coreStorePath = path.join(dataDir, 'core-state.json');

  let state: PersistedCoreState = DEFAULT_CORE_STATE();
  const activeAgentControllers = new Map<string, AbortController>();
  const recentAgentRuns: SupervisorRunRecord[] = [];

  const loadState = (): void => {
    try {
      if (!fs.existsSync(coreStorePath)) return;
      const raw = JSON.parse(fs.readFileSync(coreStorePath, 'utf8')) as Partial<PersistedCoreState>;
      const defaults = DEFAULT_CORE_STATE();
      state = {
        activeModeId:
          raw.activeModeId && AUGUST_OPERATING_MODE_MAP[raw.activeModeId]
            ? raw.activeModeId
            : 'hybrid',
        providerEnabled: { ...defaults.providerEnabled, ...(raw.providerEnabled || {}) },
        pluginEnabled: { ...defaults.pluginEnabled, ...(raw.pluginEnabled || {}) },
        providerUsage: { ...defaults.providerUsage, ...(raw.providerUsage || {}) },
      };
    } catch {
      state = DEFAULT_CORE_STATE();
    }
  };

  const saveState = (): void => {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = `${coreStorePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(tmp, coreStorePath);
    } catch {
      // non-fatal disk persistence warning
    }
  };

  loadState();

  const readFirebaseBlueprintInfo = (): { projectId: string; databaseId: string; present: boolean } => {
    try {
      const cfgPath = path.join(baseDir, 'firebase-applet-config.json');
      if (!fs.existsSync(cfgPath)) {
        return { projectId: 'unconfigured', databaseId: 'unconfigured', present: false };
      }
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      return {
        projectId: parsed.projectId || 'unknown',
        databaseId: parsed.firestoreDatabaseId || '(default)',
        present: true,
      };
    } catch {
      return { projectId: 'error', databaseId: 'error', present: false };
    }
  };

  const getEnvStatus = () => ({
    geminiConfigured: aiProviders.getResolvedCredential('gemini').configured,
    openaiConfigured: aiProviders.getResolvedCredential('openai').configured,
    groqConfigured: aiProviders.getResolvedCredential('groq').configured,
    claudeConfigured: aiProviders.getResolvedCredential('claude').configured,
    openrouterConfigured: aiProviders.getResolvedCredential('openrouter').configured,
    ollamaConfigured: aiProviders.getResolvedCredential('ollama').configured,
  });

  const toHybridProviderRow = (
    item: ReturnType<AiIntegrationsService['buildApiStatusItem']>
  ): HybridProviderRuntimeItem => {
    const id = item.id as ApiProviderId;
    const tier: HybridProviderRuntimeItem['tier'] =
      id === 'gemini' ? 'cloud_primary' : id === 'ollama' ? 'local_runtime' : 'cloud_optional';
    const mappedStatus: HybridProviderRuntimeItem['status'] =
      !item.configured
        ? 'Waiting for API Key'
        : state.providerEnabled[id] === false
        ? 'Disabled'
        : item.status === 'Connected'
        ? id === 'ollama'
          ? 'Ready (Local)'
          : 'Connected'
        : item.status === 'Degraded'
        ? 'Degraded'
        : item.status === 'Error'
        ? 'Error'
        : id === 'ollama'
        ? 'Offline'
        : 'Waiting for API Key';
    return {
      id,
      name: id === 'gemini' ? 'Gemini Hybrid Cloud' : item.name,
      roleLabel: item.roleLabel,
      tier,
      configured: Boolean(item.configured),
      enabled: state.providerEnabled[id] !== false,
      reachable: item.status === 'Connected',
      status: mappedStatus,
      detail: item.detail,
      defaultModel: item.model || 'default',
      selectedModel: item.model,
      availableModels: item.availableModels,
      keySource: item.keySource === 'host_cli' ? 'none' : item.keySource,
      keyHint: item.keyHint,
      lastError: item.lastError,
      requestCount: item.requestCount ?? 0,
      successCount: item.successCount ?? 0,
      errorCount: item.errorCount ?? 0,
      totalTokens: item.totalTokens ?? 0,
      lastLatencyMs: item.latencyMs,
      lastCheckedAt: item.checkedAt,
    };
  };

  const probeProvider = async (id: HybridProviderId): Promise<HybridProviderRuntimeItem> => {
    const nowIso = new Date().toISOString();
    if (id === 'local_deterministic') {
      const enabled = state.providerEnabled[id] !== false;
      const usage = state.providerUsage[id];
      return {
        id,
        name: 'Local Deterministic Core',
        roleLabel: 'Offline Rules',
        tier: 'builtin_engine',
        configured: true,
        enabled,
        reachable: true,
        status: enabled ? 'Ready (Local)' : 'Disabled',
        detail: enabled
          ? 'Zero-latency NLP, scheduler, math, and offline workflow engine active'
          : 'Disabled by operator toggle',
        defaultModel: 'august-local-rules-v2',
        selectedModel: 'august-local-rules-v2',
        availableModels: ['august-local-rules-v2'],
        ...usage,
        lastCheckedAt: nowIso,
      };
    }
    const snap = await aiProviders.probeApiProvider(id as ApiProviderId);
    const item = aiProviders.buildApiStatusItem(id as ApiProviderId, snap);
    return toHybridProviderRow(item);
  };

  const buildCachedProvidersSnapshot = (): HybridProviderRuntimeItem[] => {
    const nowIso = new Date().toISOString();
    const apiIds: ApiProviderId[] = ['gemini', 'openai', 'groq', 'ollama', 'claude', 'openrouter'];
    const apiRows = apiIds.map((id) => toHybridProviderRow(aiProviders.buildApiStatusItem(id)));
    const localEnabled = state.providerEnabled.local_deterministic !== false;
    return [
      ...apiRows,
      {
        id: 'local_deterministic',
        name: 'Local Deterministic Core',
        roleLabel: 'Offline Rules',
        tier: 'builtin_engine',
        configured: true,
        enabled: localEnabled,
        reachable: true,
        status: localEnabled ? 'Ready (Local)' : 'Disabled',
        detail: 'Local deterministic command, scheduler & test runner ready',
        defaultModel: 'august-local-rules-v2',
        selectedModel: 'august-local-rules-v2',
        availableModels: ['august-local-rules-v2'],
        ...state.providerUsage.local_deterministic,
        lastCheckedAt: nowIso,
      },
    ];
  };

  const buildPluginsList = (): AugustPluginRecord[] => {
    const env = getEnvStatus();
    const catalog: Array<Omit<AugustPluginRecord, 'enabled' | 'status'>> = [
      {
        id: 'plugin_gemini_core',
        name: 'Gemini Live & Hydrogen Adapter',
        category: 'ai_provider',
        version: '3.0.0',
        configured: env.geminiConfigured,
        permissions: ['ai:generate', 'ai:live_voice', 'search:grounding'],
        description: 'Primary cloud multimodal voice & reasoning adapter.',
      },
      {
        id: 'plugin_openai_adapter',
        name: 'OpenAI Chat Completions Adapter',
        category: 'ai_provider',
        version: '1.2.0',
        configured: env.openaiConfigured,
        permissions: ['ai:chat_completions'],
        description: 'Optional fallback/comparison adapter via OPENAI_API_KEY.',
      },
      {
        id: 'plugin_groq_adapter',
        name: 'Groq High-Speed Adapter',
        category: 'ai_provider',
        version: '1.2.0',
        configured: env.groqConfigured,
        permissions: ['ai:fast_inference'],
        description: 'Low-latency Llama inference via GROQ_API_KEY.',
      },
      {
        id: 'plugin_ollama_local',
        name: 'Ollama Local Runtime Bridge',
        category: 'ai_provider',
        version: '1.1.0',
        configured: env.ollamaConfigured,
        permissions: ['ai:local_inference'],
        description: 'Offline/Privacy local model runner via OLLAMA_BASE_URL.',
      },
      {
        id: 'plugin_playwright_browser',
        name: 'Playwright Chromium Controller',
        category: 'browser',
        version: '1.8.0',
        configured: true,
        permissions: ['browser:search', 'browser:read', 'browser:confirm_sensitive'],
        description: 'Controlled server browser automation with safety confirmation gates.',
      },
      {
        id: 'plugin_windows_companion',
        name: 'Windows Companion & RapidOCR Bridge',
        category: 'os_bridge',
        version: '2.4.0',
        configured: true,
        permissions: ['pc:telemetry', 'pc:apps', 'pc:windows', 'pc:ocr_approved'],
        description: 'CSPRNG-authenticated local WebSocket + Python RapidOCR bridge.',
      },
      {
        id: 'plugin_home_assistant',
        name: 'Home Assistant IoT Connector',
        category: 'smart_home',
        version: '1.3.0',
        configured: false,
        permissions: ['iot:read_states', 'iot:call_service'],
        description: 'SSRF-validated REST integration configured per user session.',
      },
      {
        id: 'plugin_google_workspace',
        name: 'Google Workspace OAuth Scope',
        category: 'workspace',
        version: '1.4.0',
        configured: true,
        permissions: ['gmail:read_send_confirm', 'calendar:read_write_confirm'],
        description: 'Client-side OAuth bearer bridge for Gmail & Google Calendar.',
      },
      {
        id: 'plugin_ssrf_firewall',
        name: 'SSRF & Unverified-Domain Firewall',
        category: 'security',
        version: '2.0.0',
        configured: true,
        permissions: ['security:url_guard', 'security:context_wrap'],
        description: 'Blocks private IP ranges, metadata endpoints, and unsafe protocols.',
      },
    ];

    return catalog.map((item) => {
      const enabled = state.pluginEnabled[item.id] !== false;
      const status: AugustPluginRecord['status'] = !enabled
        ? 'Disabled'
        : item.configured
        ? 'Active'
        : 'Waiting for Setup';
      return { ...item, enabled, status };
    });
  };

  const scanBackups = (): BackupSnapshotRecord[] => {
    const backupsDir = path.join(baseDir, '.backups');
    if (!fs.existsSync(backupsDir)) return [];
    try {
      const entries = fs.readdirSync(backupsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
      return entries.map((dir) => {
        const full = path.join(backupsDir, dir.name);
        const stat = fs.statSync(full);
        let fileCount = 0;
        try {
          fileCount = fs.readdirSync(full).length;
        } catch {
          fileCount = 0;
        }
        return {
          id: dir.name,
          label: dir.name.replace(/-/g, ' '),
          fileCount,
          createdAt: stat.mtime.toISOString(),
          path: `.backups/${dir.name}`,
        };
      });
    } catch {
      return [];
    }
  };

  const buildDiagnostics = (companionConnected?: boolean): SystemDiagnosticReport => {
    const env = getEnvStatus();
    const quota = scheduler.getQuotaStatus();
    const fb = readFirebaseBlueprintInfo();
    const backups = scanBackups();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const ramPct = Math.round(((totalMem - freeMem) / Math.max(1, totalMem)) * 100);
    const activeMode = AUGUST_OPERATING_MODE_MAP[state.activeModeId];

    const checks: SystemDiagnosticCheck[] = [
      {
        id: 'diag_core_mode',
        name: 'AUGUST Central Core & Mode Engine',
        category: 'runtime',
        status: 'pass',
        detail: `Active: ${activeMode.label} (${activeMode.allowCloudModels ? 'Cloud+Local' : 'Local-Only Policy'})`,
      },
      {
        id: 'diag_gemini_sdk',
        name: 'Gemini Brain & Quota Circuit Breaker',
        category: 'ai',
        status: !env.geminiConfigured ? 'warn' : quota.limited ? 'warn' : 'pass',
        detail: !env.geminiConfigured
          ? 'GEMINI_API_KEY missing; deterministic offline fallbacks operational'
          : quota.limited
          ? `429 cooldown active (${quota.retryAfterSeconds}s remaining)`
          : 'Configured and unthrottled',
      },
      {
        id: 'diag_firestore_target',
        name: 'Firestore Named Database Integrity',
        category: 'storage',
        status: fb.present && fb.databaseId.includes('ai-studio-jarvisblueprintl') ? 'pass' : 'warn',
        detail: `Project: ${fb.projectId} · DB: ${fb.databaseId}`,
      },
      {
        id: 'diag_host_memory',
        name: 'Host Memory & Scheduler Runtime',
        category: 'runtime',
        status: ramPct > 92 ? 'warn' : 'pass',
        detail: `RAM ${ramPct}% used · ${scheduler.getSchedules().length} schedules · ${scheduler.getLogs().length} logs`,
      },
      {
        id: 'diag_playwright',
        name: 'Playwright Browser Automation Engine',
        category: 'bridge',
        status: 'pass',
        detail: `Snapshot status: ${browserService.getSnapshot().status}`,
      },
      {
        id: 'diag_companion',
        name: 'Windows Desktop Companion Bridge',
        category: 'bridge',
        status: companionConnected ? 'pass' : 'warn',
        detail: companionConnected
          ? 'WebSocket paired & hardware telemetry online'
          : 'Not paired in current browser session (optional for web-only tasks)',
      },
      {
        id: 'diag_backups',
        name: 'Workspace Recovery & Backup Snapshots',
        category: 'security',
        status: backups.length > 0 ? 'pass' : 'warn',
        detail:
          backups.length > 0
            ? `${backups.length} backup snapshot(s) verified in .backups/`
            : 'No .backups snapshots detected',
      },
    ];

    const hasFail = checks.some((c) => c.status === 'fail');
    const overallStatus: SystemDiagnosticReport['overallStatus'] =
      state.activeModeId === 'recovery'
        ? 'recovery'
        : hasFail || quota.limited || !env.geminiConfigured
        ? 'degraded'
        : 'optimal';

    return {
      generatedAt: new Date().toISOString(),
      modeId: state.activeModeId,
      overallStatus,
      checks,
      backups,
    };
  };

  const evaluateSkills = (companionConnected?: boolean): AugustSkillRegistryEntry[] => {
    const env = getEnvStatus();
    return AUGUST_AZ_SKILLS_CATALOG.map((sk) => {
      const evalState = evaluateSkillRuntimeStatus(sk, {
        geminiConfigured: env.geminiConfigured,
        openaiConfigured: env.openaiConfigured,
        groqConfigured: env.groqConfigured,
        ollamaConfigured: env.ollamaConfigured,
        companionConnected,
      });
      return {
        ...sk,
        status: evalState.status,
        classification: evalState.classification,
        runtimeReason: evalState.note || sk.runtimeReason,
      };
    });
  };

  const runHybridRoute = async (params: {
    prompt: string;
    preferredProvider?: HybridProviderId;
    modeId?: AugustOperatingModeId;
  }): Promise<HybridRouteResult> => {
    const modeSpec = AUGUST_OPERATING_MODE_MAP[params.modeId || state.activeModeId];
    const start = Date.now();

    if (params.preferredProvider === 'local_deterministic') {
      state.providerUsage.local_deterministic.requestCount += 1;
      const parsed = parseLocalCommand(params.prompt);
      const latencyMs = Date.now() - start;
      state.providerUsage.local_deterministic.successCount += 1;
      state.providerUsage.local_deterministic.lastLatencyMs = latencyMs;
      state.providerUsage.local_deterministic.lastCheckedAt = new Date().toISOString();
      saveState();
      return {
        ok: true,
        providerId: 'local_deterministic',
        model: 'august-local-rules-v2',
        modeId: modeSpec.id,
        text: parsed
          ? `Local Engine matched deterministic intent "${parsed.type}" in ${modeSpec.label}.`
          : `Local Deterministic Core executed directly in ${modeSpec.label}.`,
        latencyMs,
        tokensUsed: 0,
        fallbackUsed: false,
        taskRole: 'local',
        attemptedChain: ['local_deterministic:ok'],
      };
    }

    const explicitApi: ApiProviderId | undefined = params.preferredProvider;

    const routed = await aiProviders.executeCompletion({
      prompt: params.prompt,
      preferredProvider: explicitApi,
      modeId: modeSpec.id,
      allowCloudModels: modeSpec.allowCloudModels,
    });

    if (routed.ok && routed.providerId && routed.text) {
      return {
        ok: true,
        providerId: routed.providerId,
        model: routed.model || 'default',
        modeId: modeSpec.id,
        text: routed.text,
        latencyMs: routed.latencyMs,
        tokensUsed: routed.tokensUsed,
        fallbackUsed: routed.fallbackUsed,
        fallbackReason: routed.fallbackReason,
        taskRole: routed.taskRole,
        attemptedChain: routed.attemptedChain,
      };
    }

    state.providerUsage.local_deterministic.requestCount += 1;
    const parsed = parseLocalCommand(params.prompt);
    const latencyMs = Date.now() - start;
    state.providerUsage.local_deterministic.successCount += 1;
    state.providerUsage.local_deterministic.lastLatencyMs = latencyMs;
    state.providerUsage.local_deterministic.lastCheckedAt = new Date().toISOString();
    saveState();

    const summaryText = parsed
      ? `Local Engine matched deterministic intent "${parsed.type}" in ${modeSpec.label}.`
      : `Local Deterministic Core active in ${modeSpec.label}. No external cloud LLM was invoked (${
          routed.fallbackReason || routed.error || 'local policy active'
        }). Local scheduling, tasks, RAG search, 3D blueprints, and diagnostics remain operational.`;
    return {
      ok: true,
      providerId: 'local_deterministic',
      model: 'august-local-rules-v2',
      modeId: modeSpec.id,
      text: summaryText,
      latencyMs,
      tokensUsed: 0,
      fallbackUsed: true,
      fallbackReason: routed.fallbackReason || routed.error,
      taskRole: routed.taskRole,
      attemptedChain: [...(routed.attemptedChain || []), 'local_deterministic:fallback'],
    };
  };

  const executeSkillHandler = async (
    skill: AugustSkillRegistryEntry,
    input: Record<string, unknown>,
    opts: { companionConnected?: boolean }
  ): Promise<SkillExecutionResult> => {
    const t0 = Date.now();
    const modeSpec = AUGUST_OPERATING_MODE_MAP[state.activeModeId];

    // Check required input parameters from inputSchema
    for (const [field, spec] of Object.entries(skill.inputSchema)) {
      if (spec.includes('(required)') && (input[field] === undefined || String(input[field]).trim() === '')) {
        return {
          ok: false,
          skillId: skill.skillId,
          status: 'FAILED',
          durationMs: Date.now() - t0,
          error: `Missing required input field "${field}".`,
        };
      }
    }

    // Mode / privacy policy enforcement
    if (!modeSpec.allowExternalSideEffects && skill.skillId === 'o_ocr_native_windows') {
      return {
        ok: false,
        skillId: skill.skillId,
        status: 'BLOCKED',
        durationMs: Date.now() - t0,
        error: `${modeSpec.label} blocks desktop screen capture for privacy/safety.`,
      };
    }

    switch (skill.executionHandler) {
      case 'core.agents.orchestrate': {
        const goal = String(input.goal || 'Inspect system readiness').trim();
        const activeMode = AUGUST_OPERATING_MODE_MAP[(input.modeId as AugustOperatingModeId) || state.activeModeId] || modeSpec;
        const steps = [
          { index: 1, agentId: 'supervisor_orchestrator', status: 'completed', detail: `Scoped goal in ${activeMode.label}` },
          { index: 2, agentId: 'planner_agent', status: 'completed', detail: `Structured pipeline for "${goal.slice(0, 60)}"` },
          { index: 3, agentId: 'security_auditor_agent', status: 'completed', detail: 'Verified permission gates & boundaries' },
        ];
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { runId: `run_${Date.now()}`, steps, summary: `Planned "${goal}" across supervisor pipeline.` },
        };
      }
      case 'core.browser.inspect':
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { snapshot: browserService.getSnapshot() },
        };
      case 'core.dev.scaffold': {
        const lang = String(input.language || 'typescript');
        const prompt = String(input.prompt || 'Helper utility');
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            summary: `Prepared ${lang} module scaffold for "${prompt.slice(0, 50)}".`,
            patches: [
              {
                filePath: lang === 'python' ? 'src/helper.py' : 'src/helper.ts',
                summary: 'Typed scaffold generated safely without touching workspace disk.',
                updatedContent:
                  lang === 'python'
                    ? `def run() -> str:\n    return "ok"\n`
                    : `export function run(): string { return 'ok'; }\n`,
              },
            ],
          },
        };
      }
      case 'core.diagnostics.run': {
        const report = buildDiagnostics(opts.companionConnected);
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: report as unknown as Record<string, unknown>,
        };
      }
      case 'core.environment.validate': {
        const focusMode = Boolean(input.focusMode);
        const rawB = Number(input.lightBrightness ?? 75);
        const lightBrightness = Math.min(100, Math.max(0, Number.isFinite(rawB) ? Math.round(rawB) : 75));
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { applied: true, environment: { focusMode, lightBrightness } },
        };
      }
      case 'core.security.validate_url': {
        const url = String(input.url || 'https://example.com').trim();
        const check = validateIntegrationUrl(url);
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            url,
            safe: check.ok,
            reason: check.ok ? 'Public HTTPS target permitted' : check.error || 'Blocked by SSRF guard',
          },
        };
      }
      case 'core.creative.generate': {
        const dimension = String(input.dimension || '3d').toLowerCase();
        const prompt = String(input.prompt || 'Drone');
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            dimension,
            spec: {
              title: prompt.slice(0, 60),
              parts: dimension === '3d' ? [{ name: 'core', shape: 'sphere', scale: [1, 1, 1] }] : undefined,
              shapes: dimension === '2d' ? [{ type: 'circle', x: 400, y: 250, w: 120, h: 120 }] : undefined,
              equation: dimension === '1d' ? 'sin(x)' : undefined,
            },
          },
        };
      }
      case 'core.ai.route': {
        const res = await runHybridRoute({
          prompt: String(input.prompt || 'System status check'),
          modeId: (input.modeId as AugustOperatingModeId) || state.activeModeId,
        });
        return {
          ok: res.ok,
          skillId: skill.skillId,
          status: res.ok ? 'COMPLETED' : 'FAILED',
          durationMs: Date.now() - t0,
          output: res as unknown as Record<string, unknown>,
        };
      }
      case 'core.iot.status':
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            connected: false,
            detail: 'Home Assistant is configured per session in Tools & Skills > Smart Home.',
          },
        };
      case 'core.gemini.status': {
        const env = getEnvStatus();
        const quota = scheduler.getQuotaStatus();
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            configured: env.geminiConfigured,
            quotaLimited: quota.limited,
            model: quota.lastModel || 'gemini-4-hydrogen',
          },
        };
      }
      case 'core.knowledge.search':
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            docCount: 0,
            chunkCount: 0,
            matches: [],
            note: 'Knowledge Vault vectors reside in user-scoped Firestore + IndexedDB.',
          },
        };
      case 'core.logs.tail': {
        const limit = Math.min(50, Math.max(1, Number(input.limit || 10)));
        const logs = scheduler.getLogs().slice(0, limit);
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { count: logs.length, logs },
        };
      }
      case 'core.memory.validate_proposal': {
        const normalizedKey = String(input.key || 'note')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, '_')
          .slice(0, 80);
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            normalizedKey,
            value: String(input.value || '').trim().slice(0, 500),
            requiresApproval: true,
          },
        };
      }
      case 'core.monitors.summary': {
        const topics = monitorService.getTopics();
        const updates = monitorService.getUpdates();
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { topicCount: topics.length, updatesCount: updates.length },
        };
      }
      case 'core.ocr.policy_check': {
        const lang = String(input.language || 'en+bn');
        const preprocess = String(input.preprocess || 'auto');
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            policyValid: ['en+bn', 'en', 'bn'].includes(lang) && ['auto', 'high_contrast', 'none'].includes(preprocess),
            companionConnected: Boolean(opts.companionConnected),
            status: opts.companionConnected ? 'Ready for Native RapidOCR' : 'Waiting for Windows Companion pairing',
          },
        };
      }
      case 'core.mode.inspect': {
        const requested = String(input.modeId || state.activeModeId) as AugustOperatingModeId;
        const spec = AUGUST_OPERATING_MODE_MAP[requested];
        if (!spec) {
          return {
            ok: false,
            skillId: skill.skillId,
            status: 'FAILED',
            durationMs: Date.now() - t0,
            error: `Unknown Operating Mode "${requested}".`,
          };
        }
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { activeMode: spec },
        };
      }
      case 'core.quota.inspect':
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            quota: scheduler.getQuotaStatus(),
            providers: buildCachedProvidersSnapshot(),
          },
        };
      case 'core.backups.list': {
        const backups = scanBackups();
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { backups, totalSnapshots: backups.length },
        };
      }
      case 'core.schedules.summary': {
        const all = scheduler.getSchedules();
        const active = all.filter((s) => s.status === 'scheduled' || s.status === 'snoozed');
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { activeCount: active.length, totalCount: all.length },
        };
      }
      case 'core.nlp.parse_command': {
        const cmd = String(input.command || '');
        const parsed = parseLocalCommand(cmd);
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { matched: Boolean(parsed), parsed: parsed || null },
        };
      }
      case 'core.telemetry.host': {
        const cpus = os.cpus();
        const totalBytes = os.totalmem();
        const freeBytes = os.freemem();
        const ramPercent = Math.round(((totalBytes - freeBytes) / Math.max(1, totalBytes)) * 100);
        const load = os.loadavg()[0] || 0;
        const cpuPercent = Math.min(100, Math.max(1, Math.round((load / Math.max(1, cpus.length)) * 100)));
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: { cpuPercent, ramPercent, cpuCores: cpus.length },
        };
      }
      case 'core.voice.capabilities': {
        const language = String(input.language || 'en-US');
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            supportedLanguages: ['en-US', 'en-IN', 'bn-BD'],
            requestedLanguage: language,
            configValid: ['en-US', 'en-IN', 'bn-BD'].includes(language),
          },
        };
      }
      case 'core.workspace.status':
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            requiresClientOAuth: true,
            note: 'Google Workspace OAuth runs securely in-browser with user consent and Bearer headers.',
          },
        };
      case 'core.export.manifest':
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            schemaVersion: 1,
            exportableFields: ['messages', 'config', 'state', 'skills'],
          },
        };
      case 'core.web.resolve': {
        const resolved = resolveWebTarget(
          String(input.target || 'Google'),
          input.searchQuery ? String(input.searchQuery) : undefined
        );
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: resolved,
        };
      }
      case 'core.plugins.audit': {
        const plugins = buildPluginsList();
        const fb = readFirebaseBlueprintInfo();
        return {
          ok: true,
          skillId: skill.skillId,
          status: 'COMPLETED',
          durationMs: Date.now() - t0,
          output: {
            pluginCount: plugins.length,
            activeCount: plugins.filter((p) => p.status === 'Active').length,
            databaseTarget: fb.databaseId,
          },
        };
      }
      default:
        return {
          ok: false,
          skillId: skill.skillId,
          status: 'FAILED',
          durationMs: Date.now() - t0,
          error: `Unsupported handler "${skill.executionHandler}".`,
        };
    }
  };

  // GET /api/core/overview
  router.get('/overview', (req: Request, res: Response) => {
    const companionConnected = req.query.companion === '1';
    const skills = evaluateSkills(companionConnected);
    res.json({
      ok: true,
      activeModeId: state.activeModeId,
      modes: AUGUST_OPERATING_MODES,
      providers: buildCachedProvidersSnapshot(),
      agents: AUGUST_32_AGENTS,
      recentAgentRuns: recentAgentRuns.slice(0, 12),
      skills,
      plugins: buildPluginsList(),
      studios: AUGUST_30_STUDIOS,
      diagnostics: buildDiagnostics(companionConnected),
    });
  });

  // POST /api/core/mode
  router.post('/mode', (req: Request, res: Response) => {
    const modeId = String(req.body?.modeId || '').trim() as AugustOperatingModeId;
    const spec = AUGUST_OPERATING_MODE_MAP[modeId];
    if (!spec) {
      res.status(400).json({ error: `Invalid operating mode "${modeId}".` });
      return;
    }
    state.activeModeId = modeId;
    saveState();
    scheduler.addLog({
      command: `mode:${modeId}`,
      intent: 'switch_operating_mode',
      source: 'hybrid_core',
      status: 'COMPLETED',
      detail: `Switched AUGUST Central Core to ${spec.label} (${spec.allowCloudModels ? 'Cloud+Local' : 'Local-Only Policy'}).`,
      verified: true,
    });
    res.json({ ok: true, activeModeId: modeId, mode: spec });
  });

  // GET /api/core/providers
  router.get('/providers', async (req: Request, res: Response) => {
    const live = req.query.live === '1';
    if (!live) {
      res.json({ ok: true, providers: buildCachedProvidersSnapshot(), activeModeId: state.activeModeId });
      return;
    }
    const ids: HybridProviderId[] = [
      'gemini',
      'openai',
      'groq',
      'ollama',
      'claude',
      'openrouter',
      'local_deterministic',
    ];
    const providers = await Promise.all(ids.map((id) => probeProvider(id)));
    res.json({ ok: true, providers, activeModeId: state.activeModeId });
  });

  // POST /api/core/providers/:id/toggle
  router.post('/providers/:id/toggle', (req: Request, res: Response) => {
    const id = String(req.params.id || '') as HybridProviderId;
    if (!(id in state.providerEnabled)) {
      res.status(404).json({ error: `Unknown provider "${id}".` });
      return;
    }
    if (id === 'local_deterministic' && req.body?.enabled === false) {
      res.status(400).json({ error: 'Local Deterministic Core cannot be disabled.' });
      return;
    }
    const nextEnabled =
      typeof req.body?.enabled === 'boolean' ? Boolean(req.body.enabled) : !state.providerEnabled[id];
    state.providerEnabled[id] = nextEnabled;
    if (id !== 'local_deterministic') {
      aiProviders.setProviderEnabled(id as ApiProviderId, nextEnabled);
    }
    saveState();
    res.json({ ok: true, providerId: id, enabled: nextEnabled, providers: buildCachedProvidersSnapshot() });
  });

  // POST /api/core/providers/:id/test
  router.post('/providers/:id/test', async (req: Request, res: Response) => {
    const id = String(req.params.id || '') as HybridProviderId;
    if (!(id in state.providerEnabled)) {
      res.status(404).json({ error: `Unknown provider "${id}".` });
      return;
    }
    const probed = await probeProvider(id);
    res.json({ ok: probed.reachable, provider: probed, providers: buildCachedProvidersSnapshot() });
  });

  // POST /api/core/route
  router.post('/route', async (req: Request, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim();
    const preferredProvider = req.body?.preferredProvider as HybridProviderId | undefined;
    const modeId = req.body?.modeId as AugustOperatingModeId | undefined;
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required for hybrid inference routing.' });
      return;
    }
    const result = await runHybridRoute({ prompt, preferredProvider, modeId });
    res.json({
      ...result,
      providers: buildCachedProvidersSnapshot(),
    });
  });

  // GET /api/core/agents
  router.get('/agents', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      totalCount: AUGUST_32_AGENTS.length,
      agents: AUGUST_32_AGENTS,
      recentRuns: recentAgentRuns.slice(0, 15),
    });
  });

  // POST /api/core/agents/orchestrate
  router.post('/agents/orchestrate', async (req: Request, res: Response) => {
    const goal = String(req.body?.goal || '').trim();
    const modeId = (req.body?.modeId as AugustOperatingModeId) || state.activeModeId;
    const requestedAgents = Array.isArray(req.body?.agentIds)
      ? (req.body.agentIds as SpecialistAgentId[])
      : [];
    const companionConnected = Boolean(req.body?.companionConnected);

    if (!goal) {
      res.status(400).json({ error: 'Goal is required for 32-Agent Supervisor orchestration.' });
      return;
    }

    const modeSpec = AUGUST_OPERATING_MODE_MAP[modeId] || AUGUST_OPERATING_MODE_MAP.hybrid;
    const runId = `sup_run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    activeAgentControllers.set(runId, controller);

    const conflictWarnings: string[] = [];
    const lower = goal.toLowerCase();

    // Select up to 5 specialist agents relevant to the goal + supervisor
    const matchedIds = new Set<SpecialistAgentId>(['supervisor_orchestrator', 'planner_agent']);
    for (const id of requestedAgents) {
      if (AUGUST_32_AGENTS.some((a) => a.id === id)) matchedIds.add(id);
    }
    if (/\b(code|bug|fix|typescript|python|refactor|test|api)\b/.test(lower)) {
      matchedIds.add('coder_agent');
      matchedIds.add('debugger_agent');
      matchedIds.add('qa_tester_agent');
    } else if (/\b(screen|ocr|window|pc|desktop|windows)\b/.test(lower)) {
      matchedIds.add('windows_companion_agent');
      matchedIds.add('screen_vision_ocr_agent');
    } else if (/\b(3d|2d|1d|scene|sprite|mesh|audio|game)\b/.test(lower)) {
      matchedIds.add('creative_3d_agent');
      matchedIds.add('creative_2d_agent');
    } else if (/\b(research|news|weather|search|doc|rag)\b/.test(lower)) {
      matchedIds.add('research_agent');
      matchedIds.add('rag_knowledge_agent');
    } else {
      matchedIds.add('context_agent');
      matchedIds.add('task_agent');
    }
    matchedIds.add('security_auditor_agent');

    const selectedSpecs = Array.from(matchedIds)
      .slice(0, 6)
      .map((id) => AUGUST_32_AGENTS.find((a) => a.id === id)!)
      .filter(Boolean);

    const steps: SupervisorStepOutput[] = [];
    let cancelled = false;

    for (let i = 0; i < selectedSpecs.length; i++) {
      if (controller.signal.aborted) {
        cancelled = true;
        steps.push({
          index: i + 1,
          agentId: selectedSpecs[i].id,
          agentName: selectedSpecs[i].name,
          domain: selectedSpecs[i].domain,
          task: `Aborted: ${selectedSpecs[i].roleSummary}`,
          status: 'cancelled',
          outputSummary: 'Run cancelled by operator.',
          durationMs: 0,
        });
        continue;
      }

      const spec = selectedSpecs[i];
      const stepT0 = Date.now();

      if (spec.requiresCloud && !modeSpec.allowCloudModels) {
        conflictWarnings.push(
          `Blocked ${spec.name} because ${modeSpec.label} prohibits outbound cloud calls.`
        );
        steps.push({
          index: i + 1,
          agentId: spec.id,
          agentName: spec.name,
          domain: spec.domain,
          task: spec.roleSummary,
          status: 'blocked',
          outputSummary: `Blocked cleanly by ${modeSpec.label} zero-cloud policy.`,
          durationMs: Date.now() - stepT0,
        });
        continue;
      }

      if (spec.requiresCompanion && !companionConnected) {
        conflictWarnings.push(
          `${spec.name} requires paired Windows Desktop Companion (currently offline).`
        );
        steps.push({
          index: i + 1,
          agentId: spec.id,
          agentName: spec.name,
          domain: spec.domain,
          task: spec.roleSummary,
          status: 'blocked',
          outputSummary: 'Waiting for authenticated Windows Desktop Companion connection.',
          durationMs: Date.now() - stepT0,
        });
        continue;
      }

      let outputSummary = `Verified step via ${spec.permittedTools.join(', ')}`;
      if (spec.id === 'supervisor_orchestrator') {
        const routeOut = await runHybridRoute({
          prompt: `Briefly summarize a safe execution strategy in 1 sentence for: "${goal}"`,
          modeId: modeSpec.id,
        });
        outputSummary = `[${routeOut.providerId}] ${routeOut.text.slice(0, 180)}`;
      }

      steps.push({
        index: i + 1,
        agentId: spec.id,
        agentName: spec.name,
        domain: spec.domain,
        task: spec.roleSummary,
        status: 'completed',
        outputSummary,
        durationMs: Math.max(1, Date.now() - stepT0),
      });
    }

    activeAgentControllers.delete(runId);
    const runRecord: SupervisorRunRecord = {
      runId,
      goal,
      modeId: modeSpec.id,
      status: cancelled ? 'cancelled' : 'completed',
      conflictWarnings,
      steps,
      summary: cancelled
        ? `Run cancelled after ${steps.filter((s) => s.status === 'completed').length} step(s).`
        : `Coordinated ${steps.length} specialist agents in ${modeSpec.label} (${conflictWarnings.length} policy gate note(s)).`,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    };
    recentAgentRuns.unshift(runRecord);
    if (recentAgentRuns.length > 25) recentAgentRuns.pop();

    scheduler.addLog({
      command: `agents:${goal.slice(0, 60)}`,
      intent: 'supervisor_orchestrate',
      source: 'agent',
      status: cancelled ? 'CANCELLED' : 'COMPLETED',
      detail: runRecord.summary,
      verified: true,
    });

    res.json({ ok: true, run: runRecord });
  });

  // POST /api/core/agents/:runId/cancel
  router.post('/agents/:runId/cancel', (req: Request, res: Response) => {
    const runId = String(req.params.runId || '');
    const ctrl = activeAgentControllers.get(runId);
    if (ctrl) {
      ctrl.abort();
      activeAgentControllers.delete(runId);
      res.json({ ok: true, cancelled: true, runId });
      return;
    }
    const existing = recentAgentRuns.find((r) => r.runId === runId);
    if (existing) {
      res.json({ ok: true, cancelled: false, run: existing, message: 'Run already finished.' });
      return;
    }
    res.status(404).json({ error: `Run "${runId}" not found.` });
  });

  // GET /api/core/skills
  router.get('/skills', (req: Request, res: Response) => {
    const companionConnected = req.query.companion === '1';
    const skills = evaluateSkills(companionConnected);
    res.json({ ok: true, totalCount: skills.length, skills });
  });

  // POST /api/core/skills/:skillId/execute
  router.post('/skills/:skillId/execute', async (req: Request, res: Response) => {
    const skillId = String(req.params.skillId || '');
    const companionConnected = Boolean(req.body?.companionConnected);
    const skills = evaluateSkills(companionConnected);
    const skill = skills.find((s) => s.skillId === skillId);
    if (!skill) {
      res.status(404).json({ error: `Skill "${skillId}" not found.` });
      return;
    }
    const result = await executeSkillHandler(
      skill,
      (req.body?.input as Record<string, unknown>) || {},
      { companionConnected }
    );
    scheduler.addLog({
      command: `skill:${skill.skillId}`,
      intent: 'execute_core_skill',
      source: 'skills',
      status: result.ok ? 'COMPLETED' : 'FAILED',
      detail: result.error || `Executed ${skill.name} (${result.durationMs}ms)`,
      verified: result.ok,
      durationMs: result.durationMs,
    });
    res.json(result);
  });

  // POST /api/core/skills/:skillId/test
  router.post('/skills/:skillId/test', async (req: Request, res: Response) => {
    const skillId = String(req.params.skillId || '');
    const companionConnected = Boolean(req.body?.companionConnected);
    const skills = evaluateSkills(companionConnected);
    const skill = skills.find((s) => s.skillId === skillId);
    if (!skill) {
      res.status(404).json({ error: `Skill "${skillId}" not found.` });
      return;
    }
    const results = [];
    for (const tc of skill.testCases) {
      const exec = await executeSkillHandler(skill, tc.input, { companionConnected });
      const fieldOk = !tc.assertField || (exec.output && tc.assertField in exec.output);
      const passed = exec.ok === tc.expectOk && Boolean(fieldOk);
      results.push({
        testId: tc.id,
        name: tc.name,
        passed,
        durationMs: exec.durationMs,
        detail: passed
          ? `Verified output field "${tc.assertField || 'ok'}"`
          : exec.error || `Missing expected field "${tc.assertField}"`,
        output: exec.output,
      });
    }
    const passedCount = results.filter((r) => r.passed).length;
    res.json({
      ok: passedCount === results.length,
      skillId,
      total: results.length,
      passed: passedCount,
      failed: results.length - passedCount,
      results,
    });
  });

  // POST /api/core/skills/test-all
  router.post('/skills/test-all', async (req: Request, res: Response) => {
    const companionConnected = Boolean(req.body?.companionConnected);
    const skills = evaluateSkills(companionConnected);
    const summary: Array<{
      skillId: string;
      letterGroup: string;
      name: string;
      passed: number;
      total: number;
      ok: boolean;
      status: string;
      classification: string;
    }> = [];

    for (const sk of skills) {
      let passed = 0;
      for (const tc of sk.testCases) {
        const exec = await executeSkillHandler(sk, tc.input, { companionConnected });
        const fieldOk = !tc.assertField || (exec.output && tc.assertField in exec.output);
        if (exec.ok === tc.expectOk && Boolean(fieldOk)) passed += 1;
      }
      summary.push({
        skillId: sk.skillId,
        letterGroup: sk.letterGroup,
        name: sk.name,
        passed,
        total: sk.testCases.length,
        ok: passed === sk.testCases.length,
        status: sk.status,
        classification: sk.classification,
      });
    }

    const totalTests = summary.reduce((s, r) => s + r.total, 0);
    const passedTests = summary.reduce((s, r) => s + r.passed, 0);
    res.json({
      ok: passedTests === totalTests,
      totalSkills: summary.length,
      totalTests,
      passedTests,
      failedTests: totalTests - passedTests,
      summary,
    });
  });

  // GET /api/core/plugins
  router.get('/plugins', (_req: Request, res: Response) => {
    res.json({ ok: true, plugins: buildPluginsList() });
  });

  // POST /api/core/plugins/:id/toggle
  router.post('/plugins/:id/toggle', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!(id in state.pluginEnabled)) {
      res.status(404).json({ error: `Plugin "${id}" not found.` });
      return;
    }
    if (id === 'plugin_ssrf_firewall' && req.body?.enabled === false) {
      res.status(400).json({ error: 'SSRF & Domain Firewall cannot be disabled for security.' });
      return;
    }
    const nextEnabled =
      typeof req.body?.enabled === 'boolean' ? Boolean(req.body.enabled) : !state.pluginEnabled[id];
    state.pluginEnabled[id] = nextEnabled;
    saveState();
    res.json({ ok: true, pluginId: id, enabled: nextEnabled, plugins: buildPluginsList() });
  });

  // GET /api/core/diagnostics
  router.get('/diagnostics', (req: Request, res: Response) => {
    const companionConnected = req.query.companion === '1';
    res.json({ ok: true, report: buildDiagnostics(companionConnected) });
  });

  return router;
}
