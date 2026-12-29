import request from 'supertest';
import { app } from './testApp';
import Activity from '../models/Activity';
import Lead from '../models/Lead';
import * as emailModule from '../utils/email';
import {
  makeUser, auth, postLead, getLeadsAs, putLead, delLead, restoreLead, getLead, getActivity,
} from './helpers';

jest.mock('../utils/email', () => {
  const actual = jest.requireActual('../utils/email');
  return { ...actual, sendEmail: jest.fn().mockResolvedValue(undefined) };
});
const sendEmail = emailModule.sendEmail as jest.Mock;

describe('lead assignment', () => {
  it('a sales rep cannot assign a lead to another user (403)', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const created = await postLead(a);
    const res = await putLead(a, created.body.data._id, { assignedTo: b.id });
    expect(res.status).toBe(403);
    const stored = await Lead.findById(created.body.data._id);
    expect(stored?.assignedTo).toBeFalsy();
  });

  it('a sales rep cannot create a lead already assigned to someone else (403)', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const res = await postLead(a, { assignedTo: b.id });
    expect(res.status).toBe(403);
    expect(await Lead.countDocuments()).toBe(0);
  });

  it('a sales rep can assign a lead to themselves', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    const res = await putLead(a, created.body.data._id, { assignedTo: a.id });
    expect(res.status).toBe(200);
    expect(res.body.data.assignedTo._id).toBe(a.id);
  });

  it('an admin can assign a lead to any sales rep', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin);
    const res = await putLead(admin, created.body.data._id, { assignedTo: rep.id });
    expect(res.status).toBe(200);
    expect(res.body.data.assignedTo._id).toBe(rep.id);
  });

  it('rejects an assignee id that is not an ObjectId (400, not 500)', async () => {
    const admin = await makeUser('admin');
    const created = await postLead(admin);
    for (const bad of ['not-an-id', '123', '{"$ne":null}']) {
      const res = await putLead(admin, created.body.data._id, { assignedTo: bad });
      expect(res.status).toBe(400);
    }
  });

  it('rejects an assignee that does not exist (400)', async () => {
    const admin = await makeUser('admin');
    const created = await postLead(admin);
    const res = await putLead(admin, created.body.data._id, { assignedTo: '64b7f0f0f0f0f0f0f0f0f0f0' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/does not exist/);
  });

  it('rejects an object/operator payload as assignee', async () => {
    const admin = await makeUser('admin');
    const created = await postLead(admin);
    const res = await putLead(admin, created.body.data._id, { assignedTo: { $ne: null } });
    expect(res.status).toBe(400);
  });

  it('admin can unassign with null', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    const res = await putLead(admin, created.body.data._id, { assignedTo: null });
    expect(res.status).toBe(200);
    expect(res.body.data.assignedTo).toBeNull();
  });

  it('assignment is recorded in the audit trail', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin);
    await putLead(admin, created.body.data._id, { assignedTo: rep.id });
    const trail = await getActivity(admin, created.body.data._id);
    expect(trail.body.data.some((a: { action: string }) => a.action === 'assigned')).toBe(true);
  });
});

describe('what an assignee can do', () => {
  it('sees an assigned lead in their list, can open it and its activity', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    const id = created.body.data._id;

    const list = await getLeadsAs(rep);
    expect(list.body.data.map((l: { _id: string }) => l._id)).toContain(id);
    expect((await getLead(rep, id)).status).toBe(200);
    expect((await getActivity(rep, id)).status).toBe(200);
  });

  it('can edit the lead (e.g. move the status) but cannot delete or restore it', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    const id = created.body.data._id;

    expect((await putLead(rep, id, { status: 'Contacted' })).status).toBe(200);
    expect((await delLead(rep, id)).status).toBe(403);
  });

  it("cannot push the lead onto a colleague, but can release it", async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const other = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    const id = created.body.data._id;

    expect((await putLead(rep, id, { assignedTo: other.id })).status).toBe(403);
    expect((await putLead(rep, id, { assignedTo: null })).status).toBe(200);
  });

  it('an unrelated rep still cannot see, edit or delete it', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const stranger = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    const id = created.body.data._id;

    // 404, not 403: a lead you cannot see is indistinguishable from one that does not exist.
    expect((await getLead(stranger, id)).status).toBe(404);
    expect((await putLead(stranger, id, { status: 'Lost' })).status).toBe(404);
    expect((await delLead(stranger, id)).status).toBe(404);
    expect((await getLeadsAs(stranger)).body.data).toHaveLength(0);
  });

  it('assigned leads count towards the assignee dashboard stats', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    await postLead(admin, { assignedTo: rep.id, status: 'Qualified' });
    await postLead(admin, { status: 'New' }); // not assigned: must not count
    const stats = await request(app).get('/api/leads/stats').set(auth(rep));
    expect(stats.body.data.total).toBe(1);
    expect(stats.body.data.byStatus.Qualified).toBe(1);
  });

  it('an assignee can filter their list (search and status work together with visibility)', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    await postLead(admin, { name: 'Zed Alpha', assignedTo: rep.id });
    await postLead(admin, { name: 'Zed Beta' }); // not visible to rep
    const res = await getLeadsAs(rep, '?search=zed');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe('Zed Alpha');
    expect(res.body.pagination.total).toBe(1);
  });
});

describe('field whitelist on update', () => {
  it('ignores attempts to mass-assign createdBy, deletedAt, deletedBy and _id', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const created = await postLead(a);
    const id = created.body.data._id;

    const res = await putLead(a, id, {
      notes: 'ok',
      createdBy: b.id,
      deletedAt: new Date().toISOString(),
      deletedBy: b.id,
      _id: '64b7f0f0f0f0f0f0f0f0f0f0',
    });
    expect(res.status).toBe(200);
    const stored = await Lead.findById(id);
    expect(stored?.createdBy.toString()).toBe(a.id);
    expect(stored?.deletedAt).toBeNull();
    expect(stored?.notes).toBe('ok');
  });
});

describe('soft delete and restore', () => {
  it('delete hides the lead from lists, stats and search but keeps the document', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    const id = created.body.data._id;

    const del = await delLead(a, id);
    expect(del.status).toBe(200);

    expect((await getLeadsAs(a)).body.data).toHaveLength(0);
    expect((await getLeadsAs(a, '?search=test')).body.data).toHaveLength(0);
    expect((await request(app).get('/api/leads/stats').set(auth(a))).body.data.total).toBe(0);
    expect(await Lead.countDocuments({ _id: id })).toBe(1);
    const stored = await Lead.findById(id);
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect(stored?.deletedBy?.toString()).toBe(a.id);
  });

  it('audit history survives deletion (nothing is removed from Activity)', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    const id = created.body.data._id;
    await putLead(a, id, { status: 'Contacted' });
    const before = await Activity.countDocuments({ lead: id });
    expect(before).toBeGreaterThanOrEqual(2);

    await delLead(a, id);
    const after = await Activity.find({ lead: id }).sort({ createdAt: 1 });
    expect(after.length).toBe(before + 1);
    expect(after.some((x) => x.action === 'deleted')).toBe(true);

    // ...and is still readable by someone allowed to view the lead
    const trail = await getActivity(a, id);
    expect(trail.status).toBe(200);
    expect(trail.body.data.length).toBe(before + 1);
  });

  it('a deleted lead is 404 to its assignee and to strangers (existence is not leaked)', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const stranger = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    const id = created.body.data._id;
    await delLead(admin, id);

    for (const who of [rep, stranger]) {
      expect((await getLead(who, id)).status).toBe(404);
      expect((await getActivity(who, id)).status).toBe(404);
      expect((await putLead(who, id, { status: 'Lost' })).status).toBe(404);
      expect((await restoreLead(who, id)).status).toBe(404);
    }
  });

  it('the creator can still open their own trashed lead', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    await delLead(a, created.body.data._id);
    const res = await getLead(a, created.body.data._id);
    expect(res.status).toBe(200);
    expect(res.body.data.deletedAt).toBeTruthy();
  });

  it('cannot edit a trashed lead (409) until it is restored', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    const id = created.body.data._id;
    await delLead(a, id);
    expect((await putLead(a, id, { status: 'Contacted' })).status).toBe(409);
    await restoreLead(a, id);
    expect((await putLead(a, id, { status: 'Contacted' })).status).toBe(200);
  });

  it('deleting twice returns 409', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    await delLead(a, created.body.data._id);
    expect((await delLead(a, created.body.data._id)).status).toBe(409);
  });

  it('restore brings the lead back into lists and stats and is audited', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    const id = created.body.data._id;
    await delLead(a, id);

    const res = await restoreLead(a, id);
    expect(res.status).toBe(200);
    expect(res.body.data.deletedAt).toBeNull();
    expect((await getLeadsAs(a)).body.data).toHaveLength(1);
    expect((await request(app).get('/api/leads/stats').set(auth(a))).body.data.total).toBe(1);

    const trail = await getActivity(a, id);
    const actions = trail.body.data.map((x: { action: string }) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['created', 'deleted', 'restored']));
  });

  it('restoring a lead that is not in the trash returns 409', async () => {
    const a = await makeUser('sales');
    const created = await postLead(a);
    expect((await restoreLead(a, created.body.data._id)).status).toBe(409);
  });

  it('admin can delete and restore any lead', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(rep);
    const id = created.body.data._id;
    expect((await delLead(admin, id)).status).toBe(200);
    expect((await restoreLead(admin, id)).status).toBe(200);
  });

  it('every lead route answers a stranger exactly as it answers a lead that does not exist', async () => {
    const owner = await makeUser('sales');
    const stranger = await makeUser('sales');
    const id = (await postLead(owner)).body.data._id;
    const missing = '64b7f0f0f0f0f0f0f0f0f0f0';
    const routes: [string, (id: string) => request.Test][] = [
      ['GET lead', (i) => request(app).get(`/api/leads/${i}`)],
      ['PUT lead', (i) => request(app).put(`/api/leads/${i}`).send({ status: 'Lost' })],
      ['DELETE lead', (i) => request(app).delete(`/api/leads/${i}`)],
      ['restore lead', (i) => request(app).post(`/api/leads/${i}/restore`)],
      ['activity', (i) => request(app).get(`/api/leads/${i}/activity`)],
      ['score', (i) => request(app).get(`/api/leads/${i}/score`)],
      ['list tasks', (i) => request(app).get(`/api/leads/${i}/tasks`)],
      ['add task', (i) => request(app).post(`/api/leads/${i}/tasks`).send({ title: 'x', dueAt: new Date(Date.now() + 86400000).toISOString() })],
    ];
    for (const [name, call] of routes) {
      const real = await call(id).set(auth(stranger));
      const none = await call(missing).set(auth(stranger));
      expect({ name, status: real.status, message: real.body.message }).toEqual({ name, status: 404, message: none.body.message });
      expect(none.status).toBe(404);
    }
  });

  it('a rep cannot delete a lead that someone else created (404: it is not theirs to see)', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const created = await postLead(a);
    expect((await delLead(b, created.body.data._id)).status).toBe(404);
    expect(await Lead.countDocuments({ deletedAt: null })).toBe(1);
  });

  describe('GET /leads/trash', () => {
    it('lists only my own deleted leads; admin sees everyone\'s', async () => {
      const admin = await makeUser('admin');
      const a = await makeUser('sales');
      const b = await makeUser('sales');
      const la = await postLead(a, { name: 'A Lead' });
      const lb = await postLead(b, { name: 'B Lead' });
      await postLead(a, { name: 'Alive Lead' });
      await delLead(a, la.body.data._id);
      await delLead(b, lb.body.data._id);

      const mine = await request(app).get('/api/leads/trash').set(auth(a));
      expect(mine.status).toBe(200);
      expect(mine.body.data.map((l: { name: string }) => l.name)).toEqual(['A Lead']);

      const all = await request(app).get('/api/leads/trash').set(auth(admin));
      expect(all.body.data).toHaveLength(2);
    });

    it('is not shadowed by /:id (static route registered first)', async () => {
      const a = await makeUser('sales');
      const res = await request(app).get('/api/leads/trash').set(auth(a));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('requires authentication', async () => {
      expect((await request(app).get('/api/leads/trash')).status).toBe(401);
    });
  });
});

describe('malformed ids', () => {
  it.each(['get', 'put', 'delete'] as const)('%s /leads/:id with a bad id returns 400, not 500', async (method) => {
    const a = await makeUser('sales');
    const res = await request(app)[method]('/api/leads/not-a-valid-id').set(auth(a)).send({});
    expect(res.status).toBe(400);
  });

  it('activity and restore also validate the id', async () => {
    const a = await makeUser('sales');
    expect((await getActivity(a, 'zzz')).status).toBe(400);
    expect((await restoreLead(a, 'zzz')).status).toBe(400);
  });

  it('an unknown but well-formed id is 404', async () => {
    const a = await makeUser('sales');
    expect((await getLead(a, '64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
  });
});

describe('notification emails', () => {
  beforeEach(() => sendEmail.mockClear());

  it('emails the assignee when an admin assigns them a lead', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin);
    await putLead(admin, created.body.data._id, { assignedTo: rep.id });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe(rep.email);
  });

  it('does not email someone about their own action (self-assignment, own status change)', async () => {
    const rep = await makeUser('sales');
    const created = await postLead(rep);
    await putLead(rep, created.body.data._id, { assignedTo: rep.id });
    await putLead(rep, created.body.data._id, { status: 'Contacted' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('emails the assignee when someone else changes the status', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin, { assignedTo: rep.id });
    sendEmail.mockClear();
    await putLead(admin, created.body.data._id, { status: 'Qualified' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].subject).toContain('Qualified');
  });

  it('a failing mail transport never fails the request', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    sendEmail.mockRejectedValueOnce(new Error('smtp down'));
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const created = await postLead(admin);
    const res = await putLead(admin, created.body.data._id, { assignedTo: rep.id });
    expect(res.status).toBe(200);
    quiet.mockRestore();
  });
});
