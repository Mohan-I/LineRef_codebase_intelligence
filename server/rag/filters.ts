import crypto from 'crypto';
import type { FilterConfig } from '../../src/types.ts';

export const FILTER_CONFIG: FilterConfig = {
  deniedDirs: [
    'node_modules',
    '.git',
    '.next',
    '.nuxt',
    '.cache',
    'dist',
    'build',
    'out',
    'coverage',
    'venv',
    '.venv',
    '__pycache__',
    'target',
    'vendor',
    '.data',
  ],
  allowedExtensions: [
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
    '.py',
    '.go',
    '.rs',
    '.java',
    '.kt',
    '.rb',
    '.php',
    '.cs',
    '.sql',
    '.md',
    '.mdx',
    '.yaml',
    '.yml',
    '.json',
    '.toml',
    '.graphql',
    '.gql',
    '.sh',
    '.dockerfile',
  ],
  deniedPatterns: [
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    'bun.lockb',
    'bun.lock',
    'Cargo.lock',
    'poetry.lock',
    'Gemfile.lock',
    '.env',
    '.env.local',
    '.env.production',
    '.env.development',
    '.env.staging',
    '.min.js',
    '.min.css',
    '.map',
    '.pem',
    '.key',
    '.p12',
    '.pfx',
    'id_rsa',
    'id_ed25519',
  ],
  maxFileSizeBytes: 250_000,
};

export function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 16);
}

/**
 * Normalizes a repository-relative path and rejects traversal or absolute paths.
 */
export function sanitizeRepoPath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  let cleaned = rawPath.replace(/\\/g, '/').trim();
  cleaned = cleaned.replace(/^\.\/+/, '');
  cleaned = cleaned.replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;

  const parts = cleaned.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === '..') return null;
  }
  return parts.join('/');
}

export function shouldIndexFile(rawPath: string, sizeBytes?: number): { allow: boolean; reason?: string } {
  const normalized = sanitizeRepoPath(rawPath);
  if (!normalized) {
    return { allow: false, reason: 'invalid path' };
  }

  if (typeof sizeBytes === 'number' && sizeBytes > FILTER_CONFIG.maxFileSizeBytes) {
    return { allow: false, reason: 'exceeds max file size' };
  }

  const segments = normalized.split('/');
  for (const seg of segments.slice(0, -1)) {
    if (FILTER_CONFIG.deniedDirs.includes(seg)) {
      return { allow: false, reason: `denied directory (${seg})` };
    }
  }

  const fileName = segments[segments.length - 1];
  const lowerName = fileName.toLowerCase();

  // Explicitly allow .env.example / .env.sample / .env.template
  const isEnvExample =
    lowerName === '.env.example' ||
    lowerName === '.env.sample' ||
    lowerName === '.env.template';

  if (!isEnvExample) {
    for (const pattern of FILTER_CONFIG.deniedPatterns) {
      const lowerPat = pattern.toLowerCase();
      if (lowerName === lowerPat || lowerName.endsWith(lowerPat)) {
        return { allow: false, reason: `excluded pattern (${pattern})` };
      }
    }
    if (lowerName.startsWith('.env.') && !isEnvExample) {
      return { allow: false, reason: 'secret env file' };
    }
  }

  // Allow Dockerfile / Makefile / .env.example / requirements*.txt even without standard source extension
  const isRequirements = lowerName.startsWith('requirements') && lowerName.endsWith('.txt');
  if (
    isEnvExample ||
    isRequirements ||
    lowerName === 'dockerfile' ||
    lowerName === 'makefile' ||
    lowerName === 'readme'
  ) {
    return { allow: true };
  }

  const dotIdx = lowerName.lastIndexOf('.');
  if (dotIdx === -1) {
    return { allow: false, reason: 'no supported extension' };
  }
  const ext = lowerName.slice(dotIdx);
  if (!FILTER_CONFIG.allowedExtensions.includes(ext)) {
    return { allow: false, reason: `unsupported extension (${ext})` };
  }

  return { allow: true };
}

export function detectLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() || lower;
  if (base.startsWith('.env')) return 'env';
  if (base === 'dockerfile') return 'dockerfile';
  if (base.endsWith('.ts') || base.endsWith('.tsx')) return 'typescript';
  if (base.endsWith('.js') || base.endsWith('.jsx') || base.endsWith('.mjs') || base.endsWith('.cjs')) return 'javascript';
  if (base.endsWith('.py')) return 'python';
  if (base.endsWith('.go')) return 'go';
  if (base.endsWith('.rs')) return 'rust';
  if (base.endsWith('.java')) return 'java';
  if (base.endsWith('.kt')) return 'kotlin';
  if (base.endsWith('.rb')) return 'ruby';
  if (base.endsWith('.php')) return 'php';
  if (base.endsWith('.cs')) return 'csharp';
  if (base.endsWith('.sql')) return 'sql';
  if (base.endsWith('.md') || base.endsWith('.mdx')) return 'markdown';
  if (base.endsWith('.yaml') || base.endsWith('.yml')) return 'yaml';
  if (base.endsWith('.json')) return 'json';
  if (base.endsWith('.toml')) return 'toml';
  if (base.endsWith('.graphql') || base.endsWith('.gql')) return 'graphql';
  if (base.endsWith('.sh')) return 'shell';
  return 'text';
}
