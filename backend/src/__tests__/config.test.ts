import request from 'supertest';
import jwt from 'jsonwebtoken';
import { parseEnv, ConfigError } from '../config/env';
import { createApp } from '../app';
import { generateToken } from '../utils/jwt';
import User from '../models/User';

const GOOD_SECRET = 'a'.repeat(8) + 'k3j5h6g7f8d9s0a1q2w3e4r5t6y7u8i9';

const base = (over: Record<string, string | undefined> = {}): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb://localhost:27017/gigflow',
  JWT_SECRET: GOOD_SECRET,
  CLIENT_URL: 'https://app.example.com',
  ...over,
});

const problemsOf = (env: NodeJS.ProcessEnv): string => {
  try {
    parseEnv(env);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return (e as ConfigError).message;
  }
  throw new Error('expected parseEnv to throw');
};

describe('config validation (fail fast, no insecure defaults)', () => {
  it('accepts a valid production config', () => {
    const cfg = parseEnv(base());
    expect(cfg.corsOrigins).toEqual(['https://app.example.com']);
    expect(cfg.isProduction).toBe(true);
  });

  it('rejects a missing JWT_SECRET (no default is ever used)', () => {
    expect(problemsOf(base({ JWT_SECRET: undefined }))).toMatch(/JWT_SECRET/);
  });

  it('rejects a JWT_SECRET shorter than 32 characters', () => {
    expect(problemsOf(base({ JWT_SECRET: 'short-secret' }))).toMatch(/at least 32/);
  });

  it.each([
    'your-super-secret-jwt-key-change-in-production',
    'change-this-to-a-long-random-string-0123456789',
    'change-this-in-production-super-secret-key',
  ])('rejects the placeholder secret from an example file: %s', (secret) => {
    expect(problemsOf(base({ JWT_SECRET: secret }))).toMatch(/placeholder/);
  });

  it('rejects CLIENT_URL="*" (wildcard CORS)', () => {
    expect(problemsOf(base({ CLIENT_URL: '*' }))).toMatch(/not allowed/);
  });

  it('rejects an invalid or non-http origin', () => {
    expect(problemsOf(base({ CLIENT_URL: 'not a url' }))).toMatch(/invalid origin/);
    expect(problemsOf(base({ CLIENT_URL: 'ftp://files.example.com' }))).toMatch(/invalid origin/);
  });

  it('requires CLIENT_URL', () => {
    expect(problemsOf(base({ CLIENT_URL: undefined }))).toMatch(/CLIENT_URL/);
  });

  it('normalises a comma-separated origin list (strips paths and trailing slashes)', () => {
    const cfg = parseEnv(base({ CLIENT_URL: 'https://a.example.com/, http://localhost:5173/app ' }));
    expect(cfg.corsOrigins).toEqual(['https://a.example.com', 'http://localhost:5173']);
  });

  it('requires MONGODB_URI outside of tests, but not in tests', () => {
    expect(problemsOf(base({ MONGODB_URI: undefined }))).toMatch(/MONGODB_URI/);
    expect(problemsOf(base({ MONGODB_URI: '' }))).toMatch(/MONGODB_URI/);
    expect(() => parseEnv(base({ NODE_ENV: 'test', MONGODB_URI: undefined }))).not.toThrow();
  });

  it('reports every problem at once instead of one per restart', () => {
    const msg = problemsOf({ NODE_ENV: 'production', JWT_SECRET: 'x', CLIENT_URL: '*' });
    expect(msg).toMatch(/JWT_SECRET/);
    expect(msg).toMatch(/CLIENT_URL/);
    expect(msg).toMatch(/MONGODB_URI/);
  });

  it('trusts exactly one proxy hop in production and none elsewhere, unless overridden', () => {
    expect(parseEnv(base()).trustProxy).toBe(1);
    expect(parseEnv(base({ NODE_ENV: 'development' })).trustProxy).toBe(0);
    expect(parseEnv(base({ TRUST_PROXY: '2' })).trustProxy).toBe(2);
    expect(parseEnv(base({ TRUST_PROXY: '' })).trustProxy).toBe(1); // empty = unset
  });

  it('treats empty optional values as unset (docker-compose passes empty strings)', () => {
    const cfg = parseEnv(base({ PORT: '', JWT_EXPIRES_IN: '' }));
    expect(cfg.port).toBe(5000);
    expect(cfg.jwtExpiresIn).toBe('7d');
  });

  it('rejects a malformed JWT_EXPIRES_IN', () => {
    expect(problemsOf(base({ JWT_EXPIRES_IN: 'forever' }))).toMatch(/JWT_EXPIRES_IN/);
  });
});

describe('CORS allow-list', () => {
  const appFor = () => createApp(parseEnv(base({ NODE_ENV: 'test', CLIENT_URL: 'https://app.example.com' })));

  it('echoes the allowed origin', async () => {
    const res = await request(appFor()).get('/health').set('Origin', 'https://app.example.com');
    expect(res.headers['access-control-allow-origin']).toBe('https://app.example.com');
  });

  it('gives no CORS headers to an origin that is not on the list', async () => {
    const res = await request(appFor()).get('/health').set('Origin', 'https://evil.example.net');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not accept a look-alike origin (exact match, not prefix/substring)', async () => {
    const res = await request(appFor()).get('/health').set('Origin', 'https://app.example.com.evil.net');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('never answers with a wildcard', async () => {
    const res = await request(appFor()).get('/health').set('Origin', 'https://app.example.com');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });
});

describe('JWT hardening', () => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

  it('rejects an unsigned (alg: none) token', async () => {
    const user = await User.create({ name: 'Victim', email: 'v@example.com', password: 'password1', role: 'admin' });
    const forged = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: user._id.toString(), role: 'admin' })}.`;
    const res = await request(createApp(parseEnv(base({ NODE_ENV: 'test' })))).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with a different algorithm family (HS512)', async () => {
    const user = await User.create({ name: 'Victim', email: 'v2@example.com', password: 'password1', role: 'sales' });
    const token = jwt.sign({ id: user._id.toString(), role: 'sales' }, process.env.JWT_SECRET as string, { algorithm: 'HS512' });
    const res = await request(createApp(parseEnv(base({ NODE_ENV: 'test' })))).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('signs HS256 tokens that verify', async () => {
    const user = await User.create({ name: 'Ok', email: 'ok@example.com', password: 'password1', role: 'sales' });
    const token = generateToken(user._id.toString(), 'sales');
    expect(jwt.decode(token, { complete: true })?.header.alg).toBe('HS256');
  });
});
