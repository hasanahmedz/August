import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Bot,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Code2,
  Cpu,
  Database,
  FolderOpen,
  Globe,
  LayoutDashboard,
  MessageSquare,
  Monitor,
  Palette,
  Settings,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { CommandSectionId } from '../../types/assistant';

export interface CommandNavItem {
  id: CommandSectionId;
  label: string;
  Icon: LucideIcon;
  badgeKey?: 'tasks' | 'conversations' | 'tools' | 'alerts';
}

export const COMMAND_NAV_ITEMS: CommandNavItem[] = [
  { id: 'command_center', label: 'Command Center', Icon: LayoutDashboard },
  { id: 'ai_core', label: 'AI Core', Icon: Cpu },
  { id: 'agents', label: 'Agents', Icon: Bot },
  { id: 'tasks', label: 'Tasks', Icon: CheckSquare, badgeKey: 'tasks' },
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
  { id: 'memory', label: 'Memory', Icon: Database },
  { id: 'conversations', label: 'Conversations', Icon: MessageSquare, badgeKey: 'conversations' },
  { id: 'knowledge', label: 'Knowledge Base', Icon: BookOpen },
  { id: 'tools_skills', label: 'Tools & Skills', Icon: Wrench, badgeKey: 'tools' },
  { id: 'workflows', label: 'Workflows', Icon: Workflow },
  { id: 'pc_control', label: 'PC Control', Icon: Monitor },
  { id: 'browser_control', label: 'Browser Control', Icon: Globe },
  { id: 'file_manager', label: 'File Manager', Icon: FolderOpen },
  { id: 'dev_studio', label: 'Developer Studio', Icon: Code2 },
  { id: 'creative_studio', label: 'Creative Studio', Icon: Palette },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export const COMMAND_SECTION_META: Record<
  CommandSectionId,
  { title: string; subtitle: string; Icon: LucideIcon }
> = {
  command_center: {
    title: 'AUGUST Command Center',
    subtitle: 'Unified Neural Operations & Telemetry Deck',
    Icon: LayoutDashboard,
  },
  ai_core: {
    title: 'AI Core Console',
    subtitle: 'Live Voice Reasoning, Subtitles & Citations',
    Icon: Cpu,
  },
  agents: {
    title: 'Multi-Agent Orchestrator',
    subtitle: 'Coding, Research, Memory, Browser, Task & System Agents',
    Icon: Bot,
  },
  tasks: {
    title: 'Tasks & Execution Board',
    subtitle: 'Priority Tasks, Active Timers & Execution Audit',
    Icon: CheckSquare,
  },
  calendar: {
    title: 'Mission Timeline & Schedules',
    subtitle: 'Persistent Alarms, Reminders & Timers',
    Icon: CalendarDays,
  },
  memory: {
    title: 'Long-Term Memory Constellation',
    subtitle: 'Approved Personal Facts, Nodes & Vault Governance',
    Icon: Database,
  },
  conversations: {
    title: 'Conversations & History',
    subtitle: 'Timestamped Dialogue Log & Query Replay',
    Icon: MessageSquare,
  },
  knowledge: {
    title: 'Knowledge Base (RAG Vault)',
    subtitle: 'Indexed Documents & Local Context Chunks',
    Icon: BookOpen,
  },
  tools_skills: {
    title: 'Tools, Skills & Public APIs',
    subtitle: 'Custom Skills, Public APIs Hub (2,493+), App Integrations & Smart Home',
    Icon: Wrench,
  },
  workflows: {
    title: 'Automation Workflows',
    subtitle: 'Proactive Topic Monitors & Multi-Step Routines',
    Icon: Workflow,
  },
  pc_control: {
    title: 'PC Control & Native Screen OCR',
    subtitle: 'Windows Companion, Multi-Monitor Capture & Hardware',
    Icon: Monitor,
  },
  browser_control: {
    title: 'Playwright Browser Control',
    subtitle: 'Live Headless Browser Automation & Safety Gate',
    Icon: Globe,
  },
  file_manager: {
    title: 'Local Workspace File Manager',
    subtitle: 'Authorized Directories, Quick Read & Sandbox Ops',
    Icon: FolderOpen,
  },
  dev_studio: {
    title: 'Developer & Bug Fix Studio',
    subtitle: 'Authorized Local Projects, Backups & Diagnostics',
    Icon: Code2,
  },
  creative_studio: {
    title: '3D / 2D / 1D Creative Studio',
    subtitle: 'Blender Generation, Concept Art & Audio Assets',
    Icon: Palette,
  },
  settings: {
    title: 'Command Center Settings',
    subtitle: 'LLM Providers, Companion Pairing, Voice & Security Audit',
    Icon: Settings,
  },
};

export { Activity };
