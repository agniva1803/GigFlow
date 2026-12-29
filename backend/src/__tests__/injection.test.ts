import request from 'supertest';
import { app } from './testApp';
import { neutralizeCsvCell, capRows, MAX_EXPORT_ROWS, leadsToCsv } from '../utils/csv';
import { escapeHtml, escapeRegex, sanitizeHeaderValue } from '../utils/security';
import { buildLeadAssignedEmail, buildStatusChangedEmail } from '../utils/email';
import { makeUser, auth, postLead, getLeadsAs } from './helpers';

describe('search is matched literally (regex / ReDoS / operator injection)', () => {
  it('regex metacharacters match literally, not as a pattern', async () => {
    const rep = await makeUser('sales');
    await postLead(rep, { name: 'Alice Smith', email: 'alice@example.com' });
    await postLead(rep, { name: 'Bob Jones', email: 'bob@example.com' });

    // As an unescaped pattern `.*` would match every lead.
    expect((await getLeadsAs(rep, '?search=' + encodeURIComponent('.*'))).body.data).toHaveLength(0);
    expect((await getLeadsAs(rep, '?search=' + encodeURIComponent('^A'))).body.data).toHaveLength(0);
    expect((await getLeadsAs(rep, '?search=' + encodeURIComponent('Alice|Bob'))).body.data).toHaveLength(0);
    // plain substring still works, case-insensitive
    expect((await getLeadsAs(rep, '?search=ALICE')).body.data).toHaveLength(1);
  });

  it('an invalid regex such as "(" is a normal empty result, not a 500', async () => {
    const rep = await makeUser('sales');
    for (const q of ['(', '[', '\\', '*', '+', '?', '(a+)+$']) {
      const res = await getLeadsAs(rep, '?search=' + encodeURIComponent(q));
      expect(res.status).toBe(200);
    }
  });

  it('a catastrophic-backtracking pattern returns quickly', async () => {
    const rep = await makeUser('sales');
    await postLead(rep, { name: 'a'.repeat(60) + '!' });
    const t0 = Date.now();
    const res = await getLeadsAs(rep, '?search=' + encodeURIComponent('(a+)+$'));
    expect(res.status).toBe(200);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('search longer than 100 characters is rejected', async () => {
    const rep = await makeUser('sales');
    expect((await getLeadsAs(rep, '?search=' + 'x'.repeat(101))).status).toBe(400);
  });

  it('search is also escaped for the CSV export', async () => {
    const rep = await makeUser('sales');
    await postLead(rep, { name: 'Alice Smith' });
    const res = await request(app).get('/api/leads/export/csv?search=' + encodeURIComponent('.*')).set(auth(rep));
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('Alice Smith');
  });

  it('escapeRegex neutralises every metacharacter', () => {
    const nasty = '.*+?^${}()|[]\\';
    expect(new RegExp(escapeRegex(nasty)).test(nasty)).toBe(true);
    expect(new RegExp(escapeRegex('a.c')).test('abc')).toBe(false);
  });
});

describe('query-string operator injection is rejected', () => {
  it.each([
    ['status[$ne]=Lost'],
    ['status[$gt]='],
    ['source[$regex]=.*'],
    ['search[$ne]=x'],
    ['search[]=a&search[]=b'],
    ['page=abc'],
    ['page=0'],
    ['limit=1000'],
    ['limit=-5'],
    ['sort=sideways'],
    ['status=Hacked'],
  ])('GET /leads?%s -> 400', async (qs) => {
    const rep = await makeUser('sales');
    const res = await getLeadsAs(rep, `?${qs}`);
    expect(res.status).toBe(400);
  });

  it('the same validation applies to export and trash', async () => {
    const rep = await makeUser('sales');
    expect((await request(app).get('/api/leads/export/csv?status[$ne]=x').set(auth(rep))).status).toBe(400);
    expect((await request(app).get('/api/leads/trash?limit=9999').set(auth(rep))).status).toBe(400);
  });

  it('valid, blank and omitted parameters still work', async () => {
    const rep = await makeUser('sales');
    expect((await getLeadsAs(rep, '?status=&source=&search=&page=&limit=')).status).toBe(200);
    expect((await getLeadsAs(rep, '?status=New&sort=oldest&page=1&limit=5')).status).toBe(200);
  });
});

describe('body operator injection', () => {
  it('login with {"$ne": null} as email/password is rejected, no token issued', async () => {
    await makeUser('sales');
    const res = await request(app).post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.data?.token).toBeUndefined();
  });

  it('register and login reject non-string password/name (no crash, no 500)', async () => {
    for (const body of [
      { name: { a: 1 }, email: 'a@b.co', password: 'password1' },
      { name: 'Valid Name', email: 'a@b.co', password: ['password1'] },
      { name: 'Valid Name', email: 'a@b.co', password: 123456789 },
    ]) {
      expect((await request(app).post('/api/auth/register').send(body)).status).toBe(400);
    }
  });

  it('login with an operator password cannot match any user', async () => {
    const rep = await makeUser('sales');
    const res = await request(app).post('/api/auth/login').send({ email: rep.email, password: { $ne: '' } });
    expect(res.status).toBe(400); // was a 500 (bcrypt threw on a non-string)
    expect(res.body.data?.token).toBeUndefined();
  });
});

describe('CSV formula injection', () => {
  it.each([
    ['=HYPERLINK("http://evil","click")', true],
    ['+1+1', true],
    ['-2+3', true],
    ['@SUM(A1)', true],
    ['\t=1+1', true],
    ['\r=1+1', true],
    ['  =1+1', true],
    ['Alice', false],
    ['a=b', false],
    ['', false],
  ])('neutralizeCsvCell(%j) prefixed=%s', (input, prefixed) => {
    const out = neutralizeCsvCell(input);
    expect(out.startsWith("'")).toBe(prefixed);
    if (prefixed) expect(out).toBe(`'${input}`);
  });

  it('handles null/undefined', () => {
    expect(neutralizeCsvCell(undefined)).toBe('');
    expect(neutralizeCsvCell(null)).toBe('');
  });

  it('exported CSV contains the neutralised cell for a malicious lead name', async () => {
    const rep = await makeUser('sales');
    await postLead(rep, { name: '=cmd|\' /C calc\'!A0', notes: '@SUM(1+1)' });
    const res = await request(app).get('/api/leads/export/csv').set(auth(rep));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain("'=cmd|");
    expect(res.text).toContain("'@SUM(1+1)");
    // no cell starts with a bare formula character
    const dataLine = res.text.split('\n')[1];
    expect(dataLine.startsWith('=')).toBe(false);
  });

  it('timestamps are ISO-8601', () => {
    const csv = leadsToCsv([{ name: 'A', email: 'a@b.co', status: 'New', source: 'Website', createdAt: new Date('2026-01-02T03:04:05Z') }]);
    expect(csv).toContain('2026-01-02T03:04:05.000Z');
  });

  it('export is capped at MAX_EXPORT_ROWS and says when it truncated', () => {
    const many = Array.from({ length: MAX_EXPORT_ROWS + 1 }, (_, i) => i);
    const capped = capRows(many);
    expect(capped.rows).toHaveLength(MAX_EXPORT_ROWS);
    expect(capped.truncated).toBe(true);
    expect(capRows([1, 2, 3]).truncated).toBe(false);
  });

  it('export only contains leads the caller may see (and never trashed ones)', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    await postLead(a, { name: 'Mine Visible' });
    await postLead(b, { name: 'Theirs Hidden' });
    const gone = await postLead(a, { name: 'Trashed One' });
    await request(app).delete(`/api/leads/${gone.body.data._id}`).set(auth(a));

    const res = await request(app).get('/api/leads/export/csv').set(auth(a));
    expect(res.text).toContain('Mine Visible');
    expect(res.text).not.toContain('Theirs Hidden');
    expect(res.text).not.toContain('Trashed One');
  });
});

describe('email HTML and header injection', () => {
  const payload = '<img src=x onerror=alert(1)><script>alert(2)</script>';

  it('escapeHtml neutralises markup characters', () => {
    expect(escapeHtml(payload)).not.toMatch(/[<>]/);
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
    expect(escapeHtml(null)).toBe('');
  });

  it('assignment email escapes both the lead name and the assigner name', () => {
    const { html } = buildLeadAssignedEmail(payload, payload);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('status email escapes lead name and statuses', () => {
    const { html } = buildStatusChangedEmail(payload, '<b>x</b>', '<i>y</i>');
    expect(html).not.toMatch(/<(script|img|b|i)[ >]/);
  });

  it('subjects cannot carry CR/LF (header injection)', () => {
    const { subject } = buildLeadAssignedEmail('Eve\r\nBcc: attacker@evil.example', 'x');
    expect(subject).not.toMatch(/[\r\n]/);
    expect(sanitizeHeaderValue('a\r\nb\u0000c')).toBe('a b c');
  });
});
