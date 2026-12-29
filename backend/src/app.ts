import express, { Express } from 'express';
import cors from 'cors';
import morgan from 'morgan';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { createAuthRouter } from './routes/auth.routes';
import { createLeadRouter } from './routes/lead.routes';
import { createStageRouter } from './routes/stage.routes';
import { createUserRouter } from './routes/user.routes';
import { createSampleDataRouter } from './routes/sampleData.routes';
import { createTaskRouter } from './routes/task.routes';
import { createAnalyticsRouter } from './routes/analytics.routes';
import { createAiRouter } from './routes/ai.routes';
import { AnthropicLlm, LlmClient } from './services/ai/llm';
import { builtinAssistant } from './services/ai/builtin';
import { notFound, errorHandler } from './middleware/errorHandler';
import { createRateLimiters } from './middleware/rateLimiter';
import { swaggerSpec } from './config/swagger';
import { AppConfig, getConfig } from './config/env';

/**
 * App factory. Takes validated config instead of reading process.env, and has
 * no import-time side effects — so a bad config produces a readable error in
 * server.ts, and tests can build isolated apps.
 */
export interface AppDeps {
  /** Inject a fake model in tests. Default: the real Anthropic client when ANTHROPIC_API_KEY is set, else the built-in assistant (unless AI_BUILTIN=false). */
  llm?: LlmClient | null;
}

export const createApp = (cfg: AppConfig = getConfig(), deps: AppDeps = {}): Express => {
  const app = express();
  const limiters = createRateLimiters(cfg.rateLimit);

  app.set('trust proxy', cfg.trustProxy);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      // Exact-match allow-list. Requests with no Origin (curl, server-to-server,
      // health checks) pass; a browser from any other origin gets no CORS headers.
      origin: (origin, callback) => callback(null, !origin || cfg.corsOrigins.includes(origin)),
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      // Lets a browser on an allow-listed origin send the HttpOnly session cookie. The origin is still an exact match, never '*'.
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  if (cfg.nodeEnv !== 'test') {
    app.use(morgan(cfg.isProduction ? 'combined' : 'dev'));
  }

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Interactive API documentation — see backend/src/config/swagger.ts
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.get('/api-docs.json', (_req, res) => res.json(swaggerSpec));

  app.use('/api', limiters.apiLimiter);
  app.use('/api/auth', createAuthRouter(limiters));
  app.use('/api/leads', createLeadRouter(limiters));
  app.use('/api/stages', createStageRouter());
  app.use('/api/users', createUserRouter());
  app.use('/api/sample-data', createSampleDataRouter(cfg.sampleDataEnabled, limiters));
  app.use('/api/tasks', createTaskRouter());
  app.use('/api/analytics', createAnalyticsRouter());
  const llm =
    deps.llm !== undefined
      ? deps.llm
      : cfg.ai.provider === 'anthropic' && cfg.ai.apiKey
        ? new AnthropicLlm(cfg.ai.apiKey)
        : cfg.ai.provider === 'builtin'
          ? builtinAssistant
          : null;
  app.use('/api/ai', createAiRouter(cfg, llm, limiters));

  app.use(notFound);
  app.use(errorHandler);

  return app;
};
