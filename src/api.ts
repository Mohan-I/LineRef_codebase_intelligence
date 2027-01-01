import type {
  CodeChunk,
  ContributorsResponse,
  FilterConfig,
  HybridSearchResult,
  PipelineComparisonResult,
  QAMessage,
  QueryFocusScope,
  QueryOptions,
  RepoFile,
  RepoGraphResponse,
  RepoInsights,
  RepoSummary,
  SecurityReport,
} from './types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data?.error || `Request failed with HTTP ${resp.status}`);
  }
  return data;
}

export const api = {
  getConfig() {
    return requestJson<{ filters: FilterConfig; models: { synthesis: string; embedding: string } }>(
      '/api/config'
    );
  },

  listRepos() {
    return requestJson<{ repos: RepoSummary[] }>('/api/repos');
  },

  getRepo(repoId: string) {
    return requestJson<{
      summary: RepoSummary;
      files: Array<Omit<RepoFile, 'content'>>;
      messages: QAMessage[];
    }>(`/api/repos/${encodeURIComponent(repoId)}`);
  },

  getChunks(repoId: string, params?: { q?: string; kind?: string; file?: string }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.kind && params.kind !== 'all') qs.set('kind', params.kind);
    if (params?.file) qs.set('file', params.file);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ total: number; filtered: number; chunks: CodeChunk[] }>(
      `/api/repos/${encodeURIComponent(repoId)}/chunks${suffix}`
    );
  },

  getFile(repoId: string, filePath: string) {
    const qs = new URLSearchParams({ path: filePath });
    return requestJson<{ file: RepoFile; chunks: CodeChunk[] }>(
      `/api/repos/${encodeURIComponent(repoId)}/file?${qs.toString()}`
    );
  },

  ingestGitHub(payload: { url: string; branch?: string; maxFiles?: number }) {
    return requestJson<{ summary: RepoSummary }>('/api/repos/github', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  ingestUpload(payload: {
    name: string;
    description?: string;
    files: Array<{ path: string; content: string }>;
  }) {
    return requestJson<{ summary: RepoSummary }>('/api/repos/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteRepo(repoId: string) {
    return requestJson<{ ok: boolean }>(`/api/repos/${encodeURIComponent(repoId)}`, {
      method: 'DELETE',
    });
  },

  reindex(
    repoId: string,
    payload: {
      files?: Array<{ path: string; content: string }>;
      computeEmbeddings?: boolean;
      syncFromGitHub?: boolean;
    }
  ) {
    return requestJson<{ summary: RepoSummary }>(
      `/api/repos/${encodeURIComponent(repoId)}/reindex`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteFile(repoId: string, filePath: string) {
    const qs = new URLSearchParams({ path: filePath });
    return requestJson<{ summary: RepoSummary }>(
      `/api/repos/${encodeURIComponent(repoId)}/file?${qs.toString()}`,
      { method: 'DELETE' }
    );
  },

  clearMessages(repoId: string) {
    return requestJson<{ ok: boolean }>(`/api/repos/${encodeURIComponent(repoId)}/messages`, {
      method: 'DELETE',
    });
  },

  retrieveDryRun(repoId: string, query: string, options: QueryOptions) {
    return requestJson<PipelineComparisonResult>(
      `/api/repos/${encodeURIComponent(repoId)}/retrieve`,
      {
        method: 'POST',
        body: JSON.stringify({ query, options }),
      }
    );
  },

  searchCode(
    repoId: string,
    payload: {
      query: string;
      topK?: number;
      symbolKind?: string;
      file?: string;
      diversify?: boolean;
      multiQuery?: boolean;
      vectorWeight?: number;
    }
  ) {
    return requestJson<HybridSearchResult>(
      `/api/repos/${encodeURIComponent(repoId)}/search`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  getInsights(repoId: string) {
    return requestJson<RepoInsights>(`/api/repos/${encodeURIComponent(repoId)}/insights`);
  },

  getGraph(repoId: string) {
    return requestJson<RepoGraphResponse>(`/api/repos/${encodeURIComponent(repoId)}/graph`);
  },

  getContributors(repoId: string, refresh = false) {
    return requestJson<ContributorsResponse>(
      `/api/repos/${encodeURIComponent(repoId)}/contributors${refresh ? '?refresh=1' : ''}`
    );
  },

  getSecurity(repoId: string, refresh = false) {
    return requestJson<SecurityReport>(
      `/api/repos/${encodeURIComponent(repoId)}/security${refresh ? '?refresh=1' : ''}`
    );
  },

  ask(repoId: string, question: string, options: QueryOptions, focusScope?: QueryFocusScope) {
    return requestJson<{ userMessage: QAMessage; assistantMessage: QAMessage }>(
      `/api/repos/${encodeURIComponent(repoId)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question, options, focusScope }),
      }
    );
  },
};
