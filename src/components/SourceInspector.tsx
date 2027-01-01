import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, FileCode2, MessageSquareText, PencilLine, X } from 'lucide-react';
import { api } from '../api.ts';
import type { CodeChunk, RepoFile } from '../types.ts';
import { CodeLine } from './CodeLine.tsx';

interface SourceInspectorProps {
  repoId: string;
  filePath: string;
  highlightStart?: number;
  highlightEnd?: number;
  onClose: () => void;
  onEditFile?: (file: RepoFile) => void;
  onAskSelection?: (filePath: string, startLine: number, endLine: number, symbolName?: string) => void;
}

export function SourceInspector({
  repoId,
  filePath,
  highlightStart,
  highlightEnd,
  onClose,
  onEditFile,
  onAskSelection,
}: SourceInspectorProps) {
  const [file, setFile] = useState<RepoFile | null>(null);
  const [chunks, setChunks] = useState<CodeChunk[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeRange, setActiveRange] = useState<{ start: number; end: number } | null>(
    highlightStart ? { start: highlightStart, end: highlightEnd ?? highlightStart } : null
  );
  const [anchorLine, setAnchorLine] = useState<number | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveRange(
      highlightStart ? { start: highlightStart, end: highlightEnd ?? highlightStart } : null
    );
    setAnchorLine(null);
  }, [filePath, highlightStart, highlightEnd]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getFile(repoId, filePath)
      .then((res) => {
        if (cancelled) return;
        setFile(res.file);
        setChunks(res.chunks);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load source file.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoId, filePath]);

  useEffect(() => {
    if (!loading && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, activeRange]);

  const handleCopyRef = async () => {
    const suffix = activeRange
      ? activeRange.start === activeRange.end
        ? `:${activeRange.start}`
        : `:${activeRange.start}-${activeRange.end}`
      : '';
    try {
      await navigator.clipboard.writeText(`${filePath}${suffix}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be restricted in sandboxed frames
    }
  };

  const lines = file?.content.split('\n') ?? [];
  const activeChunk =
    activeRange === null
      ? null
      : chunks.find(
          (c) =>
            activeRange.start <= c.endLine + 2 && activeRange.end >= c.startLine - 2
        ) ?? null;

  const handleAskSelection = () => {
    if (!onAskSelection || !activeRange) return;
    onAskSelection(filePath, activeRange.start, activeRange.end, activeChunk?.symbolName);
  };

  const handleLineClick = (lineNum: number, shiftKey: boolean) => {
    if (shiftKey && anchorLine !== null) {
      setActiveRange({ start: Math.min(anchorLine, lineNum), end: Math.max(anchorLine, lineNum) });
    } else {
      setAnchorLine(lineNum);
      setActiveRange({ start: lineNum, end: lineNum });
    }
  };

  return (
    <aside className="flex flex-col h-full bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
          <span className="font-mono text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate">
            {filePath}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onAskSelection && activeRange && (
            <button
              type="button"
              onClick={handleAskSelection}
              className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950/50 border border-brand-200 dark:border-brand-800 hover:bg-brand-100 dark:hover:bg-brand-900/50 rounded-md transition-colors whitespace-nowrap"
              title={`Ask about ${filePath}:${activeRange.start}-${activeRange.end}`}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              Ask selection
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyRef}
            className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
            title="Copy file:line reference"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy ref'}
          </button>
          {file && onEditFile && (
            <button
              type="button"
              onClick={() => onEditFile(file)}
              className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
              title="Open file in incremental re-index editor"
            >
              <PencilLine className="w-3.5 h-3.5" />
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
            aria-label="Close source inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* File Metadata */}
      {file && (
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <span>{file.language}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{file.lineCount} lines</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{chunks.length} chunks</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">#{file.contentHash.slice(0, 8)}</span>
          {activeRange && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-brand-600 dark:text-brand-400 tabular-nums">
                L{activeRange.start}–{activeRange.end}
              </span>
            </>
          )}
          {activeChunk && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700 dark:text-slate-300 truncate max-w-[220px]">
                {activeChunk.symbolName} ({activeChunk.symbolKind})
              </span>
            </>
          )}
          <span className="ml-auto hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
            Shift+click for range
          </span>
        </div>
      )}

      {/* Symbol jump strip */}
      {chunks.length > 1 && (
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5 overflow-x-auto shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap shrink-0">Symbols:</span>
          {chunks.map((c) => {
            const isSelected =
              activeRange && activeRange.start === c.startLine && activeRange.end === c.endLine;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveRange({ start: c.startLine, end: c.endLine })}
                className={`px-2 py-1 rounded text-[11.5px] font-mono whitespace-nowrap shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {c.symbolName}
              </button>
            );
          })}
        </div>
      )}

      {/* Code Viewport */}
      <div className="flex-1 overflow-auto font-mono text-[12.5px] leading-[1.6]">
        {loading && (
          <div className="p-4 space-y-2">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div
                key={idx}
                className="h-4 bg-slate-100 dark:bg-slate-800 rounded animate-pulse"
                style={{ width: `${55 + ((idx * 17) % 40)}%` }}
              />
            ))}
          </div>
        )}
        {error && (
          <div className="p-6 text-sm text-rose-600 dark:text-rose-400">{error}</div>
        )}
        {!loading && !error && file && (
          <div className="py-3 min-w-max">
            {lines.map((lineText, idx) => {
              const lineNum = idx + 1;
              const isHighlighted =
                activeRange !== null &&
                lineNum >= activeRange.start &&
                lineNum <= activeRange.end;
              const isFirstHighlighted = activeRange !== null && lineNum === activeRange.start;

              return (
                <div
                  key={lineNum}
                  ref={isFirstHighlighted ? highlightRef : undefined}
                  onClick={(e) => handleLineClick(lineNum, e.shiftKey)}
                  className={`flex cursor-pointer px-4 transition-colors ${
                    isHighlighted
                      ? 'bg-brand-50/90 dark:bg-brand-950/50'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <span
                    className={`w-10 pr-3 text-right select-none shrink-0 tabular-nums ${
                      isHighlighted
                        ? 'text-brand-600 dark:text-brand-400 font-medium'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {lineNum}
                  </span>
                  <span className="whitespace-pre text-slate-800 dark:text-slate-200 pr-6">
                    <CodeLine text={lineText} language={file.language} />
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
