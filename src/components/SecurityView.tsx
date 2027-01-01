import React, { useEffect, useState } from 'react';
import {
  Download,
  FileCode2,
  Loader2,
  MessageSquareText,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api.ts';
import type { QueryFocusScope, SecurityReport } from '../types.ts';

interface SecurityViewProps {
  repoId: string;
  onInspectFile: (filePath: string, line?: number) => void;
  onAskNode: (question: string, focus: QueryFocusScope) => void;
}

function severityTextClass(sev: 'critical' | 'high' | 'medium' | 'low'): string {
  if (sev === 'critical') return 'text-rose-700 dark:text-rose-400 font-semibold';
  if (sev === 'high') return 'text-amber-700 dark:text-amber-400 font-semibold';
  if (sev === 'medium') return 'text-slate-700 dark:text-slate-300 font-medium';
  return 'text-slate-500 dark:text-slate-400';
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatAuditMarkdown(report: SecurityReport): string {
  const lines: string[] = [
    `# Security & Dependency Audit — ${report.repoId}`,
    '',
    `Generated: ${report.scannedAt}`,
    '',
    '## Summary',
    `- Dependencies: ${report.summary.totalDependencies} (${report.summary.pinnedDependencies} pinned, ${report.summary.unpinnedDependencies} floating)`,
    `- Version conflicts: ${report.summary.versionConflictCount}`,
    `- OSV advisories: ${report.summary.vulnerabilityCount} (${report.osvStatus})`,
    `- Code & secret findings: ${report.summary.codeFindingCount} (${report.summary.criticalCount} critical, ${report.summary.highCount} high)`,
    '',
    `## Version & Manifest Conflicts (${report.versionConflicts.length})`,
  ];

  if (report.versionConflicts.length === 0) {
    lines.push('_None detected._');
  } else {
    for (const c of report.versionConflicts) {
      lines.push(`- **[${c.severity.toUpperCase()}] [${c.ecosystem}] ${c.package}** — ${c.summary}`);
      for (const s of c.sources) {
        lines.push(`  - \`${s.manifest}\`: \`${s.spec}\``);
      }
    }
  }

  lines.push('', `## Known Dependency Vulnerabilities via OSV (${report.vulnerabilities.length})`);
  if (report.vulnerabilities.length === 0) {
    lines.push('_None matched._');
  } else {
    for (const v of report.vulnerabilities) {
      lines.push(`- **[${v.severity.toUpperCase()}] ${v.package}@${v.version}** (\`${v.manifestPath}\`) — ${v.summary} (${v.vulnIds.join(', ')})`);
    }
  }

  lines.push('', `## Static Code & Secret Findings (${report.codeFindings.length})`);
  if (report.codeFindings.length === 0) {
    lines.push('_None detected._');
  } else {
    for (const f of report.codeFindings) {
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}** (\`${f.ruleId}\`) at \`${f.filePath}:${f.line}\` — ${f.description}`);
    }
  }

  lines.push('', `## Parsed Dependencies (${report.dependencies.length})`);
  lines.push('| Package | Ecosystem | Spec | Pinning | Manifest |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const d of report.dependencies) {
    const pinning = d.pinnedVersion ? 'Pinned' : d.unpinned ? 'Floating' : 'Range';
    lines.push(`| ${d.name} | ${d.ecosystem} | \`${d.rawSpec}\` | ${pinning} | \`${d.manifestPath}\` |`);
  }

  return lines.join('\n');
}

export function SecurityView({
  repoId,
  onInspectFile,
  onAskNode,
}: SecurityViewProps) {
  const [report, setReport] = useState<SecurityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [ecoFilter, setEcoFilter] = useState<'all' | 'npm' | 'PyPI' | 'Go'>('all');

  const load = async (refresh = false) => {
    if (refresh) setScanning(true);
    else setLoading(true);
    try {
      const res = await api.getSecurity(repoId, refresh);
      setReport(res);
    } finally {
      setLoading(false);
      setScanning(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, [repoId]);

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Scanning manifests, OSV advisories, secrets, and code patterns...
      </div>
    );
  }

  if (!report) {
    return <div className="p-6 text-sm text-slate-500">Security report unavailable.</div>;
  }

  const filteredDeps = report.dependencies.filter(
    (d) => ecoFilter === 'all' || d.ecosystem === ecoFilter
  );

  const safeName = repoId.replace(/[^a-zA-Z0-9_-]/g, '_');

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Security &amp; dependency conflicts
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Combines manifest version conflict detection, live OSV batch advisory lookups, secret scanning, and static code rules.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `security-audit-${safeName}.json`,
                  JSON.stringify(report, null, 2),
                  'application/json'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `security-audit-${safeName}.md`,
                  formatAuditMarkdown(report),
                  'text/markdown'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Markdown
            </button>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Re-run audit
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Dependencies</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {report.summary.totalDependencies}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {report.summary.pinnedDependencies} pinned · {report.summary.unpinnedDependencies} floating
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Version conflicts</div>
            <div className="mt-1 text-xl font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
              {report.summary.versionConflictCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Across manifests</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">OSV advisories</div>
            <div className="mt-1 text-xl font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
              {report.summary.vulnerabilityCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {report.osvStatus === 'checked'
                ? 'Live OSV verified'
                : report.osvStatus === 'unreachable'
                ? 'OSV unreachable'
                : 'No pinned deps'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Code &amp; secret flags</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {report.summary.codeFindingCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {report.summary.criticalCount} critical · {report.summary.highCount} high
            </div>
          </div>
        </div>

        {report.osvError && (
          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300">
            OSV advisory check could not complete: {report.osvError}. Local manifest conflict and static code checks completed normally.
          </div>
        )}

        {/* Version Conflicts */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Version &amp; manifest conflicts ({report.versionConflicts.length})
            </h2>
          </div>
          {report.versionConflicts.length === 0 ? (
            <div className="p-5 text-sm text-slate-500">
              No conflicting pinned versions or incompatible ranges detected across manifests.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {report.versionConflicts.map((c) => (
                <div key={c.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={severityTextClass(c.severity)}>{c.severity}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        [{c.ecosystem}] {c.package}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500">{c.type.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{c.summary}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                      {c.sources.map((s, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onInspectFile(s.manifest)}
                          className="hover:text-brand-600 dark:hover:text-brand-400"
                        >
                          {s.manifest}: {s.spec}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onAskNode(
                        `Explain the version conflict for ${c.package} (${c.versions.join(' vs ')}) and what breaks if we align it.`,
                        { filePath: c.sources[0]?.manifest, nodeLabel: c.package }
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    Ask blast radius
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* OSV Vulnerabilities */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Known dependency vulnerabilities via OSV ({report.vulnerabilities.length})
            </h2>
          </div>
          {report.vulnerabilities.length === 0 ? (
            <div className="p-5 text-sm text-slate-500">
              {report.osvStatus === 'checked'
                ? 'No known OSV vulnerabilities matched the pinned package versions.'
                : report.osvStatus === 'unreachable'
                ? 'Unable to reach OSV API right now; retry audit when outbound access is available.'
                : 'No pinned package versions were found to query against OSV.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {report.vulnerabilities.map((v) => (
                <div key={v.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={severityTextClass(v.severity)}>{v.severity}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {v.package}@{v.version}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => onInspectFile(v.manifestPath)}
                        className="font-mono text-slate-500 hover:text-brand-600 dark:hover:text-brand-400"
                      >
                        {v.manifestPath}
                      </button>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{v.summary}</p>
                    <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      Advisories: {v.vulnIds.join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onAskNode(
                        `What breaks if we upgrade ${v.package} from ${v.version} to resolve ${v.vulnIds.slice(0, 3).join(', ')}?`,
                        { filePath: v.manifestPath, nodeLabel: v.package }
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    Ask impact
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Code & Secret Findings */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Static code &amp; secret findings ({report.codeFindings.length})
            </h2>
          </div>
          {report.codeFindings.length === 0 ? (
            <div className="p-5 text-sm text-slate-500">
              No risky patterns or hardcoded credential matches detected in indexed source files.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {report.codeFindings.map((f) => (
                <div key={f.id} className="p-4 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={severityTextClass(f.severity)}>{f.severity}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-medium text-slate-900 dark:text-white">{f.title}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono text-slate-500">{f.ruleId}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{f.description}</p>
                    <button
                      type="button"
                      onClick={() => onInspectFile(f.filePath, f.line)}
                      className="inline-flex items-center gap-1.5 font-mono text-xs text-brand-600 dark:text-brand-400 hover:underline mt-0.5"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      {f.filePath}:{f.line}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Manifest Dependencies Table */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Parsed manifest dependencies ({filteredDeps.length})
            </h2>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {(['all', 'npm', 'PyPI', 'Go'] as const).map((eco) => (
                <button
                  key={eco}
                  type="button"
                  onClick={() => setEcoFilter(eco)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    ecoFilter === eco
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {eco === 'all' ? 'All' : eco}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Package</th>
                  <th className="py-2.5 px-3">Ecosystem</th>
                  <th className="py-2.5 px-3">Spec</th>
                  <th className="py-2.5 px-3">Pinning</th>
                  <th className="py-2.5 px-4">Manifest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredDeps.map((d, idx) => (
                  <tr key={`${d.manifestPath}-${d.name}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-4 font-mono text-slate-900 dark:text-slate-100">{d.name}</td>
                    <td className="py-2 px-3 text-slate-500">{d.ecosystem}</td>
                    <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{d.rawSpec}</td>
                    <td className="py-2 px-3 text-xs">
                      {d.pinnedVersion ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Pinned</span>
                      ) : d.unpinned ? (
                        <span className="text-amber-700 dark:text-amber-400">Floating</span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">Range</span>
                      )}
                    </td>
                    <td className="py-2 px-4 font-mono">
                      <button
                        type="button"
                        onClick={() => onInspectFile(d.manifestPath)}
                        className="text-slate-600 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400"
                      >
                        {d.manifestPath}
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredDeps.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                      No dependencies parsed for this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
