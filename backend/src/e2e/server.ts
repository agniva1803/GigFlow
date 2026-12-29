/* eslint-disable no-console */
/**
 * API server for the browser (Playwright) tests. NOT for production, and it refuses to run there:
 *  - needs E2E_MONGODB_URI (a local throwaway database; the name must contain "e2e" or "test"),
 *    and never reads MONGODB_URI to decide where to point;
 *  - refuses Atlas / mongodb+srv and NODE_ENV=production;
 *  - DROPS that database at start, then creates one admin so team-only screens can be tested;
 *  - runs the real app with a rule-based stand-in for the model (see scriptedModel.ts).
 */
import mongoose from 'mongoose';
import { createApp } from '../app';
import connectDB from '../config/database';
import { getConfig } from '../config/env';
import User from '../models/User';
import { assertSafeEvalDatabase } from '../evals/guard';
import { scriptedModel } from './scriptedModel';

export const E2E_ADMIN = { name: 'E2E Admin', email: 'e2e.admin@example.com', password: 'AdminPass123' };

const main = async (): Promise<void> => {
  if (process.env.NODE_ENV === 'production') throw new Error('The E2E server refuses to run with NODE_ENV=production.');
  const uri = process.env.E2E_MONGODB_URI;
  assertSafeEvalDatabase(uri, undefined, { envName: 'E2E_MONGODB_URI', words: ['e2e', 'test'] });
  process.env.MONGODB_URI = uri; // the app reads this one; it now points at the guarded database

  const cfg = getConfig();
  await connectDB(cfg.mongoUri);
  await mongoose.connection.dropDatabase();
  await User.create({ ...E2E_ADMIN, role: 'admin' });

  const aiOff = process.env.E2E_AI === 'off';
  const app = createApp({ ...cfg, ai: { ...cfg.ai, enabled: !aiOff, model: 'e2e-scripted-model' } }, { llm: aiOff ? null : scriptedModel });
  app.listen(cfg.port, () => console.log(`E2E api on :${cfg.port} (database ${mongoose.connection.name})`));
};

main().catch((err) => {
  console.error(`E2E server not started: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
