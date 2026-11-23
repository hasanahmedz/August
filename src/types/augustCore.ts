import type { AiMode, CommandSectionId } from './assistant';

export type AugustOperatingModeId =
  | 'hybrid'
  | 'standard'
  | 'fast'
  | 'pro'
  | 'offline'
  | 'developer'
  | 'creative'
  | 'agent'
  | 'research'
  | 'privacy'
  | 'automation'
  | 'recovery';

export interface AugustOperatingModeSpec {
  id: AugustOperatingModeId;
  label: string;
  badge: string;
  mappedAiMode: AiMode;
  description: string;
  allowCloudModels: boolean;
  allowLocalFallback: boolean;
  allowExternalSideEffects: boolean;
  strictConfirmationGate: boolean;
  preferredProviders: HybridProviderId[];
  highlightedAgents: SpecialistAgentId[];
}

export type HybridProviderId =
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'claude'
  | 'openrouter'
  | 'ollama'
  | 'local_deterministic';

export interface HybridProviderRuntimeItem {
  id: HybridProviderId;
  name: string;
  roleLabel?: string;
  tier: 'cloud_primary' | 'cloud_optional' | 'local_runtime' | 'builtin_engine';
  configured: boolean;
  enabled: boolean;
  reachable: boolean;
  status: 'Connected' | 'Ready (Local)' | 'Degraded' | 'Disabled' | 'Waiting for API Key' | 'Offline' | 'Error';
  detail: string;
  defaultModel: string;
  selectedModel?: string;
  availableModels?: string[];
  keySource?: 'env' | 'vault' | 'companion' | 'none';
  keyHint?: string;
  lastError?: string;
  requestCount: number;
  successCount: number;
  errorCount: number;
  totalTokens: number;
  lastLatencyMs?: number;
  lastCheckedAt?: string;
}

export interface HybridRouteResult {
  ok: boolean;
  providerId: HybridProviderId;
  model: string;
  modeId: AugustOperatingModeId;
  text: string;
  latencyMs: number;
  tokensUsed: number;
  fallbackUsed: boolean;
  fallbackReason?: string;
  taskRole?: string;
  attemptedChain?: string[];
}

export type SpecialistAgentDomain =
  | 'core'
  | 'engineering'
  | 'knowledge'
  | 'creative'
  | 'system';

export type SpecialistAgentId =
  | 'supervisor_orchestrator'
  | 'planner_agent'
  | 'router_agent'
  | 'context_agent'
  | 'decision_agent'
  | 'coder_agent'
  | 'debugger_agent'
  | 'architect_agent'
  | 'code_reviewer_agent'
  | 'qa_tester_agent'
  | 'devops_recovery_agent'
  | 'research_agent'
  | 'memory_agent'
  | 'rag_knowledge_agent'
  | 'document_analyst_agent'
  | 'data_analytics_agent'
  | 'browser_agent'
  | 'task_agent'
  | 'scheduler_agent'
  | 'translator_en_bn_agent'
  | 'voice_speech_agent'
  | 'conversation_agent'
  | 'creative_3d_agent'
  | 'creative_2d_agent'
  | 'creative_1d_agent'
  | 'audio_sfx_agent'
  | 'game_spec_agent'
  | 'windows_companion_agent'
  | 'screen_vision_ocr_agent'
  | 'security_auditor_agent'
  | 'privacy_guard_agent'
  | 'smart_home_call_agent';

export interface SpecialistAgentSpec {
  id: SpecialistAgentId;
  name: string;
  domain: SpecialistAgentDomain;
  roleSummary: string;
  permittedTools: string[];
  modeAffinity: AugustOperatingModeId[];
  conflictNotes: string;
  requiresCompanion?: boolean;
  requiresCloud?: boolean;
}

export type SkillLetterGroup =
  | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M'
  | 'N' | 'O' | 'P' | 'Q' | 'R' | 'S' | 'T' | 'U' | 'V' | 'W' | 'X' | 'Y' | 'Z';

export type SkillLifecycleStatus =
  | 'AVAILABLE'
  | 'CONNECTED'
  | 'IN DEVELOPMENT'
  | 'PLANNED'
  | 'TESTING'
  | 'DISABLED'
  | 'UNAVAILABLE';

export type SkillHonestClassification =
  | 'FULLY IMPLEMENTED'
  | 'PARTIALLY IMPLEMENTED'
  | 'CONNECTED AND TESTED'
  | 'WAITING FOR API KEY'
  | 'WAITING FOR DEVICE PERMISSION'
  | 'PLANNED'
  | 'NOT SUPPORTED';

export interface AugustSkillTestCase {
  id: string;
  name: string;
  input: Record<string, unknown>;
  expectOk: boolean;
  assertField?: string;
}

export interface AugustSkillRegistryEntry {
  skillId: string;
  name: string;
  description: string;
  category: string;
  letterGroup: SkillLetterGroup;
  version: string;
  dependencies: string[];
  requiredPermissions: string[];
  inputSchema: Record<string, string>;
  outputSchema: Record<string, string>;
  executionHandler: string;
  errorHandling: string;
  status: SkillLifecycleStatus;
  classification: SkillHonestClassification;
  documentation: string;
  testCases: AugustSkillTestCase[];
  compatibility: Array<'web' | 'windows' | 'server' | 'offline'>;
  runtimeRequirement?:
    | 'none'
    | 'gemini_key'
    | 'openai_key'
    | 'groq_key'
    | 'ollama_url'
    | 'windows_companion'
    | 'google_oauth'
    | 'home_assistant'
    | 'playwright';
  runtimeReason?: string;
}

export interface SkillExecutionResult {
  ok: boolean;
  skillId: string;
  status: 'COMPLETED' | 'BLOCKED' | 'FAILED';
  durationMs: number;
  output?: Record<string, unknown>;
  error?: string;
}

export interface SupervisorStepOutput {
  index: number;
  agentId: SpecialistAgentId;
  agentName: string;
  domain: SpecialistAgentDomain;
  task: string;
  status: 'pending' | 'running' | 'completed' | 'blocked' | 'cancelled' | 'failed';
  outputSummary: string;
  durationMs: number;
}

export interface SupervisorRunRecord {
  runId: string;
  goal: string;
  modeId: AugustOperatingModeId;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  conflictWarnings: string[];
  steps: SupervisorStepOutput[];
  summary: string;
  startedAt: string;
  completedAt?: string;
}

export interface AugustPluginRecord {
  id: string;
  name: string;
  category: 'ai_provider' | 'os_bridge' | 'browser' | 'smart_home' | 'workspace' | 'security';
  version: string;
  enabled: boolean;
  configured: boolean;
  permissions: string[];
  status: 'Active' | 'Disabled' | 'Waiting for Setup';
  description: string;
}

export interface StudioModuleSpec {
  id: string;
  number: number;
  name: string;
  group: 'Core & AI' | 'Engineering & Data' | 'Creative & Media' | 'System & Automation';
  targetSection: CommandSectionId;
  description: string;
  readiness: 'LIVE' | 'COMPANION' | 'OAUTH' | 'HYBRID';
}

export interface SystemDiagnosticCheck {
  id: string;
  name: string;
  category: 'runtime' | 'storage' | 'ai' | 'security' | 'bridge';
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  latencyMs?: number;
}

export interface BackupSnapshotRecord {
  id: string;
  label: string;
  fileCount: number;
  createdAt: string;
  path: string;
}

export interface SystemDiagnosticReport {
  generatedAt: string;
  modeId: AugustOperatingModeId;
  overallStatus: 'optimal' | 'degraded' | 'recovery';
  checks: SystemDiagnosticCheck[];
  backups: BackupSnapshotRecord[];
}
