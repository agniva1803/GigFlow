import request from 'supertest';
import { app } from './testApp';
import Lead from '../models/Lead';
import Stage from '../models/Stage';
import { summarizeLeads, summarizeTeam, daysInStage, LeadRow } from '../services/analytics';
import { DEFAULT_STAGES } from '../services/stages';
import { makeUser, auth, postLead, putLead, delLead, addTask, iso } from './helpers';

const NOW = new Date('2026-06-30T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000);
const stages = DEFAULT_STAGES;
const lead = (over: Partial<LeadRow> & { status: string }): LeadRow => ({
  _id: Math.random().toString(36).slice(2),
  name: 'L',
  source: 'Website',
  createdBy: 'u1',
  createdAt: daysAgo(100),
  stageEnteredAt: daysAgo(0),
  ...over,
});

describe('summarizeLeads (pure, fixed clock)', () => {
  it('daysInStage uses the stage clock, falls back to createdAt, never goes negative', () => {
    expect(daysInStage({ createdAt: daysAgo(50), stageEnteredAt: daysAgo(3) }, NOW)).toBe(3);
    expect(daysInStage({ createdAt: daysAgo(50), stageEnteredAt: null }, NOW)).toBe(50);
    expect(daysInStage({ createdAt: daysAgo(50), stageEnteredAt: new Date(NOW.getTime() + 86400000) }, NOW)).toBe(0);
  });

  it('computes funnel counts, win rate and win share', () => {
    const s = summarizeLeads(
      [lead({ status: 'New' }), lead({ status: 'New' }), lead({ status: 'Contacted' }), lead({ status: 'Won' }), lead({ status: 'Won' }), lead({ status: 'Lost' })],
      stages,
      NOW
    );
    expect(s.total).toBe(6);
    expect(s.funnel.map((f) => [f.key, f.count])).toEqual([['New', 2], ['Contacted', 1], ['Qualified', 0], ['Won', 2], ['Lost', 1]]);
    expect(s.conversion).toEqual({ won: 2, lost: 1, open: 3, winRate: 66.7, wonShare: 33.3 });
  });

  it('winRate is null (not 0%) when nothing has been decided', () => {
    const s = summarizeLeads([lead({ status: 'New' })], stages, NOW);
    expect(s.conversion.winRate).toBeNull();
    expect(summarizeLeads([], stages, NOW).conversion).toEqual({ won: 0, lost: 0, open: 0, winRate: null, wonShare: null });
  });

  it('ageing only counts open leads and buckets by days in stage', () => {
    const s = summarizeLeads(
      [
        lead({ status: 'New', stageEnteredAt: daysAgo(0) }),
        lead({ status: 'New', stageEnteredAt: daysAgo(7) }),
        lead({ status: 'Contacted', stageEnteredAt: daysAgo(8) }),
        lead({ status: 'Contacted', stageEnteredAt: daysAgo(30) }),
        lead({ status: 'Qualified', stageEnteredAt: daysAgo(31) }),
        lead({ status: 'Qualified', stageEnteredAt: null, createdAt: daysAgo(90) }), // legacy lead
        lead({ status: 'Won', stageEnteredAt: daysAgo(400) }), // closed: ignored
        lead({ status: 'Lost', stageEnteredAt: daysAgo(400) }),
      ],
      stages,
      NOW
    );
    expect(s.ageing.buckets).toEqual([
      { label: '0–7 days', count: 2 },
      { label: '8–14 days', count: 1 },
      { label: '15–30 days', count: 1 },
      { label: '31+ days', count: 2 },
    ]);
    expect(s.ageing.stale.map((x) => x.daysInStage)).toEqual([90, 31, 30, 8, 7]);
    expect(s.funnel.find((f) => f.key === 'Won')!.avgDaysInStage).toBeNull();
    expect(s.funnel.find((f) => f.key === 'New')!.avgDaysInStage).toBe(3.5);
  });

  it('breaks results down by source with per-source win rate', () => {
    const s = summarizeLeads(
      [
        lead({ status: 'Won', source: 'Referral' }),
        lead({ status: 'Lost', source: 'Referral' }),
        lead({ status: 'Won', source: 'Website' }),
        lead({ status: 'New', source: 'Website' }),
        lead({ status: 'New', source: 'Website' }),
      ],
      stages,
      NOW
    );
    expect(s.bySource).toEqual([
      { source: 'Website', total: 3, won: 1, lost: 0, winRate: 100 },
      { source: 'Referral', total: 2, won: 1, lost: 1, winRate: 50 },
    ]);
  });

  it('respects configured stage kinds, not hard-coded names', () => {
    const custom = [
      { key: 'Intro', label: 'Intro', kind: 'open' as const, color: 'blue' as const },
      { key: 'Signed', label: 'Signed', kind: 'won' as const, color: 'teal' as const },
      { key: 'Dead', label: 'Dead', kind: 'lost' as const, color: 'red' as const },
    ];
    const s = summarizeLeads([lead({ status: 'Signed' }), lead({ status: 'Dead' }), lead({ status: 'Intro' })], custom, NOW);
    expect(s.conversion).toMatchObject({ won: 1, lost: 1, open: 1, winRate: 50 });
  });
});

describe('summarizeTeam (pure)', () => {
  it('attributes each lead to its assignee, else its creator', () => {
    const users = [
      { _id: 'a', name: 'Asha', role: 'sales' },
      { _id: 'b', name: 'Bilal', role: 'sales' },
    ];
    const rows = summarizeTeam(
      [
        lead({ status: 'Won', createdBy: 'a', assignedTo: 'b' }), // Bilal's win, not Asha's
        lead({ status: 'Lost', createdBy: 'a' }),
        lead({ status: 'New', createdBy: 'b' }),
      ],
      stages,
      users,
      new Map([['a', 2]])
    );
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by.Bilal).toMatchObject({ leads: 2, won: 1, open: 1, lost: 0, winRate: 100, overdueTasks: 0 });
    expect(by.Asha).toMatchObject({ leads: 1, won: 0, lost: 1, winRate: 0, overdueTasks: 2 });
    expect(rows[0].name).toBe('Bilal'); // most wins first
  });
});

describe('analytics API', () => {
  const overview = (u: Parameters<typeof auth>[0]) => request(app).get('/api/analytics/overview').set(auth(u));

  it('requires authentication', async () => {
    expect((await request(app).get('/api/analytics/overview')).status).toBe(401);
    expect((await request(app).get('/api/analytics/team')).status).toBe(401);
  });

  it('is scoped to the leads the caller can see; admins see everything', async () => {
    const admin = await makeUser('admin');
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    await postLead(a, { status: 'Won' });
    await postLead(a, { status: 'New' });
    await postLead(b, { status: 'Lost' });
    await postLead(admin, { status: 'New', assignedTo: a.id }); // visible to a via assignment

    expect((await overview(a)).body.data.total).toBe(3);
    expect((await overview(b)).body.data.total).toBe(1);
    const adm = (await overview(admin)).body.data;
    expect(adm.total).toBe(4);
    expect(adm.conversion).toMatchObject({ won: 1, lost: 1, open: 2, winRate: 50 });
  });

  it('excludes trashed leads', async () => {
    const a = await makeUser('sales');
    const l = await postLead(a);
    await postLead(a);
    await delLead(a, l.body.data._id);
    expect((await overview(a)).body.data.total).toBe(1);
  });

  it('ageing reflects a real stage move: an old lead that moves stage becomes fresh', async () => {
    const a = await makeUser('sales');
    const l = await postLead(a);
    await Lead.updateOne({ _id: l.body.data._id }, { stageEnteredAt: new Date(Date.now() - 40 * 86400000) });
    expect((await overview(a)).body.data.ageing.buckets[3].count).toBe(1);
    await putLead(a, l.body.data._id, { status: 'Contacted' });
    const after = (await overview(a)).body.data.ageing.buckets;
    expect(after[0].count).toBe(1);
    expect(after[3].count).toBe(0);
  });

  it('uses admin-configured stage kinds for conversion', async () => {
    const admin = await makeUser('admin');
    await request(app).post('/api/stages').set(auth(admin)).send({ label: 'Signed', kind: 'won' });
    await postLead(admin, { status: 'Signed' });
    await postLead(admin, { status: 'Lost' });
    expect((await overview(admin)).body.data.conversion).toMatchObject({ won: 1, lost: 1, winRate: 50 });
    expect(await Stage.countDocuments()).toBe(6);
  });

  describe('team', () => {
    it('is admin-only (403 for sales)', async () => {
      const rep = await makeUser('sales');
      expect((await request(app).get('/api/analytics/team').set(auth(rep))).status).toBe(403);
    });

    it('reports per-person leads, outcomes and overdue follow-ups', async () => {
      const admin = await makeUser('admin');
      const rep = await makeUser('sales', 'Rita Rep');
      const won = await postLead(admin, { status: 'Won', assignedTo: rep.id });
      await postLead(admin, { status: 'Lost', assignedTo: rep.id });
      const open = await postLead(rep);
      await addTask(rep, open.body.data._id, { dueAt: iso(-48) }); // overdue
      await addTask(rep, open.body.data._id, { dueAt: iso(48) }); // not overdue
      await addTask(admin, won.body.data._id, { dueAt: iso(-1) }); // admin's overdue

      const res = await request(app).get('/api/analytics/team').set(auth(admin));
      expect(res.status).toBe(200);
      const row = res.body.data.team.find((r: { name: string }) => r.name === 'Rita Rep');
      expect(row).toMatchObject({ leads: 3, won: 1, lost: 1, open: 1, winRate: 50, overdueTasks: 1 });
      const adminRow = res.body.data.team.find((r: { userId: string }) => r.userId === admin.id);
      expect(adminRow.overdueTasks).toBe(1);
    });

    it('does not count overdue follow-ups on trashed leads', async () => {
      const admin = await makeUser('admin');
      const l = await postLead(admin);
      await addTask(admin, l.body.data._id, { dueAt: iso(-48) });
      await delLead(admin, l.body.data._id);
      const res = await request(app).get('/api/analytics/team').set(auth(admin));
      expect(res.body.data.team.find((r: { userId: string }) => r.userId === admin.id).overdueTasks).toBe(0);
    });
  });
});
