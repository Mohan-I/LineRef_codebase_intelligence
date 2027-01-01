export interface RawRepoFile {
  path: string;
  content: string;
}

export const SAMPLE_REPO_META = {
  id: 'acme-payments-gateway',
  name: 'acme/payments-gateway',
  sourceType: 'sample' as const,
  branch: 'main',
  description:
    'Multi-service TypeScript payments gateway featuring OAuth token rotation, HMAC webhook delivery with exponential backoff, Redis-backed rate limiting, OpenAPI spec, and ADRs.',
  suggestedQueries: [
    'How does refreshAccessToken() handle expired or revoked tokens?',
    'Which env var controls webhook retry backoff and max attempts?',
    'Why do we use rotating refresh tokens instead of long-lived JWTs?',
    'Where is the sliding/token-bucket rate limiting applied on payment routes?',
    'How does the GraphQL subscription resolver authenticate WebSockets?',
  ],
};

export const SAMPLE_REPO_FILES: RawRepoFile[] = [
  {
    path: 'README.md',
    content: `# Payments Gateway Service

Core HTTP API handling merchant checkouts, OAuth2 token rotation, signed webhook delivery, and per-tenant rate limiting.

## Local Development

Copy \`.env.example\` to \`.env\` and configure database and signing secrets before booting:

\`\`\`bash
cp .env.example .env
npm install
npm run dev
\`\`\`

## Architecture Overview

The service is split into four focused modules under \`src/\`:

- **Auth (\`src/auth/\`)**: Short-lived JWT access tokens (15m) paired with single-use rotating refresh tokens stored as SHA-256 hashes. See \`docs/adr/001-token-rotation.md\`.
- **Webhooks (\`src/webhooks/\`)**: Outbound merchant event delivery signed with HMAC-SHA256. Failed deliveries retry with jittered exponential backoff controlled by \`WEBHOOK_MAX_RETRIES\` and \`WEBHOOK_BACKOFF_BASE_MS\`. See \`docs/adr/002-webhook-retries.md\`.
- **Rate Limiter (\`src/rateLimit/\`)**: Token-bucket limiter enforced per API key and IP before payment mutations. Configured via \`RATE_LIMIT_RPS\` and \`RATE_LIMIT_BURST\`.
- **Config (\`src/config/env.ts\`)**: Central validated loader reading environment variables once at startup.

## Webhook Retries & Operations

By default, outbound webhooks retry up to \`WEBHOOK_MAX_RETRIES\` (default \`5\`) times starting at \`WEBHOOK_BACKOFF_BASE_MS\` (default \`500\` ms), capped at \`WEBHOOK_BACKOFF_MAX_MS\` (default \`30000\` ms). Deliveries returning \`400\`, \`401\`, \`403\`, or \`404\` are treated as permanent failures and routed directly to the dead-letter queue without retrying.
`,
  },
  {
    path: '.env.example',
    content: `# Server Runtime
PORT=8080
NODE_ENV=development
LOG_LEVEL=info

# Auth & Token Rotation
JWT_SIGNING_SECRET=replace-with-32-byte-secret
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_SECONDS=2592000
TOKEN_REUSE_GRACE_MS=5000

# Webhook Delivery & Retry Backoff
WEBHOOK_SIGNING_SECRET=replace-with-webhook-hmac-secret
WEBHOOK_MAX_RETRIES=5
WEBHOOK_BACKOFF_BASE_MS=500
WEBHOOK_BACKOFF_MAX_MS=30000
WEBHOOK_TIMEOUT_MS=8000

# Rate Limiting (Token Bucket)
RATE_LIMIT_RPS=25
RATE_LIMIT_BURST=50
`,
  },
  {
    path: 'src/config/env.ts',
    content: `export interface AppConfig {
  port: number;
  nodeEnv: 'development' | 'staging' | 'production';
  jwtSigningSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  tokenReuseGraceMs: number;
  webhookSigningSecret: string;
  webhookMaxRetries: number;
  webhookBackoffBaseMs: number;
  webhookBackoffMaxMs: number;
  webhookTimeoutMs: number;
  rateLimitRps: number;
  rateLimitBurst: number;
}

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(\`Invalid integer for env var \${name}: "\${raw}" (expected \${min}..\${max})\`);
  }
  return parsed;
}

function readRequiredSecret(name: string, devFallback: string): string {
  const value = process.env[name];
  if (value && value.length >= 16) return value;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(\`Missing required secret env var \${name} (minimum 16 characters)\`);
  }
  return devFallback;
}

/**
 * Loads and validates all runtime configuration from process.env.
 * Throws fast at boot time if numeric bounds or production secrets are invalid.
 */
export function loadConfig(): AppConfig {
  const envRaw = process.env.NODE_ENV ?? 'development';
  const nodeEnv =
    envRaw === 'production' || envRaw === 'staging' ? envRaw : 'development';

  return {
    port: readInt('PORT', 8080, 1, 65535),
    nodeEnv,
    jwtSigningSecret: readRequiredSecret('JWT_SIGNING_SECRET', 'dev-jwt-secret-change-me'),
    accessTokenTtlSeconds: readInt('ACCESS_TOKEN_TTL_SECONDS', 900, 60, 86400),
    refreshTokenTtlSeconds: readInt('REFRESH_TOKEN_TTL_SECONDS', 2_592_000, 3600, 7_776_000),
    tokenReuseGraceMs: readInt('TOKEN_REUSE_GRACE_MS', 5000, 0, 30000),
    webhookSigningSecret: readRequiredSecret('WEBHOOK_SIGNING_SECRET', 'dev-webhook-secret-key'),
    webhookMaxRetries: readInt('WEBHOOK_MAX_RETRIES', 5, 0, 12),
    webhookBackoffBaseMs: readInt('WEBHOOK_BACKOFF_BASE_MS', 500, 50, 60000),
    webhookBackoffMaxMs: readInt('WEBHOOK_BACKOFF_MAX_MS', 30000, 500, 300000),
    webhookTimeoutMs: readInt('WEBHOOK_TIMEOUT_MS', 8000, 1000, 30000),
    rateLimitRps: readInt('RATE_LIMIT_RPS', 25, 1, 5000),
    rateLimitBurst: readInt('RATE_LIMIT_BURST', 50, 1, 10000),
  };
}
`,
  },
  {
    path: 'src/errors/AppError.ts',
    content: `export type ErrorCode =
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'TOKEN_REUSE_DETECTED'
  | 'UNAUTHORIZED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'PAYMENT_DECLINED'
  | 'WEBHOOK_PERMANENT_FAILURE'
  | 'VALIDATION_ERROR';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly retryAfterSeconds?: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode = 400,
    options?: { retryAfterSeconds?: number; details?: Record<string, unknown> }
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.details = options?.details;
  }

  toResponseBody() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.retryAfterSeconds ? { retryAfterSeconds: this.retryAfterSeconds } : {}),
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}
`,
  },
  {
    path: 'src/auth/tokenStore.ts',
    content: `import crypto from 'crypto';

export interface StoredRefreshToken {
  hash: string;
  userId: string;
  familyId: string;
  issuedAtMs: number;
  expiresAtMs: number;
  revokedAtMs?: number;
  replacedByHash?: string;
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/**
 * Repository storing SHA-256 hashes of refresh tokens indexed by hash and familyId.
 * Raw refresh tokens are never persisted to disk or database.
 */
export class RefreshTokenStore {
  private byHash = new Map<string, StoredRefreshToken>();
  private byFamily = new Map<string, Set<string>>();

  async save(record: StoredRefreshToken): Promise<void> {
    this.byHash.set(record.hash, record);
    let set = this.byFamily.get(record.familyId);
    if (!set) {
      set = new Set();
      this.byFamily.set(record.familyId, set);
    }
    set.add(record.hash);
  }

  async findByHash(hash: string): Promise<StoredRefreshToken | null> {
    return this.byHash.get(hash) ?? null;
  }

  async markRotated(oldHash: string, newHash: string, nowMs: number): Promise<void> {
    const existing = this.byHash.get(oldHash);
    if (!existing) return;
    existing.revokedAtMs = nowMs;
    existing.replacedByHash = newHash;
  }

  async revokeFamily(familyId: string, nowMs: number): Promise<number> {
    const hashes = this.byFamily.get(familyId);
    if (!hashes) return 0;
    let count = 0;
    for (const hash of hashes) {
      const record = this.byHash.get(hash);
      if (record && !record.revokedAtMs) {
        record.revokedAtMs = nowMs;
        count += 1;
      }
    }
    return count;
  }
}
`,
  },
  {
    path: 'src/auth/tokenService.ts',
    content: `import crypto from 'crypto';
import { AppConfig } from '../config/env';
import { AppError } from '../errors/AppError';
import { hashRefreshToken, RefreshTokenStore } from './tokenStore';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  familyId: string;
}

export interface AccessTokenClaims {
  sub: string;
  familyId: string;
  iat: number;
  exp: number;
}

export class TokenService {
  constructor(
    private readonly config: AppConfig,
    private readonly store: RefreshTokenStore
  ) {}

  private signAccessToken(userId: string, familyId: string, nowMs: number): string {
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + this.config.accessTokenTtlSeconds;
    const payload = Buffer.from(JSON.stringify({ sub: userId, familyId, iat, exp })).toString('base64url');
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.config.jwtSigningSecret)
      .update(\`\${header}.\${payload}\`)
      .digest('base64url');
    return \`\${header}.\${payload}.\${sig}\`;
  }

  /**
   * Issues a brand-new access/refresh token pair inside a new rotation family.
   */
  async issueInitialPair(userId: string, nowMs = Date.now()): Promise<TokenPair> {
    const familyId = crypto.randomUUID();
    const rawRefresh = crypto.randomBytes(32).toString('base64url');
    const hash = hashRefreshToken(rawRefresh);

    await this.store.save({
      hash,
      userId,
      familyId,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + this.config.refreshTokenTtlSeconds * 1000,
    });

    return {
      accessToken: this.signAccessToken(userId, familyId, nowMs),
      refreshToken: rawRefresh,
      expiresInSeconds: this.config.accessTokenTtlSeconds,
      familyId,
    };
  }

  /**
   * Rotates a refresh token and mints a fresh access token.
   *
   * Failure handling:
   * - Unknown hash -> throws TOKEN_REVOKED (401).
   * - Expired refresh token -> revokes the token and throws TOKEN_EXPIRED (401).
   * - Reused/already-rotated token outside TOKEN_REUSE_GRACE_MS -> revokes the
   *   entire family to contain theft and throws TOKEN_REUSE_DETECTED (401).
   * - Reused within TOKEN_REUSE_GRACE_MS (concurrent browser tabs) -> throws
   *   TOKEN_REVOKED without killing the active family.
   */
  async refreshAccessToken(rawRefreshToken: string, nowMs = Date.now()): Promise<TokenPair> {
    const presentedHash = hashRefreshToken(rawRefreshToken);
    const existing = await this.store.findByHash(presentedHash);

    if (!existing) {
      throw new AppError('TOKEN_REVOKED', 'Refresh token is invalid or unrecognized.', 401);
    }

    if (existing.expiresAtMs <= nowMs) {
      await this.store.markRotated(presentedHash, 'expired', nowMs);
      throw new AppError('TOKEN_EXPIRED', 'Refresh token has expired. Sign in again.', 401);
    }

    if (existing.revokedAtMs) {
      const elapsedMs = nowMs - existing.revokedAtMs;
      if (existing.replacedByHash && elapsedMs <= this.config.tokenReuseGraceMs) {
        throw new AppError(
          'TOKEN_REVOKED',
          'Refresh token was just rotated by a concurrent request.',
          401,
          { details: { withinGraceWindow: true } }
        );
      }

      const revokedCount = await this.store.revokeFamily(existing.familyId, nowMs);
      throw new AppError(
        'TOKEN_REUSE_DETECTED',
        'Revoked refresh token was replayed. Entire session family invalidated.',
        401,
        { details: { familyId: existing.familyId, revokedCount } }
      );
    }

    const nextRawRefresh = crypto.randomBytes(32).toString('base64url');
    const nextHash = hashRefreshToken(nextRawRefresh);

    await this.store.save({
      hash: nextHash,
      userId: existing.userId,
      familyId: existing.familyId,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + this.config.refreshTokenTtlSeconds * 1000,
    });
    await this.store.markRotated(presentedHash, nextHash, nowMs);

    return {
      accessToken: this.signAccessToken(existing.userId, existing.familyId, nowMs),
      refreshToken: nextRawRefresh,
      expiresInSeconds: this.config.accessTokenTtlSeconds,
      familyId: existing.familyId,
    };
  }

  verifyAccessToken(token: string, nowMs = Date.now()): AccessTokenClaims {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new AppError('UNAUTHORIZED', 'Malformed bearer token.', 401);
    }
    const [header, payload, signature] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.config.jwtSigningSecret)
      .update(\`\${header}.\${payload}\`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new AppError('UNAUTHORIZED', 'Invalid token signature.', 401);
    }

    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AccessTokenClaims;
    if (claims.exp * 1000 <= nowMs) {
      throw new AppError('TOKEN_EXPIRED', 'Access token has expired. Use refreshAccessToken().', 401);
    }
    return claims;
  }
}
`,
  },
  {
    path: 'src/auth/middleware.ts',
    content: `import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/AppError';
import { AccessTokenClaims, TokenService } from './tokenService';

export interface AuthenticatedRequest extends Request {
  auth?: AccessTokenClaims;
}

/**
 * Express middleware enforcing Bearer JWT verification on protected API routes.
 * Clients receiving error code TOKEN_EXPIRED should call POST /v1/auth/refresh.
 */
export function requireAuth(tokenService: TokenService) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      const err = new AppError('UNAUTHORIZED', 'Missing Bearer authorization header.', 401);
      res.status(err.statusCode).json(err.toResponseBody());
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    try {
      req.auth = tokenService.verifyAccessToken(token);
      next();
    } catch (error) {
      if (error instanceof AppError) {
        res.status(error.statusCode).json(error.toResponseBody());
        return;
      }
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication failed.' } });
    }
  };
}
`,
  },
  {
    path: 'src/webhooks/retryPolicy.ts',
    content: `import { AppConfig } from '../config/env';

export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
  maxRetries: number;
}

const PERMANENT_HTTP_STATUSES = new Set([400, 401, 403, 404, 410, 422]);

export function createBackoffOptions(config: AppConfig): BackoffOptions {
  return {
    baseMs: config.webhookBackoffBaseMs,
    maxMs: config.webhookBackoffMaxMs,
    maxRetries: config.webhookMaxRetries,
  };
}

/**
 * Computes jittered exponential backoff delay in milliseconds for webhook retries.
 * Formula: min(maxMs, baseMs * 2^attempt) * jitter(0.8..1.2)
 */
export function retryBackoffMs(attempt: number, options: BackoffOptions, rng = Math.random): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = options.baseMs * Math.pow(2, safeAttempt);
  const capped = Math.min(options.maxMs, raw);
  const jitter = 0.8 + rng() * 0.4;
  return Math.round(capped * jitter);
}

/**
 * Determines whether an HTTP response status or network error should trigger a retry.
 * 4xx client configuration errors (except 408 and 429) are never retried.
 */
export function shouldRetryWebhook(attempt: number, maxRetries: number, statusCode?: number): boolean {
  if (attempt >= maxRetries) return false;
  if (statusCode === undefined) return true; // network timeout or DNS reset
  if (statusCode === 408 || statusCode === 429) return true;
  if (PERMANENT_HTTP_STATUSES.has(statusCode)) return false;
  return statusCode >= 500;
}
`,
  },
  {
    path: 'src/webhooks/dispatcher.ts',
    content: `import crypto from 'crypto';
import { AppConfig } from '../config/env';
import { AppError } from '../errors/AppError';
import { createBackoffOptions, retryBackoffMs, shouldRetryWebhook } from './retryPolicy';

export interface WebhookEvent {
  id: string;
  type: 'payment.succeeded' | 'payment.failed' | 'refund.created';
  endpointUrl: string;
  payload: Record<string, unknown>;
}

export interface DeliveryAttemptResult {
  delivered: boolean;
  attempts: number;
  lastStatus?: number;
  totalDelayMs: number;
  routedToDeadLetter: boolean;
}

export function signWebhookPayload(secret: string, timestamp: number, body: string): string {
  const signedContent = \`\${timestamp}.\${body}\`;
  const digest = crypto.createHmac('sha256', secret).update(signedContent, 'utf8').digest('hex');
  return \`t=\${timestamp},v1=\${digest}\`;
}

/**
 * Dispatches a signed webhook event using HMAC-SHA256 signatures and
 * jittered exponential backoff configured by WEBHOOK_MAX_RETRIES and WEBHOOK_BACKOFF_BASE_MS.
 */
export async function dispatchWebhook(
  event: WebhookEvent,
  config: AppConfig,
  deps?: {
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
  }
): Promise<DeliveryAttemptResult> {
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const sleep = deps?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const backoff = createBackoffOptions(config);
  const body = JSON.stringify({ id: event.id, type: event.type, data: event.payload });

  let lastStatus: number | undefined;
  let totalDelayMs = 0;

  for (let attempt = 0; attempt <= backoff.maxRetries; attempt += 1) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signWebhookPayload(config.webhookSigningSecret, timestamp, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.webhookTimeoutMs);

    try {
      const response = await fetchImpl(event.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Acme-Signature': signature,
          'X-Acme-Delivery-Attempt': String(attempt + 1),
        },
        body,
        signal: controller.signal,
      });

      lastStatus = response.status;
      if (response.ok) {
        return {
          delivered: true,
          attempts: attempt + 1,
          lastStatus,
          totalDelayMs,
          routedToDeadLetter: false,
        };
      }
    } catch {
      lastStatus = undefined;
    } finally {
      clearTimeout(timer);
    }

    if (!shouldRetryWebhook(attempt, backoff.maxRetries, lastStatus)) {
      if (lastStatus !== undefined && lastStatus >= 400 && lastStatus < 500 && lastStatus !== 429) {
        throw new AppError(
          'WEBHOOK_PERMANENT_FAILURE',
          \`Webhook \${event.id} permanently rejected with HTTP \${lastStatus}.\`,
          502,
          { details: { eventId: event.id, status: lastStatus } }
        );
      }
      break;
    }

    const delayMs = retryBackoffMs(attempt, backoff);
    totalDelayMs += delayMs;
    await sleep(delayMs);
  }

  return {
    delivered: false,
    attempts: backoff.maxRetries + 1,
    lastStatus,
    totalDelayMs,
    routedToDeadLetter: true,
  };
}
`,
  },
  {
    path: 'src/rateLimit/tokenBucket.ts',
    content: `import type { Request, Response, NextFunction } from 'express';
import { AppConfig } from '../config/env';
import { AppError } from '../errors/AppError';

interface BucketState {
  tokens: number;
  lastRefillMs: number;
}

/**
 * In-memory token bucket rate limiter keyed by merchant API key or client IP.
 * Refills at RATE_LIMIT_RPS tokens per second up to RATE_LIMIT_BURST capacity.
 */
export class TokenBucketLimiter {
  private buckets = new Map<string, BucketState>();

  constructor(
    private readonly refillRatePerSecond: number,
    private readonly burstCapacity: number
  ) {}

  consume(key: string, cost = 1, nowMs = Date.now()): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.burstCapacity, lastRefillMs: nowMs };
      this.buckets.set(key, bucket);
    }

    const elapsedSeconds = Math.max(0, (nowMs - bucket.lastRefillMs) / 1000);
    bucket.tokens = Math.min(this.burstCapacity, bucket.tokens + elapsedSeconds * this.refillRatePerSecond);
    bucket.lastRefillMs = nowMs;

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterSeconds: 0,
      };
    }

    const deficit = cost - bucket.tokens;
    const retryAfterSeconds = Math.ceil(deficit / this.refillRatePerSecond);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }
}

export function createRateLimitMiddleware(config: AppConfig) {
  const limiter = new TokenBucketLimiter(config.rateLimitRps, config.rateLimitBurst);

  return (req: Request, res: Response, next: NextFunction): void => {
    const apiKey = typeof req.headers['x-merchant-key'] === 'string'
      ? req.headers['x-merchant-key']
      : req.ip || 'anonymous';

    const verdict = limiter.consume(apiKey, 1);
    res.setHeader('X-RateLimit-Remaining', String(verdict.remaining));

    if (!verdict.allowed) {
      res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
      const err = new AppError(
        'RATE_LIMIT_EXCEEDED',
        \`Rate limit exceeded. Retry in \${verdict.retryAfterSeconds}s.\`,
        429,
        { retryAfterSeconds: verdict.retryAfterSeconds }
      );
      res.status(err.statusCode).json(err.toResponseBody());
      return;
    }

    next();
  };
}
`,
  },
  {
    path: 'src/routes/payments.ts',
    content: `import { Router, Response } from 'express';
import crypto from 'crypto';
import { AppConfig } from '../config/env';
import { AuthenticatedRequest, requireAuth } from '../auth/middleware';
import { TokenService } from '../auth/tokenService';
import { createRateLimitMiddleware } from '../rateLimit/tokenBucket';
import { dispatchWebhook } from '../webhooks/dispatcher';
import { AppError } from '../errors/AppError';

export function createPaymentsRouter(config: AppConfig, tokenService: TokenService): Router {
  const router = Router();
  const rateLimit = createRateLimitMiddleware(config);
  const auth = requireAuth(tokenService);

  /**
   * POST /v1/payments
   * Applies rate limiting first to shed abusive bursts before JWT verification,
   * then validates payload and dispatches an async payment.succeeded webhook.
   */
  router.post('/v1/payments', rateLimit, auth, async (req: AuthenticatedRequest, res: Response) => {
    const { amountCents, currency, merchantWebhookUrl } = req.body ?? {};
    if (!Number.isInteger(amountCents) || amountCents <= 0 || typeof currency !== 'string') {
      const err = new AppError('VALIDATION_ERROR', 'amountCents (positive integer) and currency are required.', 400);
      res.status(err.statusCode).json(err.toResponseBody());
      return;
    }

    const paymentId = \`pay_\${crypto.randomBytes(8).toString('hex')}\`;
    if (typeof merchantWebhookUrl === 'string' && merchantWebhookUrl.startsWith('https://')) {
      void dispatchWebhook(
        {
          id: \`evt_\${crypto.randomBytes(6).toString('hex')}\`,
          type: 'payment.succeeded',
          endpointUrl: merchantWebhookUrl,
          payload: { paymentId, amountCents, currency, userId: req.auth?.sub },
        },
        config
      );
    }

    res.status(201).json({ id: paymentId, status: 'succeeded', amountCents, currency });
  });

  router.post('/v1/auth/refresh', rateLimit, async (req, res) => {
    const { refreshToken } = req.body ?? {};
    if (typeof refreshToken !== 'string' || refreshToken.length < 16) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'refreshToken is required.' } });
      return;
    }
    try {
      const pair = await tokenService.refreshAccessToken(refreshToken);
      res.json(pair);
    } catch (error) {
      if (error instanceof AppError) {
        res.status(error.statusCode).json(error.toResponseBody());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected refresh failure.' } });
    }
  });

  return router;
}
`,
  },
  {
    path: 'openapi.yaml',
    content: `openapi: 3.1.0
info:
  title: Acme Payments Gateway API
  version: 1.4.0
  description: Merchant payment processing, token rotation, and signed webhook dispatch.
paths:
  /v1/auth/refresh:
    post:
      summary: Rotate a refresh token and obtain a new access token
      operationId: refreshAccessToken
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [refreshToken]
              properties:
                refreshToken:
                  type: string
      responses:
        '200':
          description: Fresh JWT access token and single-use refresh token
        '401':
          description: Token expired, revoked, or reuse detected across family
  /v1/payments:
    post:
      summary: Create and settle a merchant payment
      operationId: createPayment
      security:
        - bearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [amountCents, currency]
              properties:
                amountCents:
                  type: integer
                  minimum: 1
                currency:
                  type: string
                  example: USD
                merchantWebhookUrl:
                  type: string
                  format: uri
      responses:
        '201':
          description: Payment succeeded
        '401':
          description: Unauthorized or expired access token
        '429':
          description: Token bucket rate limit exceeded
`,
  },
  {
    path: 'docs/adr/001-token-rotation.md',
    content: `# ADR 001: Rotating Refresh Tokens Over Long-Lived JWTs

- Status: Accepted
- Date: 2026-08-14

## Context

Earlier iterations of the payments gateway issued 7-day JWT access tokens. When a merchant dashboard credential leaked, we had no way to revoke active sessions without rotating the global \`JWT_SIGNING_SECRET\` and logging out every customer.

## Decision

We now issue short-lived **15-minute access tokens** (\`ACCESS_TOKEN_TTL_SECONDS=900\`) alongside **single-use rotating refresh tokens** stored strictly as SHA-256 hashes inside \`RefreshTokenStore\`.

Every call to \`refreshAccessToken()\` belongs to a \`familyId\`. If a previously rotated refresh token is presented **after** the \`TOKEN_REUSE_GRACE_MS\` window (default \`5000\` ms), we treat it as token theft and immediately call \`revokeFamily()\` to invalidate the entire session chain.

## Consequences

- Clients must retry HTTP 401 responses carrying error code \`TOKEN_EXPIRED\` by calling \`POST /v1/auth/refresh\`.
- Concurrent requests from multiple browser tabs inside the 5-second grace window fail gracefully with \`TOKEN_REVOKED\` without terminating the healthy session.
`,
  },
  {
    path: 'docs/adr/002-webhook-retries.md',
    content: `# ADR 002: Jittered Exponential Backoff for Webhook Delivery

- Status: Accepted
- Date: 2026-09-02

## Context

Merchant webhook endpoints experience brief outages during deploys. Fixed-interval retries caused thundering-herd spikes against recovering servers, while retrying 4xx configuration mistakes wasted worker capacity.

## Decision

All outbound deliveries use \`retryBackoffMs()\` with bounded exponential backoff (\`WEBHOOK_BACKOFF_BASE_MS\` × 2^attempt, capped at \`WEBHOOK_BACKOFF_MAX_MS\`) plus ±20% random jitter, up to \`WEBHOOK_MAX_RETRIES\` attempts.

Only timeouts, \`408\`, \`429\`, and \`5xx\` responses are retried. Permanent client errors (\`400\`, \`401\`, \`403\`, \`404\`, \`410\`, \`422\`) immediately throw \`WEBHOOK_PERMANENT_FAILURE\` and skip retry loops. Exhausted events are flagged \`routedToDeadLetter: true\`.
`,
  },
  {
    path: 'package.json',
    content: `{
  "name": "acme-payments-gateway",
  "version": "1.4.0",
  "private": true,
  "license": "MIT",
  "dependencies": {
    "express": "4.18.2",
    "jsonwebtoken": "9.0.0",
    "lodash": "4.17.20",
    "zod": "^3.22.4"
  },
  "devDependencies": {
    "typescript": "5.4.5",
    "vitest": "^1.5.0"
  }
}
`,
  },
  {
    path: 'requirements.txt',
    content: `# Core gateway diagnostic scripts
requests==2.28.1
pyyaml==5.3.1
cryptography>=41.0.0
`,
  },
  {
    path: 'services/billing-worker/requirements.txt',
    content: `# Async invoice reconciliation worker
requests==2.31.0
urllib3==1.26.15
pydantic>=2.0,<3.0
`,
  },
];
