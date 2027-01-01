import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FlaskConical,
  GitBranch,
  Loader2,
  MessageSquareText,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  QAMessage,
  QueryFocusScope,
  QueryOptions,
  RepoInsights,
  RepoSummary,
  RetrievedChunk,
} from '../types.ts';
import { CitationMarkdown } from './CitationMarkdown.tsx';

interface AskViewProps {
  repo: RepoSummary;
  messages: QAMessage[];
  asking: boolean;
  error: string | null;
  options: QueryOptions;
  onOptionsChange: (next: QueryOptions) => void;
  onAsk: (question: string) => void;
  onAskWithFocus?: (question: string, focus: QueryFocusScope) => void;
  onClearMessages: () => void;
  onSelectCitation: (filePath: string, startLine?: number, endLine?: number) => void;
  onEmbedRepo: () => void;
  embeddingLoading: boolean;
  focusScope?: QueryFocusScope | null;
  onClearFocus?: () => void;
  insights?: RepoInsights | null;
}

const CONFIDENCE_STYLE: Record<string, string> = {
  high: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
  medium: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
  low: 'text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700',
};

export function AskView({
  repo,
  messages,
  asking,
  error,
  options,
  onOptionsChange,
  onAsk,
  onAskWithFocus,
  onClearMessages,
  onSelectCitation,
  onEmbedRepo,
  embeddingLoading,
  focusScope,
  onClearFocus,
  insights,
}: AskViewProps) {
  const [draft, setDraft] = useState('');
  const [showTuning, setShowTuning] = useState(false);
  const [expandedEvidence, setExpandedEvidence] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, asking]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || asking) return;
    setDraft('');
    onAsk(trimmed);
  };

  const toggleEvidence = (msgId: string) => {
    setExpandedEvidence((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleCopyAnswer = async (msg: QAMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === msg.id ? null : curr)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleExportThread = () => {
    const md = messages
      .map((m, idx) => {
        if (m.role === 'user') return `## Question ${Math.floor(idx / 2) + 1}\n\n${m.content}`;
        const citeLines = (m.citations ?? []).map(
          (c) => `- \`${c.filePath}:${c.startLine}-${c.endLine}\`${c.verified ? ' (verified)' : ''}`
        );
        return [
          `## Answer — ${repo.name}`,
          m.content,
          citeLines.length > 0 ? `\n### Citations\n\n${citeLines.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n---\n\n');
    const blob = new Blob([`# ${repo.name} — LineRef Q&A thread\n\n${md}\n`], {
      type: 'text/markdown',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lineref-thread-${repo.id}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportMessage = (msg: QAMessage, question?: string) => {
    const citeLines = (msg.citations ?? []).map(
      (c) => `- \`${c.filePath}:${c.startLine}-${c.endLine}\`${c.verified ? ' (verified)' : ''}`
    );
    const md = [
      question ? `## Question\n\n${question}\n` : '',
      `## Answer (${repo.name})\n`,
      msg.content,
      citeLines.length > 0 ? `\n## Citations\n\n${citeLines.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lineref-answer-${msg.id.slice(0, 8)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const buildFollowUps = (msg: QAMessage): string[] => {
    const primaryFile = msg.citations?.[0]?.filePath ?? msg.retrieved?.[0]?.chunk.filePath;
    const topSymbol = msg.retrieved?.[0]?.chunk.symbolName;
    const list: string[] = [];
    if (topSymbol && topSymbol !== 'module') {
      list.push(`What calls or depends on ${topSymbol}, and what breaks if it changes?`);
    }
    if (primaryFile) {
      list.push(`Are there security or error-handling gaps in ${primaryFile}?`);
      list.push(`Who owns ${primaryFile} and is there a bus-factor risk?`);
    }
    const secondFile = msg.citations?.[1]?.filePath;
    if (secondFile && secondFile !== primaryFile) {
      list.push(`How do ${primaryFile} and ${secondFile} interact at runtime?`);
    }
    return list.slice(0, 3);
  };

  const hasEmbeddings = repo.embeddedCount > 0;
  const embedPct = repo.chunkCount > 0 ? Math.round((repo.embeddedCount / repo.chunkCount) * 100) : 0;
  const activeFeatures = [
    options.expandGraph ? 'graph' : null,
    options.multiQuery !== false ? 'multi-query' : null,
    options.diversify !== false ? 'MMR' : null,
    hasEmbeddings && (options.vectorWeight ?? 0.5) > 0 ? 'vectors' : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Scrollable conversation viewport */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-3xl mx-auto">
          {messages.length === 0 ? (
            <div className="py-6 lr-animate-in">
              <span className="lr-chip-blue">
                <Sparkles className="w-3 h-3" />
                Grounded codebase Q&amp;A
              </span>
              <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
                Ask how {repo.name} works
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-[62ch]">
                Every answer is grounded in structure-aware chunks pulled via hybrid BM25, symbol lookup, vector search, and graph expansion, with clickable <span className="font-mono text-[12.5px]">file:line</span> citations.
              </p>

              {/* Index health / vector status */}
              <div className="mt-5 lr-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      Index coverage
                    </span>
                    <span className="tabular-nums">{repo.fileCount} files</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{repo.chunkCount} chunks</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {hasEmbeddings
                        ? `${repo.embeddedCount}/${repo.chunkCount} vector-embedded`
                        : 'Lexical BM25 + symbol mode'}
                    </span>
                  </div>
                  {!hasEmbeddings && (
                    <button
                      type="button"
                      onClick={onEmbedRepo}
                      disabled={embeddingLoading}
                      className="lr-btn-primary !py-1.5"
                    >
                      {embeddingLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                      {embeddingLoading ? 'Computing vectors...' : 'Enable vector embeddings'}
                    </button>
                  )}
                </div>
                <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${hasEmbeddings ? 'bg-brand-500' : 'bg-amber-400'}`}
                    style={{ width: hasEmbeddings ? `${embedPct}%` : '12%' }}
                  />
                </div>
              </div>

              {/* Telemetry-grounded smart prompts */}
              {insights && insights.prompts.length > 0 && (
                <div className="mt-7">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
                      Suggested from graph &amp; telemetry
                    </h2>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {insights.securityFindings} security findings · {insights.busFactorFiles.length} solo-owned files
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {insights.prompts.slice(0, 4).map((p, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          p.focusScope && onAskWithFocus
                            ? onAskWithFocus(p.question, p.focusScope)
                            : onAsk(p.question)
                        }
                        disabled={asking}
                        className="group text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 hover:shadow-panel transition-all disabled:opacity-60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-400">
                            {p.category}
                          </span>
                          <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate max-w-[55%]">
                            {p.signal}
                          </span>
                        </div>
                        <span className="mt-1.5 block text-[13px] font-medium text-slate-800 dark:text-slate-200 leading-snug">
                          {p.question}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Benchmark starter prompts */}
              <div className="mt-7">
                <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400 mb-3">
                  Try a benchmark question
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {repo.suggestedQueries.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onAsk(q)}
                      disabled={asking}
                      className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 transition-colors disabled:opacity-60"
                    >
                      <span className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 leading-snug">
                        {q}
                      </span>
                      <span className="block mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {idx === 0
                          ? 'Exact symbol lookup'
                          : idx === 1
                          ? 'Config & documentation'
                          : idx === 2
                          ? 'Architecture decision'
                          : idx === repo.suggestedQueries.length - 1
                          ? 'Out-of-scope verification'
                          : 'Cross-file flow'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg, msgIdx) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end lr-animate-in">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[14.5px] leading-relaxed shadow-sm">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const evidenceOpen = Boolean(expandedEvidence[msg.id]);
                const retrieved: RetrievedChunk[] = msg.retrieved ?? [];
                const diag = msg.diagnostics;
                const prevUserQuestion =
                  msgIdx > 0 && messages[msgIdx - 1]?.role === 'user'
                    ? messages[msgIdx - 1].content
                    : undefined;
                const isLatestAssistant = !asking && msgIdx === messages.length - 1;
                const followUps = isLatestAssistant ? buildFollowUps(msg) : [];
                const maxRrf = retrieved[0]?.rrfScore || 0.02;

                return (
                  <article
                    key={msg.id}
                    className="lr-panel p-5 lr-animate-in"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <MessageSquareText className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                          {msg.notFound ? 'Not found in indexed files' : 'Grounded answer'}
                        </span>
                        {diag && (
                          <span className={`lr-chip capitalize ${CONFIDENCE_STYLE[diag.confidence]}`}>
                            {diag.confidence} confidence
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {msg.retrievalMode === 'hybrid' ? 'Hybrid BM25 + Vector' : 'BM25 + Symbol'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{retrieved.length} chunks</span>
                        {msg.latencyMs !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{(msg.latencyMs / 1000).toFixed(1)}s</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        {msg.citations && msg.citations.length > 0 && (
                          <span className="inline-flex items-center gap-1 tabular-nums text-emerald-700 dark:text-emerald-400">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {msg.citations.filter((c) => c.verified).length}/{msg.citations.length} verified
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyAnswer(msg)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                          title="Copy markdown answer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportMessage(msg, prevUserQuestion)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                          title="Download answer as Markdown"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export .md
                        </button>
                      </div>
                    </div>

                    <CitationMarkdown
                      content={msg.content}
                      citations={msg.citations}
                      onSelectCitation={onSelectCitation}
                    />

                    {/* Sources strip */}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11.5px] text-slate-500 dark:text-slate-400 mr-1">
                            Cited:
                          </span>
                          {msg.citations.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => onSelectCitation(c.filePath, c.startLine, c.endLine)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] font-mono border border-slate-200 dark:border-slate-700 hover:border-brand-400 dark:hover:border-brand-600 text-slate-700 dark:text-slate-300 transition-colors"
                            >
                              <FileCode2 className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                              {c.filePath}:{c.startLine}-{c.endLine}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Expandable Retrieved Context, Diagnostics & Scores */}
                    {(retrieved.length > 0 || diag) && (
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => toggleEvidence(msg.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                          {evidenceOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          {evidenceOpen
                            ? 'Hide retrieval diagnostics'
                            : `Inspect ${retrieved.length} retrieved chunks & diagnostics`}
                        </button>

                        {evidenceOpen && (
                          <div className="mt-2.5 space-y-3">
                            {diag && (
                              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-600 dark:text-slate-400 tabular-nums">
                                  <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                                    <FlaskConical className="w-3.5 h-3.5 text-brand-500" />
                                    Retrieval diagnostics
                                  </span>
                                  <span>{diag.fileCoverage} distinct files</span>
                                  <span>{diag.symbolCoverage} symbols</span>
                                  <span>top RRF {diag.topScore.toFixed(4)}</span>
                                  <span>avg {diag.avgRrf.toFixed(4)}</span>
                                </div>
                                {diag.queryTerms.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Terms:</span>
                                    {diag.queryTerms.map((t) => (
                                      <span key={t} className="lr-chip font-mono !py-0">{t}</span>
                                    ))}
                                  </div>
                                )}
                                {diag.expandedQueries.length > 0 && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                                    <span className="font-medium">Query expansion / context:</span>
                                    {diag.expandedQueries.map((q, i) => (
                                      <div key={i} className="font-mono truncate pl-2 text-brand-600 dark:text-brand-400">
                                        {q}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                              {retrieved.map((r) => (
                                <button
                                  key={r.chunk.id}
                                  type="button"
                                  onClick={() =>
                                    onSelectCitation(
                                      r.chunk.filePath,
                                      r.chunk.startLine,
                                      r.chunk.endLine
                                    )
                                  }
                                  className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-start justify-between gap-3"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 text-xs">
                                      <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                        #{r.rank}
                                      </span>
                                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate">
                                        {r.chunk.filePath}:{r.chunk.startLine}-{r.chunk.endLine}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-slate-500 dark:text-slate-400">
                                      <span className="font-mono">{r.chunk.symbolName}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{r.chunk.symbolKind}</span>
                                      {r.source === 'expanded' && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-400">
                                            <GitBranch className="w-3 h-3" />
                                            Expanded from {r.expandedFrom}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                    <div className="mt-1.5 h-1 w-full max-w-[280px] rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-brand-500"
                                        style={{ width: `${Math.max(4, (r.rrfScore / maxRrf) * 100)}%` }}
                                      />
                                    </div>
                                  </div>
                                  <div className="text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 space-y-0.5">
                                    <div className="text-slate-800 dark:text-slate-200">
                                      RRF {r.rrfScore.toFixed(4)}
                                    </div>
                                    <div>
                                      BM25 {r.bm25Score.toFixed(1)}
                                      {r.vectorScore > 0 ? ` · Vec ${r.vectorScore.toFixed(2)}` : ''}
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Follow-up actions */}
                    {followUps.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                          Suggested follow-ups
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {followUps.map((fq, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => onAsk(fq)}
                              className="text-left px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-brand-400 dark:hover:border-brand-600 text-[12px] text-slate-700 dark:text-slate-300 transition-colors"
                            >
                              {fq}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              {asking && (
                <div className="lr-panel p-5 flex items-center gap-3 text-sm text-slate-600 dark:text-slate-400 lr-animate-in">
                  <Loader2 className="w-4 h-4 animate-spin text-brand-600" />
                  Retrieving code chunks and synthesizing cited answer...
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}

          {error && (
            <div className="mt-4 p-3.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <span className="font-medium">Error:</span>
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-6 py-3.5">
        <div className="max-w-3xl mx-auto">
          {showTuning && (
            <div className="mb-3 pb-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-600 dark:text-slate-400 lr-animate-in">
              <label className="flex items-center gap-2">
                <span className="whitespace-nowrap">Top-K chunks</span>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={options.topK}
                  onChange={(e) =>
                    onOptionsChange({ ...options, topK: Number(e.target.value) })
                  }
                  className="w-20"
                />
                <span className="font-mono tabular-nums w-4 text-slate-900 dark:text-slate-200">
                  {options.topK}
                </span>
              </label>

              <label className="flex items-center gap-2">
                <span className="whitespace-nowrap">Vector weight</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={options.vectorWeight}
                  onChange={(e) =>
                    onOptionsChange({ ...options, vectorWeight: Number(e.target.value) })
                  }
                  className="w-24"
                />
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200 whitespace-nowrap">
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
                <span className="whitespace-nowrap">Import graph expansion</span>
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
                <span className="whitespace-nowrap">Multi-query expansion</span>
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
                <span className="whitespace-nowrap">MMR diversity</span>
              </label>
            </div>
          )}

          {focusScope && (focusScope.filePath || focusScope.nodeLabel) && (
            <div className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 text-xs text-brand-800 dark:text-brand-300">
              <span className="truncate font-mono">
                Scoped to: {focusScope.filePath ?? focusScope.nodeLabel}
                {focusScope.symbolName ? ` (${focusScope.symbolName})` : ''}
              </span>
              {onClearFocus && (
                <button
                  type="button"
                  onClick={onClearFocus}
                  className="p-0.5 hover:text-brand-950 dark:hover:text-white shrink-0"
                  aria-label="Clear node scope"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <div className="flex-1 flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 px-3 py-2 focus-within:ring-2 focus-within:ring-brand-500/40 focus-within:border-brand-500">
              <textarea
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder={`Ask about functions, configs, or docs in ${repo.name}...`}
                className="flex-1 resize-none bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none max-h-32"
              />
              <button
                type="submit"
                disabled={!draft.trim() || asking}
                aria-label="Send question"
                className="p-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white transition-colors shrink-0 cursor-pointer"
              >
                {asking ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </form>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowTuning((v) => !v)}
                className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Retrieval settings
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  k={options.topK} · {activeFeatures.join(' · ') || 'lexical'}
                </span>
              </button>
              <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                <kbd className="lr-kbd">Enter</kbd> send ·{' '}
                <kbd className="lr-kbd">Shift+Enter</kbd> newline
              </span>
            </div>

            {messages.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleExportThread}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export thread
                </button>
                <button
                  type="button"
                  onClick={onClearMessages}
                  className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear thread
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
