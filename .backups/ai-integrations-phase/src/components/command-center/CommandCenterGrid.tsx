import React from 'react';
import {
  Bot,
  CalendarDays,
  Camera,
  ChevronRight,
  Code2,
  Cpu,
  Database,
  Globe,
  HardDrive,
  ListTodo,
  Mic,
  Play,
  Plus,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type {
  AgenticStepItem,
  AppNotificationEntry,
  AugustOperatingModeId,
  AutomationWorkflow,
  BrowserAutomationSnapshot,
  CommandSectionId,
  CompanionConnectionStatus,
  CoreAvatarMode,
  ExecutionLogEntry,
  HardwareTelemetry,
  HomeAssistantEntity,
  JarvisLogoState,
  LlmProviderStatusItem,
  MemoryFact,
  MonitorUpdateItem,
  MultiAgentRun,
  ScheduledItem,
  ServerSystemMetrics,
  TaskItem,
} from '../../types/assistant';

interface CommandCenterGridProps {
  coreStageSlot: React.ReactNode;
  coreState: JarvisLogoState;
  avatarMode: CoreAvatarMode;
  onChangeAvatarMode: (mode: CoreAvatarMode) => void;
  isLiveConnected: boolean;
  voiceStatusDetail: string;
  memories: MemoryFact[];
  tasks: TaskItem[];
  schedules: ScheduledItem[];
  executionLogs: ExecutionLogEntry[];
  monitorUpdates: MonitorUpdateItem[];
  appNotifications: AppNotificationEntry[];
  workflows: AutomationWorkflow[];
  agentRuns: MultiAgentRun[];
  browserSnapshot: BrowserAutomationSnapshot;
  companionConnected: boolean;
  companionState?: CompanionConnectionStatus;
  pythonAgentConnected?: boolean;
  haConnected: boolean;
  haEntities: HomeAssistantEntity[];
  pcHardwareTelemetry: HardwareTelemetry | null;
  serverMetrics: ServerSystemMetrics | null;
  llmProviders: LlmProviderStatusItem[];
  messageCount: number;
  hudNowMs: number;
  activeModeId?: AugustOperatingModeId;
  onSelectSection: (section: CommandSectionId) => void;
  onQuickCreateTask: () => void;
  onCaptureScreenOcr: () => void;
  onStartVoiceChat: () => void;
  onRunFirstWorkflow: () => void;
}

const RadialGauge: React.FC<{
  label: string;
  percent: number | null;
  color: string;
  sublabel?: string;
}> = ({ label, percent, color, sublabel }) => {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const r = 26;
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 100) * circ;

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative w-16 h-16 flex items-center justify-center">
        <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90">
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="rgba(30,41,59,0.85)"
            strokeWidth="5"
          />
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke={percent === null ? 'rgba(71,85,105,0.4)' : color}
            strokeWidth="5"
            strokeDasharray={`${dash} ${circ}`}
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-[9px] uppercase text-slate-400">{label}</span>
          <span className="mt-0.5 font-mono tabular-nums text-xs font-bold text-slate-100">
            {percent === null ? '—' : `${Math.round(percent)}%`}
          </span>
        </div>
      </div>
      {sublabel && (
        <span className="text-[9px] font-mono text-slate-500 truncate max-w-[78px]">
          {sublabel}
        </span>
      )}
    </div>
  );
};

export const CommandCenterGrid: React.FC<CommandCenterGridProps> = ({
  coreStageSlot,
  coreState,
  avatarMode,
  onChangeAvatarMode,
  isLiveConnected,
  voiceStatusDetail,
  memories,
  tasks,
  schedules,
  executionLogs,
  monitorUpdates,
  appNotifications,
  workflows,
  agentRuns,
  browserSnapshot,
  companionConnected,
  companionState = 'offline',
  pythonAgentConnected = false,
  haConnected,
  haEntities,
  pcHardwareTelemetry,
  serverMetrics,
  llmProviders,
  messageCount,
  hudNowMs,
  activeModeId = 'hybrid',
  onSelectSection,
  onQuickCreateTask,
  onCaptureScreenOcr,
  onStartVoiceChat,
  onRunFirstWorkflow,
}) => {
  const connectedLlmsCount = llmProviders.filter((p) => p.status === 'Connected').length;
  const openTasks = tasks.filter((t) => !t.completed);
  const runningAgentsCount =
    (isLiveConnected ? 1 : 0) +
    (browserSnapshot.status === 'running' ? 1 : 0) +
    (companionConnected ? 1 : 0) +
    agentRuns.filter((r) => r.status === 'running').length;

  // Build real Live Intelligence Feed from actual updates, open high-priority tasks & execution logs
  const intelligenceItems = (() => {
    const items: Array<{
      id: string;
      badge: string;
      badgeClass: string;
      title: string;
      subtitle: string;
      targetSection: CommandSectionId;
    }> = [];

    for (const upd of monitorUpdates.slice(0, 2)) {
      items.push({
        id: `mon_${upd.id}`,
        badge: 'LIVE',
        badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
        title: upd.headline,
        subtitle: `${upd.sourceName || 'Watchlist'} · ${upd.topicTitle}`,
        targetSection: 'workflows',
      });
    }

    for (const t of openTasks.slice(0, 2)) {
      items.push({
        id: `task_${t.id}`,
        badge: t.priority === 'high' ? 'WARN' : 'TASK',
        badgeClass:
          t.priority === 'high'
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
            : 'bg-sky-500/20 text-sky-300 border-sky-500/35',
        title: t.title,
        subtitle: t.dueLabel ? `Due ${t.dueLabel}` : `${t.priority} priority`,
        targetSection: 'tasks',
      });
    }

    for (const n of appNotifications.filter((x) => x.status === 'unread').slice(0, 2)) {
      items.push({
        id: `notif_${n.id}`,
        badge: 'APP',
        badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35',
        title: `${n.sender}: ${n.preview}`,
        subtitle: n.appName,
        targetSection: 'tools_skills',
      });
    }

    for (const log of executionLogs.slice(0, 2)) {
      if (items.length >= 6) break;
      items.push({
        id: `log_${log.id}`,
        badge: log.status === 'FAILED' ? 'ERR' : 'INFO',
        badgeClass:
          log.status === 'FAILED'
            ? 'bg-rose-500/20 text-rose-300 border-rose-500/35'
            : 'bg-slate-800 text-cyan-300 border-cyan-500/30',
        title: log.command,
        subtitle: log.detail,
        targetSection: log.source === 'companion' ? 'pc_control' : 'tasks',
      });
    }

    return items.slice(0, 6);
  })();

  // Choose live PC hardware telemetry when Windows Companion is paired; else honest Command Server OS metrics
  const activeCpuPercent = companionConnected
    ? pcHardwareTelemetry?.cpuPercent ?? serverMetrics?.cpuPercent ?? null
    : serverMetrics?.cpuPercent ?? null;
  const activeRamPercent = companionConnected
    ? pcHardwareTelemetry?.ramPercent ?? serverMetrics?.ramPercent ?? null
    : serverMetrics?.ramPercent ?? null;
  const activeDiskPercent = companionConnected
    ? pcHardwareTelemetry?.diskPercent ?? serverMetrics?.diskPercent ?? null
    : serverMetrics?.diskPercent ?? null;
  const monitorSourceLabel = companionConnected
    ? 'Windows PC Telemetry'
    : 'Server Host Telemetry';

  // Build Mission Timeline from persistent schedules + tasks
  const timelineRows = (() => {
    const activeScheds = schedules
      .filter((s) => s.status === 'scheduled' || s.status === 'snoozed' || s.status === 'triggered')
      .slice(0, 4)
      .map((s) => {
        const dueMs = new Date(s.snoozedUntil || s.triggerAt).getTime();
        const deltaMin = Number.isNaN(dueMs)
          ? 0
          : Math.round((dueMs - hudNowMs) / 60000);
        const progress =
          s.status === 'triggered'
            ? 100
            : s.durationSeconds
            ? Math.max(
                8,
                Math.min(
                  100,
                  Math.round(
                    (1 - Math.max(0, dueMs - hudNowMs) / (s.durationSeconds * 1000)) * 100
                  )
                )
              )
            : 45;
        return {
          id: s.id,
          timeLabel: Number.isNaN(dueMs)
            ? '--:--'
            : new Date(dueMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          title: s.title,
          etaLabel:
            s.status === 'triggered'
              ? 'Due'
              : deltaMin <= 0
              ? 'Now'
              : deltaMin < 60
              ? `In ${deltaMin}m`
              : `In ${Math.round(deltaMin / 60)}h`,
          progress,
          done: s.status === 'triggered',
        };
      });

    if (activeScheds.length < 4) {
      for (const t of tasks.slice(0, 4 - activeScheds.length)) {
        activeScheds.push({
          id: `t_${t.id}`,
          timeLabel: t.priority.toUpperCase(),
          title: t.title,
          etaLabel: t.completed ? 'Done' : t.dueLabel || 'Queued',
          progress: t.completed ? 100 : t.priority === 'high' ? 68 : 35,
          done: t.completed,
        });
      }
    }
    return activeScheds.slice(0, 4);
  })();

  // Interactive constellation nodes generated deterministically from real Memory categories
  const constellationNodes = (() => {
    const groups = new Map<string, number>();
    for (const m of memories) {
      groups.set(m.category, (groups.get(m.category) || 0) + 1);
    }
    const entries = Array.from(groups.entries()).slice(0, 8);
    if (entries.length === 0) return [];
    return entries.map(([cat, count], idx) => {
      const x = 18 + ((idx * 34) % 190);
      const y = 16 + ((idx * 23 + count * 9) % 52);
      return { cat, count, x, y };
    });
  })();

  const agentsGrid = [
    {
      id: 'coding',
      name: 'Coding Agent',
      status: agentRuns.some((r) => r.status === 'running') ? 'Active' : 'Standby',
      color: 'text-emerald-300',
      barColor: 'bg-cyan-400',
      Icon: Code2,
      section: 'dev_studio' as CommandSectionId,
    },
    {
      id: 'research',
      name: 'Research Agent',
      status:
        coreState === 'searching' || monitorUpdates.length > 0 ? 'Active' : 'Standby',
      color: 'text-sky-300',
      barColor: 'bg-sky-400',
      Icon: Search,
      section: 'workflows' as CommandSectionId,
    },
    {
      id: 'memory',
      name: 'Memory Agent',
      status: memories.length > 0 ? 'Active' : 'Standby',
      color: 'text-indigo-300',
      barColor: 'bg-indigo-400',
      Icon: Database,
      section: 'memory' as CommandSectionId,
    },
    {
      id: 'browser',
      name: 'Browser Agent',
      status: browserSnapshot.status === 'running' ? 'Active' : 'Standby',
      color: browserSnapshot.status === 'running' ? 'text-emerald-300' : 'text-amber-300',
      barColor: 'bg-amber-400',
      Icon: Globe,
      section: 'browser_control' as CommandSectionId,
    },
    {
      id: 'task',
      name: 'Task Agent',
      status: openTasks.length > 0 ? 'Active' : 'Standby',
      color: 'text-sky-300',
      barColor: 'bg-cyan-300',
      Icon: ListTodo,
      section: 'tasks' as CommandSectionId,
    },
    {
      id: 'system',
      name: 'System Agent',
      status: companionConnected ? 'Active' : 'Standby',
      color: companionConnected ? 'text-emerald-300' : 'text-slate-400',
      barColor: 'bg-emerald-400',
      Icon: ShieldCheck,
      section: 'pc_control' as CommandSectionId,
    },
  ];

  // Combine verified server LLMs with real bridge connectors into a clean 3x3 matrix
  const matrixProviders: Array<{
    id: string;
    name: string;
    status: string;
    ok: boolean;
    tone: string;
    detail?: string;
    section: CommandSectionId;
  }> = [
    ...llmProviders.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      ok: p.status === 'Connected',
      tone:
        p.status === 'Connected'
          ? 'text-emerald-300 border-emerald-500/35 bg-emerald-950/25'
          : p.status === 'Error' || p.status === 'Degraded'
          ? 'text-rose-300 border-rose-500/35 bg-rose-950/25'
          : 'text-slate-400 border-slate-800 bg-slate-900/60',
      detail: p.detail,
      section: 'settings' as CommandSectionId,
    })),
    {
      id: 'companion',
      name: 'Win Companion',
      status: companionConnected
        ? pythonAgentConnected
          ? 'Connected'
          : 'Node Only'
        : companionState === 'connecting'
        ? 'Connecting'
        : 'Not Linked',
      ok: companionConnected,
      tone: companionConnected
        ? 'text-emerald-300 border-emerald-500/35 bg-emerald-950/25'
        : 'text-slate-400 border-slate-800 bg-slate-900/60',
      section: 'pc_control' as CommandSectionId,
    },
    {
      id: 'playwright',
      name: 'Browser Engine',
      status: browserSnapshot.status === 'running' ? 'Running' : 'Standby',
      ok: true,
      tone: 'text-cyan-300 border-cyan-500/30 bg-cyan-950/20',
      section: 'browser_control' as CommandSectionId,
    },
    {
      id: 'home_assistant',
      name: 'Home Assistant',
      status: haConnected ? `${haEntities.length} Entities` : 'Not Linked',
      ok: haConnected,
      tone: haConnected
        ? 'text-emerald-300 border-emerald-500/35 bg-emerald-950/25'
        : 'text-slate-400 border-slate-800 bg-slate-900/60',
      section: 'tools_skills' as CommandSectionId,
    },
  ].slice(0, 9);

  return (
    <div className="space-y-3.5">
      {/* ROW 1: AI Core Overview | Central 3D Sphere | Live Intelligence Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* AI CORE OVERVIEW */}
        <section className="lg:col-span-3 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              AI Core Overview
            </h2>
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
          </div>

          <div className="space-y-1.5">
            {[
              {
                label: 'AI Core',
                val: `${activeModeId.toUpperCase()} · ${coreState === 'idle' ? 'Standby' : coreState.toUpperCase()}`,
                tone: 'text-emerald-300',
                section: 'ai_core' as CommandSectionId,
              },
              {
                label: 'Memory',
                val: `${memories.length.toLocaleString()} Stored`,
                tone: 'text-cyan-300',
                section: 'memory' as CommandSectionId,
              },
              {
                label: 'Voice',
                val: isLiveConnected ? 'Online · Live' : 'Ready',
                tone: 'text-emerald-300',
                section: 'ai_core' as CommandSectionId,
              },
              {
                label: 'Agents',
                val: `${runningAgentsCount} / 32 Ready`,
                tone: 'text-sky-300',
                section: 'agents' as CommandSectionId,
              },
              {
                label: 'LLMs',
                val: `${connectedLlmsCount} Connected`,
                tone: connectedLlmsCount > 0 ? 'text-amber-300' : 'text-slate-400',
                section: 'settings' as CommandSectionId,
              },
              {
                label: 'PC Bridge',
                val: companionConnected
                  ? pythonAgentConnected
                    ? 'Paired + OCR'
                    : 'Node Only'
                  : 'Offline',
                tone: companionConnected ? 'text-emerald-300' : 'text-slate-400',
                section: 'pc_control' as CommandSectionId,
              },
            ].map((row) => (
              <button
                key={row.label}
                type="button"
                onClick={() => onSelectSection(row.section)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-800/90 bg-slate-950/65 hover:border-cyan-500/40 text-left transition-colors"
              >
                <span className="text-xs font-medium text-slate-200">{row.label}</span>
                <span className={`font-mono tabular-nums text-[11px] font-semibold ${row.tone}`}>
                  {row.val}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* CENTRAL 3D AI CORE SPHERE */}
        <section className="lg:col-span-6 rounded-xl border border-cyan-500/20 bg-[radial-gradient(circle_at_50%_45%,rgba(14,165,233,0.14),rgba(6,13,27,0.92)_72%)] p-3.5 flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between gap-2 z-10">
            <div className="text-[10px] font-mono text-cyan-300/80 uppercase tracking-wider truncate">
              {voiceStatusDetail}
            </div>
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/90 p-0.5 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => onChangeAvatarMode('orb')}
                className={`px-2 py-0.5 rounded transition-colors ${
                  avatarMode === 'orb'
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Orb
              </button>
              <button
                type="button"
                onClick={() => onChangeAvatarMode('character')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded transition-colors ${
                  avatarMode === 'character'
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <UserRound className="w-2.5 h-2.5" />
                <span>3D Rig</span>
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center">
            {coreStageSlot}
          </div>
        </section>

        {/* LIVE INTELLIGENCE FEED */}
        <section className="lg:col-span-3 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              Live Intelligence Feed
            </h2>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-950/35 text-[10px] font-mono text-emerald-300">
              <span>LIVE</span>
            </span>
          </div>

          <div className="flex-1 space-y-1.5 overflow-y-auto max-h-[270px] pr-0.5">
            {intelligenceItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-6 px-2 text-xs text-slate-400 space-y-1.5">
                <Sparkles className="w-5 h-5 text-cyan-400/70" />
                <p>No live alerts right now. Topic monitors, high-priority tasks, and PC logs stream here.</p>
              </div>
            ) : (
              intelligenceItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.targetSection)}
                  className="w-full text-left p-2 rounded-lg border border-slate-800/90 bg-slate-950/65 hover:border-cyan-500/40 transition-colors space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-100 truncate">
                      {item.title}
                    </span>
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${item.badgeClass}`}
                    >
                      {item.badge}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{item.subtitle}</div>
                </button>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => onSelectSection('workflows')}
            className="text-right text-[11px] font-medium text-cyan-300 hover:text-cyan-200 inline-flex items-center justify-end gap-1"
          >
            <span>View All Intelligence</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </section>
      </div>

      {/* ROW 2: Active Agents (3x2) | Mission Timeline | Quick Commands */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* ACTIVE AGENTS */}
        <section className="lg:col-span-5 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              Active Agents
            </h2>
            <button
              type="button"
              onClick={() => onSelectSection('agents')}
              className="text-[11px] text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-0.5"
            >
              <span>View All</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {agentsGrid.map(({ id, name, status, color, barColor, Icon, section }) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectSection(section)}
                className="p-2.5 rounded-lg border border-slate-800/90 bg-slate-950/65 hover:border-cyan-500/40 text-left space-y-2 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md border border-slate-700/80 bg-slate-900 flex items-center justify-center shrink-0">
                    <Icon className={`w-3.5 h-3.5 ${color}`} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-100 truncate">
                      {name}
                    </div>
                    <div className={`text-[10px] font-mono ${color}`}>● {status}</div>
                  </div>
                </div>
                <div className="flex items-end gap-0.5 h-2.5" aria-hidden="true">
                  {[3, 6, 4, 8, 5, 7, 4, 6, 3, 5].map((h, i) => (
                    <span
                      key={i}
                      className={`flex-1 rounded-full ${
                        status === 'Active' ? barColor : 'bg-slate-700'
                      } opacity-80`}
                      style={{ height: `${h}px` }}
                    />
                  ))}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* MISSION TIMELINE */}
        <section className="lg:col-span-4 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              Mission Timeline
            </h2>
            <span className="text-[10px] font-mono text-slate-400">Today</span>
          </div>

          <div className="flex-1 space-y-2">
            {timelineRows.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-400">
                No scheduled reminders or tasks yet.
              </div>
            ) : (
              timelineRows.map((row) => (
                <div key={row.id} className="space-y-1 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0 w-14">
                      {row.timeLabel}
                    </span>
                    <span className="flex-1 text-slate-100 truncate font-medium">
                      {row.title}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[10px] shrink-0 ${
                        row.done ? 'text-emerald-300' : 'text-cyan-300'
                      }`}
                    >
                      {row.etaLabel}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        row.done
                          ? 'bg-emerald-400'
                          : 'bg-gradient-to-r from-cyan-500 to-sky-400'
                      }`}
                      style={{ width: `${row.progress}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => onSelectSection('calendar')}
            className="text-center text-[11px] font-medium text-cyan-300 hover:text-cyan-200 inline-flex items-center justify-center gap-1"
          >
            <span>View Full Schedule</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </section>

        {/* QUICK COMMANDS */}
        <section className="lg:col-span-3 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              Quick Commands
            </h2>
            <Bot className="w-3.5 h-3.5 text-cyan-400" />
          </div>

          <div className="space-y-1.5">
            {[
              { label: 'Start New Task', Icon: Plus, action: onQuickCreateTask },
              {
                label: 'Open Calendar',
                Icon: CalendarDays,
                action: () => onSelectSection('calendar'),
              },
              {
                label: 'Capture Screen OCR',
                Icon: Camera,
                action: onCaptureScreenOcr,
              },
              { label: 'Start Voice Chat', Icon: Mic, action: onStartVoiceChat },
              {
                label:
                  workflows.length > 0
                    ? `Run: ${workflows[0].name}`
                    : 'Run Workflow',
                Icon: Play,
                action: onRunFirstWorkflow,
              },
            ].map(({ label, Icon, action }) => (
              <button
                key={label}
                type="button"
                onClick={action}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-slate-800/90 bg-slate-950/65 hover:border-cyan-500/45 hover:bg-cyan-500/10 text-xs font-medium text-slate-200 transition-colors"
              >
                <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* ROW 3: System Monitor | Memory Insights | LLM Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* SYSTEM MONITOR */}
        <section className="lg:col-span-3 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              System Monitor
            </h2>
            <Server className="w-3.5 h-3.5 text-cyan-400" />
          </div>

          <div className="flex items-center justify-around gap-2 py-1">
            <RadialGauge
              label="CPU"
              percent={activeCpuPercent}
              color="#38bdf8"
              sublabel={
                companionConnected && pcHardwareTelemetry?.cpuCores
                  ? `${pcHardwareTelemetry.cpuCores} cores`
                  : serverMetrics?.cpuCores
                  ? `${serverMetrics.cpuCores} cores`
                  : undefined
              }
            />
            <RadialGauge
              label="RAM"
              percent={activeRamPercent}
              color="#22d3ee"
              sublabel={
                serverMetrics
                  ? `${serverMetrics.ramUsedGb}/${serverMetrics.ramTotalGb} GB`
                  : undefined
              }
            />
            <RadialGauge
              label="Disk"
              percent={activeDiskPercent}
              color="#10b981"
              sublabel={
                companionConnected && pcHardwareTelemetry?.diskTotalGb
                  ? `${pcHardwareTelemetry.diskUsedGb ?? 0}/${pcHardwareTelemetry.diskTotalGb} GB`
                  : serverMetrics?.diskTotalGb
                  ? `${serverMetrics.diskUsedGb}/${serverMetrics.diskTotalGb} GB`
                  : undefined
              }
            />
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
            <span className="inline-flex items-center gap-1 truncate">
              <HardDrive className="w-3 h-3 text-cyan-400 shrink-0" />
              <span>{monitorSourceLabel}</span>
            </span>
            <button
              type="button"
              onClick={() => onSelectSection('pc_control')}
              className="text-cyan-300 hover:text-cyan-200 shrink-0"
            >
              Details
            </button>
          </div>
        </section>

        {/* MEMORY INSIGHTS */}
        <section className="lg:col-span-4 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              Memory Insights
            </h2>
            <Database className="w-3.5 h-3.5 text-cyan-400" />
          </div>

          <div className="flex items-center justify-between gap-3">
            {/* SVG Memory Node Graph */}
            <div className="flex-1 min-w-0">
              <svg
                viewBox="0 0 220 72"
                className="w-full h-[76px] rounded-lg bg-slate-950/60 border border-slate-800/80"
                role="img"
                aria-label="Memory category graph"
              >
                {constellationNodes.map((n, idx) => {
                  const next = constellationNodes[(idx + 1) % constellationNodes.length];
                  if (!next || constellationNodes.length < 2) return null;
                  return (
                    <line
                      key={`e_${n.cat}`}
                      x1={n.x}
                      y1={n.y}
                      x2={next.x}
                      y2={next.y}
                      stroke="rgba(34,211,238,0.28)"
                      strokeWidth="1"
                    />
                  );
                })}
                {constellationNodes.map((n) => (
                  <g key={n.cat}>
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={Math.min(7, 3 + n.count * 0.5)}
                      fill="#22d3ee"
                      fillOpacity="0.85"
                    />
                    <title>{`${n.cat}: ${n.count} memories`}</title>
                  </g>
                ))}
              </svg>
              <button
                type="button"
                onClick={() => onSelectSection('memory')}
                className="mt-1.5 text-[11px] font-medium text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-0.5"
              >
                <span>View Memory Map</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Real Telemetry Counters */}
            <div className="space-y-1.5 text-right shrink-0">
              <div>
                <div className="text-[10px] text-slate-400">Memories</div>
                <div className="font-mono tabular-nums text-sm font-bold text-slate-100">
                  {memories.length.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Session Turns</div>
                <div className="font-mono tabular-nums text-sm font-bold text-cyan-300">
                  {messageCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Tool Calls</div>
                <div className="font-mono tabular-nums text-sm font-bold text-emerald-300">
                  {executionLogs.length}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* LLM STATUS (REAL SERVER-VERIFIED PROVIDERS ONLY) */}
        <section className="lg:col-span-5 rounded-xl border border-cyan-500/20 bg-[#081326]/85 p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-hud text-[11px] font-semibold tracking-[0.14em] text-cyan-200 uppercase">
              LLM &amp; Provider Status
            </h2>
            <span className="font-mono tabular-nums text-[10px] text-emerald-300">
              {connectedLlmsCount} LLM Connected
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {matrixProviders.map((prov) => (
              <button
                key={prov.id}
                type="button"
                title={prov.detail || `${prov.name}: ${prov.status}`}
                onClick={() => onSelectSection(prov.section)}
                className={`px-2.5 py-2 rounded-lg border text-left transition-colors hover:border-cyan-500/45 ${prov.tone}`}
              >
                <div className="text-[11px] font-semibold text-slate-100 truncate">
                  {prov.name}
                </div>
                <div className="text-[10px] font-mono truncate">{prov.status}</div>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onSelectSection('settings')}
            className="text-center text-[11px] font-medium text-cyan-300 hover:text-cyan-200 inline-flex items-center justify-center gap-1"
          >
            <span>Manage Providers</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </section>
      </div>
    </div>
  );
};
