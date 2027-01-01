import React from 'react';
import type { Citation } from '../types.ts';

interface CitationMarkdownProps {
  content: string;
  citations?: Citation[];
  onSelectCitation: (filePath: string, startLine: number, endLine: number) => void;
}

const INLINE_TOKEN_REGEX =
  /(\[[A-Za-z0-9_./-]+\.[A-Za-z0-9]+:\d+(?:-\d+)?\]|`[^`\n]+`|\*\*[^*\n]+\*\*)/g;

function renderInline(
  text: string,
  citationsById: Map<string, Citation>,
  onSelectCitation: (filePath: string, startLine: number, endLine: number) => void,
  keyPrefix: string
): React.ReactNode[] {
  const parts = text.split(INLINE_TOKEN_REGEX);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (!part) return null;

    // Inline citation [path/to/file.ts:12-34]
    const citMatch = part.match(/^\[([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?\]$/);
    if (citMatch) {
      const filePath = citMatch[1];
      const startLine = Number.parseInt(citMatch[2], 10);
      const endLine = citMatch[3] ? Number.parseInt(citMatch[3], 10) : startLine;
      const id = `${filePath}:${startLine}-${endLine}`;
      const record = citationsById.get(id);
      const shortFile = filePath.split('/').pop() || filePath;
      const label = startLine === endLine ? `${shortFile}:${startLine}` : `${shortFile}:${startLine}-${endLine}`;

      return (
        <button
          key={key}
          type="button"
          onClick={() => onSelectCitation(filePath, startLine, endLine)}
          title={`${filePath}:${startLine}-${endLine}${record?.verified === false ? ' (unverified range)' : ''}`}
          className={`inline-flex items-center align-baseline mx-0.5 px-1.5 py-0.5 rounded font-mono text-[12px] leading-tight transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            record?.verified === false
              ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800'
              : 'bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/60 dark:text-brand-300 dark:hover:bg-brand-900/60 border border-brand-200/80 dark:border-brand-800/80'
          }`}
        >
          {label}
        </button>
      );
    }

    // Inline code
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800/90 text-slate-800 dark:text-slate-200 font-mono text-[12.5px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    // Bold text
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={key} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export function CitationMarkdown({
  content,
  citations = [],
  onSelectCitation,
}: CitationMarkdownProps) {
  const citationsById = new Map<string, Citation>();
  for (const c of citations) citationsById.set(c.id, c);

  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <div
          key={`code-${i}`}
          className="my-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 overflow-hidden"
        >
          {lang && (
            <div className="px-3 py-1.5 text-[11px] font-mono text-slate-400 border-b border-slate-800 bg-slate-900/80">
              {lang}
            </div>
          )}
          <pre className="p-3 overflow-x-auto text-[12.5px] leading-relaxed font-mono">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const cls =
        level === 1
          ? 'text-base font-semibold text-slate-900 dark:text-white mt-4 mb-2'
          : level === 2
          ? 'text-[15px] font-semibold text-slate-900 dark:text-white mt-4 mb-1.5'
          : 'text-sm font-semibold text-slate-800 dark:text-slate-100 mt-3 mb-1';
      blocks.push(
        <h3 key={`h-${i}`} className={cls}>
          {renderInline(headingText, citationsById, onSelectCitation, `h-${i}`)}
        </h3>
      );
      i += 1;
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-2.5 pl-5 space-y-1.5 list-decimal marker:text-slate-400 dark:marker:text-slate-500 marker:font-mono marker:text-xs">
          {items.map((item, idx) => (
            <li key={idx} className="text-[14.5px] leading-[1.65] text-slate-700 dark:text-slate-300 pl-1">
              {renderInline(item, citationsById, onSelectCitation, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2.5 pl-5 space-y-1.5 list-disc marker:text-slate-400 dark:marker:text-slate-500">
          {items.map((item, idx) => (
            <li key={idx} className="text-[14.5px] leading-[1.65] text-slate-700 dark:text-slate-300 pl-1">
              {renderInline(item, citationsById, onSelectCitation, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Paragraph (gather contiguous non-special lines)
    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-2 text-[14.5px] leading-[1.65] text-slate-700 dark:text-slate-300 max-w-[72ch]">
        {renderInline(paraLines.join(' '), citationsById, onSelectCitation, `p-${i}`)}
      </p>
    );
  }

  return <div className="space-y-0.5">{blocks}</div>;
}
