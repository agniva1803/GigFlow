import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { planDemoSeed, SeedRefusedError } from './seedGuard';
import { applyDemoSeed } from './demoSeed';

/**
 * Demo-data CLI. Run: `npm run seed:demo`. Never reachable over HTTP.
 *
 * Unlike `npm run seed` this does NOT wipe the database: it removes only the demo accounts it made on a
 * previous run (and their leads, tasks and history) and loads a fresh, believable set. Real accounts and
 * leads in the same database are untouched. Safety rules live in seedGuard.ts (planDemoSeed).
 */
const main = async () => {
  const plan = planDemoSeed();
  const uri = process.env.MONGODB_URI?.trim() || 'mongodb://localhost:27017/gigflow';
  await mongoose.connect(uri);
  console.log(`Connected to "${plan.dbName}" (${plan.isLocal ? 'local' : 'remote, confirmed'})`);

  const r = await applyDemoSeed(plan.password);
  console.log(`Removed previous demo data: ${r.removed.users} users, ${r.removed.leads} leads, ${r.removed.tasks} tasks, ${r.removed.activities} history entries`);
  console.log(`Loaded: ${r.created.users} users, ${r.created.leads} leads (${r.created.trashed} in the trash), ${r.created.tasks} follow-ups, ${r.created.activities} history entries\n`);
  console.log('Demo accounts (all share one password):');
  for (const l of r.logins) console.log(`  ${l.role.padEnd(5)}  ${l.email}`);
  console.log(
    plan.generated
      ? `\nPassword (generated for this run, shown only now): ${plan.password}\nSet DEMO_PASSWORD to choose your own (12+ characters).`
      : '\nPassword: the value of DEMO_PASSWORD.'
  );
  await mongoose.disconnect();
};

main().catch(async (err) => {
  console.error(err instanceof SeedRefusedError ? `\n${err.message}\n` : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
