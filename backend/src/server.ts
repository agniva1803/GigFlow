import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { createApp } from './app';
import connectDB from './config/database';
import { ConfigError, getConfig } from './config/env';

let cfg;
try {
  cfg = getConfig();
} catch (err) {
  // Refuse to boot on unsafe/missing configuration, and say exactly why.
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
}

const app = createApp(cfg);

// Listen first so the platform health check passes, then connect to the DB.
const server = app.listen(cfg.port, () => {
  console.log(`GigFlow API listening on port ${cfg.port} (${cfg.nodeEnv})`);
});

connectDB(cfg.mongoUri).catch((err: Error) => {
  // Exit non-zero: a process that cannot reach its database is not healthy,
  // and the platform's restart policy is the right place to retry.
  console.error('MongoDB connection failed:', err.message);
  process.exit(1);
});

server.on('error', (err) => {
  console.error('Server error:', err);
  process.exit(1);
});

const shutdown = (signal: string) => {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    void mongoose.disconnect().finally(() => process.exit(0));
  });
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
