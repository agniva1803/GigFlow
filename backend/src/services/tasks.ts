import { Types, trusted } from 'mongoose';
import Task from '../models/Task';
import Lead from '../models/Lead';
import User from '../models/User';
import { AppError } from '../utils/errors';
import { Actor, leadAccess, visibilityFilter } from '../policies/leadAccess';
import { taskAccess } from '../policies/taskAccess';
import { logActivity } from '../utils/activityLogger';

/**
 * Follow-up creation and its validation, shared by the REST controller and by
 * the AI copilot's approved actions, so both paths enforce exactly the same
 * rules (permissions, trash check, due-date sanity, audit entry).
 */
export const MAX_FUTURE_MS = 5 * 365 * 24 * 3600 * 1000;

export const parseTitle = (v: unknown): string => {
  if (typeof v !== 'string' || v.trim().length === 0 || v.trim().length > 200) {
    throw new AppError(400, 'title must be a non-empty string up to 200 characters');
  }
  return v.trim();
};
export const parseNotes = (v: unknown): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > 500) throw new AppError(400, 'notes must be a string up to 500 characters');
  return v.trim();
};
export const parseDue = (v: unknown): Date => {
  const d = typeof v === 'string' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) throw new AppError(400, 'dueAt must be an ISO date-time');
  if (d.getTime() > Date.now() + MAX_FUTURE_MS) throw new AppError(400, 'dueAt is too far in the future');
  if (d.getTime() < Date.UTC(2000, 0, 1)) throw new AppError(400, 'dueAt is not a plausible date');
  return d;
};
export const fmt = (d: Date) => d.toISOString().slice(0, 10);

export const POPULATE = [
  { path: 'lead', select: 'name status deletedAt' },
  { path: 'assignedTo', select: 'name email' },
  { path: 'createdBy', select: 'name' },
];

export const loadLead = async (id: string) => {
  const lead = await Lead.findById(id);
  if (!lead) throw new AppError(404, 'Lead not found');
  return lead;
};

/** Lead must exist and be visible to the actor. Anything the actor cannot see is a 404, same as a missing lead. */
export const loadVisibleLead = async (id: string, actor: Actor) => {
  const lead = await loadLead(id);
  if (!leadAccess.canView(actor, lead)) throw new AppError(404, 'Lead not found');
  return lead;
};

export const resolveTaskAssignee = async (actor: Actor, lead: Awaited<ReturnType<typeof loadLead>>, requested: unknown): Promise<string> => {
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


export interface FollowUpInput {
  title?: unknown;
  dueAt?: unknown;
  notes?: unknown;
  assignedTo?: unknown;
}

/** Validates and creates a follow-up as `actor`. Throws AppError (404/403/409/400). */
export const createFollowUp = async (actor: Actor, leadId: string, body: FollowUpInput, opts: { viaAi?: boolean; sourceAction?: string } = {}) => {
  const lead = await loadVisibleLead(leadId, actor);
  if (!taskAccess.canCreate(actor, lead)) throw new AppError(lead.deletedAt ? 409 : 403, lead.deletedAt ? 'Lead is in the trash' : 'Access denied');

  const title = parseTitle(body.title);
  const dueAt = parseDue(body.dueAt);
  const notes = parseNotes(body.notes);
  const assignedTo = await resolveTaskAssignee(actor, lead, body.assignedTo);

  let task;
  try {
    task = await Task.create({ lead: lead._id, title, notes, dueAt, assignedTo, createdBy: actor.id, ...(opts.sourceAction ? { sourceAction: opts.sourceAction } : {}) });
  } catch (err) {
    // Unique index on sourceAction: this proposal already produced a task.
    if ((err as { code?: number }).code === 11000 && opts.sourceAction) throw new AppError(409, 'This proposal was already approved.');
    throw err;
  }
  await logActivity({
    leadId: lead._id,
    actorId: actor.id,
    action: 'task_added',
    message: `Follow-up added: "${title}" (due ${fmt(dueAt)})${opts.viaAi ? ' — proposed by AI Copilot, approved by the user' : ''}`,
  });
  await task.populate(POPULATE);
  return { task, lead };
};

/**
 * Tasks across leads, scoped to what the caller may see. A task is only
 * returned if its lead is currently visible to the caller.
 */
export const MAX_SCAN = 500;

export const visibleTasks = async (
  actor: Actor,
  filter: Record<string, unknown>,
  limit: number,
  /** Default: soonest due first. The "done" list passes completedAt: -1 so the newest completions are kept, not the oldest. */
  sort: Record<string, 1 | -1> = { dueAt: 1 }
) => {
  const candidates = await Task.find(filter).sort(sort).limit(MAX_SCAN).lean();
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

