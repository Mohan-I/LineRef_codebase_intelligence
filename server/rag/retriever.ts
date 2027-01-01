import type {
  CodeChunk,
  PipelineComparisonResult,
  QueryOptions,
  RetrievalDiagnostics,
  RetrievedChunk,
} from '../../src/types.ts';

const QUERY_STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'how', 'does', 'do', 'did', 'what', 'which', 'where', 'when', 'why', 'who',
  'we', 'our', 'you', 'your', 'in', 'on', 'at', 'to', 'for', 'of', 'by',
  'with', 'about', 'from', 'as', 'into', 'this', 'that', 'these', 'those',
  'and', 'or', 'not', 'can', 'will', 'should', 'would', 'it', 'its', 'use',
  'please', 'show', 'tell', 'explain', 'find', 'give', 'me', 'code', 'repo', 'repository',
]);

/**
 * Splits camelCase, PascalCase, snake_case, and kebab-case while also
 * keeping the original full identifier for exact-symbol precision.
 */
export function tokenizeCode(text: string): string[] {
  const rawTokens = text.match(/[A-Za-z_][A-Za-z0-9_./-]*/g) ?? [];
  const out: string[] = [];

  for (const raw of rawTokens) {
    const cleaned = raw.replace(/^[./-]+|[./-]+$/g, '');
    if (!cleaned || cleaned.length < 2) continue;
    const lower = cleaned.toLowerCase();
    out.push(lower);

    // Split camelCase / PascalCase / snake_case / path segments
    const split = cleaned
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/[_\-./]+/)
      .map((s) => s.toLowerCase())
      .filter((s) => s.length >= 2);

    if (split.length > 1) {
      for (const part of split) {
        out.push(part);
      }
    }
  }
  return out;
}

export function extractQueryTerms(query: string): {
  tokens: string[];
  exactIdentifiers: string[];
} {
  const all = tokenizeCode(query);
  const tokens = Array.from(new Set(all.filter((t) => !QUERY_STOP_WORDS.has(t))));

  // Identify likely exact code identifiers (camelCase, UPPER_SNAKE, snake_case, fn(), path/like)
  const exactSet = new Set<string>();
  const rawMatches = query.match(/`([^`]+)`|\b[A-Za-z_][A-Za-z0-9_]*\(\)|\b[A-Z][A-Z0-9_]{2,}\b|\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[a-z]+_[a-z0-9_]+\b/g) ?? [];
  for (const m of rawMatches) {
    const norm = m.replace(/[`()]/g, '').trim().toLowerCase();
    if (norm.length >= 2) exactSet.add(norm);
  }
  return { tokens, exactIdentifiers: Array.from(exactSet) };
}

type QueryIntent = 'setup' | 'ownership' | 'security' | 'architecture' | 'debug' | 'general';

function detectQueryIntent(query: string): QueryIntent {
  const q = query.toLowerCase();
  if (/\b(setup|install|run|configure|config|env|environment|deploy|build|start)\b/.test(q)) return 'setup';
  if (/\b(who|owner|maintain|contributor|author|bus.?factor|team|ownership)\b/.test(q)) return 'ownership';
  if (/\b(secur|vuln|cve|secret|auth|token|xss|inject|sql|owasp|conflict|version)\b/.test(q)) return 'security';
  if (/\b(architecture|flow|how does|work|design|structure|pipeline|depend|call|import)\b/.test(q)) return 'architecture';
  if (/\b(error|bug|fail|exception|trace|debug|fix|issue|crash)\b/.test(q)) return 'debug';
  return 'general';
}

function expandQueryVariants(query: string): string[] {
  const variants = new Set<string>();
  const trimmed = query.trim();
  if (trimmed) variants.add(trimmed);

  // Split on question clauses / punctuation to create sub-queries.
  const parts = trimmed
    .split(/[?;\n]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 12);
  for (const p of parts) variants.add(p);

  // Also split on " and " / " then " for compound questions.
  for (const p of parts.length > 0 ? parts : [trimmed]) {
    const subParts = p
      .split(/\b(?:and then|and also|and|then)\b/i)
      .map((s) => s.trim())
      .filter((s) => s.split(/\s+/).length >= 3 && s.length >= 10);
    for (const sp of subParts) variants.add(sp);
  }

  // Add an identifier-focused variant when code symbols are present.
  const { exactIdentifiers } = extractQueryTerms(trimmed);
  if (exactIdentifiers.length > 0) {
    variants.add(exactIdentifiers.join(' '));
  }

  return Array.from(variants).slice(0, 4);
}

function intentBoost(chunk: CodeChunk, intent: QueryIntent): number {
  const path = chunk.filePath.toLowerCase();
  const sym = chunk.symbolName.toLowerCase();
  const kind = chunk.symbolKind;
  let boost = 0;

  if (intent === 'setup') {
    if (kind === 'config') boost += 1.4;
    if (kind === 'doc_section') boost += 0.9;
    if (/readme|setup|install|docker|compose|env|config/.test(path)) boost += 1.2;
  } else if (intent === 'security') {
    if (/auth|token|secret|security|permission|session|crypto/.test(path + ' ' + sym)) boost += 1.4;
    if (kind === 'config') boost += 0.4;
    if (/middleware|validate|sanitize/.test(sym)) boost += 0.8;
  } else if (intent === 'architecture') {
    if (/index|main|app|server|router|route|pipeline|graph|store/.test(path)) boost += 0.6;
    if (kind === 'function' || kind === 'class' || kind === 'method') boost += 0.25;
  } else if (intent === 'debug') {
    if (/error|handler|catch|retry|log|exception/.test(sym + ' ' + path)) boost += 1.1;
    if (kind === 'function' || kind === 'method') boost += 0.2;
  } else if (intent === 'ownership') {
    if (/readme|contributing|owners|codeowners/.test(path)) boost += 0.8;
  }

  // Small boost for entry-point-like files when query is general
  if (intent === 'general' && /(readme|main|index|app|server)\b/.test(path)) boost += 0.2;
  return boost;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

interface BM25Scored {
  chunk: CodeChunk;
  score: number;
  symbolBoost: number;
  matchTerms: string[];
}

function computeBM25(
  query: string,
  chunks: CodeChunk[]
): BM25Scored[] {
  const { tokens: queryTokens, exactIdentifiers } = extractQueryTerms(query);
  if (chunks.length === 0 || queryTokens.length === 0) {
    return chunks.map((chunk) => ({ chunk, score: 0, symbolBoost: 0, matchTerms: [] }));
  }

  const k1 = 1.5;
  const b = 0.75;

  const docs = chunks.map((chunk) => {
    const combined = `${chunk.filePath} ${chunk.symbolName} ${chunk.symbolName} ${chunk.headerContext} ${chunk.content}`;
    const docTokens = tokenizeCode(combined);
    const tf = new Map<string, number>();
    for (const t of docTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }
    return {
      chunk,
      tf,
      len: docTokens.length || 1,
      lowerSymbol: chunk.symbolName.toLowerCase(),
      lowerPath: chunk.filePath.toLowerCase(),
      lowerContent: chunk.content.toLowerCase(),
    };
  });

  const avgdl = docs.reduce((sum, d) => sum + d.len, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  for (const qt of queryTokens) {
    let count = 0;
    for (const d of docs) {
      if (d.tf.has(qt)) count += 1;
    }
    df.set(qt, count);
  }

  return docs.map((d) => {
    let score = 0;
    const matchTerms: string[] = [];

    for (const qt of queryTokens) {
      const freq = d.tf.get(qt) ?? 0;
      if (freq === 0) continue;
      matchTerms.push(qt);
      const docFreq = df.get(qt) ?? 0;
      const idf = Math.log(1 + (docs.length - docFreq + 0.5) / (docFreq + 0.5));
      const denom = freq + k1 * (1 - b + b * (d.len / avgdl));
      score += idf * ((freq * (k1 + 1)) / denom);
    }

    // Exact symbol / identifier boost
    let symbolBoost = 0;
    for (const exact of exactIdentifiers) {
      const shortSymbol = d.lowerSymbol.split('.').pop() ?? d.lowerSymbol;
      if (shortSymbol === exact || d.lowerSymbol === exact) {
        symbolBoost += 6.0;
        if (!matchTerms.includes(exact)) matchTerms.push(exact);
      } else if (d.lowerSymbol.includes(exact)) {
        symbolBoost += 3.5;
        if (!matchTerms.includes(exact)) matchTerms.push(exact);
      } else if (d.lowerContent.includes(exact)) {
        symbolBoost += 2.2;
        if (!matchTerms.includes(exact)) matchTerms.push(exact);
      } else if (d.lowerPath.includes(exact)) {
        symbolBoost += 1.5;
      }
    }

    // Also reward exact substring match of any non-stopword query token in symbol name
    for (const qt of queryTokens) {
      if (qt.length >= 4 && d.lowerSymbol.includes(qt)) {
        symbolBoost += 0.9;
      }
    }

    return { chunk: d.chunk, score, symbolBoost, matchTerms: Array.from(new Set(matchTerms)) };
  });
}

function resolveImportPath(fromFile: string, importSpec: string, allFiles: Set<string>): string | null {
  if (!importSpec.startsWith('.')) return null;
  const dirParts = fromFile.split('/').slice(0, -1);
  const relParts = importSpec.split('/');
  const combined = [...dirParts];
  for (const seg of relParts) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') combined.pop();
    else combined.push(seg);
  }
  const base = combined.join('/');
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}/index.ts`,
    `${base}/index.js`,
  ];
  for (const c of candidates) {
    if (allFiles.has(c)) return c;
  }
  return null;
}

/**
 * Expands seed chunks by following relative imports and referenced symbols across files.
 */
function expandWithGraph(
  seeds: RetrievedChunk[],
  allChunks: CodeChunk[],
  maxExpanded = 2
): RetrievedChunk[] {
  const existingIds = new Set(seeds.map((s) => s.chunk.id));
  const allFiles = new Set(allChunks.map((c) => c.filePath));
  const byFile = new Map<string, CodeChunk[]>();
  const bySymbol = new Map<string, CodeChunk[]>();

  for (const c of allChunks) {
    const fList = byFile.get(c.filePath) ?? [];
    fList.push(c);
    byFile.set(c.filePath, fList);

    if (c.symbolKind === 'doc_section' || c.symbolKind === 'config') continue;
    const shortSym = (c.symbolName.split('.').pop() ?? c.symbolName).toLowerCase();
    if (shortSym.length >= 4) {
      const sList = bySymbol.get(shortSym) ?? [];
      sList.push(c);
      bySymbol.set(shortSym, sList);
    }
  }

  const expanded: RetrievedChunk[] = [];
  const candidateScores = new Map<string, { chunk: CodeChunk; score: number; from: string }>();

  for (const seed of seeds.slice(0, 4)) {
    const sChunk = seed.chunk;
    // 1. Follow imports declared in the seed file and match symbols used in seed body
    for (const imp of sChunk.imports) {
      const targetFile = resolveImportPath(sChunk.filePath, imp, allFiles);
      if (!targetFile || targetFile === sChunk.filePath) continue;
      const targetChunks = byFile.get(targetFile) ?? [];
      for (const tc of targetChunks) {
        if (existingIds.has(tc.id)) continue;
        const shortSym = tc.symbolName.split('.').pop() ?? tc.symbolName;
        if (shortSym.length >= 3 && sChunk.content.includes(shortSym)) {
          const prev = candidateScores.get(tc.id);
          const bump = 2.0;
          if (!prev || prev.score < bump) {
            candidateScores.set(tc.id, {
              chunk: tc,
              score: (prev?.score ?? 0) + bump,
              from: `${sChunk.filePath}:${sChunk.startLine}-${sChunk.endLine}`,
            });
          }
        }
      }
    }

    // 2. Follow explicit doc references to file paths or symbols (e.g., docs/adr/*.md mentioning `refreshAccessToken`)
    for (const ident of sChunk.identifiers) {
      const lower = ident.toLowerCase();
      const targets = bySymbol.get(lower);
      if (!targets) continue;
      for (const tc of targets) {
        if (existingIds.has(tc.id) || tc.filePath === sChunk.filePath) continue;
        if (sChunk.symbolKind === 'doc_section' || tc.symbolKind === 'doc_section') {
          const prev = candidateScores.get(tc.id);
          candidateScores.set(tc.id, {
            chunk: tc,
            score: (prev?.score ?? 0) + 1.2,
            from: `${sChunk.filePath}:${sChunk.startLine}-${sChunk.endLine}`,
          });
        }
      }
    }
  }

  const ranked = Array.from(candidateScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, maxExpanded);

  ranked.forEach((item, idx) => {
    expanded.push({
      chunk: item.chunk,
      bm25Score: 0,
      vectorScore: 0,
      symbolBoost: 0,
      rrfScore: 0.005 / (idx + 1),
      rank: seeds.length + idx + 1,
      source: 'expanded',
      expandedFrom: item.from,
      matchTerms: [],
    });
  });

  return expanded;
}

function tokenOverlapSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Maximal Marginal Relevance: balances relevance with diversity so the top-K
 * context sent to synthesis does not consist of near-duplicate chunks.
 * Token sets are precomputed once to keep candidate scoring fast on large repos.
 */
function diversifyResults(ranked: RetrievedChunk[], lambda = 0.75): RetrievedChunk[] {
  if (ranked.length <= 2) return ranked;
  const tokensById = new Map<string, Set<string>>();
  for (const r of ranked) {
    tokensById.set(
      r.chunk.id,
      new Set(tokenizeCode(`${r.chunk.filePath} ${r.chunk.symbolName} ${r.chunk.content.slice(0, 800)}`))
    );
  }
  const maxScore = ranked[0]?.rrfScore || 1;
  const selected: RetrievedChunk[] = [ranked[0]];
  const remaining = ranked.slice(1);

  while (selected.length < ranked.length && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      const relevance = cand.rrfScore / maxScore;
      const candTokens = tokensById.get(cand.chunk.id)!;
      let maxSim = 0;
      for (const chosen of selected) {
        maxSim = Math.max(
          maxSim,
          tokenOverlapSimilarity(candTokens, tokensById.get(chosen.chunk.id)!)
        );
      }
      // Penalize multiple chunks from the same file even further
      const sameFilePenalty = selected.some((s) => s.chunk.filePath === cand.chunk.filePath) ? 0.12 : 0;
      const mmr = lambda * relevance - (1 - lambda) * maxSim - sameFilePenalty;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]);
  }
  return selected;
}

export function buildRetrievalDiagnostics(
  query: string,
  results: RetrievedChunk[],
  expandedQueries: string[] = [],
  hasVectors = false
): RetrievalDiagnostics {
  const { tokens, exactIdentifiers } = extractQueryTerms(query);
  const matchTerms = new Set<string>();
  for (const r of results) {
    for (const t of r.matchTerms) matchTerms.add(t.toLowerCase());
  }
  const queryTerms = Array.from(new Set([...tokens, ...exactIdentifiers])).slice(0, 12);
  const matchedQueryTerms = queryTerms.filter((t) => matchTerms.has(t)).length;
  const termCoverage = queryTerms.length > 0 ? matchedQueryTerms / queryTerms.length : 0;
  const distinctFiles = new Set(results.map((r) => r.chunk.filePath)).size;
  const distinctSymbols = new Set(results.map((r) => r.chunk.symbolName)).size;
  const avgRrf = results.length > 0
    ? results.reduce((sum, r) => sum + r.rrfScore, 0) / results.length
    : 0;
  const topScore = results[0]?.rrfScore ?? 0;

  let confidence: RetrievalDiagnostics['confidence'] = 'low';
  if (results.length >= 3 && (topScore >= 0.018 || (hasVectors && topScore >= 0.011)) && termCoverage >= 0.45) {
    confidence = 'high';
  } else if (results.length >= 2 && (topScore >= 0.011 || termCoverage >= 0.3)) {
    confidence = 'medium';
  }

  return {
    queryTerms,
    expandedQueries: expandedQueries.slice(1),
    resultCount: results.length,
    fileCoverage: distinctFiles,
    symbolCoverage: distinctSymbols,
    avgRrf: Number(avgRrf.toFixed(5)),
    topScore: Number(topScore.toFixed(5)),
    confidence,
  };
}

export function retrieveChunks(params: {
  query: string;
  chunks: CodeChunk[];
  embeddings: Record<string, number[]>;
  queryVector: number[] | null;
  options: QueryOptions;
}): { results: RetrievedChunk[]; mode: 'hybrid' | 'lexical'; diagnostics: RetrievalDiagnostics } {
  const { query, chunks, embeddings, queryVector, options } = params;
  const topK = Math.max(1, Math.min(16, options.topK || 6));
  const hasVectors = Boolean(
    queryVector && queryVector.length > 0 && Object.keys(embeddings).length > 0
  );
  const effectiveVectorWeight = hasVectors ? Math.max(0, Math.min(1, options.vectorWeight)) : 0;
  const effectiveLexicalWeight = hasVectors ? 1 - effectiveVectorWeight : 1;
  const intent = detectQueryIntent(query);
  const expandedQueries = options.multiQuery ? expandQueryVariants(query) : [query];

  // Multi-query lexical fusion: primary query dominates, sub-queries contribute recall.
  const queryWeights = expandedQueries.map((_, idx) => (idx === 0 ? 1 : 0.35 / expandedQueries.length));
  const bm25RankAcc = new Map<string, number>();
  const bm25ScoreAcc = new Map<string, number>();
  const bm25DataMap = new Map<string, BM25Scored>();

  expandedQueries.forEach((qText, qIdx) => {
    const scored = computeBM25(qText, chunks);
    const boosted = scored.map((s) => ({
      ...s,
      score: s.score + intentBoost(s.chunk, intent),
    }));
    boosted.sort((a, b) => b.score + b.symbolBoost - (a.score + a.symbolBoost));
    boosted.forEach((item, idx) => {
      const rank = idx + 1;
      const rankKey = 1 / (40 + rank);
      bm25RankAcc.set(item.chunk.id, (bm25RankAcc.get(item.chunk.id) ?? 0) + rankKey * queryWeights[qIdx]);
      bm25ScoreAcc.set(item.chunk.id, Math.max(bm25ScoreAcc.get(item.chunk.id) ?? 0, item.score));
      const prev = bm25DataMap.get(item.chunk.id);
      if (!prev || item.score + item.symbolBoost > prev.score + prev.symbolBoost) {
        bm25DataMap.set(item.chunk.id, item);
      } else {
        // Union match terms across sub-queries
        const union = Array.from(new Set([...prev.matchTerms, ...item.matchTerms]));
        bm25DataMap.set(item.chunk.id, { ...prev, matchTerms: union });
      }
    });
  });

  const bm25Ranked = chunks
    .map((c) => ({ id: c.id, acc: bm25RankAcc.get(c.id) ?? 0 }))
    .sort((a, b) => b.acc - a.acc);
  const bm25RankMap = new Map<string, number>();
  bm25Ranked.forEach((item, idx) => bm25RankMap.set(item.id, idx + 1));

  const vectorScoreMap = new Map<string, number>();
  const vectorRankMap = new Map<string, number>();
  if (hasVectors && queryVector) {
    const scored = chunks.map((chunk) => {
      const vec = embeddings[chunk.id];
      const sim = vec && vec.length > 0 ? cosineSimilarity(queryVector, vec) : 0;
      return { id: chunk.id, sim };
    });
    scored.sort((a, b) => b.sim - a.sim);
    scored.forEach((s, idx) => {
      vectorScoreMap.set(s.id, s.sim);
      vectorRankMap.set(s.id, idx + 1);
    });
  }

  const RRF_K = 40;
  const merged: RetrievedChunk[] = chunks.map((chunk) => {
    const lex = bm25DataMap.get(chunk.id)!;
    const lexRank = bm25RankMap.get(chunk.id) ?? chunks.length;
    const vecRank = vectorRankMap.get(chunk.id) ?? chunks.length;
    const vecScore = vectorScoreMap.get(chunk.id) ?? 0;

    const lexTotal = lex.score + lex.symbolBoost;
    const lexContribution = lexTotal > 0 ? effectiveLexicalWeight * (1 / (RRF_K + lexRank)) : 0;
    const vecContribution =
      hasVectors && vecScore > 0 ? effectiveVectorWeight * (1 / (RRF_K + vecRank)) : 0;

    // Slight precision boost when an exact code identifier matches
    const exactBonus = lex.symbolBoost >= 3.5 ? 0.012 : lex.symbolBoost >= 2.0 ? 0.005 : 0;
    const rrfScore = lexContribution + vecContribution + exactBonus;

    let source: RetrievedChunk['source'] = 'lexical';
    if (hasVectors && effectiveVectorWeight > 0) {
      if (effectiveLexicalWeight === 0) source = 'vector';
      else source = 'hybrid';
    }

    return {
      chunk,
      bm25Score: Number(bm25ScoreAcc.get(chunk.id)?.toFixed(3) ?? lex.score.toFixed(3)),
      vectorScore: Number(vecScore.toFixed(3)),
      symbolBoost: Number(lex.symbolBoost.toFixed(2)),
      rrfScore: Number(rrfScore.toFixed(5)),
      rank: 0,
      source,
      matchTerms: lex.matchTerms,
    };
  });

  merged.sort((a, b) => b.rrfScore - a.rrfScore || b.vectorScore - a.vectorScore || b.bm25Score - a.bm25Score);

  const seedCount = options.expandGraph && topK >= 3 ? Math.max(2, topK - 2) : topK;
  const relevant = merged.filter((m) => m.bm25Score > 0 || m.symbolBoost > 0 || m.vectorScore > 0.2);
  const diversifyPool = relevant.slice(0, Math.max(seedCount * 4, 24));
  const seedPool = options.diversify !== false ? diversifyResults(diversifyPool, 0.72) : relevant;
  const seeds = seedPool.slice(0, seedCount).map((m, idx) => ({ ...m, rank: idx + 1 }));

  let results = seeds;
  if (options.expandGraph && seeds.length > 0) {
    const remainingSlots = Math.max(0, topK - seeds.length);
    if (remainingSlots > 0) {
      const expanded = expandWithGraph(seeds, chunks, remainingSlots);
      results = [...seeds, ...expanded];
    }
  }

  return {
    results,
    mode: hasVectors && effectiveVectorWeight > 0 ? 'hybrid' : 'lexical',
    diagnostics: buildRetrievalDiagnostics(query, results, expandedQueries, hasVectors),
  };
}

export function compareRetrievalPipelines(params: {
  query: string;
  chunks: CodeChunk[];
  embeddings: Record<string, number[]>;
  queryVector: number[] | null;
  topK: number;
  vectorWeight: number;
  expandGraph: boolean;
}): PipelineComparisonResult {
  const start = Date.now();
  const hasVectors = Boolean(
    params.queryVector && params.queryVector.length > 0 && Object.keys(params.embeddings).length > 0
  );

  const lexicalOnly = retrieveChunks({
    query: params.query,
    chunks: params.chunks,
    embeddings: {},
    queryVector: null,
    options: { topK: params.topK, vectorWeight: 0, expandGraph: false },
  }).results;

  const vectorOnly = hasVectors
    ? retrieveChunks({
        query: params.query,
        chunks: params.chunks,
        embeddings: params.embeddings,
        queryVector: params.queryVector,
        options: { topK: params.topK, vectorWeight: 1, expandGraph: false },
      }).results
    : [];

  const hybridRun = retrieveChunks({
    query: params.query,
    chunks: params.chunks,
    embeddings: params.embeddings,
    queryVector: params.queryVector,
    options: {
      topK: params.topK,
      vectorWeight: params.vectorWeight,
      expandGraph: params.expandGraph,
    },
  });

  return {
    query: params.query,
    lexicalOnly,
    vectorOnly,
    hybrid: hybridRun.results,
    hasVectors,
    latencyMs: Date.now() - start,
    diagnostics: hybridRun.diagnostics,
  };
}
