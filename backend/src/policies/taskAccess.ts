import { Actor, idOf, leadAccess } from './leadAccess';
import { ILead, UserRole } from '../types';
import { ITask } from '../models/Task';

type LeadLike = Pick<ILead, 'createdBy' | 'deletedAt'> & { assignedTo?: unknown };

/**
 * Task permissions are derived from lead permissions, so a follow-up can never
 * grant access to a lead the person could not otherwise see.
 *
 *  - create on a lead: anyone who may edit that (live) lead.
 *  - change / complete / delete: admin, or a person who may edit the lead AND
 *    created the task or is its assignee.
 *  - assignee: admin may choose anyone who can view the lead; sales: themselves.
 */
export const taskAccess = {
  canCreate(actor: Actor, lead: LeadLike): boolean {
    return !lead.deletedAt && leadAccess.canEdit(actor, lead as never);
  },
  canManage(actor: Actor, task: Pick<ITask, 'createdBy' | 'assignedTo'>, lead: LeadLike): boolean {
    if (lead.deletedAt) return false;
    if (actor.role === 'admin') return true;
    return (
      leadAccess.canEdit(actor, lead as never) &&
      (idOf(task.createdBy) === actor.id || idOf(task.assignedTo) === actor.id)
    );
  },
  /** May `actor` hand a task on `lead` to `target` (whose role is `targetRole`)? */
  canAssignTo(actor: Actor, target: { id: string; role: UserRole }, lead: LeadLike): boolean {
    if (actor.role === 'admin') return leadAccess.canView(target, lead as never);
    return target.id === actor.id;
  },
};
