import React, { useState } from 'react';
import {
  ArrowRight,
  FileCode2,
  GitBranch,
  Layers,
  Layers3,
  Moon,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
} from 'lucide-react';

interface LandingPageProps {
  onOpenWorkbench: (
    initialTab?: 'ask' | 'search' | 'tree' | 'contributors' | 'security' | 'index' | 'chunks' | 'pipeline'
  ) => void;
  onAddRepo: () => void;
  onQuickIngestGitHub?: (url: string) => void;
  dark?: boolean;
  onToggleTheme?: () => void;
  repoStats?: {
    files: number;
    chunks: number;
    name: string;
  };
}

export function LandingPage({
  onOpenWorkbench,
  onAddRepo,
  onQuickIngestGitHub,
  dark,
  onToggleTheme,
  repoStats,
}: LandingPageProps) {
  const [quickUrl, setQuickUrl] = useState('');

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickUrl.trim();
    if (!trimmed) {
      onAddRepo();
      return;
    }
    if (onQuickIngestGitHub) {
      onQuickIngestGitHub(trimmed);
    } else {
      onAddRepo();
    }
  };
  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones, gap-8, single-element wordmark, concise links, 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-16 px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-lg bg-brand-600 text-white flex items-center justify-center shadow-sm">
              <Layers3 className="w-4 h-4" />
            </span>
            LineRef
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#security" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#workflow" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#examples" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Queries
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onOpenWorkbench('ask')}
            className="lr-btn-primary"
          >
            Open workbench
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-16 lg:pt-20 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <span className="lr-chip-blue w-fit">
                <Sparkles className="w-3 h-3" />
                Codebase Intelligence &amp; Grounded Q&amp;A
              </span>
              <h1
                className="mt-4 font-display font-semibold tracking-tight text-slate-900 dark:text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                Understand how a repository works, down to exact lines.
              </h1>
              <p className="mt-5 text-[15.5px] leading-[1.68] text-slate-600 dark:text-slate-300 max-w-[54ch]">
                LineRef combines structure-aware code chunking, hybrid BM25 and vector retrieval, an interactive dependency tree, GitHub contributor ownership mapping, and live security conflict auditing in one workspace.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onOpenWorkbench('tree')}
                  className="lr-btn-primary !px-5 !py-2.5 !text-sm"
                >
                  Explore system tree
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onAddRepo}
                  className="lr-btn-secondary !px-4 !py-2.5 !text-sm"
                >
                  Upload local files
                </button>
              </div>

              <form
                onSubmit={handleQuickSubmit}
                className="mt-5 flex flex-col sm:flex-row gap-2 max-w-md"
              >
                <input
                  type="text"
                  value={quickUrl}
                  onChange={(e) => setQuickUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  aria-label="Public GitHub repository URL"
                  className="lr-input flex-1 min-w-0 !py-2 font-mono"
                />
                <button
                  type="submit"
                  className="lr-btn-secondary !px-4 !py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white hover:opacity-90"
                >
                  Index repo
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 flex items-stretch">
              <div className="w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] aspect-[16/10] lg:aspect-auto lg:min-h-[360px]">
                <img
                  src="/src/assets/images/hero_repo_graph_1798706108727.jpg"
                  alt="Isometric software system blueprint illustrating connected modules and dependency paths"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-width factual summary strip below hero */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0F172A] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Structure-aware index</div>
              <div className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                {repoStats ? `${repoStats.files} files · ${repoStats.chunks} chunks` : 'AST boundaries'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Functions, classes, OpenAPI &amp; ADRs
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Hybrid retrieval</div>
              <div className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
                BM25 + Vectors + MMR
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Multi-query, intent boost &amp; graph expansion
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Contributor ownership</div>
              <div className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
                GitHub API telemetry
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Per-file owners &amp; bus-factor alerts
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Security auditing</div>
              <div className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
                OSV &amp; conflict checks
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Version pins, SAST &amp; secret patterns
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Bento Grid */}
        <section id="capabilities" className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-200 dark:border-slate-800">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl lg:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Five layers beyond plain document search
            </h2>
            <p className="mt-3 text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Generic text splitters break functions in half and miss exact identifiers. LineRef maps repository structure, ownership, and risks so every answer reflects how the codebase actually runs.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-12 gap-5">
            <button
              type="button"
              onClick={() => onOpenWorkbench('tree')}
              className="md:col-span-7 text-left p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-900 dark:text-slate-100">01. System tree &amp; dependency graph</span>
                <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-white">
                Inspect containment hierarchy and directed imports together
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400 max-w-[58ch]">
                Walk from repository root down through folders, files, entry points, functions, and declared packages. Every node displays incoming callers, outgoing imports, top owner, and active security flags—click any node to run scoped Q&amp;A.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenWorkbench('contributors')}
              className="md:col-span-5 text-left p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-900 dark:text-slate-100">02. Contributor ownership</span>
                <GitBranch className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-white">
                Map who owns and changes each module
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Pulls GitHub contributor profiles and per-file commit history to highlight bus-factor-1 files and high-churn modules touched by multiple authors.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenWorkbench('security')}
              className="md:col-span-5 text-left p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-900 dark:text-slate-100">03. Security &amp; conflict audit</span>
                <ShieldAlert className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-white">
                Catch version clashes, CVEs, and risky code
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Parses <span className="font-mono text-[12.5px]">package.json</span>, <span className="font-mono text-[12.5px]">requirements.txt</span>, <span className="font-mono text-[12.5px]">pyproject.toml</span>, and <span className="font-mono text-[12.5px]">go.mod</span>, checks OSV advisories, and flags secrets and unsafe patterns.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenWorkbench('ask')}
              className="md:col-span-7 text-left p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-900 dark:text-slate-100">04. Grounded Q&amp;A with exact citations</span>
                <FileCode2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-white">
                Every claim links back to a verifiable line range
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400 max-w-[58ch]">
                Fuses code-aware BM25 exact identifier matching with dense embeddings, multi-query expansion, MMR diversity, and conversational follow-up resolution. Answers cite <span className="font-mono text-[12.5px]">path:start-end</span> inline and state explicitly when something is not found in the indexed files.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenWorkbench('search')}
              className="md:col-span-12 text-left p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-brand-400 dark:hover:border-brand-600 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-900 dark:text-slate-100">05. Hybrid code search &amp; telemetry-grounded prompts</span>
                <Search className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-white">
                Rank evidence before synthesis, then ask directly from any line selection
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400 max-w-[88ch]">
                Inspect fused RRF scores, BM25 and vector contributions, matched terms, and retrieval confidence in the live search lab. Starter questions are generated from the dependency graph, bus-factor owners, and security findings—and selecting lines in the source inspector launches scoped Q&amp;A on that exact range.
              </p>
            </button>
          </div>
        </section>

        {/* Security Spotlight */}
        <section id="security" className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-5 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] aspect-[4/3] lg:aspect-auto">
              <img
                src="/src/assets/images/feature_security_audit_1798706110280.jpg"
                alt="Minimalist precision geometric blocks representing dependency boundary and security conflict inspection"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center">
              <h2 className="font-display text-2xl lg:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
                Surface security conflicts before they reach production
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400 max-w-[60ch]">
                Findings attach directly onto matching manifest and source nodes inside the interactive tree, so reviewers see both the risk and its surrounding call graph.
              </p>

              <dl className="mt-7 divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <dt className="sm:col-span-4 text-sm font-medium text-slate-900 dark:text-white">
                    Version conflicts
                  </dt>
                  <dd className="sm:col-span-8 text-sm text-slate-600 dark:text-slate-400">
                    Flags conflicting exact pins (such as <span className="font-mono text-[12.5px]">requests==2.28.1</span> vs <span className="font-mono text-[12.5px]">2.31.0</span>) and incompatible version specifiers across manifests.
                  </dd>
                </div>
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <dt className="sm:col-span-4 text-sm font-medium text-slate-900 dark:text-white">
                    OSV advisory lookup
                  </dt>
                  <dd className="sm:col-span-8 text-sm text-slate-600 dark:text-slate-400">
                    Batches pinned npm, PyPI, and Go dependencies against <span className="font-mono text-[12.5px]">api.osv.dev/v1/querybatch</span> to report known CVE and GHSA matches.
                  </dd>
                </div>
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <dt className="sm:col-span-4 text-sm font-medium text-slate-900 dark:text-white">
                    Secrets &amp; SAST rules
                  </dt>
                  <dd className="sm:col-span-8 text-sm text-slate-600 dark:text-slate-400">
                    Scans source code for high-entropy credentials, hardcoded secret fallbacks, dynamic execution, unsafe deserialization, and SQL interpolation.
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-2xl lg:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            How the pipeline runs end to end
          </h2>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              {
                num: '01.',
                title: 'Ingest & filter',
                body: 'Loads a public GitHub URL or uploaded files, skips node_modules, lockfiles, and secret .env files, and hashes content with SHA-256.',
              },
              {
                num: '02.',
                title: 'Chunk & build graph',
                body: 'Splits code on function, method, class, and Markdown heading boundaries while extracting static imports and manifest packages.',
              },
              {
                num: '03.',
                title: 'Map owners & risks',
                body: 'Joins per-file contributor telemetry, bus-factor signals, version conflicts, OSV advisories, and SAST findings to each node.',
              },
              {
                num: '04.',
                title: 'Retrieve & cite',
                body: 'Merges BM25 exact symbols with dense vectors and optional import expansion to synthesize answers citing exact path:line ranges.',
              },
            ].map((step) => (
              <div key={step.num} className="pt-4 border-t border-slate-300 dark:border-slate-700">
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">{step.num}</span>
                <h3 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-white">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Example Questions */}
        <section id="examples" className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                Questions built for the pre-loaded sample repo
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Explore {repoStats?.name ?? 'acme/payments-gateway'} immediately—no setup required.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenWorkbench('ask')}
              className="px-4 py-2 text-xs font-medium text-white bg-brand-600 hover:bg-brand-700 rounded-lg transition-colors whitespace-nowrap"
            >
              Open workbench
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0F172A]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5">Developer question</th>
                  <th className="py-3 px-5">Signal used</th>
                  <th className="py-3 px-5">Grounded output</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">
                    “How does <span className="font-mono text-[12.5px]">refreshAccessToken()</span> handle expired tokens?”
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">
                    Exact symbol + import expansion
                  </td>
                  <td className="py-3.5 px-5 font-mono text-xs text-brand-600 dark:text-brand-400">
                    src/auth/tokenService.ts:62-124
                  </td>
                </tr>
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">
                    “Who maintains the auth module and what has bus-factor risk?”
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">
                    Ownership graph + retrieved code
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">
                    Per-file commit owners &amp; solo-owned flags
                  </td>
                </tr>
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">
                    “Are there dependency version conflicts across manifests?”
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">
                    Manifest parser + OSV batch audit
                  </td>
                  <td className="py-3.5 px-5 font-mono text-xs text-amber-700 dark:text-amber-400">
                    requests==2.28.1 vs 2.31.0
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold text-slate-900 dark:text-white text-sm">
              LineRef
            </span>
            <span aria-hidden="true">·</span>
            <span>Codebase &amp; documentation Q&amp;A workbench</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onOpenWorkbench('tree')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              System tree
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkbench('contributors')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Contributors
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkbench('security')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Security
            </button>
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                title="Toggle color theme"
              >
                {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {dark ? 'Light' : 'Dark'}
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
