import { z } from 'zod';

/**
 * Centralised, validated runtime configuration.
 *
 * Why this exists: the previous code read `process.env.X` all over the place
 * and fell back to insecure defaults (`origin: '*'`, a guessable JWT secret in
 * docker-compose). A single typed module that FAILS FAST at boot, reporting
 * every problem at once, means a misconfigured deploy never starts serving
 * traffic with weak settings.
 */

/** Values people copy from .env.example and forget to change. */
const PLACEHOLDER_SECRET =
  /change[-_ ]?(this|me|in)|^your[-_ ]|example|placeholder|^(secret|password|changeme)/i;

/** Treat empty strings (common in docker-compose / .env files) as "unset". */
const emptyToUndefined = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const optionalInt = (def: number, min: number, max: number) =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().min(min).max(max).default(def));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: optionalInt(5000, 1, 65535),
  MONGODB_URI: z.preprocess(emptyToUndefined, z.string().optional()),
  JWT_SECRET: z.string({ error: 'JWT_SECRET is required' }),
  JWT_EXPIRES_IN: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .regex(/^\d+[smhd]$/, 'JWT_EXPIRES_IN must look like 15m, 12h or 7d')
      .default('7d')
  ),
  CLIENT_URL: z.string({ error: 'CLIENT_URL is required (comma-separated list of allowed origins)' }),
  TRUST_PROXY: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(10).optional()),
  RATE_LIMIT_WINDOW_MS: optionalInt(15 * 60 * 1000, 1000, 24 * 60 * 60 * 1000),
  RATE_LIMIT_AUTH_MAX: optionalInt(20, 1, 100000),
  RATE_LIMIT_API_MAX: optionalInt(300, 1, 100000),
  RATE_LIMIT_BULK_MAX: optionalInt(10, 1, 100000),

  // ---- AI Copilot (all optional). Without a key the built-in rule-based assistant runs (no outside AI);
  // set AI_BUILTIN=false to switch the Copilot off entirely when there is no key. ----
  // ---- Sample data (off by default). When on, a signed-in user can load and remove an example pipeline of their own. ----
  ENABLE_SAMPLE_DATA: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim().toLowerCase() : undefined),
    z.enum(['true', 'false', '1', '0', 'on', 'off', 'yes', 'no'], { error: 'ENABLE_SAMPLE_DATA must be true or false' }).default('false')
  ),
  ANTHROPIC_API_KEY: z.preprocess(emptyToUndefined, z.string().min(20).optional()),
  AI_BUILTIN: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim().toLowerCase() : undefined),
    z.enum(['true', 'false', '1', '0', 'on', 'off', 'yes', 'no'], { error: 'AI_BUILTIN must be true or false' }).default('true')
  ),
  AI_MODEL: z.preprocess(emptyToUndefined, z.string().min(3).max(100).default('claude-sonnet-5-5')),
  AI_MAX_STEPS: optionalInt(6, 1, 12),
  AI_STEP_TIMEOUT_MS: optionalInt(30000, 1000, 120000),
  AI_TOTAL_TIMEOUT_MS: optionalInt(90000, 2000, 300000),
  AI_MAX_OUTPUT_TOKENS: optionalInt(1500, 100, 8000),
  AI_DAILY_TOKEN_LIMIT: optionalInt(200000, 1000, 100000000),
  AI_RATE_LIMIT_MAX: optionalInt(20, 1, 10000),
  // Optional $/million-token prices for the cost estimate. Not hard-coded: prices change.
  AI_PRICE_INPUT_PER_MTOK: z.preprocess(emptyToUndefined, z.coerce.number().min(0).max(10000).optional()),
  AI_PRICE_OUTPUT_PER_MTOK: z.preprocess(emptyToUndefined, z.coerce.number().min(0).max(10000).optional()),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  mongoUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsOrigins: string[];
  trustProxy: number;
  /** Lets a signed-in user load/remove example data for themselves (ENABLE_SAMPLE_DATA). */
  sampleDataEnabled: boolean;
  rateLimit: { windowMs: number; authMax: number; apiMax: number; bulkMax: number; aiMax: number };
  ai: {
    enabled: boolean;
    /** 'anthropic' = a real model through the API key; 'builtin' = the rule-based assistant on this server; 'none' = off. */
    provider: 'anthropic' | 'builtin' | 'none';
    apiKey?: string;
    model: string;
    maxSteps: number;
    stepTimeoutMs: number;
    totalTimeoutMs: number;
    maxOutputTokens: number;
    dailyTokenLimit: number;
    priceInputPerMTok?: number;
    priceOutputPerMTok?: number;
  };
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

const parseOrigins = (raw: string): { origins: string[]; problems: string[] } => {
  const problems: string[] = [];
  const origins: string[] = [];
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === '*') {
      problems.push('CLIENT_URL must list exact origins; "*" is not allowed');
      continue;
    }
    try {
      const url = new URL(part);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('bad protocol');
      origins.push(url.origin);
    } catch {
      problems.push(`CLIENT_URL contains an invalid origin: "${part}"`);
    }
  }
  if (origins.length === 0 && problems.length === 0) problems.push('CLIENT_URL must contain at least one origin');
  return { origins, problems };
};

/** Parse and validate an environment object. Throws ConfigError listing every problem. */
export const parseEnv = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const problems: string[] = [];
  const result = envSchema.safeParse(env);

  if (!result.success) {
    for (const issue of result.error.issues) {
      problems.push(`${issue.path.join('.') || 'env'}: ${issue.message}`);
    }
    throw new ConfigError(problems);
  }

  const e = result.data;

  if (e.JWT_SECRET.length < 32) {
    problems.push('JWT_SECRET must be at least 32 characters (generate one: openssl rand -hex 48)');
  } else if (PLACEHOLDER_SECRET.test(e.JWT_SECRET)) {
    problems.push('JWT_SECRET looks like a placeholder from an example file; set a real random secret');
  }

  const { origins, problems: originProblems } = parseOrigins(e.CLIENT_URL);
  problems.push(...originProblems);

  if (e.NODE_ENV !== 'test' && !e.MONGODB_URI) {
    problems.push('MONGODB_URI is required');
  }

  if (problems.length > 0) throw new ConfigError(problems);

  const isProduction = e.NODE_ENV === 'production';
  const builtinOn = !['false', '0', 'off', 'no'].includes(e.AI_BUILTIN);
  const provider: AppConfig['ai']['provider'] = e.ANTHROPIC_API_KEY ? 'anthropic' : builtinOn ? 'builtin' : 'none';
  return {
    nodeEnv: e.NODE_ENV,
    isProduction,
    port: e.PORT,
    mongoUri: e.MONGODB_URI ?? '',
    jwtSecret: e.JWT_SECRET,
    jwtExpiresIn: e.JWT_EXPIRES_IN,
    corsOrigins: origins,
    sampleDataEnabled: ['true', '1', 'on', 'yes'].includes(e.ENABLE_SAMPLE_DATA),
    // Behind Render/nginx the client IP arrives in X-Forwarded-For. Without
    // trusting exactly one hop, express-rate-limit would key every user on the
    // proxy's IP (one user can lock out everybody) — or, if we trusted all
    // hops, an attacker could spoof the header to dodge the limit.
    trustProxy: e.TRUST_PROXY ?? (isProduction ? 1 : 0),
    rateLimit: {
      windowMs: e.RATE_LIMIT_WINDOW_MS,
      authMax: e.RATE_LIMIT_AUTH_MAX,
      apiMax: e.RATE_LIMIT_API_MAX,
      bulkMax: e.RATE_LIMIT_BULK_MAX,
      aiMax: e.AI_RATE_LIMIT_MAX,
    },
    ai: {
      enabled: provider !== 'none',
      provider,
      apiKey: e.ANTHROPIC_API_KEY,
      model: provider === 'builtin' ? 'built-in' : e.AI_MODEL,
      maxSteps: e.AI_MAX_STEPS,
      stepTimeoutMs: e.AI_STEP_TIMEOUT_MS,
      totalTimeoutMs: e.AI_TOTAL_TIMEOUT_MS,
      maxOutputTokens: e.AI_MAX_OUTPUT_TOKENS,
      dailyTokenLimit: e.AI_DAILY_TOKEN_LIMIT,
      priceInputPerMTok: e.AI_PRICE_INPUT_PER_MTOK,
      priceOutputPerMTok: e.AI_PRICE_OUTPUT_PER_MTOK,
    },
  };
};

let cached: AppConfig | null = null;

/** Lazily parsed, cached configuration for the running process. */
export const getConfig = (): AppConfig => {
  if (!cached) cached = parseEnv();
  return cached;
};

/** Test helper: drop the cache so the next getConfig() re-reads process.env. */
export const resetConfigCache = (): void => {
  cached = null;
};
