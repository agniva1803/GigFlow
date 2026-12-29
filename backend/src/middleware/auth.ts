import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthRequest, UserRole } from '../types';
import { sendError } from '../utils/response';
import { verifyToken } from '../utils/jwt';
import User from '../models/User';
import { getConfig } from '../config/env';
import { isSafeMethod, sessionTokenFrom } from '../utils/session';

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
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : undefined;
    // An explicit Authorization header wins; otherwise the HttpOnly session cookie is used.
    const cookieToken = bearer ? undefined : sessionTokenFrom(req);
    const token = bearer ?? cookieToken;

    if (!token) {
      sendError(res, 'Access token is required', 401);
      return;
    }

    // A cookie is attached by the browser on its own, so a cookie-authenticated request that changes data must
    // prove it comes from our own site: its Origin has to be on the allow-list (CSRF defence, on top of SameSite).
    // Bearer requests carry something a foreign page cannot add, so they are exempt.
    if (cookieToken && !isSafeMethod(req.method)) {
      const origin = req.headers.origin;
      if (!origin || !getConfig().corsOrigins.includes(origin)) {
        sendError(res, 'Request blocked: it did not come from this application', 403);
        return;
      }
    }

    const decoded = verifyToken(token);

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
