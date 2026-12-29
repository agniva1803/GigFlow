import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { validateObjectIdParam } from '../middleware/validateObjectId';
import { getStages, createStage, updateStage, reorderStages, deleteStage } from '../controllers/stage.controller';

export const createStageRouter = (): Router => {
  const router = Router();
  router.use(authenticate);
  router.param('id', validateObjectIdParam);

  router.get('/', getStages);
  // Pipeline configuration is an admin decision.
  router.put('/order', authorize('admin'), reorderStages);
  router.post('/', authorize('admin'), createStage);
  router.put('/:id', authorize('admin'), updateStage);
  router.delete('/:id', authorize('admin'), deleteStage);

  return router;
};
