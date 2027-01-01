import type { CodeChunk, SymbolKind } from '../../src/types.ts';
import { detectLanguage, sha256 } from './filters.ts';

const STOP_IDENTIFIERS = new Set([
  'const', 'let', 'var', 'function', 'return', 'import', 'export', 'from', 'default',
  'async', 'await', 'new', 'class', 'extends', 'implements', 'interface', 'type',
  'public', 'private', 'readonly', 'static', 'void', 'string', 'number', 'boolean',
  'true', 'false', 'null', 'undefined', 'this', 'if', 'else', 'for', 'while', 'try',
  'catch', 'finally', 'throw', 'switch', 'case', 'break', 'continue', 'of', 'in',
  'def', 'self', 'None', 'True', 'False', 'func', 'struct', 'impl', 'package',
]);

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function extractIdentifiers(text: string): string[] {
  const matches = text.match(/\b[A-Za-z_][A-Za-z0-9_]{2,}\b/g) || [];
  const freq = new Map<string, number>();
  for (const m of matches) {
    if (STOP_IDENTIFIERS.has(m)) continue;
    freq.set(m, (freq.get(m) || 0) + 1);
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 32)
    .map(([k]) => k);
}

export function extractImports(content: string, language: string): string[] {
  const imports = new Set<string>();
  const lines = content.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (language === 'typescript' || language === 'javascript') {
      const m = trimmed.match(/(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/);
      if (m) imports.add(m[1]);
      const req = trimmed.match(/require\(\s*['"]([^'"]+)['"]\s*\)/);
      if (req) imports.add(req[1]);
    } else if (language === 'python') {
      const m1 = trimmed.match(/^from\s+([A-Za-z0-9_.]+)\s+import/);
      const m2 = trimmed.match(/^import\s+([A-Za-z0-9_.]+)/);
      if (m1) imports.add(m1[1]);
      if (m2) imports.add(m2[1]);
    } else if (language === 'go') {
      const m = trimmed.match(/^\s*(?:import\s+)?['"]([^'"]+)['"]/);
      if (m && (trimmed.startsWith('import') || trimmed.startsWith('"'))) {
        imports.add(m[1]);
      }
    }
  }
  return Array.from(imports);
}

function makeChunk(
  repoId: string,
  filePath: string,
  language: string,
  symbolName: string,
  symbolKind: SymbolKind,
  startLine: number,
  endLine: number,
  content: string,
  headerContext: string,
  fileImports: string[]
): CodeChunk {
  const trimmed = content.trimEnd();
  const contentHash = sha256(`${filePath}:${startLine}-${endLine}:${trimmed}`);
  const id = `${repoId}::${filePath}:${startLine}-${endLine}:${contentHash.slice(0, 8)}`;
  return {
    id,
    repoId,
    filePath,
    language,
    symbolName,
    symbolKind,
    startLine,
    endLine,
    content: trimmed,
    headerContext,
    imports: fileImports,
    identifiers: extractIdentifiers(`${symbolName}\n${trimmed}`),
    contentHash,
    tokenEstimate: estimateTokens(trimmed),
    hasEmbedding: false,
  };
}

function countBraceDelta(line: string): number {
  let delta = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
    if (!inSingle && !inDouble && !inTemplate && ch === '/' && next === '/') {
      break;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (!inDouble && !inTemplate && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && !inTemplate && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === '`') {
      inTemplate = !inTemplate;
      continue;
    }
    if (!inSingle && !inDouble && !inTemplate) {
      if (ch === '{') delta += 1;
      else if (ch === '}') delta -= 1;
    }
  }
  return delta;
}

/**
 * Finds the start line index (0-based) including any contiguous JSDoc / doc comment above a declaration.
 */
function findDocCommentStart(lines: string[], declLine: number): number {
  let idx = declLine - 1;
  while (idx >= 0 && lines[idx].trim() === '') {
    return declLine;
  }
  if (idx >= 0 && (lines[idx].trim().endsWith('*/') || lines[idx].trim().startsWith('//') || lines[idx].trim().startsWith('#'))) {
    while (idx >= 0) {
      const t = lines[idx].trim();
      if (t.startsWith('/**') || t.startsWith('/*')) {
        return idx;
      }
      if (t.startsWith('*') || t.startsWith('//') || t.startsWith('#')) {
        idx -= 1;
        continue;
      }
      if (t.endsWith('*/')) {
        idx -= 1;
        continue;
      }
      break;
    }
    return Math.max(0, idx + 1);
  }
  return declLine;
}

interface BoundaryDecl {
  name: string;
  kind: SymbolKind;
  declLine: number;
  startLine: number;
  endLine: number;
  parent?: string;
}

function chunkBraceLanguage(repoId: string, filePath: string, language: string, content: string, fileImports: string[]): CodeChunk[] {
  const lines = content.split('\n');
  const decls: BoundaryDecl[] = [];
  const usedRanges = new Set<string>();

  const topLevelPatterns: Array<{ regex: RegExp; kind: SymbolKind }> = [
    { regex: /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*[<(]/, kind: 'function' },
    { regex: /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)\b/, kind: 'class' },
    { regex: /^(?:export\s+)?interface\s+([A-Za-z_][A-Za-z0-9_]*)\b/, kind: 'interface' },
    { regex: /^(?:export\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/, kind: 'type' },
    { regex: /^(?:export\s+)?const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>/, kind: 'function' },
    { regex: /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/, kind: 'function' },
    { regex: /^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*[<(]/, kind: 'function' },
    { regex: /^(?:pub\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)\b/, kind: 'class' },
  ];

  let braceDepth = 0;
  let currentClass: string | null = null;
  let currentClassDepth = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (currentClass && braceDepth < currentClassDepth) {
      currentClass = null;
    }

    if (braceDepth === 0) {
      for (const pat of topLevelPatterns) {
        const match = trimmed.match(pat.regex);
        if (match) {
          const name = match[1];
          const startLine = findDocCommentStart(lines, i);
          let endLine = i;
          let depth = 0;
          let sawBrace = false;

          if (pat.kind === 'type' && !trimmed.includes('{')) {
            while (endLine < lines.length - 1 && !lines[endLine].includes(';')) {
              endLine += 1;
            }
          } else {
            for (let j = i; j < lines.length; j += 1) {
              const d = countBraceDelta(lines[j]);
              if (lines[j].includes('{')) sawBrace = true;
              depth += d;
              endLine = j;
              if (sawBrace && depth <= 0) break;
              if (!sawBrace && j - i > 0 && lines[j].trim() === '') break;
              if (j - i > 180) break;
            }
          }

          if (pat.kind === 'class') {
            currentClass = name;
            currentClassDepth = braceDepth + 1;
          }

          const key = `${name}:${startLine}:${endLine}`;
          if (!usedRanges.has(key)) {
            usedRanges.add(key);
            decls.push({ name, kind: pat.kind, declLine: i, startLine, endLine });
          }
          break;
        }
      }
    } else if (currentClass && braceDepth === currentClassDepth) {
      // Extract individual class methods so exact method lookups hit tight line ranges
      const methodMatch = trimmed.match(
        /^(?:public\s+|private\s+|protected\s+|static\s+|async\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?::\s*[^{]+)?\{/
      );
      if (methodMatch) {
        const mName = methodMatch[1];
        if (!['if', 'for', 'while', 'switch', 'catch', 'constructor'].includes(mName)) {
          const startLine = findDocCommentStart(lines, i);
          let endLine = i;
          let depth = 0;
          let sawBrace = false;
          for (let j = i; j < lines.length; j += 1) {
            if (lines[j].includes('{')) sawBrace = true;
            depth += countBraceDelta(lines[j]);
            endLine = j;
            if (sawBrace && depth <= 0) break;
            if (j - i > 140) break;
          }
          const fullName = `${currentClass}.${mName}`;
          const key = `${fullName}:${startLine}:${endLine}`;
          if (!usedRanges.has(key)) {
            usedRanges.add(key);
            decls.push({ name: fullName, kind: 'method', declLine: i, startLine, endLine, parent: currentClass });
          }
        }
      }
    }

    braceDepth = Math.max(0, braceDepth + countBraceDelta(line));
  }

  if (decls.length === 0) {
    return chunkSlidingFallback(repoId, filePath, language, content, fileImports);
  }

  const chunks: CodeChunk[] = [];
  for (const decl of decls) {
    // If a class is large and we already extracted methods, keep a concise class header chunk too
    const hasMethods = decl.kind === 'class' && decls.some((d) => d.parent === decl.name);
    const sliceEnd = hasMethods && decl.endLine - decl.startLine > 45
      ? Math.min(decl.endLine, decl.startLine + 30)
      : decl.endLine;
    const chunkText = lines.slice(decl.startLine, sliceEnd + 1).join('\n');
    const context = decl.parent
      ? `${filePath} > ${decl.parent} > ${decl.name}`
      : `${filePath} > ${decl.name}`;
    chunks.push(
      makeChunk(
        repoId,
        filePath,
        language,
        decl.name,
        decl.kind,
        decl.startLine + 1,
        sliceEnd + 1,
        chunkText,
        context,
        fileImports
      )
    );
  }

  return chunks;
}

function chunkPython(repoId: string, filePath: string, content: string, fileImports: string[]): CodeChunk[] {
  const lines = content.split('\n');
  const chunks: CodeChunk[] = [];
  let i = 0;

  while (i < lines.length) {
    const m = lines[i].match(/^(\s*)(?:async\s+)?(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (m) {
      const indent = m[1].length;
      const kind: SymbolKind = m[2] === 'class' ? 'class' : indent > 0 ? 'method' : 'function';
      const name = m[3];
      let start = i;
      while (start > 0 && lines[start - 1].trim().startsWith('@')) {
        start -= 1;
      }
      let end = i;
      for (let j = i + 1; j < lines.length; j += 1) {
        const trimmed = lines[j].trim();
        if (trimmed === '' || trimmed.startsWith('#')) {
          continue;
        }
        const currIndent = (lines[j].match(/^(\s*)/)?.[1] ?? '').length;
        if (currIndent <= indent) break;
        end = j;
      }
      const text = lines.slice(start, end + 1).join('\n');
      chunks.push(
        makeChunk(repoId, filePath, 'python', name, kind, start + 1, end + 1, text, `${filePath} > ${name}`, fileImports)
      );
      i = Math.max(i + 1, end + 1);
      continue;
    }
    i += 1;
  }

  if (chunks.length === 0) {
    return chunkSlidingFallback(repoId, filePath, 'python', content, fileImports);
  }
  return chunks;
}

function chunkMarkdown(repoId: string, filePath: string, content: string): CodeChunk[] {
  const lines = content.split('\n');
  const chunks: CodeChunk[] = [];
  const headingStack: Array<{ level: number; text: string }> = [];

  let sectionStart = 0;
  let sectionTitle = filePath.split('/').pop() || filePath;

  const flush = (endLineIdx: number) => {
    const body = lines.slice(sectionStart, endLineIdx + 1).join('\n').trim();
    if (!body) return;
    const breadcrumb = headingStack.length > 0
      ? headingStack.map((h) => h.text).join(' > ')
      : sectionTitle;
    chunks.push(
      makeChunk(
        repoId,
        filePath,
        'markdown',
        sectionTitle,
        'doc_section',
        sectionStart + 1,
        endLineIdx + 1,
        body,
        `${filePath} > ${breadcrumb}`,
        []
      )
    );
  };

  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const hMatch = lines[i].match(/^(#{1,4})\s+(.+?)\s*$/);
    if (hMatch) {
      if (i > sectionStart) {
        flush(i - 1);
      }
      const level = hMatch[1].length;
      const title = hMatch[2].replace(/`/g, '');
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, text: title });
      sectionStart = i;
      sectionTitle = title;
    }
  }
  flush(lines.length - 1);

  if (chunks.length === 0) {
    return chunkSlidingFallback(repoId, filePath, 'markdown', content, []);
  }
  return chunks;
}

function chunkOpenApiOrYaml(repoId: string, filePath: string, content: string): CodeChunk[] {
  const lines = content.split('\n');
  const isOpenApi = content.includes('openapi:') || content.includes('swagger:');
  const chunks: CodeChunk[] = [];

  if (isOpenApi) {
    let inPaths = false;
    let startIdx = 0;
    let currentSymbol = 'API Info';
    let currentKind: SymbolKind = 'config';

    const flush = (endIdx: number) => {
      const text = lines.slice(startIdx, endIdx + 1).join('\n').trim();
      if (!text) return;
      chunks.push(
        makeChunk(
          repoId,
          filePath,
          'yaml',
          currentSymbol,
          currentKind,
          startIdx + 1,
          endIdx + 1,
          text,
          `${filePath} > ${currentSymbol}`,
          []
        )
      );
    };

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^paths:\s*$/.test(line)) {
        flush(i - 1);
        inPaths = true;
        startIdx = i;
        currentSymbol = 'paths';
        currentKind = 'config';
        continue;
      }
      if (inPaths && /^\s{2}(\/[^\s:]+):\s*$/.test(line)) {
        const m = line.match(/^\s{2}(\/[^\s:]+):/);
        if (m) {
          if (currentKind === 'endpoint') flush(i - 1);
          startIdx = i;
          currentSymbol = m[1];
          currentKind = 'endpoint';
        }
      } else if (inPaths && /^[a-zA-Z]/.test(line)) {
        flush(i - 1);
        inPaths = false;
        startIdx = i;
        currentSymbol = line.split(':')[0];
        currentKind = 'config';
      }
    }
    flush(lines.length - 1);
    if (chunks.length > 0) return chunks;
  }

  return chunkSlidingFallback(repoId, filePath, 'yaml', content, [], 'config');
}

function chunkEnvFile(repoId: string, filePath: string, content: string): CodeChunk[] {
  const lines = content.split('\n');
  const chunks: CodeChunk[] = [];
  let start = 0;
  let sectionName = 'Environment Variables';

  const flush = (endIdx: number) => {
    const text = lines.slice(start, endIdx + 1).join('\n').trim();
    if (!text) return;
    chunks.push(
      makeChunk(
        repoId,
        filePath,
        'env',
        sectionName,
        'config',
        start + 1,
        endIdx + 1,
        text,
        `${filePath} > ${sectionName}`,
        []
      )
    );
  };

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('#') && i > 0 && lines[i - 1].trim() === '') {
      flush(i - 1);
      start = i;
      sectionName = trimmed.replace(/^#+\s*/, '') || 'Environment Variables';
    } else if (i === 0 && trimmed.startsWith('#')) {
      sectionName = trimmed.replace(/^#+\s*/, '') || 'Environment Variables';
    }
  }
  flush(lines.length - 1);
  return chunks.length > 0 ? chunks : chunkSlidingFallback(repoId, filePath, 'env', content, [], 'config');
}

function chunkSlidingFallback(
  repoId: string,
  filePath: string,
  language: string,
  content: string,
  fileImports: string[],
  kind: SymbolKind = 'module'
): CodeChunk[] {
  const lines = content.split('\n');
  const windowSize = 60;
  const overlap = 10;
  const chunks: CodeChunk[] = [];

  if (lines.length <= windowSize) {
    const name = filePath.split('/').pop() || filePath;
    return [makeChunk(repoId, filePath, language, name, kind, 1, lines.length, content, filePath, fileImports)];
  }

  for (let start = 0; start < lines.length; start += windowSize - overlap) {
    const end = Math.min(lines.length - 1, start + windowSize - 1);
    const slice = lines.slice(start, end + 1).join('\n');
    const name = `${filePath.split('/').pop() || filePath} (lines ${start + 1}-${end + 1})`;
    chunks.push(makeChunk(repoId, filePath, language, name, kind, start + 1, end + 1, slice, filePath, fileImports));
    if (end >= lines.length - 1) break;
  }
  return chunks;
}

export function chunkFile(repoId: string, filePath: string, content: string): CodeChunk[] {
  const language = detectLanguage(filePath);
  const fileImports = extractImports(content, language);

  if (language === 'markdown') {
    return chunkMarkdown(repoId, filePath, content);
  }
  if (language === 'env') {
    return chunkEnvFile(repoId, filePath, content);
  }
  if (language === 'yaml') {
    return chunkOpenApiOrYaml(repoId, filePath, content);
  }
  if (language === 'python') {
    return chunkPython(repoId, filePath, content, fileImports);
  }
  if (['typescript', 'javascript', 'go', 'rust', 'java', 'kotlin', 'csharp'].includes(language)) {
    return chunkBraceLanguage(repoId, filePath, language, content, fileImports);
  }
  if (language === 'json') {
    return chunkSlidingFallback(repoId, filePath, language, content, fileImports, 'config');
  }
  return chunkSlidingFallback(repoId, filePath, language, content, fileImports, 'module');
}
