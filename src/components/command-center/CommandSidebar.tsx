import React from 'react';
import { Mic, MicOff, Sparkles, X } from 'lucide-react';
import type { CommandSectionId, JarvisLogoState } from '../../types/assistant';
import { COMMAND_NAV_ITEMS } from './CommandCenterConfig';

interface CommandSidebarProps {
  activeSection: CommandSectionId;
  onSelectSection: (section: CommandSectionId) => void;
  badges: {
    tasks: number;
    conversations: number;
    tools: number;
  };
  coreState: JarvisLogoState;
  isLiveConnected: boolean;
  isMuted: boolean;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  onTapVoiceOrb: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const CommandSidebar: React.FC<CommandSidebarProps> = ({
  activeSection,
  onSelectSection,
  badges,
  coreState,
  isLiveConnected,
  isMuted,
  focusMode,
  onToggleFocusMode,
  onTapVoiceOrb,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const voiceStateLabel = isMuted
    ? 'Muted'
    : coreState === 'listening' || coreState === 'waking'
    ? 'Listening...'
    : coreState === 'speaking'
    ? 'Speaking...'
    : coreState === 'thinking' || coreState === 'executing'
    ? 'Processing...'
    : coreState === 'standby'
    ? 'Wake Standby'
    : 'Voice Ready';

  const content = (
    <aside
      aria-label="AUGUST Command Center Navigation"
      className="w-[228px] shrink-0 h-full bg-[#060d1b]/95 border-r border-cyan-500/15 flex flex-col justify-between select-none"
    >
      {/* Top Brand Crest */}
      <div className="px-3.5 pt-3.5 pb-3 border-b border-cyan-500/15 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            onSelectSection('command_center');
            onCloseMobile?.();
          }}
          className="flex items-center gap-2.5 text-left group"
        >
          <div className="relative w-9 h-9 rounded-full border border-cyan-400/50 bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.35),rgba(6,13,27,0.95))] flex items-center justify-center shadow-[0_0_16px_rgba(34,211,238,0.28)] shrink-0">
            <span className="w-3 h-3 rounded-full bg-cyan-300 shadow-[0_0_10px_#22d3ee]" />
          </div>
          <div className="min-w-0">
            <div className="font-hud text-sm font-bold tracking-[0.18em] text-cyan-50 group-hover:text-cyan-300 transition-colors leading-none">
              AUGUST
            </div>
            <div className="mt-1 text-[9px] font-mono uppercase tracking-[0.18em] text-cyan-400/80 leading-none truncate">
              J.A.R.V.I.S. CORE
            </div>
          </div>
        </button>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation drawer"
            className="lg:hidden p-1 text-slate-400 hover:text-white rounded"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 16 Navigation Items */}
      <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5">
        {COMMAND_NAV_ITEMS.map(({ id, label, Icon, badgeKey }) => {
          const isActive = activeSection === id;
          const badgeValue =
            badgeKey === 'tasks'
              ? badges.tasks
              : badgeKey === 'conversations'
              ? badges.conversations
              : badgeKey === 'tools'
              ? badges.tools
              : 0;

          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectSection(id);
                onCloseMobile?.();
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-all ${
                isActive
                  ? 'bg-cyan-500/15 text-cyan-100 border border-cyan-400/40 shadow-[inset_0_0_14px_rgba(34,211,238,0.12)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/70 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-cyan-300' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{label}</span>
              </span>
              {badgeValue > 0 && (
                <span
                  className={`font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                    isActive
                      ? 'bg-cyan-400/25 text-cyan-200 border border-cyan-400/40'
                      : 'bg-slate-800/90 text-slate-300 border border-slate-700/70'
                  }`}
                >
                  {badgeValue}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Docked Voice Status Card + Focus Mode */}
      <div className="p-2.5 border-t border-cyan-500/15 space-y-2 bg-[#050b17]/90">
        <div className="rounded-xl border border-cyan-500/25 bg-[#081326]/90 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-1.5 text-[10px] font-hud tracking-wider text-cyan-300 uppercase">
            <span>VOICE STATUS</span>
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isLiveConnected
                  ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                  : coreState === 'standby'
                  ? 'bg-cyan-400'
                  : 'bg-slate-500'
              }`}
            />
          </div>

          {/* Subtle Frequency Waveform Strip */}
          <div className="flex items-center justify-center gap-0.5 h-5" aria-hidden="true">
            {[0.35, 0.7, 0.45, 0.9, 0.55, 1, 0.65, 0.85, 0.4, 0.75, 0.5, 0.85, 0.4].map(
              (h, idx) => (
                <span
                  key={idx}
                  className={`w-0.5 rounded-full transition-all ${
                    isLiveConnected && !isMuted
                      ? 'bg-cyan-400 animate-pulse'
                      : coreState === 'standby'
                      ? 'bg-cyan-500/60'
                      : 'bg-slate-700'
                  }`}
                  style={{
                    height: `${Math.round((isLiveConnected ? h : h * 0.45) * 18)}px`,
                    animationDelay: `${idx * 70}ms`,
                  }}
                />
              )
            )}
          </div>

          <div className="text-center text-[10px] font-mono text-slate-300">
            {voiceStateLabel}
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={onTapVoiceOrb}
              aria-label="Toggle voice session"
              className={`w-11 h-11 rounded-full border flex items-center justify-center transition-all ${
                isLiveConnected
                  ? isMuted
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.3)]'
                    : 'border-cyan-300 bg-cyan-500/25 text-cyan-100 shadow-[0_0_22px_rgba(34,211,238,0.45)]'
                  : 'border-cyan-500/45 bg-slate-900/90 hover:bg-cyan-500/15 text-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.2)]'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          </div>
          <div className="text-center text-[10px] text-slate-400">
            {isLiveConnected ? (isMuted ? 'Tap to Unmute' : 'Session Live') : 'Tap to Speak'}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleFocusMode}
          className={`w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
            focusMode
              ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
              : 'border-slate-700/80 bg-slate-900/80 hover:bg-slate-800 text-slate-300'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          <span>{focusMode ? 'Focus Mode: On' : 'Focus Mode'}</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Permanent Rail */}
      <div className="hidden lg:block h-full shrink-0">{content}</div>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
