import { Types, trusted } from 'mongoose';
import User from '../models/User';
import Lead from '../models/Lead';
import Activity from '../models/Activity';
import Task from '../models/Task';
import { listStages } from '../services/stages';
import { buildDemoDataset, DEMO_EMAIL_DOMAIN, DemoDataset, DemoLeadSpec } from './demoData';

export interface DemoSeedResult {
  removed: { users: number; leads: number; tasks: number; activities: number };
  created: { users: number; leads: number; tasks: number; activities: number; trashed: number };
  logins: { name: string; email: string; role: string }[];
}

const demoUserFilter = { email: new RegExp(`@${DEMO_EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i') };

/**
 * Removes ONLY what an earlier demo run created: the demo accounts (identified by their reserved e-mail domain)
 * and the leads, tasks and activity those accounts created. Anything else in the database is left alone.
 */
export const removeDemoData = async (): Promise<DemoSeedResult['removed']> => {
  const demoUsers = await User.find(demoUserFilter).select('_id').lean();
  const ids = demoUsers.map((u) => u._id);
  if (ids.length === 0) return { users: 0, leads: 0, tasks: 0, activities: 0 };

  const leadIds = (await Lead.find({ createdBy: trusted({ $in: ids }) }).select('_id').lean()).map((l) => l._id);
  const [activities, tasks, leads] = await Promise.all([
    Activity.deleteMany({ lead: trusted({ $in: leadIds }) }),
    Task.deleteMany({ lead: trusted({ $in: leadIds }) }),
    Lead.deleteMany({ _id: trusted({ $in: leadIds }) }),
  ]);
  // A real lead that a demo user was assigned to must not keep pointing at a deleted account.
  await Lead.updateMany({ assignedTo: trusted({ $in: ids }) }, { $set: { assignedTo: null } });
  const users = await User.deleteMany({ _id: trusted({ $in: ids }) });
  return { users: users.deletedCount, leads: leads.deletedCount, tasks: tasks.deletedCount, activities: activities.deletedCount };
};

/**
 * Writes a dataset's leads, tasks and activity. `userId` maps each dataset user key to a real account: the demo seed
 * maps four keys to four accounts, the in-app sample data maps every key to the one signed-in user.
 * `emailDomain` replaces the example.net lead addresses, so sample leads can be recognised (and removed) later.
 */
export const insertDemoRows = async (
  data: DemoDataset,
  userId: Map<string, Types.ObjectId>,
  stageKey: Record<DemoLeadSpec['stage'], string>,
  now: Date,
  emailDomain?: string
): Promise<{ leads: number; tasks: number; activities: number; trashed: number }> => {
  const leadId = new Map<string, Types.ObjectId>();
  const leadRows = data.leads.map((l) => {
    const _id = new Types.ObjectId();
    leadId.set(l.key, _id);
    return {
      _id,
      name: l.name,
      email: emailDomain ? l.email.replace(/@example\.net$/, `@${emailDomain}`) : l.email,
      status: stageKey[l.stage],
      source: l.source,
      notes: l.notes,
      createdBy: userId.get(l.createdBy),
      assignedTo: l.assignedTo ? userId.get(l.assignedTo) : undefined,
      stageEnteredAt: l.stageEnteredAt,
      createdAt: l.createdAt,
      updatedAt: l.stageEnteredAt,
      ...(l.trashed ? { deletedAt: l.trashed.at, deletedBy: userId.get(l.trashed.by) } : {}),
    };
  });
  await Lead.insertMany(leadRows);

  const activityRows: Record<string, unknown>[] = [];
  const label = (s: DemoLeadSpec['stage']) => stageKey[s];
  for (const l of data.leads) {
    const lead = leadId.get(l.key);
    activityRows.push({ lead, actor: userId.get(l.createdBy), action: 'created', message: `Lead created from ${l.source}`, createdAt: l.createdAt });
    if (l.assignedTo) {
      activityRows.push({ lead, actor: userId.get('admin'), action: 'assigned', field: 'assignedTo', fromValue: '—', toValue: String(userId.get(l.assignedTo)), message: 'Lead reassigned', createdAt: new Date(l.createdAt.getTime() + 60_000) });
    }
    for (const h of l.history) {
      activityRows.push({ lead, actor: userId.get(l.assignedTo ?? l.createdBy), action: 'status_changed', field: 'status', fromValue: label(h.from as DemoLeadSpec['stage']), toValue: label(h.to), message: `Status changed from "${label(h.from as DemoLeadSpec['stage'])}" to "${label(h.to)}"`, createdAt: h.at });
    }
    if (l.trashed) activityRows.push({ lead, actor: userId.get(l.trashed.by), action: 'deleted', message: 'Lead moved to trash', createdAt: l.trashed.at });
  }

  const taskRows = data.tasks.map((t) => ({
    lead: leadId.get(t.lead),
    title: t.title,
    dueAt: t.dueAt,
    assignedTo: userId.get(t.assignedTo),
    createdBy: userId.get(t.createdBy),
    ...(t.completedAt ? { completedAt: t.completedAt, completedBy: userId.get(t.assignedTo) } : {}),
  }));
  for (const t of data.tasks) {
    const lead = data.leads.find((l) => l.key === t.lead)!;
    activityRows.push({ lead: leadId.get(t.lead), actor: userId.get(t.createdBy), action: 'task_added', message: `Follow-up added: ${t.title}`, createdAt: new Date(Math.min(now.getTime(), Math.max(lead.createdAt.getTime() + 120_000, t.dueAt.getTime() - 3 * 24 * 3600 * 1000))) });
    if (t.completedAt) activityRows.push({ lead: leadId.get(t.lead), actor: userId.get(t.assignedTo), action: 'task_completed', message: `Follow-up completed: ${t.title}`, createdAt: t.completedAt });
  }
  await Task.insertMany(taskRows);
  await Activity.insertMany(activityRows);

  return { leads: data.leads.length, tasks: data.tasks.length, activities: activityRows.length, trashed: data.leads.filter((l) => l.trashed).length };
};

/** Maps the demo's logical stages onto whatever pipeline is configured (default: New, Contacted, Qualified, Won, Lost). */
export const resolveDemoStages = async (): Promise<Record<DemoLeadSpec['stage'], string>> => {
  const stages = await listStages();
  const open = stages.filter((s) => s.kind === 'open');
  const won = stages.find((s) => s.kind === 'won');
  const lost = stages.find((s) => s.kind === 'lost');
  if (open.length === 0 || !won || !lost) {
    throw new Error('The pipeline needs at least one open stage, one "won" stage and one "lost" stage before demo data can be loaded.');
  }
  return {
    new: open[0].key,
    contacted: (open[1] ?? open[0]).key,
    qualified: (open[2] ?? open[open.length - 1]).key,
    won: won.key,
    lost: lost.key,
  };
};

/** Writes the demo dataset. Safe to run repeatedly: it first removes the previous demo run. */
export const applyDemoSeed = async (password: string, now: Date = new Date()): Promise<DemoSeedResult> => {
  const removed = await removeDemoData();

  const stageKey = await resolveDemoStages();

  const data = buildDemoDataset(now);

  // Plaintext on purpose: the User pre-save hook hashes it (hashing twice breaks login).
  const userId = new Map<string, Types.ObjectId>();
  for (const u of data.users) {
    const doc = await User.create({ name: u.name, email: u.email, password, role: u.role });
    userId.set(u.key, doc._id);
  }

  const counts = await insertDemoRows(data, userId, stageKey, now);

  return {
    removed,
    created: { users: data.users.length, ...counts },
    logins: data.users.map((u) => ({ name: u.name, email: u.email, role: u.role })),
  };
};
