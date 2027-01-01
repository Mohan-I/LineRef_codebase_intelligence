import React, { useEffect, useState } from 'react';
import { FileCode2, Loader2, MessageSquareText, RefreshCw, Search } from 'lucide-react';
import { api } from '../api.ts';
import type { ContributorsResponse, QueryFocusScope } from '../types.ts';

interface ContributorsViewProps {
  repoId: string;
  onInspectFile: (filePath: string) => void;
  onAskNode: (question: string, focus: QueryFocusScope) => void;
}

export function ContributorsView({
  repoId,
  onInspectFile,
  onAskNode,
}: ContributorsViewProps) {
  const [data, setData] = useState<ContributorsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyBusFactor, setOnlyBusFactor] = useState(false);

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.getContributors(repoId, refresh);
      setData(res);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, [repoId]);

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading contributor ownership telemetry...
      </div>
    );
  }

  if (!data) {
    return <div className="p-6 text-sm text-slate-500">No contributor telemetry available.</div>;
  }

  const filteredFiles = data.perFile.filter((f) => {
    if (onlyBusFactor && !f.busFactorOne) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      f.filePath.toLowerCase().includes(q) ||
      f.contributors.some((c) => c.author.toLowerCase().includes(q))
    );
  });

  const maxCommits = Math.max(1, ...data.contributors.map((c) => c.totalCommits));

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Contributors &amp; ownership
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {data.note ?? 'Maps per-file commits, primary maintainers, bus-factor-1 risk, and overlapping edits.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {refreshing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Refresh telemetry
          </button>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Contributors</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {data.contributors.length}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {data.source === 'github_api'
                ? 'Live GitHub API'
                : data.source === 'sample_history'
                ? 'Sample git log'
                : 'No Git history'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Mapped files</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {data.perFile.length}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Per-file commit breakdown</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Bus-factor 1</div>
            <div className="mt-1 text-xl font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
              {data.busFactorOneCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Single-author modules</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Overlap hotspots</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {data.overlapRiskCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">3+ authors, high churn</div>
          </div>
        </div>

        {/* Contributor Cards */}
        {data.contributors.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.contributors.map((c) => {
              const barPct = Math.round((c.totalCommits / maxCommits) * 100);
              return (
                <div
                  key={c.login || c.author}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {c.avatarUrl ? (
                        <img
                          src={c.avatarUrl}
                          alt={c.author}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center justify-center shrink-0">
                          {c.author.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {c.author}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {c.totalCommits} commits · {c.filesTouched} files touched
                        </div>
                      </div>
                    </div>
                    {c.busFactorFiles.length > 0 && (
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0 tabular-nums">
                        {c.busFactorFiles.length} solo file{c.busFactorFiles.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-brand-600 rounded-full"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>

                  {c.primaryFiles.length > 0 && (
                    <div className="text-[11.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      Top: {c.primaryFiles.slice(0, 2).join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Per-file ownership matrix */}
        {data.perFile.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by file or contributor..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyBusFactor}
                  onChange={(e) => setOnlyBusFactor(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600"
                />
                Only bus-factor 1
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">File</th>
                    <th className="py-2.5 px-3">Primary owner</th>
                    <th className="py-2.5 px-3 text-right">Commits</th>
                    <th className="py-2.5 px-3">Risk signal</th>
                    <th className="py-2.5 px-3">Last modified</th>
                    <th className="py-2.5 px-4 text-right">Ask</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-[12.5px]">
                  {filteredFiles.map((f) => (
                    <tr key={f.filePath} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono">
                        <button
                          type="button"
                          onClick={() => onInspectFile(f.filePath)}
                          className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400 text-left"
                        >
                          <FileCode2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                          {f.filePath}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                        {f.contributors[0]?.author ?? 'Unknown'}
                        {f.contributors.length > 1 && (
                          <span className="text-slate-500 dark:text-slate-400 text-[11px] ml-1">
                            +{f.contributors.length - 1}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {f.totalCommits}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        {f.busFactorOne ? (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            Bus factor 1
                          </span>
                        ) : f.overlapRisk ? (
                          <span className="text-brand-700 dark:text-brand-400 font-medium">
                            High overlap
                          </span>
                        ) : (
                          <span className="text-slate-500">Shared</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-500 tabular-nums">
                        {f.lastModified}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onAskNode(
                              `Who maintains ${f.filePath}, what does it do, and is there bus-factor or change-overlap risk?`,
                              { filePath: f.filePath, nodeLabel: f.filePath }
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs text-brand-600 dark:text-brand-400 hover:underline whitespace-nowrap"
                        >
                          <MessageSquareText className="w-3 h-3" />
                          Ask
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
