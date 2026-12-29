import { NextFunction, Request, Response, Router } from 'express';
import { authenticate } from '../middleware/auth';
import { loadSample, removeSample, sampleStatus } from '../controllers/sampleData.controller';
import { sendError } from '../utils/response';
import { RateLimiters } from '../middleware/rateLimiter';

export const createSampleDataRouter = (enabled: boolean, { bulkImportLimiter }: Pick<RateLimiters, 'bulkImportLimiter'>): Router => {
  const router = Router();
  router.use(authenticate);

  // Status always answers, so the app can tell whether to show the sample-data controls.
  router.get('/', sampleStatus(enabled));

  const requireEnabled = (_req: Request, res: Response, next: NextFunction): void => {
    if (!enabled) {
      sendError(res, 'Sample data is not enabled on this server', 404);
      return;
    }
    next();
  };
  router.post('/', requireEnabled, bulkImportLimiter, loadSample);
  router.delete('/', requireEnabled, removeSample);
  return router;
};
