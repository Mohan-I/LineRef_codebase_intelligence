import React from 'react';

const CODE_KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'async', 'await', 'function', 'return',
  'const', 'let', 'var', 'class', 'extends', 'implements', 'interface', 'type',
  'public', 'private', 'protected', 'readonly', 'static', 'new', 'if', 'else',
  'for', 'while', 'switch', 'case', 'break', 'continue', 'try', 'catch',
  'finally', 'throw', 'void', 'null', 'undefined', 'true', 'false', 'this',
  'def', 'None', 'True', 'False', 'elif', 'except', 'with', 'as', 'in', 'not',
  'and', 'or', 'pass', 'raise', 'func', 'struct', 'package', 'defer', 'go',
  'pub', 'fn', 'impl', 'match', 'mut', 'enum', 'use', 'typeof', 'instanceof',
]);

interface CodeLineProps {
  text: string;
  language?: string;
  /** Forces dark-surface palette when rendered inside always-dark preview containers. */
  forceDark?: boolean;
}

const TOKEN_REGEX =
  /(\/\/.*$|#.*$|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

export function CodeLine({ text, language = 'typescript', forceDark = false }: CodeLineProps) {
  if (!text) return <> </>;

  const lowerLang = language.toLowerCase();
  const isHashCommentLang =
    lowerLang === 'python' || lowerLang === 'yaml' || lowerLang === 'env' || lowerLang === 'shell' || lowerLang === 'toml';
  const isMarkdown = lowerLang === 'markdown';

  if (isMarkdown) {
    if (/^#{1,4}\s/.test(text)) {
      return (
        <span className={forceDark ? 'text-sky-300 font-semibold' : 'text-brand-700 dark:text-sky-300 font-semibold'}>
          {text}
        </span>
      );
    }
    if (/^\s*[-*]\s/.test(text)) {
      return (
        <span className={forceDark ? 'text-slate-200' : 'text-slate-800 dark:text-slate-200'}>
          {text}
        </span>
      );
    }
  }

  // Env var line highlighting: KEY=VALUE
  if (lowerLang === 'env' && !text.trim().startsWith('#') && text.includes('=')) {
    const eqIdx = text.indexOf('=');
    const key = text.slice(0, eqIdx);
    const val = text.slice(eqIdx + 1);
    return (
      <>
        <span className={forceDark ? 'text-sky-300' : 'text-brand-700 dark:text-sky-300'}>{key}</span>
        <span className="text-slate-400">=</span>
        <span className={forceDark ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-300'}>{val}</span>
      </>
    );
  }

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_REGEX.lastIndex = 0;

  while ((match = TOKEN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    let cls = '';

    if (token.startsWith('//') || (token.startsWith('#') && isHashCommentLang)) {
      cls = forceDark ? 'text-slate-500 italic' : 'text-slate-400 dark:text-slate-500 italic';
    } else if (
      (token.startsWith("'") && token.endsWith("'")) ||
      (token.startsWith('"') && token.endsWith('"')) ||
      (token.startsWith('`') && token.endsWith('`'))
    ) {
      cls = forceDark ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-300';
    } else if (/^\d/.test(token)) {
      cls = forceDark ? 'text-amber-300' : 'text-amber-700 dark:text-amber-300';
    } else if (CODE_KEYWORDS.has(token)) {
      cls = forceDark ? 'text-indigo-300 font-medium' : 'text-indigo-700 dark:text-indigo-300 font-medium';
    } else if (/^[A-Z][A-Za-z0-9_]+$/.test(token)) {
      cls = forceDark ? 'text-sky-200' : 'text-sky-700 dark:text-sky-200';
    }

    parts.push(
      cls ? (
        <span key={match.index} className={cls}>
          {token}
        </span>
      ) : (
        <React.Fragment key={match.index}>{token}</React.Fragment>
      )
    );
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <>{parts}</>;
}
