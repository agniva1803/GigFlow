import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from './testApp';
import { createApp } from '../app';
import { getConfig } from '../config/env';
import Lead from '../models/Lead';
import User from '../models/User';
import { makeUser, auth, postLead, getLeadsAs } from './helpers';

describe('authentication re-checks the account on every request', () => {
  it('a demoted admin loses admin access immediately, even with an unexpired admin token', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    await postLead(rep, { name: 'Rep lead' });
    await postLead(admin, { name: 'Admin lead' });

    expect((await getLeadsAs(admin)).body.data).toHaveLength(2);

    await User.updateOne({ _id: admin.id }, { role: 'sales' });
    const after = await getLeadsAs(admin); // same token, now a sales user
    expect(after.body.data).toHaveLength(1);
    expect(after.body.data[0].name).toBe('Admin lead');
  });

  it('a deleted user\'s token stops working (401)', async () => {
    const rep = await makeUser('sales');
    await User.deleteOne({ _id: rep.id });
    expect((await getLeadsAs(rep)).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(auth(rep))).status).toBe(401);
  });

  it('rejects missing, malformed and garbage tokens', async () => {
    expect((await request(app).get('/api/leads')).status).toBe(401);
    expect((await request(app).get('/api/leads').set('Authorization', 'Bearer')).status).toBe(401);
    expect((await request(app).get('/api/leads').set('Authorization', 'Bearer abc.def.ghi')).status).toBe(401);
    expect((await request(app).get('/api/leads').set('Authorization', 'Basic xyz')).status).toBe(401);
  });
});

describe('login does not reveal which emails are registered (timing)', () => {
  it('still performs a bcrypt comparison when the email is unknown', async () => {
    const spy = jest.spyOn(bcrypt, 'compare');
    const res = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever1' });
    expect(res.status).toBe(401);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('returns the same message for unknown email and wrong password', async () => {
    const rep = await makeUser('sales');
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever1' });
    const wrong = await request(app).post('/api/auth/login').send({ email: rep.email, password: 'wrong-pass1' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });
});

describe('registration', () => {
  it('ignores a client-supplied role (no self-service admin)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Mallory', email: 'mallory@example.com', password: 'password1', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('sales');
    expect((await User.findOne({ email: 'mallory@example.com' }))?.role).toBe('sales');
  });

  it('never returns the password hash', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Eve', email: 'eve@example.com', password: 'password1' });
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
    expect(res.body.data.user.password).toBeUndefined();
  });
});

describe('error handling does not leak internals', () => {
  it('malformed JSON is a clean 400', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Request body is not valid JSON');
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.(ts|js):\d+/);
  });

  it('a body over the 1 MB limit is 413', async () => {
    const rep = await makeUser('sales');
    const res = await request(app)
      .post('/api/leads')
      .set(auth(rep))
      .send({ name: 'x', email: 'a@b.co', source: 'Website', notes: 'x'.repeat(1_200_000) });
    expect(res.status).toBe(413);
  });

  it('an unexpected exception becomes a generic 500 with no message, stack or driver detail', async () => {
    const rep = await makeUser('sales');
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const spy = jest.spyOn(Lead, 'find').mockImplementation(() => {
      throw new Error('E11000 secret-cluster.mongodb.net connection string details');
    });
    const res = await getLeadsAs(rep);
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Internal server error');
    expect(JSON.stringify(res.body)).not.toMatch(/mongodb|secret|stack|E11000/i);
    expect(quiet).toHaveBeenCalled(); // but it IS logged server-side
    quiet.mockRestore();
  });

  it('unknown routes are 404 JSON and do not reflect the raw URL', async () => {
    const res = await request(app).get('/api/nope/%3Cscript%3Ealert(1)%3C/script%3E');
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('<script>');
  });

  it('a duplicate email at registration is a 409, not a 500', async () => {
    const body = { name: 'Dup', email: 'dup@example.com', password: 'password1' };
    await request(app).post('/api/auth/register').send(body);
    expect((await request(app).post('/api/auth/register').send(body)).status).toBe(409);
  });
});

describe('transport and headers', () => {
  it('sets security headers and hides x-powered-by', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  it('the demo seed route no longer exists over HTTP', async () => {
    expect((await request(app).get('/api/seed/run')).status).toBe(404);
    expect((await request(app).post('/api/seed/run').set('x-seed-secret', 'anything')).status).toBe(404);
  });
});

describe('rate limiting', () => {
  const limitedApp = () =>
    createApp({ ...getConfig(), rateLimit: { windowMs: 60_000, authMax: 3, apiMax: 1000, bulkMax: 2, aiMax: 5 } });

  it('throttles repeated auth attempts with 429', async () => {
    const a = limitedApp();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await request(a).post('/api/auth/login').send({ email: 'x@example.com', password: 'password1' })).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });

  it('throttles bulk import separately', async () => {
    const a = limitedApp();
    const rep = await makeUser('sales');
    const send = () =>
      request(a).post('/api/leads/bulk-import').set(auth(rep)).send({ rows: [{ name: 'Ok Name', email: 'a@b.co', source: 'Website' }] });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(429);
  });

  it('keys on the client IP behind a proxy (X-Forwarded-For) only when a proxy hop is trusted', async () => {
    const trusted = createApp({ ...getConfig(), trustProxy: 1, rateLimit: { windowMs: 60_000, authMax: 2, apiMax: 1000, bulkMax: 2, aiMax: 5 } });
    const login = (ip: string) =>
      request(trusted).post('/api/auth/login').set('X-Forwarded-For', ip).send({ email: 'x@example.com', password: 'password1' });
    await login('203.0.113.1');
    await login('203.0.113.1');
    expect((await login('203.0.113.1')).status).toBe(429);
    // a different client behind the same proxy is not locked out
    expect((await login('203.0.113.2')).status).toBe(401);
  });
});

describe('bulk import treats row values as untrusted', () => {
  it('non-string and hostile values become row errors, never a 500', async () => {
    const rep = await makeUser('sales');
    const res = await request(app)
      .post('/api/leads/bulk-import')
      .set(auth(rep))
      .send({
        rows: [
          { name: { $ne: 1 }, email: 'a@b.co', source: 'Website' },
          { name: 'Valid Person', email: ['x@y.co'], source: 'Website' },
          null,
          'string row',
          { name: 'Valid Person', email: 'valid@example.com', source: { $gt: '' } },
          { name: 'Good Row', email: 'good@example.com', source: 'Referral' },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.data.createdCount).toBe(1);
    expect(res.body.data.errorCount).toBe(5);
    expect(await Lead.countDocuments()).toBe(1);
  });

  it('truncates over-long notes instead of failing the whole batch', async () => {
    const rep = await makeUser('sales');
    const res = await request(app)
      .post('/api/leads/bulk-import')
      .set(auth(rep))
      .send({ rows: [{ name: 'Long Notes', email: 'ln@example.com', source: 'Website', notes: 'n'.repeat(900) }] });
    expect(res.status).toBe(201);
    expect((await Lead.findOne({ email: 'ln@example.com' }))?.notes?.length).toBe(500);
  });
});
