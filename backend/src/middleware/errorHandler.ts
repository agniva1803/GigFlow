import { Request, Response, NextFunction } from 'express';
import { sendError } from '../utils/response';
import { AppError } from '../utils/errors';

export const notFound = (req: Request, res: Response): void => {
  // Do not echo the raw URL back: it is attacker-controlled text.
  sendError(res, `Route ${req.method} ${req.path} not found`, 404);
};

interface HttpishError extends Error {
  statusCode?: number;
  status?: number;
  type?: string;
  code?: number | string;
  errors?: Record<string, { message: string }>;
}

/**
 * Central error mapper. Known, client-caused errors get a precise 4xx;
 * everything else becomes a generic 500 whose details only go to the server
 * log — stack traces and driver messages never reach the client.
 */
export const errorHandler = (err: HttpishError, _req: Request, res: Response, _next: NextFunction): void => {
  if (err instanceof AppError) {
    sendError(res, err.message, err.statusCode, err.details);
    return;
  }

  // Malformed JSON / oversized body from express.json()
  if (err.type === 'entity.parse.failed') {
    sendError(res, 'Request body is not valid JSON', 400);
    return;
  }
  if (err.type === 'entity.too.large') {
    sendError(res, 'Request body is too large', 413);
    return;
  }

  // Bad ObjectId etc.
  if (err.name === 'CastError') {
    sendError(res, 'Invalid identifier or value', 400);
    return;
  }

  if (err.name === 'ValidationError' && err.errors) {
    sendError(
      res,
      'Validation failed',
      400,
      Object.values(err.errors).map((e) => ({ message: e.message }))
    );
    return;
  }

  if (err.code === 11000) {
    sendError(res, 'Resource already exists with this data', 409);
    return;
  }

  console.error('Unhandled error:', err);
  sendError(res, 'Internal server error', 500);
};
