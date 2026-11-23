import fs from 'fs';
import path from 'path';
import { Router, type Request, type Response } from 'express';
import { createAiClient, wrapUntrustedContext } from './serverAuth.ts';
import type { AutonomousSchedulerService } from './serverScheduler.ts';
import {
  mergePublicApiCatalogs,
  parseApiLayerFeaturedText,
  parseLineByLineExtract,
  parseNamesOnlyIndex,
  parsePublicApisReadmeMarkdown,
  parseRuntimeImportPayload,
} from './serverPublicApisParser.ts';
import { resolveAdapterProfile } from './serverPublicApisAdapters.ts';
import { PublicApisServerVault } from './serverPublicApisVault.ts';
import {
  discoverOfficialDocumentation,
  executeUniversalConnectorCall,
  probeEndpointReadiness,
  redactSensitiveText,
} from './serverPublicApisConnector.ts';
import type {
  PublicApiAiOrchestrateResponse,
  PublicApiBatchTestState,
  PublicApiCatalogMeta,
  PublicApiCatalogSourceTag,
  PublicApiCategoryCoverage,
  PublicApiCoverageReport,
  PublicApiDiscoveryMetadata,
  PublicApiErrorEntry,
  PublicApiExecutionRequest,
  PublicApiExecutionResponse,
  PublicApiFreeTierStatus,
  PublicApiIntegrationRecord,
  PublicApiPendingConfirmation,
  PublicApiRateLimitPolicy,
  PublicApiRuntimeImportRequest,
  PublicApiRuntimeImportResponse,
  PublicApiSnapshotEntry,
  PublicApiStatus,
} from './src/types/publicApis.ts';

interface PersistedApiOverlay {
  enabled?: boolean;
  priority?: number;
  fallbackProviderId?: string | null;
  rateLimitPolicy?: PublicApiRateLimitPolicy;
  customBaseEndpoint?: string;
  customTestPath?: string;
  onboardingStage?: PublicApiIntegrationRecord['onboardingStage'];
  status?: PublicApiStatus | string;
  freeTierStatus?: PublicApiFreeTierStatus;
  discoveryMetadata?: PublicApiDiscoveryMetadata;
  lastTestedAt?: string;
  lastLatencyMs?: number;
  lastStatusCode?: number;
  lastCheckMode?: PublicApiIntegrationRecord['lastCheckMode'];
  lastDiagnostic?: string;
  lastResponseSample?: string;
  errorHistory?: PublicApiErrorEntry[];
  callCount?: number;
  successCount?: number;
  errorCount?: number;
}

interface PersistedPublicApisDiskState {
  disabledCategories: string[];
  overlays: Record<string, PersistedApiOverlay>;
  runtimeImportedEntries?: PublicApiSnapshotEntry[];
  liveSnapshot?: {
    meta: PublicApiCatalogMeta;
    entries: PublicApiSnapshotEntry[];
  };
  webhooks: Record<
    string,
    Array<{
      id: string;
      receivedAt: string;
      headers: Record<string, string>;
      payload: unknown;
    }>
  >;
}

const GITHUB_README_URL =
  'https://raw.githubusercontent.com/public-apis/public-apis/master/README.md';

const ASSET_LINE_BY_LINE = 'august_all_apis_line_by_line_2244b282.txt';
const ASSET_NAMES_ONLY = 'august_api_names_only_0995fa75.txt';
const ASSET_APILAYER = 'apilayer_featured_apis_4aec7c2e.txt';

const VALID_12_STATUSES = new Set<PublicApiStatus>([
  'DISCOVERED',
  'DOCUMENTATION_FOUND',
  'NEEDS_API_KEY',
  'NEEDS_OAUTH',
  'FREE_TIER_VERIFIED',
  'READY_TO_TEST',
  'TESTING',
  'ACTIVE_TESTED',
  'RATE_LIMITED',
  'BLOCKED',
  'DISCONTINUED',
  'DISABLED',
]);

function normalizeStatusValue(raw?: string): PublicApiStatus | undefined {
  if (!raw) return undefined;
  if (VALID_12_STATUSES.has(raw as PublicApiStatus)) {
    return raw as PublicApiStatus;
  }
  switch (raw.toLowerCase()) {
    case 'active_tested':
      return 'ACTIVE_TESTED';
    case 'readiness_verified':
      return 'READY_TO_TEST';
    case 'ready_needs_key':
      return 'NEEDS_API_KEY';
    case 'ready_needs_oauth':
      return 'NEEDS_OAUTH';
    case 'rate_limited':
      return 'RATE_LIMITED';
    case 'blocked_or_dead':
      return 'BLOCKED';
    case 'disabled':
      return 'DISABLED';
    default:
      return undefined;
  }
}

export class PublicApisRegistryService {
  private readonly baseDir: string;
  private readonly statePath: string;
  private readonly vault: PublicApisServerVault;
  private readonly scheduler: AutonomousSchedulerService;

  private records: PublicApiIntegrationRecord[] = [];
  private recordById = new Map<string, PublicApiIntegrationRecord>();
  private catalogMeta: PublicApiCatalogMeta = {
    sourceRepo: 'public-apis/public-apis',
    sourceUrl: 'https://github.com/public-apis/public-apis',
    lastSyncedAt: new Date().toISOString(),
    syncSource: 'merged_catalog',
    totalDiscovered: 0,
    totalCategories: 0,
    duplicateUrlsCount: 0,
    formatErrorsCount: 0,
    formatWarningsSample: [],
  };
  private disabledCategories = new Set<string>();
  private overlays: Record<string, PersistedApiOverlay> = {};
  private runtimeImportedEntries: PublicApiSnapshotEntry[] = [];
  private baseUpstreamSnapshot: {
    meta: PublicApiCatalogMeta;
    entries: PublicApiSnapshotEntry[];
  } | null = null;
  private webhooks: PersistedPublicApisDiskState['webhooks'] = {};
  private envHintById = new Map<string, string>();
  private batchAbort: AbortController | null = null;
  private readonly apiCallerBuckets = new Map<string, number[]>();
  private batchState: PublicApiBatchTestState = {
    running: false,
    jobId: null,
    mode: null,
    categoryFilter: null,
    sourceFilter: null,
    startedAt: null,
    completedAt: null,
    processed: 0,
    total: 0,
    activeTested: 0,
    readinessVerified: 0,
    documentationFound: 0,
    freeTierVerified: 0,
    needsKey: 0,
    needsOAuth: 0,
    rateLimited: 0,
    blockedOrDead: 0,
    discontinued: 0,
  };

  constructor(baseDir: string, scheduler: AutonomousSchedulerService) {
    this.baseDir = baseDir;
    this.scheduler = scheduler;
    this.statePath = path.join(baseDir, '.jarvis-data', 'public-apis-state.json');
    this.vault = new PublicApisServerVault(baseDir);
    this.initCatalog();
  }

  private loadDiskState(): PersistedPublicApisDiskState | null {
    try {
      if (!fs.existsSync(this.statePath)) return null;
      return JSON.parse(
        fs.readFileSync(this.statePath, 'utf8')
      ) as PersistedPublicApisDiskState;
    } catch {
      return null;
    }
  }

  private saveDiskState(includeLiveSnapshot?: {
    meta: PublicApiCatalogMeta;
    entries: PublicApiSnapshotEntry[];
  }): void {
    try {
      const dataDir = path.dirname(this.statePath);
      fs.mkdirSync(dataDir, { recursive: true });
      const existing = includeLiveSnapshot
        ? undefined
        : this.loadDiskState()?.liveSnapshot;
      const payload: PersistedPublicApisDiskState = {
        disabledCategories: Array.from(this.disabledCategories),
        overlays: this.overlays,
        runtimeImportedEntries:
          this.runtimeImportedEntries.length > 0
            ? this.runtimeImportedEntries
            : undefined,
        liveSnapshot: includeLiveSnapshot || existing,
        webhooks: this.webhooks,
      };
      const tmp = `${this.statePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, this.statePath);
    } catch {
      // non-fatal
    }
  }

  private readUploadedAssetFiles(): {
    uploaded436Entries: PublicApiSnapshotEntry[];
    namesIndexKeys: Set<string>;
    namesIndexCount: number;
    apiLayerEntries: PublicApiSnapshotEntry[];
  } {
    const assetsDir = path.join(this.baseDir, 'public', 'assets', 'aistudio');

    let uploaded436Entries: PublicApiSnapshotEntry[] = [];
    const linePath = path.join(assetsDir, ASSET_LINE_BY_LINE);
    if (fs.existsSync(linePath)) {
      const raw = fs.readFileSync(linePath, 'utf8');
      uploaded436Entries = parseLineByLineExtract(
        raw,
        'august_all_apis_line_by_line.txt',
        'uploaded_436'
      ).entries;
    }

    let namesIndexKeys = new Set<string>();
    let namesIndexCount = 0;
    const namesPath = path.join(assetsDir, ASSET_NAMES_ONLY);
    if (fs.existsSync(namesPath)) {
      const parsedNames = parseNamesOnlyIndex(fs.readFileSync(namesPath, 'utf8'));
      namesIndexKeys = parsedNames.keys;
      namesIndexCount = parsedNames.totalNames;
    }

    let apiLayerEntries: PublicApiSnapshotEntry[] = [];
    const apiLayerPath = path.join(assetsDir, ASSET_APILAYER);
    if (fs.existsSync(apiLayerPath)) {
      apiLayerEntries = parseApiLayerFeaturedText(
        fs.readFileSync(apiLayerPath, 'utf8'),
        'apilayer_featured_apis.txt'
      );
    }

    return {
      uploaded436Entries,
      namesIndexKeys,
      namesIndexCount,
      apiLayerEntries,
    };
  }

  private loadBaseUpstreamCatalog(): {
    meta: PublicApiCatalogMeta;
    entries: PublicApiSnapshotEntry[];
  } {
    if (this.baseUpstreamSnapshot) return this.baseUpstreamSnapshot;

    const disk = this.loadDiskState();
    if (disk?.liveSnapshot?.entries?.length) {
      this.baseUpstreamSnapshot = disk.liveSnapshot;
      return this.baseUpstreamSnapshot;
    }

    const snapPath = path.join(
      this.baseDir,
      'src',
      'data',
      'publicApisSnapshot.json'
    );
    if (fs.existsSync(snapPath)) {
      const parsed = JSON.parse(fs.readFileSync(snapPath, 'utf8')) as {
        entries: PublicApiSnapshotEntry[];
        meta: PublicApiCatalogMeta;
      };
      this.baseUpstreamSnapshot = parsed;
      return parsed;
    }

    const rawReadme = path.join(
      this.baseDir,
      '.jarvis-data',
      'public-apis-readme-raw.md'
    );
    if (fs.existsSync(rawReadme)) {
      const parsed = parsePublicApisReadmeMarkdown(
        fs.readFileSync(rawReadme, 'utf8'),
        'bundled_snapshot'
      );
      this.baseUpstreamSnapshot = parsed;
      return parsed;
    }

    return {
      meta: this.catalogMeta,
      entries: [],
    };
  }

  private rebuildMergedCatalog(overrideUpstream?: {
    meta: PublicApiCatalogMeta;
    entries: PublicApiSnapshotEntry[];
  }): void {
    const upstream = overrideUpstream || this.loadBaseUpstreamCatalog();
    if (overrideUpstream) {
      this.baseUpstreamSnapshot = overrideUpstream;
    }
    const uploaded = this.readUploadedAssetFiles();

    const merged = mergePublicApiCatalogs({
      upstreamEntries: upstream.entries,
      uploaded436Entries: uploaded.uploaded436Entries,
      namesIndexKeys: uploaded.namesIndexKeys,
      namesIndexCount: uploaded.namesIndexCount,
      apiLayerEntries: uploaded.apiLayerEntries,
      runtimeImportedEntries: this.runtimeImportedEntries,
      upstreamMeta: upstream.meta,
    });

    this.buildRecords(merged.entries, merged.meta);
  }

  private buildRecords(
    entries: PublicApiSnapshotEntry[],
    meta: PublicApiCatalogMeta
  ): void {
    this.catalogMeta = meta;
    this.records = [];
    this.recordById.clear();
    this.envHintById.clear();

    const nowIso = new Date().toISOString();

    for (const entry of entries) {
      const adapted = resolveAdapterProfile(entry);
      if (adapted.envVarHint) {
        this.envHintById.set(entry.id, adapted.envVarHint);
      }
      const vaultMeta = this.vault.getPublicMeta(entry.id, adapted.envVarHint);
      const ov = this.overlays[entry.id] || {};
      const catDisabled = this.disabledCategories.has(entry.category);
      const enabled = catDisabled ? false : ov.enabled !== false;

      if (ov.customBaseEndpoint) {
        adapted.profile.baseEndpoint = ov.customBaseEndpoint;
      }
      if (ov.customTestPath !== undefined) {
        adapted.profile.testPath = ov.customTestPath;
      }

      const defaultStatus: PublicApiStatus = !enabled
        ? 'DISABLED'
        : entry.authType === 'OAuth' && !vaultMeta.hasCredentials
        ? 'NEEDS_OAUTH'
        : (entry.authType === 'apiKey' || entry.authType === 'X-Mashape-Key') &&
          !vaultMeta.hasCredentials
        ? 'NEEDS_API_KEY'
        : vaultMeta.hasCredentials || adapted.profile.adapterType === 'provider_specific'
        ? 'READY_TO_TEST'
        : 'DISCOVERED';

      const normalizedSaved = normalizeStatusValue(
        typeof ov.status === 'string' ? ov.status : undefined
      );

      let status: PublicApiStatus = !enabled
        ? 'DISABLED'
        : normalizedSaved && normalizedSaved !== 'DISABLED' && normalizedSaved !== 'TESTING'
        ? normalizedSaved
        : defaultStatus;

      // Upgrade NEEDS_API_KEY / NEEDS_OAUTH to READY_TO_TEST if env/vault key became available
      if (
        enabled &&
        vaultMeta.hasCredentials &&
        (status === 'NEEDS_API_KEY' || status === 'NEEDS_OAUTH')
      ) {
        status = 'READY_TO_TEST';
      }

      const onboardingStage: PublicApiIntegrationRecord['onboardingStage'] =
        ov.onboardingStage ||
        (status === 'ACTIVE_TESTED'
          ? 'ACTIVATE'
          : vaultMeta.hasCredentials
          ? 'TEST'
          : entry.authType === 'No'
          ? adapted.profile.adapterType === 'provider_specific'
            ? 'CONFIGURE'
            : 'DISCOVER'
          : 'AUTHENTICATE');

      const catalogSources: PublicApiCatalogSourceTag[] =
        entry.catalogSources && entry.catalogSources.length > 0
          ? entry.catalogSources
          : ['upstream_catalog'];

      const freeTierStatus: PublicApiFreeTierStatus =
        ov.freeTierStatus || adapted.freeTierStatus;

      const record: PublicApiIntegrationRecord = {
        id: entry.id,
        name: entry.name,
        category: entry.category,
        description: entry.description,
        officialUrl: entry.officialUrl,
        docsUrl: entry.officialUrl,
        authType: entry.authType,
        httpsSupported: entry.httpsSupported,
        corsPolicy: entry.corsPolicy,
        catalogSources,
        sourceRefs: entry.sourceRefs || [],
        extractNumber: entry.extractNumber,
        freeTierStatus,
        discoveryMetadata: ov.discoveryMetadata,
        adapterProfile: adapted.profile,
        onboardingStage,
        status,
        enabled,
        priority:
          typeof ov.priority === 'number'
            ? ov.priority
            : adapted.profile.adapterType === 'provider_specific'
            ? 85
            : catalogSources.includes('apilayer_featured')
            ? 70
            : 50,
        fallbackProviderId: ov.fallbackProviderId ?? null,
        rateLimitPolicy: ov.rateLimitPolicy || {
          requestsPerMinute: entry.authType === 'No' ? 30 : 20,
          timeoutMs: 9000,
          maxRetries: 1,
        },
        hasCredentials: vaultMeta.hasCredentials,
        credentialMode: vaultMeta.credentialMode || adapted.defaultCredentialMode,
        credentialParamName: vaultMeta.paramName || adapted.defaultCredentialParam,
        credentialHint: vaultMeta.hint,
        envConfigured: vaultMeta.envConfigured,
        paidTierSuspected: adapted.paidTierSuspected,
        validationWarnings: entry.validationWarnings || [],
        lastTestedAt: ov.lastTestedAt,
        lastLatencyMs: ov.lastLatencyMs,
        lastStatusCode: ov.lastStatusCode,
        lastCheckMode: ov.lastCheckMode,
        lastDiagnostic: ov.lastDiagnostic,
        lastResponseSample: ov.lastResponseSample,
        errorHistory: ov.errorHistory || [],
        callCount: ov.callCount || 0,
        successCount: ov.successCount || 0,
        errorCount: ov.errorCount || 0,
        discoveredFrom: meta.syncSource,
        updatedAt: ov.lastTestedAt || nowIso,
      };

      this.records.push(record);
      this.recordById.set(record.id, record);
    }
  }

  private initCatalog(): void {
    const disk = this.loadDiskState();
    if (disk) {
      this.disabledCategories = new Set(disk.disabledCategories || []);
      this.overlays = disk.overlays || {};
      this.runtimeImportedEntries = disk.runtimeImportedEntries || [];
      this.webhooks = disk.webhooks || {};
    }
    this.rebuildMergedCatalog();
  }

  public async syncFromGitHub(): Promise<{
    ok: boolean;
    meta: PublicApiCatalogMeta;
    addedOrUpdated: number;
    note: string;
  }> {
    const prevCount = this.records.length;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const resp = await fetch(GITHUB_README_URL, {
        headers: { 'User-Agent': 'AUGUST-PublicAPIs-Sync/1.0' },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) {
        throw new Error(`GitHub returned HTTP ${resp.status}`);
      }
      const markdown = await resp.text();
      const parsed = parsePublicApisReadmeMarkdown(markdown, 'github_live');
      if (parsed.entries.length < 100) {
        throw new Error('Unexpected README structure from GitHub.');
      }
      this.rebuildMergedCatalog(parsed);
      this.saveDiskState(parsed);
      return {
        ok: true,
        meta: this.catalogMeta,
        addedOrUpdated: Math.abs(this.records.length - prevCount),
        note: `Synced ${parsed.entries.length} upstream APIs and merged with 436+11 uploaded catalogs (${this.records.length} total unique APIs across ${this.catalogMeta.totalCategories} categories).`,
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        meta: this.catalogMeta,
        addedOrUpdated: 0,
        note: `Live GitHub sync unavailable (${
          err instanceof Error ? err.message : 'network error'
        }); retained merged catalog (${this.records.length} APIs).`,
      };
    }
  }

  public importRuntimeCatalog(
    req: PublicApiRuntimeImportRequest
  ): PublicApiRuntimeImportResponse {
    const parsed = parseRuntimeImportPayload(
      req.rawText,
      req.format || 'auto',
      req.defaultCategory || 'Imported'
    );

    if (parsed.entries.length === 0) {
      return {
        ok: false,
        parsedCount: 0,
        addedCount: 0,
        mergedCount: 0,
        skippedCount: 0,
        warnings:
          parsed.warnings.length > 0
            ? parsed.warnings
            : ['No valid API entries detected in import text.'],
        meta: this.catalogMeta,
      };
    }

    const beforeTotal = this.records.length;
    const existingKeys = new Set(
      this.runtimeImportedEntries.map(
        (e) => `${e.name.toLowerCase()}::${e.officialUrl.toLowerCase()}`
      )
    );
    let skippedCount = 0;

    for (const incoming of parsed.entries) {
      const k = `${incoming.name.toLowerCase()}::${incoming.officialUrl.toLowerCase()}`;
      if (existingKeys.has(k)) {
        skippedCount += 1;
        continue;
      }
      existingKeys.add(k);
      this.runtimeImportedEntries.push(incoming);
    }

    this.rebuildMergedCatalog();
    this.saveDiskState();

    const addedCount = Math.max(0, this.records.length - beforeTotal);
    const mergedCount = Math.max(
      0,
      parsed.entries.length - skippedCount - addedCount
    );

    return {
      ok: true,
      parsedCount: parsed.entries.length,
      addedCount,
      mergedCount,
      skippedCount,
      warnings: parsed.warnings,
      meta: this.catalogMeta,
    };
  }

  private matchesSourceFilter(
    r: PublicApiIntegrationRecord,
    sourceFilter: string
  ): boolean {
    if (!sourceFilter || sourceFilter === 'ALL') return true;
    if (sourceFilter === 'uploaded_all') {
      return (
        r.catalogSources.includes('uploaded_436') ||
        r.catalogSources.includes('apilayer_featured')
      );
    }
    return r.catalogSources.includes(sourceFilter as PublicApiCatalogSourceTag);
  }

  public queryCatalog(params: {
    q?: string;
    category?: string;
    auth?: string;
    status?: string;
    source?: string;
    freeTier?: string;
    adapterType?: string;
    onlyConfigured?: boolean;
    page?: number;
    limit?: number;
  }): {
    items: PublicApiIntegrationRecord[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    categories: string[];
  } {
    const q = String(params.q || '').trim().toLowerCase();
    const cat = String(params.category || '').trim();
    const auth = String(params.auth || '').trim();
    const status = String(params.status || '').trim();
    const source = String(params.source || '').trim();
    const freeTier = String(params.freeTier || '').trim();
    const adapterType = String(params.adapterType || '').trim();
    const onlyConfigured = Boolean(params.onlyConfigured);

    const filtered = this.records.filter((r) => {
      if (!this.matchesSourceFilter(r, source)) return false;
      if (cat && cat !== 'ALL' && r.category !== cat) return false;
      if (auth && auth !== 'ALL' && r.authType !== auth) return false;
      if (status && status !== 'ALL' && r.status !== status) return false;
      if (freeTier && freeTier !== 'ALL' && r.freeTierStatus !== freeTier) {
        return false;
      }
      if (
        adapterType &&
        adapterType !== 'ALL' &&
        r.adapterProfile.adapterType !== adapterType
      ) {
        return false;
      }
      if (onlyConfigured && !r.hasCredentials) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.officialUrl.toLowerCase().includes(q) ||
        (r.extractNumber && r.extractNumber.includes(q)) ||
        Boolean(
          r.discoveryMetadata?.openApiUrl &&
            r.discoveryMetadata.openApiUrl.toLowerCase().includes(q)
        )
      );
    });

    filtered.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (a.status === 'ACTIVE_TESTED' && b.status !== 'ACTIVE_TESTED') return -1;
      if (b.status === 'ACTIVE_TESTED' && a.status !== 'ACTIVE_TESTED') return 1;
      return a.name.localeCompare(b.name);
    });

    const limit = Math.min(100, Math.max(10, Number(params.limit || 30)));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(totalPages, Math.max(1, Number(params.page || 1)));
    const start = (page - 1) * limit;

    const categories = Array.from(new Set(this.records.map((r) => r.category))).sort(
      (a, b) => a.localeCompare(b)
    );

    return {
      items: filtered.slice(start, start + limit),
      total,
      page,
      limit,
      totalPages,
      categories,
    };
  }

  public getRecord(id: string): PublicApiIntegrationRecord | undefined {
    return this.recordById.get(id);
  }

  private persistOverlay(record: PublicApiIntegrationRecord): void {
    this.overlays[record.id] = {
      enabled: record.enabled,
      priority: record.priority,
      fallbackProviderId: record.fallbackProviderId,
      rateLimitPolicy: record.rateLimitPolicy,
      customBaseEndpoint: record.adapterProfile.baseEndpoint,
      customTestPath: record.adapterProfile.testPath,
      onboardingStage: record.onboardingStage,
      status: record.status,
      freeTierStatus: record.freeTierStatus,
      discoveryMetadata: record.discoveryMetadata,
      lastTestedAt: record.lastTestedAt,
      lastLatencyMs: record.lastLatencyMs,
      lastStatusCode: record.lastStatusCode,
      lastCheckMode: record.lastCheckMode,
      lastDiagnostic: record.lastDiagnostic,
      lastResponseSample: record.lastResponseSample,
      errorHistory: record.errorHistory.slice(0, 5),
      callCount: record.callCount,
      successCount: record.successCount,
      errorCount: record.errorCount,
    };
  }

  public updateAdminConfig(
    id: string,
    patch: {
      enabled?: boolean;
      priority?: number;
      fallbackProviderId?: string | null;
      rateLimitPolicy?: Partial<PublicApiRateLimitPolicy>;
      baseEndpoint?: string;
      testPath?: string;
    }
  ): PublicApiIntegrationRecord | null {
    const rec = this.recordById.get(id);
    if (!rec) return null;

    if (typeof patch.enabled === 'boolean') {
      rec.enabled = patch.enabled;
      if (!rec.enabled) {
        rec.status = 'DISABLED';
      } else if (rec.status === 'DISABLED') {
        rec.status =
          rec.authType === 'OAuth' && !rec.hasCredentials
            ? 'NEEDS_OAUTH'
            : (rec.authType === 'apiKey' || rec.authType === 'X-Mashape-Key') &&
              !rec.hasCredentials
            ? 'NEEDS_API_KEY'
            : 'READY_TO_TEST';
      }
    }
    if (typeof patch.priority === 'number' && Number.isFinite(patch.priority)) {
      rec.priority = Math.max(1, Math.min(100, Math.round(patch.priority)));
    }
    if (patch.fallbackProviderId !== undefined) {
      rec.fallbackProviderId = patch.fallbackProviderId || null;
    }
    if (patch.rateLimitPolicy) {
      rec.rateLimitPolicy = {
        requestsPerMinute: Math.max(
          1,
          Math.min(
            300,
            Number(
              patch.rateLimitPolicy.requestsPerMinute ||
                rec.rateLimitPolicy.requestsPerMinute
            )
          )
        ),
        timeoutMs: Math.max(
          1000,
          Math.min(
            30000,
            Number(patch.rateLimitPolicy.timeoutMs || rec.rateLimitPolicy.timeoutMs)
          )
        ),
        maxRetries: Math.max(
          0,
          Math.min(
            3,
            Number(
              patch.rateLimitPolicy.maxRetries ?? rec.rateLimitPolicy.maxRetries
            )
          )
        ),
      };
    }
    if (
      typeof patch.baseEndpoint === 'string' &&
      /^https?:\/\//i.test(patch.baseEndpoint.trim())
    ) {
      rec.adapterProfile.baseEndpoint = patch.baseEndpoint
        .trim()
        .replace(/\/+$/, '');
    }
    if (typeof patch.testPath === 'string') {
      rec.adapterProfile.testPath = patch.testPath.trim();
    }

    rec.updatedAt = new Date().toISOString();
    this.persistOverlay(rec);
    this.saveDiskState();
    return rec;
  }

  public setCategoryEnabled(category: string, enabled: boolean): number {
    if (enabled) {
      this.disabledCategories.delete(category);
    } else {
      this.disabledCategories.add(category);
    }
    let affected = 0;
    const nowIso = new Date().toISOString();
    for (const rec of this.records) {
      if (rec.category !== category) continue;
      affected += 1;
      rec.enabled = enabled;
      rec.status = !enabled
        ? 'DISABLED'
        : rec.authType === 'OAuth' && !rec.hasCredentials
        ? 'NEEDS_OAUTH'
        : (rec.authType === 'apiKey' || rec.authType === 'X-Mashape-Key') &&
          !rec.hasCredentials
        ? 'NEEDS_API_KEY'
        : rec.successCount > 0 &&
          rec.lastStatusCode &&
          rec.lastStatusCode >= 200 &&
          rec.lastStatusCode < 400
        ? 'ACTIVE_TESTED'
        : 'READY_TO_TEST';
      rec.updatedAt = nowIso;
      this.persistOverlay(rec);
    }
    this.saveDiskState();
    return affected;
  }

  public configureCredentials(
    id: string,
    payload: {
      credentialMode: PublicApiIntegrationRecord['credentialMode'];
      paramName: string;
      secretValue?: string;
      username?: string;
      password?: string;
      customHeaders?: Record<string, string>;
    }
  ): PublicApiIntegrationRecord | null {
    const rec = this.recordById.get(id);
    if (!rec) return null;

    const meta = this.vault.setCredential({
      apiId: id,
      credentialMode: payload.credentialMode,
      paramName: payload.paramName || 'X-Api-Key',
      secretValue: payload.secretValue,
      username: payload.username,
      password: payload.password,
      customHeaders: payload.customHeaders,
    });

    rec.hasCredentials = true;
    rec.credentialMode = meta.credentialMode;
    rec.credentialParamName = meta.paramName;
    rec.credentialHint = meta.hint;
    rec.onboardingStage = 'AUTHENTICATE';
    if (
      rec.enabled &&
      (rec.status === 'NEEDS_API_KEY' ||
        rec.status === 'NEEDS_OAUTH' ||
        rec.status === 'DISCOVERED' ||
        rec.status === 'DOCUMENTATION_FOUND')
    ) {
      rec.status = 'READY_TO_TEST';
      rec.lastDiagnostic =
        'Credentials encrypted in server vault; ready to test live endpoint.';
    }
    rec.updatedAt = meta.updatedAt;
    this.persistOverlay(rec);
    this.saveDiskState();
    return rec;
  }

  public clearCredentials(id: string): PublicApiIntegrationRecord | null {
    const rec = this.recordById.get(id);
    if (!rec) return null;
    this.vault.deleteCredential(id);
    const meta = this.vault.getPublicMeta(id, this.envHintById.get(id));
    rec.hasCredentials = meta.hasCredentials;
    rec.credentialHint = meta.hint;
    if (!rec.hasCredentials && rec.enabled) {
      rec.status =
        rec.authType === 'OAuth'
          ? 'NEEDS_OAUTH'
          : rec.authType === 'apiKey' || rec.authType === 'X-Mashape-Key'
          ? 'NEEDS_API_KEY'
          : 'READY_TO_TEST';
      rec.onboardingStage = 'CONFIGURE';
    }
    rec.updatedAt = new Date().toISOString();
    this.persistOverlay(rec);
    this.saveDiskState();
    return rec;
  }

  /**
   * Automatic Documentation & OpenAPI Discovery Inspector.
   */
  public async discoverApiDocs(
    id: string,
    opts?: { skipSave?: boolean }
  ): Promise<{
    record: PublicApiIntegrationRecord;
    diagnostic: string;
  } | null> {
    const rec = this.recordById.get(id);
    if (!rec) return null;
    if (!rec.enabled) {
      rec.status = 'DISABLED';
      return { record: rec, diagnostic: 'API disabled by Admin policy.' };
    }

    const prevStatus = rec.status;
    rec.status = 'TESTING';
    const docRes = await discoverOfficialDocumentation(rec);
    const nowIso = new Date().toISOString();

    rec.discoveryMetadata = docRes.metadata;
    rec.lastTestedAt = nowIso;
    rec.lastLatencyMs = docRes.latencyMs;
    rec.lastStatusCode = docRes.statusCode;
    rec.lastCheckMode = 'doc_discovery';
    rec.lastDiagnostic = docRes.diagnostic;
    rec.updatedAt = nowIso;

    if (docRes.inferredFreeTier) {
      rec.freeTierStatus = docRes.inferredFreeTier;
    }

    if (docRes.metadata.graphqlEndpoint && rec.adapterProfile.adapterType === 'universal') {
      rec.adapterProfile.protocol = 'graphql';
      rec.adapterProfile.defaultMethod = 'POST';
    }

    if (docRes.discontinued) {
      rec.status = 'DISCONTINUED';
      rec.onboardingStage = 'ANALYZE';
      rec.errorHistory = [
        {
          timestamp: nowIso,
          stage: 'ANALYZE' as const,
          code: docRes.statusCode,
          message: docRes.diagnostic,
        },
        ...rec.errorHistory,
      ].slice(0, 5);
    } else if (docRes.blocked) {
      rec.status = 'BLOCKED';
      rec.onboardingStage = 'ANALYZE';
      rec.errorHistory = [
        {
          timestamp: nowIso,
          stage: 'ANALYZE' as const,
          code: docRes.statusCode,
          message: docRes.diagnostic,
        },
        ...rec.errorHistory,
      ].slice(0, 5);
    } else if (prevStatus === 'ACTIVE_TESTED') {
      rec.status = 'ACTIVE_TESTED';
    } else if (rec.authType === 'OAuth' && !rec.hasCredentials) {
      rec.status = 'NEEDS_OAUTH';
      rec.onboardingStage = 'AUTHENTICATE';
    } else if (
      (rec.authType === 'apiKey' || rec.authType === 'X-Mashape-Key') &&
      !rec.hasCredentials
    ) {
      rec.status = 'NEEDS_API_KEY';
      rec.onboardingStage = 'AUTHENTICATE';
    } else if (rec.freeTierStatus === 'verified_free') {
      rec.status = 'FREE_TIER_VERIFIED';
      rec.onboardingStage = 'CONFIGURE';
    } else {
      rec.status = 'DOCUMENTATION_FOUND';
      rec.onboardingStage = 'ANALYZE';
    }

    this.persistOverlay(rec);
    if (!opts?.skipSave) this.saveDiskState();
    return { record: rec, diagnostic: docRes.diagnostic };
  }

  public async testSingleApi(
    id: string,
    opts?: { userConfirmed?: boolean; skipSave?: boolean }
  ): Promise<{
    record: PublicApiIntegrationRecord;
    execution?: PublicApiExecutionResponse;
    diagnostic: string;
  } | null> {
    const rec = this.recordById.get(id);
    if (!rec) return null;
    const nowIso = new Date().toISOString();

    if (!rec.enabled) {
      rec.status = 'DISABLED';
      return { record: rec, diagnostic: 'API disabled by Admin policy.' };
    }

    const cred = this.vault.resolveSecretForServerCall(
      rec.id,
      rec.credentialMode,
      rec.credentialParamName || 'X-Api-Key',
      this.envHintById.get(rec.id)
    );

    const requiresAuth =
      rec.authType === 'apiKey' ||
      rec.authType === 'OAuth' ||
      rec.authType === 'X-Mashape-Key';

    rec.status = 'TESTING';

    // Live execution for No-auth APIs, or configured keyed APIs when user explicitly confirmed test
    if (!requiresAuth || (cred && opts?.userConfirmed)) {
      const execRes = await executeUniversalConnectorCall({
        record: rec,
        request: {
          apiId: rec.id,
          userConfirmed: true,
        },
        credential: cred,
      });

      rec.callCount += 1;
      rec.lastTestedAt = nowIso;
      rec.lastLatencyMs = execRes.latencyMs;
      rec.lastStatusCode = execRes.statusCode;
      rec.lastCheckMode = 'live_call';
      rec.updatedAt = nowIso;

      if (execRes.ok) {
        rec.successCount += 1;
        rec.status = 'ACTIVE_TESTED';
        rec.onboardingStage = 'ACTIVATE';
        rec.lastResponseSample = execRes.rawPreview;
        rec.lastDiagnostic = `Verified live (${execRes.statusCode || 200}, ${execRes.latencyMs}ms)`;
      } else {
        rec.errorCount += 1;
        if (execRes.statusCode === 429) {
          rec.status = 'RATE_LIMITED';
        } else if (execRes.statusCode === 410 || execRes.statusCode === 404) {
          rec.status = 'DISCONTINUED';
        } else {
          rec.status = 'BLOCKED';
        }
        rec.onboardingStage = 'TEST';
        rec.lastDiagnostic = redactSensitiveText(
          execRes.error || 'Live check failed',
          cred
        );
        rec.errorHistory = [
          {
            timestamp: nowIso,
            stage: 'TEST' as const,
            code: execRes.statusCode,
            message: rec.lastDiagnostic,
          },
          ...rec.errorHistory,
        ].slice(0, 5);
      }

      this.persistOverlay(rec);
      if (!opts?.skipSave) this.saveDiskState();
      return { record: rec, execution: execRes, diagnostic: rec.lastDiagnostic };
    }

    // Safe readiness verification for unconfigured or unconfirmed keyed/OAuth APIs
    const probe = await probeEndpointReadiness(rec);
    rec.lastTestedAt = nowIso;
    rec.lastLatencyMs = probe.latencyMs;
    rec.lastStatusCode = probe.statusCode;
    rec.lastCheckMode = 'readiness_probe';
    rec.updatedAt = nowIso;

    if (!probe.reachable) {
      rec.status =
        probe.statusCode === 404 || probe.statusCode === 410
          ? 'DISCONTINUED'
          : 'BLOCKED';
      rec.onboardingStage = 'TEST';
      rec.lastDiagnostic = probe.diagnostic;
      rec.errorHistory = [
        {
          timestamp: nowIso,
          stage: 'TEST' as const,
          code: probe.statusCode,
          message: probe.diagnostic,
        },
        ...rec.errorHistory,
      ].slice(0, 5);
    } else if (rec.authType === 'OAuth' && !cred) {
      rec.status = 'NEEDS_OAUTH';
      rec.onboardingStage = 'AUTHENTICATE';
      rec.lastDiagnostic = `${probe.diagnostic} · Ready, requires OAuth token`;
    } else if (
      (rec.authType === 'apiKey' || rec.authType === 'X-Mashape-Key') &&
      !cred
    ) {
      rec.status = 'NEEDS_API_KEY';
      rec.onboardingStage = 'AUTHENTICATE';
      rec.lastDiagnostic = `${probe.diagnostic} · Ready, waiting for API key`;
    } else {
      rec.status = 'READY_TO_TEST';
      rec.onboardingStage = 'CONFIGURE';
      rec.lastDiagnostic = `${probe.diagnostic} · Credentials present, confirm to run live test`;
    }

    this.persistOverlay(rec);
    if (!opts?.skipSave) this.saveDiskState();
    return { record: rec, diagnostic: rec.lastDiagnostic || 'Checked' };
  }

  public async executeApiRequest(
    req: PublicApiExecutionRequest
  ): Promise<PublicApiExecutionResponse> {
    const rec = this.recordById.get(req.apiId);
    if (!rec) {
      return {
        ok: false,
        apiId: req.apiId,
        apiName: 'Unknown API',
        category: 'Unknown',
        latencyMs: 0,
        error: `Public API "${req.apiId}" not found in registry.`,
      };
    }

    const cred = this.vault.resolveSecretForServerCall(
      rec.id,
      rec.credentialMode,
      rec.credentialParamName || 'X-Api-Key',
      this.envHintById.get(rec.id)
    );

    const out = await executeUniversalConnectorCall({
      record: rec,
      request: req,
      credential: cred,
    });

    if (!out.requiresConfirmation) {
      const nowIso = new Date().toISOString();
      rec.callCount += 1;
      rec.lastTestedAt = nowIso;
      rec.lastLatencyMs = out.latencyMs;
      rec.lastStatusCode = out.statusCode;
      rec.lastCheckMode = 'single_call';
      rec.updatedAt = nowIso;

      if (out.ok) {
        rec.successCount += 1;
        rec.status = 'ACTIVE_TESTED';
        rec.onboardingStage = 'MONITOR';
        rec.lastResponseSample = out.rawPreview;
        rec.lastDiagnostic = `Executed cleanly (${out.statusCode || 200}, ${out.latencyMs}ms)`;
      } else {
        rec.errorCount += 1;
        if (out.statusCode === 429) rec.status = 'RATE_LIMITED';
        else if (out.statusCode === 410) rec.status = 'DISCONTINUED';
        rec.lastDiagnostic = redactSensitiveText(
          out.error || 'Execution error',
          cred
        );
        rec.errorHistory = [
          {
            timestamp: nowIso,
            stage: 'MONITOR' as const,
            code: out.statusCode,
            message: rec.lastDiagnostic,
          },
          ...rec.errorHistory,
        ].slice(0, 5);

        if (rec.fallbackProviderId && this.recordById.has(rec.fallbackProviderId)) {
          const fb = this.recordById.get(rec.fallbackProviderId)!;
          if (fb.enabled && fb.authType === 'No') {
            const fbOut = await executeUniversalConnectorCall({
              record: fb,
              request: { ...req, apiId: fb.id },
              credential: null,
            });
            if (fbOut.ok) {
              this.persistOverlay(rec);
              this.saveDiskState();
              return {
                ...fbOut,
                validationNote: `Automatic fallback from ${rec.name} to ${fb.name} succeeded.`,
              };
            }
          }
        }
      }
      this.persistOverlay(rec);
      this.saveDiskState();
    }

    return out;
  }

  public startBatchTest(opts: {
    mode:
      | 'doc_discovery'
      | 'no_auth_live'
      | 'keyed_readiness'
      | 'full_sweep'
      | 'retry_failed';
    category?: string;
    source?: string;
    limit?: number;
  }): PublicApiBatchTestState {
    if (this.batchState.running && this.batchAbort) {
      this.batchAbort.abort();
    }

    const targets = this.records.filter((r) => {
      if (!r.enabled) return false;
      if (opts.category && opts.category !== 'ALL' && r.category !== opts.category) {
        return false;
      }
      if (opts.source && opts.source !== 'ALL' && !this.matchesSourceFilter(r, opts.source)) {
        return false;
      }
      if (opts.mode === 'doc_discovery') return !r.discoveryMetadata;
      if (opts.mode === 'no_auth_live') return r.authType === 'No';
      if (opts.mode === 'keyed_readiness') return r.authType !== 'No';
      if (opts.mode === 'retry_failed') {
        return (
          r.status === 'BLOCKED' ||
          r.status === 'RATE_LIMITED' ||
          r.status === 'DISCONTINUED'
        );
      }
      return true;
    });

    targets.sort((a, b) => {
      if (a.adapterProfile.adapterType !== b.adapterProfile.adapterType) {
        return a.adapterProfile.adapterType === 'provider_specific' ? -1 : 1;
      }
      return b.priority - a.priority;
    });

    const capped =
      typeof opts.limit === 'number' && opts.limit > 0
        ? targets.slice(0, Math.min(targets.length, opts.limit))
        : targets;

    this.batchAbort = new AbortController();
    const jobId = `batch_${Date.now()}`;
    this.batchState = {
      running: true,
      jobId,
      mode: opts.mode,
      categoryFilter: opts.category || null,
      sourceFilter: opts.source || null,
      startedAt: new Date().toISOString(),
      completedAt: null,
      processed: 0,
      total: capped.length,
      activeTested: 0,
      readinessVerified: 0,
      documentationFound: 0,
      freeTierVerified: 0,
      needsKey: 0,
      needsOAuth: 0,
      rateLimited: 0,
      blockedOrDead: 0,
      discontinued: 0,
    };

    const signal = this.batchAbort.signal;

    void (async () => {
      const concurrency = opts.mode === 'doc_discovery' ? 6 : 8;
      let cursor = 0;

      const worker = async () => {
        while (!signal.aborted && cursor < capped.length) {
          const idx = cursor;
          cursor += 1;
          const target = capped[idx];
          try {
            const out =
              opts.mode === 'doc_discovery'
                ? await this.discoverApiDocs(target.id, { skipSave: true })
                : await this.testSingleApi(target.id, {
                    userConfirmed: false,
                    skipSave: true,
                  });
            const st = out?.record.status || target.status;
            this.batchState.processed += 1;
            this.batchState.lastApiTested = `${target.name} (${st})`;
            if (st === 'ACTIVE_TESTED') this.batchState.activeTested += 1;
            else if (st === 'READY_TO_TEST') this.batchState.readinessVerified += 1;
            else if (st === 'DOCUMENTATION_FOUND') this.batchState.documentationFound += 1;
            else if (st === 'FREE_TIER_VERIFIED') this.batchState.freeTierVerified += 1;
            else if (st === 'NEEDS_API_KEY') this.batchState.needsKey += 1;
            else if (st === 'NEEDS_OAUTH') this.batchState.needsOAuth += 1;
            else if (st === 'RATE_LIMITED') this.batchState.rateLimited += 1;
            else if (st === 'DISCONTINUED') {
              this.batchState.discontinued += 1;
              this.batchState.blockedOrDead += 1;
            } else if (st === 'BLOCKED') this.batchState.blockedOrDead += 1;
          } catch {
            this.batchState.processed += 1;
            this.batchState.blockedOrDead += 1;
          }

          if (this.batchState.processed % 20 === 0) {
            this.saveDiskState();
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(concurrency, Math.max(1, capped.length)) },
          () => worker()
        )
      );

      this.batchState.running = false;
      this.batchState.completedAt = new Date().toISOString();
      this.saveDiskState();
    })();

    return this.batchState;
  }

  public stopBatchTest(): PublicApiBatchTestState {
    if (this.batchAbort) {
      this.batchAbort.abort();
    }
    this.batchState.running = false;
    this.batchState.completedAt = new Date().toISOString();
    this.saveDiskState();
    return this.batchState;
  }

  public getBatchStatus(): PublicApiBatchTestState {
    return this.batchState;
  }

  public getCoverageReport(): PublicApiCoverageReport {
    const byCat = new Map<string, PublicApiCategoryCoverage>();
    let providerSpecificAdapters = 0;
    let universalAdapters = 0;
    let discoveredStatusCount = 0;
    let documentationFound = 0;
    let needsApiKey = 0;
    let needsOAuth = 0;
    let freeTierVerified = 0;
    let readyToTest = 0;
    let testing = 0;
    let activeTested = 0;
    let rateLimited = 0;
    let blocked = 0;
    let discontinued = 0;
    let disabledByAdmin = 0;
    let credentialsConfigured = 0;
    let withOpenApiSpec = 0;

    let verifiedFree = 0;
    let freemium = 0;
    let paidOnly = 0;
    let unverified = 0;

    let uploaded436 = 0;
    let uploadedNamesIndex = 0;
    let apiLayerFeatured = 0;
    let mergedUploadedUnique = 0;
    let upstreamTotal = 0;
    let runtimeImported = 0;

    for (const r of this.records) {
      if (r.adapterProfile.adapterType === 'provider_specific') {
        providerSpecificAdapters += 1;
      } else {
        universalAdapters += 1;
      }

      if (r.hasCredentials) credentialsConfigured += 1;
      if (r.discoveryMetadata?.openApiUrl) withOpenApiSpec += 1;

      if (r.freeTierStatus === 'verified_free') verifiedFree += 1;
      else if (r.freeTierStatus === 'freemium') freemium += 1;
      else if (r.freeTierStatus === 'paid_only') paidOnly += 1;
      else unverified += 1;

      if (r.catalogSources.includes('uploaded_436')) uploaded436 += 1;
      if (r.catalogSources.includes('uploaded_names_index')) uploadedNamesIndex += 1;
      if (r.catalogSources.includes('apilayer_featured')) apiLayerFeatured += 1;
      if (
        r.catalogSources.includes('uploaded_436') ||
        r.catalogSources.includes('apilayer_featured')
      ) {
        mergedUploadedUnique += 1;
      }
      if (r.catalogSources.includes('upstream_catalog')) upstreamTotal += 1;
      if (r.catalogSources.includes('runtime_imported')) runtimeImported += 1;

      let catRow = byCat.get(r.category);
      if (!catRow) {
        catRow = {
          category: r.category,
          total: 0,
          enabled: !this.disabledCategories.has(r.category),
          activeTested: 0,
          readinessVerified: 0,
          needsKey: 0,
          needsOAuth: 0,
          rateLimited: 0,
          blockedOrDead: 0,
          disabled: 0,
          documentationFound: 0,
          freeTierVerified: 0,
          discontinued: 0,
        };
        byCat.set(r.category, catRow);
      }

      catRow.total += 1;
      switch (r.status) {
        case 'ACTIVE_TESTED':
          activeTested += 1;
          catRow.activeTested += 1;
          break;
        case 'READY_TO_TEST':
          readyToTest += 1;
          catRow.readinessVerified += 1;
          break;
        case 'DOCUMENTATION_FOUND':
          documentationFound += 1;
          catRow.documentationFound = (catRow.documentationFound || 0) + 1;
          catRow.readinessVerified += 1;
          break;
        case 'FREE_TIER_VERIFIED':
          freeTierVerified += 1;
          catRow.freeTierVerified = (catRow.freeTierVerified || 0) + 1;
          catRow.readinessVerified += 1;
          break;
        case 'DISCOVERED':
          discoveredStatusCount += 1;
          break;
        case 'TESTING':
          testing += 1;
          break;
        case 'NEEDS_API_KEY':
          needsApiKey += 1;
          catRow.needsKey += 1;
          break;
        case 'NEEDS_OAUTH':
          needsOAuth += 1;
          catRow.needsOAuth += 1;
          break;
        case 'RATE_LIMITED':
          rateLimited += 1;
          catRow.rateLimited += 1;
          break;
        case 'BLOCKED':
          blocked += 1;
          catRow.blockedOrDead += 1;
          break;
        case 'DISCONTINUED':
          discontinued += 1;
          catRow.discontinued = (catRow.discontinued || 0) + 1;
          catRow.blockedOrDead += 1;
          break;
        case 'DISABLED':
          disabledByAdmin += 1;
          catRow.disabled += 1;
          break;
      }
    }

    const categories = Array.from(byCat.values()).sort((a, b) =>
      a.category.localeCompare(b.category)
    );

    const webhooksRegistered = Object.values(this.webhooks).reduce(
      (sum, arr) => sum + arr.length,
      0
    );

    const readinessVerified = readyToTest + documentationFound + freeTierVerified;

    return {
      generatedAt: new Date().toISOString(),
      catalogMeta: this.catalogMeta,
      totals: {
        discovered: this.records.length,
        adaptersCreated: this.records.length,
        providerSpecificAdapters,
        universalAdapters,
        activeTested,
        readinessVerified,
        waitingForApiKey: needsApiKey,
        requiringOAuth: needsOAuth,
        rateLimited,
        blockedOrDead: blocked + discontinued,
        disabledByAdmin,
        credentialsConfigured,
        webhooksRegistered,
        discoveredStatusCount,
        documentationFound,
        needsApiKey,
        needsOAuth,
        freeTierVerified,
        readyToTest,
        testing,
        blocked,
        discontinued,
        withOpenApiSpec,
      },
      freeTierBreakdown: {
        verifiedFree,
        freemium,
        paidOnly,
        unverified,
      },
      catalogBreakdown: {
        uploaded436,
        uploadedNamesIndex,
        apiLayerFeatured,
        mergedUploadedUnique,
        upstreamTotal,
        runtimeImported,
        dedupedOverlaps: this.catalogMeta.dedupedOverlapsCount || 0,
      },
      categories,
    };
  }

  public recordWebhookEvent(
    apiId: string,
    headers: Record<string, string>,
    payload: unknown
  ) {
    const existing = this.webhooks[apiId] || [];
    const entry = {
      id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      receivedAt: new Date().toISOString(),
      headers,
      payload,
    };
    this.webhooks[apiId] = [entry, ...existing].slice(0, 20);
    this.saveDiskState();
    return entry;
  }

  public getWebhookEvents(apiId: string) {
    return this.webhooks[apiId] || [];
  }

  /**
   * AI Registry Search across all merged public APIs (uploaded 436+11 + full upstream).
   */
  public searchRegistryForAi(
    query: string,
    limit = 8
  ): Array<{
    record: PublicApiIntegrationRecord;
    score: number;
    matchReason: string;
  }> {
    const clean = String(query || '').toLowerCase().trim();
    if (!clean) return [];
    const stopWords = new Set([
      'the',
      'and',
      'for',
      'with',
      'from',
      'what',
      'show',
      'tell',
      'find',
      'check',
      'give',
      'get',
      'using',
      'apis',
      'api',
      'use',
      'live',
      'current',
      'today',
      'please',
      'about',
      'can',
      'you',
      'how',
      'are',
      'is',
      'in',
      'of',
      'to',
      'a',
    ]);
    const tokens = Array.from(
      new Set(
        clean
          .split(/[^a-z0-9.+-]+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 2 && !stopWords.has(t))
      )
    );

    const expansions: Record<string, string[]> = {
      weather: ['weather', 'forecast', 'open-meteo', 'wttr', 'weatherstack'],
      forecast: ['weather', 'open-meteo', 'wttr'],
      bitcoin: ['coingecko', 'coincap', 'cryptocurrency', 'crypto'],
      crypto: ['coingecko', 'coincap', 'cryptocurrency'],
      stock: ['marketstack', 'alpha vantage', 'stock market', 'market'],
      market: ['marketstack', 'alpha vantage', 'coingecko'],
      currency: ['currency-api', 'exchangerate-api', 'frankfurter', 'vatcomply', 'currency exchange'],
      exchange: ['currency-api', 'exchangerate-api', 'frankfurter', 'currency'],
      usd: ['currency-api', 'exchangerate-api', 'currency'],
      bdt: ['currency-api', 'exchangerate-api', 'currency'],
      book: ['open library', 'gutendex', 'books'],
      books: ['open library', 'gutendex', 'books'],
      anime: ['anilist', 'jikan', 'studio ghibli', 'anime'],
      movie: ['tvmaze', 'movies'],
      movies: ['tvmaze', 'movies'],
      news: ['hacker news', 'hackernews', 'spaceflight', 'newsapi', 'news'],
      tech: ['hacker news', 'hackernews', 'github', 'spaceflight'],
      hacker: ['hacker news', 'hackernews'],
      space: ['spacex', 'nasa', 'spaceflight'],
      spacex: ['spacex'],
      nasa: ['nasa'],
      country: ['rest countries', 'countries'],
      countries: ['rest countries', 'countries'],
      holiday: ['nager.date', 'non-working days', 'holidays'],
      holidays: ['nager.date', 'non-working days', 'holidays'],
      pokemon: ['pokeapi', 'pokéapi'],
      joke: ['jokeapi', 'chuck norris', 'icanhazdadjoke'],
      advice: ['advice slip'],
      cat: ['cat facts', 'meowfacts'],
      dog: ['dog facts', 'dogs', 'randomdog'],
      axolotl: ['axolotl'],
      food: ['themealdb', 'open food facts'],
      recipe: ['themealdb', 'open food facts'],
      dictionary: ['free dictionary', 'dictionaries'],
      define: ['free dictionary', 'dictionaries'],
      meaning: ['free dictionary', 'dictionaries'],
      earthquake: ['usgs earthquake'],
      nobel: ['nobel prize'],
      paper: ['arxiv', 'open library'],
      papers: ['arxiv'],
      research: ['arxiv', 'wikipedia', 'open library'],
      art: ['art institute', 'metropolitan museum'],
      music: ['musicbrainz'],
      github: ['github'],
      repo: ['github'],
      wikipedia: ['wikipedia'],
      ip: ['ipify', 'ipstack'],
      geolocation: ['ipstack', 'geocoding'],
      flight: ['aviationstack'],
      phone: ['numverify'],
      email: ['mailboxlayer'],
      serp: ['zenserp'],
    };

    const expandedTokens = new Set<string>(tokens);
    for (const t of tokens) {
      const extra = expansions[t];
      if (extra) extra.forEach((e) => expandedTokens.add(e));
    }

    const escRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokenRegexes = Array.from(expandedTokens).map((tok) => ({
      tok,
      re: new RegExp(`(?:^|[^a-z0-9])${escRegex(tok)}(?:$|[^a-z0-9])`, 'i'),
    }));

    const scored: Array<{
      record: PublicApiIntegrationRecord;
      score: number;
      matchReason: string;
    }> = [];

    for (const r of this.records) {
      if (
        !r.enabled ||
        r.status === 'BLOCKED' ||
        r.status === 'DISCONTINUED' ||
        r.status === 'DISABLED'
      ) {
        continue;
      }
      const hayName = r.name.toLowerCase();
      const hayCat = r.category.toLowerCase();
      const hayDesc = r.description.toLowerCase();
      let score = 0;
      const matched: string[] = [];
      let nameHits = 0;

      // Exact provider name mentioned directly in the user prompt
      if (hayName.length >= 3 && new RegExp(`(?:^|[^a-z0-9])${escRegex(hayName)}(?:$|[^a-z0-9])`, 'i').test(clean)) {
        score += 60;
        matched.push(`explicit:${r.name}`);
      }

      for (const { tok, re } of tokenRegexes) {
        if (hayName === tok || re.test(hayName)) {
          if (nameHits < 2) score += hayName === tok ? 45 : 32;
          nameHits += 1;
          matched.push(`name:${tok}`);
        } else if (re.test(hayCat)) {
          if (matched.filter((m) => m.startsWith('cat:')).length < 2) score += 20;
          matched.push(`cat:${tok}`);
        } else if (re.test(hayDesc)) {
          if (matched.filter((m) => m.startsWith('desc:')).length < 2) score += 11;
          matched.push(`desc:${tok}`);
        }
      }

      if (score === 0) continue;

      if (r.adapterProfile.adapterType === 'provider_specific') score += 45;
      if (r.status === 'ACTIVE_TESTED') score += 22;
      if (r.freeTierStatus === 'verified_free') score += 14;
      if (r.authType === 'No') {
        score += 42;
      } else if (r.hasCredentials) {
        score += 24;
      } else {
        score -= 18;
      }
      score += Math.round(r.priority * 0.15);

      scored.push({
        record: r,
        score,
        matchReason: Array.from(new Set(matched)).slice(0, 3).join(', '),
      });
    }

    scored.sort((a, b) => b.score - a.score);

    const picked: typeof scored = [];
    const pickedIds = new Set<string>();
    const seenNames = new Set<string>();
    const seenCats = new Map<string, number>();

    for (const item of scored) {
      const normName = item.record.name.trim().toLowerCase();
      if (seenNames.has(normName)) continue;
      if (seenCats.has(item.record.category)) continue;
      picked.push(item);
      pickedIds.add(item.record.id);
      seenNames.add(normName);
      seenCats.set(item.record.category, 1);
      if (picked.length >= limit) break;
    }

    if (picked.length < limit) {
      for (const item of scored) {
        if (pickedIds.has(item.record.id)) continue;
        const normName = item.record.name.trim().toLowerCase();
        if (seenNames.has(normName)) continue;
        const count = seenCats.get(item.record.category) || 0;
        if (count >= 2 && picked.length < limit - 1) continue;
        picked.push(item);
        pickedIds.add(item.record.id);
        seenNames.add(normName);
        seenCats.set(item.record.category, count + 1);
        if (picked.length >= limit) break;
      }
    }

    return picked;
  }

  public async orchestrateWithAi(params: {
    query: string;
    confirmedApiIds?: string[];
    maxApis?: number;
  }): Promise<PublicApiAiOrchestrateResponse> {
    const t0 = Date.now();
    const query = String(params.query || '').trim();
    const maxApis = Math.min(5, Math.max(1, Number(params.maxApis || 3)));
    const confirmedSet = new Set(params.confirmedApiIds || []);

    const candidates = this.searchRegistryForAi(query, maxApis + 4);
    const chosen = candidates.slice(0, maxApis);

    const executedCalls: PublicApiExecutionResponse[] = [];
    const pendingConfirmations: PublicApiPendingConfirmation[] = [];

    await Promise.all(
      chosen.map(async ({ record }) => {
        const needsConfirm = record.authType !== 'No' || record.paidTierSuspected;
        if (needsConfirm && !confirmedSet.has(record.id)) {
          pendingConfirmations.push({
            apiId: record.id,
            apiName: record.name,
            category: record.category,
            authType: record.authType,
            method: record.adapterProfile.defaultMethod,
            path: record.adapterProfile.testPath || '/',
            queryParams: record.adapterProfile.defaultQueryParams || {},
            reason:
              record.authType !== 'No'
                ? `${record.name} uses ${record.authType} authentication (${
                    record.hasCredentials
                      ? 'vault key configured'
                      : 'requires key in Encrypted Vault'
                  }).`
                : `${record.name} may have paid tier usage limits.`,
            paidTierSuspected: record.paidTierSuspected,
          });
          return;
        }

        const result = await this.executeApiRequest({
          apiId: record.id,
          userConfirmed: confirmedSet.has(record.id),
        });
        executedCalls.push(result);
      })
    );

    const successfulPayloads = executedCalls.filter((c) => c.ok);
    let answer = '';
    let providerUsed: 'gemini' | 'deterministic_synthesis' =
      'deterministic_synthesis';

    const quota = this.scheduler.getQuotaStatus();
    const hasGemini =
      Boolean(String(process.env.GEMINI_API_KEY || '').trim()) && !quota.limited;

    if (hasGemini && (successfulPayloads.length > 0 || chosen.length > 0)) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const ai = createAiClient();
        const contextBlocks = successfulPayloads.map((c) =>
          wrapUntrustedContext(
            `${c.apiName} (${c.category})`,
            JSON.stringify(c.data).slice(0, 3500)
          )
        );
        const prompt = `User Request: ${query}

Selected Public APIs:
${chosen
  .map(
    (c) =>
      `- ${c.record.name} [${c.record.category}] (${c.record.authType}, freeTier=${c.record.freeTierStatus}): ${c.record.officialUrl}`
  )
  .join('\n')}

Verified Live API Outputs:
${
  contextBlocks.length > 0
    ? contextBlocks.join('\n\n')
    : 'No live read-only no-auth outputs executed yet.'
}

${
  pendingConfirmations.length > 0
    ? `Pending User Confirmation Needed For: ${pendingConfirmations
        .map((p) => `${p.apiName} (${p.authType})`)
        .join(', ')}`
    : ''
}

Provide a clear, accurate answer citing the exact API names and values returned. Never fabricate values not present in the API payloads.`;

        const resp = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
          }),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('Gemini synthesis timeout')),
              7000
            );
          }),
        ]);
        if (timer) clearTimeout(timer);
        if (resp.text && resp.text.trim()) {
          answer = resp.text.trim();
          providerUsed = 'gemini';
          this.scheduler.resetQuotaOnSuccess('gemini-4-hydrogen');
        }
      } catch (err) {
        if (timer) clearTimeout(timer);
        this.scheduler.recordGeminiError(err, 'gemini-4-hydrogen');
      }
    }

    if (!answer) {
      if (successfulPayloads.length > 0) {
        answer = successfulPayloads
          .map(
            (c) =>
              `${c.apiName} (${c.category} · ${c.latencyMs}ms): ${
                c.rawPreview || JSON.stringify(c.data).slice(0, 220)
              }`
          )
          .join('\n\n');
      } else if (pendingConfirmations.length > 0) {
        answer = `Matched ${chosen.length} APIs (${pendingConfirmations
          .map((p) => `${p.apiName} [${p.authType}]`)
          .join(
            ', '
          )}). Confirm execution or configure credentials in the Encrypted Server Vault to run them.`;
      } else {
        answer = `Found ${chosen.length} matching Public APIs in the registry, but none returned live data yet. Inspect the selected APIs to customize parameters or add credentials.`;
      }
    }

    return {
      ok: true,
      query,
      answer,
      selectedApis: chosen.map(({ record, matchReason }) => ({
        id: record.id,
        name: record.name,
        category: record.category,
        authType: record.authType,
        status: record.status,
        freeTierStatus: record.freeTierStatus,
        officialUrl: record.officialUrl,
        reason: matchReason,
      })),
      executedCalls,
      pendingConfirmations,
      providerUsed,
      durationMs: Date.now() - t0,
    };
  }

  private checkCallerRateLimit(req: Request, maxPerMin = 90): boolean {
    const ip = req.ip || 'local';
    const now = Date.now();
    const bucket = (this.apiCallerBuckets.get(ip) || []).filter(
      (ts) => now - ts < 60_000
    );
    if (bucket.length >= maxPerMin) return false;
    bucket.push(now);
    this.apiCallerBuckets.set(ip, bucket);
    return true;
  }

  public getRouter(): Router {
    const router = Router();

    router.get('/', (req: Request, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const category =
        typeof req.query.category === 'string' ? req.query.category : 'ALL';
      const auth = typeof req.query.auth === 'string' ? req.query.auth : 'ALL';
      const status =
        typeof req.query.status === 'string' ? req.query.status : 'ALL';
      const source =
        typeof req.query.source === 'string' ? req.query.source : 'ALL';
      const freeTier =
        typeof req.query.freeTier === 'string' ? req.query.freeTier : 'ALL';
      const adapterType =
        typeof req.query.adapterType === 'string'
          ? req.query.adapterType
          : 'ALL';
      const onlyConfigured = req.query.onlyConfigured === 'true';
      const page = Number(req.query.page || 1);
      const limit = Number(req.query.limit || 30);

      res.json({
        ...this.queryCatalog({
          q,
          category,
          auth,
          status,
          source,
          freeTier,
          adapterType,
          onlyConfigured,
          page,
          limit,
        }),
        meta: this.catalogMeta,
      });
    });

    router.get('/report', (_req: Request, res: Response) => {
      res.json(this.getCoverageReport());
    });

    router.post('/sync', async (_req: Request, res: Response) => {
      const result = await this.syncFromGitHub();
      res.json(result);
    });

    router.post('/import', (req: Request, res: Response) => {
      if (!this.checkCallerRateLimit(req, 30)) {
        res.status(429).json({ ok: false, error: 'Too many import requests.' });
        return;
      }
      const body = (req.body || {}) as PublicApiRuntimeImportRequest;
      if (!body.rawText || !String(body.rawText).trim()) {
        res
          .status(400)
          .json({ ok: false, error: 'rawText payload is required.' });
        return;
      }
      const result = this.importRuntimeCatalog(body);
      res.status(result.ok ? 200 : 400).json(result);
    });

    router.get('/test/status', (_req: Request, res: Response) => {
      res.json({ state: this.batchState });
    });

    router.post('/test/batch', (req: Request, res: Response) => {
      if (!this.checkCallerRateLimit(req, 30)) {
        res
          .status(429)
          .json({ ok: false, error: 'Too many batch start requests.' });
        return;
      }
      const body = (req.body || {}) as {
        mode?: PublicApiBatchTestState['mode'];
        category?: string;
        source?: string;
        limit?: number;
      };
      const mode = body.mode || 'no_auth_live';
      const state = this.startBatchTest({
        mode,
        category: body.category,
        source: body.source,
        limit: body.limit,
      });
      res.status(202).json({ ok: true, state });
    });

    router.post('/test/stop', (_req: Request, res: Response) => {
      res.json({ ok: true, state: this.stopBatchTest() });
    });

    router.post('/execute', async (req: Request, res: Response) => {
      if (!this.checkCallerRateLimit(req, 90)) {
        res.status(429).json({ ok: false, error: 'Execution rate limit hit.' });
        return;
      }
      const body = (req.body || {}) as PublicApiExecutionRequest;
      if (!body.apiId) {
        res.status(400).json({ ok: false, error: 'apiId is required.' });
        return;
      }
      const result = await this.executeApiRequest(body);
      res.json(result);
    });

    router.post('/ai/orchestrate', async (req: Request, res: Response) => {
      if (!this.checkCallerRateLimit(req, 45)) {
        res
          .status(429)
          .json({ ok: false, error: 'AI orchestration rate limit hit.' });
        return;
      }
      const body = (req.body || {}) as {
        query?: string;
        confirmedApiIds?: string[];
        maxApis?: number;
      };
      if (!body.query || !String(body.query).trim()) {
        res.status(400).json({ ok: false, error: 'query is required.' });
        return;
      }
      const out = await this.orchestrateWithAi({
        query: body.query,
        confirmedApiIds: body.confirmedApiIds,
        maxApis: body.maxApis,
      });
      res.json(out);
    });

    router.patch('/categories/:category/admin', (req: Request, res: Response) => {
      const category = decodeURIComponent(req.params.category);
      const enabled = Boolean(
        (req.body as { enabled?: boolean })?.enabled ?? true
      );
      const affected = this.setCategoryEnabled(category, enabled);
      res.json({ ok: true, category, enabled, affected });
    });

    router.get('/webhooks/:apiId', (req: Request, res: Response) => {
      res.json({ events: this.getWebhookEvents(req.params.apiId) });
    });

    router.post('/webhooks/:apiId', (req: Request, res: Response) => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (
          typeof v === 'string' &&
          !k.toLowerCase().includes('authorization') &&
          !k.toLowerCase().includes('x-api-key')
        ) {
          headers[k] = v;
        }
      }
      const entry = this.recordWebhookEvent(req.params.apiId, headers, req.body);
      res.status(201).json({ ok: true, event: entry });
    });

    router.get('/:id', (req: Request, res: Response) => {
      const record = this.getRecord(req.params.id);
      if (!record) {
        res.status(404).json({ error: 'API record not found.' });
        return;
      }
      res.json({
        record,
        vaultMeta: this.vault.getPublicMeta(
          record.id,
          this.envHintById.get(record.id)
        ),
        webhookEvents: this.getWebhookEvents(record.id),
      });
    });

    router.patch('/:id/admin', (req: Request, res: Response) => {
      const updated = this.updateAdminConfig(req.params.id, req.body || {});
      if (!updated) {
        res.status(404).json({ error: 'API record not found.' });
        return;
      }
      res.json({ ok: true, record: updated });
    });

    router.post('/:id/credentials', (req: Request, res: Response) => {
      const body = (req.body || {}) as {
        credentialMode?: PublicApiIntegrationRecord['credentialMode'];
        paramName?: string;
        secretValue?: string;
        username?: string;
        password?: string;
        customHeaders?: Record<string, string>;
      };
      const updated = this.configureCredentials(req.params.id, {
        credentialMode: body.credentialMode || 'apiKey_header',
        paramName: body.paramName || 'X-Api-Key',
        secretValue: body.secretValue,
        username: body.username,
        password: body.password,
        customHeaders: body.customHeaders,
      });
      if (!updated) {
        res.status(404).json({ error: 'API record not found.' });
        return;
      }
      res.json({
        ok: true,
        record: updated,
        vaultMeta: this.vault.getPublicMeta(
          updated.id,
          this.envHintById.get(updated.id)
        ),
      });
    });

    router.delete('/:id/credentials', (req: Request, res: Response) => {
      const updated = this.clearCredentials(req.params.id);
      if (!updated) {
        res.status(404).json({ error: 'API record not found.' });
        return;
      }
      res.json({ ok: true, record: updated });
    });

    router.post('/:id/discover', async (req: Request, res: Response) => {
      if (!this.checkCallerRateLimit(req, 60)) {
        res
          .status(429)
          .json({ ok: false, error: 'Documentation discovery rate limit hit.' });
        return;
      }
      const out = await this.discoverApiDocs(req.params.id);
      if (!out) {
        res.status(404).json({ error: 'API record not found.' });
        return;
      }
      res.json({ ok: true, ...out });
    });

    router.post('/:id/test', async (req: Request, res: Response) => {
      if (!this.checkCallerRateLimit(req, 60)) {
        res.status(429).json({ ok: false, error: 'API test rate limit hit.' });
        return;
      }
      const userConfirmed = Boolean(
        (req.body as { userConfirmed?: boolean })?.userConfirmed
      );
      const out = await this.testSingleApi(req.params.id, { userConfirmed });
      if (!out) {
        res.status(404).json({ error: 'API record not found.' });
        return;
      }
      res.json({ ok: true, ...out });
    });

    return router;
  }
}
