/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Blocks,
  BookOpenText,
  CheckCircle2,
  Database,
  GitCompareArrows,
  GitFork,
  Layers3,
  Loader2,
  MessageSquareText,
  Moon,
  Network,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from './api.ts';
import { AddRepoModal } from './components/AddRepoModal.tsx';
import { AskView } from './components/AskView.tsx';
import { ChunksView } from './components/ChunksView.tsx';
import { CommandPalette, type PaletteTab } from './components/CommandPalette.tsx';
import { ContributorsView } from './components/ContributorsView.tsx';
import { IndexView } from './components/IndexView.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { PipelineView } from './components/PipelineView.tsx';
import { SearchView } from './components/SearchView.tsx';
import { SecurityView } from './components/SecurityView.tsx';
import { SourceInspector } from './components/SourceInspector.tsx';
import { TreeGraphView } from './components/TreeGraphView.tsx';
import type {
  CodeChunk,
  FilterConfig,
  QAMessage,
  QueryFocusScope,
  QueryOptions,
  RepoFile,
  RepoInsights,
  RepoSummary,
} from './types.ts';

type NavTab = PaletteTab;

interface InspectorState {
  filePath: string;
  startLine?: number;
  endLine?: number;
}

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    title: 'Retrieve',
    items: [
      { id: 'ask', label: 'Ask & Answers', icon: MessageSquareText },
      { id: 'search', label: 'Code Search', icon: Search },
      { id: 'pipeline', label: 'Pipeline Lab', icon: GitCompareArrows },
    ],
  },
  {
    title: 'Understand',
    items: [
      { id: 'tree', label: 'Tree & Graph', icon: Network },
      { id: 'contributors', label: 'Contributors', icon: Users },
      { id: 'security', label: 'Security', icon: ShieldAlert },
    ],
  },
  {
    title: 'Manage',
    items: [
      { id: 'index', label: 'Index & Sync', icon: Database },
      { id: 'chunks', label: 'Chunks', icon: Blocks },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lineref-theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [showLanding, setShowLanding] = useState<boolean>(true);
  const [tab, setTab] = useState<NavTab>('ask');
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [activeRepoId, setActiveRepoId] = useState<string>('');
  const [activeRepo, setActiveRepo] = useState<RepoSummary | null>(null);
  const [files, setFiles] = useState<Array<Omit<RepoFile, 'content'>>>([]);
  const [messages, setMessages] = useState<QAMessage[]>([]);
  const [filterConfig, setFilterConfig] = useState<FilterConfig | null>(null);
  const [insights, setInsights] = useState<RepoInsights | null>(null);

  const [loading, setLoading] = useState(true);
  const [asking, setAsking] = useState(false);
  const [embeddingLoading, setEmbeddingLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [initialGitHubUrl, setInitialGitHubUrl] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [chunks, setChunks] = useState<CodeChunk[]>([]);
  const [securityCount, setSecurityCount] = useState<number | null>(null);
  const [busFactorOneCount, setBusFactorOneCount] = useState<number | null>(null);
  const [inspector, setInspector] = useState<InspectorState | null>(null);
  const [editingFile, setEditingFile] = useState<RepoFile | null>(null);
  const [focusScope, setFocusScope] = useState<QueryFocusScope | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [queryOptions, setQueryOptions] = useState<QueryOptions>({
    topK: 6,
    vectorWeight: 0.5,
    expandGraph: true,
    diversify: true,
    multiQuery: true,
  });

  const notify = useCallback((message: string, tone: ToastState['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 4200);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('lineref-theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadRepoDetails = useCallback(async (repoId: string) => {
    const detail = await api.getRepo(repoId);
    setActiveRepo(detail.summary);
    setFiles(detail.files);
    setMessages(detail.messages);
    setAskError(null);
    setChunks([]);
    setSecurityCount(null);
    setBusFactorOneCount(null);
    setInsights(null);

    void Promise.all([
      api.getChunks(repoId).then((r) => setChunks(r.chunks)).catch(() => {}),
      api
        .getSecurity(repoId, false)
        .then((r) =>
          setSecurityCount(
            r.summary.versionConflictCount +
              r.summary.vulnerabilityCount +
              r.summary.codeFindingCount
          )
        )
        .catch(() => {}),
      api
        .getContributors(repoId, false)
        .then((r) => setBusFactorOneCount(r.busFactorOneCount))
        .catch(() => {}),
      api.getInsights(repoId).then(setInsights).catch(() => {}),
    ]);
  }, []);

  const refreshRepoList = useCallback(
    async (selectId?: string) => {
      const list = await api.listRepos();
      setRepos(list.repos);
      const targetId =
        selectId && list.repos.some((r) => r.id === selectId)
          ? selectId
          : list.repos[0]?.id ?? '';
      setActiveRepoId(targetId);
      if (targetId) {
        await loadRepoDetails(targetId);
      } else {
        setActiveRepo(null);
        setFiles([]);
        setMessages([]);
      }
    },
    [loadRepoDetails]
  );

  useEffect(() => {
    Promise.all([api.getConfig().catch(() => null), refreshRepoList()])
      .then(([cfg]) => {
        if (cfg) setFilterConfig(cfg.filters);
      })
      .catch((err: unknown) => {
        notify(err instanceof Error ? err.message : 'Unable to load repositories.', 'error');
      })
      .finally(() => setLoading(false));
  }, [refreshRepoList, notify]);

  const handleSelectRepo = async (repoId: string) => {
    if (repoId === activeRepoId) return;
    setActiveRepoId(repoId);
    setInspector(null);
    setEditingFile(null);
    setFocusScope(null);
    try {
      await loadRepoDetails(repoId);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load repository.', 'error');
    }
  };

  const handleRepoAdded = async (summary: RepoSummary) => {
    await refreshRepoList(summary.id);
    setInspector(null);
    setFocusScope(null);
    setShowLanding(false);
    setTab('ask');
    notify(`Indexed ${summary.name} · ${summary.fileCount} files, ${summary.chunkCount} chunks`, 'success');
  };

  const handleRepoUpdated = async (summary: RepoSummary) => {
    setRepos((prev) => prev.map((r) => (r.id === summary.id ? summary : r)));
    await loadRepoDetails(summary.id);
  };

  const handleDeleteRepo = async (repoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteRepo(repoId);
      if (inspector && repoId === activeRepoId) setInspector(null);
      await refreshRepoList(repoId === activeRepoId ? undefined : activeRepoId);
      notify('Repository removed from index.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete repository.', 'error');
    }
  };

  const handleAsk = async (question: string, overrideFocus?: QueryFocusScope) => {
    if (!activeRepo) return;
    const scope = overrideFocus ?? focusScope ?? undefined;
    setAsking(true);
    setAskError(null);
    try {
      const res = await api.ask(activeRepo.id, question, queryOptions, scope);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to answer question.');
    } finally {
      setAsking(false);
    }
  };

  const handleAskNode = (question: string, focus: QueryFocusScope) => {
    setFocusScope(focus);
    setTab('ask');
    void handleAsk(question, focus);
  };

  const handleAskSelection = (
    filePath: string,
    startLine: number,
    endLine: number,
    symbolName?: string
  ) => {
    const range = startLine === endLine ? `L${startLine}` : `L${startLine}-${endLine}`;
    const question = symbolName
      ? `Explain \`${symbolName}\` at ${filePath}:${range} and how it interacts with the rest of the codebase.`
      : `Explain what lines ${range} of ${filePath} do and how they connect to other modules.`;
    handleAskNode(question, {
      filePath,
      symbolName,
      nodeLabel: `${filePath}:${range}`,
    });
  };

  const handleClearMessages = async () => {
    if (!activeRepo) return;
    try {
      await api.clearMessages(activeRepo.id);
      setMessages([]);
      notify('Conversation cleared.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not clear conversation.', 'error');
    }
  };

  const handleEmbedRepo = async () => {
    if (!activeRepo) return;
    setEmbeddingLoading(true);
    setAskError(null);
    try {
      const res = await api.reindex(activeRepo.id, { computeEmbeddings: true });
      await handleRepoUpdated(res.summary);
      if (res.summary.lastDiff?.embeddingError) {
        setAskError(res.summary.lastDiff.embeddingError);
      } else {
        notify(
          `Computed ${res.summary.lastDiff?.embeddingsComputed ?? 0} embeddings · hybrid retrieval active.`,
          'success'
        );
      }
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Could not compute embeddings.');
    } finally {
      setEmbeddingLoading(false);
    }
  };

  const handleSelectCitation = (filePath: string, startLine?: number, endLine?: number) => {
    setInspector({ filePath, startLine, endLine });
  };

  const handleEditFromInspector = (file: RepoFile) => {
    setEditingFile(file);
    setTab('index');
  };

  const embedPct =
    activeRepo && activeRepo.chunkCount > 0
      ? Math.round((activeRepo.embeddedCount / activeRepo.chunkCount) * 100)
      : 0;
  const tabLabel = ALL_NAV_ITEMS.find((n) => n.id === tab)?.label ?? 'Ask';

  if (showLanding) {
    return (
      <>
        <LandingPage
          onOpenWorkbench={(initialTab = 'ask') => {
            setTab(initialTab);
            setShowLanding(false);
          }}
          onAddRepo={() => {
            setInitialGitHubUrl('');
            setShowAddModal(true);
          }}
          onQuickIngestGitHub={(url) => {
            setInitialGitHubUrl(url);
            setShowAddModal(true);
          }}
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          repoStats={
            activeRepo
              ? {
                  files: activeRepo.fileCount,
                  chunks: activeRepo.chunkCount,
                  name: activeRepo.name,
                }
              : undefined
          }
        />
        {showAddModal && (
          <AddRepoModal
            initialGitHubUrl={initialGitHubUrl}
            onClose={() => {
              setShowAddModal(false);
              setInitialGitHubUrl('');
            }}
            onAdded={handleRepoAdded}
          />
        )}
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          files={files}
          chunks={chunks}
          onNavigateTab={(t: PaletteTab) => {
            setTab(t);
            setShowLanding(false);
          }}
          onOpenFile={(fp, s, e) => {
            setShowLanding(false);
            handleSelectCitation(fp, s, e);
          }}
          onAskQuestion={(q) => {
            setShowLanding(false);
            setTab('ask');
            void handleAsk(q);
          }}
        />
      </>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Sidebar */}
      <aside className="w-[252px] shrink-0 hidden md:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        {/* Brand */}
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setShowLanding(true)}
            className="flex items-center gap-2.5 hover:opacity-80 transition-opacity"
            title="Back to project overview"
          >
            <span className="w-7 h-7 rounded-lg bg-brand-600 text-white flex items-center justify-center shadow-sm">
              <Layers3 className="w-4 h-4" />
            </span>
            <span className="font-display text-[17px] font-bold tracking-tight text-slate-900 dark:text-white">
              LineRef
            </span>
          </button>
          <span className="lr-chip !text-[10px] !py-0.5">RAG</span>
        </div>

        {/* Quick jump */}
        <div className="p-3 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/60 hover:text-slate-900 dark:hover:text-white hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 shrink-0" />
              Jump or search...
            </span>
            <kbd className="lr-kbd shrink-0">⌘K</kbd>
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="px-3 py-2 space-y-4 overflow-y-auto shrink-0">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="lr-label px-2.5 mb-1.5">{group.title}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  const badgeCount =
                    item.id === 'security' && securityCount !== null && securityCount > 0
                      ? securityCount
                      : item.id === 'contributors' &&
                        busFactorOneCount !== null &&
                        busFactorOneCount > 0
                      ? busFactorOneCount
                      : null;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-[13px] font-medium rounded-lg transition-colors ${
                        active
                          ? 'bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-100 dark:border-brand-900/60'
                          : 'text-slate-600 dark:text-slate-400 border border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badgeCount !== null && (
                        <span
                          className={`font-mono text-[11px] tabular-nums shrink-0 px-1.5 py-0.5 rounded ${
                            item.id === 'security'
                              ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50'
                              : 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800'
                          }`}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Index Health Card */}
        {activeRepo && (
          <div className="mx-3 mt-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Index health</span>
              <span className="font-mono tabular-nums text-brand-600 dark:text-brand-400">
                {embedPct}% embedded
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${embedPct > 0 ? 'bg-brand-500' : 'bg-amber-400'}`}
                style={{ width: `${Math.max(embedPct, 4)}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{activeRepo.chunkCount} chunks</span>
              <span>{activeRepo.totalLines.toLocaleString()} lines</span>
            </div>
          </div>
        )}

        {/* Indexed Repositories */}
        <div className="flex-1 min-h-0 flex flex-col px-3 pt-4 mt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="lr-label">Repositories</span>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="p-1 text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 rounded transition-colors"
              aria-label="Add repository"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 pb-3">
            {repos.map((r) => {
              const selected = r.id === activeRepoId;
              return (
                <div
                  key={r.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => void handleSelectRepo(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') void handleSelectRepo(r.id);
                  }}
                  className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
                    selected
                      ? 'bg-brand-50/80 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border border-brand-100 dark:border-brand-900/60'
                      : 'text-slate-700 dark:text-slate-300 border border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        r.embeddedCount > 0 ? 'bg-emerald-500' : 'bg-amber-400'
                      }`}
                      title={r.embeddedCount > 0 ? 'Vector embeddings ready' : 'Lexical mode'}
                    />
                    <div className="min-w-0">
                      <div className="font-mono text-[12px] font-medium truncate">
                        {r.name}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {r.fileCount} files · {r.chunkCount} chunks
                      </div>
                    </div>
                  </div>
                  {r.sourceType !== 'sample' && (
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteRepo(r.id, e)}
                      aria-label={`Delete ${r.name}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-opacity shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer controls */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className="flex items-center gap-2 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {dark ? 'Light theme' : 'Dark theme'}
          </button>
          <button
            type="button"
            onClick={() => setShowLanding(true)}
            className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400"
            title="Project overview"
          >
            Overview
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar: Breadcrumb on left, 1 primary action on right */}
        <header className="h-14 px-5 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <button
              type="button"
              onClick={() => setShowLanding(true)}
              className="md:hidden flex items-center gap-1.5 font-display font-bold text-slate-900 dark:text-white whitespace-nowrap shrink-0 mr-1"
            >
              <Layers3 className="w-4 h-4 text-brand-600" />
              LineRef
            </button>

            {/* Mobile repo switcher */}
            {activeRepo && (
              <select
                value={activeRepoId}
                onChange={(e) => void handleSelectRepo(e.target.value)}
                aria-label="Select repository"
                className="md:hidden max-w-[140px] lr-input !py-1 font-mono !text-[11px] !w-auto"
              >
                {repos.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            )}

            <span className="text-slate-300 dark:text-slate-700 hidden md:inline">/</span>
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <BookOpenText className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline" />
              <span className="font-mono text-[13px] text-slate-600 dark:text-slate-300 truncate">
                {activeRepo?.name ?? 'Repositories'}
              </span>
            </span>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <span className="font-medium text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              {tabLabel}
            </span>
            {activeRepo && (
              <span className="hidden lg:inline-flex items-center gap-1 lr-chip ml-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    activeRepo.embeddedCount > 0 ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                />
                {activeRepo.embeddedCount > 0 ? 'Hybrid RAG' : 'Lexical BM25'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex lr-btn-secondary !py-1.5 !px-2.5"
              title="Command palette (⌘K)"
            >
              <Search className="w-3.5 h-3.5" />
              <kbd className="lr-kbd">⌘K</kbd>
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="lr-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add repository</span>
              <span className="sm:hidden">Add</span>
            </button>
          </div>
        </header>

        {/* Mobile tab strip */}
        <div className="md:hidden flex items-center gap-1 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-x-auto shrink-0">
          {ALL_NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Workspace Split: Primary View + Optional Source Inspector */}
        <main className="flex-1 flex min-h-0 min-w-0">
          <div className="flex-1 min-w-0 min-h-0">
            {loading && (
              <div className="h-full flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin text-brand-600" />
                Loading indexed repositories...
              </div>
            )}

            {!loading && !activeRepo && (
              <div className="h-full flex flex-col items-center justify-center gap-4 text-center px-6">
                <div className="w-14 h-14 rounded-2xl bg-brand-50 dark:bg-brand-950/50 border border-brand-100 dark:border-brand-900/60 flex items-center justify-center">
                  <GitFork className="w-6 h-6 text-brand-600 dark:text-brand-400" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    No repository indexed yet
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-[42ch]">
                    Add a public GitHub URL or upload local files to start asking grounded questions.
                  </p>
                </div>
                <button type="button" onClick={() => setShowAddModal(true)} className="lr-btn-primary">
                  <Plus className="w-3.5 h-3.5" />
                  Add repository
                </button>
              </div>
            )}

            {!loading && activeRepo && tab === 'ask' && (
              <AskView
                repo={activeRepo}
                messages={messages}
                asking={asking}
                error={askError}
                options={queryOptions}
                onOptionsChange={setQueryOptions}
                onAsk={(q) => void handleAsk(q)}
                onAskWithFocus={(q, focus) => void handleAsk(q, focus)}
                onClearMessages={() => void handleClearMessages()}
                onSelectCitation={handleSelectCitation}
                onEmbedRepo={() => void handleEmbedRepo()}
                embeddingLoading={embeddingLoading}
                focusScope={focusScope}
                onClearFocus={() => setFocusScope(null)}
                insights={insights}
              />
            )}

            {!loading && activeRepo && tab === 'search' && (
              <SearchView
                repo={activeRepo}
                files={files}
                onInspectChunk={(fp, s, e) => handleSelectCitation(fp, s, e)}
                onAskSymbol={(q) => {
                  setTab('ask');
                  void handleAsk(q);
                }}
              />
            )}

            {!loading && activeRepo && tab === 'tree' && (
              <TreeGraphView
                repoId={activeRepo.id}
                onInspectFile={(fp, s, e) => handleSelectCitation(fp, s, e)}
                onAskNode={handleAskNode}
              />
            )}

            {!loading && activeRepo && tab === 'contributors' && (
              <ContributorsView
                repoId={activeRepo.id}
                onInspectFile={(fp) => handleSelectCitation(fp)}
                onAskNode={handleAskNode}
              />
            )}

            {!loading && activeRepo && tab === 'security' && (
              <SecurityView
                repoId={activeRepo.id}
                onInspectFile={(fp, line) => handleSelectCitation(fp, line, line)}
                onAskNode={handleAskNode}
              />
            )}

            {!loading && activeRepo && tab === 'index' && (
              <IndexView
                repo={activeRepo}
                files={files}
                filterConfig={filterConfig}
                onRepoUpdated={(summary) => void handleRepoUpdated(summary)}
                onInspectFile={(fp) => handleSelectCitation(fp)}
                editingFile={editingFile}
                onClearEditingFile={() => setEditingFile(null)}
              />
            )}

            {!loading && activeRepo && tab === 'chunks' && (
              <ChunksView
                repoId={activeRepo.id}
                onInspectChunk={(fp, s, e) => handleSelectCitation(fp, s, e)}
              />
            )}

            {!loading && activeRepo && tab === 'pipeline' && (
              <PipelineView
                repo={activeRepo}
                options={queryOptions}
                onOptionsChange={setQueryOptions}
                onSelectCitation={handleSelectCitation}
              />
            )}
          </div>

          {inspector && activeRepo && (
            <div className="w-[46%] max-w-[620px] min-w-[320px] hidden lg:block h-full shrink-0">
              <SourceInspector
                repoId={activeRepo.id}
                filePath={inspector.filePath}
                highlightStart={inspector.startLine}
                highlightEnd={inspector.endLine}
                onClose={() => setInspector(null)}
                onEditFile={handleEditFromInspector}
                onAskSelection={handleAskSelection}
              />
            </div>
          )}
        </main>
      </div>

      {/* Narrow-viewport Source Inspector overlay */}
      {inspector && activeRepo && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-950/40 flex justify-end">
          <div className="w-full max-w-lg h-full">
            <SourceInspector
              repoId={activeRepo.id}
              filePath={inspector.filePath}
              highlightStart={inspector.startLine}
              highlightEnd={inspector.endLine}
              onClose={() => setInspector(null)}
              onEditFile={handleEditFromInspector}
              onAskSelection={handleAskSelection}
            />
          </div>
        </div>
      )}

      {showAddModal && (
        <AddRepoModal
          initialGitHubUrl={initialGitHubUrl}
          onClose={() => {
            setShowAddModal(false);
            setInitialGitHubUrl('');
          }}
          onAdded={(summary) => void handleRepoAdded(summary)}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        files={files}
        chunks={chunks}
        onNavigateTab={(t: PaletteTab) => setTab(t)}
        onOpenFile={(fp, s, e) => handleSelectCitation(fp, s, e)}
        onAskQuestion={(q) => {
          setTab('ask');
          void handleAsk(q);
        }}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-[60] flex items-center gap-2.5 max-w-sm px-4 py-3 rounded-xl border shadow-popover text-xs lr-animate-in ${
            toast.tone === 'error'
              ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200'
              : toast.tone === 'success'
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
          }`}
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : toast.tone === 'error' ? (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 shrink-0 text-brand-500" />
          )}
          <span className="leading-relaxed">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 opacity-60 hover:opacity-100 shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
