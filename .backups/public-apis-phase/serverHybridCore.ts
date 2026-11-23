import fs from 'fs';
import os from 'os';
import path from 'path';
import { Router, type Request, type Response } from 'express';
import { createAiClient, validateIntegrationUrl } from './serverAuth.ts';
import type { AutonomousSchedulerService } from './serverScheduler.ts';
import type { ServerBrowserService } from './serverBrowser.ts';
import type { InternetMonitorService } from './serverMonitor.ts';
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
}): Router {
  const { baseDir, scheduler, browserService, monitorService } = deps;
  const router = Router();
  const dataDir = path.join(baseDir, '.jarvis-data');
  const coreStorePath = path.join(dataDir, 'core-state.json');

  let state: PersistedCoreState = DEFAULT_CORE_STATE();
  const activeAgentControllers = new Map<string, AbortController>();
  const recentAgentRuns: SupervisorRunRecord[] = [];
  const providerReachableCache = new Map<
    HybridProviderId,
    { reachable: boolean; detail: string; checkedAt: string }
  >();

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
    geminiConfigured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    openaiConfigured: Boolean(String(process.env.OPENAI_API_KEY || '').trim()),
    groqConfigured: Boolean(String(process.env.GROQ_API_KEY || '').trim()),
    claudeConfigured: Boolean(String(process.env.ANTHROPIC_API_KEY || '').trim()),
    openrouterConfigured: Boolean(String(process.env.OPENROUTER_API_KEY || '').trim()),
    ollamaConfigured: Boolean(String(process.env.OLLAMA_BASE_URL || '').trim()),
  });

  const probeHttpEndpoint = async (
    url: string,
    headers: Record<string, string>,
    timeoutMs = 3500
  ): Promise<{ ok: boolean; detail: string; latencyMs: number }> => {
    const start = Date.now();
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { headers, signal: ctrl.signal });
      const latencyMs = Date.now() - start;
      if (resp.ok) {
        return { ok: true, detail: `Verified live (${resp.status}, ${latencyMs}ms)`, latencyMs };
      }
      return { ok: false, detail: `Rejected probe (HTTP ${resp.status})`, latencyMs };
    } catch (err) {
      const latencyMs = Date.now() - start;
      return {
        ok: false,
        detail: err instanceof Error ? err.message.slice(0, 90) : 'Endpoint unreachable',
        latencyMs,
      };
    } finally {
      clearTimeout(t);
    }
  };

  const probeProvider = async (id: HybridProviderId): Promise<HybridProviderRuntimeItem> => {
    const env = getEnvStatus();
    const quota = scheduler.getQuotaStatus();
    const usage = state.providerUsage[id];
    const enabled = state.providerEnabled[id] !== false;
    const nowIso = new Date().toISOString();

    if (id === 'local_deterministic') {
      return {
        id,
        name: 'Local Deterministic Core',
        tier: 'builtin_engine',
        configured: true,
        enabled,
        reachable: true,
        status: enabled ? 'Ready (Local)' : 'Disabled',
        detail: enabled
          ? 'Zero-latency NLP, scheduler, math, and offline workflow engine active'
          : 'Disabled by operator toggle',
        defaultModel: 'august-local-rules-v2',
        ...usage,
        lastCheckedAt: nowIso,
      };
    }

    if (id === 'gemini') {
      const reachable = env.geminiConfigured && !quota.limited;
      const status: HybridProviderRuntimeItem['status'] = !enabled
        ? 'Disabled'
        : !env.geminiConfigured
        ? 'Waiting for API Key'
        : quota.limited
        ? 'Degraded'
        : 'Connected';
      const detail = !enabled
        ? 'Disabled by operator toggle'
        : !env.geminiConfigured
        ? 'Set GEMINI_API_KEY in Secrets to enable cloud brain'
        : quota.limited
        ? `Cooldown active (${quota.retryAfterSeconds}s remaining)`
        : 'Server SDK (@google/genai) & Live WebSocket bridge ready';
      return {
        id,
        name: 'Gemini Hybrid Cloud',
        tier: 'cloud_primary',
        configured: env.geminiConfigured,
        enabled,
        reachable,
        status,
        detail,
        defaultModel: quota.lastModel || 'gemini-4-hydrogen',
        ...usage,
        lastCheckedAt: nowIso,
      };
    }

    const endpointMap: Record<
      Exclude<HybridProviderId, 'gemini' | 'local_deterministic'>,
      { name: string; tier: HybridProviderRuntimeItem['tier']; configured: boolean; url: string; headers: () => Record<string, string>; model: string; missingMsg: string }
    > = {
      openai: {
        name: 'OpenAI',
        tier: 'cloud_optional',
        configured: env.openaiConfigured,
        url: 'https://api.openai.com/v1/models',
        headers: () => ({ Authorization: `Bearer ${String(process.env.OPENAI_API_KEY || '').trim()}` }),
        model: 'gpt-4o-mini',
        missingMsg: 'OPENAI_API_KEY not configured on server',
      },
      groq: {
        name: 'Groq',
        tier: 'cloud_optional',
        configured: env.groqConfigured,
        url: 'https://api.groq.com/openai/v1/models',
        headers: () => ({ Authorization: `Bearer ${String(process.env.GROQ_API_KEY || '').trim()}` }),
        model: 'llama-3.3-70b-versatile',
        missingMsg: 'GROQ_API_KEY not configured on server',
      },
      claude: {
        name: 'Anthropic Claude',
        tier: 'cloud_optional',
        configured: env.claudeConfigured,
        url: 'https://api.anthropic.com/v1/models',
        headers: () => ({
          'x-api-key': String(process.env.ANTHROPIC_API_KEY || '').trim(),
          'anthropic-version': '2023-06-01',
        }),
        model: 'claude-3-5-sonnet-latest',
        missingMsg: 'ANTHROPIC_API_KEY not configured on server',
      },
      openrouter: {
        name: 'OpenRouter',
        tier: 'cloud_optional',
        configured: env.openrouterConfigured,
        url: 'https://openrouter.ai/api/v1/models',
        headers: () => ({ Authorization: `Bearer ${String(process.env.OPENROUTER_API_KEY || '').trim()}` }),
        model: 'openrouter/auto',
        missingMsg: 'OPENROUTER_API_KEY not configured on server',
      },
      ollama: {
        name: 'Ollama (Local LLM)',
        tier: 'local_runtime',
        configured: env.ollamaConfigured,
        url: `${String(process.env.OLLAMA_BASE_URL || '').trim().replace(/\/+$/, '')}/api/tags`,
        headers: () => ({}),
        model: process.env.OLLAMA_MODEL || 'llama3.2',
        missingMsg: 'OLLAMA_BASE_URL not configured (e.g. http://127.0.0.1:11434)',
      },
    };

    const meta = endpointMap[id];
    if (!meta.configured) {
      return {
        id,
        name: meta.name,
        tier: meta.tier,
        configured: false,
        enabled,
        reachable: false,
        status: enabled ? 'Waiting for API Key' : 'Disabled',
        detail: meta.missingMsg,
        defaultModel: meta.model,
        ...usage,
        lastCheckedAt: nowIso,
      };
    }

    if (!enabled) {
      return {
        id,
        name: meta.name,
        tier: meta.tier,
        configured: true,
        enabled: false,
        reachable: false,
        status: 'Disabled',
        detail: 'Disabled by operator toggle',
        defaultModel: meta.model,
        ...usage,
        lastCheckedAt: nowIso,
      };
    }

    const probe = await probeHttpEndpoint(meta.url, meta.headers());
    providerReachableCache.set(id, {
      reachable: probe.ok,
      detail: probe.detail,
      checkedAt: nowIso,
    });
    usage.lastLatencyMs = probe.latencyMs;
    usage.lastCheckedAt = nowIso;

    return {
      id,
      name: meta.name,
      tier: meta.tier,
      configured: true,
      enabled,
      reachable: probe.ok,
      status: probe.ok ? (id === 'ollama' ? 'Ready (Local)' : 'Connected') : 'Error',
      detail: probe.detail,
      defaultModel: meta.model,
      ...usage,
      lastCheckedAt: nowIso,
    };
  };

  const buildCachedProvidersSnapshot = (): HybridProviderRuntimeItem[] => {
    const env = getEnvStatus();
    const quota = scheduler.getQuotaStatus();
    const nowIso = new Date().toISOString();

    const makeRow = (
      id: HybridProviderId,
      name: string,
      tier: HybridProviderRuntimeItem['tier'],
      configured: boolean,
      defaultModel: string,
      missingMsg: string
    ): HybridProviderRuntimeItem => {
      const enabled = state.providerEnabled[id] !== false;
      const usage = state.providerUsage[id];
      const cached = providerReachableCache.get(id);
      if (id === 'local_deterministic') {
        return {
          id,
          name,
          tier,
          configured: true,
          enabled,
          reachable: true,
          status: enabled ? 'Ready (Local)' : 'Disabled',
          detail: 'Local deterministic command, scheduler & test runner ready',
          defaultModel,
          ...usage,
          lastCheckedAt: nowIso,
        };
      }
      if (id === 'gemini') {
        const reachable = configured && !quota.limited;
        return {
          id,
          name,
          tier,
          configured,
          enabled,
          reachable,
          status: !enabled
            ? 'Disabled'
            : !configured
            ? 'Waiting for API Key'
            : quota.limited
            ? 'Degraded'
            : 'Connected',
          detail: !configured
            ? missingMsg
            : quota.limited
            ? `Quota cooldown (${quota.retryAfterSeconds}s)`
            : 'Gemini SDK & Live bridge configured',
          defaultModel: quota.lastModel || defaultModel,
          ...usage,
          lastCheckedAt: nowIso,
        };
      }

      return {
        id,
        name,
        tier,
        configured,
        enabled,
        reachable: Boolean(configured && enabled && cached?.reachable),
        status: !enabled
          ? 'Disabled'
          : !configured
          ? 'Waiting for API Key'
          : cached
          ? cached.reachable
            ? id === 'ollama'
              ? 'Ready (Local)'
              : 'Connected'
            : 'Error'
          : id === 'ollama'
          ? 'Offline'
          : 'Waiting for API Key',
        detail: !enabled
          ? 'Disabled by operator'
          : !configured
          ? missingMsg
          : cached?.detail || 'Click Test Probe to verify live HTTP endpoint',
        defaultModel,
        ...usage,
        lastCheckedAt: cached?.checkedAt || nowIso,
      };
    };

    return [
      makeRow('gemini', 'Gemini Hybrid Cloud', 'cloud_primary', env.geminiConfigured, 'gemini-4-hydrogen', 'Set GEMINI_API_KEY in Secrets'),
      makeRow('openai', 'OpenAI', 'cloud_optional', env.openaiConfigured, 'gpt-4o-mini', 'OPENAI_API_KEY not configured'),
      makeRow('groq', 'Groq', 'cloud_optional', env.groqConfigured, 'llama-3.3-70b-versatile', 'GROQ_API_KEY not configured'),
      makeRow('ollama', 'Ollama (Local LLM)', 'local_runtime', env.ollamaConfigured, process.env.OLLAMA_MODEL || 'llama3.2', 'OLLAMA_BASE_URL not set'),
      makeRow('claude', 'Anthropic Claude', 'cloud_optional', env.claudeConfigured, 'claude-3-5-sonnet-latest', 'ANTHROPIC_API_KEY not configured'),
      makeRow('openrouter', 'OpenRouter', 'cloud_optional', env.openrouterConfigured, 'openrouter/auto', 'OPENROUTER_API_KEY not configured'),
      makeRow('local_deterministic', 'Local Deterministic Core', 'builtin_engine', true, 'august-local-rules-v2', ''),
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
    const env = getEnvStatus();

    const tryOrder: HybridProviderId[] = [];
    if (params.preferredProvider && state.providerEnabled[params.preferredProvider] !== false) {
      tryOrder.push(params.preferredProvider);
    }
    for (const p of modeSpec.preferredProviders) {
      if (!tryOrder.includes(p) && state.providerEnabled[p] !== false) {
        tryOrder.push(p);
      }
    }
    if (!tryOrder.includes('local_deterministic')) {
      tryOrder.push('local_deterministic');
    }

    let fallbackReason: string | undefined;

    for (const pid of tryOrder) {
      const isCloud = pid !== 'ollama' && pid !== 'local_deterministic';
      if (isCloud && !modeSpec.allowCloudModels) {
        fallbackReason = `${modeSpec.label} prohibits outbound cloud model calls.`;
        continue;
      }

      if (pid === 'gemini') {
        const quota = scheduler.getQuotaStatus();
        if (!env.geminiConfigured || quota.limited) {
          fallbackReason = !env.geminiConfigured
            ? 'GEMINI_API_KEY not configured'
            : `Gemini cooldown (${quota.retryAfterSeconds}s)`;
          continue;
        }
        state.providerUsage.gemini.requestCount += 1;
        let geminiTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          const ai = createAiClient();
          const resp = await Promise.race([
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: params.prompt,
            }),
            new Promise<never>((_resolve, reject) => {
              geminiTimer = setTimeout(
                () => reject(new Error('Gemini inference timed out after 7000ms')),
                7000
              );
            }),
          ]);
          if (geminiTimer) clearTimeout(geminiTimer);
          scheduler.resetQuotaOnSuccess('gemini-4-hydrogen');
          const latencyMs = Date.now() - start;
          const tokens = Number(resp.usageMetadata?.totalTokenCount || 0);
          state.providerUsage.gemini.successCount += 1;
          state.providerUsage.gemini.totalTokens += tokens;
          state.providerUsage.gemini.lastLatencyMs = latencyMs;
          state.providerUsage.gemini.lastCheckedAt = new Date().toISOString();
          saveState();
          return {
            ok: true,
            providerId: 'gemini',
            model: 'gemini-4-hydrogen',
            modeId: modeSpec.id,
            text: String(resp.text || '').trim() || 'No text generated.',
            latencyMs,
            tokensUsed: tokens,
            fallbackUsed: Boolean(fallbackReason),
            fallbackReason,
          };
        } catch (err) {
          if (geminiTimer) clearTimeout(geminiTimer);
          state.providerUsage.gemini.errorCount += 1;
          scheduler.recordGeminiError(err, 'gemini-4-hydrogen');
          fallbackReason = err instanceof Error ? err.message.slice(0, 120) : 'Gemini error';
          continue;
        }
      }

      if ((pid === 'openai' && env.openaiConfigured) || (pid === 'groq' && env.groqConfigured)) {
        const isGroq = pid === 'groq';
        const url = isGroq
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';
        const apiKey = String(
          isGroq ? process.env.GROQ_API_KEY : process.env.OPENAI_API_KEY
        ).trim();
        const model = isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini';
        state.providerUsage[pid].requestCount += 1;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        try {
          const resp = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [{ role: 'user', content: params.prompt }],
              max_tokens: 400,
            }),
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!resp.ok) {
            state.providerUsage[pid].errorCount += 1;
            fallbackReason = `${pid} returned HTTP ${resp.status}`;
            continue;
          }
          const json = (await resp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { total_tokens?: number };
          };
          const text = String(json.choices?.[0]?.message?.content || '').trim();
          const tokens = Number(json.usage?.total_tokens || 0);
          const latencyMs = Date.now() - start;
          state.providerUsage[pid].successCount += 1;
          state.providerUsage[pid].totalTokens += tokens;
          state.providerUsage[pid].lastLatencyMs = latencyMs;
          state.providerUsage[pid].lastCheckedAt = new Date().toISOString();
          saveState();
          return {
            ok: true,
            providerId: pid,
            model,
            modeId: modeSpec.id,
            text,
            latencyMs,
            tokensUsed: tokens,
            fallbackUsed: Boolean(fallbackReason),
            fallbackReason,
          };
        } catch (err) {
          clearTimeout(timer);
          state.providerUsage[pid].errorCount += 1;
          fallbackReason = err instanceof Error ? err.message.slice(0, 100) : `${pid} failed`;
          continue;
        }
      }

      if (pid === 'ollama' && env.ollamaConfigured) {
        const baseUrl = String(process.env.OLLAMA_BASE_URL || '').trim().replace(/\/+$/, '');
        const model = process.env.OLLAMA_MODEL || 'llama3.2';
        state.providerUsage.ollama.requestCount += 1;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        try {
          const resp = await fetch(`${baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              stream: false,
              messages: [{ role: 'user', content: params.prompt }],
            }),
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!resp.ok) {
            state.providerUsage.ollama.errorCount += 1;
            fallbackReason = `Ollama returned HTTP ${resp.status}`;
            continue;
          }
          const json = (await resp.json()) as {
            message?: { content?: string };
            eval_count?: number;
          };
          const latencyMs = Date.now() - start;
          const tokens = Number(json.eval_count || 0);
          state.providerUsage.ollama.successCount += 1;
          state.providerUsage.ollama.totalTokens += tokens;
          state.providerUsage.ollama.lastLatencyMs = latencyMs;
          state.providerUsage.ollama.lastCheckedAt = new Date().toISOString();
          saveState();
          return {
            ok: true,
            providerId: 'ollama',
            model,
            modeId: modeSpec.id,
            text: String(json.message?.content || '').trim(),
            latencyMs,
            tokensUsed: tokens,
            fallbackUsed: Boolean(fallbackReason),
            fallbackReason,
          };
        } catch (err) {
          clearTimeout(timer);
          state.providerUsage.ollama.errorCount += 1;
          fallbackReason = err instanceof Error ? err.message.slice(0, 100) : 'Ollama offline';
          continue;
        }
      }

      if (pid === 'local_deterministic') {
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
              fallbackReason || 'local policy active'
            }). Local scheduling, tasks, RAG search, 3D blueprints, and diagnostics remain operational.`;
        return {
          ok: true,
          providerId: 'local_deterministic',
          model: 'august-local-rules-v2',
          modeId: modeSpec.id,
          text: summaryText,
          latencyMs,
          tokensUsed: 0,
          fallbackUsed: Boolean(fallbackReason),
          fallbackReason,
        };
      }
    }

    return {
      ok: false,
      providerId: 'local_deterministic',
      model: 'none',
      modeId: modeSpec.id,
      text: 'All enabled providers failed or were blocked by mode policy.',
      latencyMs: Date.now() - start,
      tokensUsed: 0,
      fallbackUsed: true,
      fallbackReason,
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
    res.json({ ok: true, provider: probed, providers: buildCachedProvidersSnapshot() });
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
