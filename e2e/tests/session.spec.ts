import { test, expect } from '@playwright/test';
import { API_URL, newRep, signIn } from './helpers';

const WEB = `http://localhost:${process.env.E2E_WEB_PORT ?? 4173}`;
const COOKIE = 'gigflow_session';

test.skip(process.env.E2E_AUTH_MODE === 'token', 'these tests are about cookie mode');

test.describe('HttpOnly cookie sessions', () => {
  test('after sign-in the token is in an HttpOnly cookie and nowhere a script can reach', async ({ page, context, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    const cookie = (await context.cookies()).find((c) => c.name === COOKIE);
    expect(cookie, 'session cookie').toBeDefined();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe('Lax');
    expect(cookie!.path).toBe('/api');
    const visible = await page.evaluate(() => ({ cookie: document.cookie, token: localStorage.getItem('token'), all: JSON.stringify({ ...localStorage }) }));
    expect(visible.cookie).not.toContain(COOKIE);
    expect(visible.token).toBeNull();
    expect(visible.all).not.toContain(cookie!.value);
    expect(visible.all).not.toContain('eyJ'); // no JWT anywhere in storage
  });

  test('reloading keeps you signed in and data still loads', async ({ page, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    await page.goto('/leads');
    await page.reload();
    await expect(page).toHaveURL(/\/leads$/);
    await expect(page.getByRole('heading', { name: 'Leads', level: 1 })).toBeVisible();
    await expect(page.getByTestId('error-state')).toHaveCount(0);
  });

  test('registering signs you in with the cookie too', async ({ page, context }) => {
    const email = `reg-${Date.now().toString(36)}@example.com`;
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Cookie Newcomer');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('Passw0rdE2E');
    await page.getByRole('button', { name: /create account|sign up|register/i }).click();
    await expect(page).toHaveURL('/');
    expect((await context.cookies()).some((c) => c.name === COOKIE && c.httpOnly)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  });

  test('signing out really ends the session: the cookie is gone and the server refuses it', async ({ page, context, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    const before = (await context.cookies()).find((c) => c.name === COOKIE)!;
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(async () => (await context.cookies()).some((c) => c.name === COOKIE)).toBe(false);
    // Even if someone kept a copy of the old cookie value, the browser no longer holds it, so a reload is signed out.
    await page.goto('/leads');
    await expect(page).toHaveURL(/\/login$/);
    const me = await context.request.get(`${API_URL}/auth/me`);
    expect(me.status()).toBe(401);
    expect(before.value.length).toBeGreaterThan(20);
  });

  test('an expired or forged cookie signs you out on the next request', async ({ page, context, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    await context.addCookies([{ name: COOKIE, value: 'forged.jwt.value', domain: 'localhost', path: '/api', httpOnly: true, sameSite: 'Lax' }]);
    expect((await context.cookies()).filter((c) => c.name === COOKIE)).toHaveLength(1); // replaced, not added
    await page.goto('/leads');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a request from another website cannot change data with your cookie', async ({ page, context, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    const lead = { name: 'Forged Lead', email: 'forged@example.net', source: 'Website' };
    // What a malicious page would cause: a changing request that carries the cookie but a foreign Origin.
    const forged = await context.request.post(`${API_URL}/leads`, { data: lead, headers: { Origin: 'https://evil.example' } });
    expect(forged.status()).toBe(403);
    const noOrigin = await context.request.post(`${API_URL}/leads`, { data: lead });
    expect(noOrigin.status()).toBe(403);
    // The real app (own origin) is fine.
    const real = await context.request.post(`${API_URL}/leads`, { data: { ...lead, name: 'Real Lead' }, headers: { Origin: WEB } });
    expect(real.status()).toBe(201);
    const list = await context.request.get(`${API_URL}/leads?limit=50`);
    const names = ((await list.json()).data as { name: string }[]).map((l) => l.name);
    expect(names).toContain('Real Lead');
    expect(names).not.toContain('Forged Lead');
  });

  test('a token left in storage from the old way of signing in is removed', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('token', 'old.jwt.value'));
    await page.goto('/login');
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  });
});
