import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API_URL = `http://localhost:${process.env.E2E_API_PORT ?? 5100}/api`;
export const ADMIN = { email: 'e2e.admin@example.com', password: 'AdminPass123' };
export const PASSWORD = 'Passw0rdE2E';

let counter = 0;
export const uniq = (prefix: string): string => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export interface Rep {
  id: string;
  name: string;
  email: string;
  password: string;
  token: string;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Creates a fresh sales user through the API. Every test gets its own, so tests never share data. */
export const newRep = async (request: APIRequestContext, label = 'Rep'): Promise<Rep> => {
  const name = `${label} ${uniq('u')}`;
  const email = `${uniq('rep')}@example.com`;
  const res = await request.post(`${API_URL}/auth/register`, { data: { name, email, password: PASSWORD } });
  expect(res.ok(), `register failed: ${res.status()}`).toBeTruthy();
  const body = await res.json();
  return { id: body.data.user?._id ?? body.data.user?.id, name, email, password: PASSWORD, token: body.data.token };
};

export const adminToken = async (request: APIRequestContext): Promise<string> => {
  const res = await request.post(`${API_URL}/auth/login`, { data: ADMIN });
  expect(res.ok(), 'admin login failed: is the E2E server running?').toBeTruthy();
  return (await res.json()).data.token;
};

export const signIn = async (page: Page, who: { email: string; password: string }): Promise<void> => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL('/');
};

export const stageKeys = async (request: APIRequestContext, token: string): Promise<Record<string, string>> => {
  const res = await request.get(`${API_URL}/stages`, { headers: auth(token) });
  const out: Record<string, string> = {};
  for (const s of (await res.json()).data as { key: string; label: string }[]) out[s.label] = s.key;
  return out;
};

export const createLead = async (request: APIRequestContext, token: string, data: Record<string, unknown> = {}): Promise<{ _id: string; name: string; status: string }> => {
  const res = await request.post(`${API_URL}/leads`, { headers: auth(token), data: { name: uniq('Lead'), email: `${uniq('l')}@example.com`, source: 'Website', ...data } });
  expect(res.ok(), `create lead failed: ${res.status()}`).toBeTruthy();
  return (await res.json()).data;
};

export const getLead = async (request: APIRequestContext, token: string, id: string) => {
  const res = await request.get(`${API_URL}/leads/${id}`, { headers: auth(token) });
  return { status: res.status(), body: await res.json() };
};

export const updateLead = async (request: APIRequestContext, token: string, id: string, data: Record<string, unknown>) => {
  const res = await request.put(`${API_URL}/leads/${id}`, { headers: auth(token), data });
  expect(res.ok(), `update lead failed: ${res.status()}`).toBeTruthy();
};

export const addTask = async (request: APIRequestContext, token: string, leadId: string, title: string, hoursFromNow: number) => {
  const res = await request.post(`${API_URL}/leads/${leadId}/tasks`, { headers: auth(token), data: { title, dueAt: new Date(Date.now() + hoursFromNow * 3600e3).toISOString() } });
  expect(res.ok(), `add task failed: ${res.status()}`).toBeTruthy();
  return (await res.json()).data;
};

export const myTasks = async (request: APIRequestContext, token: string): Promise<{ _id: string; title: string; completedAt: string | null }[]> => {
  const res = await request.get(`${API_URL}/tasks?state=all&dayStart=2000-01-01T00:00:00Z&dayEnd=2100-01-01T00:00:00Z&limit=200`, { headers: auth(token) });
  return (await res.json()).data;
};

export const score = async (request: APIRequestContext, token: string, id: string) => {
  const res = await request.get(`${API_URL}/leads/${id}/score`, { headers: auth(token) });
  return (await res.json()).data;
};

/**
 * Elements that stick out past the right edge of a `vw`-wide screen and are NOT inside a container the user can scroll
 * (overflow auto/scroll). `document.scrollWidth` alone is not enough: a parent with overflow:hidden clips such
 * content silently, so the page "does not scroll" while part of it is cut off.
 */
export const clippedOrOverflowing = (page: Page, vw: number): Promise<string[]> =>
  page.evaluate((vw) => {
    const out: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.position === 'fixed') continue;
      let scrollable = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if ((ox === 'auto' || ox === 'scroll') && p.getBoundingClientRect().right <= vw + 1) { scrollable = true; break; }
      }
      if (!scrollable) out.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).slice(0, 3).join('.') : ''} right=${Math.round(r.right)}`);
    }
    return out.slice(0, 8);
  }, vw);

/**
 * `vw` is the width the test asked for. It is passed in on purpose: in mobile emulation Chrome widens the layout
 * viewport to fit overflowing content, so `window.innerWidth` would silently grow with the very bug being tested.
 */
export const noHorizontalScroll = (page: Page, vw: number): Promise<boolean> => page.evaluate((vw) => document.documentElement.scrollWidth <= vw + 1, vw);

/** Collects uncaught page errors and console errors so a test can assert the page stayed healthy. */
export const watchErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    // Expected: a rejected request (4xx) is logged by the browser; web fonts are blocked in sandboxes.
    if (/Failed to load resource|fonts\.(googleapis|gstatic)|ERR_TUNNEL|ERR_CONNECTION/.test(t)) return;
    errors.push(`console: ${t}`);
  });
  return errors;
};
