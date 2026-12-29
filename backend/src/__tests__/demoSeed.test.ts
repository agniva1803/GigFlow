import request from 'supertest';
import { trusted } from 'mongoose';
import { app } from './testApp';
import User from '../models/User';
import Lead from '../models/Lead';
import Task from '../models/Task';
import Activity from '../models/Activity';
import Stage from '../models/Stage';
import { applyDemoSeed, removeDemoData } from '../utils/demoSeed';
import { buildDemoDataset, DEMO_EMAIL_DOMAIN } from '../utils/demoData';
import { planDemoSeed, SeedRefusedError } from '../utils/seedGuard';
import { makeUser, postLead } from './helpers';

const PASSWORD = 'a-demo-password-for-tests';
const login = (email: string) => request(app).post('/api/auth/login').send({ email, password: PASSWORD });
const env = (o: Record<string, string>): NodeJS.ProcessEnv => ({ NODE_ENV: 'development', ...o });

describe('demo dataset (pure)', () => {
  const NOW = new Date('2026-06-15T10:00:00Z');

  it('is deterministic: the same clock and seed give the same data', () => {
    expect(JSON.stringify(buildDemoDataset(NOW))).toBe(JSON.stringify(buildDemoDataset(NOW)));
    expect(JSON.stringify(buildDemoDataset(NOW, 1))).not.toBe(JSON.stringify(buildDemoDataset(NOW, 2)));
  });

  it('is entirely synthetic: reserved e-mail domains only, no duplicate people', () => {
    const d = buildDemoDataset(NOW);
    for (const u of d.users) expect(u.email.endsWith(`@${DEMO_EMAIL_DOMAIN}`)).toBe(true);
    for (const l of d.leads) expect(l.email).toMatch(/@example\.net$/);
    expect(new Set(d.leads.map((l) => l.name)).size).toBe(d.leads.length);
    expect(JSON.stringify(d)).not.toMatch(/password|gmail|hotmail/i);
  });

  it('has a realistic spread: every stage, every source, enough closed leads per source, mixed task states', () => {
    const d = buildDemoDataset(NOW);
    expect(new Set(d.leads.map((l) => l.stage))).toEqual(new Set(['new', 'contacted', 'qualified', 'won', 'lost']));
    for (const src of ['Website', 'Instagram', 'Referral']) {
      expect(d.leads.filter((l) => l.source === src && (l.stage === 'won' || l.stage === 'lost')).length).toBeGreaterThanOrEqual(5);
    }
    const open = d.tasks.filter((t) => !t.completedAt);
    expect(open.filter((t) => t.dueAt < NOW).length).toBeGreaterThanOrEqual(3);
    expect(open.filter((t) => t.dueAt > NOW).length).toBeGreaterThanOrEqual(6);
    expect(d.tasks.filter((t) => t.completedAt).length).toBeGreaterThanOrEqual(3);
    expect(d.leads.filter((l) => l.trashed)).toHaveLength(2);
  });

  it('keeps time moving forwards: nothing is created after it was changed, or in the future', () => {
    const d = buildDemoDataset(NOW);
    for (const l of d.leads) {
      expect(l.createdAt.getTime()).toBeLessThanOrEqual(l.stageEnteredAt.getTime());
      expect(l.stageEnteredAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      let prev = l.createdAt.getTime();
      for (const h of l.history) {
        expect(h.at.getTime()).toBeGreaterThanOrEqual(prev);
        prev = h.at.getTime();
      }
    }
  });
});

describe('demo seed guard', () => {
  it('refuses production and unconfirmed remote databases', () => {
    expect(() => planDemoSeed(env({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost/x' }))).toThrow(SeedRefusedError);
    expect(() => planDemoSeed(env({ MONGODB_URI: 'mongodb+srv://u:p@c.mongodb.net/gigflow' }))).toThrow(SeedRefusedError);
    expect(() => planDemoSeed(env({ MONGODB_URI: 'mongodb+srv://u:p@c.mongodb.net/gigflow', CONFIRM_SEED_DATABASE: 'other' }))).toThrow(SeedRefusedError);
    expect(planDemoSeed(env({ MONGODB_URI: 'mongodb+srv://u:p@c.mongodb.net/gigflow_demo', CONFIRM_SEED_DATABASE: 'gigflow_demo' })).isLocal).toBe(false);
  });

  it('has no default password: generates one per run, or takes a long-enough DEMO_PASSWORD', () => {
    const a = planDemoSeed(env({ MONGODB_URI: 'mongodb://localhost/x' }));
    const b = planDemoSeed(env({ MONGODB_URI: 'mongodb://localhost/x' }));
    expect(a.generated).toBe(true);
    expect(a.password.length).toBeGreaterThanOrEqual(12);
    expect(a.password).not.toBe(b.password);
    expect(() => planDemoSeed(env({ MONGODB_URI: 'mongodb://localhost/x', DEMO_PASSWORD: 'short' }))).toThrow(SeedRefusedError);
    const c = planDemoSeed(env({ MONGODB_URI: 'mongodb://localhost/x', DEMO_PASSWORD: 'chosen-by-the-operator' }));
    expect(c).toMatchObject({ generated: false, password: 'chosen-by-the-operator' });
  });
});

describe('loading the demo data', () => {
  it('creates working accounts and a pipeline that the real API serves', async () => {
    const r = await applyDemoSeed(PASSWORD);
    expect(r.created).toMatchObject({ users: 4, leads: 48, trashed: 2 });

    const admin = await login('demo.admin@demo.gigflow.example');
    expect(admin.status).toBe(200);
    expect(admin.body.data.user.role).toBe('admin');
    const rep = await login('aarav.kapoor@demo.gigflow.example');
    expect(rep.status).toBe(200);
    expect(rep.body.data.user.role).toBe('sales');
    expect((await login('aarav.kapoor@demo.gigflow.example').then(() => request(app).post('/api/auth/login').send({ email: 'aarav.kapoor@demo.gigflow.example', password: 'wrong-password-1' }))).status).toBe(401);

    const auth = { Authorization: `Bearer ${admin.body.data.token}` };
    const stats = await request(app).get('/api/leads/stats').set(auth);
    expect(stats.status).toBe(200);
    const list = await request(app).get('/api/leads?limit=100').set(auth);
    expect(list.body.pagination.total).toBe(46); // 48 minus the 2 in the trash
    expect(list.body.data.some((l: { assignedTo?: { name: string } }) => l.assignedTo?.name)).toBe(true);
    const trash = await request(app).get('/api/leads/trash').set(auth);
    expect(trash.body.data).toHaveLength(2);
    const prio = await request(app).get('/api/analytics/priorities').set(auth);
    expect(prio.status).toBe(200);
    expect(prio.body.data.leads).toHaveLength(5);
    expect(prio.body.data.scoredCount).toBeGreaterThan(20);
    const scores = prio.body.data.leads.map((l: { result: { score: number } }) => l.result.score);
    expect(scores).toEqual([...scores].sort((a: number, b: number) => b - a));
    expect(new Set(scores).size).toBeGreaterThan(1); // varied scores, not a flat list
    const overview = await request(app).get('/api/analytics/overview').set(auth);
    expect(overview.status).toBe(200);
    const tasks = await request(app).get('/api/tasks').set(auth);
    expect(tasks.status).toBe(200);
  });

  it('a demo rep sees only their own leads (the demo respects the same permissions as real data)', async () => {
    await applyDemoSeed(PASSWORD);
    const aarav = await login('aarav.kapoor@demo.gigflow.example');
    const token = aarav.body.data.token;
    const id = aarav.body.data.user.id;
    const list = await request(app).get('/api/leads?limit=100').set({ Authorization: `Bearer ${token}` });
    const total = await Lead.countDocuments({ deletedAt: null });
    expect(list.body.pagination.total).toBeLessThan(total);
    for (const l of list.body.data) {
      const mine = l.createdBy?._id === id || l.assignedTo?._id === id;
      expect(mine).toBe(true);
    }
  });

  it('writes history with the real timestamps, so timelines and ageing look lived-in', async () => {
    await applyDemoSeed(PASSWORD);
    const oldest = await Lead.findOne().sort({ createdAt: 1 });
    expect(Date.now() - oldest!.createdAt.getTime()).toBeGreaterThan(30 * 24 * 3600 * 1000);
    const stale = await Lead.countDocuments({ status: trusted({ $in: ['New', 'Contacted', 'Qualified'] }), stageEnteredAt: trusted({ $lt: new Date(Date.now() - 14 * 24 * 3600 * 1000) }) });
    expect(stale).toBeGreaterThan(0);
    const moves = await Activity.countDocuments({ action: 'status_changed' });
    expect(moves).toBeGreaterThan(20);
    expect(await Task.countDocuments({ completedAt: trusted({ $ne: null }) })).toBeGreaterThanOrEqual(3);
  });

  it('is repeatable: running it twice leaves exactly one copy, not two', async () => {
    await applyDemoSeed(PASSWORD);
    const r2 = await applyDemoSeed(PASSWORD);
    expect(r2.removed).toMatchObject({ users: 4, leads: 48 });
    expect(await User.countDocuments()).toBe(4);
    expect(await Lead.countDocuments()).toBe(48);
    const ids = new Set((await Lead.find().select('_id').lean()).map((l) => String(l._id)));
    for (const t of await Task.find().lean()) expect(ids.has(String(t.lead))).toBe(true);
    for (const a of await Activity.find().lean()) expect(ids.has(String(a.lead))).toBe(true);
  });

  it('never touches real data in the same database', async () => {
    const realAdmin = await makeUser('admin', 'Real Owner');
    const realRep = await makeUser('sales', 'Real Rep');
    const mine = (await postLead(realRep, { name: 'My Real Lead' })).body.data;
    // a real lead that was assigned to a demo user by hand later
    await applyDemoSeed(PASSWORD);
    const demoRep = await User.findOne({ email: /aarav\.kapoor/ });
    await Lead.updateOne({ _id: mine._id }, { assignedTo: demoRep!._id });

    await applyDemoSeed(PASSWORD);
    expect(await User.countDocuments({ _id: trusted({ $in: [realAdmin.id, realRep.id] }) })).toBe(2);
    const kept = await Lead.findById(mine._id);
    expect(kept).not.toBeNull();
    expect(kept!.name).toBe('My Real Lead');
    expect(kept!.assignedTo ?? null).toBeNull(); // no dangling pointer at a deleted demo account
    expect(await Activity.countDocuments({ lead: mine._id })).toBeGreaterThan(0);

    const removed = await removeDemoData();
    expect(removed.users).toBe(4);
    expect(await Lead.countDocuments()).toBe(1);
    expect(await User.countDocuments()).toBe(2);
  });

  it('adapts to a customised pipeline instead of assuming the default stage names', async () => {
    await Stage.insertMany([
      { key: 'Lead', label: 'Lead', color: 'blue', kind: 'open', order: 0 },
      { key: 'Closed', label: 'Closed', color: 'teal', kind: 'won', order: 1 },
      { key: 'Dead', label: 'Dead', color: 'red', kind: 'lost', order: 2 },
    ]);
    await applyDemoSeed(PASSWORD);
    const keys = new Set((await Lead.distinct('status')) as string[]);
    expect([...keys].every((k) => ['Lead', 'Closed', 'Dead'].includes(k))).toBe(true);
    expect(keys.has('Closed') && keys.has('Dead')).toBe(true);
  });

  it('refuses, and writes nothing, when the pipeline has no won/lost stage', async () => {
    await Stage.insertMany([{ key: 'Only', label: 'Only', color: 'blue', kind: 'open', order: 0 }]);
    await expect(applyDemoSeed(PASSWORD)).rejects.toThrow(/won.*lost|lost.*won|one "won"/);
    expect(await Lead.countDocuments()).toBe(0);
    expect(await User.countDocuments()).toBe(0);
  });
});
