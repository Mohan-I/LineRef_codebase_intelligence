import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  Database,
  FileCode2,
  GitCompareArrows,
  MessageSquareText,
  Network,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { CodeChunk, RepoFile } from '../types.ts';

export type PaletteTab =
  | 'ask'
  | 'search'
  | 'tree'
  | 'contributors'
  | 'security'
  | 'index'
  | 'chunks'
  | 'pipeline';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  files: Array<Omit<RepoFile, 'content'>>;
  chunks: CodeChunk[];
  onNavigateTab: (tab: PaletteTab) => void;
  onOpenFile: (filePath: string, startLine?: number, endLine?: number) => void;
  onAskQuestion: (question: string) => void;
}

interface PaletteItem {
  id: string;
  label: string;
  sublabel: string;
  group: 'Navigation' | 'Files' | 'Symbols' | 'Quick action';
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  files,
  chunks,
  onNavigateTab,
  onOpenFile,
  onAskQuestion,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    const navItems: Array<{ tab: PaletteTab; label: string; sub: string; icon: React.ComponentType<{ className?: string }> }> = [
      { tab: 'ask', label: 'Ask Q&A Workbench', sub: 'Hybrid retrieval + cited answers', icon: MessageSquareText },
      { tab: 'search', label: 'Hybrid Code Search', sub: 'BM25 + vectors + MMR ranking', icon: Search },
      { tab: 'tree', label: 'Tree & Dependency Graph', sub: 'Interactive architecture map', icon: Network },
      { tab: 'contributors', label: 'Contributors & Ownership', sub: 'Code owners and bus-factor signals', icon: Users },
      { tab: 'security', label: 'Security & Conflicts', sub: 'OSV advisories, pins, SAST & secrets', icon: ShieldAlert },
      { tab: 'index', label: 'Index & Incremental Diff', sub: 'Manage files and embeddings', icon: Database },
      { tab: 'chunks', label: 'Chunk Explorer', sub: 'Inspect AST symbol boundaries', icon: Blocks },
      { tab: 'pipeline', label: 'Retrieval Comparison Lab', sub: 'Compare BM25 vs Vector vs Hybrid', icon: GitCompareArrows },
    ];

    for (const n of navItems) {
      if (!q || n.label.toLowerCase().includes(q) || n.sub.toLowerCase().includes(q)) {
        list.push({
          id: `nav-${n.tab}`,
          label: n.label,
          sublabel: n.sub,
          group: 'Navigation',
          icon: n.icon,
          onSelect: () => {
            onNavigateTab(n.tab);
            onClose();
          },
        });
      }
    }

    for (const f of files) {
      if (!q || f.path.toLowerCase().includes(q) || f.language.toLowerCase().includes(q)) {
        list.push({
          id: `file-${f.path}`,
          label: f.path,
          sublabel: `${f.language} · ${f.lineCount} lines`,
          group: 'Files',
          icon: FileCode2,
          onSelect: () => {
            onOpenFile(f.path);
            onClose();
          },
        });
      }
    }

    for (const c of chunks) {
      if (c.symbolKind === 'module') continue;
      if (q && !c.symbolName.toLowerCase().includes(q) && !c.filePath.toLowerCase().includes(q)) {
        continue;
      }
      if (!q && list.length > 22) break;
      list.push({
        id: `sym-${c.id}`,
        label: c.symbolName,
        sublabel: `${c.filePath}:${c.startLine}-${c.endLine} · ${c.symbolKind}`,
        group: 'Symbols',
        icon: Blocks,
        onSelect: () => {
          onOpenFile(c.filePath, c.startLine, c.endLine);
          onClose();
        },
      });
    }

    if (query.trim().length >= 3) {
      list.unshift({
        id: 'ask-now',
        label: `Ask: "${query.trim()}"`,
        sublabel: 'Run grounded Q&A across indexed repository',
        group: 'Quick action',
        icon: MessageSquareText,
        onSelect: () => {
          onAskQuestion(query.trim());
          onClose();
        },
      });
    }

    return list.slice(0, 30);
  }, [query, files, chunks, onNavigateTab, onOpenFile, onAskQuestion, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % Math.max(1, items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) => (idx - 1 + Math.max(1, items.length)) % Math.max(1, items.length));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a file, symbol, view, or ask a question..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
            Esc
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto">
          {items.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No matching files, symbols, or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              const showGroupHeader = idx === 0 || items[idx - 1].group !== item.group;
              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader && (
                    <div className="px-4 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.09em] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                      active
                        ? 'bg-brand-50 dark:bg-brand-950/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium font-mono text-slate-900 dark:text-slate-100 truncate">
                          {item.label}
                        </div>
                        <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                          {item.sublabel}
                        </div>
                      </div>
                    </div>
                    {active ? (
                      <kbd className="lr-kbd shrink-0">↵</kbd>
                    ) : (
                      <span className="text-[10.5px] text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap uppercase tracking-wider">
                        {item.group}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3 text-[10.5px] text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40">
          <span><kbd className="lr-kbd">↑</kbd> <kbd className="lr-kbd">↓</kbd> navigate</span>
          <span><kbd className="lr-kbd">↵</kbd> select</span>
          <span><kbd className="lr-kbd">Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
