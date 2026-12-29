import { Types, trusted } from 'mongoose';
import PendingAction from '../../models/PendingAction';
import { Actor } from '../../policies/leadAccess';
import { AppError } from '../../utils/errors';
import { createFollowUp } from '../tasks';

const asId = (id: string): Types.ObjectId => {
  if (!Types.ObjectId.isValid(id)) throw new AppError(404, 'Action not found');
  return new Types.ObjectId(id);
};

export const listPending = async (actor: Actor, now = new Date()) =>
  PendingAction.find({ user: actor.id, status: 'pending', expiresAt: trusted({ $gt: now }) })
    .sort({ createdAt: -1 })
    .limit(20)
    .select('summary tool expiresAt createdAt')
    .lean();

/**
 * Approve = run the stored, validated input through the same service the REST
 * API uses, as the approving user. Only the person who was chatting can
 * approve (the lookup is scoped to their id, so anyone else gets 404), the
 * claim is atomic (a double click cannot run it twice), and permissions are
 * re-checked at approval time, so a lead trashed in between fails safely.
 */
export const approveAction = async (actor: Actor, id: string, now = new Date()) => {
  const oid = asId(id);
  const claimed = await PendingAction.findOneAndUpdate(
    { _id: oid, user: actor.id, status: 'pending', expiresAt: trusted({ $gt: now }) },
    { $set: { status: 'approved', decidedAt: now } },
    { returnDocument: 'after' }
  );
  if (!claimed) {
    const existing = await PendingAction.findOne({ _id: oid, user: actor.id }).select('status expiresAt');
    if (!existing) throw new AppError(404, 'Action not found');
    if (existing.status === 'pending') throw new AppError(410, 'This proposal expired. Ask the Copilot again.');
    throw new AppError(409, `This proposal was already ${existing.status}.`);
  }

  try {
    if (claimed.tool !== 'create_followup_task') throw new AppError(400, 'Unsupported action');
    const input = claimed.input as { leadId: string; title: string; dueAt: string; notes?: string };
    const { task } = await createFollowUp(actor, input.leadId, { title: input.title, dueAt: input.dueAt, notes: input.notes }, { viaAi: true, sourceAction: String(claimed._id) });
    claimed.resultId = task._id;
    await claimed.save();
    return { id: String(claimed._id), status: 'approved' as const, resultId: String(task._id) };
  } catch (err) {
    // Lost a race to a concurrent approval of the same proposal: the winner owns the record, leave it alone.
    if (err instanceof AppError && err.statusCode === 409 && /already approved/.test(err.message)) throw err;
    claimed.status = 'failed';
    claimed.error = (err instanceof AppError ? err.message : 'Unexpected error').slice(0, 300);
    await claimed.save();
    throw err instanceof AppError ? err : new AppError(500, 'Could not complete the action');
  }
};

export const rejectAction = async (actor: Actor, id: string, now = new Date()) => {
  const oid = asId(id);
  const updated = await PendingAction.findOneAndUpdate(
    { _id: oid, user: actor.id, status: 'pending' },
    { $set: { status: 'rejected', decidedAt: now } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    const existing = await PendingAction.findOne({ _id: oid, user: actor.id }).select('status');
    if (!existing) throw new AppError(404, 'Action not found');
    throw new AppError(409, `This proposal was already ${existing.status}.`);
  }
  return { id: String(updated._id), status: 'rejected' as const };
};
