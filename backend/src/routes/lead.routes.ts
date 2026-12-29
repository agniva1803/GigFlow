import { Router } from 'express';
import {
  getLeads,
  getLead,
  createLead,
  updateLead,
  deleteLead,
  restoreLead,
  listTrash,
  exportLeadsCSV,
  getStats,
  getLeadActivity,
  bulkImportLeads,
} from '../controllers/lead.controller';
import { authenticate } from '../middleware/auth';
import { createLeadValidator, updateLeadValidator } from '../validators/lead.validator';
import { validate } from '../middleware/validate';
import { validateQuery } from '../middleware/validateQuery';
import { validateStageQuery } from '../middleware/validateStageQuery';
import { validateObjectIdParam } from '../middleware/validateObjectId';
import { leadListQuerySchema } from '../schemas/leadQuery';
import { listLeadTasks, createTask } from '../controllers/task.controller';
import { leadScore } from '../controllers/score.controller';
import { RateLimiters } from '../middleware/rateLimiter';

export const createLeadRouter = ({ bulkImportLimiter }: Pick<RateLimiters, 'bulkImportLimiter'>): Router => {
  const router = Router();

  router.use(authenticate);
  // Every :id route rejects malformed ids with a 400 before touching the DB.
  router.param('id', validateObjectIdParam);

  const listQuery = [validateQuery(leadListQuerySchema), validateStageQuery];

  // Static paths are registered before '/:id' so they are not captured by it.
  router.get('/stats', getStats);
  router.get('/export/csv', listQuery, exportLeadsCSV);
  router.get('/trash', listQuery, listTrash);
  router.post('/bulk-import', bulkImportLimiter, bulkImportLeads);

  router.get('/', listQuery, getLeads);
  router.get('/:id', getLead);
  router.get('/:id/activity', getLeadActivity);
  router.get('/:id/score', leadScore);
  router.get('/:id/tasks', listLeadTasks);
  router.post('/:id/tasks', createTask);
  router.post('/', createLeadValidator, validate, createLead);
  router.put('/:id', updateLeadValidator, validate, updateLead);
  // Permission is decided by the policy (admin or creator), not a role gate.
  router.delete('/:id', deleteLead);
  router.post('/:id/restore', restoreLead);

  return router;
};
