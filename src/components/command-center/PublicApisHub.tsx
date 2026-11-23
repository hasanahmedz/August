import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSearch,
  KeyRound,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
  Upload,
  Webhook,
  X,
} from 'lucide-react';
import type {
  PublicApiAiOrchestrateResponse,
  PublicApiBatchTestState,
  PublicApiCatalogMeta,
  PublicApiCoverageReport,
  PublicApiCredentialMode,
  PublicApiExecutionResponse,
  PublicApiFreeTierStatus,
  PublicApiHttpMethod,
  PublicApiIntegrationRecord,
  PublicApiOnboardingStage,
  PublicApiRuntimeImportResponse,
  PublicApiStatus,
} from '../../types/publicApis';

interface PublicApisHubProps {
  getAuthHeaders: () => Promise<Record<string, string>>;
  onLogAction?: (command: string, detail: string, status?: 'COMPLETED' | 'FAILED') => void;
}

type HubTab = 'catalog' | 'ai' | 'runner' | 'governance';

const ONBOARDING_STAGES: PublicApiOnboardingStage[] = [
  'DISCOVER',
  'IMPORT',
  'ANALYZE',
  'CONFIGURE',
  'AUTHENTICATE',
  'TEST',
  'ACTIVATE',
  'MONITOR',
];

const STATUS_LABELS: Record<PublicApiStatus, { label: string; tone: string }> = {
  DISCOVERED: { label: 'DISCOVERED', tone: 'text-slate-300' },
  DOCUMENTATION_FOUND: { label: 'DOCUMENTATION_FOUND', tone: 'text-cyan-300' },
  NEEDS_API_KEY: { label: 'NEEDS_API_KEY', tone: 'text-amber-300' },
  NEEDS_OAUTH: { label: 'NEEDS_OAUTH', tone: 'text-amber-200' },
  FREE_TIER_VERIFIED: { label: 'FREE_TIER_VERIFIED', tone: 'text-teal-300' },
  READY_TO_TEST: { label: 'READY_TO_TEST', tone: 'text-sky-300' },
  TESTING: { label: 'TESTING...', tone: 'text-indigo-300' },
  ACTIVE_TESTED: { label: 'ACTIVE_TESTED', tone: 'text-emerald-300' },
  RATE_LIMITED: { label: 'RATE_LIMITED', tone: 'text-orange-300' },
  BLOCKED: { label: 'BLOCKED', tone: 'text-rose-300' },
  DISCONTINUED: { label: 'DISCONTINUED', tone: 'text-rose-400' },
  DISABLED: { label: 'DISABLED', tone: 'text-slate-500' },
};

const FREE_TIER_LABELS: Record<PublicApiFreeTierStatus, { label: string; tone: string }> = {
  verified_free: { label: 'Verified Free', tone: 'text-emerald-300' },
  freemium: { label: 'Freemium', tone: 'text-sky-300' },
  paid_only: { label: 'Paid Tier', tone: 'text-amber-300' },
  unverified: { label: 'Unverified Terms', tone: 'text-slate-500' },
};

const QUICK_ORCHESTRATION_PROMPTS = [
  'Get a random cat fact, current weather in Dhaka, and USD to BDT and EUR exchange rates',
  'Fetch top Hacker News tech stories and recent AI papers from arXiv',
  'Check Bitcoin market price and public IP geolocation details',
];

export const PublicApisHub: React.FC<PublicApisHubProps> = ({
  getAuthHeaders,
  onLogAction,
}) => {
  const [activeTab, setActiveTab] = useState<HubTab>('catalog');

  // Catalog state
  const [items, setItems] = useState<PublicApiIntegrationRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [meta, setMeta] = useState<PublicApiCatalogMeta | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Catalog filters
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [authFilter, setAuthFilter] = useState('ALL');
  const [freeTierFilter, setFreeTierFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [adapterFilter, setAdapterFilter] = useState('ALL');
  const [onlyConfigured, setOnlyConfigured] = useState(false);

  // Report & Batch Runner state
  const [report, setReport] = useState<PublicApiCoverageReport | null>(null);
  const [batchState, setBatchState] = useState<PublicApiBatchTestState | null>(null);
  const [syncingGitHub, setSyncingGitHub] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Runtime Catalog Import state
  const [importText, setImportText] = useState('');
  const [importFormat, setImportFormat] = useState<'auto' | 'json' | 'markdown' | 'line_by_line'>('auto');
  const [importCategory, setImportCategory] = useState('Imported');
  const [importingCatalog, setImportingCatalog] = useState(false);
  const [importResult, setImportResult] = useState<PublicApiRuntimeImportResponse | null>(null);

  // Inspector Drawer state
  const [selectedRecord, setSelectedRecord] = useState<PublicApiIntegrationRecord | null>(null);
  const [webhookEvents, setWebhookEvents] = useState<
    Array<{ id: string; receivedAt: string; headers: Record<string, string>; payload: unknown }>
  >([]);
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [drawerNotice, setDrawerNotice] = useState<string | null>(null);

  // Vault Credential Form
  const [credMode, setCredMode] = useState<PublicApiCredentialMode>('apiKey_header');
  const [credParamName, setCredParamName] = useState('X-Api-Key');
  const [credSecret, setCredSecret] = useState('');
  const [credUsername, setCredUsername] = useState('');
  const [credCustomHeadersJson, setCredCustomHeadersJson] = useState('');

  // Method / GraphQL / REST Tester Form
  const [testMethod, setTestMethod] = useState<PublicApiHttpMethod>('GET');
  const [testPath, setTestPath] = useState('');
  const [testQueryJson, setTestQueryJson] = useState('{}');
  const [testHeadersJson, setTestHeadersJson] = useState('{}');
  const [testBodyJson, setTestBodyJson] = useState('{}');
  const [testGraphqlQuery, setTestGraphqlQuery] = useState('');
  const [testPaginate, setTestPaginate] = useState(false);
  const [testMaxPages, setTestMaxPages] = useState(2);
  const [execResult, setExecResult] = useState<PublicApiExecutionResponse | null>(null);

  // Admin Override Form
  const [adminPriority, setAdminPriority] = useState(50);
  const [adminFallbackId, setAdminFallbackId] = useState('');
  const [adminRpm, setAdminRpm] = useState(30);
  const [adminTimeoutMs, setAdminTimeoutMs] = useState(9000);
  const [adminMaxRetries, setAdminMaxRetries] = useState(1);
  const [adminBaseEndpoint, setAdminBaseEndpoint] = useState('');

  // AI Orchestrator state
  const [aiQuery, setAiQuery] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<PublicApiAiOrchestrateResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [selectedConfirmedIds, setSelectedConfirmedIds] = useState<string[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setPage(1);
    }, 240);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const headers = await getAuthHeaders();
      const qs = new URLSearchParams({
        q: debouncedQuery,
        source: sourceFilter,
        category: categoryFilter,
        auth: authFilter,
        freeTier: freeTierFilter,
        status: statusFilter,
        adapterType: adapterFilter,
        onlyConfigured: onlyConfigured ? 'true' : 'false',
        page: String(page),
        limit: '25',
      });
      const res = await fetch(`/api/public-apis?${qs.toString()}`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        items: PublicApiIntegrationRecord[];
        total: number;
        page: number;
        totalPages: number;
        categories: string[];
        meta: PublicApiCatalogMeta;
      };
      setItems(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
      if (Array.isArray(data.categories)) setCategories(data.categories);
      if (data.meta) setMeta(data.meta);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load Public APIs catalog.');
    } finally {
      setLoadingCatalog(false);
    }
  }, [
    adapterFilter,
    authFilter,
    categoryFilter,
    debouncedQuery,
    freeTierFilter,
    getAuthHeaders,
    onlyConfigured,
    page,
    sourceFilter,
    statusFilter,
  ]);

  const fetchReportAndRunner = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();
      const [repRes, runRes] = await Promise.all([
        fetch('/api/public-apis/report', { headers }),
        fetch('/api/public-apis/test/status', { headers }),
      ]);
      if (repRes.ok) {
        setReport((await repRes.json()) as PublicApiCoverageReport);
      }
      if (runRes.ok) {
        const stData = (await runRes.json()) as { state?: PublicApiBatchTestState };
        if (stData.state) setBatchState(stData.state);
      }
    } catch {
      // ignore transient poll failure
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    void fetchReportAndRunner();
  }, [fetchReportAndRunner]);

  // Live poll while batch runner is active
  useEffect(() => {
    if (!batchState?.running) return;
    const interval = setInterval(() => {
      void fetchReportAndRunner();
      void fetchCatalog();
    }, 1200);
    return () => clearInterval(interval);
  }, [batchState?.running, fetchCatalog, fetchReportAndRunner]);

  const openInspector = async (record: PublicApiIntegrationRecord) => {
    setSelectedRecord(record);
    setDrawerNotice(null);
    setExecResult(null);
    setCredMode(
      record.credentialMode !== 'none'
        ? record.credentialMode
        : record.authType === 'OAuth'
        ? 'oauth2_token'
        : 'apiKey_header'
    );
    setCredParamName(record.credentialParamName || 'X-Api-Key');
    setCredSecret('');
    setCredUsername('');
    setCredCustomHeadersJson('');

    setTestMethod(record.adapterProfile.defaultMethod || 'GET');
    setTestPath(record.adapterProfile.testPath || '');
    setTestQueryJson(JSON.stringify(record.adapterProfile.defaultQueryParams || {}, null, 2));
    setTestHeadersJson(JSON.stringify(record.adapterProfile.defaultHeaders || {}, null, 2));
    setTestBodyJson('{}');
    setTestGraphqlQuery(record.adapterProfile.sampleGraphqlQuery || '');
    setTestPaginate(false);
    setTestMaxPages(2);

    setAdminPriority(record.priority);
    setAdminFallbackId(record.fallbackProviderId || '');
    setAdminRpm(record.rateLimitPolicy.requestsPerMinute);
    setAdminTimeoutMs(record.rateLimitPolicy.timeoutMs);
    setAdminMaxRetries(record.rateLimitPolicy.maxRetries);
    setAdminBaseEndpoint(record.adapterProfile.baseEndpoint);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/public-apis/${encodeURIComponent(record.id)}`, { headers });
      if (res.ok) {
        const data = (await res.json()) as {
          record?: PublicApiIntegrationRecord;
          webhookEvents?: Array<{
            id: string;
            receivedAt: string;
            headers: Record<string, string>;
            payload: unknown;
          }>;
        };
        if (data.record) setSelectedRecord(data.record);
        setWebhookEvents(data.webhookEvents || []);
      }
    } catch {
      // keep existing record
    }
  };

  const handleToggleEnabled = async (record: PublicApiIntegrationRecord) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/public-apis/${encodeURIComponent(record.id)}/admin`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !record.enabled }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { record?: PublicApiIntegrationRecord };
      if (data.record && selectedRecord?.id === record.id) {
        setSelectedRecord(data.record);
      }
      onLogAction?.(
        `Toggle API ${record.name}`,
        `${!record.enabled ? 'Enabled' : 'Disabled'} ${record.name}`,
        'COMPLETED'
      );
      await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Failed to update API.');
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    setDrawerBusy(true);
    setDrawerNotice(null);
    try {
      let parsedCustomHeaders: Record<string, string> | undefined;
      if (credMode === 'custom_headers' && credCustomHeadersJson.trim()) {
        parsedCustomHeaders = JSON.parse(credCustomHeadersJson) as Record<string, string>;
      }
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/public-apis/${encodeURIComponent(selectedRecord.id)}/credentials`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            credentialMode: credMode,
            paramName: credParamName.trim() || 'X-Api-Key',
            secretValue: credSecret.trim() || undefined,
            username: credUsername.trim() || undefined,
            password: credSecret.trim() || undefined,
            customHeaders: parsedCustomHeaders,
          }),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { record?: PublicApiIntegrationRecord };
      if (data.record) setSelectedRecord(data.record);
      setCredSecret('');
      setDrawerNotice('Encrypted credential stored in server vault (AES-256-GCM).');
      onLogAction?.(
        `Save API key for ${selectedRecord.name}`,
        `Stored encrypted credential (${credMode}) on server.`,
        'COMPLETED'
      );
      await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
    } catch (err) {
      setDrawerNotice(err instanceof Error ? err.message : 'Failed to save credentials.');
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleClearCredentials = async () => {
    if (!selectedRecord) return;
    setDrawerBusy(true);
    setDrawerNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/public-apis/${encodeURIComponent(selectedRecord.id)}/credentials`,
        { method: 'DELETE', headers }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { record?: PublicApiIntegrationRecord };
      if (data.record) setSelectedRecord(data.record);
      setDrawerNotice('Removed stored credential from encrypted server vault.');
      await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
    } catch (err) {
      setDrawerNotice(err instanceof Error ? err.message : 'Failed to remove credentials.');
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleSaveAdminSettings = async () => {
    if (!selectedRecord) return;
    setDrawerBusy(true);
    setDrawerNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/public-apis/${encodeURIComponent(selectedRecord.id)}/admin`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priority: adminPriority,
          fallbackProviderId: adminFallbackId.trim() || null,
          baseEndpoint: adminBaseEndpoint.trim() || undefined,
          testPath: testPath.trim(),
          rateLimitPolicy: {
            requestsPerMinute: adminRpm,
            timeoutMs: adminTimeoutMs,
            maxRetries: adminMaxRetries,
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { record?: PublicApiIntegrationRecord };
      if (data.record) setSelectedRecord(data.record);
      setDrawerNotice('Saved governance policy, endpoint config, and fallback routing.');
      await fetchCatalog();
    } catch (err) {
      setDrawerNotice(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleExecuteLiveTest = async () => {
    if (!selectedRecord) return;
    setDrawerBusy(true);
    setDrawerNotice(null);
    setExecResult(null);
    try {
      let parsedQuery: Record<string, string> | undefined;
      let parsedHeaders: Record<string, string> | undefined;
      let parsedBody: unknown;
      try {
        parsedQuery = testQueryJson.trim() ? JSON.parse(testQueryJson) : undefined;
        parsedHeaders = testHeadersJson.trim() ? JSON.parse(testHeadersJson) : undefined;
        parsedBody =
          testMethod !== 'GET' && testBodyJson.trim() && testBodyJson.trim() !== '{}'
            ? JSON.parse(testBodyJson)
            : undefined;
      } catch {
        setDrawerNotice('Invalid JSON in Query Params, Headers, or Body.');
        setDrawerBusy(false);
        return;
      }

      const headers = await getAuthHeaders();
      const res = await fetch('/api/public-apis/execute', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiId: selectedRecord.id,
          method: testMethod,
          path: testPath,
          queryParams: parsedQuery,
          headers: parsedHeaders,
          body: parsedBody,
          graphqlQuery:
            selectedRecord.adapterProfile.protocol === 'graphql' || testGraphqlQuery.trim()
              ? testGraphqlQuery.trim()
              : undefined,
          paginate: testPaginate,
          maxPages: testMaxPages,
          userConfirmed: true,
        }),
      });
      const out = (await res.json()) as PublicApiExecutionResponse;
      setExecResult(out);
      onLogAction?.(
        `Execute ${selectedRecord.name}`,
        `${out.method || testMethod} -> ${out.statusCode || (out.ok ? 200 : 'ERR')} (${out.latencyMs}ms)`,
        out.ok ? 'COMPLETED' : 'FAILED'
      );
      const fresh = await fetch(`/api/public-apis/${encodeURIComponent(selectedRecord.id)}`, {
        headers,
      });
      if (fresh.ok) {
        const freshData = (await fresh.json()) as { record?: PublicApiIntegrationRecord };
        if (freshData.record) setSelectedRecord(freshData.record);
      }
      await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
    } catch (err) {
      setDrawerNotice(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleTestWebhookReceiver = async () => {
    if (!selectedRecord) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/public-apis/webhooks/${encodeURIComponent(selectedRecord.id)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'august.webhook.verify',
          apiId: selectedRecord.id,
          sentAt: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        const evRes = await fetch(
          `/api/public-apis/webhooks/${encodeURIComponent(selectedRecord.id)}`,
          { headers }
        );
        if (evRes.ok) {
          const evData = (await evRes.json()) as { events?: typeof webhookEvents };
          setWebhookEvents(evData.events || []);
          setDrawerNotice('Webhook payload received and logged on server.');
        }
      }
    } catch (err) {
      setDrawerNotice(err instanceof Error ? err.message : 'Webhook test failed.');
    }
  };

  const handleDiscoverDocs = async () => {
    if (!selectedRecord || discoverBusy) return;
    setDiscoverBusy(true);
    setDrawerNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/public-apis/${encodeURIComponent(selectedRecord.id)}/discover`,
        { method: 'POST', headers }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        record?: PublicApiIntegrationRecord;
        diagnostic?: string;
      };
      if (data.record) setSelectedRecord(data.record);
      setDrawerNotice(data.diagnostic || 'Documentation inspection completed.');
      onLogAction?.(
        `Inspect Docs: ${selectedRecord.name}`,
        data.diagnostic || 'Checked official docs & OpenAPI spec',
        'COMPLETED'
      );
      await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
    } catch (err) {
      setDrawerNotice(err instanceof Error ? err.message : 'Documentation inspection failed.');
    } finally {
      setDiscoverBusy(false);
    }
  };

  const handleRuntimeImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importText.trim() || importingCatalog) return;
    setImportingCatalog(true);
    setImportResult(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/public-apis/import', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: importText,
          format: importFormat,
          defaultCategory: importCategory.trim() || 'Imported',
        }),
      });
      const data = (await res.json()) as PublicApiRuntimeImportResponse;
      setImportResult(data);
      if (data.ok) {
        onLogAction?.(
          'Runtime API Catalog Import',
          `Added ${data.addedCount}, merged ${data.mergedCount} entries without rebuild`,
          'COMPLETED'
        );
        await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
      }
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Runtime import failed.');
    } finally {
      setImportingCatalog(false);
    }
  };

  const handleStartBatch = async (
    mode: 'doc_discovery' | 'no_auth_live' | 'keyed_readiness' | 'full_sweep' | 'retry_failed',
    limit?: number
  ) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/public-apis/test/batch', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
          source: sourceFilter !== 'ALL' ? sourceFilter : undefined,
          limit,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { state?: PublicApiBatchTestState };
      if (data.state) setBatchState(data.state);
      onLogAction?.('Start Public APIs batch job', `Mode: ${mode}`, 'COMPLETED');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Failed to start batch job.');
    }
  };

  const handleStopBatch = async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/public-apis/test/stop', { method: 'POST', headers });
      if (res.ok) {
        const data = (await res.json()) as { state?: PublicApiBatchTestState };
        if (data.state) setBatchState(data.state);
      }
    } catch {
      // ignore
    }
  };

  const handleGitHubSync = async () => {
    setSyncingGitHub(true);
    setSyncMessage(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/public-apis/sync', { method: 'POST', headers });
      const data = (await res.json()) as {
        ok?: boolean;
        note?: string;
        meta?: PublicApiCatalogMeta;
      };
      setSyncMessage(data.note || 'Catalog sync finished.');
      if (data.meta) setMeta(data.meta);
      await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'GitHub sync failed.');
    } finally {
      setSyncingGitHub(false);
    }
  };

  const handleCategoryToggle = async (category: string, nextEnabled: boolean) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/public-apis/categories/${encodeURIComponent(category)}/admin`,
        {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: nextEnabled }),
        }
      );
      if (res.ok) {
        await Promise.all([fetchCatalog(), fetchReportAndRunner()]);
      }
    } catch {
      // ignore
    }
  };

  const handleRunOrchestrator = async (queryText?: string, confirmIds?: string[]) => {
    const q = (queryText ?? aiQuery).trim();
    if (!q || aiBusy) return;
    if (queryText) setAiQuery(queryText);
    setAiBusy(true);
    setAiError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/public-apis/ai/orchestrate', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          confirmedApiIds: confirmIds || [],
          maxApis: 3,
        }),
      });
      const data = (await res.json()) as PublicApiAiOrchestrateResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'AI orchestration failed.');
      }
      setAiResult(data);
      setSelectedConfirmedIds(data.pendingConfirmations.map((p) => p.apiId));
      onLogAction?.(
        `AI Multi-API Query: ${q.slice(0, 60)}`,
        `Selected ${data.selectedApis.length} APIs (${data.executedCalls.length} executed, ${data.durationMs}ms)`,
        'COMPLETED'
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI orchestration request failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportReport = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `august-public-apis-coverage-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const totals = report?.totals;
  const activeStageIndex = selectedRecord
    ? ONBOARDING_STAGES.indexOf(selectedRecord.onboardingStage)
    : 0;

  return (
    <div className="space-y-4">
      {/* Header Summary Strip — single elevation, flat hairline divider, tabular-nums */}
      <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100">
              Public APIs Universal Integration Hub
            </h3>
            <p className="text-xs text-slate-400">
              {meta
                ? `${meta.totalDiscovered.toLocaleString()} merged APIs (${meta.uploaded436Count || 0} uploaded extract + ${meta.apiLayerFeaturedCount || 0} APILayer featured) across ${meta.totalCategories} categories`
                : 'Loading API catalog metadata...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleGitHubSync()}
              disabled={syncingGitHub}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-slate-900 hover:bg-cyan-500/15 text-xs font-medium text-cyan-200 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingGitHub ? 'animate-spin' : ''}`} />
              <span>{syncingGitHub ? 'Syncing GitHub...' : 'Sync GitHub'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('runner');
                void handleStartBatch('no_auth_live', 50);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Run Live Batch (50)</span>
            </button>
          </div>
        </div>

        {syncMessage && (
          <div className="px-3 py-2 rounded-lg border border-cyan-500/25 bg-slate-950/75 text-xs text-cyan-100">
            {syncMessage}
          </div>
        )}

        {/* 6 Honest Coverage KPI Cells */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-slate-800/80 rounded-lg overflow-hidden border border-slate-800">
          {[
            {
              label: 'Merged Catalog',
              value: totals?.discovered ?? meta?.totalDiscovered ?? 0,
              note: `${report?.catalogBreakdown.mergedUploadedUnique ?? 444} uploaded unique`,
              tone: 'text-slate-100',
            },
            {
              label: 'Active Tested',
              value: totals?.activeTested ?? 0,
              note: `${totals?.providerSpecificAdapters ?? 0} specific adapters`,
              tone: 'text-emerald-300',
            },
            {
              label: 'Docs & Free Tier',
              value: (totals?.documentationFound ?? 0) + (totals?.freeTierVerified ?? 0),
              note: `${totals?.withOpenApiSpec ?? 0} OpenAPI specs`,
              tone: 'text-cyan-300',
            },
            {
              label: 'Ready to Test',
              value: totals?.readyToTest ?? 0,
              note: `${totals?.discoveredStatusCount ?? 0} unprobed`,
              tone: 'text-sky-300',
            },
            {
              label: 'Needs Key / OAuth',
              value: (totals?.needsApiKey ?? 0) + (totals?.needsOAuth ?? 0),
              note: `${totals?.needsApiKey ?? 0} key · ${totals?.needsOAuth ?? 0} OAuth`,
              tone: 'text-amber-300',
            },
            {
              label: 'Blocked / Discontinued',
              value: (totals?.blocked ?? 0) + (totals?.discontinued ?? 0) + (totals?.rateLimited ?? 0),
              note: `${totals?.discontinued ?? 0} dead · ${totals?.credentialsConfigured ?? 0} keys`,
              tone: 'text-rose-300',
            },
          ].map((metric) => (
            <div key={metric.label} className="bg-[#091529] px-3 py-2.5">
              <div className="text-[11px] text-slate-400">{metric.label}</div>
              <div className={`text-lg font-semibold font-mono tabular-nums ${metric.tone}`}>
                {metric.value.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{metric.note}</div>
            </div>
          ))}
        </div>

        {/* Segmented Tab Controls */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-950/90 border border-slate-800 w-fit">
          {(
            [
              { id: 'catalog', label: 'Catalog & Adapters' },
              { id: 'ai', label: 'AI Multi-API Orchestrator' },
              { id: 'runner', label: 'Batch Runner & Report' },
              { id: 'governance', label: 'Governance & Sync' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTab === t.id
                  ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: CATALOG & ADAPTERS */}
      {activeTab === 'catalog' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-3">
          {/* Search & Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
            <div className="lg:col-span-3 relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search APIs, #, endpoints, specs..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <select
              aria-label="Filter by catalog source"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-cyan-200"
            >
              <option value="ALL">All Merged Sources</option>
              <option value="uploaded_all">Uploaded 436+11 ({report?.catalogBreakdown.mergedUploadedUnique ?? 444})</option>
              <option value="uploaded_436">Uploaded 436 Extract</option>
              <option value="apilayer_featured">APILayer Featured (11)</option>
              <option value="upstream_catalog">Full Upstream Catalog</option>
              <option value="runtime_imported">Runtime Imported</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="ALL">All Categories ({categories.length})</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by auth type"
              value={authFilter}
              onChange={(e) => {
                setAuthFilter(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-200"
            >
              <option value="ALL">Auth: All</option>
              <option value="No">No Auth</option>
              <option value="apiKey">apiKey</option>
              <option value="OAuth">OAuth</option>
              <option value="X-Mashape-Key">Mashape</option>
              <option value="User-Agent">User-Agent</option>
            </select>

            <select
              aria-label="Filter by free tier"
              value={freeTierFilter}
              onChange={(e) => {
                setFreeTierFilter(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="ALL">All Pricing Tiers</option>
              <option value="verified_free">Verified Free</option>
              <option value="freemium">Freemium</option>
              <option value="paid_only">Paid Tier</option>
              <option value="unverified">Unverified Terms</option>
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="ALL">All 12 Statuses</option>
              {(Object.keys(STATUS_LABELS) as PublicApiStatus[]).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyConfigured}
                  onChange={(e) => {
                    setOnlyConfigured(e.target.checked);
                    setPage(1);
                  }}
                  className="accent-cyan-400"
                />
                <span>Vault Keyed Only</span>
              </label>
              <select
                aria-label="Adapter type"
                value={adapterFilter}
                onChange={(e) => {
                  setAdapterFilter(e.target.value);
                  setPage(1);
                }}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-cyan-300"
              >
                <option value="ALL">All Adapters</option>
                <option value="provider_specific">Provider-Specific Adapters</option>
                <option value="universal">Universal Connector</option>
              </select>
            </div>
            <div className="font-mono text-[11px] text-slate-500">
              Auth: No is not assumed free until docs/terms verified
            </div>
          </div>

          {catalogError && (
            <div className="px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-950/30 text-xs text-rose-200">
              {catalogError}
            </div>
          )}

          {/* Data Grid */}
          <div className="overflow-x-auto border border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/90 text-slate-400 font-medium">
                  <th className="py-2.5 px-3">Provider &amp; Provenance</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Protocol, Auth &amp; Tier</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Verification Lifecycle</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Latency / Calls</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {loadingCatalog ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="bg-slate-950/40">
                      <td className="py-3 px-3" colSpan={5}>
                        <div className="h-4 bg-slate-800/70 rounded w-3/4 animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-400">
                      No APIs match your active filters. Clear the search query or switch source/category.
                    </td>
                  </tr>
                ) : (
                  items.map((rec) => {
                    const st = STATUS_LABELS[rec.status] || {
                      label: rec.status,
                      tone: 'text-slate-400',
                    };
                    const tier = FREE_TIER_LABELS[rec.freeTierStatus] || FREE_TIER_LABELS.unverified;
                    return (
                      <tr
                        key={rec.id}
                        className="hover:bg-slate-900/60 transition-colors cursor-pointer"
                        onClick={() => void openInspector(rec)}
                      >
                        <td className="py-2.5 px-3 max-w-md">
                          <div className="font-medium text-slate-100 flex items-center gap-2">
                            {rec.extractNumber && (
                              <span className="font-mono text-[10px] text-cyan-300 shrink-0">
                                #{rec.extractNumber}
                              </span>
                            )}
                            <span className="truncate">{rec.name}</span>
                            {rec.catalogSources.includes('apilayer_featured') && (
                              <span className="font-mono text-[10px] text-amber-300 shrink-0">
                                APILayer
                              </span>
                            )}
                            <a
                              href={rec.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Open official docs for ${rec.name}`}
                              className="text-slate-500 hover:text-cyan-300 shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {rec.category} · {rec.description}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="text-slate-200 font-mono text-[11px]">
                            {rec.adapterProfile.protocol.toUpperCase()} ·{' '}
                            {rec.adapterProfile.adapterType === 'provider_specific'
                              ? 'Specific Adapter'
                              : 'Universal'}
                            {' · '}
                            <span className={tier.tone}>{tier.label}</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {rec.authType === 'No' ? 'No Auth' : rec.authType} ·{' '}
                            {rec.httpsSupported ? 'HTTPS' : 'HTTP'} · CORS {rec.corsPolicy}
                            {rec.hasCredentials ? ' · Key Configured' : ''}
                            {rec.discoveryMetadata?.openApiUrl ? ' · OpenAPI' : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className={`font-mono text-[11px] font-medium ${st.tone}`}>
                            {st.label}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            Stage: {rec.onboardingStage} · P{rec.priority}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-200">
                            {typeof rec.lastLatencyMs === 'number' ? `${rec.lastLatencyMs} ms` : '—'}
                            {rec.lastStatusCode ? ` · ${rec.lastStatusCode}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {rec.callCount} calls ({rec.successCount} ok)
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openInspector(rec)}
                              className="px-2.5 py-1 rounded border border-cyan-500/35 bg-slate-900 hover:bg-cyan-500/15 text-[11px] text-cyan-200"
                            >
                              Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleEnabled(rec)}
                              className="px-2 py-1 rounded border border-slate-700 bg-slate-950 hover:border-slate-500 text-[11px] text-slate-300"
                            >
                              {rec.enabled ? 'Disable' : 'Enable'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Showing {items.length} of {total.toLocaleString()} matching APIs · Page {page} of{' '}
              {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-950 text-slate-200 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-950 text-slate-200 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AI MULTI-API ORCHESTRATOR */}
      {activeTab === 'ai' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-slate-100">
              AI Multi-API Selection &amp; Execution
            </h4>
            <p className="text-xs text-slate-400">
              AUGUST searches all registered APIs, runs read-only No-Auth APIs directly, combines
              results, and requests explicit operator approval before keyed or mutating calls.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunOrchestrator();
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={aiQuery}
              onChange={(e) => setAiQuery(e.target.value)}
              placeholder="Ask AUGUST something that combines multiple live external APIs..."
              className="flex-1 min-w-[240px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={aiBusy || !aiQuery.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{aiBusy ? 'Orchestrating...' : 'Ask AUGUST'}</span>
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {QUICK_ORCHESTRATION_PROMPTS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => void handleRunOrchestrator(sample)}
                className="px-2.5 py-1 rounded border border-slate-800 bg-slate-950 hover:border-cyan-500/40 text-[11px] text-slate-300 text-left"
              >
                {sample}
              </button>
            ))}
          </div>

          {aiError && (
            <div className="px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-950/30 text-xs text-rose-200">
              {aiError}
            </div>
          )}

          {aiResult && (
            <div className="space-y-4 pt-2 border-t border-slate-800">
              {aiResult.pendingConfirmations.length > 0 && (
                <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-950/25 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-300" />
                    <span>Approval Required Before Executing Protected APIs</span>
                  </div>
                  <div className="space-y-1.5">
                    {aiResult.pendingConfirmations.map((conf) => (
                      <label
                        key={conf.apiId}
                        className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedConfirmedIds.includes(conf.apiId)}
                          onChange={(e) => {
                            setSelectedConfirmedIds((prev) =>
                              e.target.checked
                                ? [...prev, conf.apiId]
                                : prev.filter((id) => id !== conf.apiId)
                            );
                          }}
                          className="mt-0.5 accent-amber-400"
                        />
                        <span>
                          <strong className="text-amber-200">{conf.apiName}</strong> · {conf.method}{' '}
                          {conf.path} · {conf.authType} · {conf.reason}
                        </span>
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy || selectedConfirmedIds.length === 0}
                    onClick={() =>
                      void handleRunOrchestrator(aiResult.query, selectedConfirmedIds)
                    }
                    className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold disabled:opacity-50"
                  >
                    Approve &amp; Run Selected APIs
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                  <span>
                    Synthesized Answer · Engine: {aiResult.providerUsed}
                  </span>
                  <span className="tabular-nums">{aiResult.durationMs} ms</span>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-800 bg-slate-950/90 text-xs sm:text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {aiResult.answer}
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-800 rounded-lg">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950 text-slate-400">
                      <th className="py-2 px-3">Selected API</th>
                      <th className="py-2 px-3">Call Outcome</th>
                      <th className="py-2 px-3 text-right">Latency</th>
                      <th className="py-2 px-3">Payload / Diagnostic</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {aiResult.selectedApis.map((sel) => {
                      const exec = aiResult.executedCalls.find((c) => c.apiId === sel.id);
                      return (
                        <tr key={sel.id} className="bg-slate-950/40">
                          <td className="py-2 px-3">
                            <div className="font-medium text-slate-100">{sel.name}</div>
                            <div className="text-[11px] text-slate-400">
                              {sel.category} · {sel.authType} · {sel.reason}
                            </div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap font-mono">
                            {exec ? (
                              <span className={exec.ok ? 'text-emerald-300' : 'text-amber-300'}>
                                {exec.ok
                                  ? `HTTP ${exec.statusCode || 200}`
                                  : exec.requiresConfirmation
                                  ? 'Confirmation Gate'
                                  : exec.error || 'Error'}
                              </span>
                            ) : (
                              <span className="text-slate-500">Skipped / Pending</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                            {exec ? `${exec.latencyMs} ms` : '—'}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-400 max-w-md truncate">
                            {exec?.rawPreview || exec?.validationNote || sel.officialUrl}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AUTOMATED TEST RUNNER & HONEST COVERAGE REPORT */}
      {activeTab === 'runner' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                Batched Automated API Verification Runner
              </h4>
              <p className="text-xs text-slate-400">
                Runs bounded concurrency-10 live GET checks for No-Auth APIs and safe TLS/HTTP
                readiness probes for keyed/OAuth APIs without leaking credentials or triggering rate
                limits.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportReport}
                disabled={!report}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:border-cyan-400/50 text-xs text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Report JSON</span>
              </button>
              {batchState?.running && (
                <button
                  type="button"
                  onClick={() => void handleStopBatch()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Sweep</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={batchState?.running}
              onClick={() => void handleStartBatch('doc_discovery', 50)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/30 hover:bg-cyan-500/20 text-cyan-200 text-xs font-medium disabled:opacity-50"
            >
              <FileSearch className="w-3.5 h-3.5" />
              <span>Scan 50 Docs / OpenAPI</span>
            </button>
            <button
              type="button"
              disabled={batchState?.running}
              onClick={() => void handleStartBatch('no_auth_live', 50)}
              className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold disabled:opacity-50"
            >
              Test 50 No-Auth Live
            </button>
            <button
              type="button"
              disabled={batchState?.running}
              onClick={() => void handleStartBatch('no_auth_live')}
              className="px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-slate-900 hover:bg-cyan-500/15 text-cyan-200 text-xs font-medium disabled:opacity-50"
            >
              Test Filtered No-Auth ({categoryFilter === 'ALL' && sourceFilter === 'ALL' ? 'All' : `${sourceFilter}/${categoryFilter}`})
            </button>
            <button
              type="button"
              disabled={batchState?.running}
              onClick={() => void handleStartBatch('keyed_readiness', 100)}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:border-cyan-400/40 text-slate-200 text-xs font-medium disabled:opacity-50"
            >
              Verify 100 Keyed Readiness
            </button>
            <button
              type="button"
              disabled={batchState?.running}
              onClick={() => void handleStartBatch('full_sweep')}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:border-cyan-400/40 text-slate-200 text-xs font-medium disabled:opacity-50"
            >
              Full Catalog Sweep
            </button>
            <button
              type="button"
              disabled={batchState?.running}
              onClick={() => void handleStartBatch('retry_failed')}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:border-amber-400/40 text-amber-200 text-xs font-medium disabled:opacity-50"
            >
              Retry Failed / Rate-Limited
            </button>
          </div>

          {batchState && (batchState.running || batchState.processed > 0) && (
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/90 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-slate-100">
                  {batchState.running ? (
                    <Activity className="w-3.5 h-3.5 text-cyan-300 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                  )}
                  <span>
                    {batchState.running
                      ? `Running ${batchState.mode} (${batchState.lastApiTested || '...'})`
                      : `Completed ${batchState.mode || 'batch sweep'}`}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-cyan-200">
                  {batchState.processed} / {batchState.total} processed
                </span>
              </div>
              <div className="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all"
                  style={{
                    width: `${
                      batchState.total > 0
                        ? Math.min(100, Math.round((batchState.processed / batchState.total) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-3 font-mono tabular-nums text-[11px] text-slate-400">
                <span className="text-emerald-300">Active: {batchState.activeTested}</span>
                <span className="text-cyan-300">Docs: {batchState.documentationFound}</span>
                <span className="text-teal-300">Free Verified: {batchState.freeTierVerified}</span>
                <span className="text-sky-300">Ready: {batchState.readinessVerified}</span>
                <span className="text-amber-300">Needs Key: {batchState.needsKey}</span>
                <span className="text-amber-200">Needs OAuth: {batchState.needsOAuth}</span>
                <span className="text-orange-300">Rate Limited: {batchState.rateLimited}</span>
                <span className="text-rose-300">Blocked/Dead: {batchState.blockedOrDead}</span>
              </div>
            </div>
          )}

          {report && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/80">
                <div className="text-[11px] text-slate-400">Uploaded 436+11 Provenance</div>
                <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                  {report.catalogBreakdown.uploaded436} + {report.catalogBreakdown.apiLayerFeatured} →{' '}
                  {report.catalogBreakdown.mergedUploadedUnique} unique
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/80">
                <div className="text-[11px] text-slate-400">Free-Tier Breakdown</div>
                <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                  {report.freeTierBreakdown.verifiedFree} free · {report.freeTierBreakdown.freemium}{' '}
                  freemium
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/80">
                <div className="text-[11px] text-slate-400">OpenAPI / GraphQL Discovered</div>
                <div className="font-mono tabular-nums text-cyan-300 mt-0.5">
                  {report.totals.withOpenApiSpec} specs · {report.totals.documentationFound} docs
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/80">
                <div className="text-[11px] text-slate-400">Deduped Cross-File Overlaps</div>
                <div className="font-mono tabular-nums text-amber-300 mt-0.5">
                  {report.catalogBreakdown.dedupedOverlaps} merged cleanly
                </div>
              </div>
            </div>
          )}

          {/* 51-Category Coverage Table */}
          {report && (
            <div className="overflow-x-auto border border-slate-800 rounded-lg max-h-[440px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 px-3">Category ({report.categories.length})</th>
                    <th className="py-2 px-3 text-right">Total</th>
                    <th className="py-2 px-3 text-right">Active Live</th>
                    <th className="py-2 px-3 text-right">Readiness</th>
                    <th className="py-2 px-3 text-right">Needs Key</th>
                    <th className="py-2 px-3 text-right">Needs OAuth</th>
                    <th className="py-2 px-3 text-right">Blocked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                  {report.categories.map((cat) => (
                    <tr
                      key={cat.category}
                      onClick={() => {
                        setCategoryFilter(cat.category);
                        setPage(1);
                        setActiveTab('catalog');
                      }}
                      className="hover:bg-slate-900/60 cursor-pointer"
                    >
                      <td className="py-2 px-3 font-sans font-medium text-slate-200">
                        {cat.category}
                        {!cat.enabled ? ' · Disabled' : ''}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-200">{cat.total}</td>
                      <td className="py-2 px-3 text-right text-emerald-300">{cat.activeTested}</td>
                      <td className="py-2 px-3 text-right text-sky-300">
                        {cat.readinessVerified}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">{cat.needsKey}</td>
                      <td className="py-2 px-3 text-right text-amber-200">{cat.needsOAuth}</td>
                      <td className="py-2 px-3 text-right text-rose-300">
                        {cat.blockedOrDead + cat.rateLimited}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ADMIN GOVERNANCE & GITHUB SYNC */}
      {activeTab === 'governance' && (
        <div className="rounded-xl border border-cyan-500/20 bg-[#081326]/90 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                Category Governance &amp; Repository Format Validation
              </h4>
              <p className="text-xs text-slate-400">
                Controls which external API categories AUGUST can access, paired with format.py &amp;
                links.py validation rules during live GitHub sync.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleGitHubSync()}
              disabled={syncingGitHub}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingGitHub ? 'animate-spin' : ''}`} />
              <span>Resync GitHub README Now</span>
            </button>
          </div>

          {meta && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-800 rounded-lg overflow-hidden border border-slate-800 text-xs">
              <div className="bg-slate-950 p-3">
                <div className="text-slate-400">Repository</div>
                <div className="font-mono text-slate-100 mt-0.5">{meta.sourceRepo}</div>
              </div>
              <div className="bg-slate-950 p-3">
                <div className="text-slate-400">Last Synced</div>
                <div className="font-mono text-slate-100 mt-0.5 truncate">
                  {new Date(meta.lastSyncedAt).toLocaleString()}
                </div>
              </div>
              <div className="bg-slate-950 p-3">
                <div className="text-slate-400">Duplicate URLs Flagged</div>
                <div className="font-mono tabular-nums text-amber-300 mt-0.5">
                  {meta.duplicateUrlsCount}
                </div>
              </div>
              <div className="bg-slate-950 p-3">
                <div className="text-slate-400">Format Warnings</div>
                <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                  {meta.formatErrorsCount}
                </div>
              </div>
            </div>
          )}

          {/* Runtime Catalog Importer (No Rebuild Needed) */}
          <form
            onSubmit={(e) => void handleRuntimeImport(e)}
            className="p-3.5 rounded-lg border border-cyan-500/25 bg-slate-950/85 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                <Upload className="w-3.5 h-3.5 text-cyan-300" />
                <span>Runtime API Catalog Import (No Rebuild Needed)</span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Import format"
                  value={importFormat}
                  onChange={(e) =>
                    setImportFormat(e.target.value as 'auto' | 'json' | 'markdown' | 'line_by_line')
                  }
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                >
                  <option value="auto">Auto-Detect Format</option>
                  <option value="line_by_line">Line-by-Line Extract</option>
                  <option value="markdown">Markdown Table</option>
                  <option value="json">JSON Array</option>
                </select>
                <input
                  type="text"
                  value={importCategory}
                  onChange={(e) => setImportCategory(e.target.value)}
                  placeholder="Default Category"
                  className="w-32 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                />
              </div>
            </div>
            <textarea
              rows={3}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='Paste line-by-line ("My API | https://api.example.com | Custom | Auth: apiKey"), Markdown rows, or JSON array...'
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 font-mono text-xs text-slate-100"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="submit"
                disabled={importingCatalog || !importText.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{importingCatalog ? 'Importing...' : 'Import Into Live Registry'}</span>
              </button>
              {importResult && (
                <span
                  className={`font-mono text-xs ${
                    importResult.ok ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {importResult.ok
                    ? `Parsed ${importResult.parsedCount}: +${importResult.addedCount} added, ${importResult.mergedCount} merged`
                    : importResult.warnings[0] || 'Import failed'}
                </span>
              )}
            </div>
          </form>

          {meta && meta.formatWarningsSample.length > 0 && (
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/90 space-y-1">
              <div className="text-xs font-medium text-slate-300">
                Sample Format &amp; Link Validation Notes ({meta.formatWarningsSample.length})
              </div>
              <div className="max-h-32 overflow-y-auto space-y-0.5 font-mono text-[11px] text-slate-400">
                {meta.formatWarningsSample.map((w, idx) => (
                  <div key={idx}>{w}</div>
                ))}
              </div>
            </div>
          )}

          {report && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {report.categories.map((cat) => (
                <div
                  key={cat.category}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-slate-950/75 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-100 truncate">{cat.category}</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {cat.total} APIs · {cat.activeTested} tested
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCategoryToggle(cat.category, !cat.enabled)}
                    className={`px-2.5 py-1 rounded border text-[11px] font-medium shrink-0 ${
                      cat.enabled
                        ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {cat.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SLIDE-OVER INSPECTOR, VAULT & UNIVERSAL CONNECTOR DRAWER */}
      {selectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${selectedRecord.name}`}
          onClick={() => setSelectedRecord(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#071324] border-l border-cyan-500/25 h-full overflow-y-auto p-5 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <h4 className="text-base font-semibold text-slate-100 truncate">
                    {selectedRecord.name}
                  </h4>
                  <a
                    href={selectedRecord.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 text-xs shrink-0"
                  >
                    <span>Docs</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <p className="text-xs text-slate-400">
                  {selectedRecord.category} · {selectedRecord.description}
                </p>
                <div className="text-[11px] font-mono text-slate-400">
                  {selectedRecord.authType} · {selectedRecord.adapterProfile.protocol.toUpperCase()}{' '}
                  · {STATUS_LABELS[selectedRecord.status]?.label || selectedRecord.status}
                  {selectedRecord.paidTierSuspected ? ' · Paid / Commercial Tier Possible' : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                aria-label="Close inspector"
                className="p-1.5 rounded-lg border border-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {drawerNotice && (
              <div className="px-3 py-2 rounded-lg border border-cyan-500/35 bg-cyan-950/30 text-xs text-cyan-100">
                {drawerNotice}
              </div>
            )}

            {/* Provenance, Source References & Live Doc/OpenAPI Auto-Discovery */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <FileSearch className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Provenance &amp; Documentation / OpenAPI Discovery</span>
                </div>
                <button
                  type="button"
                  disabled={discoverBusy}
                  onClick={() => void handleDiscoverDocs()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-cyan-500/40 bg-cyan-950/30 hover:bg-cyan-500/20 text-xs text-cyan-200 disabled:opacity-50"
                >
                  <FileSearch className="w-3.5 h-3.5" />
                  <span>{discoverBusy ? 'Inspecting Docs...' : 'Discover Docs / OpenAPI'}</span>
                </button>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/80 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="text-slate-300">
                    Sources: {selectedRecord.catalogSources.join(', ')}
                  </span>
                  <span className={FREE_TIER_LABELS[selectedRecord.freeTierStatus].tone}>
                    Tier: {FREE_TIER_LABELS[selectedRecord.freeTierStatus].label}
                  </span>
                </div>
                {selectedRecord.sourceRefs.length > 0 && (
                  <div className="space-y-0.5 font-mono text-[11px] text-slate-400">
                    {selectedRecord.sourceRefs.map((ref, idx) => (
                      <div key={idx} className="truncate">
                        {ref.sourceFile}
                        {ref.entryNumber ? ` #${ref.entryNumber}` : ''}
                        {ref.sourceLine ? ` (line ${ref.sourceLine})` : ''}
                      </div>
                    ))}
                  </div>
                )}
                {selectedRecord.discoveryMetadata && (
                  <div className="pt-1.5 border-t border-slate-800/80 space-y-1 text-[11px] font-mono">
                    <div className="text-cyan-200">
                      {selectedRecord.discoveryMetadata.note || 'Docs checked'}
                      {selectedRecord.discoveryMetadata.docsStatusCode
                        ? ` · HTTP ${selectedRecord.discoveryMetadata.docsStatusCode}`
                        : ''}
                    </div>
                    {selectedRecord.discoveryMetadata.openApiUrl && (
                      <div className="truncate text-emerald-300">
                        OpenAPI Spec: {selectedRecord.discoveryMetadata.openApiUrl}
                      </div>
                    )}
                    {selectedRecord.discoveryMetadata.graphqlEndpoint && (
                      <div className="truncate text-sky-300">
                        GraphQL: {selectedRecord.discoveryMetadata.graphqlEndpoint}
                      </div>
                    )}
                    {(selectedRecord.discoveryMetadata.rateLimitHint ||
                      selectedRecord.discoveryMetadata.pricingHint) && (
                      <div className="text-slate-400">
                        {[
                          selectedRecord.discoveryMetadata.rateLimitHint,
                          selectedRecord.discoveryMetadata.pricingHint,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* 8-Stage Onboarding Workflow Strip */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-300">
                Onboarding Pipeline Stage: {selectedRecord.onboardingStage}
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
                {ONBOARDING_STAGES.map((st, idx) => {
                  const done = idx <= activeStageIndex;
                  return (
                    <div
                      key={st}
                      className={`py-1.5 px-1 rounded text-center font-mono text-[10px] border ${
                        done
                          ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-slate-950 text-slate-500'
                      }`}
                    >
                      {st}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Encrypted Vault Configuration */}
            <form
              onSubmit={(e) => void handleSaveCredentials(e)}
              className="space-y-3 pt-2 border-t border-slate-800"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <KeyRound className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Encrypted Server Vault Credentials</span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {selectedRecord.hasCredentials
                    ? `Configured (${selectedRecord.credentialHint || 'server vault'})`
                    : 'No secret stored'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Credential mode"
                  value={credMode}
                  onChange={(e) => setCredMode(e.target.value as PublicApiCredentialMode)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
                >
                  <option value="apiKey_header">API Key Header</option>
                  <option value="apiKey_query">API Key Query Param</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="oauth2_token">OAuth 2.0 Access Token</option>
                  <option value="basic">HTTP Basic Auth</option>
                  <option value="custom_headers">Custom Headers JSON</option>
                </select>
                <input
                  type="text"
                  value={credParamName}
                  onChange={(e) => setCredParamName(e.target.value)}
                  placeholder="Header or query key name (e.g. X-Api-Key)"
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                />
              </div>

              {credMode === 'basic' && (
                <input
                  type="text"
                  value={credUsername}
                  onChange={(e) => setCredUsername(e.target.value)}
                  placeholder="Username"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
              )}

              {credMode === 'custom_headers' ? (
                <textarea
                  rows={2}
                  value={credCustomHeadersJson}
                  onChange={(e) => setCredCustomHeadersJson(e.target.value)}
                  placeholder='{"X-Custom-Auth": "value"}'
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-xs text-slate-100"
                />
              ) : (
                <input
                  type="password"
                  value={credSecret}
                  onChange={(e) => setCredSecret(e.target.value)}
                  placeholder="Enter API key or token (encrypted on server, never returned)"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={drawerBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Save to Server Vault</span>
                </button>
                {selectedRecord.hasCredentials && (
                  <button
                    type="button"
                    disabled={drawerBusy}
                    onClick={() => void handleClearCredentials()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/35 bg-rose-950/30 text-rose-200 text-xs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Stored Key</span>
                  </button>
                )}
              </div>
            </form>

            {/* Universal Connector Live Tester */}
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <div className="text-xs font-semibold text-slate-100">
                Universal Connector Tester ({selectedRecord.adapterProfile.adapterId})
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  aria-label="HTTP method"
                  value={testMethod}
                  onChange={(e) => setTestMethod(e.target.value as PublicApiHttpMethod)}
                  className="sm:col-span-3 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 font-mono text-xs text-cyan-200"
                >
                  {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={adminBaseEndpoint}
                  onChange={(e) => setAdminBaseEndpoint(e.target.value)}
                  placeholder="Base endpoint URL"
                  className="sm:col-span-5 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 font-mono text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={testPath}
                  onChange={(e) => setTestPath(e.target.value)}
                  placeholder="/path"
                  className="sm:col-span-4 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 font-mono text-xs text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Query Params JSON</label>
                  <textarea
                    rows={2}
                    value={testQueryJson}
                    onChange={(e) => setTestQueryJson(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Custom Headers JSON</label>
                  <textarea
                    rows={2}
                    value={testHeadersJson}
                    onChange={(e) => setTestHeadersJson(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                  />
                </div>
              </div>

              {(selectedRecord.adapterProfile.protocol === 'graphql' || testGraphqlQuery.trim()) && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">GraphQL Query</label>
                  <textarea
                    rows={3}
                    value={testGraphqlQuery}
                    onChange={(e) => setTestGraphqlQuery(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                  />
                </div>
              )}

              {testMethod !== 'GET' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">JSON Request Body</label>
                  <textarea
                    rows={2}
                    value={testBodyJson}
                    onChange={(e) => setTestBodyJson(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testPaginate}
                      onChange={(e) => setTestPaginate(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    <span>Follow Pagination ({selectedRecord.adapterProfile.pagination})</span>
                  </label>
                  {testPaginate && (
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={testMaxPages}
                      onChange={(e) => setTestMaxPages(Number(e.target.value) || 2)}
                      className="w-14 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  )}
                </div>

                <button
                  type="button"
                  disabled={drawerBusy}
                  onClick={() => void handleExecuteLiveTest()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{drawerBusy ? 'Calling Endpoint...' : 'Run Live Test'}</span>
                </button>
              </div>

              {execResult && (
                <div className="p-3 rounded-lg border border-slate-800 bg-slate-950 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                    <span className={execResult.ok ? 'text-emerald-300' : 'text-rose-300'}>
                      {execResult.ok
                        ? `SUCCESS · HTTP ${execResult.statusCode || 200}`
                        : `FAILED · ${execResult.error || 'Error'}`}
                    </span>
                    <span className="tabular-nums text-slate-400">
                      {execResult.latencyMs} ms · {execResult.pagesFetched || 1} page(s)
                    </span>
                  </div>
                  {execResult.validationNote && (
                    <div className="text-[11px] text-amber-200">{execResult.validationNote}</div>
                  )}
                  <pre className="max-h-52 overflow-auto p-2 rounded bg-slate-900/90 text-[11px] font-mono text-slate-200 whitespace-pre-wrap">
                    {execResult.data !== undefined
                      ? JSON.stringify(execResult.data, null, 2).slice(0, 4000)
                      : execResult.rawPreview || execResult.error || 'No body returned.'}
                  </pre>
                </div>
              )}
            </div>

            {/* Admin Policy & Fallback Override */}
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                <Sliders className="w-3.5 h-3.5 text-cyan-300" />
                <span>Priority, Rate Limits &amp; Fallback Routing</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Priority</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={adminPriority}
                    onChange={(e) => setAdminPriority(Number(e.target.value) || 50)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Req / Min</label>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={adminRpm}
                    onChange={(e) => setAdminRpm(Number(e.target.value) || 30)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Timeout ms</label>
                  <input
                    type="number"
                    min={1000}
                    max={30000}
                    step={500}
                    value={adminTimeoutMs}
                    onChange={(e) => setAdminTimeoutMs(Number(e.target.value) || 9000)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Max Retries</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={adminMaxRetries}
                    onChange={(e) => setAdminMaxRetries(Number(e.target.value) || 0)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Fallback ID</label>
                  <input
                    type="text"
                    value={adminFallbackId}
                    onChange={(e) => setAdminFallbackId(e.target.value)}
                    placeholder="api-slug"
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={drawerBusy}
                onClick={() => void handleSaveAdminSettings()}
                className="px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-slate-900 hover:bg-cyan-500/15 text-xs text-cyan-200"
              >
                Save Policy &amp; Endpoint Overrides
              </button>
            </div>

            {/* Webhook Receiver & Diagnostics History */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Webhook className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Webhook Receiver &amp; Diagnostics</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTestWebhookReceiver()}
                  className="px-2.5 py-1 rounded border border-slate-700 bg-slate-950 hover:border-cyan-400/50 text-[11px] text-slate-200"
                >
                  Send Test Webhook
                </button>
              </div>
              <div className="px-2.5 py-1.5 rounded border border-slate-800 bg-slate-950 font-mono text-[11px] text-slate-300 truncate">
                POST /api/public-apis/webhooks/{selectedRecord.id}
              </div>
              {webhookEvents.length > 0 && (
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {webhookEvents.slice(0, 5).map((ev) => (
                    <div
                      key={ev.id}
                      className="px-2.5 py-1.5 rounded border border-slate-800 bg-slate-950/70 font-mono text-[11px] text-slate-300 truncate"
                    >
                      {ev.receivedAt} · {JSON.stringify(ev.payload)}
                    </div>
                  ))}
                </div>
              )}
              {selectedRecord.errorHistory.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] text-rose-300 font-medium">Recent Error History</div>
                  {selectedRecord.errorHistory.map((e, i) => (
                    <div
                      key={i}
                      className="px-2.5 py-1.5 rounded border border-rose-500/25 bg-rose-950/20 font-mono text-[11px] text-rose-200"
                    >
                      {e.stage} · {e.code || 'ERR'} · {e.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
