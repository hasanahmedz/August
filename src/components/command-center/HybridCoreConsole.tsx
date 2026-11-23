import React, { useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  Layers,
  Play,
  Power,
  RefreshCw,
  Shield,
  Sliders,
} from 'lucide-react';
import type {
  AugustOperatingModeId,
  AugustOperatingModeSpec,
  AugustPluginRecord,
  HybridProviderId,
  HybridProviderRuntimeItem,
  HybridRouteResult,
  StudioModuleSpec,
} from '../../types/augustCore';
import type { CommandSectionId } from '../../types/assistant';
import { AUGUST_30_STUDIOS } from '../../data/augustStudiosCatalog';

interface HybridCoreConsoleProps {
  activeModeId: AugustOperatingModeId;
  modes: AugustOperatingModeSpec[];
  providers: HybridProviderRuntimeItem[];
  onSwitchMode: (modeId: AugustOperatingModeId) => Promise<void>;
  onRefreshProviders: (live: boolean) => Promise<void>;
  onToggleProvider: (providerId: HybridProviderId, enabled: boolean) => Promise<void>;
  onTestProvider: (providerId: HybridProviderId) => Promise<void>;
  onSelectProviderModel?: (providerId: HybridProviderId, model: string) => Promise<void>;
  onRouteTestPrompt: (
    prompt: string,
    preferredProvider?: HybridProviderId
  ) => Promise<HybridRouteResult | null>;
  onSelectSection: (section: CommandSectionId) => void;
}

export const HybridCoreConsole: React.FC<HybridCoreConsoleProps> = ({
  activeModeId,
  modes,
  providers,
  onSwitchMode,
  onRefreshProviders,
  onToggleProvider,
  onTestProvider,
  onSelectProviderModel,
  onRouteTestPrompt,
  onSelectSection,
}) => {
  const [busyMode, setBusyMode] = useState<string | null>(null);
  const [testingProv, setTestingProv] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [routePrompt, setRoutePrompt] = useState('Verify current mode routing and health');
  const [routeProvider, setRouteProvider] = useState<HybridProviderId | 'auto'>('auto');
  const [routeResult, setRouteResult] = useState<HybridRouteResult | null>(null);
  const [routing, setRouting] = useState(false);
  const [studioGroupFilter, setStudioGroupFilter] = useState<'all' | StudioModuleSpec['group']>('all');

  const activeMode = useMemo(
    () => modes.find((m) => m.id === activeModeId) || modes[0],
    [modes, activeModeId]
  );

  const filteredStudios = useMemo(
    () =>
      studioGroupFilter === 'all'
        ? AUGUST_30_STUDIOS
        : AUGUST_30_STUDIOS.filter((s) => s.group === studioGroupFilter),
    [studioGroupFilter]
  );

  return (
    <div className="space-y-4">
      {/* 1. 12 OPERATING MODES CONTROLLER */}
      <div className="rounded-xl border border-cyan-500/25 bg-[#081326]/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              <span>Central Core Operating Modes (12 Modes)</span>
            </h3>
            {activeMode && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                Active: <span className="text-cyan-200 font-semibold">{activeMode.label}</span> —{' '}
                {activeMode.description}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <span
              className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                activeMode?.allowCloudModels
                  ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-950/35 text-amber-200'
              }`}
            >
              {activeMode?.allowCloudModels ? 'CLOUD + LOCAL' : 'LOCAL-ONLY LOCK'}
            </span>
            <span className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-300 whitespace-nowrap">
              {activeMode?.strictConfirmationGate ? 'CONFIRM GATE ON' : 'STANDARD GATE'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
          {modes.map((m) => {
            const selected = m.id === activeModeId;
            return (
              <button
                key={m.id}
                type="button"
                disabled={busyMode !== null}
                onClick={() => {
                  setBusyMode(m.id);
                  void onSwitchMode(m.id).finally(() => setBusyMode(null));
                }}
                title={m.description}
                className={`p-2.5 rounded-lg border text-left transition-colors ${
                  selected
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                    : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-cyan-500/35'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">{m.label.replace(' Mode', '')}</span>
                  <span className="text-[9px] font-mono text-cyan-300/80 shrink-0">{m.badge}</span>
                </div>
                <div className="mt-1 text-[10px] text-slate-400 truncate">
                  {m.allowCloudModels ? 'Hybrid AI' : 'On-Device'} · {m.mappedAiMode}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. HYBRID AI PROVIDER ADAPTERS, TOKEN USAGE & LIVE ROUTE TEST */}
      <div className="rounded-xl border border-cyan-500/25 bg-[#081326]/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span>Hybrid AI Provider Adapters &amp; Server Probes</span>
          </h3>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              void onRefreshProviders(true).finally(() => setRefreshing(false));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-cyan-200 whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Probing Endpoints...' : 'Probe All Providers'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {providers.map((p) => {
            const isHealthy = p.status === 'Connected' || p.status === 'Ready (Local)';
            const isError = p.status === 'Error' || p.status === 'Degraded';
            const modelChoices =
              p.availableModels && p.availableModels.length > 0
                ? p.availableModels
                : p.selectedModel
                ? [p.selectedModel]
                : [p.defaultModel];
            return (
              <div
                key={p.id}
                className={`p-3 rounded-lg border space-y-2 ${
                  isHealthy
                    ? 'border-emerald-500/35 bg-emerald-950/15'
                    : isError
                    ? 'border-rose-500/35 bg-rose-950/15'
                    : 'border-slate-800 bg-slate-950/75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">{p.name}</span>
                      {p.roleLabel && (
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300 shrink-0">
                          {p.roleLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                      {p.selectedModel || p.defaultModel}
                      {p.keyHint ? ` · ${p.keySource || 'vault'} (${p.keyHint})` : ''}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] border shrink-0 whitespace-nowrap ${
                      isHealthy
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : isError
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                {onSelectProviderModel && p.id !== 'local_deterministic' && modelChoices.length > 1 && (
                  <select
                    aria-label={`Select model for ${p.name}`}
                    value={p.selectedModel || p.defaultModel}
                    onChange={(e) => void onSelectProviderModel(p.id, e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-slate-200"
                  >
                    {modelChoices.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                )}

                <div className="text-[11px] text-slate-400 line-clamp-2" title={p.detail}>
                  {p.detail}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[10px] font-mono tabular-nums text-slate-400">
                  <span>
                    Req: {p.requestCount} · Tok: {p.totalTokens.toLocaleString()}
                    {p.lastLatencyMs !== undefined ? ` · ${p.lastLatencyMs}ms` : ''}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={testingProv === p.id}
                      onClick={() => {
                        setTestingProv(p.id);
                        void onTestProvider(p.id).finally(() => setTestingProv(null));
                      }}
                      className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 hover:border-cyan-500/40 text-cyan-200 whitespace-nowrap"
                    >
                      {testingProv === p.id ? 'Testing...' : 'Test'}
                    </button>
                    {p.id !== 'local_deterministic' && (
                      <button
                        type="button"
                        onClick={() => void onToggleProvider(p.id, !p.enabled)}
                        aria-label={`Toggle ${p.name}`}
                        className={`px-2 py-0.5 rounded border whitespace-nowrap inline-flex items-center gap-1 ${
                          p.enabled
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-slate-700 bg-slate-900 text-slate-400'
                        }`}
                      >
                        <Power className="w-2.5 h-2.5" />
                        <span>{p.enabled ? 'On' : 'Off'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Route Inference Tester */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!routePrompt.trim() || routing) return;
            setRouting(true);
            void onRouteTestPrompt(
              routePrompt.trim(),
              routeProvider === 'auto' ? undefined : routeProvider
            )
              .then((res) => setRouteResult(res))
              .finally(() => setRouting(false));
          }}
          className="pt-2 border-t border-slate-800 space-y-2"
        >
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Preferred route provider"
              value={routeProvider}
              onChange={(e) => setRouteProvider(e.target.value as HybridProviderId | 'auto')}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="auto">Auto-Route ({activeMode?.label || 'Hybrid'})</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  Prefer: {p.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={routePrompt}
              onChange={(e) => setRoutePrompt(e.target.value)}
              placeholder="Test unified Hybrid Brain inference router..."
              className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={routing || !routePrompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{routing ? 'Routing...' : 'Run Hybrid Route'}</span>
            </button>
          </div>
          {routeResult && (
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/80 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-cyan-300">
                <span>
                  Provider: {routeResult.providerId} ({routeResult.model}) · Mode: {routeResult.modeId}
                  {routeResult.taskRole ? ` · Role: ${routeResult.taskRole}` : ''}
                </span>
                <span className="tabular-nums">
                  {routeResult.latencyMs}ms · {routeResult.tokensUsed} tokens
                  {routeResult.fallbackUsed ? ' · Failover Applied' : ''}
                </span>
              </div>
              {routeResult.attemptedChain && routeResult.attemptedChain.length > 0 && (
                <div className="text-[10px] font-mono text-slate-400">
                  Attempted Chain: {routeResult.attemptedChain.join(' → ')}
                </div>
              )}
              {routeResult.fallbackReason && (
                <div className="text-[11px] font-mono text-amber-300">
                  Policy / Fallback Note: {routeResult.fallbackReason}
                </div>
              )}
              <p className="text-slate-200 leading-relaxed">{routeResult.text}</p>
            </div>
          )}
        </form>
      </div>

      {/* 3. UNIFIED 30-STUDIO LAUNCHER DIRECTORY */}
      <div className="rounded-xl border border-cyan-500/25 bg-[#081326]/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            <span>Unified Studios Directory (30 Real Modules)</span>
          </h3>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(['all', 'Core & AI', 'Engineering & Data', 'Creative & Media', 'System & Automation'] as const).map(
              (grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setStudioGroupFilter(grp)}
                  className={`px-2 py-1 rounded border whitespace-nowrap ${
                    studioGroupFilter === grp
                      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                      : 'border-slate-800 bg-slate-900 text-slate-400'
                  }`}
                >
                  {grp === 'all' ? 'All (30)' : grp}
                </button>
              )
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[340px] overflow-y-auto pr-1">
          {filteredStudios.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onSelectSection(st.targetSection)}
              className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/75 hover:border-cyan-400/45 text-left space-y-1 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100 truncate">
                  <span className="font-mono text-cyan-400 mr-1.5">
                    {String(st.number).padStart(2, '0')}
                  </span>
                  {st.name}
                </span>
                <span
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 whitespace-nowrap ${
                    st.readiness === 'LIVE'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : st.readiness === 'COMPANION'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                      : 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                  }`}
                >
                  {st.readiness}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 line-clamp-1">{st.description}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
