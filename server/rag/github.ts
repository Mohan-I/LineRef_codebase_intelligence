import { shouldIndexFile, sanitizeRepoPath } from './filters.ts';
import type { RawRepoFile } from './sampleRepo.ts';

interface GitHubTreeItem {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
}

interface ParsedRepoRef {
  owner: string;
  repo: string;
  branch?: string;
}

const VALID_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Parses a GitHub URL or `owner/repo` shorthand strictly against github.com.
 */
export function parseGitHubRepoUrl(input: string, branchOverride?: string): ParsedRepoRef {
  const trimmed = input.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  if (!trimmed) {
    throw new Error('Please enter a GitHub repository URL or owner/repo.');
  }

  let owner = '';
  let repo = '';
  let branch = branchOverride?.trim() || undefined;

  if (trimmed.includes('://')) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error('Invalid repository URL.');
    }
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
      throw new Error('Only public https://github.com/owner/repo URLs are supported.');
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('URL must include both owner and repository name.');
    }
    owner = parts[0];
    repo = parts[1];
    if (parts[2] === 'tree' && parts[3] && !branch) {
      branch = parts[3];
    }
  } else {
    const parts = trimmed.split('/').filter(Boolean);
    if (parts.length !== 2) {
      throw new Error('Use owner/repo or https://github.com/owner/repo format.');
    }
    owner = parts[0];
    repo = parts[1];
  }

  if (!VALID_SEGMENT.test(owner) || !VALID_SEGMENT.test(repo) || owner === '..' || repo === '..') {
    throw new Error('Invalid GitHub owner or repository name.');
  }
  if (branch && !/^[A-Za-z0-9._/-]+$/.test(branch)) {
    throw new Error('Invalid branch name.');
  }

  return { owner, repo, branch };
}

function getFilePriority(path: string): number {
  const lower = path.toLowerCase();
  if (lower === 'readme.md' || lower === 'readme') return 100;
  if (lower === '.env.example' || lower === 'openapi.yaml' || lower === 'openapi.yml') return 95;
  if (lower.startsWith('docs/')) return 85;
  if (lower.startsWith('src/')) return 80;
  if (lower.endsWith('.md')) return 70;
  if (/\.(ts|tsx|py|go|rs|java)$/.test(lower)) return 65;
  if (/\.(js|jsx|mjs|cjs)$/.test(lower)) return 55;
  if (lower.endsWith('.yaml') || lower.endsWith('.yml') || lower.endsWith('.json')) return 35;
  return 20;
}

export async function fetchPublicGitHubRepo(
  urlInput: string,
  branchOverride?: string,
  maxFiles = 40
): Promise<{
  name: string;
  sourceUrl: string;
  branch: string;
  description: string;
  files: RawRepoFile[];
  skippedFiles: number;
}> {
  const { owner, repo, branch: requestedBranch } = parseGitHubRepoUrl(urlInput, branchOverride);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LineRef-Codebase-RAG',
  };

  const repoApiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const metaResp = await fetch(repoApiUrl, { headers });
  if (!metaResp.ok) {
    if (metaResp.status === 404) {
      throw new Error(`Public repository "${owner}/${repo}" was not found on GitHub.`);
    }
    if (metaResp.status === 403) {
      throw new Error('GitHub API rate limit reached. Try uploading a local folder or retry later.');
    }
    throw new Error(`GitHub returned HTTP ${metaResp.status} while loading repository metadata.`);
  }

  const meta = (await metaResp.json()) as {
    full_name?: string;
    default_branch?: string;
    description?: string;
    html_url?: string;
  };
  const branch = requestedBranch || meta.default_branch || 'main';

  const treeUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  const treeResp = await fetch(treeUrl, { headers });
  if (!treeResp.ok) {
    throw new Error(`Could not list repository tree for branch "${branch}" (HTTP ${treeResp.status}).`);
  }

  const treeData = (await treeResp.json()) as { tree?: GitHubTreeItem[] };
  const blobs = (treeData.tree ?? []).filter((item) => item.type === 'blob');

  let skippedFiles = 0;
  const eligible: GitHubTreeItem[] = [];
  for (const item of blobs) {
    const verdict = shouldIndexFile(item.path, item.size);
    if (!verdict.allow) {
      skippedFiles += 1;
      continue;
    }
    eligible.push(item);
  }

  eligible.sort((a, b) => getFilePriority(b.path) - getFilePriority(a.path));
  const selected = eligible.slice(0, maxFiles);
  skippedFiles += Math.max(0, eligible.length - selected.length);

  const files: RawRepoFile[] = [];
  const concurrency = 6;
  for (let i = 0; i < selected.length; i += concurrency) {
    const batch = selected.slice(i, i + concurrency);
    const loaded = await Promise.all(
      batch.map(async (item) => {
        const cleanPath = sanitizeRepoPath(item.path);
        if (!cleanPath) return null;
        const encodedPath = cleanPath.split('/').map(encodeURIComponent).join('/');
        const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`;
        try {
          const r = await fetch(rawUrl, { headers: { 'User-Agent': 'LineRef-Codebase-RAG' } });
          if (!r.ok) return null;
          const text = await r.text();
          // Skip binary content containing null bytes
          if (text.includes('\0')) return null;
          return { path: cleanPath, content: text };
        } catch {
          return null;
        }
      })
    );
    for (const f of loaded) {
      if (f) files.push(f);
    }
  }

  if (files.length === 0) {
    throw new Error('No supported source or documentation files were found in this repository.');
  }

  return {
    name: meta.full_name || `${owner}/${repo}`,
    sourceUrl: meta.html_url || `https://github.com/${owner}/${repo}`,
    branch,
    description: meta.description || `Indexed from GitHub (${owner}/${repo}@${branch})`,
    files,
    skippedFiles,
  };
}
