import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { GoogleGenAI } from '@google/genai';
import type { AutonomousSchedulerService } from './serverScheduler.ts';
import type {
  AiRoutingConfig,
  AiRoutingStrategy,
  DevIntegrationProbeResult,
  LlmProviderId,
  LlmProviderStatusItem,
} from './src/types/assistant.ts';

const execFileAsync = promisify(execFile);

export type ApiProviderId = 'gemini' | 'openai' | 'groq' | 'claude' | 'openrouter' | 'ollama';
export type DevProviderId = 'claude_code' | 'cursor' | 'copilot';

interface StoredApiSecretEntry {
  iv: string;
  authTag: string;
  ciphertext: string;
  hint: string;
  updatedAt: string;
}

interface EncryptedProviderVaultDisk {
  version: 1;
  entries: Partial<Record<Exclude<ApiProviderId, 'gemini'>, StoredApiSecretEntry>>;
}

interface ProviderRuntimeUsage {
  requestCount: number;
  successCount: number;
  errorCount: number;
  totalTokens: number;
  lastLatencyMs?: number;
  lastCheckedAt?: string;
}

interface PersistedIntegrationsState {
  enabled: Record<ApiProviderId, boolean>;
  explicitlyDisconnected: Record<Exclude<ApiProviderId, 'gemini'>, boolean>;
  selectedModel: Record<ApiProviderId, string>;
  ollamaBaseUrl?: string;
  routingConfig: AiRoutingConfig;
  usage: Record<ApiProviderId, ProviderRuntimeUsage>;
}

interface ProviderProbeSnapshot {
  status: LlmProviderStatusItem['status'];
  reachable: boolean;
  detail: string;
  availableModels: string[];
  latencyMs?: number;
  lastError?: string;
  checkedAt: string;
}

export interface CompanionIntegrationsSyncPayload {
  companionConnected: boolean;
  deviceId?: string;
  devTools?: Partial<Record<DevProviderId, Partial<DevIntegrationProbeResult>>>;
  ollama?: {
    ok: boolean;
    baseUrl?: string;
    models?: string[];
    detail?: string;
  };
  syncedAt?: string;
}

const DEFAULT_MODELS: Record<ApiProviderId, string> = {
  gemini: 'gemini-4-hydrogen',
  openai: 'gpt-4o-mini',
  groq: 'llama-3.3-70b-versatile',
  claude: 'claude-3-7-sonnet-20250219',
  openrouter: 'openrouter/auto',
  ollama: process.env.OLLAMA_MODEL || 'llama3.2',
};

const CURATED_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-3.1-flash-lite',
  'gemini-4-carbon',
  'gemini-4-argon',
];

const CURATED_FALLBACK_MODELS: Record<Exclude<ApiProviderId, 'gemini'>, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o3-mini'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b', 'mixtral-8x7b-32768'],
  claude: ['claude-3-7-sonnet-20250219', 'claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
  openrouter: [
    'openrouter/auto',
    'anthropic/claude-3.7-sonnet',
    'openai/gpt-4o-mini',
    'google/gemini-2.5-flash',
    'meta-llama/llama-3.3-70b-instruct',
  ],
  ollama: ['llama3.2', 'qwen2.5-coder', 'mistral', 'deepseek-r1:8b'],
};

const ROLE_LABELS: Record<LlmProviderId, string> = {
  gemini: 'Primary',
  openai: 'Secondary',
  groq: 'Fast Responses',
  claude: 'Advanced Reasoning',
  openrouter: 'Model Gateway',
  ollama: 'Local AI',
  claude_code: 'Dev CLI',
  cursor: 'IDE Bridge',
  copilot: 'Copilot Bridge',
};

const PROVIDER_DISPLAY_NAMES: Record<LlmProviderId, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  groq: 'Groq',
  claude: 'Claude',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  claude_code: 'Claude Code',
  cursor: 'Cursor',
  copilot: 'Copilot',
};

const DEPRECATED_GEMINI_REGEX = /gemini-(1\.0|1\.5|2\.0)|bison|gecko/i;

function DEFAULT_PERSISTED_STATE(): PersistedIntegrationsState {
  return {
    enabled: {
      gemini: true,
      openai: true,
      groq: true,
      claude: true,
      openrouter: true,
      ollama: true,
    },
    explicitlyDisconnected: {
      openai: false,
      groq: false,
      claude: false,
      openrouter: false,
      ollama: false,
    },
    selectedModel: { ...DEFAULT_MODELS },
    ollamaBaseUrl: String(process.env.OLLAMA_BASE_URL || '').trim() || undefined,
    routingConfig: {
      strategy: 'role_auto',
      manualProvider: undefined,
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
    },
    usage: {
      gemini: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
      openai: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
      groq: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
      claude: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
      openrouter: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
      ollama: { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0 },
    },
  };
}

function maskSecretHint(secret: string): string {
  const s = secret.trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `••••${s.slice(-4)}`;
}

function validateOllamaUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false, error: 'Ollama base URL is required (e.g. http://localhost:11434).' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid Ollama URL syntax.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Ollama URL must use http:// or https://.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    return { ok: false, error: 'Blocked metadata endpoint address.' };
  }
  return { ok: true, url: `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '') };
}

export class AiIntegrationsService {
  private readonly dataDir: string;
  private readonly vaultPath: string;
  private readonly statePath: string;
  private readonly masterKeyPath: string;
  private cachedKey: Buffer | null = null;
  private vaultDisk: EncryptedProviderVaultDisk = { version: 1, entries: {} };
  private state: PersistedIntegrationsState = DEFAULT_PERSISTED_STATE();
  private probeCache = new Map<ApiProviderId, ProviderProbeSnapshot>();
  private devProbeCache = new Map<DevProviderId, DevIntegrationProbeResult>();
  private companionSync: CompanionIntegrationsSyncPayload = { companionConnected: false };

  constructor(
    private readonly baseDir: string,
    private readonly scheduler: AutonomousSchedulerService
  ) {
    this.dataDir = path.join(baseDir, '.jarvis-data');
    this.vaultPath = path.join(this.dataDir, 'ai-providers-vault.enc.json');
    this.statePath = path.join(this.dataDir, 'ai-providers-state.json');
    this.masterKeyPath = path.join(this.dataDir, '.vault-master.key');
    this.loadVault();
    this.loadState();
  }

  private getMasterKey(): Buffer {
    if (this.cachedKey) return this.cachedKey;
    const envSecret = String(process.env.AUGUST_VAULT_SECRET || '').trim();
    if (envSecret) {
      this.cachedKey = crypto.createHash('sha256').update(envSecret).digest();
      return this.cachedKey;
    }
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (fs.existsSync(this.masterKeyPath)) {
      const hex = fs.readFileSync(this.masterKeyPath, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        this.cachedKey = Buffer.from(hex, 'hex');
        return this.cachedKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(this.masterKeyPath, generated.toString('hex'), {
      encoding: 'utf8',
      mode: 0o600,
    });
    this.cachedKey = generated;
    return generated;
  }

  private loadVault(): void {
    try {
      if (!fs.existsSync(this.vaultPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8')) as Partial<EncryptedProviderVaultDisk>;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        this.vaultDisk = { version: 1, entries: parsed.entries };
      }
    } catch {
      this.vaultDisk = { version: 1, entries: {} };
    }
  }

  private saveVault(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.vaultDisk, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmp, this.vaultPath);
  }

  private loadState(): void {
    const def = DEFAULT_PERSISTED_STATE();
    try {
      if (!fs.existsSync(this.statePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as Partial<PersistedIntegrationsState>;
      this.state = {
        enabled: { ...def.enabled, ...(parsed.enabled || {}) },
        explicitlyDisconnected: {
          ...def.explicitlyDisconnected,
          ...(parsed.explicitlyDisconnected || {}),
        },
        selectedModel: { ...def.selectedModel, ...(parsed.selectedModel || {}) },
        ollamaBaseUrl:
          typeof parsed.ollamaBaseUrl === 'string' && parsed.ollamaBaseUrl.trim()
            ? parsed.ollamaBaseUrl.trim()
            : def.ollamaBaseUrl,
        routingConfig: {
          ...def.routingConfig,
          ...(parsed.routingConfig || {}),
          roleAssignments: {
            ...def.routingConfig.roleAssignments,
            ...(parsed.routingConfig?.roleAssignments || {}),
          },
          failoverOrder: Array.isArray(parsed.routingConfig?.failoverOrder) && parsed.routingConfig!.failoverOrder.length > 0
            ? parsed.routingConfig!.failoverOrder
            : def.routingConfig.failoverOrder,
        },
        usage: { ...def.usage, ...(parsed.usage || {}) },
      };
    } catch {
      this.state = def;
    }
  }

  private saveState(): void {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = `${this.statePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.statePath);
    } catch {
      // non-fatal
    }
  }

  private setVaultSecret(id: Exclude<ApiProviderId, 'gemini'>, rawSecret: string): void {
    const secret = rawSecret.trim();
    const key = this.getMasterKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    this.vaultDisk.entries[id] = {
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      ciphertext: enc.toString('base64'),
      hint: maskSecretHint(secret),
      updatedAt: new Date().toISOString(),
    };
    this.saveVault();
  }

  private getVaultSecret(id: Exclude<ApiProviderId, 'gemini'>): string {
    const entry = this.vaultDisk.entries[id];
    if (!entry) return '';
    try {
      const key = this.getMasterKey();
      const iv = Buffer.from(entry.iv, 'base64');
      const authTag = Buffer.from(entry.authTag, 'base64');
      const ciphertext = Buffer.from(entry.ciphertext, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      const dec = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return dec.toString('utf8').trim();
    } catch {
      return '';
    }
  }

  private deleteVaultSecret(id: Exclude<ApiProviderId, 'gemini'>): void {
    if (this.vaultDisk.entries[id]) {
      delete this.vaultDisk.entries[id];
      this.saveVault();
    }
  }

  public getResolvedCredential(id: ApiProviderId): {
    configured: boolean;
    secret: string;
    baseUrl?: string;
    source: 'env' | 'vault' | 'companion' | 'none';
    hint?: string;
    envAvailable: boolean;
  } {
    if (id === 'gemini') {
      const envKey = String(process.env.GEMINI_API_KEY || '').trim();
      return {
        configured: Boolean(envKey),
        secret: envKey,
        source: envKey ? 'env' : 'none',
        hint: envKey ? maskSecretHint(envKey) : undefined,
        envAvailable: Boolean(envKey),
      };
    }

    if (id === 'ollama') {
      const envUrl = String(process.env.OLLAMA_BASE_URL || '').trim();
      if (this.state.explicitlyDisconnected.ollama) {
        return {
          configured: false,
          secret: '',
          baseUrl: undefined,
          source: 'none',
          envAvailable: Boolean(envUrl),
        };
      }
      const vaultUrl = this.state.ollamaBaseUrl || '';
      const activeUrl = vaultUrl || envUrl;
      if (activeUrl) {
        return {
          configured: true,
          secret: '',
          baseUrl: activeUrl.replace(/\/+$/, ''),
          source: vaultUrl && vaultUrl !== envUrl ? 'vault' : 'env',
          hint: activeUrl.replace(/\/+$/, ''),
          envAvailable: Boolean(envUrl),
        };
      }
      if (this.companionSync.companionConnected && this.companionSync.ollama?.baseUrl) {
        return {
          configured: true,
          secret: '',
          baseUrl: this.companionSync.ollama.baseUrl,
          source: 'companion',
          hint: this.companionSync.ollama.baseUrl,
          envAvailable: Boolean(envUrl),
        };
      }
      return {
        configured: false,
        secret: '',
        baseUrl: undefined,
        source: 'none',
        envAvailable: Boolean(envUrl),
      };
    }

    const envMap: Record<Exclude<ApiProviderId, 'gemini' | 'ollama'>, string> = {
      openai: String(process.env.OPENAI_API_KEY || '').trim(),
      groq: String(process.env.GROQ_API_KEY || '').trim(),
      claude: String(process.env.ANTHROPIC_API_KEY || '').trim(),
      openrouter: String(process.env.OPENROUTER_API_KEY || '').trim(),
    };
    const envVal = envMap[id];
    if (this.state.explicitlyDisconnected[id]) {
      return {
        configured: false,
        secret: '',
        source: 'none',
        envAvailable: Boolean(envVal),
      };
    }
    const vaultVal = this.getVaultSecret(id);
    if (vaultVal) {
      return {
        configured: true,
        secret: vaultVal,
        source: 'vault',
        hint: this.vaultDisk.entries[id]?.hint || maskSecretHint(vaultVal),
        envAvailable: Boolean(envVal),
      };
    }
    if (envVal) {
      return {
        configured: true,
        secret: envVal,
        source: 'env',
        hint: maskSecretHint(envVal),
        envAvailable: true,
      };
    }
    return {
      configured: false,
      secret: '',
      source: 'none',
      envAvailable: false,
    };
  }

  public getRoutingConfig(): AiRoutingConfig {
    return { ...this.state.routingConfig };
  }

  public updateRoutingConfig(patch: Partial<AiRoutingConfig>): AiRoutingConfig {
    const validStrategies = new Set<AiRoutingStrategy>(['role_auto', 'primary_first', 'manual']);
    const validProviders = new Set<ApiProviderId>([
      'gemini',
      'openai',
      'groq',
      'claude',
      'openrouter',
      'ollama',
    ]);
    if (patch.strategy && validStrategies.has(patch.strategy)) {
      this.state.routingConfig.strategy = patch.strategy;
    }
    if (patch.manualProvider === undefined && patch.strategy && patch.strategy !== 'manual') {
      this.state.routingConfig.manualProvider = undefined;
    } else if (patch.manualProvider && validProviders.has(patch.manualProvider)) {
      this.state.routingConfig.manualProvider = patch.manualProvider;
    }
    if (typeof patch.autoFailover === 'boolean') {
      this.state.routingConfig.autoFailover = patch.autoFailover;
    }
    if (typeof patch.autoModelSwitch === 'boolean') {
      this.state.routingConfig.autoModelSwitch = patch.autoModelSwitch;
    }
    if (Array.isArray(patch.failoverOrder) && patch.failoverOrder.length > 0) {
      const cleaned = patch.failoverOrder.filter((id): id is ApiProviderId =>
        validProviders.has(id as ApiProviderId)
      );
      if (cleaned.length > 0) {
        this.state.routingConfig.failoverOrder = cleaned;
      }
    }
    this.saveState();
    return this.getRoutingConfig();
  }

  public setProviderEnabled(id: ApiProviderId, enabled: boolean): void {
    this.state.enabled[id] = enabled;
    this.saveState();
  }

  public setSelectedModel(id: ApiProviderId, model: string): string {
    const clean = model.trim().slice(0, 120);
    if (!clean) return this.state.selectedModel[id] || DEFAULT_MODELS[id];
    this.state.selectedModel[id] = clean;
    this.saveState();
    return clean;
  }

  public async connectProvider(
    id: ApiProviderId,
    input: { apiKey?: string; baseUrl?: string; model?: string; useEnv?: boolean }
  ): Promise<{ ok: boolean; status: LlmProviderStatusItem; error?: string }> {
    if (id === 'gemini') {
      this.state.enabled.gemini = true;
      if (input.model?.trim()) {
        this.setSelectedModel('gemini', input.model.trim());
      }
      this.saveState();
      const probed = await this.probeApiProvider('gemini');
      return {
        ok: probed.status === 'Connected',
        status: this.buildApiStatusItem('gemini', probed),
        error: probed.lastError,
      };
    }

    if (id === 'ollama') {
      const rawUrl = String(input.baseUrl || process.env.OLLAMA_BASE_URL || 'http://localhost:11434').trim();
      const validated = validateOllamaUrl(rawUrl);
      if (!validated.ok) {
        return {
          ok: false,
          status: this.buildApiStatusItem('ollama'),
          error: validated.error,
        };
      }
      this.state.explicitlyDisconnected.ollama = false;
      this.state.enabled.ollama = true;
      this.state.ollamaBaseUrl = validated.url;
      if (input.model?.trim()) {
        this.setSelectedModel('ollama', input.model.trim());
      }
      this.saveState();
      const probed = await this.probeApiProvider('ollama');
      return {
        ok: probed.status === 'Connected',
        status: this.buildApiStatusItem('ollama', probed),
        error: probed.lastError,
      };
    }

    // OpenAI / Groq / Claude / OpenRouter
    const incomingKey = String(input.apiKey || '').trim();
    if (incomingKey) {
      if (incomingKey.length < 8) {
        return {
          ok: false,
          status: this.buildApiStatusItem(id),
          error: 'API key looks too short. Provide a valid provider secret.',
        };
      }
      this.setVaultSecret(id, incomingKey);
      this.state.explicitlyDisconnected[id] = false;
    } else if (input.useEnv) {
      this.deleteVaultSecret(id);
      this.state.explicitlyDisconnected[id] = false;
    } else {
      const existing = this.getResolvedCredential(id);
      if (!existing.configured) {
        return {
          ok: false,
          status: this.buildApiStatusItem(id),
          error: `Provide a valid ${PROVIDER_DISPLAY_NAMES[id]} API key to connect.`,
        };
      }
    }

    this.state.enabled[id] = true;
    if (input.model?.trim()) {
      this.setSelectedModel(id, input.model.trim());
    }
    this.saveState();
    const probed = await this.probeApiProvider(id);
    return {
      ok: probed.status === 'Connected',
      status: this.buildApiStatusItem(id, probed),
      error: probed.lastError,
    };
  }

  public disconnectProvider(id: ApiProviderId): LlmProviderStatusItem {
    if (id === 'gemini') {
      this.state.enabled.gemini = false;
      this.probeCache.delete('gemini');
      this.saveState();
      return this.buildApiStatusItem('gemini');
    }

    this.state.explicitlyDisconnected[id] = true;
    this.state.enabled[id] = false;
    if (id === 'ollama') {
      this.state.ollamaBaseUrl = undefined;
    } else {
      this.deleteVaultSecret(id);
    }
    this.probeCache.delete(id);
    this.saveState();
    return this.buildApiStatusItem(id);
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs = 5000
  ): Promise<{ ok: boolean; status: number; json?: unknown; text?: string; error?: string; latencyMs: number }> {
    const start = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...init, signal: ctrl.signal });
      const latencyMs = Date.now() - start;
      const rawText = await resp.text();
      let parsed: unknown;
      try {
        parsed = rawText ? JSON.parse(rawText) : undefined;
      } catch {
        parsed = undefined;
      }
      return {
        ok: resp.ok,
        status: resp.status,
        json: parsed,
        text: rawText.slice(0, 320),
        latencyMs,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message.slice(0, 120) : 'Network request failed',
        latencyMs: Date.now() - start,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async probeApiProvider(id: ApiProviderId): Promise<ProviderProbeSnapshot> {
    const nowIso = new Date().toISOString();
    const cred = this.getResolvedCredential(id);
    const enabled = this.state.enabled[id] !== false;

    if (!cred.configured) {
      const snap: ProviderProbeSnapshot = {
        status: 'Not Linked',
        reachable: false,
        detail:
          id === 'gemini'
            ? 'Set GEMINI_API_KEY in Settings > Secrets'
            : id === 'ollama'
            ? 'Ollama base URL unset — click Connect to configure local endpoint'
            : `${PROVIDER_DISPLAY_NAMES[id]} disconnected — click Connect to link API key`,
        availableModels: [],
        checkedAt: nowIso,
      };
      this.probeCache.set(id, snap);
      return snap;
    }

    if (!enabled) {
      const snap: ProviderProbeSnapshot = {
        status: 'Not Linked',
        reachable: false,
        detail: 'Disconnected / disabled by operator',
        availableModels: [],
        checkedAt: nowIso,
      };
      this.probeCache.set(id, snap);
      return snap;
    }

    if (id === 'gemini') {
      const quota = this.scheduler.getQuotaStatus();
      if (quota.limited) {
        const snap: ProviderProbeSnapshot = {
          status: 'Degraded',
          reachable: false,
          detail: `Gemini quota cooldown (${quota.retryAfterSeconds}s remaining)`,
          availableModels: CURATED_GEMINI_MODELS,
          lastError: quota.lastError,
          checkedAt: nowIso,
        };
        this.probeCache.set('gemini', snap);
        return snap;
      }

      const start = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const ai = new GoogleGenAI({
          apiKey: cred.secret,
          apiVersion: 'v1beta',
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const pager = await Promise.race([
          ai.models.list({ config: { pageSize: 20 } }),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Gemini model probe timed out')), 4500);
          }),
        ]);
        if (timer) clearTimeout(timer);
        const latencyMs = Date.now() - start;
        const discovered: string[] = [];
        for (const m of pager.page || []) {
          const rawName = String(m.name || '').replace(/^models\//, '').trim();
          if (!rawName || DEPRECATED_GEMINI_REGEX.test(rawName)) continue;
          if (/gemini|gemma/i.test(rawName) && !/embedding|imagen|veo|lyria|aqa/i.test(rawName)) {
            discovered.push(rawName);
          }
        }
        const mergedModels = Array.from(new Set([...CURATED_GEMINI_MODELS, ...discovered])).slice(0, 18);
        this.state.usage.gemini.lastLatencyMs = latencyMs;
        this.state.usage.gemini.lastCheckedAt = nowIso;
        this.saveState();
        const snap: ProviderProbeSnapshot = {
          status: 'Connected',
          reachable: true,
          detail: `Verified via @google/genai (${latencyMs}ms · ${mergedModels.length} models)`,
          availableModels: mergedModels,
          latencyMs,
          checkedAt: nowIso,
        };
        this.probeCache.set('gemini', snap);
        return snap;
      } catch (err) {
        if (timer) clearTimeout(timer);
        const msg = err instanceof Error ? err.message.slice(0, 140) : 'Gemini verification failed';
        const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
        const snap: ProviderProbeSnapshot = {
          status: isQuota ? 'Degraded' : 'Error',
          reachable: false,
          detail: msg,
          availableModels: CURATED_GEMINI_MODELS,
          lastError: msg,
          latencyMs: Date.now() - start,
          checkedAt: nowIso,
        };
        this.probeCache.set('gemini', snap);
        return snap;
      }
    }

    if (id === 'openai') {
      const r = await this.fetchWithTimeout('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${cred.secret}` },
      });
      if (!r.ok) {
        const msg = r.error || `OpenAI rejected credentials (HTTP ${r.status})`;
        const snap: ProviderProbeSnapshot = {
          status: 'Error',
          reachable: false,
          detail: msg,
          availableModels: [],
          latencyMs: r.latencyMs,
          lastError: msg,
          checkedAt: nowIso,
        };
        this.probeCache.set('openai', snap);
        return snap;
      }
      const dataList = Array.isArray((r.json as { data?: unknown[] })?.data)
        ? ((r.json as { data: Array<{ id?: string }> }).data || [])
        : [];
      const chatModels = dataList
        .map((m) => String(m.id || '').trim())
        .filter((m) => /^(gpt-4|gpt-5|o1|o3|o4|chatgpt)/i.test(m) && !/audio|realtime|transcribe|tts|image|search/i.test(m));
      const merged = Array.from(
        new Set([...CURATED_FALLBACK_MODELS.openai.filter((m) => chatModels.includes(m) || chatModels.length === 0), ...chatModels])
      ).slice(0, 20);
      this.state.usage.openai.lastLatencyMs = r.latencyMs;
      this.state.usage.openai.lastCheckedAt = nowIso;
      this.saveState();
      const snap: ProviderProbeSnapshot = {
        status: 'Connected',
        reachable: true,
        detail: `API key verified (${r.latencyMs}ms · ${merged.length} models)`,
        availableModels: merged.length > 0 ? merged : CURATED_FALLBACK_MODELS.openai,
        latencyMs: r.latencyMs,
        checkedAt: nowIso,
      };
      this.probeCache.set('openai', snap);
      return snap;
    }

    if (id === 'groq') {
      const r = await this.fetchWithTimeout('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${cred.secret}` },
      });
      if (!r.ok) {
        const msg = r.error || `Groq rejected credentials (HTTP ${r.status})`;
        const snap: ProviderProbeSnapshot = {
          status: 'Error',
          reachable: false,
          detail: msg,
          availableModels: [],
          latencyMs: r.latencyMs,
          lastError: msg,
          checkedAt: nowIso,
        };
        this.probeCache.set('groq', snap);
        return snap;
      }
      const dataList = Array.isArray((r.json as { data?: unknown[] })?.data)
        ? ((r.json as { data: Array<{ id?: string }> }).data || [])
        : [];
      const models = dataList
        .map((m) => String(m.id || '').trim())
        .filter((m) => Boolean(m) && !/whisper|guard|tts/i.test(m));
      const ordered = Array.from(
        new Set([...CURATED_FALLBACK_MODELS.groq.filter((m) => models.includes(m)), ...models])
      ).slice(0, 20);
      this.state.usage.groq.lastLatencyMs = r.latencyMs;
      this.state.usage.groq.lastCheckedAt = nowIso;
      this.saveState();
      const snap: ProviderProbeSnapshot = {
        status: 'Connected',
        reachable: true,
        detail: `Fast inference verified (${r.latencyMs}ms · ${ordered.length} models)`,
        availableModels: ordered.length > 0 ? ordered : CURATED_FALLBACK_MODELS.groq,
        latencyMs: r.latencyMs,
        checkedAt: nowIso,
      };
      this.probeCache.set('groq', snap);
      return snap;
    }

    if (id === 'claude') {
      const r = await this.fetchWithTimeout('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': cred.secret,
          'anthropic-version': '2023-06-01',
        },
      });
      if (!r.ok) {
        const isOpenRouterFormat = cred.secret.startsWith('sk-or-v1-');
        const msg = isOpenRouterFormat
          ? `HTTP ${r.status || 401}: Anthropic rejected key (key uses OpenRouter sk-or-v1 format; supply a native sk-ant- key for Anthropic or connect it under OpenRouter).`
          : r.error || `Anthropic rejected credentials (HTTP ${r.status})`;
        const snap: ProviderProbeSnapshot = {
          status: 'Error',
          reachable: false,
          detail: msg,
          availableModels: [],
          latencyMs: r.latencyMs,
          lastError: msg,
          checkedAt: nowIso,
        };
        this.probeCache.set('claude', snap);
        return snap;
      }
      const dataList = Array.isArray((r.json as { data?: unknown[] })?.data)
        ? ((r.json as { data: Array<{ id?: string }> }).data || [])
        : [];
      const models = dataList.map((m) => String(m.id || '').trim()).filter(Boolean);
      const ordered = Array.from(
        new Set([...CURATED_FALLBACK_MODELS.claude.filter((m) => models.includes(m)), ...models])
      ).slice(0, 20);
      this.state.usage.claude.lastLatencyMs = r.latencyMs;
      this.state.usage.claude.lastCheckedAt = nowIso;
      this.saveState();
      const snap: ProviderProbeSnapshot = {
        status: 'Connected',
        reachable: true,
        detail: `Anthropic API verified (${r.latencyMs}ms · ${ordered.length} models)`,
        availableModels: ordered.length > 0 ? ordered : CURATED_FALLBACK_MODELS.claude,
        latencyMs: r.latencyMs,
        checkedAt: nowIso,
      };
      this.probeCache.set('claude', snap);
      return snap;
    }

    if (id === 'openrouter') {
      // Must verify the API key via /api/v1/auth/key (since /models is public-readable)
      const [authRes, modelsRes] = await Promise.all([
        this.fetchWithTimeout('https://openrouter.ai/api/v1/auth/key', {
          headers: { Authorization: `Bearer ${cred.secret}` },
        }),
        this.fetchWithTimeout('https://openrouter.ai/api/v1/models', {
          headers: { Authorization: `Bearer ${cred.secret}` },
        }),
      ]);
      if (!authRes.ok) {
        const msg = authRes.error || `OpenRouter rejected API key (HTTP ${authRes.status})`;
        const snap: ProviderProbeSnapshot = {
          status: 'Error',
          reachable: false,
          detail: msg,
          availableModels: [],
          latencyMs: authRes.latencyMs,
          lastError: msg,
          checkedAt: nowIso,
        };
        this.probeCache.set('openrouter', snap);
        return snap;
      }
      const rawModels = Array.isArray((modelsRes.json as { data?: unknown[] })?.data)
        ? ((modelsRes.json as { data: Array<{ id?: string }> }).data || [])
        : [];
      const fetchedIds = rawModels
        .map((m) => String(m.id || '').trim())
        .filter(Boolean)
        .slice(0, 35);
      const ordered = Array.from(new Set(['openrouter/auto', ...CURATED_FALLBACK_MODELS.openrouter, ...fetchedIds])).slice(
        0,
        35
      );
      this.state.usage.openrouter.lastLatencyMs = authRes.latencyMs;
      this.state.usage.openrouter.lastCheckedAt = nowIso;
      this.saveState();
      const snap: ProviderProbeSnapshot = {
        status: 'Connected',
        reachable: true,
        detail: `OpenRouter gateway verified (${authRes.latencyMs}ms · ${ordered.length} models listed)`,
        availableModels: ordered,
        latencyMs: authRes.latencyMs,
        checkedAt: nowIso,
      };
      this.probeCache.set('openrouter', snap);
      return snap;
    }

    // Ollama
    const baseUrl = (cred.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const r = await this.fetchWithTimeout(`${baseUrl}/api/tags`, {}, 2500);
    if (r.ok) {
      const modelsRaw = Array.isArray((r.json as { models?: unknown[] })?.models)
        ? ((r.json as { models: Array<{ name?: string }> }).models || [])
        : [];
      const models = modelsRaw.map((m) => String(m.name || '').trim()).filter(Boolean);
      if (models.length > 0 && !models.includes(this.state.selectedModel.ollama)) {
        this.state.selectedModel.ollama = models[0];
      }
      this.state.usage.ollama.lastLatencyMs = r.latencyMs;
      this.state.usage.ollama.lastCheckedAt = nowIso;
      this.saveState();
      const snap: ProviderProbeSnapshot = {
        status: 'Connected',
        reachable: true,
        detail: `Ollama online at ${baseUrl} (${models.length} local model${models.length === 1 ? '' : 's'})`,
        availableModels: models,
        latencyMs: r.latencyMs,
        checkedAt: nowIso,
      };
      this.probeCache.set('ollama', snap);
      return snap;
    }

    // Check if paired Windows Companion reported live Ollama on user's PC
    if (this.companionSync.companionConnected && this.companionSync.ollama?.ok) {
      const cModels = this.companionSync.ollama.models || [];
      const snap: ProviderProbeSnapshot = {
        status: 'Connected',
        reachable: true,
        detail:
          this.companionSync.ollama.detail ||
          `Ollama reachable on paired Windows PC (${cModels.length} model${cModels.length === 1 ? '' : 's'})`,
        availableModels: cModels,
        checkedAt: nowIso,
      };
      this.probeCache.set('ollama', snap);
      return snap;
    }

    const msg = r.error
      ? `Ollama unreachable at ${baseUrl} (${r.error})`
      : `Ollama returned HTTP ${r.status} at ${baseUrl}`;
    const snap: ProviderProbeSnapshot = {
      status: 'Error',
      reachable: false,
      detail: msg,
      availableModels: [],
      latencyMs: r.latencyMs,
      lastError: msg,
      checkedAt: nowIso,
    };
    this.probeCache.set('ollama', snap);
    return snap;
  }

  private async runSafeCommand(
    cmd: string,
    args: string[],
    timeoutMs = 1500
  ): Promise<{ ok: boolean; stdout: string; error?: string }> {
    try {
      const { stdout } = await execFileAsync(cmd, args, {
        timeout: timeoutMs,
        windowsHide: true,
      });
      return { ok: true, stdout: String(stdout || '').trim() };
    } catch (err) {
      return {
        ok: false,
        stdout: '',
        error: err instanceof Error ? err.message.slice(0, 120) : 'Command failed',
      };
    }
  }

  public async probeDevIntegration(id: DevProviderId): Promise<DevIntegrationProbeResult> {
    const nowIso = new Date().toISOString();

    // 1. Check paired Windows Companion payload first if companion is active and reported this tool
    const compTool = this.companionSync.companionConnected
      ? this.companionSync.devTools?.[id]
      : undefined;
    if (compTool && typeof compTool.installed === 'boolean') {
      const result: DevIntegrationProbeResult = {
        id,
        name: PROVIDER_DISPLAY_NAMES[id],
        source: 'companion',
        installed: compTool.installed,
        authenticated: Boolean(compTool.authenticated),
        running: compTool.running,
        version: compTool.version,
        binaryPath: compTool.binaryPath,
        detail:
          compTool.detail ||
          (compTool.installed
            ? `${PROVIDER_DISPLAY_NAMES[id]} detected on paired Windows PC`
            : `${PROVIDER_DISPLAY_NAMES[id]} not detected on paired Windows PC`),
        checkedAt: nowIso,
      };
      this.devProbeCache.set(id, result);
      return result;
    }

    // 2. Host CLI Probe (Linux/Cloud container or direct local host)
    const home = process.env.HOME || process.env.USERPROFILE || '';
    if (id === 'claude_code') {
      const ver = await this.runSafeCommand('claude', ['--version']);
      const hasConfig =
        Boolean(home) &&
        (fs.existsSync(path.join(home, '.claude.json')) ||
          fs.existsSync(path.join(home, '.claude', 'settings.json')));
      const installed = ver.ok;
      const result: DevIntegrationProbeResult = {
        id,
        name: 'Claude Code',
        source: installed ? 'host_cli' : 'none',
        installed,
        authenticated: installed && (hasConfig || Boolean(process.env.ANTHROPIC_API_KEY)),
        version: installed ? ver.stdout.split('\n')[0].slice(0, 60) : undefined,
        detail: installed
          ? `Host CLI ${ver.stdout.split('\n')[0]} (${hasConfig ? 'session found' : 'needs claude login'})`
          : 'claude CLI not installed on server host; pair Windows Companion to probe local PC',
        checkedAt: nowIso,
      };
      this.devProbeCache.set(id, result);
      return result;
    }

    if (id === 'cursor') {
      const ver = await this.runSafeCommand('cursor', ['--version']);
      const installed = ver.ok;
      const result: DevIntegrationProbeResult = {
        id,
        name: 'Cursor',
        source: installed ? 'host_cli' : 'none',
        installed,
        authenticated: installed,
        version: installed ? ver.stdout.split('\n')[0].slice(0, 60) : undefined,
        detail: installed
          ? `Cursor IDE CLI ${ver.stdout.split('\n')[0]} detected`
          : 'Cursor desktop IDE not detected on server host; pair Windows Companion to probe local PC',
        checkedAt: nowIso,
      };
      this.devProbeCache.set(id, result);
      return result;
    }

    // GitHub Copilot
    const ghVer = await this.runSafeCommand('gh', ['copilot', '--version']);
    const standalone = ghVer.ok ? ghVer : await this.runSafeCommand('github-copilot-cli', ['--version']);
    const hasVsCodeExt =
      Boolean(home) &&
      fs.existsSync(path.join(home, '.vscode', 'extensions')) &&
      fs
        .readdirSync(path.join(home, '.vscode', 'extensions'))
        .some((d) => d.toLowerCase().startsWith('github.copilot'));
    const installed = standalone.ok || hasVsCodeExt;
    const ghAuth = standalone.ok ? await this.runSafeCommand('gh', ['auth', 'status']) : { ok: false, stdout: '' };
    const result: DevIntegrationProbeResult = {
      id,
      name: 'Copilot',
      source: installed ? 'host_cli' : 'none',
      installed,
      authenticated: (standalone.ok && ghAuth.ok) || hasVsCodeExt,
      version: standalone.ok ? standalone.stdout.split('\n')[0].slice(0, 60) : hasVsCodeExt ? 'vscode-ext' : undefined,
      detail: standalone.ok
        ? `GitHub Copilot CLI ready (${ghAuth.ok ? 'gh authenticated' : 'run gh auth login'})`
        : hasVsCodeExt
        ? 'VS Code GitHub Copilot extension detected'
        : 'Copilot CLI / extension not found on server host; pair Windows Companion to probe PC',
      checkedAt: nowIso,
    };
    this.devProbeCache.set(id, result);
    return result;
  }

  public syncCompanionIntegrations(payload: CompanionIntegrationsSyncPayload): void {
    this.companionSync = {
      ...payload,
      syncedAt: new Date().toISOString(),
    };
    if (payload.companionConnected && payload.devTools) {
      const nowIso = new Date().toISOString();
      (['claude_code', 'cursor', 'copilot'] as DevProviderId[]).forEach((id) => {
        const entry = payload.devTools?.[id];
        if (!entry) return;
        this.devProbeCache.set(id, {
          id,
          name: PROVIDER_DISPLAY_NAMES[id],
          source: 'companion',
          installed: Boolean(entry.installed),
          authenticated: Boolean(entry.authenticated),
          running: entry.running,
          version: entry.version,
          binaryPath: entry.binaryPath,
          detail:
            entry.detail ||
            (entry.installed
              ? `${PROVIDER_DISPLAY_NAMES[id]} detected via Windows Companion`
              : `${PROVIDER_DISPLAY_NAMES[id]} not found on paired Windows PC`),
          checkedAt: nowIso,
        });
      });
    } else if (!payload.companionConnected) {
      // Clear stale companion-sourced entries so host check takes over honestly
      (['claude_code', 'cursor', 'copilot'] as DevProviderId[]).forEach((id) => {
        const prev = this.devProbeCache.get(id);
        if (prev?.source === 'companion') {
          this.devProbeCache.delete(id);
        }
      });
      const ollamaCached = this.probeCache.get('ollama');
      if (ollamaCached && ollamaCached.detail.includes('paired Windows PC')) {
        this.probeCache.delete('ollama');
      }
    }
  }

  public buildApiStatusItem(id: ApiProviderId, overrideSnap?: ProviderProbeSnapshot): LlmProviderStatusItem {
    const cred = this.getResolvedCredential(id);
    const snap = overrideSnap || this.probeCache.get(id);
    const usage = this.state.usage[id];
    const enabled = this.state.enabled[id] !== false;
    const selected = this.state.selectedModel[id] || DEFAULT_MODELS[id];

    let status: LlmProviderStatusItem['status'] = 'Not Linked';
    let detail = '';

    if (!cred.configured) {
      status = 'Not Linked';
      detail =
        id === 'gemini'
          ? 'Set GEMINI_API_KEY in Settings > Secrets'
          : id === 'ollama'
          ? 'Not Linked — configure local Ollama URL'
          : `Not Linked — add ${PROVIDER_DISPLAY_NAMES[id]} API key`;
    } else if (!enabled) {
      status = 'Not Linked';
      detail = 'Disconnected by user';
    } else if (snap) {
      status = snap.status;
      detail = snap.detail;
    } else {
      // Configured in env/vault, not yet live-probed in this process lifecycle
      status = id === 'gemini' && !this.scheduler.getQuotaStatus().limited ? 'Connected' : 'Degraded';
      detail =
        id === 'gemini'
          ? 'Primary environment key ready — click Test to refresh models'
          : 'Credentials detected — awaiting live verification test';
    }

    return {
      id,
      name: PROVIDER_DISPLAY_NAMES[id],
      category: 'api',
      roleLabel: ROLE_LABELS[id],
      status,
      detail,
      model: selected,
      availableModels:
        snap?.availableModels && snap.availableModels.length > 0
          ? snap.availableModels
          : id === 'gemini'
          ? CURATED_GEMINI_MODELS
          : status === 'Connected'
          ? CURATED_FALLBACK_MODELS[id]
          : [],
      checkedAt: snap?.checkedAt || new Date().toISOString(),
      configurable: true,
      supportsKeyInput: id !== 'gemini' && id !== 'ollama',
      supportsUrlInput: id === 'ollama',
      configured: cred.configured,
      connected: status === 'Connected',
      keySource: cred.source,
      keyHint: cred.hint,
      baseUrl: cred.baseUrl,
      latencyMs: snap?.latencyMs ?? usage.lastLatencyMs,
      lastError: snap?.lastError,
      requestCount: usage.requestCount,
      successCount: usage.successCount,
      errorCount: usage.errorCount,
      totalTokens: usage.totalTokens,
    };
  }

  public buildDevStatusItem(id: DevProviderId, overrideProbe?: DevIntegrationProbeResult): LlmProviderStatusItem {
    const probe = overrideProbe || this.devProbeCache.get(id);
    if (!probe) {
      return {
        id,
        name: PROVIDER_DISPLAY_NAMES[id],
        category: 'dev',
        roleLabel: ROLE_LABELS[id],
        status: 'Not Linked',
        detail: 'Click Test to check Host CLI & Windows Companion',
        checkedAt: new Date().toISOString(),
        configurable: true,
        supportsKeyInput: false,
        configured: false,
        connected: false,
        keySource: 'none',
      };
    }

    const status: LlmProviderStatusItem['status'] =
      probe.installed && (probe.authenticated || probe.running)
        ? 'Connected'
        : probe.installed
        ? 'Degraded'
        : 'Not Linked';

    return {
      id,
      name: PROVIDER_DISPLAY_NAMES[id],
      category: 'dev',
      roleLabel: ROLE_LABELS[id],
      status,
      detail: probe.detail,
      model: probe.version,
      checkedAt: probe.checkedAt,
      configurable: true,
      supportsKeyInput: false,
      configured: probe.installed,
      connected: status === 'Connected',
      keySource: probe.source === 'none' ? 'none' : probe.source,
      keyHint: probe.binaryPath || probe.version,
      lastError: status === 'Connected' ? undefined : probe.detail,
    };
  }

  public async getAllStatuses(forceLive = false): Promise<LlmProviderStatusItem[]> {
    const apiIds: ApiProviderId[] = ['gemini', 'openai', 'groq', 'claude', 'openrouter', 'ollama'];
    const devIds: DevProviderId[] = ['claude_code', 'cursor', 'copilot'];

    if (forceLive) {
      const [apiProbes, devProbes] = await Promise.all([
        Promise.all(apiIds.map((id) => this.probeApiProvider(id))),
        Promise.all(devIds.map((id) => this.probeDevIntegration(id))),
      ]);
      return [
        ...apiIds.map((id, idx) => this.buildApiStatusItem(id, apiProbes[idx])),
        ...devIds.map((id, idx) => this.buildDevStatusItem(id, devProbes[idx])),
      ];
    }

    // Probe uncached providers once on initial read so real status is shown immediately without fabricating Connected
    const uncachedApi = apiIds.filter((id) => !this.probeCache.has(id));
    const uncachedDev = devIds.filter((id) => !this.devProbeCache.has(id));
    if (uncachedApi.length > 0 || uncachedDev.length > 0) {
      await Promise.all([
        ...uncachedApi.map((id) => this.probeApiProvider(id)),
        ...uncachedDev.map((id) => this.probeDevIntegration(id)),
      ]);
    }

    return [
      ...apiIds.map((id) => this.buildApiStatusItem(id)),
      ...devIds.map((id) => this.buildDevStatusItem(id)),
    ];
  }

  public classifyTaskRole(
    prompt: string,
    modeId?: string
  ): 'primary' | 'secondary' | 'fast' | 'reasoning' | 'gateway' | 'local' {
    if (modeId === 'offline' || modeId === 'privacy') return 'local';
    if (modeId === 'fast') return 'fast';
    if (modeId === 'pro' || modeId === 'developer') return 'reasoning';
    const lower = prompt.toLowerCase();
    if (/\b(local only|offline|ollama|private)\b/.test(lower)) return 'local';
    if (/\b(architect|deep reason|root cause|complex|proof|audit|refactor|debug)\b/.test(lower)) {
      return 'reasoning';
    }
    if (/\b(quick|fast|brief|short|tldr|one line|instant)\b/.test(lower) || lower.length < 48) {
      return modeId === 'hybrid' ? 'fast' : 'primary';
    }
    return 'primary';
  }

  public resolveCandidateChain(params: {
    prompt: string;
    modeId?: string;
    preferredProvider?: ApiProviderId;
    allowCloudModels?: boolean;
  }): {
    chain: ApiProviderId[];
    taskRole: string;
  } {
    const allowCloud = params.allowCloudModels !== false;
    const taskRole = this.classifyTaskRole(params.prompt, params.modeId);
    const cfg = this.state.routingConfig;

    let lead: ApiProviderId = 'gemini';
    if (params.preferredProvider) {
      lead = params.preferredProvider;
    } else if (cfg.strategy === 'manual' && cfg.manualProvider) {
      lead = cfg.manualProvider;
    } else if (cfg.strategy === 'primary_first') {
      lead = 'gemini';
    } else {
      lead = cfg.roleAssignments[taskRole] || 'gemini';
    }

    const baseOrder: ApiProviderId[] = [
      lead,
      ...(cfg.autoFailover ? cfg.failoverOrder : []),
    ];

    const configuredAndEnabled = Array.from(new Set(baseOrder)).filter((id) => {
      if (!allowCloud && id !== 'ollama') return false;
      const cred = this.getResolvedCredential(id);
      const enabled = this.state.enabled[id] !== false;
      return cred.configured && enabled;
    });

    const healthyOrUntested = configuredAndEnabled.filter(
      (id) => id === params.preferredProvider || this.probeCache.get(id)?.status !== 'Error'
    );
    const erroredFallbacks = configuredAndEnabled.filter(
      (id) => id !== params.preferredProvider && this.probeCache.get(id)?.status === 'Error'
    );

    return { chain: [...healthyOrUntested, ...erroredFallbacks], taskRole };
  }

  public isGeminiEnabledAndConfigured(): boolean {
    const cred = this.getResolvedCredential('gemini');
    return cred.configured && this.state.enabled.gemini !== false;
  }

  public getSelectedModel(id: ApiProviderId): string {
    return this.state.selectedModel[id] || DEFAULT_MODELS[id];
  }

  public recordUsage(
    id: ApiProviderId,
    outcome: { ok: boolean; latencyMs?: number; tokensUsed?: number }
  ): void {
    const u = this.state.usage[id];
    u.requestCount += 1;
    if (outcome.ok) {
      u.successCount += 1;
    } else {
      u.errorCount += 1;
    }
    if (typeof outcome.tokensUsed === 'number' && outcome.tokensUsed > 0) {
      u.totalTokens += outcome.tokensUsed;
    }
    if (typeof outcome.latencyMs === 'number') {
      u.lastLatencyMs = outcome.latencyMs;
    }
    u.lastCheckedAt = new Date().toISOString();
    this.saveState();
  }

  public async executeCompletion(params: {
    prompt: string;
    messages?: Array<{ role: 'user' | 'model'; text: string }>;
    systemInstruction?: string;
    preferredProvider?: ApiProviderId;
    preferredModel?: string;
    modeId?: string;
    allowCloudModels?: boolean;
  }): Promise<{
    ok: boolean;
    providerId?: ApiProviderId;
    model?: string;
    text?: string;
    latencyMs: number;
    tokensUsed: number;
    fallbackUsed: boolean;
    fallbackReason?: string;
    taskRole: string;
    attemptedChain: string[];
    error?: string;
  }> {
    const start = Date.now();
    const { chain, taskRole } = this.resolveCandidateChain({
      prompt: params.prompt,
      modeId: params.modeId,
      preferredProvider: params.preferredProvider,
      allowCloudModels: params.allowCloudModels,
    });

    const attemptedChain: string[] = [];
    let fallbackReason: string | undefined;

    for (const pid of chain) {
      const cred = this.getResolvedCredential(pid);
      if (!cred.configured || this.state.enabled[pid] === false) continue;

      const selectedModel =
        (params.preferredProvider === pid && params.preferredModel) ||
        this.state.selectedModel[pid] ||
        DEFAULT_MODELS[pid];

      if (pid === 'gemini') {
        const quota = this.scheduler.getQuotaStatus();
        if (quota.limited) {
          attemptedChain.push(`gemini:cooldown(${quota.retryAfterSeconds}s)`);
          fallbackReason = `Gemini cooldown (${quota.retryAfterSeconds}s)`;
          continue;
        }
        const geminiModelsToTry = this.state.routingConfig.autoModelSwitch
          ? Array.from(new Set([selectedModel, 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'])).filter(
              (m) => !DEPRECATED_GEMINI_REGEX.test(m)
            )
          : [selectedModel];

        for (const gModel of geminiModelsToTry) {
          this.state.usage.gemini.requestCount += 1;
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const ai = new GoogleGenAI({
              apiKey: cred.secret,
              apiVersion: 'v1beta',
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            });
            const resp = await Promise.race([
              ai.models.generateContent({
                model: gModel,
                contents: params.prompt,
                config: params.systemInstruction
                  ? { systemInstruction: params.systemInstruction }
                  : undefined,
              }),
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error('Gemini request timed out (9s)')), 9000);
              }),
            ]);
            if (timer) clearTimeout(timer);
            this.scheduler.resetQuotaOnSuccess(gModel);
            const latencyMs = Date.now() - start;
            const tokens = Number(resp.usageMetadata?.totalTokenCount || 0);
            this.state.usage.gemini.successCount += 1;
            this.state.usage.gemini.totalTokens += tokens;
            this.state.usage.gemini.lastLatencyMs = latencyMs;
            this.state.usage.gemini.lastCheckedAt = new Date().toISOString();
            this.saveState();
            attemptedChain.push(`gemini:${gModel}:ok`);
            return {
              ok: true,
              providerId: 'gemini',
              model: gModel,
              text: String(resp.text || '').trim() || 'No text returned.',
              latencyMs,
              tokensUsed: tokens,
              fallbackUsed: Boolean(fallbackReason) || gModel !== selectedModel,
              fallbackReason:
                fallbackReason ||
                (gModel !== selectedModel ? `Switched Gemini model to ${gModel}` : undefined),
              taskRole,
              attemptedChain,
            };
          } catch (err) {
            if (timer) clearTimeout(timer);
            this.state.usage.gemini.errorCount += 1;
            this.scheduler.recordGeminiError(err, gModel);
            const msg = err instanceof Error ? err.message.slice(0, 120) : 'Gemini error';
            attemptedChain.push(`gemini:${gModel}:err`);
            fallbackReason = msg;
            if (/429|RESOURCE_EXHAUSTED|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
              break; // fail over to next provider immediately on key/quota errors
            }
          }
        }
        continue;
      }

      if (pid === 'openai' || pid === 'groq' || pid === 'openrouter') {
        const endpoint =
          pid === 'openai'
            ? 'https://api.openai.com/v1/chat/completions'
            : pid === 'groq'
            ? 'https://api.groq.com/openai/v1/chat/completions'
            : 'https://openrouter.ai/api/v1/chat/completions';
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cred.secret}`,
        };
        if (pid === 'openrouter') {
          headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:3000';
          headers['X-Title'] = 'AUGUST Command Center';
        }
        const chatMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
        if (params.systemInstruction) {
          chatMessages.push({ role: 'system', content: params.systemInstruction });
        }
        if (Array.isArray(params.messages) && params.messages.length > 0) {
          for (const m of params.messages.slice(-8)) {
            chatMessages.push({
              role: m.role === 'model' ? 'assistant' : 'user',
              content: m.text,
            });
          }
        } else {
          chatMessages.push({ role: 'user', content: params.prompt });
        }

        this.state.usage[pid].requestCount += 1;
        const r = await this.fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: selectedModel,
              messages: chatMessages,
              max_tokens: 1024,
            }),
          },
          15000
        );
        if (!r.ok) {
          this.state.usage[pid].errorCount += 1;
          const errDetail =
            ((r.json as { error?: { message?: string } })?.error?.message) ||
            r.error ||
            `HTTP ${r.status}`;
          attemptedChain.push(`${pid}:${selectedModel}:err(${r.status})`);
          fallbackReason = `${PROVIDER_DISPLAY_NAMES[pid]} failed: ${errDetail.slice(0, 120)}`;
          this.saveState();
          continue;
        }
        const parsed = r.json as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { total_tokens?: number };
          model?: string;
        };
        const text = String(parsed?.choices?.[0]?.message?.content || '').trim();
        const tokens = Number(parsed?.usage?.total_tokens || 0);
        const latencyMs = Date.now() - start;
        this.state.usage[pid].successCount += 1;
        this.state.usage[pid].totalTokens += tokens;
        this.state.usage[pid].lastLatencyMs = latencyMs;
        this.state.usage[pid].lastCheckedAt = new Date().toISOString();
        this.saveState();
        attemptedChain.push(`${pid}:${parsed?.model || selectedModel}:ok`);
        return {
          ok: true,
          providerId: pid,
          model: parsed?.model || selectedModel,
          text: text || 'No text returned.',
          latencyMs,
          tokensUsed: tokens,
          fallbackUsed: Boolean(fallbackReason),
          fallbackReason,
          taskRole,
          attemptedChain,
        };
      }

      if (pid === 'claude') {
        const chatMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
        if (Array.isArray(params.messages) && params.messages.length > 0) {
          for (const m of params.messages.slice(-8)) {
            chatMessages.push({
              role: m.role === 'model' ? 'assistant' : 'user',
              content: m.text,
            });
          }
        } else {
          chatMessages.push({ role: 'user', content: params.prompt });
        }
        this.state.usage.claude.requestCount += 1;
        const r = await this.fetchWithTimeout(
          'https://api.anthropic.com/v1/messages',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': cred.secret,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: selectedModel,
              max_tokens: 1024,
              system: params.systemInstruction || undefined,
              messages: chatMessages,
            }),
          },
          15000
        );
        if (!r.ok) {
          this.state.usage.claude.errorCount += 1;
          const errDetail =
            ((r.json as { error?: { message?: string } })?.error?.message) ||
            r.error ||
            `HTTP ${r.status}`;
          attemptedChain.push(`claude:${selectedModel}:err(${r.status})`);
          fallbackReason = `Anthropic Claude failed: ${errDetail.slice(0, 120)}`;
          this.saveState();
          continue;
        }
        const parsed = r.json as {
          content?: Array<{ type?: string; text?: string }>;
          usage?: { input_tokens?: number; output_tokens?: number };
          model?: string;
        };
        const text = (parsed?.content || [])
          .filter((c) => c.type === 'text' && c.text)
          .map((c) => c.text)
          .join('\n')
          .trim();
        const tokens =
          Number(parsed?.usage?.input_tokens || 0) + Number(parsed?.usage?.output_tokens || 0);
        const latencyMs = Date.now() - start;
        this.state.usage.claude.successCount += 1;
        this.state.usage.claude.totalTokens += tokens;
        this.state.usage.claude.lastLatencyMs = latencyMs;
        this.state.usage.claude.lastCheckedAt = new Date().toISOString();
        this.saveState();
        attemptedChain.push(`claude:${parsed?.model || selectedModel}:ok`);
        return {
          ok: true,
          providerId: 'claude',
          model: parsed?.model || selectedModel,
          text: text || 'No text returned.',
          latencyMs,
          tokensUsed: tokens,
          fallbackUsed: Boolean(fallbackReason),
          fallbackReason,
          taskRole,
          attemptedChain,
        };
      }

      if (pid === 'ollama') {
        const baseUrl = (cred.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
        this.state.usage.ollama.requestCount += 1;
        const r = await this.fetchWithTimeout(
          `${baseUrl}/api/chat`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: selectedModel,
              stream: false,
              messages: [
                ...(params.systemInstruction
                  ? [{ role: 'system', content: params.systemInstruction }]
                  : []),
                ...(Array.isArray(params.messages) && params.messages.length > 0
                  ? params.messages.slice(-8).map((m) => ({
                      role: m.role === 'model' ? 'assistant' : 'user',
                      content: m.text,
                    }))
                  : [{ role: 'user', content: params.prompt }]),
              ],
            }),
          },
          15000
        );
        if (!r.ok) {
          this.state.usage.ollama.errorCount += 1;
          attemptedChain.push(`ollama:${selectedModel}:err(${r.status})`);
          fallbackReason = `Ollama failed: ${r.error || `HTTP ${r.status}`}`;
          this.saveState();
          continue;
        }
        const parsed = r.json as { message?: { content?: string }; eval_count?: number };
        const latencyMs = Date.now() - start;
        const tokens = Number(parsed?.eval_count || 0);
        this.state.usage.ollama.successCount += 1;
        this.state.usage.ollama.totalTokens += tokens;
        this.state.usage.ollama.lastLatencyMs = latencyMs;
        this.state.usage.ollama.lastCheckedAt = new Date().toISOString();
        this.saveState();
        attemptedChain.push(`ollama:${selectedModel}:ok`);
        return {
          ok: true,
          providerId: 'ollama',
          model: selectedModel,
          text: String(parsed?.message?.content || '').trim() || 'No text returned.',
          latencyMs,
          tokensUsed: tokens,
          fallbackUsed: Boolean(fallbackReason),
          fallbackReason,
          taskRole,
          attemptedChain,
        };
      }
    }

    return {
      ok: false,
      latencyMs: Date.now() - start,
      tokensUsed: 0,
      fallbackUsed: attemptedChain.length > 1,
      fallbackReason,
      taskRole,
      attemptedChain,
      error:
        fallbackReason ||
        'No configured and reachable AI provider was available for this route.',
    };
  }
}
