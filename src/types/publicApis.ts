export type PublicApiAuthType =
  | 'No'
  | 'apiKey'
  | 'OAuth'
  | 'X-Mashape-Key'
  | 'User-Agent';

export type PublicApiCorsPolicy = 'Yes' | 'No' | 'Unknown';

export type PublicApiHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type PublicApiProtocol = 'rest' | 'graphql' | 'xml' | 'webhook';

export type PublicApiAdapterType = 'universal' | 'provider_specific';

export type PublicApiOnboardingStage =
  | 'DISCOVER'
  | 'IMPORT'
  | 'ANALYZE'
  | 'CONFIGURE'
  | 'AUTHENTICATE'
  | 'TEST'
  | 'ACTIVATE'
  | 'MONITOR';

export type PublicApiStatus =
  | 'DISCOVERED'
  | 'DOCUMENTATION_FOUND'
  | 'NEEDS_API_KEY'
  | 'NEEDS_OAUTH'
  | 'FREE_TIER_VERIFIED'
  | 'READY_TO_TEST'
  | 'TESTING'
  | 'ACTIVE_TESTED'
  | 'RATE_LIMITED'
  | 'BLOCKED'
  | 'DISCONTINUED'
  | 'DISABLED';

export type PublicApiFreeTierStatus =
  | 'verified_free'
  | 'freemium'
  | 'paid_only'
  | 'unverified';

export type PublicApiCatalogSourceTag =
  | 'uploaded_436'
  | 'uploaded_names_index'
  | 'apilayer_featured'
  | 'upstream_catalog'
  | 'runtime_imported';

export interface PublicApiSourceRef {
  sourceFile: string;
  entryNumber?: string;
  sourceLine?: number;
  rawCategory?: string;
  originalName: string;
  originalUrl: string;
}

export interface PublicApiDiscoveryMetadata {
  discoveredAt: string;
  docsReachable: boolean;
  docsStatusCode?: number;
  openApiUrl?: string;
  openApiPathsCount?: number;
  graphqlEndpoint?: string;
  authHeaderHints?: string[];
  rateLimitHint?: string;
  pricingHint?: string;
  freeTierSignals?: string[];
  pageTitle?: string;
  note?: string;
}

export type PublicApiCredentialMode =
  | 'none'
  | 'apiKey_header'
  | 'apiKey_query'
  | 'bearer'
  | 'basic'
  | 'oauth2_token'
  | 'custom_headers';

export type PublicApiPaginationMode = 'none' | 'page' | 'offset' | 'cursor' | 'next_url';

export interface PublicApiAdapterProfile {
  protocol: PublicApiProtocol;
  adapterType: PublicApiAdapterType;
  adapterId: string;
  baseEndpoint: string;
  testPath: string;
  supportedMethods: PublicApiHttpMethod[];
  defaultMethod: PublicApiHttpMethod;
  defaultQueryParams?: Record<string, string>;
  defaultHeaders?: Record<string, string>;
  sampleGraphqlQuery?: string;
  pagination: PublicApiPaginationMode;
  supportsWebhooks: boolean;
  responseFormat: 'json' | 'xml' | 'text' | 'html_docs';
  queryParamMapping?: string;
  notes?: string;
}

export interface PublicApiErrorEntry {
  timestamp: string;
  stage: PublicApiOnboardingStage;
  code?: number | string;
  message: string;
}

export interface PublicApiRateLimitPolicy {
  requestsPerMinute: number;
  timeoutMs: number;
  maxRetries: number;
}

export interface PublicApiIntegrationRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  officialUrl: string;
  docsUrl: string;
  authType: PublicApiAuthType;
  httpsSupported: boolean;
  corsPolicy: PublicApiCorsPolicy;
  catalogSources: PublicApiCatalogSourceTag[];
  sourceRefs: PublicApiSourceRef[];
  extractNumber?: string;
  freeTierStatus: PublicApiFreeTierStatus;
  discoveryMetadata?: PublicApiDiscoveryMetadata;
  adapterProfile: PublicApiAdapterProfile;
  onboardingStage: PublicApiOnboardingStage;
  status: PublicApiStatus;
  enabled: boolean;
  priority: number;
  fallbackProviderId: string | null;
  rateLimitPolicy: PublicApiRateLimitPolicy;
  hasCredentials: boolean;
  credentialMode: PublicApiCredentialMode;
  credentialParamName?: string;
  credentialHint?: string;
  envConfigured?: boolean;
  paidTierSuspected: boolean;
  validationWarnings: string[];
  lastTestedAt?: string;
  lastLatencyMs?: number;
  lastStatusCode?: number;
  lastCheckMode?: 'live_call' | 'readiness_probe' | 'single_call' | 'doc_discovery';
  lastDiagnostic?: string;
  lastResponseSample?: string;
  errorHistory: PublicApiErrorEntry[];
  callCount: number;
  successCount: number;
  errorCount: number;
  discoveredFrom:
    | 'bundled_snapshot'
    | 'github_live'
    | 'uploaded_extract'
    | 'merged_catalog';
  updatedAt: string;
}

export interface PublicApiSnapshotEntry {
  id: string;
  name: string;
  category: string;
  description: string;
  officialUrl: string;
  authType: PublicApiAuthType;
  httpsSupported: boolean;
  corsPolicy: PublicApiCorsPolicy;
  validationWarnings?: string[];
  catalogSources?: PublicApiCatalogSourceTag[];
  sourceRefs?: PublicApiSourceRef[];
  extractNumber?: string;
  freeTierHint?: PublicApiFreeTierStatus;
}

export interface PublicApiCatalogMeta {
  sourceRepo: string;
  sourceUrl: string;
  lastSyncedAt: string;
  syncSource:
    | 'bundled_snapshot'
    | 'github_live'
    | 'uploaded_extract'
    | 'merged_catalog';
  totalDiscovered: number;
  totalCategories: number;
  duplicateUrlsCount: number;
  formatErrorsCount: number;
  formatWarningsSample: string[];
  uploaded436Count?: number;
  uploadedNamesCount?: number;
  apiLayerFeaturedCount?: number;
  mergedUniqueUploadedCount?: number;
  runtimeImportedCount?: number;
  dedupedOverlapsCount?: number;
}

export interface PublicApiCategoryCoverage {
  category: string;
  total: number;
  enabled: boolean;
  activeTested: number;
  readinessVerified: number;
  needsKey: number;
  needsOAuth: number;
  rateLimited: number;
  blockedOrDead: number;
  disabled: number;
  documentationFound?: number;
  freeTierVerified?: number;
  discontinued?: number;
}

export interface PublicApiCoverageReport {
  generatedAt: string;
  catalogMeta: PublicApiCatalogMeta;
  totals: {
    discovered: number;
    adaptersCreated: number;
    providerSpecificAdapters: number;
    universalAdapters: number;
    activeTested: number;
    readinessVerified: number;
    waitingForApiKey: number;
    requiringOAuth: number;
    rateLimited: number;
    blockedOrDead: number;
    disabledByAdmin: number;
    credentialsConfigured: number;
    webhooksRegistered: number;
    // Granular 12-state breakdown
    discoveredStatusCount: number;
    documentationFound: number;
    needsApiKey: number;
    needsOAuth: number;
    freeTierVerified: number;
    readyToTest: number;
    testing: number;
    blocked: number;
    discontinued: number;
    withOpenApiSpec: number;
  };
  freeTierBreakdown: {
    verifiedFree: number;
    freemium: number;
    paidOnly: number;
    unverified: number;
  };
  catalogBreakdown: {
    uploaded436: number;
    uploadedNamesIndex: number;
    apiLayerFeatured: number;
    mergedUploadedUnique: number;
    upstreamTotal: number;
    runtimeImported: number;
    dedupedOverlaps: number;
  };
  categories: PublicApiCategoryCoverage[];
}

export interface PublicApiBatchTestState {
  running: boolean;
  jobId: string | null;
  mode:
    | 'doc_discovery'
    | 'no_auth_live'
    | 'keyed_readiness'
    | 'full_sweep'
    | 'retry_failed'
    | null;
  categoryFilter: string | null;
  sourceFilter?: string | null;
  startedAt: string | null;
  completedAt: string | null;
  processed: number;
  total: number;
  activeTested: number;
  readinessVerified: number;
  documentationFound: number;
  freeTierVerified: number;
  needsKey: number;
  needsOAuth: number;
  rateLimited: number;
  blockedOrDead: number;
  discontinued: number;
  lastApiTested?: string;
}

export interface PublicApiExecutionRequest {
  apiId: string;
  method?: PublicApiHttpMethod;
  path?: string;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
  graphqlQuery?: string;
  graphqlVariables?: Record<string, unknown>;
  paginate?: boolean;
  maxPages?: number;
  userConfirmed?: boolean;
}

export interface PublicApiExecutionResponse {
  ok: boolean;
  apiId: string;
  apiName: string;
  category: string;
  requiresConfirmation?: boolean;
  confirmationReason?: string;
  statusCode?: number;
  latencyMs: number;
  urlCalled?: string;
  method?: PublicApiHttpMethod;
  contentType?: string;
  pagesFetched?: number;
  cloudflareBlocked?: boolean;
  data?: unknown;
  rawPreview?: string;
  validationNote?: string;
  error?: string;
}

export interface PublicApiPendingConfirmation {
  apiId: string;
  apiName: string;
  category: string;
  authType: PublicApiAuthType;
  method: PublicApiHttpMethod;
  path: string;
  queryParams: Record<string, string>;
  reason: string;
  paidTierSuspected: boolean;
}

export interface PublicApiAiOrchestrateResponse {
  ok: boolean;
  query: string;
  answer: string;
  selectedApis: Array<{
    id: string;
    name: string;
    category: string;
    authType: PublicApiAuthType;
    status: PublicApiStatus;
    freeTierStatus: PublicApiFreeTierStatus;
    officialUrl: string;
    reason: string;
  }>;
  executedCalls: PublicApiExecutionResponse[];
  pendingConfirmations: PublicApiPendingConfirmation[];
  providerUsed: 'gemini' | 'deterministic_synthesis';
  durationMs: number;
}

export interface PublicApiRuntimeImportRequest {
  rawText: string;
  format?: 'auto' | 'json' | 'markdown' | 'line_by_line';
  defaultCategory?: string;
}

export interface PublicApiRuntimeImportResponse {
  ok: boolean;
  parsedCount: number;
  addedCount: number;
  mergedCount: number;
  skippedCount: number;
  warnings: string[];
  meta: PublicApiCatalogMeta;
}
