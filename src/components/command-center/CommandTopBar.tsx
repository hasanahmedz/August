import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  LogIn,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  PanelRight,
  Search,
  Settings,
} from 'lucide-react';
import type {
  AugustOperatingModeId,
  CommandSectionId,
  CompanionConnectionStatus,
  GeminiQuotaStatus,
} from '../../types/assistant';

interface CommandTopBarProps {
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  companionState?: CompanionConnectionStatus;
  companionConnected: boolean;
  quotaStatus: GeminiQuotaStatus;
  activeAlertsCount: number;
  activeModeId?: AugustOperatingModeId;
  isFullscreen: boolean;
  showLegacySidePanels: boolean;
  onToggleFullscreen: () => void;
  onToggleLegacySidePanels: () => void;
  onOpenSearch: () => void;
  onOpenMobileNav: () => void;
  onSelectSection: (section: CommandSectionId) => void;
}

export const CommandTopBar: React.FC<CommandTopBarProps> = ({
  user,
  authLoading,
  onSignIn,
  onSignOut,
  companionState = 'offline',
  companionConnected,
  quotaStatus,
  activeAlertsCount,
  activeModeId = 'hybrid',
  isFullscreen,
  showLegacySidePanels,
  onToggleFullscreen,
  onToggleLegacySidePanels,
  onOpenSearch,
  onOpenMobileNav,
  onSelectSection,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const systemHealth = !isOnline
    ? { label: 'OFFLINE', dot: 'bg-rose-400', tone: 'text-rose-300 border-rose-500/35 bg-rose-950/35' }
    : quotaStatus.limited || companionState === 'error'
    ? { label: 'DEGRADED', dot: 'bg-amber-400', tone: 'text-amber-200 border-amber-500/35 bg-amber-950/35' }
    : {
        label: companionConnected ? 'OPTIMAL · PC PAIRED' : 'OPTIMAL',
        dot: 'bg-emerald-400',
        tone: 'text-emerald-200 border-emerald-500/35 bg-emerald-950/30',
      };

  const dateText = now.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeText = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <header className="h-14 shrink-0 px-3 sm:px-5 border-b border-cyan-500/15 bg-[#060d1b]/95 flex items-center justify-between gap-3">
      {/* Left Cluster: Mobile drawer button + System Status Indicator */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open command sidebar"
          className="lg:hidden p-1.5 rounded-lg border border-slate-800 bg-slate-900/90 text-slate-300 hover:text-white"
        >
          <Menu className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('pc_control')}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[11px] font-hud tracking-wider uppercase whitespace-nowrap ${systemHealth.tone}`}
        >
          <span className="text-slate-300 hidden sm:inline">SYSTEM STATUS</span>
          <span className={`w-2 h-2 rounded-full ${systemHealth.dot}`} />
          <span>{systemHealth.label}</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('settings')}
          title="Switch AUGUST Operating Mode"
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/35 hover:border-cyan-400/50 text-[10px] font-mono uppercase tracking-wider text-cyan-200 whitespace-nowrap"
        >
          <span className="text-slate-400">MODE</span>
          <span className="font-semibold text-cyan-300">{activeModeId}</span>
        </button>
      </div>

      {/* Center Cluster: Live Date & Ticking Clock */}
      <div className="hidden md:flex flex-col items-center justify-center leading-tight">
        <span className="text-[11px] text-slate-400 font-medium">{dateText}</span>
        <span className="font-hud text-base font-bold tracking-[0.12em] text-cyan-300 tabular-nums">
          {timeText}
        </span>
      </div>

      {/* Right Cluster: Search, Fullscreen, Side HUDs, Alerts, Settings, Operator */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900/80 hover:border-cyan-500/40 text-xs text-slate-400 hover:text-slate-200 transition-colors"
        >
          <Search className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Search...</span>
          <kbd className="hidden xl:inline text-[10px] font-mono px-1 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-500">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          aria-label="Toggle fullscreen"
          className="p-2 rounded-lg border border-slate-800 bg-slate-900/80 hover:border-cyan-500/35 text-slate-300 hover:text-white"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={onToggleLegacySidePanels}
          title="Toggle Quick Side Drawers"
          aria-label="Toggle quick side drawers"
          className={`p-2 rounded-lg border transition-colors ${
            showLegacySidePanels
              ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white'
          }`}
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('tools_skills')}
          title="Notifications & App Alerts"
          aria-label="Notifications"
          className="relative p-2 rounded-lg border border-slate-800 bg-slate-900/80 hover:border-cyan-500/35 text-slate-300 hover:text-white"
        >
          <Bell className="w-3.5 h-3.5" />
          {activeAlertsCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-cyan-400 text-slate-950 text-[9px] font-mono font-bold flex items-center justify-center">
              {activeAlertsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('settings')}
          title="Command Settings"
          aria-label="Settings"
          className="p-2 rounded-lg border border-slate-800 bg-slate-900/80 hover:border-cyan-500/35 text-slate-300 hover:text-white"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {!authLoading &&
          (user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Signed in as ${user.email || user.displayName || user.uid} — Click to sign out`}
              className="flex items-center gap-2 pl-2.5 pr-2 py-1 rounded-lg border border-cyan-500/25 bg-slate-900/90 hover:bg-slate-800 text-left"
            >
              <div className="hidden sm:block leading-tight">
                <div className="text-[11px] font-semibold text-slate-100 truncate max-w-[110px]">
                  {user.displayName || 'Operator'}
                </div>
                <div className="text-[9px] font-mono text-cyan-400/80">Commander</div>
              </div>
              <LogOut className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-xs font-medium text-cyan-200 whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          ))}
      </div>
    </header>
  );
};
