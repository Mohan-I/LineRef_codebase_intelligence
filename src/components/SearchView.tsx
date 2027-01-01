import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ExternalLink,
  FlaskConical,
  Loader2,
  MessageSquareText,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api.ts';
import type { HybridSearchResult, RepoFile, RepoSummary, RetrievedChunk, SymbolKind } from '../types.ts';
import { CodeLine } from './CodeLine.tsx';

interface SearchViewProps {
  repo: RepoSummary;
  files: Array<Omit<RepoFile, 'content'>>;
  onInspectChunk: (filePath: string, startLine?: number, endLine?: number) => void;
  onAskSymbol: (question: string) => void;
}

const KIND_OPTIONS: Array<{ value: 'all' | SymbolKind; label: string }> = [
  { value: 'all', label: 'All symbols' },
  { value: 'function', label: 'Functions' },
  { value: 'method', label: 'Methods' },
  { value: 'class', label: 'Classes' },
  { value: 'interface', label: 'Interfaces' },
  { value: 'endpoint', label: 'Endpoints' },
  { value: 'config', label: 'Config' },
  { value: 'doc_section', label: 'Docs' },
];

const CONFIDENCE_STYLE: Record<string, string> = {
  high: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
  medium: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
  low: 'text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700',
};

export function SearchView({ repo, files, onInspectChunk, onAskSymbol }: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [symbolKind, setSymbolKind] = useState<'all' | SymbolKind>('all');
  const [file, setFile] = useState('');
  const [topK, setTopK] = useState(12);
  const [vectorWeight, setVectorWeight] = useState(0.5);
  const [diversify, setDiversify] = useState(true);
  const [multiQuery, setMultiQuery] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [result, setResult] = useState<HybridSearchResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResult(null);
      setSelectedId(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .searchCode(repo.id, {
          query: trimmed,
          topK,
          symbolKind: symbolKind === 'all' ? undefined : symbolKind,
          file: file || undefined,
          diversify,
          multiQuery,
          vectorWeight,
        })
        .then((res) => {
          if (cancelled) return;
          setResult(res);
          setError(null);
          setSelectedId((prev) =>
            prev && res.results.some((r) => r.chunk.id === prev)
              ? prev
              : res.results[0]?.chunk.id ?? null
          );
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : 'Search failed.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [repo.id, query, symbolKind, file, topK, diversify, multiQuery, vectorWeight]);

  const selected: RetrievedChunk | null = useMemo(
    () => result?.results.find((r) => r.chunk.id === selectedId) ?? null,
    [result, selectedId]
  );

  const maxScore = result?.results[0]?.rrfScore || 0.02;

  return (
    <div className="flex flex-col h-full min-h-0 px-6 py-6">
      <div className="max-w-6xl w-full mx-auto flex flex-col flex-1 min-h-0 space-y-4">
        {/* Heading */}
        <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="lr-chip-blue">
                <Sparkles className="w-3 h-3" />
                RAG retrieval
              </span>
              {result && (
                <span className={`lr-chip capitalize ${CONFIDENCE_STYLE[result.diagnostics.confidence]}`}>
                  {result.diagnostics.confidence} confidence
                </span>
              )}
            </div>
            <h1 className="mt-2 font-display text-xl font-semibold text-slate-900 dark:text-white">
              Hybrid code search
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Search with exact-symbol BM25, semantic vectors, multi-query expansion, and MMR diversity — before generating an answer.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {repo.embeddedCount === 0 && (
              <span className="text-[11.5px] text-amber-700 dark:text-amber-400 lr-chip">
                Lexical mode · compute embeddings for vectors
              </span>
            )}
          </div>
        </div>

        {/* Search input */}
        <form
          onSubmit={(e) => e.preventDefault()}
          className="lr-panel p-3 flex flex-col gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 focus-within:ring-2 focus-within:ring-brand-500/40 focus-within:border-brand-500">
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search a symbol, concept, config key, or error message..."
              className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            {loading && <Loader2 className="w-4 h-4 animate-spin text-brand-500 shrink-0" />}
            {query && !loading && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <kbd className="lr-kbd hidden sm:inline">Live</kbd>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={symbolKind}
              onChange={(e) => setSymbolKind(e.target.value as 'all' | SymbolKind)}
              aria-label="Filter by symbol kind"
              className="lr-input !w-auto !py-1.5 font-sans"
            >
              {KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>

            <select
              value={file}
              onChange={(e) => setFile(e.target.value)}
              aria-label="Filter by file"
              className="lr-input !w-auto max-w-[240px] !py-1.5 font-mono"
            >
              <option value="">All files</option>
              {files.map((f) => (
                <option key={f.path} value={f.path}>{f.path}</option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 ml-auto">
              <span>Top-K</span>
              <input
                type="range"
                min={4}
                max={20}
                step={2}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="w-20"
              />
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200 w-5">
                {topK}
              </span>
            </label>

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`lr-btn-secondary !py-1.5 ${showAdvanced ? '!border-brand-400 !text-brand-700 dark:!text-brand-300' : ''}`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Tuning
            </button>
          </div>

          {showAdvanced && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-600 dark:text-slate-400">
              <label className="flex items-center gap-2">
                <span>Vector / lexical</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={vectorWeight}
                  onChange={(e) => setVectorWeight(Number(e.target.value))}
                  className="w-24"
                />
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200 whitespace-nowrap">
                  {Math.round(vectorWeight * 100)}% / {Math.round((1 - vectorWeight) * 100)}%
                </span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={multiQuery}
                  onChange={(e) => setMultiQuery(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600"
                />
                Multi-query expansion
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={diversify}
                  onChange={(e) => setDiversify(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600"
                />
                MMR diversification
              </label>
            </div>
          )}
        </form>

        {error && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 shrink-0">
            {error}
          </div>
        )}

        {/* Diagnostics strip */}
        {result && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11.5px] text-slate-500 dark:text-slate-400 shrink-0">
            <span className="tabular-nums">
              <strong className="text-slate-800 dark:text-slate-200">{result.results.length}</strong> results
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{result.latencyMs} ms</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{result.diagnostics.fileCoverage} files</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <FlaskConical className="w-3 h-3" />
              Terms:
            </span>
            {result.diagnostics.queryTerms.slice(0, 8).map((t) => (
              <span key={t} className="lr-chip font-mono !py-0">{t}</span>
            ))}
            {result.diagnostics.expandedQueries.length > 0 && (
              <span className="text-brand-600 dark:text-brand-400">
                +{result.diagnostics.expandedQueries.length} sub-queries
              </span>
            )}
          </div>
        )}

        {/* Results + preview */}
        {result ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 lr-panel flex flex-col min-h-0 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 shrink-0 flex items-center justify-between">
                <span>Ranked by fused relevance</span>
                <span className="font-mono tabular-nums">RRF · BM25 · Vec</span>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                {result.results.length === 0 && (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No chunks matched. Try a symbol name, broader query, or clear filters.
                  </div>
                )}
                {result.results.map((r) => {
                  const active = r.chunk.id === selectedId;
                  const barWidth = Math.max(4, Math.round((r.rrfScore / maxScore) * 100));
                  return (
                    <button
                      key={r.chunk.id}
                      type="button"
                      onClick={() => setSelectedId(r.chunk.id)}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        active
                          ? 'bg-brand-50/80 dark:bg-brand-950/40 border-l-2 border-l-brand-500'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-l-2 border-l-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[13px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {r.chunk.symbolName}
                        </span>
                        <span className="text-[10.5px] lr-chip shrink-0">{r.chunk.symbolKind}</span>
                      </div>
                      <div className="mt-1 font-mono text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                        {r.chunk.filePath}:{r.chunk.startLine}-{r.chunk.endLine}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex-1 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-brand-500"
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10.5px] text-slate-500 tabular-nums shrink-0">
                          {r.rrfScore.toFixed(4)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>BM25 {r.bm25Score.toFixed(1)}</span>
                        {r.vectorScore > 0 && <span>Vec {r.vectorScore.toFixed(2)}</span>}
                        {r.symbolBoost > 0 && <span>Sym +{r.symbolBoost.toFixed(1)}</span>}
                        {r.matchTerms.slice(0, 3).map((t) => (
                          <span key={t} className="font-mono text-brand-600 dark:text-brand-400">
                            #{t}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 lr-panel flex flex-col min-h-0 overflow-hidden">
              {selected ? (
                <>
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {selected.chunk.symbolName}
                      </div>
                      <div className="mt-0.5 text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                        {selected.chunk.filePath}:{selected.chunk.startLine}-{selected.chunk.endLine}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onAskSymbol(
                            `Explain ${selected.chunk.symbolName} in ${selected.chunk.filePath} and what calls or depends on it.`
                          )
                        }
                        className="lr-btn-primary !py-1.5"
                      >
                        <MessageSquareText className="w-3.5 h-3.5" />
                        Ask about this
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onInspectChunk(
                            selected.chunk.filePath,
                            selected.chunk.startLine,
                            selected.chunk.endLine
                          )
                        }
                        className="lr-btn-secondary !py-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open file
                      </button>
                    </div>
                  </div>
                  <div className="px-5 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 shrink-0">
                    <span>{selected.chunk.language}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      L{selected.chunk.startLine}–{selected.chunk.endLine}
                    </span>
                    <span>·</span>
                    <span className="tabular-nums">~{selected.chunk.tokenEstimate} tokens</span>
                    <span>·</span>
                    <span>{selected.chunk.hasEmbedding ? 'Vector embedded' : 'Lexical only'}</span>
                    {selected.matchTerms.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-mono truncate">
                          matched: {selected.matchTerms.slice(0, 6).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex-1 overflow-auto p-4 font-mono text-[12.5px] leading-[1.6] bg-slate-950 text-slate-100">
                    {selected.chunk.content.split('\n').map((line, idx) => (
                      <div key={idx} className="flex min-w-max">
                        <span className="w-10 pr-3 text-right select-none text-slate-500 tabular-nums shrink-0">
                          {selected.chunk.startLine + idx}
                        </span>
                        <span className="whitespace-pre pr-4">
                          <CodeLine text={line} language={selected.chunk.language} forceDark />
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
                  <div className="w-12 h-12 rounded-xl bg-brand-50 dark:bg-brand-950/50 border border-brand-100 dark:border-brand-900/60 flex items-center justify-center mb-3">
                    <ArrowUpRight className="w-5 h-5 text-brand-600 dark:text-brand-400" />
                  </div>
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Search to rank repository code
                  </p>
                  <p className="mt-1 max-w-[42ch] text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Try an exact symbol like <span className="font-mono">refreshAccessToken</span>, a concept like <span className="font-mono">token expiry</span>, or a config key.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="lr-panel flex-1 flex flex-col items-center justify-center text-center px-6">
            <div className="w-12 h-12 rounded-xl bg-brand-50 dark:bg-brand-950/50 border border-brand-100 dark:border-brand-900/60 flex items-center justify-center mb-3">
              <Search className="w-5 h-5 text-brand-600 dark:text-brand-400" />
            </div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Start typing to search {repo.name}
            </p>
            <p className="mt-1 max-w-[52ch] text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Results fuse BM25 identifier precision with dense semantic similarity, expand compound questions, and diversify to avoid near-duplicate chunks.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {repo.suggestedQueries.slice(0, 3).map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setQuery(q)}
                  className="lr-chip !py-1.5 hover:!border-brand-400 hover:!text-brand-700 dark:hover:!text-brand-300 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
