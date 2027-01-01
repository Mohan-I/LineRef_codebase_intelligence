import React, { useEffect, useState } from 'react';
import {
  FileCode2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api.ts';
import type { FilterConfig, RepoFile, RepoSummary } from '../types.ts';

interface IndexViewProps {
  repo: RepoSummary;
  files: Array<Omit<RepoFile, 'content'>>;
  filterConfig: FilterConfig | null;
  onRepoUpdated: (summary: RepoSummary) => void;
  onInspectFile: (filePath: string) => void;
  editingFile: RepoFile | null;
  onClearEditingFile: () => void;
}

export function IndexView({
  repo,
  files,
  filterConfig,
  onRepoUpdated,
  onInspectFile,
  editingFile,
  onClearEditingFile,
}: IndexViewProps) {
  const [search, setSearch] = useState('');
  const [reindexing, setReindexing] = useState(false);
  const [syncingGitHub, setSyncingGitHub] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editPath, setEditPath] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingFile, setSavingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (editingFile) {
      setEditPath(editingFile.path);
      setEditContent(editingFile.content);
      setEditorOpen(true);
      setError(null);
      setNotice(null);
    }
  }, [editingFile]);

  const filteredFiles = files.filter((f) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return f.path.toLowerCase().includes(q) || f.language.toLowerCase().includes(q);
  });

  const handleComputeEmbeddings = async () => {
    setReindexing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.reindex(repo.id, { computeEmbeddings: true });
      onRepoUpdated(res.summary);
      if (res.summary.lastDiff?.embeddingError) {
        setError(`Embedding note: ${res.summary.lastDiff.embeddingError}`);
      } else {
        const count = res.summary.lastDiff?.embeddingsComputed ?? 0;
        setNotice(
          count > 0
            ? `Computed ${count} new vector embeddings via gemini-embedding-2.`
            : 'All chunks already have current vector embeddings.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-index failed.');
    } finally {
      setReindexing(false);
    }
  };

  const handleSyncGitHub = async () => {
    setSyncingGitHub(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.reindex(repo.id, {
        syncFromGitHub: true,
        computeEmbeddings: true,
      });
      onRepoUpdated(res.summary);
      const d = res.summary.lastDiff;
      setNotice(
        d
          ? `Synced with GitHub: ${d.added.length} added, ${d.modified.length} modified, ${d.removed.length} removed, ${d.unchangedCount} unchanged.`
          : 'Repository synced.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub sync failed.');
    } finally {
      setSyncingGitHub(false);
    }
  };

  const handleSaveFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPath.trim()) {
      setError('File path is required.');
      return;
    }
    setSavingFile(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.reindex(repo.id, {
        files: [{ path: editPath.trim(), content: editContent }],
        computeEmbeddings: repo.embeddedCount > 0,
      });
      onRepoUpdated(res.summary);
      const d = res.summary.lastDiff;
      setNotice(
        d
          ? `Incremental re-index complete: ${d.added.length} added, ${d.modified.length} modified, ${d.unchangedCount} unchanged · ${d.chunksRebuilt} chunks rebuilt.`
          : 'Incremental re-index complete.'
      );
      setEditorOpen(false);
      onClearEditingFile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save and re-index file.');
    } finally {
      setSavingFile(false);
    }
  };

  const handleDeleteFile = async (filePath: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.deleteFile(repo.id, filePath);
      onRepoUpdated(res.summary);
      setNotice(`Removed ${filePath} and pruned its chunks from the index.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete file.');
    }
  };

  const handleOpenEdit = async (filePath: string) => {
    setError(null);
    try {
      const res = await api.getFile(repo.id, filePath);
      setEditPath(res.file.path);
      setEditContent(res.file.content);
      setEditorOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open file.');
    }
  };

  const diff = repo.lastDiff;

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Heading + Primary Actions */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Index &amp; ingestion
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              SHA-256 content hashes track file changes so incremental re-indexing only re-chunks and re-embeds modified files.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {repo.sourceType === 'github' && (
              <button
                type="button"
                onClick={handleSyncGitHub}
                disabled={syncingGitHub}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {syncingGitHub ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Sync GitHub
              </button>
            )}
            <button
              type="button"
              onClick={handleComputeEmbeddings}
              disabled={reindexing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {reindexing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {repo.embeddedCount < repo.chunkCount ? 'Compute embeddings' : 'Verify vectors'}
            </button>
          </div>
        </div>

        {/* Summary metrics strip (single hairline row, tabular figures) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0F172A] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Indexed files</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {repo.fileCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {repo.skippedFiles ? `${repo.skippedFiles} skipped by filter` : 'All clean source/docs'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Structure chunks</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {repo.chunkCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {repo.totalLines.toLocaleString()} total lines
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Vector embeddings</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {repo.embeddedCount} / {repo.chunkCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {repo.embeddedCount > 0 ? 'Hybrid BM25 + Vector' : 'BM25 + Symbol only'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Last diff rebuilt</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {diff ? diff.chunksRebuilt : 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {diff ? `${diff.unchangedCount} files skipped unchanged` : 'Initial index'}
            </div>
          </div>
        </div>

        {/* Notices / errors */}
        {notice && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
            {notice}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Last incremental hash diff */}
        {diff && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Latest content-hash diff
              </span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {new Date(diff.timestamp).toLocaleString()}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">
                +{diff.added.length} added
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-amber-700 dark:text-amber-400">
                ~{diff.modified.length} modified
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-rose-700 dark:text-rose-400">
                -{diff.removed.length} removed
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {diff.unchangedCount} unchanged
              </span>
            </div>
            {(diff.modified.length > 0 || diff.added.length > 0 || diff.removed.length > 0) && (
              <div className="mt-2.5 text-[11.5px] font-mono text-slate-600 dark:text-slate-400 truncate">
                {[...diff.added.slice(0, 3), ...diff.modified.slice(0, 3), ...diff.removed.slice(0, 2)].join(', ')}
                {diff.added.length + diff.modified.length + diff.removed.length > 8 ? ' ...' : ''}
              </div>
            )}
          </div>
        )}

        {/* Inline add / edit file for incremental re-index */}
        {editorOpen && (
          <form
            onSubmit={handleSaveFile}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Add or update file (incremental re-index)
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditorOpen(false);
                  onClearEditingFile();
                }}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Repository-relative path
              </label>
              <input
                type="text"
                required
                value={editPath}
                onChange={(e) => setEditPath(e.target.value)}
                placeholder="src/config/newFeature.ts"
                className="w-full px-3 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                File contents
              </label>
              <textarea
                rows={12}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className="w-full px-3 py-2 text-[12.5px] font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={savingFile}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-60 transition-colors"
              >
                {savingFile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save &amp; re-index changed
              </button>
            </div>
          </form>
        )}

        {/* File Manifest Table */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter files by path or language..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setEditPath('');
                setEditContent('');
                onClearEditingFile();
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add or edit file
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">File path</th>
                  <th className="py-2.5 px-3">Language</th>
                  <th className="py-2.5 px-3 text-right">Lines</th>
                  <th className="py-2.5 px-3 text-right">Size</th>
                  <th className="py-2.5 px-3">Hash</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-[12.5px]">
                {filteredFiles.map((f) => (
                  <tr
                    key={f.path}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono">
                      <button
                        type="button"
                        onClick={() => onInspectFile(f.path)}
                        className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400 text-left"
                      >
                        <FileCode2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                        {f.path}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                      {f.language}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {f.lineCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {(f.sizeBytes / 1024).toFixed(1)} KB
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {f.contentHash.slice(0, 10)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(f.path)}
                        className="text-xs text-brand-600 dark:text-brand-400 hover:underline mr-3"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFile(f.path)}
                        aria-label={`Remove ${f.path}`}
                        className="text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 align-middle"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredFiles.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                      No indexed files match "{search}".
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Ingestion filter policy */}
        {filterConfig && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Active ingestion filter rules
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Denied directories
                </div>
                <p className="font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                  {filterConfig.deniedDirs.join(', ')}
                </p>
              </div>
              <div>
                <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Allowed extensions
                </div>
                <p className="font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                  {filterConfig.allowedExtensions.join(', ')}
                </p>
              </div>
              <div>
                <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Excluded secrets &amp; lockfiles
                </div>
                <p className="font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                  {filterConfig.deniedPatterns.join(', ')}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
