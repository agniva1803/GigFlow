import { Types, QueryFilter, trusted } from 'mongoose';
import { ILead, UserRole } from '../types';

/**
 * The single place that decides who may do what to a lead.
 *
 * Controllers (and, in later milestones, the AI copilot's tools) call these
 * functions instead of re-implementing `if (role === 'sales' && ...)` checks.
 * One module = one thing to test, review and keep consistent.
 *
 * Rules:
 *  - admin: everything.
 *  - sales: may VIEW/EDIT leads they created or that are assigned to them.
 *    May DELETE/RESTORE only leads they created (an assignee is working the
 *    lead, not owning it). May assign a lead only to themselves, or release
 *    a lead that is unassigned/theirs — never push work onto a colleague.
 *  - A soft-deleted lead is invisible to everyone except via the trash views.
 */
export interface Actor {
  id: string;
  role: UserRole;
}

type LeadLike = Pick<ILead, 'createdBy' | 'deletedAt'> & { assignedTo?: Types.ObjectId | { _id: Types.ObjectId } | null };

export const idOf = (ref: unknown): string | undefined => {
  if (ref == null) return undefined;
  if (typeof ref === 'string') return ref;
  if (typeof ref === 'object' && '_id' in (ref as object)) return String((ref as { _id: unknown })._id);
  return String(ref);
};

const isOwner = (actor: Actor, lead: LeadLike): boolean => idOf(lead.createdBy) === actor.id;
const isAssignee = (actor: Actor, lead: LeadLike): boolean => idOf(lead.assignedTo) === actor.id;
const isDeleted = (lead: LeadLike): boolean => lead.deletedAt != null;

export const leadAccess = {
  canView(actor: Actor, lead: LeadLike): boolean {
    if (actor.role === 'admin') return true;
    if (isDeleted(lead)) return isOwner(actor, lead);
    return isOwner(actor, lead) || isAssignee(actor, lead);
  },
  canEdit(actor: Actor, lead: LeadLike): boolean {
    if (actor.role === 'admin') return true;
    return isOwner(actor, lead) || isAssignee(actor, lead);
  },
  canDelete(actor: Actor, lead: LeadLike): boolean {
    return actor.role === 'admin' || isOwner(actor, lead);
  },
  canRestore(actor: Actor, lead: LeadLike): boolean {
    return actor.role === 'admin' || isOwner(actor, lead);
  },
  /** May `actor` set this lead's assignee to `target` (undefined/null = unassign)? */
  canAssign(actor: Actor, lead: Pick<LeadLike, 'assignedTo'> | null, target: string | null | undefined): boolean {
    if (actor.role === 'admin') return true;
    if (target == null) {
      // releasing: only if it is unassigned or assigned to the actor
      return !lead || lead.assignedTo == null || idOf(lead.assignedTo) === actor.id;
    }
    return target === actor.id;
  },
};

/**
 * Mongo filter for "leads this actor may see". `deleted` selects live
 * leads ('exclude'), or the trash ('only').
 *
 * (`trusted()` marks our own operator so the global `sanitizeFilter` setting
 * — which neutralises operators coming from user input — leaves it alone.)
 *
 * Real ObjectIds are built on purpose: Mongoose casts strings in find() but
 * NOT inside aggregate() $match, which is exactly how the dashboard stats bug
 * happened. Using this one function for both paths removes that class of bug.
 */
export const visibilityFilter = (actor: Actor, deleted: 'exclude' | 'only' = 'exclude'): QueryFilter<ILead> => {
  const uid = new Types.ObjectId(actor.id);
  const deletedClause: QueryFilter<ILead> = deleted === 'only' ? { deletedAt: trusted({ $ne: null }) } : { deletedAt: null };

  if (actor.role === 'admin') return deletedClause;
  if (deleted === 'only') return { ...deletedClause, createdBy: uid };
  return { ...deletedClause, $or: [{ createdBy: uid }, { assignedTo: uid }] };
};
