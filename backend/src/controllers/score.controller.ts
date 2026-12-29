import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { loadVisibleLead } from '../services/tasks';
import { scoreOne, topPriorities } from '../services/scoringData';

const prioritiesQuery = z.strictObject({ limit: z.coerce.number().int().min(1).max(20).default(5) });

export const leadScore = asyncHandler<AuthRequest>(async (req, res: Response) => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  const id = req.params['id'] as string;
  await loadVisibleLead(id, req.user); // 404 for anything the caller cannot see, like the other lead routes
  const scored = await scoreOne(req.user, id);
  if (!scored) throw new AppError(404, 'Lead not found'); // e.g. in the trash
  sendSuccess(res, scored);
});

export const priorities = asyncHandler<AuthRequest>(async (req, res: Response) => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  const parsed = prioritiesQuery.safeParse(req.query);
  if (!parsed.success) throw new AppError(400, 'Invalid query', parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  sendSuccess(res, await topPriorities(req.user, parsed.data.limit));
});
