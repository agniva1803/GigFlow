import { Router } from 'express';
import { register, login, logout, getMe } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { registerValidator, loginValidator } from '../validators/auth.validator';
import { validate } from '../middleware/validate';
import { RateLimiters } from '../middleware/rateLimiter';

export const createAuthRouter = ({ authLimiter }: Pick<RateLimiters, 'authLimiter'>): Router => {
  const router = Router();

  router.post('/register', authLimiter, registerValidator, validate, register);
  router.post('/login', authLimiter, loginValidator, validate, login);
  router.post('/logout', logout);
  router.get('/me', authenticate, getMe);

  return router;
};
