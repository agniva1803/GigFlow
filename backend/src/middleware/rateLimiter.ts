import rateLimit, { RateLimitRequestHandler } from 'express-rate-limit';
import { Request } from 'express';
import { AppConfig } from '../config/env';
import { AuthRequest } from '../types';

export interface RateLimiters {
  /** Login/register: the highest-value brute-force target. */
  authLimiter: RateLimitRequestHandler;
  /** Baseline for all /api traffic. */
  apiLimiter: RateLimitRequestHandler;
  /** Bulk import: up to 500 DB writes per request. */
  bulkImportLimiter: RateLimitRequestHandler;
  /** AI chat: each call can cost money, so it is limited per signed-in user (not per IP). */
  aiLimiter: RateLimitRequestHandler;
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
  aiLimiter: rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: cfg.aiMax,
    standardHeaders: true,
    legacyHeaders: false,
    // Mounted after authenticate, so a user id always exists; the IP fallback is never expected to be used.
    keyGenerator: (req: Request) => (req as AuthRequest).user?.id ?? 'anonymous',
    message: { success: false, message: 'Too many Copilot requests. Please wait a few minutes.' },
  }),
  bulkImportLimiter: rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: cfg.bulkMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Bulk import limit reached. Please try again later.' },
  }),
});
