import React, { useRef, useState } from 'react';
import { FolderUp, Github, Loader2, X } from 'lucide-react';
import { api } from '../api.ts';
import type { RepoSummary } from '../types.ts';

interface AddRepoModalProps {
  onClose: () => void;
  onAdded: (summary: RepoSummary) => void;
  initialGitHubUrl?: string;
}

export function AddRepoModal({ onClose, onAdded, initialGitHubUrl = '' }: AddRepoModalProps) {
  const [mode, setMode] = useState<'github' | 'upload'>('github');
  const [githubUrl, setGithubUrl] = useState(initialGitHubUrl);
  const [branch, setBranch] = useState('');
  const [maxFiles, setMaxFiles] = useState(30);

  const [uploadName, setUploadName] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<Array<{ path: string; content: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFilesSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const loaded: Array<{ path: string; content: string }> = [];
    const maxCount = 80;

    for (let i = 0; i < Math.min(fileList.length, maxCount); i += 1) {
      const f = fileList[i];
      const relPath =
        (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      // Strip top-level folder prefix if picking a folder
      const cleanRel = relPath.includes('/')
        ? relPath.split('/').slice(1).join('/')
        : relPath;

      if (
        cleanRel.includes('node_modules/') ||
        cleanRel.includes('.git/') ||
        cleanRel.includes('dist/') ||
        f.size > 200_000
      ) {
        continue;
      }
      try {
        const text = await f.text();
        if (!text.includes('\0')) {
          loaded.push({ path: cleanRel || f.name, content: text });
        }
      } catch {
        // skip unreadable file
      }
    }

    if (!uploadName && fileList[0]) {
      const firstRel = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath;
      if (firstRel && firstRel.includes('/')) {
        setUploadName(firstRel.split('/')[0]);
      } else {
        setUploadName('local-repository');
      }
    }
    setSelectedFiles(loaded);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'github') {
        const res = await api.ingestGitHub({
          url: githubUrl,
          branch: branch.trim() || undefined,
          maxFiles,
        });
        onAdded(res.summary);
      } else {
        if (selectedFiles.length === 0) {
          throw new Error('Choose at least one source or documentation file to index.');
        }
        const res = await api.ingestUpload({
          name: uploadName.trim() || 'local-repository',
          files: selectedFiles,
        });
        onAdded(res.summary);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Indexing failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-repo-title"
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="add-repo-title" className="text-base font-semibold text-slate-900 dark:text-white font-display">
            Add repository
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Segmented mode selector */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => {
                setMode('github');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'github'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Github className="w-3.5 h-3.5" />
              GitHub URL
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('upload');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'upload'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FolderUp className="w-3.5 h-3.5" />
              Upload files
            </button>
          </div>

          {mode === 'github' ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Public GitHub repository
                </label>
                <input
                  type="text"
                  required
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo or owner/repo"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Branch (optional)
                  </label>
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="default branch"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Max files to index
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={60}
                    value={maxFiles}
                    onChange={(e) => setMaxFiles(Number(e.target.value) || 30)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 tabular-nums"
                  />
                </div>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Automatically skips <span className="font-mono">node_modules</span>, lockfiles, build artifacts, binaries, and secret <span className="font-mono">.env</span> files while prioritizing READMEs, OpenAPI specs, docs, and source modules.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Repository name
                </label>
                <input
                  type="text"
                  required
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder="my-service"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFilesSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-6 px-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors text-center"
                >
                  <FolderUp className="w-5 h-5 mx-auto mb-2 text-slate-500" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Select source code, READMEs, or config files
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    TypeScript, Python, Go, Rust, Java, Markdown, YAML, JSON, and .env.example
                  </p>
                </button>
              </div>

              {selectedFiles.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-900 dark:text-slate-200 tabular-nums">
                    {selectedFiles.length} files queued
                  </span>{' '}
                  · {selectedFiles.slice(0, 3).map((f) => f.path).join(', ')}
                  {selectedFiles.length > 3 ? ` +${selectedFiles.length - 3} more` : ''}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-brand-600 hover:bg-brand-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {submitting ? 'Chunking & indexing...' : 'Index repository'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
