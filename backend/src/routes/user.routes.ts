import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { listAssignableUsers } from '../controllers/user.controller';

export const createUserRouter = (): Router => {
  const router = Router();
  router.use(authenticate);
  router.get('/', listAssignableUsers);
  return router;
};
