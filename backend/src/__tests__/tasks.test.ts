import request from 'supertest';
import { app } from './testApp';
import Activity from '../models/Activity';
import Task from '../models/Task';
import {
  makeUser, auth, postLead, putLead, delLead, addTask, listTasks, iso, getActivity,
} from './helpers';

const act = (path: string, u: Parameters<typeof auth>[0], method: 'post' | 'put' | 'delete' = 'post', body: object = {}) =>
  request(app)[method](path).set(auth(u)).send(body);

describe('follow-up tasks: creating', () => {
  it('creates a task on your own lead, assigned to you, and records it in the audit trail', async () => {
    const rep = await makeUser('sales');
    const lead = await postLead(rep);
    const res = await addTask(rep, lead.body.data._id, { title: 'Send proposal', notes: 'PDF v2' });
    expect(res.status).toBe(201);
    expect(res.body.data.title).toBe('Send proposal');
    expect(res.body.data.assignedTo._id).toBe(rep.id);
    expect(res.body.data.completedAt).toBeNull();

    const trail = await getActivity(rep, lead.body.data._id);
    expect(trail.body.data.some((a: { action: string }) => a.action === 'task_added')).toBe(true);
  });

  it.each([
    [{ title: '' }],
    [{ title: '   ' }],
    [{ title: 'x'.repeat(201) }],
    [{ title: { $ne: 1 } }],
    [{ dueAt: 'tomorrow' }],
    [{ dueAt: '' }],
    [{ dueAt: { $gt: 0 } }],
    [{ dueAt: '1970-01-01T00:00:00Z' }],
    [{ dueAt: '2099-01-01T00:00:00Z' }],
    [{ notes: 'n'.repeat(501) }],
    [{ notes: { a: 1 } }],
    [{ assignedTo: 'not-an-id' }],
  ])('rejects invalid input %j (400)', async (bad) => {
    const rep = await makeUser('sales');
    const lead = await postLead(rep);
    const res = await addTask(rep, lead.body.data._id, bad);
    expect(res.status).toBe(400);
    expect(await Task.countDocuments()).toBe(0);
  });

  it('a stranger cannot add a task to someone else\'s lead (404) and nothing is created', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const lead = await postLead(a);
    expect((await addTask(b, lead.body.data._id)).status).toBe(404);
    expect(await Task.countDocuments()).toBe(0);
  });

  it('the lead\'s assignee can add a task', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = await postLead(admin, { assignedTo: rep.id });
    expect((await addTask(rep, lead.body.data._id)).status).toBe(201);
  });

  it('cannot add a task to a trashed lead (409 for the owner, 404 for others)', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const stranger = await makeUser('sales');
    const lead = await postLead(rep);
    await delLead(rep, lead.body.data._id);
    expect((await addTask(rep, lead.body.data._id)).status).toBe(409);
    expect((await addTask(stranger, lead.body.data._id)).status).toBe(404);
    expect((await addTask(admin, lead.body.data._id)).status).toBe(409);
  });

  it('a malformed lead id is a 400, an unknown one a 404', async () => {
    const rep = await makeUser('sales');
    expect((await addTask(rep, 'nope')).status).toBe(400);
    expect((await addTask(rep, '64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
  });
});

describe('follow-up tasks: who can be assigned', () => {
  it('a sales rep cannot assign a follow-up to someone else (403)', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const lead = await postLead(a);
    expect((await addTask(a, lead.body.data._id, { assignedTo: b.id })).status).toBe(403);
  });

  it('an admin can assign to a user who can see the lead', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = await postLead(admin, { assignedTo: rep.id });
    const res = await addTask(admin, lead.body.data._id, { assignedTo: rep.id });
    expect(res.status).toBe(201);
    expect(res.body.data.assignedTo._id).toBe(rep.id);
  });

  it('an admin cannot assign to a user who cannot see the lead (400) — no side door into a lead', async () => {
    const admin = await makeUser('admin');
    const outsider = await makeUser('sales');
    const lead = await postLead(admin);
    expect((await addTask(admin, lead.body.data._id, { assignedTo: outsider.id })).status).toBe(400);
  });

  it('an admin cannot assign to a user that does not exist (400)', async () => {
    const admin = await makeUser('admin');
    const lead = await postLead(admin);
    expect((await addTask(admin, lead.body.data._id, { assignedTo: '64b7f0f0f0f0f0f0f0f0f0f0' })).status).toBe(400);
  });
});

describe('follow-up tasks: per-lead list', () => {
  it('shows tasks to anyone who can view the lead, and not to strangers', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const stranger = await makeUser('sales');
    const lead = await postLead(admin, { assignedTo: rep.id });
    const id = lead.body.data._id;
    await addTask(admin, id, { title: 'T1' });

    expect((await request(app).get(`/api/leads/${id}/tasks`).set(auth(rep))).body.data).toHaveLength(1);
    expect((await request(app).get(`/api/leads/${id}/tasks`).set(auth(stranger))).status).toBe(404);
  });

  it('lists open tasks before completed ones', async () => {
    const rep = await makeUser('sales');
    const lead = await postLead(rep);
    const id = lead.body.data._id;
    const first = await addTask(rep, id, { title: 'Done one', dueAt: iso(1) });
    await addTask(rep, id, { title: 'Open one', dueAt: iso(48) });
    await act(`/api/tasks/${first.body.data._id}/complete`, rep);
    const res = await request(app).get(`/api/leads/${id}/tasks`).set(auth(rep));
    expect(res.body.data.map((t: { title: string }) => t.title)).toEqual(['Open one', 'Done one']);
  });
});

describe('follow-up tasks: change, complete, reopen, delete', () => {
  it('the creator can update, complete, reopen and delete; completion is audited', async () => {
    const rep = await makeUser('sales');
    const lead = await postLead(rep);
    const t = (await addTask(rep, lead.body.data._id)).body.data._id;

    const upd = await act(`/api/tasks/${t}`, rep, 'put', { title: 'Renamed', dueAt: iso(72) });
    expect(upd.status).toBe(200);
    expect(upd.body.data.title).toBe('Renamed');

    const done = await act(`/api/tasks/${t}/complete`, rep);
    expect(done.status).toBe(200);
    expect(done.body.data.completedAt).toBeTruthy();
    expect((await Activity.find({ lead: lead.body.data._id })).some((a) => a.action === 'task_completed')).toBe(true);

    expect((await act(`/api/tasks/${t}/complete`, rep)).status).toBe(409);
    expect((await act(`/api/tasks/${t}/reopen`, rep)).body.data.completedAt).toBeNull();
    expect((await act(`/api/tasks/${t}/reopen`, rep)).status).toBe(409);
    expect((await act(`/api/tasks/${t}`, rep, 'delete')).status).toBe(200);
    expect(await Task.countDocuments()).toBe(0);
  });

  it('a lead editor who neither created nor owns the task cannot change it (403)', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = await postLead(admin, { assignedTo: rep.id });
    const t = (await addTask(admin, lead.body.data._id)).body.data._id; // created by admin, assigned to admin
    for (const [path, method] of [
      [`/api/tasks/${t}`, 'put'],
      [`/api/tasks/${t}/complete`, 'post'],
      [`/api/tasks/${t}`, 'delete'],
    ] as const) {
      expect((await act(path, rep, method, { title: 'x' })).status).toBe(403);
    }
    expect(await Task.countDocuments({ completedAt: null })).toBe(1);
  });

  it('the person a task is assigned to can complete it', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = await postLead(admin, { assignedTo: rep.id });
    const t = (await addTask(admin, lead.body.data._id, { assignedTo: rep.id })).body.data._id;
    expect((await act(`/api/tasks/${t}/complete`, rep)).status).toBe(200);
  });

  it('a stranger gets 404 (the task\'s existence is not revealed)', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const lead = await postLead(a);
    const t = (await addTask(a, lead.body.data._id)).body.data._id;
    expect((await act(`/api/tasks/${t}/complete`, b)).status).toBe(404);
    expect((await act(`/api/tasks/${t}`, b, 'delete')).status).toBe(404);
  });

  it('ignores attempts to mass-assign lead, createdBy and completedAt through update', async () => {
    const a = await makeUser('sales');
    const b = await makeUser('sales');
    const l1 = await postLead(a);
    const l2 = await postLead(b);
    const t = (await addTask(a, l1.body.data._id)).body.data._id;
    await act(`/api/tasks/${t}`, a, 'put', { title: 'ok', lead: l2.body.data._id, createdBy: b.id, completedAt: new Date().toISOString() });
    const stored = await Task.findById(t);
    expect(String(stored?.lead)).toBe(l1.body.data._id);
    expect(String(stored?.createdBy)).toBe(a.id);
    expect(stored?.completedAt).toBeNull();
  });

  it('tasks on a trashed lead cannot be changed (404 for rep, 409 for admin) and come back on restore', async () => {
    const admin = await makeUser('admin');
    const rep = await makeUser('sales');
    const lead = await postLead(rep);
    const t = (await addTask(rep, lead.body.data._id)).body.data._id;
    await delLead(rep, lead.body.data._id);
    expect((await act(`/api/tasks/${t}/complete`, rep)).status).toBe(409); // owner can see the trashed lead
    expect((await act(`/api/tasks/${t}/complete`, admin)).status).toBe(409);
    await request(app).post(`/api/leads/${lead.body.data._id}/restore`).set(auth(rep));
    expect((await act(`/api/tasks/${t}/complete`, rep)).status).toBe(200);
  });

  it('malformed ids are 400', async () => {
    const rep = await makeUser('sales');
    expect((await act('/api/tasks/nope/complete', rep)).status).toBe(400);
  });
});

describe('follow-up tasks: reminders list', () => {
  const setup = async () => {
    const rep = await makeUser('sales');
    const lead = await postLead(rep, { name: 'Remind Me' });
    const id = lead.body.data._id;
    const overdue = await addTask(rep, id, { title: 'Overdue', dueAt: iso(-30) });
    const today = await addTask(rep, id, { title: 'Today', dueAt: iso(2) });
    const later = await addTask(rep, id, { title: 'Later', dueAt: iso(24 * 10) });
    const done = await addTask(rep, id, { title: 'Done', dueAt: iso(-5) });
    await act(`/api/tasks/${done.body.data._id}/complete`, rep);
    return { rep, id, overdue, today, later, done };
  };
  const dayParams = () => `dayStart=${encodeURIComponent(iso(-1))}&dayEnd=${encodeURIComponent(iso(5))}`;
  const titles = (res: request.Response) => res.body.data.map((t: { title: string }) => t.title);

  it('defaults to my open tasks, soonest first, each with its lead', async () => {
    const { rep } = await setup();
    const res = await listTasks(rep);
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(['Overdue', 'Today', 'Later']);
    expect(res.body.data[0].lead.name).toBe('Remind Me');
  });

  it('filters: overdue, today (needs the client\'s day boundaries), done', async () => {
    const { rep } = await setup();
    expect(titles(await listTasks(rep, '?state=overdue'))).toEqual(['Overdue']);
    expect(titles(await listTasks(rep, `?state=today&${dayParams()}`))).toEqual(['Today']);
    expect(titles(await listTasks(rep, '?state=done'))).toEqual(['Done']);
    expect(titles(await listTasks(rep, '?state=all'))).toEqual(['Overdue', 'Done', 'Today', 'Later']);
  });

  it('buckets never overlap: every open task is in exactly one of overdue / today / upcoming, and the counts add up', async () => {
    const { rep } = await setup();
    // one more, due earlier today: already overdue, so it is NOT in "today"
    const lead = (await postLead(rep, { name: 'Early' })).body.data._id;
    await addTask(rep, lead, { title: 'Earlier today', dueAt: iso(-1) });
    const q = `dayStart=${encodeURIComponent(iso(-3))}&dayEnd=${encodeURIComponent(iso(5))}`; // the day began 3 h ago, so "Earlier today" (1 h ago) is inside the day but already overdue
    const overdue = titles(await listTasks(rep, '?state=overdue'));
    const today = titles(await listTasks(rep, `?state=today&${q}`));
    const upcoming = titles(await listTasks(rep, `?state=upcoming&dayEnd=${encodeURIComponent(iso(5))}`));
    expect(overdue).toEqual(['Overdue', 'Earlier today']);
    expect(today).toEqual(['Today']);
    expect(upcoming).toEqual(['Later']);
    const open = titles(await listTasks(rep, '?state=open'));
    expect([...overdue, ...today, ...upcoming].sort()).toEqual([...open].sort());
    expect(new Set([...overdue, ...today, ...upcoming]).size).toBe(open.length); // no task in two buckets
    const sum = (await request(app).get(`/api/tasks/summary?dayEnd=${encodeURIComponent(iso(5))}`).set(auth(rep))).body.data;
    expect(sum).toEqual({ open: 4, overdue: 2, dueToday: 1, upcoming: 1 });
    expect(sum.open).toBe(sum.overdue + sum.dueToday + sum.upcoming);
  });

  it('upcoming needs a day end, and a day end in the past cannot put an overdue task in "upcoming"', async () => {
    const { rep } = await setup();
    expect((await listTasks(rep, '?state=upcoming')).status).toBe(400);
    const pastEnd = `?state=upcoming&dayEnd=${encodeURIComponent(iso(-100))}`;
    expect(titles(await listTasks(rep, pastEnd))).toEqual(['Today', 'Later']); // never "Overdue"
  });

  it('done lists the newest completions first, and an old completion cannot crowd them out', async () => {
    const rep = await makeUser('sales');
    const lead = (await postLead(rep)).body.data._id;
    const first = await addTask(rep, lead, { title: 'Completed first', dueAt: iso(-200) });
    const second = await addTask(rep, lead, { title: 'Completed second', dueAt: iso(-100) });
    await act(`/api/tasks/${first.body.data._id}/complete`, rep);
    await new Promise((r) => setTimeout(r, 15));
    await act(`/api/tasks/${second.body.data._id}/complete`, rep);
    // second was due LATER but completed LATER still: newest completion first (by due date it would be the other way round).
    expect(titles(await listTasks(rep, '?state=done'))).toEqual(['Completed second', 'Completed first']);
  });

  it('state=today without day boundaries is a 400', async () => {
    const { rep } = await setup();
    expect((await listTasks(rep, '?state=today')).status).toBe(400);
  });

  it.each(['state[$ne]=x', 'state=bogus', 'scope=everyone', 'assignee=nope', 'limit=500', 'limit=0', 'dayStart=yesterday&dayEnd=x&state=today'])(
    'rejects invalid query %s (400)',
    async (qs) => {
      const rep = await makeUser('sales');
      expect((await listTasks(rep, `?${qs}`)).status).toBe(400);
    }
  );

  it('a sales rep cannot request everyone\'s tasks (403); an admin can, filtered by person', async () => {
    const { rep } = await setup();
    const admin = await makeUser('admin');
    expect((await listTasks(rep, '?scope=all')).status).toBe(403);
    expect(titles(await listTasks(admin, '?scope=all')).length).toBe(3);
    expect(titles(await listTasks(admin, `?scope=all&assignee=${rep.id}`)).length).toBe(3);
    expect((await listTasks(admin, '?scope=all&assignee=64b7f0f0f0f0f0f0f0f0f0f0')).body.data).toHaveLength(0);
    expect((await listTasks(admin)).body.data).toHaveLength(0); // default is MY tasks
  });

  it('you never see tasks of other people', async () => {
    const { rep } = await setup();
    const other = await makeUser('sales');
    expect((await listTasks(other)).body.data).toHaveLength(0);
    void rep;
  });

  it('a task disappears from the list when its lead is trashed, and returns on restore', async () => {
    const { rep, id } = await setup();
    await delLead(rep, id);
    expect((await listTasks(rep)).body.data).toHaveLength(0);
    await request(app).post(`/api/leads/${id}/restore`).set(auth(rep));
    expect((await listTasks(rep)).body.data).toHaveLength(3);
  });

  it('a task leaves my list when I lose access to its lead (lead reassigned away)', async () => {
    const admin = await makeUser('admin');
    const repA = await makeUser('sales');
    const repB = await makeUser('sales');
    const lead = await postLead(admin, { assignedTo: repA.id });
    const id = lead.body.data._id;
    await addTask(repA, id, { title: 'A\'s task' });
    expect((await listTasks(repA)).body.data).toHaveLength(1);

    await putLead(admin, id, { assignedTo: repB.id });
    expect((await listTasks(repA)).body.data).toHaveLength(0); // repA can no longer see the lead
  });

  it('summary counts overdue, due today and open, honouring visibility and the client day end', async () => {
    const { rep, id } = await setup();
    const q = `?dayEnd=${encodeURIComponent(iso(5))}`;
    let res = await request(app).get(`/api/tasks/summary${q}`).set(auth(rep));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ open: 3, overdue: 1, dueToday: 1, upcoming: 1 });

    await delLead(rep, id);
    res = await request(app).get(`/api/tasks/summary${q}`).set(auth(rep));
    expect(res.body.data).toEqual({ open: 0, overdue: 0, dueToday: 0, upcoming: 0 });
  });

  it('requires authentication', async () => {
    expect((await request(app).get('/api/tasks')).status).toBe(401);
    expect((await request(app).get('/api/tasks/summary')).status).toBe(401);
  });
});
