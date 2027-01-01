import React, { useState } from 'react';
import { FlaskConical, GitBranch, Loader2, Play, Sparkles } from 'lucide-react';
import { api } from '../api.ts';
import type {
  PipelineComparisonResult,
  QueryOptions,
  RepoSummary,
  RetrievedChunk,
} from '../types.ts';

interface PipelineViewProps {
  repo: RepoSummary;
  options: QueryOptions;
  onOptionsChange: (next: QueryOptions) => void;
  onSelectCitation: (filePath: string, startLine: number, endLine: number) => void;
}

function ResultColumn({
  title,
  subtitle,
  items,
  emptyText,
  onSelectCitation,
}: {
  title: string;
  subtitle: string;
  items: RetrievedChunk[];
  emptyText: string;
  onSelectCitation: (filePath: string, startLine: number, endLine: number) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1">
        {items.length === 0 ? (
          <div className="p-5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {emptyText}
          </div>
        ) : (
          items.map((r) => (
            <button
              key={`${title}-${r.chunk.id}`}
              type="button"
              onClick={() =>
                onSelectCitation(r.chunk.filePath, r.chunk.startLine, r.chunk.endLine)
              }
              className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-[12.5px] font-medium text-slate-900 dark:text-slate-100 truncate">
                  #{r.rank} {r.chunk.symbolName}
                </span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                  {r.rrfScore.toFixed(4)}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                {r.chunk.filePath}:{r.chunk.startLine}-{r.chunk.endLine}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>BM25 {r.bm25Score.toFixed(1)}</span>
                {r.symbolBoost > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Sym +{r.symbolBoost.toFixed(1)}</span>
                  </>
                )}
                {r.vectorScore > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Vec {r.vectorScore.toFixed(2)}</span>
                  </>
                )}
                {r.source === 'expanded' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-400">
                      <GitBranch className="w-3 h-3" />
                      Graph expanded
                    </span>
                  </>
                )}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function PipelineView({
  repo,
  options,
  onOptionsChange,
  onSelectCitation,
}: PipelineViewProps) {
  const [query, setQuery] = useState(repo.suggestedQueries[0] || '');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PipelineComparisonResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async (e?: React.FormEvent, overrideQuery?: string) => {
    e?.preventDefault();
    const target = (overrideQuery ?? query).trim();
    if (!target) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.retrieveDryRun(repo.id, target, options);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dry-run retrieval failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Retrieval comparison lab
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-[70ch]">
            Inspect what each stage of the pipeline retrieves before sending context to synthesis. Compare exact BM25/symbol hits, dense vector similarity, and hybrid RRF with import graph expansion.
          </p>
        </div>

        {/* Query & Tuning Panel */}
        <form
          onSubmit={handleRun}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter an exact symbol name, env var, or conceptual question..."
              className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <button
              type="submit"
              disabled={running || !query.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              Compare retrieval
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-600 dark:text-slate-400">
            <label className="flex items-center gap-2">
              <span>Top-K</span>
              <input
                type="range"
                min={2}
                max={10}
                value={options.topK}
                onChange={(e) =>
                  onOptionsChange({ ...options, topK: Number(e.target.value) })
                }
                className="w-20 accent-brand-600"
              />
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200">
                {options.topK}
              </span>
            </label>

            <label className="flex items-center gap-2">
              <span>Vector weight</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={options.vectorWeight}
                onChange={(e) =>
                  onOptionsChange({ ...options, vectorWeight: Number(e.target.value) })
                }
                className="w-24 accent-brand-600"
              />
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200">
                {Math.round(options.vectorWeight * 100)}% vec /{' '}
                {Math.round((1 - options.vectorWeight) * 100)}% lex
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={options.expandGraph}
                onChange={(e) =>
                  onOptionsChange({ ...options, expandGraph: e.target.checked })
                }
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span>Import graph expansion</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={options.multiQuery !== false}
                onChange={(e) =>
                  onOptionsChange({ ...options, multiQuery: e.target.checked })
                }
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span>Multi-query expansion</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={options.diversify !== false}
                onChange={(e) =>
                  onOptionsChange({ ...options, diversify: e.target.checked })
                }
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span>MMR diversification</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Quick tests:</span>
            {repo.suggestedQueries.slice(0, 3).map((q, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setQuery(q);
                  void handleRun(undefined, q);
                }}
                className="text-brand-600 dark:text-brand-400 hover:underline text-left"
              >
                {idx === 0 ? 'Exact symbol' : idx === 1 ? 'Env var lookup' : 'Conceptual ADR'}
              </button>
            ))}
          </div>
        </form>

        {error && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {result && (
          <>
            <div className="lr-panel p-4 space-y-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                  <FlaskConical className="w-3.5 h-3.5 text-brand-500" />
                  Diagnostics
                </span>
                <span>{result.latencyMs} ms</span>
                <span>·</span>
                <span className="capitalize">
                  {result.diagnostics?.confidence ?? 'low'} confidence
                </span>
                <span>·</span>
                <span>{result.diagnostics?.fileCoverage ?? 0} files covered</span>
                <span>·</span>
                <span>{result.diagnostics?.symbolCoverage ?? 0} symbols</span>
                <span>·</span>
                <span>
                  {result.hasVectors
                    ? 'Hybrid BM25 + vectors'
                    : 'Lexical BM25 + symbols (vectors unavailable)'}
                </span>
              </div>
              {result.diagnostics && result.diagnostics.queryTerms.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Query terms:</span>
                  {result.diagnostics.queryTerms.map((t) => (
                    <span key={t} className="lr-chip font-mono !py-0">{t}</span>
                  ))}
                </div>
              )}
              {result.diagnostics && result.diagnostics.expandedQueries.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                  <span className="font-medium">Decomposed sub-queries:</span>
                  {result.diagnostics.expandedQueries.map((q, i) => (
                    <div key={i} className="font-mono text-brand-600 dark:text-brand-400 pl-2 truncate">
                      {q}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <ResultColumn
                title="Lexical (BM25 + Symbol)"
                subtitle="Exact identifiers, env vars, error codes"
                items={result.lexicalOnly}
                emptyText="No lexical token matches found."
                onSelectCitation={onSelectCitation}
              />
              <ResultColumn
                title="Dense Vector Only"
                subtitle="Semantic similarity via gemini-embedding-2"
                items={result.vectorOnly}
                emptyText={
                  result.hasVectors
                    ? 'No vector matches above threshold.'
                    : 'Compute embeddings in the Index tab to compare dense vector retrieval.'
                }
                onSelectCitation={onSelectCitation}
              />
              <ResultColumn
                title="Hybrid RRF + Graph"
                subtitle="Merged rank fusion with cross-file expansion"
                items={result.hybrid}
                emptyText="No chunks retrieved."
                onSelectCitation={onSelectCitation}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
