import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { overview, team } from '../controllers/analytics.controller';
import { priorities } from '../controllers/score.controller';

export const createAnalyticsRouter = (): Router => {
  const router = Router();
  router.use(authenticate);
  router.get('/overview', overview); // scoped to the caller's visible leads
  router.get('/priorities', priorities); // top open leads by deterministic score, visible leads only
  router.get('/team', authorize('admin'), team); // everyone's results: admin only
  return router;
};
