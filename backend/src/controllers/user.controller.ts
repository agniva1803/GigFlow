import { Types } from 'mongoose';
import User from '../models/User';
import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';

/** Upper bound so one request can never return an unbounded user list. */
const MAX_ASSIGNEES = 200;

/**
 * GET /api/users: the people the signed-in user may assign work to.
 *
 * "Eligible" is the same rule POST/PUT /leads enforces (leadAccess.canAssign):
 * an admin may assign to anyone, a sales user only to themselves. Returning
 * exactly that set means the picker never offers a choice the server would
 * then refuse, and a sales user cannot use this endpoint to enumerate
 * colleagues. The role is re-read from the database on every request by
 * `authenticate`, so a demoted admin loses the list immediately.
 *
 * Only id, name, email and role are returned; the password hash is
 * `select: false` on the model and is also excluded here explicitly.
 */
export const listAssignableUsers = asyncHandler<AuthRequest>(async (req, res) => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  const { id, role } = req.user;

  const filter = role === 'admin' ? {} : { _id: new Types.ObjectId(id) };
  const users = await User.find(filter)
    .select('name email role')
    .sort({ name: 1, _id: 1 })
    .limit(MAX_ASSIGNEES)
    .lean();

  sendSuccess(
    res,
    users.map((u) => ({ _id: String(u._id), name: u.name, email: u.email, role: u.role })),
    'Assignable users fetched successfully'
  );
});
