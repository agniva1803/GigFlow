import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { validateObjectIdParam } from '../middleware/validateObjectId';
import { validateQuery } from '../middleware/validateQuery';
import { taskListQuerySchema, taskSummaryQuerySchema } from '../schemas/taskQuery';
import { listTasks, taskSummary, updateTask, completeTask, reopenTask, deleteTask } from '../controllers/task.controller';

export const createTaskRouter = (): Router => {
  const router = Router();
  router.use(authenticate);
  router.param('id', validateObjectIdParam);

  router.get('/summary', validateQuery(taskSummaryQuerySchema), taskSummary);
  router.get('/', validateQuery(taskListQuerySchema), listTasks);
  router.put('/:id', updateTask);
  router.post('/:id/complete', completeTask);
  router.post('/:id/reopen', reopenTask);
  router.delete('/:id', deleteTask);

  return router;
};
