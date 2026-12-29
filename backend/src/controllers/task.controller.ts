import { Response } from 'express';
import { Types, trusted } from 'mongoose';
import Task, { ITask } from '../models/Task';
import Lead from '../models/Lead';
import User from '../models/User';
import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { Actor, leadAccess, visibilityFilter } from '../policies/leadAccess';
import { taskAccess } from '../policies/taskAccess';
import { logActivity } from '../utils/activityLogger';
import { TaskListQuery } from '../schemas/taskQuery';

const actorOf = (req: AuthRequest): Actor => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  return req.user;
};

const MAX_FUTURE_MS = 5 * 365 * 24 * 3600 * 1000;

const parseTitle = (v: unknown): string => {
  if (typeof v !== 'string' || v.trim().length === 0 || v.trim().length > 200) {
    throw new AppError(400, 'title must be a non-empty string up to 200 characters');
  }
  return v.trim();
};
const parseNotes = (v: unknown): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > 500) throw new AppError(400, 'notes must be a string up to 500 characters');
  return v.trim();
};
const parseDue = (v: unknown): Date => {
  const d = typeof v === 'string' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) throw new AppError(400, 'dueAt must be an ISO date-time');
  if (d.getTime() > Date.now() + MAX_FUTURE_MS) throw new AppError(400, 'dueAt is too far in the future');
  if (d.getTime() < Date.UTC(2000, 0, 1)) throw new AppError(400, 'dueAt is not a plausible date');
  return d;
};
const fmt = (d: Date) => d.toISOString().slice(0, 10);

const POPULATE = [
  { path: 'lead', select: 'name status deletedAt' },
  { path: 'assignedTo', select: 'name email' },
  { path: 'createdBy', select: 'name' },
];

const loadLead = async (id: string) => {
  const lead = await Lead.findById(id);
  if (!lead) throw new AppError(404, 'Lead not found');
  return lead;
};

/** Lead must exist and be visible to the actor; a trashed lead is a 404 to outsiders. */
const loadVisibleLead = async (id: string, actor: Actor) => {
  const lead = await loadLead(id);
  if (!leadAccess.canView(actor, lead)) {
    throw lead.deletedAt ? new AppError(404, 'Lead not found') : new AppError(403, 'Access denied');
  }
  return lead;
};

const resolveTaskAssignee = async (actor: Actor, lead: Awaited<ReturnType<typeof loadLead>>, requested: unknown): Promise<string> => {
  if (requested === undefined || requested === null || requested === '') return actor.id;
  if (typeof requested !== 'string' || !Types.ObjectId.isValid(requested)) throw new AppError(400, 'assignedTo must be a valid user id');
  if (requested === actor.id) return actor.id;
  if (actor.role !== 'admin') throw new AppError(403, 'You can only assign follow-ups to yourself');
  const target = await User.findById(requested).select('role');
  if (!target) throw new AppError(400, 'Assigned user does not exist');
  if (!taskAccess.canAssignTo(actor, { id: target._id.toString(), role: target.role }, lead)) {
    throw new AppError(400, 'That user cannot see this lead, so they cannot be given a follow-up on it');
  }
  return target._id.toString();
};

export const listLeadTasks = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const lead = await loadVisibleLead(req.params['id'] as string, actorOf(req));
  const tasks = await Task.find({ lead: lead._id }).sort({ completedAt: 1, dueAt: 1 }).populate(POPULATE).lean();
  sendSuccess(res, tasks);
});

export const createTask = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const actor = actorOf(req);
  const lead = await loadVisibleLead(req.params['id'] as string, actor);
  if (!taskAccess.canCreate(actor, lead)) throw new AppError(lead.deletedAt ? 409 : 403, lead.deletedAt ? 'Lead is in the trash' : 'Access denied');

  const body = req.body as Record<string, unknown>;
  const title = parseTitle(body['title']);
  const dueAt = parseDue(body['dueAt']);
  const notes = parseNotes(body['notes']);
  const assignedTo = await resolveTaskAssignee(actor, lead, body['assignedTo']);

  const task = await Task.create({ lead: lead._id, title, notes, dueAt, assignedTo, createdBy: actor.id });
  await logActivity({
    leadId: lead._id,
    actorId: actor.id,
    action: 'task_added',
    message: `Follow-up added: "${title}" (due ${fmt(dueAt)})`,
  });
  await task.populate(POPULATE);
  sendSuccess(res, task, 'Follow-up created', 201);
});

/** Loads a task plus its lead, enforcing that the actor may manage it. */
const loadManageable = async (id: string, actor: Actor): Promise<{ task: ITask; lead: Awaited<ReturnType<typeof loadLead>> }> => {
  const task = await Task.findById(id);
  if (!task) throw new AppError(404, 'Task not found');
  const lead = await Lead.findById(task.lead);
  // A task whose lead is gone or not visible to the actor (this includes a trashed
  // lead for anyone but its creator/admin) is "not found": existence is not revealed.
  if (!lead || !leadAccess.canView(actor, lead)) throw new AppError(404, 'Task not found');
  if (lead.deletedAt) throw new AppError(409, 'Lead is in the trash; restore it first');
  if (!taskAccess.canManage(actor, task, lead)) throw new AppError(403, 'Access denied');
  return { task, lead };
};

export const updateTask = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const actor = actorOf(req);
  const { task, lead } = await loadManageable(req.params['id'] as string, actor);
  const body = req.body as Record<string, unknown>;

  if (body['title'] !== undefined) task.title = parseTitle(body['title']);
  if (body['dueAt'] !== undefined) task.dueAt = parseDue(body['dueAt']);
  if (body['notes'] !== undefined) task.notes = parseNotes(body['notes']);
  if (body['assignedTo'] !== undefined) {
    task.assignedTo = new Types.ObjectId(await resolveTaskAssignee(actor, lead, body['assignedTo']));
  }
  await task.save();
  await task.populate(POPULATE);
  sendSuccess(res, task, 'Follow-up updated');
});

export const completeTask = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const actor = actorOf(req);
  const { task, lead } = await loadManageable(req.params['id'] as string, actor);
  if (task.completedAt) throw new AppError(409, 'Follow-up is already completed');

  task.completedAt = new Date();
  task.completedBy = new Types.ObjectId(actor.id);
  await task.save();
  await logActivity({ leadId: lead._id, actorId: actor.id, action: 'task_completed', message: `Follow-up completed: "${task.title}"` });
  await task.populate(POPULATE);
  sendSuccess(res, task, 'Follow-up completed');
});

export const reopenTask = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const { task } = await loadManageable(req.params['id'] as string, actorOf(req));
  if (!task.completedAt) throw new AppError(409, 'Follow-up is not completed');
  task.completedAt = null;
  task.completedBy = null;
  await task.save();
  await task.populate(POPULATE);
  sendSuccess(res, task, 'Follow-up reopened');
});

export const deleteTask = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const { task } = await loadManageable(req.params['id'] as string, actorOf(req));
  await task.deleteOne();
  sendSuccess(res, null, 'Follow-up deleted');
});

/**
 * Tasks across leads, scoped to what the caller may see. A task is only
 * returned if its lead is currently visible to the caller (so reassigning or
 * trashing a lead takes its follow-ups out of the previous person's list).
 */
const MAX_SCAN = 500;

const visibleTasks = async (actor: Actor, filter: Record<string, unknown>, limit: number) => {
  const candidates = await Task.find(filter).sort({ dueAt: 1 }).limit(MAX_SCAN).lean();
  const leadIds = [...new Set(candidates.map((t) => String(t.lead)))].map((id) => new Types.ObjectId(id));
  const visible = await Lead.find({ $and: [{ _id: trusted({ $in: leadIds }) }, visibilityFilter(actor)] })
    .select('name status')
    .lean();
  const byId = new Map(visible.map((l) => [String(l._id), l]));
  return candidates
    .filter((t) => byId.has(String(t.lead)))
    .slice(0, limit)
    .map((t) => ({ ...t, lead: byId.get(String(t.lead)) }));
};

export const listTasks = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const actor = actorOf(req);
  const q = res.locals.query as TaskListQuery;
  const now = new Date();

  const filter: Record<string, unknown> = {};
  if (q.scope === 'all') {
    if (actor.role !== 'admin') throw new AppError(403, 'Only admins can view everyone\'s follow-ups');
    if (q.assignee) filter['assignedTo'] = new Types.ObjectId(q.assignee);
  } else {
    filter['assignedTo'] = new Types.ObjectId(actor.id);
  }

  switch (q.state) {
    case 'open': filter['completedAt'] = null; break;
    case 'done': filter['completedAt'] = trusted({ $ne: null }); break;
    case 'overdue': filter['completedAt'] = null; filter['dueAt'] = trusted({ $lt: now }); break;
    case 'today':
      filter['completedAt'] = null;
      filter['dueAt'] = trusted({ $gte: new Date(q.dayStart as string), $lte: new Date(q.dayEnd as string) });
      break;
    default: break;
  }

  const tasks = await visibleTasks(actor, filter, q.limit);
  const people = await User.find({ _id: trusted({ $in: tasks.map((t) => t.assignedTo) }) }).select('name email').lean();
  const pById = new Map(people.map((u) => [String(u._id), u]));
  sendSuccess(res, tasks.map((t) => ({ ...t, assignedTo: pById.get(String(t.assignedTo)) ?? t.assignedTo })));
});

/** Counts for the sidebar badge / dashboard reminder card. */
export const taskSummary = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const actor = actorOf(req);
  const { dayEnd } = res.locals.query as { dayEnd?: string };
  const now = new Date();
  const end = dayEnd ? new Date(dayEnd) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));

  const open = await visibleTasks(actor, { assignedTo: new Types.ObjectId(actor.id), completedAt: null }, MAX_SCAN);
  const overdue = open.filter((t) => t.dueAt < now).length;
  const dueToday = open.filter((t) => t.dueAt >= now && t.dueAt <= end).length;
  sendSuccess(res, { open: open.length, overdue, dueToday });
});
