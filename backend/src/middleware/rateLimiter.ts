import rateLimit, { RateLimitRequestHandler } from 'express-rate-limit';
import { AppConfig } from '../config/env';

export interface RateLimiters {
  /** Login/register: the highest-value brute-force target. */
  authLimiter: RateLimitRequestHandler;
  /** Baseline for all /api traffic. */
  apiLimiter: RateLimitRequestHandler;
  /** Bulk import: up to 500 DB writes per request. */
  bulkImportLimiter: RateLimitRequestHandler;
}

/**
 * Built from validated config (instead of module-level constants) so limits
 * are tunable per environment and tests can use their own app instance with
 * its own in-memory counters.
 */
export const createRateLimiters = (cfg: AppConfig['rateLimit']): RateLimiters => ({
  authLimiter: rateLimit({
    windowMs: cfg.windowMs,
    limit: cfg.authMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many authentication attempts. Please try again later.' },
  }),
  apiLimiter: rateLimit({
    windowMs: cfg.windowMs,
    limit: cfg.apiMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Please slow down.' },
  }),
  bulkImportLimiter: rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: cfg.bulkMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Bulk import limit reached. Please try again later.' },
  }),
});
