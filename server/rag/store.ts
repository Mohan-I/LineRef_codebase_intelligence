import fs from 'fs';
import path from 'path';
import type {
  CodeChunk,
  QAMessage,
  ReindexDiffSummary,
  RepoFile,
  RepoSummary,
} from '../../src/types.ts';
import { chunkFile } from './chunker.ts';
import { detectLanguage, sanitizeRepoPath, sha256, shouldIndexFile } from './filters.ts';
import { embedTexts, formatChunkForEmbedding } from './gemini.ts';
import { SAMPLE_REPO_FILES, SAMPLE_REPO_META, type RawRepoFile } from './sampleRepo.ts';

export interface StoredRepoRecord {
  summary: RepoSummary;
  files: Record<string, RepoFile>;
  chunks: CodeChunk[];
  embeddings: Record<string, number[]>;
  messages: QAMessage[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data', 'repos');

function ensureDataDir(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function repoFilePath(repoId: string): string {
  const safeId = repoId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) throw new Error('Invalid repository ID');
  const resolved = path.resolve(DATA_DIR, `${safeId}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid repository path');
  }
  return resolved;
}

export function slugifyRepoId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `repo-${Date.now()}`;
}

function buildStats(files: Record<string, RepoFile>, chunks: CodeChunk[], embeddings: Record<string, number[]>) {
  const languages: Record<string, number> = {};
  let totalLines = 0;
  for (const file of Object.values(files)) {
    languages[file.language] = (languages[file.language] ?? 0) + 1;
    totalLines += file.lineCount;
  }
  let embeddedCount = 0;
  for (const c of chunks) {
    if (embeddings[c.id] && embeddings[c.id].length > 0) {
      c.hasEmbedding = true;
      embeddedCount += 1;
    } else {
      c.hasEmbedding = false;
    }
  }
  return {
    fileCount: Object.keys(files).length,
    chunkCount: chunks.length,
    embeddedCount,
    totalLines,
    languages,
  };
}

function generateSuggestedQueries(name: string, files: Record<string, RepoFile>, chunks: CodeChunk[]): string[] {
  const filePaths = Object.keys(files);
  const topFn = chunks.find((c) => c.symbolKind === 'function' || c.symbolKind === 'method');
  const docFile = filePaths.find((p) => p.toLowerCase().includes('readme'));
  const configChunk = chunks.find((c) => c.symbolKind === 'config' || c.filePath.includes('config'));

  const queries: string[] = [];
  if (topFn) {
    queries.push(`How does ${topFn.symbolName}() work and what files does it interact with?`);
  }
  if (configChunk) {
    queries.push(`Which configuration options or environment variables are defined in ${configChunk.filePath}?`);
  }
  if (docFile) {
    queries.push(`Summarize the architecture and setup steps described in ${docFile}.`);
  }
  queries.push(`Does ${name} implement a Kubernetes Helm chart autoscaler?`);
  return queries.slice(0, 5);
}

class RepositoryStore {
  private cache = new Map<string, StoredRepoRecord>();

  constructor() {
    ensureDataDir();
    this.loadFromDisk();
    const existingSample = this.cache.get(SAMPLE_REPO_META.id);
    if (!existingSample || !existingSample.files['package.json'] || !existingSample.files['services/billing-worker/requirements.txt']) {
      this.seedSampleRepo();
    }
  }

  private loadFromDisk(): void {
    try {
      const entries = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json'));
      for (const entry of entries) {
        const full = path.resolve(DATA_DIR, entry);
        if (!full.startsWith(DATA_DIR + path.sep)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as StoredRepoRecord;
          if (parsed?.summary?.id && parsed?.files && Array.isArray(parsed?.chunks)) {
            this.cache.set(parsed.summary.id, parsed);
          }
        } catch {
          // Ignore malformed persisted record
        }
      }
    } catch {
      // Directory may be empty on first boot
    }
  }

  private persist(record: StoredRepoRecord): void {
    ensureDataDir();
    const target = repoFilePath(record.summary.id);
    fs.writeFileSync(target, JSON.stringify(record), 'utf8');
  }

  private seedSampleRepo(): void {
    const now = new Date().toISOString();
    const files: Record<string, RepoFile> = {};
    const chunks: CodeChunk[] = [];

    for (const raw of SAMPLE_REPO_FILES) {
      const cleanPath = sanitizeRepoPath(raw.path);
      if (!cleanPath) continue;
      const lineCount = raw.content.split('\n').length;
      files[cleanPath] = {
        path: cleanPath,
        language: detectLanguage(cleanPath),
        content: raw.content,
        contentHash: sha256(raw.content),
        sizeBytes: Buffer.byteLength(raw.content, 'utf8'),
        lineCount,
        updatedAt: now,
      };
      chunks.push(...chunkFile(SAMPLE_REPO_META.id, cleanPath, raw.content));
    }

    const embeddings: Record<string, number[]> = {};
    const stats = buildStats(files, chunks, embeddings);
    const diff: ReindexDiffSummary = {
      timestamp: now,
      added: Object.keys(files),
      modified: [],
      removed: [],
      unchangedCount: 0,
      chunksRebuilt: chunks.length,
      embeddingsComputed: 0,
    };

    const record: StoredRepoRecord = {
      summary: {
        ...SAMPLE_REPO_META,
        ...stats,
        createdAt: now,
        updatedAt: now,
        lastDiff: diff,
        skippedFiles: 0,
      },
      files,
      chunks,
      embeddings,
      messages: [],
    };
    this.cache.set(record.summary.id, record);
    this.persist(record);
  }

  listSummaries(): RepoSummary[] {
    return Array.from(this.cache.values())
      .map((r) => r.summary)
      .sort((a, b) => {
        if (a.id === SAMPLE_REPO_META.id) return -1;
        if (b.id === SAMPLE_REPO_META.id) return 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }

  get(repoId: string): StoredRepoRecord | undefined {
    return this.cache.get(repoId);
  }

  delete(repoId: string): boolean {
    if (!this.cache.has(repoId)) return false;
    this.cache.delete(repoId);
    try {
      const target = repoFilePath(repoId);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // Ignore cleanup error
    }
    return true;
  }

  appendMessages(repoId: string, newMessages: QAMessage[]): void {
    const rec = this.cache.get(repoId);
    if (!rec) return;
    rec.messages.push(...newMessages);
    if (rec.messages.length > 60) {
      rec.messages = rec.messages.slice(-60);
    }
    this.persist(rec);
  }

  clearMessages(repoId: string): void {
    const rec = this.cache.get(repoId);
    if (!rec) return;
    rec.messages = [];
    this.persist(rec);
  }

  async createOrReplaceRepo(params: {
    name: string;
    sourceType: 'github' | 'upload';
    sourceUrl?: string;
    branch?: string;
    description?: string;
    rawFiles: RawRepoFile[];
    skippedFiles?: number;
    computeEmbeddings?: boolean;
  }): Promise<StoredRepoRecord> {
    const baseId = slugifyRepoId(params.name);
    let id = baseId;
    if (this.cache.has(id) && this.cache.get(id)?.summary.sourceType !== 'sample') {
      // Reuse existing id for incremental sync of same repo name
      return this.incrementalReindex({
        repoId: id,
        incomingFiles: params.rawFiles,
        removeMissing: true,
        computeEmbeddings: params.computeEmbeddings ?? true,
        skippedFiles: params.skippedFiles,
      });
    }
    if (this.cache.has(id)) {
      id = `${baseId}-${Date.now().toString(36).slice(-4)}`;
    }

    const now = new Date().toISOString();
    const files: Record<string, RepoFile> = {};
    const chunks: CodeChunk[] = [];
    let skipped = params.skippedFiles ?? 0;

    for (const raw of params.rawFiles) {
      const cleanPath = sanitizeRepoPath(raw.path);
      if (!cleanPath) {
        skipped += 1;
        continue;
      }
      const sizeBytes = Buffer.byteLength(raw.content, 'utf8');
      if (!shouldIndexFile(cleanPath, sizeBytes).allow) {
        skipped += 1;
        continue;
      }
      if (raw.content.includes('\0')) {
        skipped += 1;
        continue;
      }
      files[cleanPath] = {
        path: cleanPath,
        language: detectLanguage(cleanPath),
        content: raw.content,
        contentHash: sha256(raw.content),
        sizeBytes,
        lineCount: raw.content.split('\n').length,
        updatedAt: now,
      };
      chunks.push(...chunkFile(id, cleanPath, raw.content));
    }

    if (Object.keys(files).length === 0) {
      throw new Error('No supported code or documentation files remained after filtering.');
    }

    const embeddings: Record<string, number[]> = {};
    let embeddingsComputed = 0;
    let embeddingError: string | undefined;

    if (params.computeEmbeddings !== false && chunks.length > 0) {
      const targets = chunks.slice(0, 128);
      const res = await embedTexts(targets.map(formatChunkForEmbedding));
      if (res.error) {
        embeddingError = res.error;
      } else {
        targets.forEach((c, idx) => {
          if (res.vectors[idx]?.length) {
            embeddings[c.id] = res.vectors[idx];
            embeddingsComputed += 1;
          }
        });
      }
    }

    const stats = buildStats(files, chunks, embeddings);
    const diff: ReindexDiffSummary = {
      timestamp: now,
      added: Object.keys(files),
      modified: [],
      removed: [],
      unchangedCount: 0,
      chunksRebuilt: chunks.length,
      embeddingsComputed,
      ...(embeddingError ? { embeddingError } : {}),
    };

    const record: StoredRepoRecord = {
      summary: {
        id,
        name: params.name,
        sourceType: params.sourceType,
        sourceUrl: params.sourceUrl,
        branch: params.branch,
        description: params.description,
        ...stats,
        createdAt: now,
        updatedAt: now,
        lastDiff: diff,
        skippedFiles: skipped,
        suggestedQueries: generateSuggestedQueries(params.name, files, chunks),
      },
      files,
      chunks,
      embeddings,
      messages: [],
    };
    this.cache.set(id, record);
    this.persist(record);
    return record;
  }

  /**
   * Incremental SHA-256 content-hash re-indexing.
   * Only changed/added files are re-chunked and re-embedded; deleted files are pruned.
   */
  async incrementalReindex(params: {
    repoId: string;
    incomingFiles: RawRepoFile[];
    removeMissing: boolean;
    computeEmbeddings: boolean;
    skippedFiles?: number;
  }): Promise<StoredRepoRecord> {
    const rec = this.cache.get(params.repoId);
    if (!rec) {
      throw new Error(`Repository "${params.repoId}" not found.`);
    }

    const now = new Date().toISOString();
    const added: string[] = [];
    const modified: string[] = [];
    const removed: string[] = [];
    let unchangedCount = 0;

    const incomingMap = new Map<string, string>();
    for (const raw of params.incomingFiles) {
      const cleanPath = sanitizeRepoPath(raw.path);
      if (!cleanPath) continue;
      const sizeBytes = Buffer.byteLength(raw.content, 'utf8');
      if (!shouldIndexFile(cleanPath, sizeBytes).allow) continue;
      if (raw.content.includes('\0')) continue;
      incomingMap.set(cleanPath, raw.content);
    }

    const changedPaths = new Set<string>();
    for (const [filePath, content] of incomingMap.entries()) {
      const hash = sha256(content);
      const existing = rec.files[filePath];
      if (!existing) {
        added.push(filePath);
        changedPaths.add(filePath);
        rec.files[filePath] = {
          path: filePath,
          language: detectLanguage(filePath),
          content,
          contentHash: hash,
          sizeBytes: Buffer.byteLength(content, 'utf8'),
          lineCount: content.split('\n').length,
          updatedAt: now,
        };
      } else if (existing.contentHash !== hash) {
        modified.push(filePath);
        changedPaths.add(filePath);
        rec.files[filePath] = {
          ...existing,
          content,
          contentHash: hash,
          sizeBytes: Buffer.byteLength(content, 'utf8'),
          lineCount: content.split('\n').length,
          updatedAt: now,
        };
      } else {
        unchangedCount += 1;
      }
    }

    if (params.removeMissing) {
      for (const existingPath of Object.keys(rec.files)) {
        if (!incomingMap.has(existingPath)) {
          removed.push(existingPath);
          changedPaths.add(existingPath);
          delete rec.files[existingPath];
        }
      }
    }

    // Keep chunks and embeddings for unchanged files untouched
    const retainedChunks = rec.chunks.filter((c) => !changedPaths.has(c.filePath));
    const removedIds = new Set(
      rec.chunks.filter((c) => changedPaths.has(c.filePath)).map((c) => c.id)
    );
    for (const id of removedIds) {
      delete rec.embeddings[id];
    }

    const rebuiltChunks: CodeChunk[] = [];
    for (const p of changedPaths) {
      const file = rec.files[p];
      if (file) {
        rebuiltChunks.push(...chunkFile(params.repoId, file.path, file.content));
      }
    }

    rec.chunks = [...retainedChunks, ...rebuiltChunks].sort(
      (a, b) => a.filePath.localeCompare(b.filePath) || a.startLine - b.startLine
    );

    let embeddingsComputed = 0;
    let embeddingError: string | undefined;

    if (params.computeEmbeddings) {
      // Embed newly rebuilt chunks AND any previously unembedded chunks
      const unembedded = rec.chunks.filter((c) => !rec.embeddings[c.id] || rec.embeddings[c.id].length === 0);
      if (unembedded.length > 0) {
        const targets = unembedded.slice(0, 128);
        const res = await embedTexts(targets.map(formatChunkForEmbedding));
        if (res.error) {
          embeddingError = res.error;
        } else {
          targets.forEach((c, idx) => {
            if (res.vectors[idx]?.length) {
              rec.embeddings[c.id] = res.vectors[idx];
              embeddingsComputed += 1;
            }
          });
        }
      }
    }

    const stats = buildStats(rec.files, rec.chunks, rec.embeddings);
    const diff: ReindexDiffSummary = {
      timestamp: now,
      added,
      modified,
      removed,
      unchangedCount,
      chunksRebuilt: rebuiltChunks.length,
      embeddingsComputed,
      ...(embeddingError ? { embeddingError } : {}),
    };

    rec.summary = {
      ...rec.summary,
      ...stats,
      updatedAt: now,
      lastDiff: diff,
      ...(typeof params.skippedFiles === 'number' ? { skippedFiles: params.skippedFiles } : {}),
    };
    this.persist(rec);
    return rec;
  }

  async deleteFile(repoId: string, filePath: string): Promise<StoredRepoRecord> {
    const rec = this.cache.get(repoId);
    if (!rec) throw new Error(`Repository "${repoId}" not found.`);
    const cleanPath = sanitizeRepoPath(filePath);
    if (!cleanPath || !rec.files[cleanPath]) {
      throw new Error(`File "${filePath}" not found.`);
    }
    const now = new Date().toISOString();
    delete rec.files[cleanPath];
    const removedIds = new Set(rec.chunks.filter((c) => c.filePath === cleanPath).map((c) => c.id));
    rec.chunks = rec.chunks.filter((c) => c.filePath !== cleanPath);
    for (const id of removedIds) delete rec.embeddings[id];

    const stats = buildStats(rec.files, rec.chunks, rec.embeddings);
    rec.summary = {
      ...rec.summary,
      ...stats,
      updatedAt: now,
      lastDiff: {
        timestamp: now,
        added: [],
        modified: [],
        removed: [cleanPath],
        unchangedCount: Object.keys(rec.files).length,
        chunksRebuilt: 0,
        embeddingsComputed: 0,
      },
    };
    this.persist(rec);
    return rec;
  }
}

export const repoStore = new RepositoryStore();
