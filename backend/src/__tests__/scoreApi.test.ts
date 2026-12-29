import request from 'supertest';
import { app } from './testApp';
import Lead from '../models/Lead';
import Activity from '../models/Activity';
import { makeUser, auth, postLead, putLead, delLead, addTask, iso, TestUser } from './helpers';
import { ScriptedLlm, say, call, aiApp, chat, allToolText } from './aiHelpers';

const idOf = (res: { body: { data: { _id: string } } }) => res.body.data._id;
const DAY = 24 * 3600 * 1000;
const score = (u: TestUser, id: string) => request(app).get(`/api/leads/${id}/score`).set(auth(u));
const priorities = (u: TestUser, qs = '') => request(app).get(`/api/analytics/priorities${qs}`).set(auth(u));
/** Rewrites history directly in the database (Mongoose treats createdAt as immutable). */
const backdateActivity = (leadId: string, days: number) =>
  Activity.collection.updateMany({ lead: new (require('mongoose').Types.ObjectId)(leadId) }, { $set: { createdAt: new Date(Date.now() - days * DAY) } });
const closedLeads = (owner: TestUser, source: string, won: number, lost: number) =>
  Lead.insertMany([
    ...Array.from({ length: won }, (_, i) => ({ name: `W${source}${i}`, email: `w${i}@example.com`, source, status: 'Won', createdBy: owner.id })),
    ...Array.from({ length: lost }, (_, i) => ({ name: `L${source}${i}`, email: `l${i}@example.com`, source, status: 'Lost', createdBy: owner.id })),
  ]);

describe('GET /api/leads/:id/score', () => {
  it('scores a brand-new lead from first principles: 40 + 0 + 20 + 0 - 5 + 0 = 55 (medium)', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    const res = await score(u, id);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.result).toMatchObject({ applicable: true, rawScore: 55, score: 55, band: 'medium', version: 'v1' });
    expect(d.result.factors.map((f: { points: number }) => f.points)).toEqual([0, 20, 0, -5, 0]);
    expect(d.result.nextAction.code).toBe('schedule_follow_up');
    expect(d.result.disclaimer).toMatch(/not a probability/i);
  });

  it('a scheduled follow-up adds 10; an overdue one subtracts 10 and becomes the next action', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    await addTask(u, id, { dueAt: iso(48) });
    expect((await score(u, id)).body.data.result.rawScore).toBe(70); // 40 + 0 + 20 + 0 + 10 + 0

    const id2 = idOf(await postLead(u));
    await addTask(u, id2, { dueAt: iso(-48) });
    const r = (await score(u, id2)).body.data.result;
    expect(r.rawScore).toBe(50); // 40 + 0 + 20 + 0 - 10 + 0
    expect(r.nextAction.code).toBe('complete_overdue');
  });

  it('a completed follow-up no longer counts', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    const t = (await addTask(u, id, { dueAt: iso(48) })).body.data;
    await request(app).post(`/api/tasks/${t._id}/complete`).set(auth(u));
    expect((await score(u, id)).body.data.result.factors.find((f: { key: string }) => f.key === 'follow_up').points).toBe(-5);
  });

  it('recency uses the NEWEST activity, not the oldest', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    await backdateActivity(id, 20); // everything so far is 20 days old
    expect((await score(u, id)).body.data.result.factors.find((x: { key: string }) => x.key === 'recency').points).toBe(-5);
    await addTask(u, id, { dueAt: iso(48) }); // a fresh audit entry, written today
    expect(await Activity.countDocuments({ lead: id })).toBeGreaterThan(1);
    const f = (await score(u, id)).body.data.result.factors;
    expect(f.find((x: { key: string }) => x.key === 'recency').points).toBe(20);
  });

  it('uses real activity age and time in stage', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    await backdateActivity(id, 20);
    await Lead.updateOne({ _id: id }, { $set: { stageEnteredAt: new Date(Date.now() - 31 * DAY) } });
    const f = (await score(u, id)).body.data.result.factors;
    expect(f.find((x: { key: string }) => x.key === 'recency').points).toBe(-5);
    expect(f.find((x: { key: string }) => x.key === 'stalled').points).toBe(-15);
  });

  it('moving a lead to a later stage raises the stage factor', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    await putLead(u, id, { status: 'Qualified' });
    expect((await score(u, id)).body.data.result.factors[0].points).toBe(25);
  });

  it('won and lost leads are not scored', async () => {
    const u = await makeUser('sales');
    const id = idOf(await postLead(u));
    await putLead(u, id, { status: 'Won' });
    const r = (await score(u, id)).body.data.result;
    expect(r).toMatchObject({ applicable: false, score: null, band: null });
    await putLead(u, id, { status: 'Lost' });
    expect((await score(u, id)).body.data.result.applicable).toBe(false);
  });

  it('source track record counts only closed leads the caller can see', async () => {
    const mine = await makeUser('sales');
    const other = await makeUser('sales');
    const admin = await makeUser('admin');
    await closedLeads(other, 'Referral', 8, 2); // 80% win, owned by someone else
    await closedLeads(other, 'Website', 0, 10); // overall 8/20 = 40%
    const id = idOf(await postLead(mine, { source: 'Referral' }));
    const asMine = (await score(mine, id)).body.data.result.factors.find((f: { key: string }) => f.key === 'source');
    expect(asMine.points).toBe(0);
    expect(asMine.reason).toMatch(/not enough closed/i);

    const asAdmin = (await score(admin, id)).body.data.result.factors.find((f: { key: string }) => f.key === 'source');
    expect(asAdmin.points).toBe(10); // (0.8 - 0.4) * 30 = 12, capped at 10
    expect(asAdmin.reason).toMatch(/80% of 10 closed deals, against 40% overall/);
  });

  it('follows the same access rules as the other lead routes', async () => {
    const owner = await makeUser('sales');
    const stranger = await makeUser('sales');
    const id = idOf(await postLead(owner));
    expect((await score(stranger, id)).status).toBe(403);
    expect((await request(app).get(`/api/leads/${id}/score`)).status).toBe(401);
    expect((await request(app).get('/api/leads/not-an-id/score').set(auth(owner))).status).toBe(400);
    expect((await score(owner, '64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
    await delLead(owner, id);
    expect((await score(owner, id)).status).toBe(404); // in the trash: not scored, not leaked
    expect((await score(stranger, id)).status).toBe(404);
  });

  it('an admin can score any live lead', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const id = idOf(await postLead(rep));
    expect((await score(admin, id)).status).toBe(200);
  });
});

describe('GET /api/analytics/priorities', () => {
  it('ranks open leads by score, best first, and the numbers add up', async () => {
    const u = await makeUser('sales');
    const low = idOf(await postLead(u, { name: 'Low' }));
    const high = idOf(await postLead(u, { name: 'High' }));
    const mid = idOf(await postLead(u, { name: 'Mid' }));
    await putLead(u, high, { status: 'Qualified' });
    await addTask(u, high, { dueAt: iso(48) });
    await putLead(u, mid, { status: 'Contacted' });
    await backdateActivity(low, 40);

    const res = await priorities(u);
    expect(res.status).toBe(200);
    const leads = res.body.data.leads;
    expect(leads.map((l: { name: string }) => l.name)).toEqual(['High', 'Mid', 'Low']);
    const scores = leads.map((l: { result: { score: number } }) => l.result.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    for (const l of leads) {
      const r = l.result;
      expect(r.rawScore).toBe(r.base + r.factors.reduce((n: number, f: { points: number }) => n + f.points, 0));
    }
    expect(res.body.data.scoredCount).toBe(3);
  });

  it('excludes closed and trashed leads, and honours limit', async () => {
    const u = await makeUser('sales');
    const keep = await Promise.all([1, 2, 3].map(async (n) => idOf(await postLead(u, { name: `Open${n}` }))));
    const won = idOf(await postLead(u, { name: 'Done' }));
    await putLead(u, won, { status: 'Won' });
    const trashed = idOf(await postLead(u, { name: 'Gone' }));
    await delLead(u, trashed);
    const all = (await priorities(u, '?limit=20')).body.data;
    expect(all.leads.map((l: { name: string }) => l.name).sort()).toEqual(['Open1', 'Open2', 'Open3']);
    expect(all.scoredCount).toBe(3);
    expect((await priorities(u, '?limit=2')).body.data.leads).toHaveLength(2);
    expect(keep).toHaveLength(3);
  });

  it('breaks ties by the quieter lead first, then by name', async () => {
    const u = await makeUser('sales');
    const a = idOf(await postLead(u, { name: 'Alpha' }));
    const b = idOf(await postLead(u, { name: 'Bravo' }));
    await backdateActivity(b, 2); // still +20 recency, same score, but quieter
    const names = (await priorities(u)).body.data.leads.map((l: { name: string }) => l.name);
    expect(names).toEqual(['Bravo', 'Alpha']);
    expect(a).toBeTruthy();
  });

  it('a sales rep sees only their own leads; an admin sees everyone\'s', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const admin = await makeUser('admin');
    await postLead(a, { name: 'A-lead' });
    await postLead(b, { name: 'B-lead' });
    const names = (u: TestUser) => priorities(u, '?limit=20').then((r) => r.body.data.leads.map((l: { name: string }) => l.name).sort());
    expect(await names(a)).toEqual(['A-lead']);
    expect(await names(b)).toEqual(['B-lead']);
    expect(await names(admin)).toEqual(['A-lead', 'B-lead']);
  });

  it.each(['?limit=0', '?limit=21', '?limit=abc', '?limit=1.5', '?sort=name', '?limit[$ne]=1'])('rejects %s with 400', async (qs) => {
    const u = await makeUser('sales');
    expect((await priorities(u, qs)).status).toBe(400);
  });

  it('requires authentication, and returns an empty list for a user with no leads', async () => {
    expect((await request(app).get('/api/analytics/priorities')).status).toBe(401);
    const u = await makeUser('sales');
    const r = await priorities(u);
    expect(r.body.data).toMatchObject({ leads: [], scoredCount: 0, truncated: false });
  });
});

describe('Copilot score tools are read-only and permission-scoped', () => {
  it('get_lead_priorities returns only the user\'s own leads, with the deterministic factors', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    await postLead(a, { name: 'Mine' });
    await postLead(b, { name: 'SECRET-CANARY-LEAD' });
    const llm = new ScriptedLlm([call({ name: 'get_lead_priorities', input: {} }), say('done')]);
    const res = await chat(aiApp(llm), a, 'which leads should I focus on?');
    expect(res.body.data.trace[0]).toMatchObject({ tool: 'get_lead_priorities', ok: true });
    const text = allToolText(llm);
    expect(text).toContain('Mine');
    expect(text).not.toContain('SECRET-CANARY-LEAD');
    expect(text).toContain('Recent activity');
    expect(text).toMatch(/not a probability/i);
  });

  it('get_lead_score on someone else\'s lead looks exactly like a missing one', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const theirs = idOf(await postLead(b, { name: 'Theirs' }));
    const llm = new ScriptedLlm([call({ name: 'get_lead_score', input: { leadId: theirs } }, { name: 'get_lead_score', input: { leadId: '64b7f0f0f0f0f0f0f0f0f0f0' } }), say('no')]);
    const res = await chat(aiApp(llm), a, 'score it');
    expect(res.body.data.trace.map((t: { ok: boolean }) => t.ok)).toEqual([false, false]);
    expect(allToolText(llm)).not.toContain('Theirs');
  });

  it('get_lead_score rejects a userId or any unknown field', async () => {
    const a = await makeUser('sales');
    const id = idOf(await postLead(a));
    const llm = new ScriptedLlm([call({ name: 'get_lead_score', input: { leadId: id, userId: 'x' } }), say('no')]);
    const res = await chat(aiApp(llm), a, 'score it');
    expect(res.body.data.trace[0].ok).toBe(false);
  });

  it('system prompt tells the model not to compute scores itself', async () => {
    const a = await makeUser('sales');
    const llm = new ScriptedLlm([say('ok')]);
    await chat(aiApp(llm), a, 'hi');
    expect(llm.requests[0].system).toMatch(/Never compute, estimate or adjust a score yourself/);
  });
});
