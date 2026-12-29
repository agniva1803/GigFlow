import request from 'supertest';
import { app as disabledApp, createApp } from './testApp';
import { getConfig } from '../config/env';
import Lead from '../models/Lead';
import Task from '../models/Task';
import Activity from '../models/Activity';
import User from '../models/User';
import { makeUser, auth, TestUser } from './helpers';
import { SAMPLE_EMAIL_DOMAIN } from '../services/sampleData';

const app = createApp({ ...getConfig(), sampleDataEnabled: true });
const status = (u: TestUser) => request(app).get('/api/sample-data').set(auth(u));
const load = (u: TestUser) => request(app).post('/api/sample-data').set(auth(u));
const remove = (u: TestUser) => request(app).delete('/api/sample-data').set(auth(u));

describe('sample data (an example pipeline a user can load into their own workspace)', () => {
  describe('switched off (the default)', () => {
    it('reports enabled:false, and loading or removing is a 404 that changes nothing', async () => {
      const u = await makeUser('sales');
      const s = await request(disabledApp).get('/api/sample-data').set(auth(u));
      expect(s.status).toBe(200);
      expect(s.body.data).toEqual({ enabled: false, loaded: 0 });
      expect((await request(disabledApp).post('/api/sample-data').set(auth(u))).status).toBe(404);
      expect((await request(disabledApp).delete('/api/sample-data').set(auth(u))).status).toBe(404);
      expect(await Lead.countDocuments({})).toBe(0);
    });
  });

  describe('switched on', () => {
    it('needs a signed-in user for every verb', async () => {
      for (const m of ['get', 'post', 'delete'] as const) {
        expect((await request(app)[m]('/api/sample-data')).status).toBe(401);
      }
      expect(await Lead.countDocuments({})).toBe(0);
    });

    it('loads a full example pipeline that belongs to the caller only', async () => {
      const u = await makeUser('sales');
      expect((await status(u)).body.data).toEqual({ enabled: true, loaded: 0 });
      const res = await load(u);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ leads: 48, tasks: 16, trashed: 2 });
      expect(res.body.data.activities).toBeGreaterThan(100);
      expect((await status(u)).body.data).toEqual({ enabled: true, loaded: 48 });

      // Every row belongs to this user and uses the reserved sample address domain.
      const leads = await Lead.find({ createdBy: u.id }).lean();
      expect(leads).toHaveLength(48);
      for (const l of leads) {
        expect(String(l.createdBy)).toBe(u.id);
        if (l.assignedTo) expect(String(l.assignedTo)).toBe(u.id); // some are deliberately unassigned
        expect(l.email.endsWith(`@${SAMPLE_EMAIL_DOMAIN}`)).toBe(true);
      }
      expect(await User.countDocuments({})).toBe(1); // it creates no other accounts
    });

    it('covers every stage, source, overdue / today / upcoming / done follow-ups and the trash', async () => {
      const u = await makeUser('sales');
      await load(u);
      const stages = (await request(app).get('/api/stages').set(auth(u))).body.data as { key: string }[];
      const byStage = await Promise.all(stages.map(async (s) => (await request(app).get(`/api/leads?status=${s.key}&limit=1`).set(auth(u))).body.pagination.total));
      expect(byStage.every((n: number) => n > 0)).toBe(true);
      expect((await request(app).get('/api/leads?limit=1').set(auth(u))).body.pagination.total).toBe(46); // 48 minus 2 in the trash
      const sources = new Set((await Lead.find({ createdBy: u.id }).lean()).map((l) => l.source));
      expect(sources).toEqual(new Set(['Website', 'Instagram', 'Referral']));
      expect((await request(app).get('/api/leads/trash').set(auth(u))).body.pagination.total).toBe(2);

      const dayEnd = new Date(); dayEnd.setHours(23, 59, 59, 999);
      const summary = (await request(app).get(`/api/tasks/summary?dayEnd=${encodeURIComponent(dayEnd.toISOString())}`).set(auth(u))).body.data;
      expect(summary.overdue).toBeGreaterThan(0);
      expect(summary.upcoming).toBeGreaterThan(0);
      const dayEndQ = `dayEnd=${encodeURIComponent(dayEnd.toISOString())}`;
      expect((await request(app).get(`/api/tasks?state=done&${dayEndQ}`).set(auth(u))).body.data.length).toBeGreaterThan(0);
    });

    it('scoring, analytics and the audit trail all have something to show', async () => {
      const u = await makeUser('sales');
      await load(u);
      const pri = (await request(app).get('/api/analytics/priorities').set(auth(u))).body.data;
      expect(pri.scoredCount).toBeGreaterThan(5);
      const overview = (await request(app).get('/api/analytics/overview').set(auth(u))).body.data;
      expect(overview.total).toBeGreaterThan(40);
      const any = await Lead.findOne({ createdBy: u.id, deletedAt: null }).lean();
      const act = (await request(app).get(`/api/leads/${any!._id}/activity`).set(auth(u))).body.data;
      expect(act.length).toBeGreaterThan(0);
    });

    it('refuses to load twice (409) and does not duplicate anything', async () => {
      const u = await makeUser('sales');
      await load(u);
      const again = await load(u);
      expect(again.status).toBe(409);
      expect(again.body.message).toMatch(/already loaded/i);
      expect(await Lead.countDocuments({ createdBy: u.id })).toBe(48);
    });

    it('two users each get their own copy and cannot see or remove each other\'s', async () => {
      const a = await makeUser('sales');
      const b = await makeUser('sales');
      await load(a);
      await load(b);
      expect(await Lead.countDocuments({})).toBe(96);
      const aLeads = (await request(app).get('/api/leads?limit=100').set(auth(a))).body.data as { createdBy: string | { _id: string } }[];
      expect(aLeads).toHaveLength(46);
      await remove(a);
      expect(await Lead.countDocuments({ createdBy: a.id })).toBe(0);
      expect(await Lead.countDocuments({ createdBy: b.id })).toBe(48);
      expect((await status(b)).body.data.loaded).toBe(48);
    });

    it('removing deletes the sample leads, their follow-ups and their history, and nothing else', async () => {
      const u = await makeUser('sales');
      // A real lead and a real follow-up that must survive.
      const real = (await request(app).post('/api/leads').set(auth(u)).send({ name: 'Real Customer', email: 'real@customer.com', source: 'Website' })).body.data;
      await request(app).post(`/api/leads/${real._id}/tasks`).set(auth(u)).send({ title: 'Call the real customer', dueAt: new Date(Date.now() + 86_400_000).toISOString() });
      await load(u);
      const res = await remove(u);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ leads: 48, tasks: 16, trashed: 2 });
      expect(await Lead.countDocuments({})).toBe(1);
      expect(await Task.countDocuments({})).toBe(1);
      expect(await Activity.countDocuments({ lead: real._id })).toBeGreaterThan(0);
      expect(await Activity.countDocuments({})).toBe(await Activity.countDocuments({ lead: real._id }));
      expect((await Lead.findOne({}).lean())!.name).toBe('Real Customer');
    });

    it('removing when nothing is loaded is a harmless no-op, and loading works again afterwards', async () => {
      const u = await makeUser('sales');
      const none = await remove(u);
      expect(none.status).toBe(200);
      expect(none.body.data).toMatchObject({ leads: 0, tasks: 0, activities: 0 });
      await load(u);
      await remove(u);
      expect((await load(u)).status).toBe(201);
    });

    it('a real lead that happens to use another address is never treated as sample data', async () => {
      const u = await makeUser('sales');
      await Lead.create({ name: 'Looks similar', email: 'x@sample.gigflow.example.com', source: 'Website', status: 'new', createdBy: u.id });
      await Lead.create({ name: 'Other owner', email: `y@${SAMPLE_EMAIL_DOMAIN}`, source: 'Website', status: 'new', createdBy: (await makeUser('sales')).id });
      expect((await status(u)).body.data.loaded).toBe(0);
      await remove(u);
      expect(await Lead.countDocuments({})).toBe(2);
    });

    it('works with a customised pipeline, and refuses cleanly when the pipeline has no won/lost stage', async () => {
      const admin = await makeUser('admin');
      const stages = (await request(app).get('/api/stages').set(auth(admin))).body.data as { _id: string; kind: string }[];
      expect(stages.length).toBeGreaterThan(2);
      // Remove every "lost" stage -> the example data cannot be placed.
      const { default: Stage } = await import('../models/Stage');
      await Stage.deleteMany({ kind: 'lost' });
      const res = await load(admin);
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/won.*lost|lost/i);
      expect(await Lead.countDocuments({})).toBe(0);
    });
  });
});
