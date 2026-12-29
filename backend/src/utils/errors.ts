import { Request, Response, NextFunction, RequestHandler } from 'express';

/** An error whose message is safe to show to API clients. */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown[]
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/**
 * Wraps an async route handler so a rejected promise reaches the central
 * error handler instead of becoming an unhandled rejection (Express 4 does
 * not catch async errors on its own).
 */
export const asyncHandler =
  <Req extends Request = Request>(
    fn: (req: Req, res: Response, next: NextFunction) => Promise<unknown>
  ): RequestHandler =>
  (req, res, next) => {
    fn(req as Req, res, next).catch(next);
  };
