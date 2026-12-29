import { randomBytes } from 'crypto';
/**
 * Safety checks for the destructive demo-seed CLI (`npm run seed`).
 *
 * The seed WIPES users, leads and activity. Previously it was also reachable
 * over HTTP and shipped hard-coded demo credentials. It is now CLI-only and
 * refuses anything that could be a real database unless the operator
 * explicitly types the database name to confirm.
 */
export interface SeedPlan {
  dbName: string;
  isLocal: boolean;
  adminPassword: string;
  salesPassword: string;
}

export class SeedRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedRefusedError';
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const DEMO_ADMIN_PASSWORD = 'admin12345';
const DEMO_SALES_PASSWORD = 'sales12345';
const MIN_REMOTE_PASSWORD = 12;

/** Extracts hosts and database name from a mongodb:// or mongodb+srv:// URI. */
export const parseMongoUri = (uri: string): { hosts: string[]; dbName: string } => {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/.exec(uri.trim());
  if (!m) throw new SeedRefusedError('MONGODB_URI is not a valid MongoDB connection string');
  const hosts = m[1].split(',').map((h) => h.replace(/:\d+$/, '').toLowerCase());
  return { hosts, dbName: decodeURIComponent(m[2] ?? '') };
};

export const planSeed = (env: NodeJS.ProcessEnv = process.env): SeedPlan => {
  if (env.NODE_ENV === 'production') {
    throw new SeedRefusedError('Refusing to seed: NODE_ENV=production. The seed script wipes all data.');
  }

  const uri = env.MONGODB_URI?.trim() || 'mongodb://localhost:27017/gigflow';
  const { hosts, dbName } = parseMongoUri(uri);
  if (!dbName) throw new SeedRefusedError('Refusing to seed: MONGODB_URI must name a database (…/gigflow)');

  // mongodb+srv:// (Atlas and other hosted clusters) is never treated as local.
  const isLocal = !uri.startsWith('mongodb+srv://') && hosts.every((h) => LOCAL_HOSTS.has(h));

  if (!isLocal && env.CONFIRM_SEED_DATABASE !== dbName) {
    throw new SeedRefusedError(
      `Refusing to wipe remote database "${dbName}" on ${hosts.join(',')}. ` +
        `If that is really intended, re-run with CONFIRM_SEED_DATABASE=${dbName}`
    );
  }

  const adminPassword = env.SEED_ADMIN_PASSWORD || (isLocal ? DEMO_ADMIN_PASSWORD : '');
  const salesPassword = env.SEED_SALES_PASSWORD || (isLocal ? DEMO_SALES_PASSWORD : '');

  if (!isLocal) {
    for (const [name, value] of [
      ['SEED_ADMIN_PASSWORD', adminPassword],
      ['SEED_SALES_PASSWORD', salesPassword],
    ] as const) {
      if (value.length < MIN_REMOTE_PASSWORD) {
        throw new SeedRefusedError(
          `${name} must be set to at least ${MIN_REMOTE_PASSWORD} characters when seeding a non-local database (no default demo password is used)`
        );
      }
    }
  }

  return { dbName, isLocal, adminPassword, salesPassword };
};

/* ------------------------------------------------------------------ */
/* Demo seed (`npm run seed:demo`): additive, removes only its own rows */
/* ------------------------------------------------------------------ */

export interface DemoSeedPlan {
  dbName: string;
  isLocal: boolean;
  /** Password given to every demo account. Chosen by the operator or generated for this run; never a fixed default. */
  password: string;
  generated: boolean;
}

const MIN_DEMO_PASSWORD = 12;

/**
 * Same refusals as the full seed (production, unconfirmed remote database), but no default password at all:
 * either DEMO_PASSWORD (at least 12 characters) or a random one that is printed once at the end of the run.
 */
export const planDemoSeed = (
  env: NodeJS.ProcessEnv = process.env,
  randomPassword: () => string = () => randomBytes(12).toString('base64url')
): DemoSeedPlan => {
  if (env.NODE_ENV === 'production') {
    throw new SeedRefusedError('Refusing to load demo data: NODE_ENV=production.');
  }
  const uri = env.MONGODB_URI?.trim() || 'mongodb://localhost:27017/gigflow';
  const { hosts, dbName } = parseMongoUri(uri);
  if (!dbName) throw new SeedRefusedError('Refusing to load demo data: MONGODB_URI must name a database (…/gigflow_demo)');
  const isLocal = !uri.startsWith('mongodb+srv://') && hosts.every((h) => LOCAL_HOSTS.has(h));
  if (!isLocal && env.CONFIRM_SEED_DATABASE !== dbName) {
    throw new SeedRefusedError(
      `Refusing to write demo data into remote database "${dbName}" on ${hosts.join(',')}. ` +
        `If that is really intended, re-run with CONFIRM_SEED_DATABASE=${dbName}. Use a separate database for the demo, not the one with real data.`
    );
  }
  const supplied = env.DEMO_PASSWORD;
  if (supplied !== undefined && supplied !== '' && supplied.length < MIN_DEMO_PASSWORD) {
    throw new SeedRefusedError(`DEMO_PASSWORD must be at least ${MIN_DEMO_PASSWORD} characters (or leave it unset to get a random one)`);
  }
  const generated = !supplied;
  return { dbName, isLocal, password: generated ? randomPassword() : (supplied as string), generated };
};
