import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  FlaskConical,
  Play,
  Plug,
  RefreshCw,
  Shield,
  Square,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  AugustPluginRecord,
  AugustSkillRegistryEntry,
  SkillExecutionResult,
  SkillLetterGroup,
  SpecialistAgentDomain,
  SpecialistAgentSpec,
  SupervisorRunRecord,
  SystemDiagnosticReport,
} from '../../types/augustCore';
import { SKILL_LETTER_LABELS } from '../../data/augustSkillsCatalog';

const LETTERS: SkillLetterGroup[] = [
  'A','B','C','D','E','F','G','H','I','J','K','L','M',
  'N','O','P','Q','R','S','T','U','V','W','X','Y','Z',
];

export const AzSkillsRegistryPanel: React.FC<{
  skills: AugustSkillRegistryEntry[];
  companionConnected: boolean;
  onRefresh: () => Promise<void>;
}> = ({ skills, companionConnected, onRefresh }) => {
  const [letterFilter, setLetterFilter] = useState<'ALL' | SkillLetterGroup>('ALL');
  const [search, setSearch] = useState('');
  const [selectedSkillId, setSelectedSkillId] = useState<string>(skills[0]?.skillId || 'a_agent_supervisor');
  const [execResult, setExecResult] = useState<SkillExecutionResult | null>(null);
  const [singleTestOut, setSingleTestOut] = useState<{
    passed: number;
    total: number;
    results: Array<{ testId: string; name: string; passed: boolean; detail: string; durationMs: number }>;
  } | null>(null);
  const [suiteOut, setSuiteOut] = useState<{
    totalSkills: number;
    passedTests: number;
    totalTests: number;
    failedTests: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skills.filter((s) => {
      if (letterFilter !== 'ALL' && s.letterGroup !== letterFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.skillId.toLowerCase().includes(q)
      );
    });
  }, [skills, letterFilter, search]);

  const activeSkill = useMemo(
    () => skills.find((s) => s.skillId === selectedSkillId) || filtered[0] || skills[0] || null,
    [skills, filtered, selectedSkillId]
  );

  const runSkillTest = async (skill: AugustSkillRegistryEntry) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/core/skills/${encodeURIComponent(skill.skillId)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companionConnected }),
      });
      const json = await res.json();
      if (typeof json.total === 'number') setSingleTestOut(json);
    } finally {
      setBusy(false);
    }
  };

  const runSkillExecute = async (skill: AugustSkillRegistryEntry) => {
    setBusy(true);
    try {
      const sampleInput = skill.testCases[0]?.input || {};
      const res = await fetch(`/api/core/skills/${encodeURIComponent(skill.skillId)}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: sampleInput, companionConnected }),
      });
      const json = (await res.json()) as SkillExecutionResult;
      setExecResult(json);
    } finally {
      setBusy(false);
    }
  };

  const runAllSuite = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/core/skills/test-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companionConnected }),
      });
      const json = await res.json();
      if (typeof json.totalTests === 'number') setSuiteOut(json);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-cyan-500/20 bg-slate-950/75 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5 text-cyan-400" />
            <span>A–Z Complete Skill Registry (26 Families · {skills.length} Registered Skills)</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            Schema-validated handlers with isolated execution &amp; honest dependency gating.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAllSuite()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-medium whitespace-nowrap disabled:opacity-50"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>{busy ? 'Running Tests...' : 'Run Full A–Z Test Suite'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            aria-label="Refresh A-Z skills"
            className="p-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-cyan-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {suiteOut && (
        <div className="px-3 py-2 rounded-lg border border-emerald-500/35 bg-emerald-950/20 font-mono text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            A–Z Validation Suite: {suiteOut.passedTests}/{suiteOut.totalTests} tests passed across{' '}
            {suiteOut.totalSkills} families
          </span>
          <span className="tabular-nums">{suiteOut.failedTests} failed</span>
        </div>
      )}

      {/* A-Z Letter Strip */}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setLetterFilter('ALL')}
          className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
            letterFilter === 'ALL'
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
              : 'border-slate-800 bg-slate-900 text-slate-400'
          }`}
        >
          ALL
        </button>
        {LETTERS.map((ltr) => (
          <button
            key={ltr}
            type="button"
            title={SKILL_LETTER_LABELS[ltr]}
            onClick={() => setLetterFilter(ltr)}
            className={`w-6 py-0.5 rounded font-mono text-[10px] border ${
              letterFilter === ltr
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
            }`}
          >
            {ltr}
          </button>
        ))}
      </div>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter A–Z skill catalog by name, category, or ID..."
        className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-100"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-6 space-y-1.5 max-h-72 overflow-y-auto pr-1">
          {filtered.map((sk) => {
            const active = activeSkill?.skillId === sk.skillId;
            return (
              <button
                key={sk.skillId}
                type="button"
                onClick={() => {
                  setSelectedSkillId(sk.skillId);
                  setExecResult(null);
                  setSingleTestOut(null);
                }}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                  active
                    ? 'border-cyan-400/55 bg-cyan-500/10'
                    : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100 truncate">
                    <span className="font-mono text-cyan-400 mr-1.5">[{sk.letterGroup}]</span>
                    {sk.name}
                  </span>
                  <span
                    className={`font-mono text-[9px] px-1.5 py-0.5 rounded border shrink-0 whitespace-nowrap ${
                      sk.status === 'CONNECTED' || sk.status === 'AVAILABLE'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                    }`}
                  >
                    {sk.classification}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">{sk.description}</div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-6 rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-2.5 text-xs">
          {activeSkill ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-cyan-200">{activeSkill.name}</div>
                  <div className="font-mono text-[10px] text-slate-400">
                    ID: {activeSkill.skillId} · v{activeSkill.version} · {activeSkill.category}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runSkillExecute(activeSkill)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 text-[11px] whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" /> Execute
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runSkillTest(activeSkill)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 text-[11px] whitespace-nowrap"
                  >
                    <FlaskConical className="w-3 h-3" /> Test
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-300 leading-relaxed">{activeSkill.description}</p>

              <div className="grid grid-cols-2 gap-2 font-mono text-[10px] text-slate-400">
                <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                  <div className="text-slate-500 uppercase">Dependencies</div>
                  <div className="text-slate-200 truncate">{activeSkill.dependencies.join(', ')}</div>
                </div>
                <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                  <div className="text-slate-500 uppercase">Permissions</div>
                  <div className="text-slate-200 truncate">{activeSkill.requiredPermissions.join(', ')}</div>
                </div>
              </div>

              {activeSkill.runtimeReason && (
                <div className="text-[11px] font-mono text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded px-2.5 py-1.5">
                  Dependency Gate: {activeSkill.runtimeReason}
                </div>
              )}

              {singleTestOut && (
                <div className="p-2 rounded border border-emerald-500/30 bg-slate-950 space-y-1 font-mono text-[10px]">
                  <div className="text-emerald-300">
                    Tests Passed: {singleTestOut.passed}/{singleTestOut.total}
                  </div>
                  {singleTestOut.results.map((r) => (
                    <div key={r.testId} className="text-slate-300 flex items-center justify-between gap-2">
                      <span>{r.passed ? 'PASS' : 'FAIL'} · {r.name}</span>
                      <span className="tabular-nums text-slate-500">{r.durationMs}ms</span>
                    </div>
                  ))}
                </div>
              )}

              {execResult && (
                <div className="p-2 rounded border border-cyan-500/30 bg-slate-950 font-mono text-[10px] space-y-1">
                  <div className="flex items-center justify-between text-cyan-300">
                    <span>Execution: {execResult.status}</span>
                    <span className="tabular-nums">{execResult.durationMs}ms</span>
                  </div>
                  <pre className="text-slate-300 overflow-x-auto max-h-28">
                    {JSON.stringify(execResult.output || execResult.error, null, 2)}
                  </pre>
                </div>
              )}
            </>
          ) : (
            <p className="text-slate-500">Select a skill to inspect schemas and run verified tests.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export const Agents32NetworkPanel: React.FC<{
  agents: SpecialistAgentSpec[];
  companionConnected: boolean;
}> = ({ agents, companionConnected }) => {
  const [domainFilter, setDomainFilter] = useState<'all' | SpecialistAgentDomain>('all');
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<SupervisorRunRecord | null>(null);

  const filteredAgents = useMemo(
    () => (domainFilter === 'all' ? agents : agents.filter((a) => a.domain === domainFilter)),
    [agents, domainFilter]
  );

  const handleOrchestrate = async () => {
    if (!goal.trim() || running) return;
    setRunning(true);
    try {
      const res = await fetch('/api/core/agents/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goal.trim(), companionConnected }),
      });
      const json = await res.json();
      if (json.ok && json.run) setLastRun(json.run);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="rounded-xl border border-cyan-500/20 bg-slate-950/75 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-hud text-xs font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-1.5">
          <Bot className="w-3.5 h-3.5 text-cyan-400" />
          <span>32-Agent Supervisor Network ({agents.length} Specialist Agents)</span>
        </h3>
        <div className="flex flex-wrap gap-1 text-[10px] font-mono">
          {(['all', 'core', 'engineering', 'knowledge', 'creative', 'system'] as const).map((dom) => (
            <button
              key={dom}
              type="button"
              onClick={() => setDomainFilter(dom)}
              className={`px-2 py-0.5 rounded border uppercase whitespace-nowrap ${
                domainFilter === dom
                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {dom}
            </button>
          ))}
        </div>
      </div>

      {/* Supervisor Orchestration Runner */}
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="Dispatch goal through 32-Agent Supervisor Orchestrator..."
          className="flex-1 min-w-[220px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
        />
        <button
          type="button"
          disabled={running || !goal.trim()}
          onClick={() => void handleOrchestrate()}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? 'Coordinating...' : 'Run Supervisor'}</span>
        </button>
        {lastRun && lastRun.status === 'running' && (
          <button
            type="button"
            onClick={() => void fetch(`/api/core/agents/${encodeURIComponent(lastRun.runId)}/cancel`, { method: 'POST' })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs"
          >
            <Square className="w-3 h-3" /> Cancel
          </button>
        )}
      </div>

      {lastRun && (
        <div className="p-3 rounded-lg border border-cyan-500/35 bg-slate-900/90 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
            <span className="text-cyan-300">
              Run {lastRun.runId} · Mode: {lastRun.modeId} · Status: {lastRun.status.toUpperCase()}
            </span>
            <span className="text-slate-400">{lastRun.steps.length} agents coordinated</span>
          </div>
          <div className="text-slate-200">{lastRun.summary}</div>
          {lastRun.conflictWarnings.length > 0 && (
            <div className="p-2 rounded border border-amber-500/35 bg-amber-950/25 text-[11px] text-amber-200 space-y-0.5">
              {lastRun.conflictWarnings.map((w, idx) => (
                <div key={idx}>Policy Gate: {w}</div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
            {lastRun.steps.map((st) => (
              <div
                key={`${st.agentId}_${st.index}`}
                className="p-2 rounded border border-slate-800 bg-slate-950/75 space-y-0.5"
              >
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-cyan-300">{st.agentName}</span>
                  <span
                    className={
                      st.status === 'completed'
                        ? 'text-emerald-300'
                        : st.status === 'blocked'
                        ? 'text-amber-300'
                        : 'text-rose-300'
                    }
                  >
                    {st.status.toUpperCase()} · {st.durationMs}ms
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">{st.outputSummary}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 32-Agent Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-1">
        {filteredAgents.map((ag) => (
          <div
            key={ag.id}
            className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/70 space-y-1 text-xs"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-semibold text-slate-100 truncate">{ag.name}</span>
              <span className="font-mono text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 shrink-0">
                {ag.domain}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 line-clamp-2">{ag.roleSummary}</p>
            <div className="text-[9px] font-mono text-slate-500 truncate">
              Tools: {ag.permittedTools.join(', ')}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const CorePluginsAndDiagnosticsPanel: React.FC<{
  plugins: AugustPluginRecord[];
  diagnostics: SystemDiagnosticReport | null;
  onTogglePlugin: (pluginId: string, enabled: boolean) => Promise<void>;
  onRefreshDiagnostics: () => Promise<void>;
}> = ({ plugins, diagnostics, onTogglePlugin, onRefreshDiagnostics }) => {
  const [refreshing, setRefreshing] = useState(false);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* System Diagnostics & Recovery Backups */}
      <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-mono uppercase text-slate-400 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Self-Diagnostics &amp; Recovery Snapshots</span>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              void onRefreshDiagnostics().finally(() => setRefreshing(false));
            }}
            className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900 text-cyan-200 font-mono text-[11px] whitespace-nowrap"
          >
            {refreshing ? 'Checking...' : 'Run Self-Check'}
          </button>
        </div>

        {diagnostics ? (
          <>
            <div className="space-y-1.5 font-mono text-[11px]">
              {diagnostics.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="flex items-center justify-between gap-2 bg-slate-900/80 border border-slate-800 rounded px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : chk.status === 'warn' ? (
                      <Shield className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    )}
                    <span className="text-slate-200 shrink-0">{chk.name}</span>
                  </div>
                  <span className="text-slate-400 truncate text-right">{chk.detail}</span>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-1">
              <div className="text-[10px] font-mono uppercase text-slate-500">
                Verified Backup Snapshots ({diagnostics.backups.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {diagnostics.backups.map((b) => (
                  <span
                    key={b.id}
                    className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-cyan-300"
                  >
                    {b.id} ({b.fileCount} items)
                  </span>
                ))}
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">Click Run Self-Check to inspect system runtime and backups.</p>
        )}
      </div>

      {/* Plugin & Extension Gate Registry */}
      <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-3">
        <div className="text-xs font-mono uppercase text-slate-400 flex items-center gap-1.5">
          <Plug className="w-3.5 h-3.5 text-cyan-400" />
          <span>Core Plugin &amp; Adapter Registry ({plugins.length})</span>
        </div>
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
          {plugins.map((pl) => (
            <div
              key={pl.id}
              className="flex items-center justify-between gap-2 bg-slate-900/75 border border-slate-800 rounded px-2.5 py-2 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-100 truncate">
                  {pl.name}{' '}
                  <span className="font-mono text-[10px] text-slate-500">v{pl.version}</span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate">
                  {pl.permissions.join(' · ')}
                </div>
              </div>
              <button
                type="button"
                disabled={pl.id === 'plugin_ssrf_firewall'}
                onClick={() => void onTogglePlugin(pl.id, !pl.enabled)}
                className={`px-2 py-0.5 rounded font-mono text-[10px] border shrink-0 whitespace-nowrap disabled:opacity-60 ${
                  pl.status === 'Active'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : pl.status === 'Disabled'
                    ? 'border-slate-700 bg-slate-900 text-slate-400'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                }`}
              >
                {pl.status}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
