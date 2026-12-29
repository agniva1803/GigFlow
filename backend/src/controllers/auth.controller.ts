import { Response } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import { AuthRequest } from '../types';
import { generateToken } from '../utils/jwt';
import { sendSuccess, sendError } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { getConfig } from '../config/env';
import { clearSessionCookie, setSessionCookie } from '../utils/session';

/**
 * A real bcrypt hash (cost 12) compared against when the email is unknown.
 * Without it, "unknown email" returns in ~5 ms and "wrong password" in
 * ~300 ms, which lets an attacker enumerate registered emails by timing.
 */
const TIMING_EQUALIZER_HASH = bcrypt.hashSync('gigflow-timing-equalizer', 12);

const publicUser = (user: { _id: unknown; name: string; email: string; role: string }) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
});

export const register = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const { name, email, password } = req.body as { name: string; email: string; password: string };

  const existingUser = await User.findOne({ email });
  if (existingUser) throw new AppError(409, 'User with this email already exists');

  // Public registration always creates a "sales" account. Admin accounts are
  // never self-selected — accepting a client-supplied role here would let
  // anyone register as admin. Admins are provisioned via the seed CLI or DB.
  const user = await User.create({ name, email, password, role: 'sales' });

  const token = generateToken(user._id.toString(), user.role);
  setSessionCookie(res, getConfig(), token);
  sendSuccess(
    res,
    { user: publicUser(user), token },
    'Registration successful',
    201
  );
});

export const login = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const { email, password } = req.body as { email: string; password: string };

  const user = await User.findOne({ email }).select('+password');
  if (!user) {
    await bcrypt.compare(password, TIMING_EQUALIZER_HASH);
    throw new AppError(401, 'Invalid email or password');
  }

  if (!(await user.comparePassword(password))) throw new AppError(401, 'Invalid email or password');

  const token = generateToken(user._id.toString(), user.role);
  setSessionCookie(res, getConfig(), token);
  sendSuccess(res, { user: publicUser(user), token }, 'Login successful');
});

/** Ends the browser session by clearing the cookie. Needs no sign-in: clearing a cookie you do not have is harmless. */
export const logout = (_req: AuthRequest, res: Response): void => {
  clearSessionCookie(res, getConfig());
  sendSuccess(res, {}, 'Signed out');
};

export const getMe = asyncHandler<AuthRequest>(async (req, res: Response) => {
  if (!req.user) {
    sendError(res, 'Authentication required', 401);
    return;
  }

  const user = await User.findById(req.user.id);
  if (!user) throw new AppError(404, 'User not found');

  sendSuccess(res, { ...publicUser(user), createdAt: user.createdAt });
});
