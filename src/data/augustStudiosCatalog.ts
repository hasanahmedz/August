import type { StudioModuleSpec } from '../types/augustCore';

export const AUGUST_30_STUDIOS: StudioModuleSpec[] = [
  // Core & AI (6)
  { id: 'cmd_hub', number: 1, name: 'Unified Command Center', group: 'Core & AI', targetSection: 'command_center', description: 'Main bento command deck, 3D core orb/rig, and telemetry.', readiness: 'LIVE' },
  { id: 'ai_core', number: 2, name: 'AI Core Voice & Live Deck', group: 'Core & AI', targetSection: 'ai_core', description: 'Gemini 3.8 Live audio, subtitles, citations & quick commands.', readiness: 'LIVE' },
  { id: 'hybrid_brain', number: 3, name: 'Hybrid AI Provider & Router Lab', group: 'Core & AI', targetSection: 'settings', description: '12 Operating Modes, Gemini/OpenAI/Groq/Ollama probes & token metrics.', readiness: 'LIVE' },
  { id: 'agents_32', number: 4, name: '32-Agent Supervisor Console', group: 'Core & AI', targetSection: 'agents', description: 'Multi-agent planning, conflict gating & cancellation.', readiness: 'LIVE' },
  { id: 'az_skills', number: 5, name: 'A–Z Skill Factory & Test Runner', group: 'Core & AI', targetSection: 'tools_skills', description: '26 capability families (A–Z), custom skills & rollback.', readiness: 'LIVE' },
  { id: 'conversations', number: 6, name: 'Dialogue & Prompt Replay Lab', group: 'Core & AI', targetSection: 'conversations', description: 'Searchable transcripts & one-click query replay.', readiness: 'LIVE' },

  // Engineering & Data (8)
  { id: 'dev_ide', number: 7, name: 'Developer Workspace Studio', group: 'Engineering & Data', targetSection: 'dev_studio', description: 'Multi-file scaffolds, diffs & authorized project runner.', readiness: 'LIVE' },
  { id: 'bug_fixer', number: 8, name: 'Bug Fixer & Trace Debugger', group: 'Engineering & Data', targetSection: 'dev_studio', description: 'Stack-trace diagnosis, risk grading & backup-safe patches.', readiness: 'LIVE' },
  { id: 'testing_qa', number: 9, name: 'Automated QA & Test Runner', group: 'Engineering & Data', targetSection: 'tools_skills', description: 'Runs deterministic unit checks across A–Z skills.', readiness: 'LIVE' },
  { id: 'db_firestore', number: 10, name: 'Firestore & IndexedDB Vault', group: 'Engineering & Data', targetSection: 'settings', description: 'Named Firestore SDK probe & offline persistence cache.', readiness: 'LIVE' },
  { id: 'rag_knowledge', number: 11, name: 'Knowledge Base (RAG) Studio', group: 'Engineering & Data', targetSection: 'knowledge', description: 'Document upload, chunking & source citation index.', readiness: 'LIVE' },
  { id: 'memory_map', number: 12, name: 'Memory Constellation Vault', group: 'Engineering & Data', targetSection: 'memory', description: 'Approval-gated long-term personal memory graph.', readiness: 'LIVE' },
  { id: 'analytics_telemetry', number: 13, name: 'System & Usage Analytics', group: 'Engineering & Data', targetSection: 'settings', description: 'Host CPU/RAM/disk gauges, token counters & latency logs.', readiness: 'LIVE' },
  { id: 'file_explorer', number: 14, name: 'Workspace File Sandbox', group: 'Engineering & Data', targetSection: 'file_manager', description: 'Authorized directory picker, search & safe inspection.', readiness: 'LIVE' },

  // Creative & Media (7)
  { id: 'studio_3d', number: 15, name: '3D Modeling & Three.js Studio', group: 'Creative & Media', targetSection: 'creative_studio', description: 'Parametric articulated 3D objects & GLTF/OBJ export.', readiness: 'LIVE' },
  { id: 'studio_2d', number: 16, name: '2D Vector & Sprite Studio', group: 'Creative & Media', targetSection: 'creative_studio', description: '800x500 canvas concepts & PNG/SVG downloads.', readiness: 'LIVE' },
  { id: 'studio_1d', number: 17, name: '1D Math & Physics Plotter', group: 'Creative & Media', targetSection: 'creative_studio', description: 'Waveforms, equations, step breakdowns & CSV export.', readiness: 'LIVE' },
  { id: 'game_spec', number: 18, name: 'Game & Rig Blueprint Studio', group: 'Creative & Media', targetSection: 'creative_studio', description: 'Articulated character rigs & animation turn-tables.', readiness: 'LIVE' },
  { id: 'voice_studio', number: 19, name: 'Acoustic Voice & Wake Lab', group: 'Creative & Media', targetSection: 'settings', description: 'Porcupine/Speech wake, EN/BN profiles & voice tests.', readiness: 'LIVE' },
  { id: 'audio_sfx', number: 20, name: 'HUD Audio & Chime Synthesizer', group: 'Creative & Media', targetSection: 'settings', description: 'WebAudio wake, state & timer completion synthesis.', readiness: 'LIVE' },
  { id: 'docs_export', number: 21, name: 'Portable Backup & JSON Exporter', group: 'Creative & Media', targetSection: 'settings', description: 'Schema-versioned session backup & JSON restore.', readiness: 'LIVE' },

  // System & Automation (9)
  { id: 'tasks_board', number: 22, name: 'Mission Task & Execution Board', group: 'System & Automation', targetSection: 'tasks', description: 'Priority task tracking & verified tool audit trail.', readiness: 'LIVE' },
  { id: 'scheduler_studio', number: 23, name: 'Autonomous Timeline & Alarms', group: 'System & Automation', targetSection: 'calendar', description: 'Server-backed timers, daily alarms & snooze recovery.', readiness: 'LIVE' },
  { id: 'workflows_studio', number: 24, name: 'Workflow & Topic Watch Studio', group: 'System & Automation', targetSection: 'workflows', description: 'Event-triggered rules & proactive web monitors.', readiness: 'LIVE' },
  { id: 'browser_studio', number: 25, name: 'Playwright Browser Studio', group: 'System & Automation', targetSection: 'browser_control', description: 'Search, read_page & confirmation-gated automation.', readiness: 'LIVE' },
  { id: 'pc_companion', number: 26, name: 'Windows Desktop Companion Studio', group: 'System & Automation', targetSection: 'pc_control', description: 'CSPRNG-paired Windows bridge for apps & windows.', readiness: 'COMPANION' },
  { id: 'screen_ocr', number: 27, name: 'Native Screen Vision & RapidOCR', group: 'System & Automation', targetSection: 'pc_control', description: 'Multi-monitor/window capture with EN+BN RapidOCR.', readiness: 'COMPANION' },
  { id: 'calling_workspace', number: 28, name: 'Calling & Google Workspace Hub', group: 'System & Automation', targetSection: 'tools_skills', description: 'VIP contacts, Phone Link & Gmail/Calendar OAuth.', readiness: 'OAUTH' },
  { id: 'smart_home_iot', number: 29, name: 'Smart Home & App Hub', group: 'System & Automation', targetSection: 'tools_skills', description: 'Home Assistant entities, app privacy & notifications.', readiness: 'HYBRID' },
  { id: 'security_recovery', number: 30, name: 'Security, Plugins & Recovery Console', group: 'System & Automation', targetSection: 'settings', description: 'Runtime diagnostics, plugin gates & backup snapshots.', readiness: 'LIVE' },
];
