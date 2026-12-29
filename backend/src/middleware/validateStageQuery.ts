import { Request, Response, NextFunction } from 'express';
import { assertStage } from '../services/stages';

/** After validateQuery: reject a `status` filter that is not a configured stage. */
export const validateStageQuery = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const status = (res.locals.query as { status?: string } | undefined)?.status;
    if (status) await assertStage(status);
    next();
  } catch (err) {
    next(err);
  }
};
