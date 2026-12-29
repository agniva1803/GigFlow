import request from 'supertest';
import { app } from './testApp';
import { getConfig } from '../config/env';
import { SESSION_COOKIE, durationMs, parseCookies, sessionCookieOptions } from '../utils/session';

const ORIGIN = getConfig().corsOrigins[0];
const creds = { name: 'Cookie User', email: 'cookie@example.com', password: 'password1' };

const cookieHeader = (res: request.Response): string => {
  const raw = (res.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!raw) throw new Error('no session cookie was set');
  return raw.split(';')[0]; // name=value, as a browser would send it back
};
const setCookieLine = (res: request.Response): string =>
  (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(`${SESSION_COOKIE}=`)) as string;

describe('HttpOnly session cookie', () => {
  describe('login and register set it', () => {
    it('login sets an HttpOnly, SameSite=Lax cookie limited to /api, and still returns the token', async () => {
      await request(app).post('/api/auth/register').send(creds);
      const res = await request(app).post('/api/auth/login').send({ email: creds.email, password: creds.password });
      expect(res.status).toBe(200);
      expect(res.body.data.token).toBeDefined(); // API clients keep working
      const line = setCookieLine(res);
      expect(line).toMatch(/HttpOnly/i);
      expect(line).toMatch(/SameSite=Lax/i);
      expect(line).toMatch(/Path=\/api/);
      expect(line).toContain(`Max-Age=${durationMs(getConfig().jwtExpiresIn) / 1000}`); // the cookie lives exactly as long as the token
      expect(durationMs(getConfig().jwtExpiresIn)).toBeGreaterThan(0);
      expect(line).not.toMatch(/Secure/i); // test environment is not production
    });

    it('register sets the cookie too, and it identifies the new user', async () => {
      const res = await request(app).post('/api/auth/register').send(creds);
      expect(res.status).toBe(201);
      const me = await request(app).get('/api/auth/me').set('Cookie', cookieHeader(res));
      expect(me.status).toBe(200);
      expect(me.body.data.email).toBe(creds.email);
    });

    it('a failed login sets no cookie', async () => {
      const res = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'password1' });
      expect(res.status).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('production cookies are Secure', () => {
      expect(sessionCookieOptions({ isProduction: true, jwtExpiresIn: '12h' })).toMatchObject({ secure: true, httpOnly: true, sameSite: 'lax', maxAge: 12 * 3600 * 1000 });
      expect(sessionCookieOptions({ isProduction: false, jwtExpiresIn: '7d' }).secure).toBe(false);
    });
  });

  describe('using the cookie', () => {
    let cookie: string;
    beforeEach(async () => {
      cookie = cookieHeader(await request(app).post('/api/auth/register').send(creds));
    });

    it('reads work with the cookie alone', async () => {
      const res = await request(app).get('/api/leads').set('Cookie', cookie);
      expect(res.status).toBe(200);
    });

    it('a tampered cookie is rejected as an invalid token', async () => {
      const res = await request(app).get('/api/auth/me').set('Cookie', `${cookie}x`);
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Invalid token');
    });

    it('a garbage Cookie header is just "not signed in", never a crash', async () => {
      const res = await request(app).get('/api/auth/me').set('Cookie', '===; ;;a; %E0%A4%A=1');
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Access token is required');
    });

    it('a bearer header takes priority over the cookie', async () => {
      const good = (await request(app).post('/api/auth/login').send({ email: creds.email, password: creds.password })).body.data.token;
      const res = await request(app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=garbage`).set('Authorization', `Bearer ${good}`);
      expect(res.status).toBe(200);
    });

    it('a deleted account stops working through its cookie at once', async () => {
      const { default: User } = await import('../models/User');
      await User.deleteOne({ email: creds.email });
      const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Account no longer exists');
    });
  });

  describe('CSRF defence: changes made with the cookie must come from an allowed origin', () => {
    let cookie: string;
    const lead = { name: 'Cookie Lead', email: 'lead@example.net', source: 'Website' };
    beforeEach(async () => {
      cookie = cookieHeader(await request(app).post('/api/auth/register').send(creds));
    });

    it('is refused with no Origin header', async () => {
      const res = await request(app).post('/api/leads').set('Cookie', cookie).send(lead);
      expect(res.status).toBe(403);
    });

    it('is refused from another site', async () => {
      const res = await request(app).post('/api/leads').set('Cookie', cookie).set('Origin', 'https://evil.example').send(lead);
      expect(res.status).toBe(403);
      expect((await request(app).get('/api/leads').set('Cookie', cookie)).body.data.length ?? 0).toBe(0); // nothing was created
    });

    it('is refused for every changing method, not just POST', async () => {
      for (const method of ['put', 'patch', 'delete'] as const) {
        const res = await request(app)[method]('/api/leads/507f1f77bcf86cd799439011').set('Cookie', cookie).set('Origin', 'https://evil.example').send({});
        expect(res.status).toBe(403);
      }
    });

    it('is allowed from the app origin', async () => {
      const res = await request(app).post('/api/leads').set('Cookie', cookie).set('Origin', ORIGIN).send(lead);
      expect(res.status).toBe(201);
    });

    it('reading needs no Origin (safe methods)', async () => {
      expect((await request(app).get('/api/leads').set('Cookie', cookie)).status).toBe(200);
    });

    it('bearer requests are not affected: they never needed an Origin', async () => {
      const token = (await request(app).post('/api/auth/login').send({ email: creds.email, password: creds.password })).body.data.token;
      const res = await request(app).post('/api/leads').set('Authorization', `Bearer ${token}`).send(lead);
      expect(res.status).toBe(201);
    });
  });

  describe('logout', () => {
    it('clears the cookie and needs no sign-in', async () => {
      const res = await request(app).post('/api/auth/logout');
      expect(res.status).toBe(200);
      const line = setCookieLine(res);
      expect(line).toMatch(/^gigflow_session=;/);
      expect(line).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(line).toMatch(/Path=\/api/);
      expect(line).toMatch(/HttpOnly/i);
    });
  });

  describe('CORS with credentials', () => {
    it('allows credentials only for the allow-listed origin', async () => {
      const ok = await request(app).options('/api/leads').set('Origin', ORIGIN).set('Access-Control-Request-Method', 'POST');
      expect(ok.headers['access-control-allow-credentials']).toBe('true');
      expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
      const evil = await request(app).options('/api/leads').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
      expect(evil.headers['access-control-allow-origin']).toBeUndefined();
      expect(evil.headers['access-control-allow-credentials']).toBeUndefined();
    });
  });

  describe('helpers', () => {
    it('parseCookies handles several cookies, quotes, encoding and junk', () => {
      expect(parseCookies('a=1; b="two"; c=%20x; d')).toEqual({ a: '1', b: 'two', c: ' x' });
      expect(parseCookies('a=1; a=2')).toEqual({ a: '1' });
      expect(parseCookies(undefined)).toEqual({});
    });
    it('durationMs understands the JWT_EXPIRES_IN formats', () => {
      expect(durationMs('7d')).toBe(7 * 86_400_000);
      expect(durationMs('12h')).toBe(12 * 3_600_000);
      expect(durationMs('15m')).toBe(900_000);
      expect(durationMs('30s')).toBe(30_000);
      expect(durationMs('bogus')).toBe(0);
    });
  });
});
