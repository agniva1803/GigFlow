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
import { visibleTasks, MAX_SCAN, createFollowUp, parseTitle, parseNotes, parseDue, fmt, POPULATE, loadLead, loadVisibleLead, resolveTaskAssignee } from '../services/tasks';
import { logActivity } from '../utils/activityLogger';
import { TaskListQuery } from '../schemas/taskQuery';

const actorOf = (req: AuthRequest): Actor => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  return req.user;
};

export const listLeadTasks = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const lead = await loadVisibleLead(req.params['id'] as string, actorOf(req));
  const tasks = await Task.find({ lead: lead._id }).sort({ completedAt: 1, dueAt: 1 }).populate(POPULATE).lean();
  sendSuccess(res, tasks);
});

export const createTask = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const { task } = await createFollowUp(actorOf(req), req.params['id'] as string, req.body as Record<string, unknown>);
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

  // The buckets never overlap, so each open task is in exactly one of them:
  //   overdue  = due before now
  //   today    = due from now until the end of the viewer's day
  //   upcoming = due after the end of the viewer's day
  // (A task due earlier today is overdue, not "today": it already needs attention.)
  const dayEnd = q.dayEnd ? new Date(q.dayEnd) : now;
  const boundary = dayEnd > now ? dayEnd : now;
  switch (q.state) {
    case 'open': filter['completedAt'] = null; break;
    case 'done': filter['completedAt'] = trusted({ $ne: null }); break;
    case 'overdue': filter['completedAt'] = null; filter['dueAt'] = trusted({ $lt: now }); break;
    case 'today':
      filter['completedAt'] = null;
      filter['dueAt'] = trusted({ $gte: now, $lte: boundary });
      break;
    case 'upcoming':
      filter['completedAt'] = null;
      filter['dueAt'] = trusted({ $gt: boundary });
      break;
    default: break;
  }

  const tasks = await visibleTasks(actor, filter, q.limit, q.state === 'done' ? { completedAt: -1 } : undefined);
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
  const boundary = end > now ? end : now;
  const overdue = open.filter((t) => t.dueAt < now).length;
  const dueToday = open.filter((t) => t.dueAt >= now && t.dueAt <= boundary).length;
  const upcoming = open.filter((t) => t.dueAt > boundary).length;
  // open = overdue + dueToday + upcoming, always.
  sendSuccess(res, { open: open.length, overdue, dueToday, upcoming });
});
