import type {
  CodeSecurityFinding,
  DependencyEntry,
  RepoFile,
  SecurityReport,
  VersionConflict,
  VulnerabilityFinding,
} from '../../src/types.ts';

const OSV_BATCH_URL = 'https://api.osv.dev/v1/querybatch';

function shannonEntropy(input: string): number {
  const counts = new Map<string, number>();
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / input.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function normalizePyName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

function parsePackageJson(file: RepoFile): { deps: DependencyEntry[]; license?: string } {
  const deps: DependencyEntry[] = [];
  let license: string | undefined;
  try {
    const data = JSON.parse(file.content) as Record<string, unknown>;
    if (typeof data.license === 'string') license = data.license;

    for (const section of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const group = data[section];
      if (!group || typeof group !== 'object' || Array.isArray(group)) continue;
      for (const [pkg, rawVal] of Object.entries(group as Record<string, unknown>)) {
        if (typeof rawVal !== 'string') continue;
        const ver = rawVal.trim();
        const isExact = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(ver);
        deps.push({
          ecosystem: 'npm',
          name: pkg.trim(),
          rawSpec: `${pkg.trim()}@${ver}`,
          pinnedVersion: isExact ? ver : null,
          section,
          manifestPath: file.path,
          unpinned: !isExact && section === 'dependencies',
        });
      }
    }
  } catch {
    // Ignore invalid JSON manifests
  }
  return { deps, license };
}

function parseRequirementsTxt(file: RepoFile): DependencyEntry[] {
  const deps: DependencyEntry[] = [];
  for (const rawLine of file.content.split('\n')) {
    const line = rawLine.split('#')[0].trim();
    if (!line || line.startsWith('-') || line.startsWith('git+') || line.startsWith('http')) {
      continue;
    }
    const match = line.match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*([<>=!~].+)?$/);
    if (!match) continue;
    const name = normalizePyName(match[1]);
    const spec = (match[2] ?? '').trim();
    const pinMatch = spec.match(/==\s*([0-9][0-9A-Za-z.+-]*)/);
    const pinned = pinMatch && !pinMatch[1].includes('*') ? pinMatch[1] : null;
    deps.push({
      ecosystem: 'PyPI',
      name,
      rawSpec: spec ? `${name}${spec}` : name,
      pinnedVersion: pinned,
      section: 'dependencies',
      manifestPath: file.path,
      unpinned: !pinned,
    });
  }
  return deps;
}

function parsePyprojectToml(file: RepoFile): DependencyEntry[] {
  const deps: DependencyEntry[] = [];
  const lines = file.content.split('\n');
  let inDepsArray = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^dependencies\s*=\s*\[/.test(trimmed)) {
      inDepsArray = true;
      if (trimmed.includes(']')) {
        const inline = trimmed.slice(trimmed.indexOf('[') + 1, trimmed.indexOf(']'));
        for (const item of inline.split(',')) {
          const clean = item.trim().replace(/^['"]|['"]$/g, '');
          if (clean) addPySpec(clean, file.path, deps);
        }
        inDepsArray = false;
      }
      continue;
    }
    if (inDepsArray) {
      if (trimmed.startsWith(']')) {
        inDepsArray = false;
        continue;
      }
      const clean = trimmed.replace(/,$/, '').replace(/^['"]|['"]$/g, '');
      if (clean && !clean.startsWith('#')) {
        addPySpec(clean, file.path, deps);
      }
    }
  }
  return deps;
}

function addPySpec(raw: string, manifestPath: string, deps: DependencyEntry[]): void {
  const match = raw.match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*([<>=!~].+)?$/);
  if (!match) return;
  const name = normalizePyName(match[1]);
  const spec = (match[2] ?? '').trim();
  const pinMatch = spec.match(/==\s*([0-9][0-9A-Za-z.+-]*)/);
  const pinned = pinMatch && !pinMatch[1].includes('*') ? pinMatch[1] : null;
  deps.push({
    ecosystem: 'PyPI',
    name,
    rawSpec: spec ? `${name}${spec}` : name,
    pinnedVersion: pinned,
    section: 'project.dependencies',
    manifestPath,
    unpinned: !pinned,
  });
}

function parseGoMod(file: RepoFile): DependencyEntry[] {
  const deps: DependencyEntry[] = [];
  let inRequire = false;
  for (const rawLine of file.content.split('\n')) {
    const line = rawLine.split('//')[0].trim();
    if (!line) continue;
    if (line.startsWith('require (')) {
      inRequire = true;
      continue;
    }
    if (inRequire && line === ')') {
      inRequire = false;
      continue;
    }
    const target = line.startsWith('require ') ? line.slice('require '.length).trim() : inRequire ? line : '';
    if (!target) continue;
    const parts = target.split(/\s+/);
    if (parts.length >= 2 && /^v\d+/.test(parts[1])) {
      deps.push({
        ecosystem: 'Go',
        name: parts[0],
        rawSpec: `${parts[0]}@${parts[1]}`,
        pinnedVersion: parts[1],
        section: 'require',
        manifestPath: file.path,
        unpinned: false,
      });
    }
  }
  return deps;
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => Number.parseInt(x, 10));
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < 3; i += 1) {
    const na = Number.isFinite(pa[i]) ? pa[i] : 0;
    const nb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

function satisfiesClause(version: string, op: string, target: string): boolean {
  const cmp = compareSemver(version, target);
  if (op === '==') return cmp === 0;
  if (op === '!=') return cmp !== 0;
  if (op === '>=') return cmp >= 0;
  if (op === '>') return cmp > 0;
  if (op === '<=') return cmp <= 0;
  if (op === '<') return cmp < 0;
  return true;
}

function parseClauses(rawSpec: string): Array<{ op: string; version: string }> {
  const clauses: Array<{ op: string; version: string }> = [];
  const regex = /(==|!=|>=|<=|>|<)\s*([0-9]+\.[0-9]+(?:\.[0-9]+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(rawSpec)) !== null) {
    clauses.push({ op: m[1], version: m[2] });
  }
  return clauses;
}

export function detectVersionConflicts(deps: DependencyEntry[]): VersionConflict[] {
  const grouped = new Map<string, DependencyEntry[]>();
  for (const d of deps) {
    const key = `${d.ecosystem}::${d.name}`;
    const list = grouped.get(key) ?? [];
    list.push(d);
    grouped.set(key, list);
  }

  const conflicts: VersionConflict[] = [];
  for (const [key, items] of grouped.entries()) {
    if (items.length < 2) continue;
    const [eco, pkg] = key.split('::') as [DependencyEntry['ecosystem'], string];
    const pinnedSet = Array.from(
      new Set(items.map((i) => i.pinnedVersion).filter((v): v is string => Boolean(v)))
    ).sort();

    if (pinnedSet.length > 1) {
      conflicts.push({
        id: `conflict-pin-${eco}-${pkg}`,
        ecosystem: eco,
        package: pkg,
        type: 'conflicting_pinned_versions',
        severity: 'high',
        versions: pinnedSet,
        sources: items.map((i) => ({ manifest: i.manifestPath, spec: i.rawSpec })),
        summary: `Conflicting exact pins for ${pkg} (${pinnedSet.join(' vs ')}) across manifests.`,
      });
      continue;
    }

    // Check incompatible specifier ranges (PEP 440 / simple bounds)
    const allClauseGroups = items.map((i) => parseClauses(i.rawSpec)).filter((g) => g.length > 0);
    if (allClauseGroups.length >= 2) {
      const candidates = new Set(['0.5.0', '1.0.0', '1.5.0', '2.0.0', '2.5.0', '3.0.0', '4.0.0']);
      for (const grp of allClauseGroups) {
        for (const c of grp) candidates.add(c.version);
      }
      const compatible = Array.from(candidates).filter((ver) =>
        allClauseGroups.every((grp) => grp.every((c) => satisfiesClause(ver, c.op, c.version)))
      );
      if (compatible.length === 0) {
        conflicts.push({
          id: `conflict-range-${eco}-${pkg}`,
          ecosystem: eco,
          package: pkg,
          type: 'incompatible_version_specifiers',
          severity: 'high',
          versions: items.map((i) => i.rawSpec),
          sources: items.map((i) => ({ manifest: i.manifestPath, spec: i.rawSpec })),
          summary: `No single version satisfies all declared ranges for ${pkg}.`,
        });
      }
    }
  }

  return conflicts;
}

const SAST_RULES: Array<{
  ruleId: string;
  category: CodeSecurityFinding['category'];
  severity: CodeSecurityFinding['severity'];
  title: string;
  description: string;
  regex: RegExp;
  languages?: string[];
}> = [
  {
    ruleId: 'SAST-EVAL',
    category: 'sast',
    severity: 'high',
    title: 'Dynamic code execution',
    description: 'Avoid eval() or new Function() on untrusted input; prefer structured parsers or explicit dispatch.',
    regex: /\b(?:eval|new\s+Function)\s*\(/,
    languages: ['typescript', 'javascript', 'python'],
  },
  {
    ruleId: 'SAST-SHELL',
    category: 'sast',
    severity: 'high',
    title: 'Shell command execution',
    description: 'Check that inputs passed to shell/process execution are strictly allowlisted and never interpolated into shell strings.',
    regex: /\b(?:execSync|child_process\.exec|os\.system|subprocess\.(?:run|Popen)\([^)]*shell\s*=\s*True)/,
    languages: ['typescript', 'javascript', 'python'],
  },
  {
    ruleId: 'SAST-DESERIALIZE',
    category: 'sast',
    severity: 'high',
    title: 'Unsafe deserialization',
    description: 'pickle.loads or unsafe yaml.load can execute arbitrary code when fed untrusted payloads.',
    regex: /\b(?:pickle\.loads|yaml\.load\s*\([^,)]*\)(?!.*SafeLoader))/,
    languages: ['python'],
  },
  {
    ruleId: 'SAST-SQL-INTERP',
    category: 'sast',
    severity: 'high',
    title: 'Potential interpolated SQL query',
    description: 'Use parameterized queries instead of interpolating variables into SQL strings.',
    regex: /(?:SELECT|INSERT|UPDATE|DELETE)\s+.{0,40}\$\{[^}]+\}/i,
    languages: ['typescript', 'javascript'],
  },
  {
    ruleId: 'SAST-XSS-HTML',
    category: 'sast',
    severity: 'medium',
    title: 'Raw HTML sink',
    description: 'Ensure HTML injected via innerHTML or dangerouslySetInnerHTML is sanitized or replaced with safe bindings.',
    regex: /\b(?:dangerouslySetInnerHTML|\.innerHTML\s*=)/,
    languages: ['typescript', 'javascript'],
  },
  {
    ruleId: 'SAST-TLS-BYPASS',
    category: 'sast',
    severity: 'high',
    title: 'TLS verification disabled',
    description: 'Disabling certificate verification exposes outbound requests to man-in-the-middle interception.',
    regex: /(?:rejectUnauthorized\s*:\s*false|verify\s*=\s*False)/,
  },
  {
    ruleId: 'AUTH-TIMING-EQ',
    category: 'auth',
    severity: 'low',
    title: 'Manual bearer header parsing',
    description: 'Verify signature validation uses constant-time comparison (crypto.timingSafeEqual) and handles missing auth cleanly.',
    regex: /req\.headers\.authorization/,
    languages: ['typescript', 'javascript'],
  },
  {
    ruleId: 'DEP-WILDCARD',
    category: 'dependency_policy',
    severity: 'medium',
    title: 'Wildcard or floating dependency range',
    description: 'Floating "*" or "latest" version ranges break reproducible builds and weaken supply-chain auditing.',
    regex: /"(?:\*|latest)"/,
    languages: ['json'],
  },
];

const SECRET_PATTERNS: Array<{ ruleId: string; title: string; regex: RegExp }> = [
  { ruleId: 'SECRET-PRIVATE-KEY', title: 'Private key material detected', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { ruleId: 'SECRET-AWS-KEY', title: 'AWS access key pattern', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { ruleId: 'SECRET-GH-TOKEN', title: 'GitHub token pattern', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { ruleId: 'SECRET-API-ASSIGN', title: 'Hardcoded secret or fallback credential', regex: /(?:secret|api[_-]?key|password|token)\s*[:=]\s*['"]([^'"]{16,})['"]/i },
];

export function scanCodeFindings(files: RepoFile[]): CodeSecurityFinding[] {
  const findings: CodeSecurityFinding[] = [];
  const seen = new Set<string>();

  for (const file of files) {
    const base = file.path.split('/').pop()?.toLowerCase() ?? '';
    const isExample = base.includes('.example') || base.includes('.sample') || base.includes('test');
    const isDocs = file.language === 'markdown' || file.language === 'yaml';
    const lines = file.content.split('\n');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

      // Secret checks (skip pure docs and .env.example placeholders)
      if (!isDocs && !base.startsWith('.env.example')) {
        for (const sp of SECRET_PATTERNS) {
          const match = line.match(sp.regex);
          if (!match) continue;
          if (sp.ruleId === 'SECRET-API-ASSIGN') {
            const candidate = match[1] ?? '';
            if (
              /replace-with|example|placeholder|your-|changeme|xxx/i.test(candidate)
            ) {
              continue;
            }
            const entropy = shannonEntropy(candidate);
            const looksLikeDevFallback = /dev-.*secret|dev-.*key/i.test(candidate);
            if (!looksLikeDevFallback && entropy < 3.4) continue;
            const sev = looksLikeDevFallback ? 'medium' : 'critical';
            const key = `${sp.ruleId}:${file.path}:${i + 1}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: key,
                category: 'secret',
                severity: sev,
                ruleId: sp.ruleId,
                title: looksLikeDevFallback
                  ? 'Hardcoded development secret fallback'
                  : 'Potential hardcoded credential',
                description: looksLikeDevFallback
                  ? 'Ensure development fallback secrets cannot be selected if NODE_ENV is misconfigured.'
                  : 'Move credentials to environment variables managed outside source control.',
                filePath: file.path,
                line: i + 1,
                snippet: trimmed.slice(0, 120),
              });
            }
            continue;
          }

          const key = `${sp.ruleId}:${file.path}:${i + 1}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: key,
              category: 'secret',
              severity: isExample ? 'medium' : 'critical',
              ruleId: sp.ruleId,
              title: sp.title,
              description: 'Remove embedded credentials immediately and rotate any exposed keys.',
              filePath: file.path,
              line: i + 1,
              snippet: trimmed.slice(0, 100),
            });
          }
        }
      }

      // SAST checks
      if (!isDocs) {
        for (const rule of SAST_RULES) {
          if (rule.languages && !rule.languages.includes(file.language)) continue;
          if (!rule.regex.test(line)) continue;
          if (rule.ruleId === 'AUTH-TIMING-EQ') {
            // Only flag if file does not already use timingSafeEqual or delegates to TokenService
            if (file.content.includes('timingSafeEqual') || file.content.includes('verifyAccessToken')) {
              continue;
            }
          }
          const key = `${rule.ruleId}:${file.path}:${i + 1}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: key,
              category: rule.category,
              severity: rule.severity,
              ruleId: rule.ruleId,
              title: rule.title,
              description: rule.description,
              filePath: file.path,
              line: i + 1,
              snippet: trimmed.slice(0, 120),
            });
          }
        }
      }
    }
  }

  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity] || a.filePath.localeCompare(b.filePath));
}

async function queryOsvBatch(deps: DependencyEntry[]): Promise<{
  status: SecurityReport['osvStatus'];
  findings: VulnerabilityFinding[];
  error?: string;
}> {
  const pinned = deps.filter((d) => d.pinnedVersion);
  if (pinned.length === 0) {
    return { status: 'skipped_no_pins', findings: [] };
  }

  const queries = pinned.map((d) => ({
    package: { ecosystem: d.ecosystem, name: d.name },
    version: d.pinnedVersion,
  }));

  const findings: VulnerabilityFinding[] = [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(OSV_BATCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'LineRef-Security-Scanner' },
      body: JSON.stringify({ queries: queries.slice(0, 100) }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      return {
        status: 'unreachable',
        findings: [],
        error: `OSV API returned HTTP ${resp.status}`,
      };
    }

    const data = (await resp.json()) as {
      results?: Array<{ vulns?: Array<{ id?: string; summary?: string }> }>;
    };
    const results = data.results ?? [];

    results.forEach((res, idx) => {
      const vulns = res.vulns ?? [];
      if (vulns.length === 0) return;
      const dep = pinned[idx];
      const vulnIds = vulns.map((v) => v.id).filter((id): id is string => Boolean(id));
      if (vulnIds.length === 0) return;
      findings.push({
        id: `osv-${dep.ecosystem}-${dep.name}-${dep.pinnedVersion}`,
        ecosystem: dep.ecosystem,
        package: dep.name,
        version: dep.pinnedVersion ?? '',
        manifestPath: dep.manifestPath,
        vulnIds,
        severity: vulnIds.length >= 2 ? 'critical' : 'high',
        source: 'osv_api',
        summary: `${vulnIds.length} known advisory match${vulnIds.length > 1 ? 'es' : ''} in OSV for ${dep.name}@${dep.pinnedVersion}.`,
      });
    });

    return { status: 'checked', findings };
  } catch (err) {
    return {
      status: 'unreachable',
      findings: [],
      error: err instanceof Error ? err.message : 'Unable to reach OSV advisory API',
    };
  }
}

export async function runSecurityAnalysis(
  repoId: string,
  files: RepoFile[],
  options?: { queryOsv?: boolean }
): Promise<SecurityReport> {
  const dependencies: DependencyEntry[] = [];

  for (const file of files) {
    const base = file.path.split('/').pop()?.toLowerCase() ?? '';
    if (base === 'package.json') {
      dependencies.push(...parsePackageJson(file).deps);
    } else if (base.startsWith('requirements') && base.endsWith('.txt')) {
      dependencies.push(...parseRequirementsTxt(file));
    } else if (base === 'pyproject.toml') {
      dependencies.push(...parsePyprojectToml(file));
    } else if (base === 'go.mod') {
      dependencies.push(...parseGoMod(file));
    }
  }

  const versionConflicts = detectVersionConflicts(dependencies);
  const codeFindings = scanCodeFindings(files);

  const osvRes =
    options?.queryOsv === false
      ? { status: 'skipped_no_pins' as const, findings: [] }
      : await queryOsvBatch(dependencies);

  const criticalCount =
    osvRes.findings.filter((v) => v.severity === 'critical').length +
    codeFindings.filter((f) => f.severity === 'critical').length;
  const highCount =
    osvRes.findings.filter((v) => v.severity === 'high').length +
    versionConflicts.filter((c) => c.severity === 'high').length +
    codeFindings.filter((f) => f.severity === 'high').length;
  const mediumCount =
    osvRes.findings.filter((v) => v.severity === 'medium').length +
    versionConflicts.filter((c) => c.severity === 'medium').length +
    codeFindings.filter((f) => f.severity === 'medium').length;

  return {
    repoId,
    scannedAt: new Date().toISOString(),
    osvStatus: osvRes.status,
    ...(osvRes.error ? { osvError: osvRes.error } : {}),
    dependencies,
    versionConflicts,
    vulnerabilities: osvRes.findings,
    codeFindings,
    summary: {
      totalDependencies: dependencies.length,
      pinnedDependencies: dependencies.filter((d) => d.pinnedVersion).length,
      unpinnedDependencies: dependencies.filter((d) => d.unpinned).length,
      versionConflictCount: versionConflicts.length,
      vulnerabilityCount: osvRes.findings.length,
      codeFindingCount: codeFindings.length,
      criticalCount,
      highCount,
      mediumCount,
    },
  };
}
