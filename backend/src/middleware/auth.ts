import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthRequest, UserRole } from '../types';
import { sendError } from '../utils/response';
import { verifyToken } from '../utils/jwt';
import User from '../models/User';

/**
 * Verifies the bearer token AND re-checks the account against the database.
 *
 * The token's embedded role is deliberately ignored: if an admin is demoted
 * or a user is deleted, their still-unexpired token must not keep working.
 * One indexed `_id` lookup per request is the price of revocation that takes
 * effect immediately.
 */
export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      sendError(res, 'Access token is required', 401);
      return;
    }

    const decoded = verifyToken(authHeader.slice('Bearer '.length).trim());

    const user = await User.findById(decoded.id).select('role');
    if (!user) {
      sendError(res, 'Account no longer exists', 401);
      return;
    }

    req.user = { id: user._id.toString(), role: user.role };
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      sendError(res, 'Token has expired', 401);
    } else if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.NotBeforeError) {
      sendError(res, 'Invalid token', 401);
    } else {
      next(error);
    }
  }
};

export const authorize = (...roles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    if (!roles.includes(req.user.role)) {
      sendError(res, 'You do not have permission to perform this action', 403);
      return;
    }

    next();
  };
};
