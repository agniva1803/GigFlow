import { Response } from 'express';
import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { buildOverview, buildTeam } from '../services/analytics';

export const overview = asyncHandler<AuthRequest>(async (req, res: Response) => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  sendSuccess(res, await buildOverview(req.user));
});

export const team = asyncHandler<AuthRequest>(async (req, res: Response) => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  sendSuccess(res, await buildTeam(req.user));
});
