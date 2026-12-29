import { Request, Response, NextFunction } from 'express';
import { ZodType } from 'zod';
import { AppError } from '../utils/errors';

/**
 * Validates `req.query` with a zod schema. The parsed (typed, coerced,
 * defaulted) value is placed on `res.locals.query` — controllers read from
 * there and never touch the raw, attacker-shaped `req.query`.
 */
export const validateQuery =
  <T>(schema: ZodType<T>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(
        new AppError(
          400,
          'Invalid query parameters',
          parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
        )
      );
      return;
    }
    res.locals.query = parsed.data;
    next();
  };
