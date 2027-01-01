export type SymbolKind =
  | 'function'
  | 'method'
  | 'class'
  | 'interface'
  | 'type'
  | 'config'
  | 'doc_section'
  | 'endpoint'
  | 'module';

export interface RepoFile {
  path: string;
  language: string;
  content: string;
  contentHash: string;
  sizeBytes: number;
  lineCount: number;
  updatedAt: string;
}

export interface CodeChunk {
  id: string;
  repoId: string;
  filePath: string;
  language: string;
  symbolName: string;
  symbolKind: SymbolKind;
  startLine: number;
  endLine: number;
  content: string;
  headerContext: string;
  imports: string[];
  identifiers: string[];
  contentHash: string;
  tokenEstimate: number;
  hasEmbedding: boolean;
}

export interface ReindexDiffSummary {
  timestamp: string;
  added: string[];
  modified: string[];
  removed: string[];
  unchangedCount: number;
  chunksRebuilt: number;
  embeddingsComputed: number;
  embeddingError?: string;
}

export interface RepoSummary {
  id: string;
  name: string;
  sourceType: 'sample' | 'github' | 'upload';
  sourceUrl?: string;
  branch?: string;
  description?: string;
  fileCount: number;
  chunkCount: number;
  embeddedCount: number;
  totalLines: number;
  languages: Record<string, number>;
  createdAt: string;
  updatedAt: string;
  lastDiff?: ReindexDiffSummary;
  skippedFiles?: number;
  suggestedQueries: string[];
}

export interface RetrievedChunk {
  chunk: CodeChunk;
  bm25Score: number;
  vectorScore: number;
  symbolBoost: number;
  rrfScore: number;
  rank: number;
  source: 'hybrid' | 'lexical' | 'vector' | 'expanded';
  expandedFrom?: string;
  matchTerms: string[];
}

export interface Citation {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  symbolName?: string;
  verified: boolean;
  chunkId?: string;
}

export interface QueryFocusScope {
  filePath?: string;
  symbolName?: string;
  nodeLabel?: string;
}

export interface QAMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  citations?: Citation[];
  retrieved?: RetrievedChunk[];
  retrievalMode?: 'hybrid' | 'lexical';
  notFound?: boolean;
  latencyMs?: number;
  queryOptions?: QueryOptions;
  focusScope?: QueryFocusScope;
  diagnostics?: RetrievalDiagnostics;
}

export interface QueryOptions {
  topK: number;
  vectorWeight: number; // 0 to 1 (lexical weight = 1 - vectorWeight)
  expandGraph: boolean;
  diversify?: boolean; // MMR-style diversification to reduce redundant chunks
  multiQuery?: boolean; // lightweight query decomposition/expansion
}

export interface RetrievalDiagnostics {
  queryTerms: string[];
  expandedQueries: string[];
  resultCount: number;
  fileCoverage: number;
  symbolCoverage: number;
  avgRrf: number;
  topScore: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface PipelineComparisonResult {
  query: string;
  lexicalOnly: RetrievedChunk[];
  vectorOnly: RetrievedChunk[];
  hybrid: RetrievedChunk[];
  hasVectors: boolean;
  latencyMs: number;
  diagnostics?: RetrievalDiagnostics;
}

export interface HybridSearchResult {
  query: string;
  results: RetrievedChunk[];
  diagnostics: RetrievalDiagnostics;
  latencyMs: number;
  filters: { symbolKind?: string; file?: string };
}

export interface InsightPrompt {
  question: string;
  signal: string;
  category: 'architecture' | 'ownership' | 'security' | 'symbol';
  focusScope?: QueryFocusScope;
}

export interface RepoInsights {
  repoId: string;
  generatedAt: string;
  entryPoints: string[];
  busFactorFiles: string[];
  securityFindings: number;
  prompts: InsightPrompt[];
}

export interface FilterConfig {
  deniedDirs: string[];
  allowedExtensions: string[];
  deniedPatterns: string[];
  maxFileSizeBytes: number;
}

// ---------- Structural Graph & Tree ----------

export type GraphNodeKind =
  | 'repo'
  | 'folder'
  | 'file'
  | 'symbol'
  | 'package';

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'contains' | 'imports' | 'calls' | 'depends_on' | 'docs_ref';
  label?: string;
}

export interface GraphNode {
  id: string;
  label: string;
  kind: GraphNodeKind;
  path?: string;
  parentId?: string;
  role: 'entry_point' | 'service' | 'config' | 'docs' | 'manifest' | 'symbol' | 'dependency' | 'module';
  language?: string;
  symbolKind?: SymbolKind;
  startLine?: number;
  endLine?: number;
  lineCount: number;
  chunkCount: number;
  busFactorOne: boolean;
  topContributor?: string;
  contributorCount: number;
  securityCount: number;
  maxSeverity?: 'critical' | 'high' | 'medium' | 'low';
  ecosystem?: 'npm' | 'PyPI' | 'Go';
  versionSpec?: string;
  inCount: number;
  outCount: number;
}

export interface RepoGraphResponse {
  repoId: string;
  repoName: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  entryPoints: string[];
  stats: {
    folderCount: number;
    fileCount: number;
    symbolCount: number;
    packageCount: number;
    importEdgeCount: number;
    securityFlaggedFiles: number;
    busFactorOneFiles: number;
  };
}

// ---------- Contributors & Ownership ----------

export interface FileContributorEntry {
  author: string;
  login?: string;
  avatarUrl?: string;
  commits: number;
  added: number;
  removed: number;
}

export interface FileOwnership {
  filePath: string;
  totalCommits: number;
  linesAdded: number;
  linesRemoved: number;
  lastModified: string;
  busFactorOne: boolean;
  overlapRisk: boolean;
  contributors: FileContributorEntry[];
}

export interface RepoContributorSummary {
  author: string;
  login?: string;
  avatarUrl?: string;
  profileUrl?: string;
  totalCommits: number;
  filesTouched: number;
  primaryFiles: string[];
  busFactorFiles: string[];
}

export interface ContributorsResponse {
  repoId: string;
  source: 'github_api' | 'sample_history' | 'unavailable';
  note?: string;
  updatedAt: string;
  contributors: RepoContributorSummary[];
  perFile: FileOwnership[];
  busFactorOneCount: number;
  overlapRiskCount: number;
}

// ---------- Security & Dependency Conflicts ----------

export interface DependencyEntry {
  ecosystem: 'npm' | 'PyPI' | 'Go';
  name: string;
  rawSpec: string;
  pinnedVersion: string | null;
  section: string;
  manifestPath: string;
  unpinned: boolean;
}

export interface VersionConflict {
  id: string;
  ecosystem: 'npm' | 'PyPI' | 'Go';
  package: string;
  type: 'conflicting_pinned_versions' | 'incompatible_version_specifiers' | 'license_policy_mismatch';
  severity: 'high' | 'medium';
  versions: string[];
  sources: Array<{ manifest: string; spec: string }>;
  summary: string;
}

export interface VulnerabilityFinding {
  id: string;
  ecosystem: 'npm' | 'PyPI' | 'Go';
  package: string;
  version: string;
  manifestPath: string;
  vulnIds: string[];
  severity: 'critical' | 'high' | 'medium';
  source: 'osv_api' | 'manifest_audit';
  summary: string;
}

export interface CodeSecurityFinding {
  id: string;
  category: 'secret' | 'sast' | 'auth' | 'dependency_policy';
  severity: 'critical' | 'high' | 'medium' | 'low';
  ruleId: string;
  title: string;
  description: string;
  filePath: string;
  line: number;
  snippet: string;
}

export interface SecurityReport {
  repoId: string;
  scannedAt: string;
  osvStatus: 'checked' | 'skipped_no_pins' | 'unreachable';
  osvError?: string;
  dependencies: DependencyEntry[];
  versionConflicts: VersionConflict[];
  vulnerabilities: VulnerabilityFinding[];
  codeFindings: CodeSecurityFinding[];
  summary: {
    totalDependencies: number;
    pinnedDependencies: number;
    unpinnedDependencies: number;
    versionConflictCount: number;
    vulnerabilityCount: number;
    codeFindingCount: number;
    criticalCount: number;
    highCount: number;
    mediumCount: number;
  };
}
