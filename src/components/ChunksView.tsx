import React, { useEffect, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { api } from '../api.ts';
import type { CodeChunk, SymbolKind } from '../types.ts';
import { CodeLine } from './CodeLine.tsx';

interface ChunksViewProps {
  repoId: string;
  onInspectChunk: (filePath: string, startLine: number, endLine: number) => void;
}

const KIND_FILTERS: Array<{ value: 'all' | SymbolKind; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'function', label: 'Functions' },
  { value: 'method', label: 'Methods' },
  { value: 'class', label: 'Classes' },
  { value: 'interface', label: 'Interfaces' },
  { value: 'doc_section', label: 'Docs' },
  { value: 'config', label: 'Config' },
  { value: 'endpoint', label: 'Endpoints' },
];

export function ChunksView({ repoId, onInspectChunk }: ChunksViewProps) {
  const [chunks, setChunks] = useState<CodeChunk[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'all' | SymbolKind>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getChunks(repoId, { q: search.trim(), kind })
      .then((res) => {
        if (cancelled) return;
        setChunks(res.chunks);
        setTotal(res.total);
        setSelectedId((prev) =>
          prev && res.chunks.some((c) => c.id === prev) ? prev : res.chunks[0]?.id ?? null
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoId, search, kind]);

  const selected = chunks.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="flex flex-col h-full min-h-0 px-6 py-6">
      <div className="max-w-6xl w-full mx-auto flex flex-col flex-1 min-h-0 space-y-4">
        <div className="shrink-0">
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Structure-aware chunks
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Code split along real function, method, class, and interface boundaries; documentation split by heading hierarchy.
          </p>
        </div>

        {/* Filter bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full">
            {KIND_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setKind(f.value)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  kind === f.value
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search symbols, identifiers, paths..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
        </div>

        {/* Split list + preview */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 flex flex-col min-h-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              Showing {chunks.length} of {total} chunks
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading && (
                <div className="p-4 text-xs text-slate-500">Loading chunks...</div>
              )}
              {!loading && chunks.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  No chunks match your filter.
                </div>
              )}
              {!loading &&
                chunks.map((c) => {
                  const active = c.id === selectedId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        active
                          ? 'bg-brand-50/70 dark:bg-brand-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate">
                          {c.symbolName}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                          {c.symbolKind}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        <span className="truncate">
                          {c.filePath}:{c.startLine}-{c.endLine}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums shrink-0">~{c.tokenEstimate}t</span>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col min-h-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            {selected ? (
              <>
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {selected.symbolName}
                    </div>
                    <div className="mt-0.5 text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {selected.headerContext}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onInspectChunk(selected.filePath, selected.startLine, selected.endLine)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open in file
                  </button>
                </div>

                <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 shrink-0">
                  <span>{selected.language}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    L{selected.startLine}–{selected.endLine}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">~{selected.tokenEstimate} tokens</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selected.hasEmbedding ? 'Vector embedded' : 'Lexical only'}
                  </span>
                </div>

                <div className="flex-1 overflow-auto p-4 font-mono text-[12.5px] leading-[1.6] bg-slate-950 text-slate-100">
                  {selected.content.split('\n').map((line, idx) => (
                    <div key={idx} className="flex min-w-max">
                      <span className="w-10 pr-3 text-right select-none text-slate-500 tabular-nums shrink-0">
                        {selected.startLine + idx}
                      </span>
                      <span className="whitespace-pre pr-4">
                        <CodeLine text={line} language={selected.language} forceDark />
                      </span>
                    </div>
                  ))}
                </div>

                <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs shrink-0">
                  <div className="text-slate-600 dark:text-slate-400 truncate">
                    <span className="font-medium text-slate-800 dark:text-slate-200 mr-1.5">
                      Identifiers:
                    </span>
                    <span className="font-mono">{selected.identifiers.slice(0, 12).join(', ') || 'none'}</span>
                  </div>
                  {selected.imports.length > 0 && (
                    <div className="text-slate-600 dark:text-slate-400 truncate">
                      <span className="font-medium text-slate-800 dark:text-slate-200 mr-1.5">
                        Imports:
                      </span>
                      <span className="font-mono">{selected.imports.join(', ')}</span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
                Select a chunk to inspect its boundary and metadata.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
