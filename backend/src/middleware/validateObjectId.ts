import { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { AppError } from '../utils/errors';

/** Use with `router.param('id', validateObjectIdParam)` so every :id route rejects junk early. */
export const validateObjectIdParam = (_req: Request, _res: Response, next: NextFunction, value: string): void => {
  if (!Types.ObjectId.isValid(value) || String(new Types.ObjectId(value)) !== value.toLowerCase()) {
    next(new AppError(400, 'Invalid id'));
    return;
  }
  next();
};
