import React, { useState } from 'react';
import {
  CloudSun,
  MapPin,
  Mic,
  MicOff,
  Play,
  Send,
  Square,
  Terminal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { JarvisLogoState, WeatherBriefing } from '../../types/assistant';

interface CommandVoiceBarProps {
  coreState: JarvisLogoState;
  isLiveConnected: boolean;
  isFallbackRecording: boolean;
  isMuted: boolean;
  needsUserGesture: boolean;
  weatherCard: WeatherBriefing | null;
  commandInput: string;
  onChangeCommandInput: (val: string) => void;
  onSubmitCommand: (cmd: string) => void;
  onTalkClick: () => void;
  onStopSpeaking: () => void;
  onRunExecutiveBriefing: () => void;
  onRequestWeather: () => void;
}

export const CommandVoiceBar: React.FC<CommandVoiceBarProps> = ({
  coreState,
  isLiveConnected,
  isFallbackRecording,
  isMuted,
  needsUserGesture,
  weatherCard,
  commandInput,
  onChangeCommandInput,
  onSubmitCommand,
  onTalkClick,
  onStopSpeaking,
  onRunExecutiveBriefing,
  onRequestWeather,
}) => {
  const [showTextBar, setShowTextBar] = useState(false);
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { connection?: { effectiveType?: string } }).connection
      : undefined;
  const networkLabel = !isOnline
    ? 'Offline'
    : conn?.effectiveType
    ? `Online (${conn.effectiveType.toUpperCase()})`
    : 'Online';

  const statusPrompt = needsUserGesture
    ? 'Enable Auto-Voice'
    : isFallbackRecording
    ? 'Send Voice Command'
    : isLiveConnected
    ? isMuted
      ? 'Microphone Muted'
      : 'I am listening...'
    : coreState === 'speaking'
    ? 'August Speaking...'
    : 'Tap to command August';

  return (
    <footer className="shrink-0 border-t border-cyan-500/15 bg-[#050b17]/95 px-3 sm:px-5 py-2.5 space-y-2">
      {showTextBar && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = commandInput.trim();
            if (!clean) return;
            onChangeCommandInput('');
            onSubmitCommand(clean);
          }}
          className="max-w-2xl mx-auto flex items-center gap-2 rounded-xl border border-cyan-500/30 bg-[#081326] px-3 py-1.5"
        >
          <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <input
            type="text"
            value={commandInput}
            onChange={(e) => onChangeCommandInput(e.target.value)}
            placeholder='Command AUGUST (e.g. "Capture screen OCR", "Set timer 2m", "Weather update")'
            className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[11px] font-semibold whitespace-nowrap"
          >
            <Send className="w-3 h-3" />
            <span>Send</span>
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Left Telemetry Badges: Location, Weather (real only), Network */}
        <div className="hidden md:flex items-center gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/70 text-slate-300">
            <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <div className="leading-tight">
              <div className="text-[9px] uppercase text-slate-500">Location</div>
              <div className="font-medium text-slate-200 max-w-[120px] truncate">
                {weatherCard?.location || 'Local Session'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onRequestWeather}
            title="Fetch live grounded weather briefing"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/70 hover:border-cyan-500/40 text-slate-300 text-left transition-colors"
          >
            <CloudSun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <div className="leading-tight">
              <div className="text-[9px] uppercase text-slate-500">Weather</div>
              <div className="font-medium text-slate-200 max-w-[130px] truncate">
                {weatherCard
                  ? `${weatherCard.temperatureC || ''} ${weatherCard.condition}`.trim()
                  : 'Check Live'}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/70 text-slate-300">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            )}
            <div className="leading-tight">
              <div className="text-[9px] uppercase text-slate-500">Network</div>
              <div
                className={`font-medium ${
                  isOnline ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {networkLabel}
              </div>
            </div>
          </div>
        </div>

        {/* Center Voice Action Pill + Text Input Toggle */}
        <div className="flex-1 flex items-center justify-center gap-2">
          <div
            className="hidden sm:flex items-center gap-1 opacity-75"
            aria-hidden="true"
          >
            {[4, 8, 12, 6, 14, 9, 5].map((h, i) => (
              <span
                key={`l_${i}`}
                className={`w-0.5 rounded-full ${
                  isLiveConnected && !isMuted ? 'bg-cyan-400 animate-pulse' : 'bg-cyan-500/40'
                }`}
                style={{ height: `${h}px` }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={onTalkClick}
            className={`inline-flex items-center gap-3 px-5 py-2 rounded-full border transition-all shadow-[0_0_24px_rgba(34,211,238,0.2)] ${
              isLiveConnected
                ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-50'
                : 'border-cyan-400/50 bg-[#09182e] hover:bg-cyan-500/15 text-cyan-100'
            }`}
          >
            <span className="w-6 h-6 rounded-full bg-cyan-400/20 border border-cyan-400/50 flex items-center justify-center">
              {isMuted ? (
                <MicOff className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-cyan-300" />
              )}
            </span>
            <span className="text-left leading-tight">
              <span className="block font-hud text-[11px] font-bold tracking-[0.14em] text-cyan-100">
                TALK TO AUGUST
              </span>
              <span className="block text-[10px] font-mono text-cyan-300/85">
                {statusPrompt}
              </span>
            </span>
          </button>

          {coreState === 'speaking' && !isLiveConnected && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold"
            >
              <Square className="w-3 h-3" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowTextBar((prev) => !prev)}
            title="Toggle text command input"
            aria-label="Toggle text command input"
            className={`p-2 rounded-lg border transition-colors ${
              showTextBar
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-800 bg-slate-900/80 hover:border-cyan-500/35 text-slate-300'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
          </button>

          <div
            className="hidden sm:flex items-center gap-1 opacity-75"
            aria-hidden="true"
          >
            {[5, 9, 14, 6, 12, 8, 4].map((h, i) => (
              <span
                key={`r_${i}`}
                className={`w-0.5 rounded-full ${
                  isLiveConnected && !isMuted ? 'bg-cyan-400 animate-pulse' : 'bg-cyan-500/40'
                }`}
                style={{ height: `${h}px` }}
              />
            ))}
          </div>
        </div>

        {/* Right Executive Briefing CTA */}
        <button
          type="button"
          onClick={onRunExecutiveBriefing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-500/35 bg-[#081529] hover:bg-cyan-500/15 text-xs font-medium text-cyan-100 whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5 text-cyan-400" />
          <span>Executive Briefing</span>
        </button>
      </div>
    </footer>
  );
};
