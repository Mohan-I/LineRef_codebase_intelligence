import type {
  ContributorsResponse,
  FileContributorEntry,
  FileOwnership,
  RepoContributorSummary,
  RepoSummary,
} from '../../src/types.ts';
import { parseGitHubRepoUrl } from './github.ts';

const SAMPLE_AUTHORS = {
  maya: { author: 'Maya Patel <maya@acme.dev>', login: 'mayapatel' },
  david: { author: 'David Chen <david@acme.dev>', login: 'dchen' },
  priya: { author: 'Priya Nair <priya@acme.dev>', login: 'priyanair' },
  lucas: { author: 'Lucas Weber <lucas@acme.dev>', login: 'lweber' },
};

const SAMPLE_FILE_OWNERSHIP: Record<
  string,
  { totalCommits: number; lastModified: string; linesAdded: number; linesRemoved: number; authors: Array<{ who: keyof typeof SAMPLE_AUTHORS; commits: number; added: number; removed: number }> }
> = {
  'src/auth/tokenService.ts': {
    totalCommits: 18,
    lastModified: '2026-12-19',
    linesAdded: 342,
    linesRemoved: 118,
    authors: [{ who: 'maya', commits: 18, added: 342, removed: 118 }],
  },
  'src/auth/tokenStore.ts': {
    totalCommits: 7,
    lastModified: '2026-11-28',
    linesAdded: 94,
    linesRemoved: 21,
    authors: [
      { who: 'maya', commits: 5, added: 72, removed: 14 },
      { who: 'david', commits: 2, added: 22, removed: 7 },
    ],
  },
  'src/auth/middleware.ts': {
    totalCommits: 9,
    lastModified: '2026-12-04',
    linesAdded: 86,
    linesRemoved: 29,
    authors: [
      { who: 'maya', commits: 6, added: 58, removed: 19 },
      { who: 'priya', commits: 3, added: 28, removed: 10 },
    ],
  },
  'src/webhooks/dispatcher.ts': {
    totalCommits: 14,
    lastModified: '2026-12-22',
    linesAdded: 245,
    linesRemoved: 87,
    authors: [
      { who: 'david', commits: 9, added: 162, removed: 53 },
      { who: 'lucas', commits: 5, added: 83, removed: 34 },
    ],
  },
  'src/webhooks/retryPolicy.ts': {
    totalCommits: 8,
    lastModified: '2026-12-15',
    linesAdded: 74,
    linesRemoved: 18,
    authors: [{ who: 'david', commits: 8, added: 74, removed: 18 }],
  },
  'src/rateLimit/tokenBucket.ts': {
    totalCommits: 11,
    lastModified: '2026-12-09',
    linesAdded: 129,
    linesRemoved: 34,
    authors: [
      { who: 'priya', commits: 7, added: 88, removed: 22 },
      { who: 'david', commits: 4, added: 41, removed: 12 },
    ],
  },
  'src/routes/payments.ts': {
    totalCommits: 22,
    lastModified: '2026-12-26',
    linesAdded: 312,
    linesRemoved: 145,
    authors: [
      { who: 'priya', commits: 10, added: 148, removed: 62 },
      { who: 'maya', commits: 7, added: 94, removed: 48 },
      { who: 'david', commits: 5, added: 70, removed: 35 },
    ],
  },
  'src/config/env.ts': {
    totalCommits: 13,
    lastModified: '2026-12-18',
    linesAdded: 112,
    linesRemoved: 27,
    authors: [
      { who: 'lucas', commits: 8, added: 76, removed: 19 },
      { who: 'maya', commits: 3, added: 22, removed: 5 },
      { who: 'david', commits: 2, added: 14, removed: 3 },
    ],
  },
  'src/errors/AppError.ts': {
    totalCommits: 6,
    lastModified: '2026-10-14',
    linesAdded: 64,
    linesRemoved: 14,
    authors: [{ who: 'lucas', commits: 6, added: 64, removed: 14 }],
  },
  'README.md': {
    totalCommits: 10,
    lastModified: '2026-12-21',
    linesAdded: 95,
    linesRemoved: 31,
    authors: [
      { who: 'maya', commits: 4, added: 41, removed: 12 },
      { who: 'david', commits: 3, added: 29, removed: 10 },
      { who: 'lucas', commits: 3, added: 25, removed: 9 },
    ],
  },
  'openapi.yaml': {
    totalCommits: 9,
    lastModified: '2026-12-17',
    linesAdded: 104,
    linesRemoved: 22,
    authors: [
      { who: 'priya', commits: 6, added: 70, removed: 15 },
      { who: 'maya', commits: 3, added: 34, removed: 7 },
    ],
  },
  'docs/adr/001-token-rotation.md': {
    totalCommits: 3,
    lastModified: '2026-08-14',
    linesAdded: 48,
    linesRemoved: 4,
    authors: [{ who: 'maya', commits: 3, added: 48, removed: 4 }],
  },
  'docs/adr/002-webhook-retries.md': {
    totalCommits: 2,
    lastModified: '2026-09-02',
    linesAdded: 36,
    linesRemoved: 2,
    authors: [{ who: 'david', commits: 2, added: 36, removed: 2 }],
  },
  'package.json': {
    totalCommits: 12,
    lastModified: '2026-12-20',
    linesAdded: 86,
    linesRemoved: 38,
    authors: [
      { who: 'lucas', commits: 9, added: 62, removed: 28 },
      { who: 'priya', commits: 3, added: 24, removed: 10 },
    ],
  },
  'requirements.txt': {
    totalCommits: 4,
    lastModified: '2026-11-11',
    linesAdded: 18,
    linesRemoved: 6,
    authors: [{ who: 'lucas', commits: 4, added: 18, removed: 6 }],
  },
  'services/billing-worker/requirements.txt': {
    totalCommits: 3,
    lastModified: '2026-12-03',
    linesAdded: 14,
    linesRemoved: 4,
    authors: [{ who: 'david', commits: 3, added: 14, removed: 4 }],
  },
};

function aggregateContributors(perFile: FileOwnership[], profileMap?: Map<string, { login?: string; avatarUrl?: string; profileUrl?: string }>): RepoContributorSummary[] {
  const map = new Map<string, {
    author: string;
    login?: string;
    avatarUrl?: string;
    profileUrl?: string;
    totalCommits: number;
    files: Map<string, number>;
    busFactorFiles: Set<string>;
  }>();

  for (const f of perFile) {
    for (const c of f.contributors) {
      const key = c.login || c.author;
      const profile = profileMap?.get(key);
      const existing = map.get(key) ?? {
        author: c.author,
        login: c.login ?? profile?.login,
        avatarUrl: c.avatarUrl ?? profile?.avatarUrl,
        profileUrl: profile?.profileUrl,
        totalCommits: 0,
        files: new Map<string, number>(),
        busFactorFiles: new Set<string>(),
      };
      existing.totalCommits += c.commits;
      existing.files.set(f.filePath, (existing.files.get(f.filePath) ?? 0) + c.commits);
      if (f.busFactorOne && f.contributors[0]?.author === c.author) {
        existing.busFactorFiles.add(f.filePath);
      }
      map.set(key, existing);
    }
  }

  return Array.from(map.values())
    .map((entry) => {
      const sortedFiles = Array.from(entry.files.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([fp]) => fp);
      return {
        author: entry.author,
        login: entry.login,
        avatarUrl: entry.avatarUrl,
        profileUrl: entry.profileUrl,
        totalCommits: entry.totalCommits,
        filesTouched: entry.files.size,
        primaryFiles: sortedFiles.slice(0, 4),
        busFactorFiles: Array.from(entry.busFactorFiles),
      };
    })
    .sort((a, b) => b.totalCommits - a.totalCommits);
}

export function buildSampleContributors(filePaths: string[], repoId: string): ContributorsResponse {
  const perFile: FileOwnership[] = [];
  for (const fp of filePaths) {
    const preset = SAMPLE_FILE_OWNERSHIP[fp];
    if (!preset) continue;
    const contributors: FileContributorEntry[] = preset.authors.map((a) => ({
      author: SAMPLE_AUTHORS[a.who].author,
      login: SAMPLE_AUTHORS[a.who].login,
      commits: a.commits,
      added: a.added,
      removed: a.removed,
    }));
    perFile.push({
      filePath: fp,
      totalCommits: preset.totalCommits,
      linesAdded: preset.linesAdded,
      linesRemoved: preset.linesRemoved,
      lastModified: preset.lastModified,
      busFactorOne: contributors.length === 1,
      overlapRisk: contributors.length >= 3 && preset.totalCommits >= 10,
      contributors,
    });
  }

  perFile.sort((a, b) => b.totalCommits - a.totalCommits);
  const contributors = aggregateContributors(perFile);

  return {
    repoId,
    source: 'sample_history',
    note: 'Representative git log ownership dataset pre-loaded for the sample payments gateway repository.',
    updatedAt: new Date().toISOString(),
    contributors,
    perFile,
    busFactorOneCount: perFile.filter((f) => f.busFactorOne).length,
    overlapRiskCount: perFile.filter((f) => f.overlapRisk).length,
  };
}

/**
 * Queries GitHub REST API (strictly allowlisted api.github.com) for repo contributors
 * and samples recent commits per file to map code ownership without shell cloning.
 */
export async function fetchGitHubContributors(
  summary: RepoSummary,
  filePaths: string[]
): Promise<ContributorsResponse> {
  if (summary.sourceType === 'sample') {
    return buildSampleContributors(filePaths, summary.id);
  }
  if (summary.sourceType !== 'github' || !summary.sourceUrl) {
    return {
      repoId: summary.id,
      source: 'unavailable',
      note: 'Local uploaded snapshots do not include Git commit history. Index a public GitHub URL to map contributors.',
      updatedAt: new Date().toISOString(),
      contributors: [],
      perFile: [],
      busFactorOneCount: 0,
      overlapRiskCount: 0,
    };
  }

  const { owner, repo } = parseGitHubRepoUrl(summary.sourceUrl, summary.branch);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LineRef-Codebase-RAG',
  };

  try {
    const contribResp = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contributors?per_page=15`,
      { headers }
    );
    if (!contribResp.ok) {
      throw new Error(`GitHub contributors API returned HTTP ${contribResp.status}.`);
    }
    const ghContribs = (await contribResp.json()) as Array<{
      login?: string;
      contributions?: number;
      avatar_url?: string;
      html_url?: string;
    }>;

    const profileMap = new Map<string, { login?: string; avatarUrl?: string; profileUrl?: string }>();
    for (const c of ghContribs) {
      if (c.login) {
        profileMap.set(c.login, {
          login: c.login,
          avatarUrl: c.avatar_url,
          profileUrl: c.html_url,
        });
      }
    }

    // Sample up to 12 key files for per-file commit ownership to stay well within unauthenticated rate limits
    const targetFiles = filePaths.slice(0, 12);
    const perFile: FileOwnership[] = [];

    for (const fp of targetFiles) {
      try {
        const qs = new URLSearchParams({ path: fp, per_page: '12' });
        const cResp = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${qs.toString()}`,
          { headers }
        );
        if (!cResp.ok) continue;
        const commits = (await cResp.json()) as Array<{
          author?: { login?: string; avatar_url?: string };
          commit?: { author?: { name?: string; email?: string; date?: string } };
        }>;
        if (commits.length === 0) continue;

        const byAuthor = new Map<string, FileContributorEntry>();
        let lastModified = '';
        for (const cm of commits) {
          const login = cm.author?.login;
          const name = cm.commit?.author?.name || login || 'Unknown';
          const date = (cm.commit?.author?.date || '').slice(0, 10);
          if (date > lastModified) lastModified = date;

          const key = login || name;
          const prev = byAuthor.get(key);
          if (prev) {
            prev.commits += 1;
          } else {
            byAuthor.set(key, {
              author: login ? `${name} (@${login})` : name,
              login,
              avatarUrl: cm.author?.avatar_url,
              commits: 1,
              added: 0,
              removed: 0,
            });
          }
        }

        const list = Array.from(byAuthor.values()).sort((a, b) => b.commits - a.commits);
        perFile.push({
          filePath: fp,
          totalCommits: commits.length,
          linesAdded: 0,
          linesRemoved: 0,
          lastModified: lastModified || summary.updatedAt.slice(0, 10),
          busFactorOne: list.length === 1,
          overlapRisk: list.length >= 3 && commits.length >= 8,
          contributors: list,
        });
      } catch {
        // skip individual file failure
      }
    }

    const mappedContributors =
      perFile.length > 0
        ? aggregateContributors(perFile, profileMap)
        : ghContribs
            .filter((c) => c.login)
            .map((c) => ({
              author: `@${c.login}`,
              login: c.login,
              avatarUrl: c.avatar_url,
              profileUrl: c.html_url,
              totalCommits: c.contributions ?? 0,
              filesTouched: 0,
              primaryFiles: [],
              busFactorFiles: [],
            }));

    return {
      repoId: summary.id,
      source: 'github_api',
      note:
        perFile.length > 0
          ? `Fetched live from GitHub REST API (${perFile.length} files sampled for commit ownership).`
          : 'Fetched top-level contributors from GitHub REST API.',
      updatedAt: new Date().toISOString(),
      contributors: mappedContributors,
      perFile,
      busFactorOneCount: perFile.filter((f) => f.busFactorOne).length,
      overlapRiskCount: perFile.filter((f) => f.overlapRisk).length,
    };
  } catch (err) {
    return {
      repoId: summary.id,
      source: 'unavailable',
      note: err instanceof Error ? err.message : 'GitHub contributor API unavailable.',
      updatedAt: new Date().toISOString(),
      contributors: [],
      perFile: [],
      busFactorOneCount: 0,
      overlapRiskCount: 0,
    };
  }
}
