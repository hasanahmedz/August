import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckSquare, Database, MessageSquare, Search, X } from 'lucide-react';
import type {
  AssistantMessage,
  CommandSectionId,
  KnowledgeDocItem,
  MemoryFact,
  TaskItem,
} from '../../types/assistant';
import { COMMAND_NAV_ITEMS } from './CommandCenterConfig';

interface CommandSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: TaskItem[];
  memories: MemoryFact[];
  messages: AssistantMessage[];
  knowledgeDocs: KnowledgeDocItem[];
  onSelectSection: (section: CommandSectionId) => void;
  onRunCommand: (command: string) => void;
}

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  isOpen,
  onClose,
  tasks,
  memories,
  messages,
  knowledgeDocs,
  onSelectSection,
  onRunCommand,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [isOpen]);

  const q = query.trim().toLowerCase();

  const matchedSections = useMemo(
    () =>
      COMMAND_NAV_ITEMS.filter(
        (n) => !q || n.label.toLowerCase().includes(q) || n.id.toLowerCase().includes(q)
      ).slice(0, 6),
    [q]
  );

  const matchedTasks = useMemo(
    () =>
      tasks
        .filter((t) => !q || t.title.toLowerCase().includes(q))
        .slice(0, 4),
    [tasks, q]
  );

  const matchedMemories = useMemo(
    () =>
      memories
        .filter(
          (m) =>
            !q ||
            m.key.toLowerCase().includes(q) ||
            m.value.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q)
        )
        .slice(0, 4),
    [memories, q]
  );

  const matchedMessages = useMemo(
    () =>
      q
        ? messages
            .filter((m) => m.text.toLowerCase().includes(q))
            .slice(-3)
            .reverse()
        : [],
    [messages, q]
  );

  const matchedDocs = useMemo(
    () =>
      q
        ? knowledgeDocs.filter((d) => d.fileName.toLowerCase().includes(q)).slice(0, 3)
        : [],
    [knowledgeDocs, q]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4">
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-xl rounded-2xl border border-cyan-500/35 bg-[#071122] shadow-[0_24px_80px_rgba(0,0,0,0.65)] overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-cyan-500/15">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && query.trim()) {
                onRunCommand(query.trim());
                onClose();
              }
            }}
            placeholder="Search sections, tasks, memories, docs — or press Enter to command AUGUST..."
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-3 space-y-3 text-xs">
          {q && (
            <button
              type="button"
              onClick={() => {
                onRunCommand(query.trim());
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-cyan-500/35 bg-cyan-500/15 text-cyan-100"
            >
              <span>Execute Command: &ldquo;{query.trim()}&rdquo;</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {matchedSections.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-1">
                Navigation Sections
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {matchedSections.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onSelectSection(id);
                      onClose();
                    }}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-slate-800 bg-slate-900/70 hover:border-cyan-500/40 text-slate-200 text-left"
                  >
                    <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedTasks.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-1">
                Tasks
              </div>
              {matchedTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onSelectSection('tasks');
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/60 hover:border-cyan-500/40 text-left"
                >
                  <span className="flex items-center gap-2 min-w-0 text-slate-200">
                    <CheckSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">{t.title}</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 uppercase shrink-0">
                    {t.completed ? 'done' : t.priority}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedMemories.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-1">
                Memories
              </div>
              {matchedMemories.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectSection('memory');
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/60 hover:border-cyan-500/40 text-left"
                >
                  <span className="flex items-center gap-2 min-w-0 text-slate-200">
                    <Database className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">
                      <span className="text-cyan-300">{m.key}:</span> {m.value}
                    </span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {m.category}
                  </span>
                </button>
              ))}
            </div>
          )}

          {(matchedMessages.length > 0 || matchedDocs.length > 0) && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-1">
                Conversations &amp; Docs
              </div>
              {matchedMessages.map((msg) => (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => {
                    onSelectSection('conversations');
                    onClose();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/60 hover:border-cyan-500/40 text-left text-slate-300"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">{msg.text}</span>
                </button>
              ))}
              {matchedDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    onSelectSection('knowledge');
                    onClose();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/60 hover:border-cyan-500/40 text-left text-slate-300"
                >
                  <span className="truncate">{doc.fileName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
