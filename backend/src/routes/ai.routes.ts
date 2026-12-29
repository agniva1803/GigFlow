import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { validateObjectIdParam } from '../middleware/validateObjectId';
import { RateLimiters } from '../middleware/rateLimiter';
import { AppConfig } from '../config/env';
import { LlmClient } from '../services/ai/llm';
import { createAiController } from '../controllers/ai.controller';

export const createAiRouter = (cfg: AppConfig, llm: LlmClient | null, limiters: RateLimiters): Router => {
  const c = createAiController(cfg, llm);
  const router = Router();
  router.use(authenticate);
  router.param('id', validateObjectIdParam);

  router.get('/status', c.status);
  router.post('/chat', limiters.aiLimiter, c.chat);
  router.get('/actions/pending', c.pending);
  router.post('/actions/:id/approve', c.approve);
  router.post('/actions/:id/reject', c.reject);
  return router;
};
