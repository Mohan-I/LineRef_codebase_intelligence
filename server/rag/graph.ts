import type {
  CodeChunk,
  ContributorsResponse,
  GraphEdge,
  GraphNode,
  RepoFile,
  RepoGraphResponse,
  RepoSummary,
  SecurityReport,
} from '../../src/types.ts';

function resolveRelativeImport(fromFile: string, spec: string, fileSet: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const dirParts = fromFile.split('/').slice(0, -1);
  const relParts = spec.split('/');
  const stack = [...dirParts];
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  const base = stack.join('/');
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.py`,
    `${base}/index.ts`,
    `${base}/index.js`,
  ];
  return candidates.find((c) => fileSet.has(c)) ?? null;
}

function classifyFileRole(path: string, language: string): GraphNode['role'] {
  const lower = path.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (
    base === 'package.json' ||
    base === 'pyproject.toml' ||
    base === 'go.mod' ||
    (base.startsWith('requirements') && base.endsWith('.txt'))
  ) {
    return 'manifest';
  }
  if (language === 'markdown' || base === 'openapi.yaml' || base === 'openapi.yml') {
    return 'docs';
  }
  if (
    lower.includes('/routes/') ||
    lower.includes('server.') ||
    lower.includes('main.') ||
    lower.includes('index.') ||
    lower.includes('app.') ||
    lower.includes('cli.')
  ) {
    return 'entry_point';
  }
  if (lower.includes('config') || base.startsWith('.env')) {
    return 'config';
  }
  return 'service';
}

function maxSeverity(
  a?: GraphNode['maxSeverity'],
  b?: GraphNode['maxSeverity']
): GraphNode['maxSeverity'] {
  const rank = { critical: 4, high: 3, medium: 2, low: 1 };
  if (!a) return b;
  if (!b) return a;
  return rank[b] > rank[a] ? b : a;
}

export function buildRepoGraph(params: {
  summary: RepoSummary;
  files: RepoFile[];
  chunks: CodeChunk[];
  contributors?: ContributorsResponse;
  security?: SecurityReport;
}): RepoGraphResponse {
  const { summary, files, chunks, contributors, security } = params;
  const nodesMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const addEdge = (edge: GraphEdge) => {
    const key = `${edge.source}->${edge.target}:${edge.kind}`;
    if (edgeKeys.has(key) || edge.source === edge.target) return;
    edgeKeys.add(key);
    edges.push(edge);
  };

  // Security count per file
  const secByFile = new Map<string, { count: number; max?: GraphNode['maxSeverity'] }>();
  const bumpSec = (filePath: string, sev: GraphNode['maxSeverity']) => {
    const prev = secByFile.get(filePath) ?? { count: 0 };
    prev.count += 1;
    prev.max = maxSeverity(prev.max, sev);
    secByFile.set(filePath, prev);
  };

  if (security) {
    for (const f of security.codeFindings) bumpSec(f.filePath, f.severity);
    for (const v of security.vulnerabilities) bumpSec(v.manifestPath, v.severity);
    for (const c of security.versionConflicts) {
      for (const s of c.sources) bumpSec(s.manifest, c.severity);
    }
  }

  // Ownership per file
  const ownerByFile = new Map(
    (contributors?.perFile ?? []).map((o) => [o.filePath, o])
  );

  // Root repo node
  const repoNodeId = `repo:${summary.id}`;
  nodesMap.set(repoNodeId, {
    id: repoNodeId,
    label: summary.name,
    kind: 'repo',
    role: 'module',
    lineCount: summary.totalLines,
    chunkCount: chunks.length,
    busFactorOne: false,
    contributorCount: contributors?.contributors.length ?? 0,
    securityCount:
      (security?.summary.codeFindingCount ?? 0) +
      (security?.summary.vulnerabilityCount ?? 0) +
      (security?.summary.versionConflictCount ?? 0),
    maxSeverity:
      (security?.summary.criticalCount ?? 0) > 0
        ? 'critical'
        : (security?.summary.highCount ?? 0) > 0
        ? 'high'
        : (security?.summary.mediumCount ?? 0) > 0
        ? 'medium'
        : undefined,
    inCount: 0,
    outCount: 0,
  });

  const fileSet = new Set(files.map((f) => f.path));
  const entryPoints: string[] = [];

  // Ensure folder hierarchy exists
  const ensureFolder = (folderPath: string): string => {
    const folderId = `dir:${folderPath}`;
    if (nodesMap.has(folderId)) return folderId;
    const parts = folderPath.split('/');
    const parentId = parts.length > 1 ? ensureFolder(parts.slice(0, -1).join('/')) : repoNodeId;
    nodesMap.set(folderId, {
      id: folderId,
      label: parts[parts.length - 1],
      kind: 'folder',
      path: folderPath,
      parentId,
      role: 'module',
      lineCount: 0,
      chunkCount: 0,
      busFactorOne: false,
      contributorCount: 0,
      securityCount: 0,
      inCount: 0,
      outCount: 0,
    });
    addEdge({
      id: `e-contains-${parentId}-${folderId}`,
      source: parentId,
      target: folderId,
      kind: 'contains',
    });
    return folderId;
  };

  // Add file nodes
  for (const file of files) {
    const parts = file.path.split('/');
    const parentId = parts.length > 1 ? ensureFolder(parts.slice(0, -1).join('/')) : repoNodeId;
    const fileId = `file:${file.path}`;
    const role = classifyFileRole(file.path, file.language);
    if (role === 'entry_point') entryPoints.push(file.path);

    const fileChunks = chunks.filter((c) => c.filePath === file.path);
    const sec = secByFile.get(file.path);
    const own = ownerByFile.get(file.path);

    nodesMap.set(fileId, {
      id: fileId,
      label: parts[parts.length - 1],
      kind: 'file',
      path: file.path,
      parentId,
      role,
      language: file.language,
      lineCount: file.lineCount,
      chunkCount: fileChunks.length,
      busFactorOne: own?.busFactorOne ?? false,
      topContributor: own?.contributors[0]?.author,
      contributorCount: own?.contributors.length ?? 0,
      securityCount: sec?.count ?? 0,
      maxSeverity: sec?.max,
      inCount: 0,
      outCount: 0,
    });

    addEdge({
      id: `e-contains-${parentId}-${fileId}`,
      source: parentId,
      target: fileId,
      kind: 'contains',
    });

    // Propagate line counts, chunk counts, security up to ancestor folders
    let cursor = parentId;
    while (cursor && cursor !== repoNodeId) {
      const anc = nodesMap.get(cursor);
      if (!anc) break;
      anc.lineCount += file.lineCount;
      anc.chunkCount += fileChunks.length;
      if (sec) {
        anc.securityCount += sec.count;
        anc.maxSeverity = maxSeverity(anc.maxSeverity, sec.max);
      }
      if (own?.busFactorOne) anc.busFactorOne = true;
      cursor = anc.parentId ?? '';
    }

    // Add key symbol child nodes (limit per file so tree stays crisp and readable)
    const keySymbols = fileChunks
      .filter((c) => c.symbolKind !== 'module')
      .slice(0, 6);
    for (const sym of keySymbols) {
      const symId = `sym:${file.path}:${sym.startLine}-${sym.endLine}:${sym.symbolName}`;
      nodesMap.set(symId, {
        id: symId,
        label: sym.symbolName,
        kind: 'symbol',
        path: file.path,
        parentId: fileId,
        role: 'symbol',
        language: sym.language,
        symbolKind: sym.symbolKind,
        startLine: sym.startLine,
        endLine: sym.endLine,
        lineCount: sym.endLine - sym.startLine + 1,
        chunkCount: 1,
        busFactorOne: own?.busFactorOne ?? false,
        topContributor: own?.contributors[0]?.author,
        contributorCount: own?.contributors.length ?? 0,
        securityCount: 0,
        inCount: 0,
        outCount: 0,
      });
      addEdge({
        id: `e-contains-${fileId}-${symId}`,
        source: fileId,
        target: symId,
        kind: 'contains',
      });
    }
  }

  // Add static import edges between files
  for (const chunk of chunks) {
    const srcId = `file:${chunk.filePath}`;
    for (const imp of chunk.imports) {
      const resolved = resolveRelativeImport(chunk.filePath, imp, fileSet);
      if (!resolved) continue;
      addEdge({
        id: `e-imp-${chunk.filePath}-${resolved}`,
        source: srcId,
        target: `file:${resolved}`,
        kind: 'imports',
        label: imp,
      });
    }
  }

  // Add docs -> code reference edges (e.g. ADR referencing `src/auth/tokenService.ts`)
  for (const file of files) {
    if (file.language !== 'markdown') continue;
    for (const targetPath of fileSet) {
      if (targetPath === file.path) continue;
      if (file.content.includes(targetPath)) {
        addEdge({
          id: `e-doc-${file.path}-${targetPath}`,
          source: `file:${file.path}`,
          target: `file:${targetPath}`,
          kind: 'docs_ref',
          label: 'references',
        });
      }
    }
  }

  // Add external dependency package nodes from manifests (capped cleanly for graph legibility)
  if (security) {
    const seenPkg = new Set<string>();
    for (const dep of security.dependencies.slice(0, 32)) {
      const pkgKey = `${dep.ecosystem}:${dep.name}`;
      const pkgId = `pkg:${pkgKey}`;
      const manifestId = `file:${dep.manifestPath}`;

      const hasConflict = security.versionConflicts.some(
        (c) => c.ecosystem === dep.ecosystem && c.package === dep.name
      );
      const vuln = security.vulnerabilities.find(
        (v) => v.ecosystem === dep.ecosystem && v.package === dep.name
      );

      if (!seenPkg.has(pkgKey)) {
        seenPkg.add(pkgKey);
        const secCount = (hasConflict ? 1 : 0) + (vuln ? 1 : 0);
        nodesMap.set(pkgId, {
          id: pkgId,
          label: dep.name,
          kind: 'package',
          role: 'dependency',
          ecosystem: dep.ecosystem,
          versionSpec: dep.pinnedVersion ?? dep.rawSpec.split('@').pop() ?? dep.rawSpec,
          lineCount: 0,
          chunkCount: 0,
          busFactorOne: false,
          contributorCount: 0,
          securityCount: secCount,
          maxSeverity: vuln?.severity ?? (hasConflict ? 'high' : undefined),
          inCount: 0,
          outCount: 0,
        });
      }

      if (nodesMap.has(manifestId)) {
        addEdge({
          id: `e-dep-${dep.manifestPath}-${pkgKey}`,
          source: manifestId,
          target: pkgId,
          kind: 'depends_on',
          label: dep.rawSpec,
        });
      }
    }
  }

  // Compute in/out degree on dependency/import edges
  for (const edge of edges) {
    if (edge.kind === 'contains') continue;
    const src = nodesMap.get(edge.source);
    const tgt = nodesMap.get(edge.target);
    if (src) src.outCount += 1;
    if (tgt) tgt.inCount += 1;
  }

  const nodes = Array.from(nodesMap.values());
  return {
    repoId: summary.id,
    repoName: summary.name,
    nodes,
    edges,
    entryPoints,
    stats: {
      folderCount: nodes.filter((n) => n.kind === 'folder').length,
      fileCount: nodes.filter((n) => n.kind === 'file').length,
      symbolCount: nodes.filter((n) => n.kind === 'symbol').length,
      packageCount: nodes.filter((n) => n.kind === 'package').length,
      importEdgeCount: edges.filter((e) => e.kind === 'imports').length,
      securityFlaggedFiles: nodes.filter((n) => n.kind === 'file' && n.securityCount > 0).length,
      busFactorOneFiles: nodes.filter((n) => n.kind === 'file' && n.busFactorOne).length,
    },
  };
}
