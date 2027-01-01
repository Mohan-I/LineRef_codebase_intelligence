import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import type {
  ContributorsResponse,
  InsightPrompt,
  QAMessage,
  QueryFocusScope,
  QueryOptions,
  RepoInsights,
  SecurityReport,
} from './src/types.ts';
import { FILTER_CONFIG, sanitizeRepoPath } from './server/rag/filters.ts';
import { fetchPublicGitHubRepo } from './server/rag/github.ts';
import { fetchGitHubContributors } from './server/rag/contributors.ts';
import { runSecurityAnalysis } from './server/rag/security.ts';
import { buildRepoGraph } from './server/rag/graph.ts';
import { embedSingleQuery, synthesizeGroundedAnswer } from './server/rag/gemini.ts';
import { compareRetrievalPipelines, retrieveChunks } from './server/rag/retriever.ts';
import { repoStore } from './server/rag/store.ts';

// Lightweight in-memory analysis cache keyed by repoId + updatedAt timestamp
const securityCache = new Map<string, { version: string; data: SecurityReport }>();
const contribCache = new Map<string, { version: string; data: ContributorsResponse }>();

async function getCachedSecurity(repoId: string): Promise<SecurityReport | undefined> {
  const rec = repoStore.get(repoId);
  if (!rec) return undefined;
  const cached = securityCache.get(repoId);
  if (cached && cached.version === rec.summary.updatedAt) return cached.data;
  const data = await runSecurityAnalysis(repoId, Object.values(rec.files), { queryOsv: true });
  securityCache.set(repoId, { version: rec.summary.updatedAt, data });
  return data;
}

async function getCachedContributors(repoId: string): Promise<ContributorsResponse | undefined> {
  const rec = repoStore.get(repoId);
  if (!rec) return undefined;
  const cached = contribCache.get(repoId);
  if (cached && cached.version === rec.summary.updatedAt) return cached.data;
  const data = await fetchGitHubContributors(rec.summary, Object.keys(rec.files));
  contribCache.set(repoId, { version: rec.summary.updatedAt, data });
  return data;
}

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const app = express();

app.use(express.json({ limit: '15mb' }));

function parseQueryOptions(raw: unknown): QueryOptions {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const topKRaw = Number(obj.topK);
  const weightRaw = Number(obj.vectorWeight);
  return {
    topK: Number.isFinite(topKRaw) ? Math.max(2, Math.min(12, Math.round(topKRaw))) : 6,
    vectorWeight: Number.isFinite(weightRaw) ? Math.max(0, Math.min(1, weightRaw)) : 0.5,
    expandGraph: typeof obj.expandGraph === 'boolean' ? obj.expandGraph : true,
    diversify: typeof obj.diversify === 'boolean' ? obj.diversify : true,
    multiQuery: typeof obj.multiQuery === 'boolean' ? obj.multiQuery : true,
  };
}

/**
 * Coreference-aware query rewriting for conversational follow-ups.
 * Preserves user intent on short follow-ups such as "what about auth?" or "why does it fail?".
 */
function resolveConversationalQuery(question: string, messages: QAMessage[]): string {
  const isFollowUp =
    question.split(/\s+/).length <= 12 && /\b(it|they|them|this|that|those|these|also|then|same|why|how|what about|what else|who|does it|do they)\b/i.test(question);
  if (!isFollowUp) return question;
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) return question;
  const lastQuestion = lastUser.content.replace(/[?.!]+$/, '');
  return `${question} (context: ${lastQuestion})`;
}

// Config metadata (filter rules, no secrets)
app.get('/api/config', (_req: Request, res: Response) => {
  res.json({
    filters: FILTER_CONFIG,
    models: {
      synthesis: 'gemini-helium',
      embedding: 'gemini-embedding-2',
    },
  });
});

// List indexed repositories
app.get('/api/repos', (_req: Request, res: Response) => {
  res.json({ repos: repoStore.listSummaries() });
});

// Get full repo summary + files metadata + messages
app.get('/api/repos/:repoId', (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const files = Object.values(rec.files)
    .map(({ content: _content, ...meta }) => meta)
    .sort((a, b) => a.path.localeCompare(b.path));
  res.json({
    summary: rec.summary,
    files,
    messages: rec.messages,
  });
});

// Get chunks for a repository (with optional filtering)
app.get('/api/repos/:repoId/chunks', (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const kind = typeof req.query.kind === 'string' ? req.query.kind.trim() : '';
  const file = typeof req.query.file === 'string' ? req.query.file.trim() : '';

  let filtered = rec.chunks;
  if (kind && kind !== 'all') {
    filtered = filtered.filter((c) => c.symbolKind === kind);
  }
  if (file) {
    filtered = filtered.filter((c) => c.filePath === file);
  }
  if (q) {
    filtered = filtered.filter(
      (c) =>
        c.symbolName.toLowerCase().includes(q) ||
        c.filePath.toLowerCase().includes(q) ||
        c.content.toLowerCase().includes(q) ||
        c.identifiers.some((id) => id.toLowerCase().includes(q))
    );
  }

  res.json({
    total: rec.chunks.length,
    filtered: filtered.length,
    chunks: filtered,
  });
});

// Get raw source content for a single file (for Source Inspector & editor)
app.get('/api/repos/:repoId/file', (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
  const cleanPath = sanitizeRepoPath(rawPath);
  if (!cleanPath || !rec.files[cleanPath]) {
    res.status(404).json({ error: 'File not found in repository index.' });
    return;
  }
  const file = rec.files[cleanPath];
  const chunks = rec.chunks.filter((c) => c.filePath === cleanPath);
  res.json({ file, chunks });
});

// Ingest a public GitHub repository
app.post('/api/repos/github', async (req: Request, res: Response) => {
  try {
    const { url, branch, maxFiles } = (req.body ?? {}) as {
      url?: string;
      branch?: string;
      maxFiles?: number;
    };
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Repository URL is required.' });
      return;
    }
    const cappedMax = Math.max(5, Math.min(60, Number(maxFiles) || 35));
    const fetched = await fetchPublicGitHubRepo(url, branch, cappedMax);
    const record = await repoStore.createOrReplaceRepo({
      name: fetched.name,
      sourceType: 'github',
      sourceUrl: fetched.sourceUrl,
      branch: fetched.branch,
      description: fetched.description,
      rawFiles: fetched.files,
      skippedFiles: fetched.skippedFiles,
      computeEmbeddings: true,
    });
    res.status(201).json({ summary: record.summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to ingest GitHub repository.';
    res.status(400).json({ error: message });
  }
});

// Ingest uploaded files or folder snapshot
app.post('/api/repos/upload', async (req: Request, res: Response) => {
  try {
    const { name, files, description } = (req.body ?? {}) as {
      name?: string;
      description?: string;
      files?: Array<{ path?: string; content?: string }>;
    };
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Repository name is required.' });
      return;
    }
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'At least one file is required.' });
      return;
    }
    if (files.length > 200) {
      res.status(400).json({ error: 'Upload is capped at 200 files per repository.' });
      return;
    }

    const rawFiles = files
      .filter((f): f is { path: string; content: string } => typeof f?.path === 'string' && typeof f?.content === 'string')
      .map((f) => ({ path: f.path, content: f.content }));

    const record = await repoStore.createOrReplaceRepo({
      name: name.trim().slice(0, 80),
      sourceType: 'upload',
      description: typeof description === 'string' ? description.trim().slice(0, 240) : 'Uploaded local files',
      rawFiles,
      computeEmbeddings: true,
    });
    res.status(201).json({ summary: record.summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to index uploaded files.';
    res.status(400).json({ error: message });
  }
});

// Delete a repository
app.delete('/api/repos/:repoId', (req: Request, res: Response) => {
  const deleted = repoStore.delete(req.params.repoId);
  if (!deleted) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  res.json({ ok: true });
});

// Incremental re-index: update/add/remove specific files or re-embed unembedded chunks
app.post('/api/repos/:repoId/reindex', async (req: Request, res: Response) => {
  try {
    const rec = repoStore.get(req.params.repoId);
    if (!rec) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }
    const { files, computeEmbeddings = true, syncFromGitHub = false } = (req.body ?? {}) as {
      files?: Array<{ path?: string; content?: string }>;
      computeEmbeddings?: boolean;
      syncFromGitHub?: boolean;
    };

    if (syncFromGitHub && rec.summary.sourceType === 'github' && rec.summary.sourceUrl) {
      const fetched = await fetchPublicGitHubRepo(rec.summary.sourceUrl, rec.summary.branch, 35);
      const updated = await repoStore.incrementalReindex({
        repoId: rec.summary.id,
        incomingFiles: fetched.files,
        removeMissing: true,
        computeEmbeddings: Boolean(computeEmbeddings),
        skippedFiles: fetched.skippedFiles,
      });
      res.json({ summary: updated.summary });
      return;
    }

    const incomingFiles = Array.isArray(files)
      ? files
          .filter((f): f is { path: string; content: string } => typeof f?.path === 'string' && typeof f?.content === 'string')
          .map((f) => ({ path: f.path, content: f.content }))
      : [];

    const updated = await repoStore.incrementalReindex({
      repoId: rec.summary.id,
      incomingFiles,
      removeMissing: false,
      computeEmbeddings: Boolean(computeEmbeddings),
    });
    res.json({ summary: updated.summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Incremental re-index failed.';
    res.status(400).json({ error: message });
  }
});

// Delete a single file from an indexed repository
app.delete('/api/repos/:repoId/file', async (req: Request, res: Response) => {
  try {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    const updated = await repoStore.deleteFile(req.params.repoId, rawPath);
    res.json({ summary: updated.summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete file.';
    res.status(400).json({ error: message });
  }
});

// Clear conversation history for a repository
app.delete('/api/repos/:repoId/messages', (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  repoStore.clearMessages(req.params.repoId);
  res.json({ ok: true });
});

// Dry-run retrieval comparison pipeline (BM25 vs Vector vs Hybrid + Graph Expansion)
app.post('/api/repos/:repoId/retrieve', async (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const { query, options: rawOpts } = (req.body ?? {}) as {
    query?: string;
    options?: unknown;
  };
  if (typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Query is required.' });
    return;
  }

  const options = parseQueryOptions(rawOpts);
  const hasStoredVectors = Object.keys(rec.embeddings).length > 0;
  const queryVector = hasStoredVectors ? await embedSingleQuery(query.trim()) : null;

  const comparison = compareRetrievalPipelines({
    query: query.trim(),
    chunks: rec.chunks,
    embeddings: rec.embeddings,
    queryVector,
    topK: options.topK,
    vectorWeight: options.vectorWeight,
    expandGraph: options.expandGraph,
  });

  res.json(comparison);
});

// Hybrid code search: BM25 + symbol precision + vector semantics + MMR + multi-query
app.post('/api/repos/:repoId/search', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const { query, topK, symbolKind, file, diversify, multiQuery, vectorWeight } = (req.body ?? {}) as {
    query?: string;
    topK?: number;
    symbolKind?: string;
    file?: string;
    diversify?: boolean;
    multiQuery?: boolean;
    vectorWeight?: number;
  };
  if (typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Search query is required.' });
    return;
  }
  const cleanQuery = query.trim().slice(0, 600);
  let pool = rec.chunks;
  if (symbolKind && symbolKind !== 'all') {
    pool = pool.filter((c) => c.symbolKind === symbolKind);
  }
  if (file) {
    pool = pool.filter((c) => c.filePath === file);
  }
  const hasStoredVectors = Object.keys(rec.embeddings).length > 0;
  const queryVector = hasStoredVectors ? await embedSingleQuery(cleanQuery) : null;
  const k = Math.max(1, Math.min(20, Number(topK) || 12));
  const run = retrieveChunks({
    query: cleanQuery,
    chunks: pool,
    embeddings: rec.embeddings,
    queryVector,
    options: {
      topK: k,
      vectorWeight: Number.isFinite(Number(vectorWeight))
        ? Math.max(0, Math.min(1, Number(vectorWeight)))
        : 0.5,
      expandGraph: false,
      diversify: diversify !== false,
      multiQuery: multiQuery !== false,
    },
  });
  res.json({
    query: cleanQuery,
    results: run.results,
    diagnostics: run.diagnostics,
    latencyMs: Date.now() - startedAt,
    filters: { symbolKind, file },
  });
});

// Context-aware RAG prompts grounded in graph, ownership, and security telemetry
app.get('/api/repos/:repoId/insights', async (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const [contributors, security] = await Promise.all([
    getCachedContributors(rec.summary.id),
    getCachedSecurity(rec.summary.id),
  ]);
  const graph = buildRepoGraph({
    summary: rec.summary,
    files: Object.values(rec.files),
    chunks: rec.chunks,
    contributors,
    security,
  });

  const prompts: InsightPrompt[] = [];
  const symbolScore = (c: { symbolName: string; filePath: string; tokenEstimate: number }) =>
    (c.symbolName.length >= 8 ? 2 : 0) +
    (c.tokenEstimate > 20 ? 1 : 0) +
    (/service|auth|api|worker|handler|token|gateway/i.test(c.filePath) ? 3 : 0) -
    (/util|helper|test/i.test(c.filePath) ? 3 : 0);
  const topSymbol = [...rec.chunks]
    .filter((c) => ['function', 'method', 'class', 'endpoint'].includes(c.symbolKind))
    .sort((a, b) => symbolScore(b) - symbolScore(a) || b.tokenEstimate - a.tokenEstimate)[0];
  if (topSymbol) {
    prompts.push({
      question: `How does ${topSymbol.symbolName}() work and what does it call?`,
      signal: `Exact symbol · ${topSymbol.filePath}`,
      category: 'symbol',
      focusScope: { filePath: topSymbol.filePath, symbolName: topSymbol.symbolName },
    });
  }
  if (graph.entryPoints.length > 0) {
    const entry = graph.nodes.find((n) => graph.entryPoints.includes(n.id));
    if (entry?.path) {
      prompts.push({
        question: `Trace the startup and import flow starting from ${entry.path}.`,
        signal: `Entry point · ${entry.outCount} outgoing edges`,
        category: 'architecture',
        focusScope: { filePath: entry.path, nodeLabel: entry.label },
      });
    }
  }
  const busFactorFile = contributors?.perFile.find((f) => f.busFactorOne);
  if (busFactorFile) {
    prompts.push({
      question: `Who owns ${busFactorFile.filePath} and what is the bus-factor risk?`,
      signal: 'Ownership · solo maintainer detected',
      category: 'ownership',
      focusScope: { filePath: busFactorFile.filePath },
    });
  }
  if (security?.versionConflicts.length) {
    const vc = security.versionConflicts[0];
    prompts.push({
      question: `Why is ${vc.package} flagged as a version conflict across manifests?`,
      signal: `Dependency conflict · ${vc.severity}`,
      category: 'security',
    });
  }
  if (security?.codeFindings.length) {
    const cf = security.codeFindings[0];
    prompts.push({
      question: `Explain the security finding "${cf.title}" at ${cf.filePath}:${cf.line} and how to fix it.`,
      signal: `${cf.category.toUpperCase()} · ${cf.severity}`,
      category: 'security',
      focusScope: { filePath: cf.filePath },
    });
  }
  const docChunk = rec.chunks.find((c) => c.symbolKind === 'doc_section');
  if (docChunk) {
    prompts.push({
      question: `Summarize the architecture and setup steps documented in ${docChunk.filePath}.`,
      signal: 'Documentation grounding',
      category: 'architecture',
      focusScope: { filePath: docChunk.filePath },
    });
  }

  const insights: RepoInsights = {
    repoId: rec.summary.id,
    generatedAt: new Date().toISOString(),
    entryPoints: graph.entryPoints,
    busFactorFiles: contributors?.perFile.filter((f) => f.busFactorOne).map((f) => f.filePath) ?? [],
    securityFindings: security
      ? security.summary.versionConflictCount +
        security.summary.vulnerabilityCount +
        security.summary.codeFindingCount
      : 0,
    prompts: prompts.slice(0, 6),
  };
  res.json(insights);
});

// Contributors & per-file ownership telemetry
app.get('/api/repos/:repoId/contributors', async (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const force = req.query.refresh === '1';
  if (force) contribCache.delete(req.params.repoId);
  const data = await getCachedContributors(req.params.repoId);
  res.json(data);
});

// Security audit: manifests, version conflicts, OSV advisories, SAST & secrets
app.get('/api/repos/:repoId/security', async (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const force = req.query.refresh === '1';
  if (force) securityCache.delete(req.params.repoId);
  const data = await getCachedSecurity(req.params.repoId);
  res.json(data);
});

// Full repository containment tree & dependency graph with contributor/security badges
app.get('/api/repos/:repoId/graph', async (req: Request, res: Response) => {
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  const [contributors, security] = await Promise.all([
    getCachedContributors(req.params.repoId),
    getCachedSecurity(req.params.repoId),
  ]);
  const graph = buildRepoGraph({
    summary: rec.summary,
    files: Object.values(rec.files),
    chunks: rec.chunks,
    contributors,
    security,
  });
  res.json(graph);
});

// Grounded Q&A endpoint: hybrid retrieval + citation-enforced Gemini synthesis
app.post('/api/repos/:repoId/ask', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const rec = repoStore.get(req.params.repoId);
  if (!rec) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }

  const { question, options: rawOpts, focusScope: rawFocus } = (req.body ?? {}) as {
    question?: string;
    options?: unknown;
    focusScope?: QueryFocusScope;
  };
  if (typeof question !== 'string' || !question.trim()) {
    res.status(400).json({ error: 'Question is required.' });
    return;
  }

  const cleanQuestion = question.trim().slice(0, 1200);
  const options = parseQueryOptions(rawOpts);
  const focusScope: QueryFocusScope | undefined =
    rawFocus && (rawFocus.filePath || rawFocus.symbolName)
      ? {
          filePath: rawFocus.filePath ? sanitizeRepoPath(rawFocus.filePath) ?? undefined : undefined,
          symbolName: typeof rawFocus.symbolName === 'string' ? rawFocus.symbolName.slice(0, 120) : undefined,
          nodeLabel: typeof rawFocus.nodeLabel === 'string' ? rawFocus.nodeLabel.slice(0, 120) : undefined,
        }
      : undefined;

  try {
    const effectiveQuery = resolveConversationalQuery(cleanQuestion, rec.messages);
    const hasStoredVectors = Object.keys(rec.embeddings).length > 0;
    const queryVector =
      hasStoredVectors && options.vectorWeight > 0 ? await embedSingleQuery(effectiveQuery) : null;

    let { results: retrieved, mode: retrievalMode, diagnostics } = retrieveChunks({
      query: effectiveQuery,
      chunks: rec.chunks,
      embeddings: rec.embeddings,
      queryVector,
      options,
    });

    // When a tree/graph node is focused, prepend its direct chunks so node-scoped Q&A is tightly grounded
    if (focusScope?.filePath) {
      const existingIds = new Set(retrieved.map((r) => r.chunk.id));
      const focusedChunks = rec.chunks.filter((c) => {
        if (c.filePath !== focusScope.filePath) return false;
        if (focusScope.symbolName) {
          return c.symbolName.toLowerCase().includes(focusScope.symbolName.toLowerCase());
        }
        return true;
      });
      const prepended = focusedChunks
        .filter((c) => !existingIds.has(c.id))
        .slice(0, 3)
        .map((c, idx) => ({
          chunk: c,
          bm25Score: 0,
          vectorScore: 0,
          symbolBoost: 10,
          rrfScore: 0.05 - idx * 0.001,
          rank: idx + 1,
          source: 'lexical' as const,
          matchTerms: ['focused node'],
        }));
      if (prepended.length > 0) {
        retrieved = [...prepended, ...retrieved].slice(0, Math.max(options.topK, 6)).map((r, i) => ({
          ...r,
          rank: i + 1,
        }));
      }
    }

    // Attach graph, contributor ownership, and security context for blast-radius / owner / alert questions
    const [contributors, security] = await Promise.all([
      getCachedContributors(rec.summary.id),
      getCachedSecurity(rec.summary.id),
    ]);
    const graph = buildRepoGraph({
      summary: rec.summary,
      files: Object.values(rec.files),
      chunks: rec.chunks,
      contributors,
      security,
    });

    const graphNotes: string[] = [];
    if (focusScope?.filePath) {
      const node = graph.nodes.find((n) => n.kind === 'file' && n.path === focusScope.filePath);
      const inbound = graph.edges
        .filter((e) => e.kind === 'imports' && e.target === `file:${focusScope.filePath}`)
        .map((e) => e.source.replace(/^file:/, ''));
      const outbound = graph.edges
        .filter((e) => e.kind === 'imports' && e.source === `file:${focusScope.filePath}`)
        .map((e) => e.target.replace(/^file:/, ''));
      graphNotes.push(`Focused Node: ${focusScope.filePath}${focusScope.symbolName ? ` (${focusScope.symbolName})` : ''}`);
      if (node) {
        graphNotes.push(`Role: ${node.role} | Lines: ${node.lineCount} | Bus factor 1: ${node.busFactorOne ? 'YES' : 'NO'}`);
      }
      if (inbound.length > 0) graphNotes.push(`Imported by (upstream callers): ${inbound.join(', ')}`);
      if (outbound.length > 0) graphNotes.push(`Imports (downstream deps): ${outbound.join(', ')}`);
    }

    const qLower = cleanQuestion.toLowerCase();
    if (/who|own|maintain|author|contrib|bus.?factor|team/.test(qLower) && contributors?.perFile.length) {
      graphNotes.push(
        `Top Repository Contributors: ${contributors.contributors
          .slice(0, 5)
          .map((c) => `${c.author} (${c.totalCommits} commits, ${c.busFactorFiles.length} solo-owned files)`)
          .join('; ')}`
      );
      const matchingOwnership = contributors.perFile
        .filter((o) => !focusScope?.filePath || o.filePath === focusScope.filePath)
        .slice(0, 6);
      for (const o of matchingOwnership) {
        graphNotes.push(
          `File Owner [${o.filePath}]: ${o.contributors.map((c) => `${c.author} (${c.commits})`).join(', ')}${o.busFactorOne ? ' [BUS FACTOR 1]' : ''}`
        );
      }
    }

    if (/secur|vuln|cve|osv|conflict|version|secret|upgrade|patch|break|risk|package/.test(qLower) && security) {
      for (const vc of security.versionConflicts) {
        graphNotes.push(`Version Conflict [${vc.ecosystem}] ${vc.package}: ${vc.summary} (${vc.sources.map((s) => `${s.manifest}: ${s.spec}`).join('; ')})`);
      }
      for (const vf of security.vulnerabilities.slice(0, 6)) {
        graphNotes.push(`OSV Advisory [${vf.ecosystem}] ${vf.package}@${vf.version} in ${vf.manifestPath}: ${vf.vulnIds.join(', ')}`);
      }
      for (const cf of security.codeFindings.slice(0, 6)) {
        graphNotes.push(`Static Security Finding [${cf.severity}] ${cf.filePath}:${cf.line} — ${cf.title} (${cf.ruleId})`);
      }
    }

    const history = rec.messages.map((m) => ({ role: m.role, content: m.content }));
    const synthesis = await synthesizeGroundedAnswer({
      repoName: rec.summary.name,
      question: cleanQuestion,
      retrieved,
      history,
      graphContext: graphNotes.length > 0 ? graphNotes.join('\n') : undefined,
    });

    const now = new Date().toISOString();
    const userMsg: QAMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: cleanQuestion,
      createdAt: now,
      focusScope,
    };
    const assistantMsg: QAMessage = {
      id: `msg_${Date.now()}_a`,
      role: 'assistant',
      content: synthesis.answer,
      createdAt: new Date().toISOString(),
      citations: synthesis.citations,
      retrieved,
      retrievalMode,
      notFound: synthesis.notFound,
      latencyMs: Date.now() - startedAt,
      queryOptions: options,
      focusScope,
      diagnostics: {
        ...diagnostics,
        expandedQueries:
          effectiveQuery !== cleanQuestion
            ? [effectiveQuery, ...diagnostics.expandedQueries]
            : diagnostics.expandedQueries,
      },
    };

    repoStore.appendMessages(rec.summary.id, [userMsg, assistantMsg]);
    res.json({ userMessage: userMsg, assistantMessage: assistantMsg });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to generate grounded answer.';
    res.status(502).json({ error: message });
  }
});

async function start() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LineRef server running on http://localhost:${PORT}`);
  });
}

void start();
