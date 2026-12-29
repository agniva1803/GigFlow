import request from 'supertest';
import { app } from './testApp';
import Lead from '../models/Lead';
import Stage from '../models/Stage';
import { makeUser, auth, postLead, putLead, getLeadsAs, delLead, TestUser } from './helpers';

const getStages = (u: TestUser) => request(app).get('/api/stages').set(auth(u));
const addStage = (u: TestUser, body: Record<string, unknown>) => request(app).post('/api/stages').set(auth(u)).send(body);
const keysOf = (res: request.Response) => res.body.data.map((s: { key: string }) => s.key);

describe('pipeline stages', () => {
  it('default stages are created on first read, in order, preserving the original four', async () => {
    const rep = await makeUser('sales');
    const res = await getStages(rep);
    expect(res.status).toBe(200);
    expect(keysOf(res)).toEqual(['New', 'Contacted', 'Qualified', 'Won', 'Lost']);
    expect(res.body.data.find((s: { key: string }) => s.key === 'Won').kind).toBe('won');
    expect(res.body.data.find((s: { key: string }) => s.key === 'Lost').kind).toBe('lost');
    // reading twice does not duplicate
    expect(await Stage.countDocuments()).toBe(5);
    await getStages(rep);
    expect(await Stage.countDocuments()).toBe(5);
  });

  it('requires authentication', async () => {
    expect((await request(app).get('/api/stages')).status).toBe(401);
  });

  describe('configuration is admin-only', () => {
    it.each([
      ['create', (u: TestUser) => addStage(u, { label: 'Demo' })],
      ['update', (u: TestUser) => request(app).put('/api/stages/64b7f0f0f0f0f0f0f0f0f0f0').set(auth(u)).send({ label: 'x' })],
      ['reorder', (u: TestUser) => request(app).put('/api/stages/order').set(auth(u)).send({ keys: [] })],
      ['delete', (u: TestUser) => request(app).delete('/api/stages/64b7f0f0f0f0f0f0f0f0f0f0').set(auth(u))],
    ])('a sales rep cannot %s a stage (403)', async (_n, call) => {
      const rep = await makeUser('sales');
      expect((await call(rep)).status).toBe(403);
    });
  });

  describe('create', () => {
    it('derives an immutable key from the label and appends it', async () => {
      const admin = await makeUser('admin');
      const res = await addStage(admin, { label: 'Proposal sent!', color: 'purple' });
      expect(res.status).toBe(201);
      expect(res.body.data.key).toBe('Proposalsent');
      expect(res.body.data.label).toBe('Proposal sent!');
      expect(res.body.data.order).toBe(5);
      expect(res.body.data.kind).toBe('open');
    });

    it.each([
      [{ label: '' }],
      [{ label: '   ' }],
      [{ label: '12345' }],
      [{ label: 'x'.repeat(31) }],
      [{ label: { $ne: 1 } }],
      [{ label: 'Ok', color: 'neon' }],
      [{ label: 'Ok', kind: 'maybe' }],
    ])('rejects invalid input %j (400)', async (body) => {
      const admin = await makeUser('admin');
      expect((await addStage(admin, body)).status).toBe(400);
    });

    it('rejects a duplicate name, case-insensitively (409)', async () => {
      const admin = await makeUser('admin');
      expect((await addStage(admin, { label: 'contacted' })).status).toBe(409);
      expect((await addStage(admin, { label: 'NEW' })).status).toBe(409);
    });

    it('caps the pipeline at 12 stages', async () => {
      const admin = await makeUser('admin');
      await getStages(admin);
      for (let i = 0; i < 7; i++) expect((await addStage(admin, { label: `Extra${String.fromCharCode(65 + i)}` })).status).toBe(201);
      expect((await addStage(admin, { label: 'OneTooMany' })).status).toBe(409);
    });
  });

  describe('update', () => {
    it('changes label, color and kind but never the key', async () => {
      const admin = await makeUser('admin');
      const stages = (await getStages(admin)).body.data;
      const contacted = stages.find((s: { key: string }) => s.key === 'Contacted');
      const res = await request(app)
        .put(`/api/stages/${contacted._id}`)
        .set(auth(admin))
        .send({ label: 'Reached out', color: 'pink', key: 'Hacked' });
      expect(res.status).toBe(200);
      expect(res.body.data.label).toBe('Reached out');
      expect(res.body.data.color).toBe('pink');
      expect(res.body.data.key).toBe('Contacted');
    });

    it('rejects renaming onto another stage\'s name (409)', async () => {
      const admin = await makeUser('admin');
      const stages = (await getStages(admin)).body.data;
      const contacted = stages.find((s: { key: string }) => s.key === 'Contacted');
      expect((await request(app).put(`/api/stages/${contacted._id}`).set(auth(admin)).send({ label: 'qualified' })).status).toBe(409);
    });

    it('will not turn the last open stage into a terminal one', async () => {
      const admin = await makeUser('admin');
      const stages = (await getStages(admin)).body.data;
      for (const key of ['Contacted', 'Qualified']) {
        const s = stages.find((x: { key: string }) => x.key === key);
        await Stage.deleteOne({ _id: s._id });
      }
      const onlyOpen = stages.find((s: { key: string }) => s.key === 'New');
      expect((await request(app).put(`/api/stages/${onlyOpen._id}`).set(auth(admin)).send({ kind: 'lost' })).status).toBe(409);
    });

    it('404 for an unknown stage, 400 for a malformed id', async () => {
      const admin = await makeUser('admin');
      expect((await request(app).put('/api/stages/64b7f0f0f0f0f0f0f0f0f0f0').set(auth(admin)).send({ label: 'x' })).status).toBe(404);
      expect((await request(app).put('/api/stages/nope').set(auth(admin)).send({ label: 'x' })).status).toBe(400);
    });
  });

  describe('reorder', () => {
    it('applies a full permutation', async () => {
      const admin = await makeUser('admin');
      await getStages(admin);
      const res = await request(app).put('/api/stages/order').set(auth(admin)).send({ keys: ['Lost', 'Won', 'Qualified', 'Contacted', 'New'] });
      expect(res.status).toBe(200);
      expect(keysOf(res)).toEqual(['Lost', 'Won', 'Qualified', 'Contacted', 'New']);
      expect(keysOf(await getStages(admin))).toEqual(['Lost', 'Won', 'Qualified', 'Contacted', 'New']);
    });

    it.each([
      [['New', 'Contacted']],
      [['New', 'New', 'Qualified', 'Won', 'Lost']],
      [['New', 'Contacted', 'Qualified', 'Won', 'Nope']],
      ['nope'],
    ])('rejects a non-permutation %j (400)', async (keys) => {
      const admin = await makeUser('admin');
      await getStages(admin);
      expect((await request(app).put('/api/stages/order').set(auth(admin)).send({ keys })).status).toBe(400);
    });
  });

  describe('delete', () => {
    it('is refused while any lead uses the stage, including a trashed one', async () => {
      const admin = await makeUser('admin');
      const created = await postLead(admin, { status: 'Contacted' });
      const stages = (await getStages(admin)).body.data;
      const contacted = stages.find((s: { key: string }) => s.key === 'Contacted');

      let res = await request(app).delete(`/api/stages/${contacted._id}`).set(auth(admin));
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/1 lead is in this stage/);

      await delLead(admin, created.body.data._id); // trashed leads still count
      res = await request(app).delete(`/api/stages/${contacted._id}`).set(auth(admin));
      expect(res.status).toBe(409);
    });

    it('removes an unused stage and keeps the order contiguous', async () => {
      const admin = await makeUser('admin');
      const stages = (await getStages(admin)).body.data;
      const contacted = stages.find((s: { key: string }) => s.key === 'Contacted');
      expect((await request(app).delete(`/api/stages/${contacted._id}`).set(auth(admin))).status).toBe(200);
      const after = (await getStages(admin)).body.data;
      expect(after.map((s: { key: string }) => s.key)).toEqual(['New', 'Qualified', 'Won', 'Lost']);
      expect(after.map((s: { order: number }) => s.order)).toEqual([0, 1, 2, 3]);
    });

    it('will not delete the last open stage', async () => {
      const admin = await makeUser('admin');
      const stages = (await getStages(admin)).body.data;
      for (const key of ['Contacted', 'Qualified']) {
        await request(app).delete(`/api/stages/${stages.find((s: { key: string }) => s.key === key)._id}`).set(auth(admin));
      }
      const last = stages.find((s: { key: string }) => s.key === 'New');
      const res = await request(app).delete(`/api/stages/${last._id}`).set(auth(admin));
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/at least one open stage/);
    });
  });
});

describe('leads use the configured stages', () => {
  it('a lead can be created in and moved to a custom stage', async () => {
    const admin = await makeUser('admin');
    await addStage(admin, { label: 'Proposal' });
    const created = await postLead(admin, { status: 'Proposal' });
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe('Proposal');
    const moved = await putLead(admin, created.body.data._id, { status: 'Won' });
    expect(moved.status).toBe(200);
    expect(moved.body.data.status).toBe('Won');
  });

  it('rejects an unknown stage on create and update (400)', async () => {
    const rep = await makeUser('sales');
    expect((await postLead(rep, { status: 'Nonexistent' })).status).toBe(400);
    const ok = await postLead(rep);
    expect((await putLead(rep, ok.body.data._id, { status: 'Nonexistent' })).status).toBe(400);
    expect((await putLead(rep, ok.body.data._id, { status: { $ne: 1 } })).status).toBe(400);
  });

  it('a deleted stage can no longer be used', async () => {
    const admin = await makeUser('admin');
    const stages = (await getStages(admin)).body.data;
    const qualified = stages.find((s: { key: string }) => s.key === 'Qualified');
    await request(app).delete(`/api/stages/${qualified._id}`).set(auth(admin));
    expect((await postLead(admin, { status: 'Qualified' })).status).toBe(400);
  });

  it('new leads start in the first open stage when no status is given', async () => {
    const admin = await makeUser('admin');
    await request(app).put('/api/stages/order').set(auth(admin)).send({ keys: ['Won', 'Contacted', 'New', 'Qualified', 'Lost'] });
    const created = await postLead(admin);
    expect(created.body.data.status).toBe('Contacted'); // first stage of kind "open"
  });

  it('the status filter accepts configured stages and rejects others (400)', async () => {
    const rep = await makeUser('sales');
    await postLead(rep, { status: 'Won' });
    expect((await getLeadsAs(rep, '?status=Won')).body.data).toHaveLength(1);
    expect((await getLeadsAs(rep, '?status=Hacked')).status).toBe(400);
  });

  it('stats list every configured stage, zero-filled, including custom ones', async () => {
    const admin = await makeUser('admin');
    await addStage(admin, { label: 'Proposal' });
    await postLead(admin, { status: 'Proposal' });
    const res = await request(app).get('/api/leads/stats').set(auth(admin));
    expect(res.body.data.byStatus).toEqual({ New: 0, Contacted: 0, Qualified: 0, Won: 0, Lost: 0, Proposal: 1 });
  });

  it('bulk import falls back to the first stage for an unknown/blank stage and accepts custom ones', async () => {
    const admin = await makeUser('admin');
    await addStage(admin, { label: 'Proposal' });
    const res = await request(app)
      .post('/api/leads/bulk-import')
      .set(auth(admin))
      .send({
        rows: [
          { name: 'Row One', email: 'one@example.com', source: 'Website', status: 'Proposal' },
          { name: 'Row Two', email: 'two@example.com', source: 'Website', status: 'Bogus' },
          { name: 'Row Three', email: 'three@example.com', source: 'Website' },
        ],
      });
    expect(res.body.data.createdCount).toBe(3);
    const byEmail = Object.fromEntries((await Lead.find()).map((l) => [l.email, l.status]));
    expect(byEmail).toEqual({ 'one@example.com': 'Proposal', 'two@example.com': 'New', 'three@example.com': 'New' });
  });
});

describe('stage clock (lead ageing basis)', () => {
  it('stageEnteredAt is set on create, restarts when the stage changes, not on other edits', async () => {
    const rep = await makeUser('sales');
    const created = await postLead(rep);
    const id = created.body.data._id;
    const t0 = new Date((await Lead.findById(id))!.stageEnteredAt!).getTime();
    expect(t0).toBeGreaterThan(Date.now() - 5000);

    // age it, then edit a non-stage field: clock must not move
    await Lead.updateOne({ _id: id }, { stageEnteredAt: new Date('2026-01-01T00:00:00Z') });
    await putLead(rep, id, { notes: 'just a note' });
    expect((await Lead.findById(id))!.stageEnteredAt!.toISOString()).toBe('2026-01-01T00:00:00.000Z');

    // changing the stage restarts it
    await putLead(rep, id, { status: 'Contacted' });
    expect((await Lead.findById(id))!.stageEnteredAt!.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  it('re-saving the same status does not restart the clock', async () => {
    const rep = await makeUser('sales');
    const created = await postLead(rep, { status: 'Contacted' });
    const id = created.body.data._id;
    await Lead.updateOne({ _id: id }, { stageEnteredAt: new Date('2026-01-01T00:00:00Z') });
    await putLead(rep, id, { status: 'Contacted' });
    expect((await Lead.findById(id))!.stageEnteredAt!.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });
});
