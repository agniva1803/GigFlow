import request from 'supertest';
import { app } from './testApp';
import User from '../models/User';
import { makeUser, auth, postLead, putLead, getLead, TestUser } from './helpers';

const listUsers = (u: TestUser) => request(app).get('/api/users').set(auth(u));
const ids = (res: request.Response) => res.body.data.map((u: { _id: string }) => u._id);

describe('GET /api/users (assignee picker)', () => {
  it('requires authentication', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
    expect((await request(app).get('/api/users').set({ Authorization: 'Bearer nope' })).status).toBe(401);
  });

  it('an admin sees every user, sorted by name, with only id/name/email/role', async () => {
    const admin = await makeUser('admin', 'Zed Admin');
    const a = await makeUser('sales', 'Asha Rep');
    const b = await makeUser('sales', 'Bela Rep');
    const res = await listUsers(admin);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.map((u: { name: string }) => u.name)).toEqual(['Asha Rep', 'Bela Rep', 'Zed Admin']);
    expect(ids(res)).toEqual(expect.arrayContaining([admin.id, a.id, b.id]));
    for (const u of res.body.data) expect(Object.keys(u).sort()).toEqual(['_id', 'email', 'name', 'role']);
  });

  it('never leaks a password hash or any other field, anywhere in the body', async () => {
    const admin = await makeUser('admin');
    await makeUser('sales');
    const raw = JSON.stringify((await listUsers(admin)).body);
    expect(raw).not.toMatch(/password|\$2[aby]\$|createdAt|updatedAt|__v/);
  });

  it('a sales user sees only themselves, so colleagues cannot be enumerated', async () => {
    const rep = await makeUser('sales', 'Me Rep');
    const other = await makeUser('sales', 'Other Rep');
    await makeUser('admin');
    const res = await listUsers(rep);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([rep.id]);
    expect(ids(res)).not.toContain(other.id);
  });

  it('role is re-read from the database: a demoted admin loses the full list at once', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    expect(ids(await listUsers(admin))).toContain(rep.id);
    await User.updateOne({ _id: admin.id }, { role: 'sales' });
    expect(ids(await listUsers(admin))).toEqual([admin.id]);
  });

  it('a token for a deleted user is rejected', async () => {
    const ghost = await makeUser('admin');
    await User.deleteOne({ _id: ghost.id });
    expect((await listUsers(ghost)).status).toBe(401);
  });

  it('does not accept query tricks to widen the list', async () => {
    const rep = await makeUser('sales');
    await makeUser('sales');
    for (const qs of ['?role=admin', '?all=true', '?_id[$ne]=x', '?limit=1000']) {
      const res = await request(app).get(`/api/users${qs}`).set(auth(rep));
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual([rep.id]);
    }
  });
});

describe('assigning a lead: what the picker relies on', () => {
  it('an admin can assign a new lead to a colleague and the response names them', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales', 'Asha Rep');
    const res = await postLead(admin, { assignedTo: rep.id });
    expect(res.status).toBe(201);
    expect(res.body.data.assignedTo).toMatchObject({ _id: rep.id, name: 'Asha Rep' });
    expect(JSON.stringify(res.body)).not.toMatch(/password/);
    const detail = await getLead(admin, res.body.data._id);
    expect(detail.body.data.assignedTo).toMatchObject({ _id: rep.id, name: 'Asha Rep' });
  });

  it('every id the endpoint offers a sales user is accepted by the lead API', async () => {
    const rep = await makeUser('sales');
    const offered = ids(await listUsers(rep));
    for (const id of offered) expect((await postLead(rep, { assignedTo: id })).status).toBe(201);
  });

  it('a sales user cannot assign to a colleague, even by guessing an id from elsewhere', async () => {
    const rep = await makeUser('sales');
    const other = await makeUser('sales');
    expect((await postLead(rep, { assignedTo: other.id })).status).toBe(403);
    const lead = (await postLead(rep)).body.data;
    expect((await putLead(rep, lead._id, { assignedTo: other.id })).status).toBe(403);
    expect((await getLead(rep, lead._id)).body.data.assignedTo ?? null).toBeNull();
  });

  it('assigning to an id that does not exist is a 400, not a dangling reference', async () => {
    const admin = await makeUser('admin');
    const res = await postLead(admin, { assignedTo: '64b7f0f0f0f0f0f0f0f0f0f0' });
    expect(res.status).toBe(400);
    const deleted = await makeUser('sales');
    await User.deleteOne({ _id: deleted.id });
    expect((await postLead(admin, { assignedTo: deleted.id })).status).toBe(400);
  });

  it('a malformed assignee id is rejected before it reaches the database', async () => {
    const admin = await makeUser('admin');
    const res = await postLead(admin, { assignedTo: 'not-an-id' });
    expect([400, 422]).toContain(res.status);
  });

  it('assignee can be cleared (null) by an admin', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = (await postLead(admin, { assignedTo: rep.id })).body.data;
    const res = await putLead(admin, lead._id, { assignedTo: null });
    expect(res.status).toBe(200);
    expect((await getLead(admin, lead._id)).body.data.assignedTo ?? null).toBeNull();
  });

  it('a demoted admin can no longer reassign to a colleague (permission rechecked per request)', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = (await postLead(admin)).body.data;
    expect((await putLead(admin, lead._id, { assignedTo: rep.id })).status).toBe(200);
    await User.updateOne({ _id: admin.id }, { role: 'sales' });
    expect((await putLead(admin, lead._id, { assignedTo: admin.id })).status).toBe(200);
    expect((await putLead(admin, lead._id, { assignedTo: rep.id })).status).toBe(403);
  });
});
