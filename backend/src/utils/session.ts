import type { CookieOptions, Request, Response } from 'express';
import type { AppConfig } from '../config/env';

/** The session cookie. HttpOnly, so page scripts (including injected ones) can never read the token. */
export const SESSION_COOKIE = 'gigflow_session';

const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** "7d" / "12h" / "15m" / "30s" -> milliseconds. JWT_EXPIRES_IN is validated to this shape at boot. */
export const durationMs = (value: string): number => {
  const m = /^(\d+)([smhd])$/.exec(value);
  return m ? Number(m[1]) * UNIT_MS[m[2]] : 0;
};

/**
 * Cookie settings. SameSite=Lax means a browser only attaches the cookie to requests that come from this
 * site, which is why the frontend and API must share a site (see docs/SECURITY.md). `Secure` is on in
 * production so the cookie never travels over plain http. The path is limited to the API.
 */
export const sessionCookieOptions = (cfg: Pick<AppConfig, 'isProduction' | 'jwtExpiresIn'>): CookieOptions => ({
  httpOnly: true,
  secure: cfg.isProduction,
  sameSite: 'lax',
  path: '/api',
  maxAge: durationMs(cfg.jwtExpiresIn),
});

export const setSessionCookie = (res: Response, cfg: Pick<AppConfig, 'isProduction' | 'jwtExpiresIn'>, token: string): void => {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(cfg));
};

export const clearSessionCookie = (res: Response, cfg: Pick<AppConfig, 'isProduction' | 'jwtExpiresIn'>): void => {
  const { maxAge: _maxAge, ...opts } = sessionCookieOptions(cfg);
  res.clearCookie(SESSION_COOKIE, opts);
};

/** Minimal Cookie-header parser (avoids a new dependency). Malformed pairs are skipped, never thrown on. */
export const parseCookies = (header: string | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    let value = part.slice(i + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
    try {
      value = decodeURIComponent(value);
    } catch {
      continue;
    }
    if (!(name in out)) out[name] = value; // first one wins
  }
  return out;
};

export const sessionTokenFrom = (req: Request): string | undefined => parseCookies(req.headers.cookie)[SESSION_COOKIE] || undefined;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const isSafeMethod = (method: string): boolean => SAFE_METHODS.has(method.toUpperCase());
